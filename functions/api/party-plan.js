// /api/party-plan (session required): the account's 20-year party plan (docs/PARTY-PLAN.md).
//   GET                   → { plan, rev, shared, mark }   plan null and rev 0 when there is none. mark: the start of the
//                           link's hash, by which a browser knows the link it kept is still the live one
//   PUT { plan, rev }     → { rev }                 rev is the one last read (0 for the first save); another one → 409
//                           { error, code: 'changed_elsewhere', plan, rev } with the plan that is saved now
//   DELETE { rev }        → { ok: true }            the plan and its link. rev may be left out; another one → 409 as above
//   POST { share: true }  → { token }               a new link; the old one stops working. 404 `no_plan` without a plan
//   POST { share: false } → { shared: false }
// Table party_plans (migration 0007). The plan's shape is checked by public/js/party-plan-core.js, as on the page.
import { LIMITS as PLAN_LIMITS, PlanError, cleanPlan } from '../../public/js/party-plan-core.js';
import { randomToken, sha256Hex } from '../_lib/crypto.js';
import { getDb, now, parseJsonColumn } from '../_lib/db.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { LIMITS, rateLimit } from '../_lib/ratelimit.js';
import { requireSession } from '../_lib/session.js';

Object.assign(LIMITS, {
  'party-plan-write': LIMITS['party-plan-write'] || { limit: 120, windowSec: 600 },
  'party-plan-share': LIMITS['party-plan-share'] || { limit: 20, windowSec: 600 },
});

const encoder = new TextEncoder();

function checked(plan) {
  let clean;
  try {
    clean = cleanPlan(plan);
  } catch (err) {
    if (err instanceof PlanError) throw new HttpError(400, err.message, { field: 'plan', code: 'invalid_plan' });
    throw err;
  }
  // cleanPlan() fills in what was left out, so the stored text can be longer than what was sent.
  const data = JSON.stringify(clean);
  if (encoder.encode(data).length > PLAN_LIMITS.bytes) throw new HttpError(413, 'The plan is too large');
  return data;
}

async function read(db, userId) {
  const row = await db.prepare('SELECT data, rev, share_hash FROM party_plans WHERE user_id = ?').bind(userId).first();
  return row ? { plan: parseJsonColumn(row.data, null), rev: row.rev, shared: row.share_hash !== null, mark: row.share_hash ? row.share_hash.slice(0, 16) : null } : { plan: null, rev: 0, shared: false, mark: null };
}

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    return json(await read(getDb(context.env), user.id));
  },

  async PUT(context) {
    const { user } = await requireSession(context);
    await rateLimit(context, 'party-plan-write', user.id);
    const body = await readJson(context.request, PLAN_LIMITS.bytes);
    const { rev } = body;
    if (!Number.isSafeInteger(rev) || rev < 0) throw new HttpError(400, 'rev must be the number last read', { field: 'rev', code: 'invalid_rev' });
    const data = checked(body.plan);
    const db = getDb(context.env);
    const t = now();
    // One statement decides who wins; nothing is read first. The first rev is the time, not 1: after a delete and a
    // new first plan, a page still holding the deleted plan must not have a rev that fits the new one.
    const next = rev === 0 ? t : rev + 1;
    const { meta } = rev === 0
      ? await db.prepare('INSERT INTO party_plans (user_id, data, rev, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO NOTHING').bind(user.id, data, next, t).run()
      : await db.prepare('UPDATE party_plans SET data = ?, rev = ?, updated_at = ? WHERE user_id = ? AND rev = ?').bind(data, next, t, user.id, rev).run();
    if (!meta.changes) {
      const saved = await read(db, user.id);
      return json({ error: 'This plan was changed somewhere else', code: 'changed_elsewhere', plan: saved.plan, rev: saved.rev }, 409);
    }
    return json({ rev: next });
  },

  async DELETE(context) {
    const { user } = await requireSession(context);
    await rateLimit(context, 'party-plan-write', user.id);
    const { rev } = context.request.headers.get('content-type') ? await readJson(context.request, 1024) : {};
    const db = getDb(context.env);
    if (rev === undefined) {
      await db.prepare('DELETE FROM party_plans WHERE user_id = ?').bind(user.id).run();
      return json({ ok: true });
    }
    if (!Number.isSafeInteger(rev) || rev < 0) throw new HttpError(400, 'rev must be the number last read', { field: 'rev', code: 'invalid_rev' });
    const { meta } = await db.prepare('DELETE FROM party_plans WHERE user_id = ? AND rev = ?').bind(user.id, rev).run();
    if (!meta.changes) {
      const saved = await read(db, user.id);
      if (saved.plan) return json({ error: 'This plan was changed somewhere else', code: 'changed_elsewhere', plan: saved.plan, rev: saved.rev }, 409);
    }
    return json({ ok: true });
  },

  async POST(context) {
    const { user } = await requireSession(context);
    await rateLimit(context, 'party-plan-share', user.id);
    const { share } = await readJson(context.request);
    if (typeof share !== 'boolean') throw new HttpError(400, 'share must be true or false', { field: 'share' });
    const db = getDb(context.env);
    if (!share) {
      await db.prepare('UPDATE party_plans SET share_hash = NULL, shared_at = NULL WHERE user_id = ?').bind(user.id).run();
      return json({ shared: false });
    }
    const token = randomToken();
    const { meta } = await db.prepare('UPDATE party_plans SET share_hash = ?, shared_at = ? WHERE user_id = ?').bind(await sha256Hex(token), now(), user.id).run();
    if (!meta.changes) throw new HttpError(404, 'Save a plan before sharing it', { code: 'no_plan' });
    return json({ token });
  },
});
