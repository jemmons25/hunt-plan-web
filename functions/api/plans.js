// /api/plans (session required) — Five-Year plan JSON, one per hunter profile.
//   GET [?profileId=]           → { plans: [{ profileId, plan, updatedAt }] }
//   PUT { profileId, plan }     → { profileId, plan, updatedAt }
// `plan` is any JSON object (≤ 64 KB) produced by the planner; the server stores it as-is.
import { getDb, iso, now, parseJsonColumn } from '../_lib/db.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { requireSession } from '../_lib/session.js';
import * as v from '../_lib/validate.js';

const MAX_PLAN_BYTES = 64 * 1024;

function out(row) {
  return { profileId: row.profile_id, plan: parseJsonColumn(row.data, {}), updatedAt: iso(row.updated_at) };
}

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    const db = getDb(context.env);
    const profileId = v.string(new URL(context.request.url).searchParams.get('profileId'), 'profileId', { max: 64, required: false });
    const stmt = profileId
      ? db.prepare('SELECT profile_id, data, updated_at FROM plans WHERE user_id = ? AND profile_id = ?').bind(user.id, profileId)
      : db.prepare('SELECT profile_id, data, updated_at FROM plans WHERE user_id = ? ORDER BY updated_at DESC').bind(user.id);
    const { results } = await stmt.all();
    return json({ plans: results.map(out) });
  },

  async PUT(context) {
    const { user } = await requireSession(context);
    const db = getDb(context.env);
    const body = await readJson(context.request, MAX_PLAN_BYTES + 1024);
    const profileId = v.string(body.profileId, 'profileId', { max: 64 });
    if (!body.plan || typeof body.plan !== 'object' || Array.isArray(body.plan)) {
      throw new HttpError(400, 'plan must be an object', { field: 'plan' });
    }
    const data = JSON.stringify(body.plan);
    if (new TextEncoder().encode(data).length > MAX_PLAN_BYTES) throw new HttpError(413, 'Plan is too large', { field: 'plan' });

    const profile = await db.prepare('SELECT id FROM hunter_profiles WHERE id = ? AND user_id = ?').bind(profileId, user.id).first();
    if (!profile) throw new HttpError(404, 'Hunter profile not found', { field: 'profileId', code: 'not_found' });

    const t = now();
    await db
      .prepare(
        `INSERT INTO plans (user_id, profile_id, data, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, profile_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      )
      .bind(user.id, profileId, data, t)
      .run();
    return json({ profileId, plan: body.plan, updatedAt: iso(t) });
  },
});
