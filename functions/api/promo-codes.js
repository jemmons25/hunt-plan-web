// /api/promo-codes: the site owner's promo codes (accounts in OWNER_EMAILS only; everyone else gets 403).
//   GET                                      → { codes: PromoCode[] }, newest first
//   POST  { code?, note?, days?, maxUses? }  → 201 { code: PromoCode }   (no code = a random one is made;
//         days null = access lasts until the code is turned off; maxUses null = no limit) · 409 code_exists
//   PATCH { code, active: boolean }          → { code: PromoCode } · 404 not_found
// PromoCode = { code, note, days, maxUses, uses, active, createdAt }
import { getDb, now } from '../_lib/db.js';
import { isOwner } from '../_lib/entitlements.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { CODE_MAX, CODE_MIN, generateCode, normalizeCode, publicCode } from '../_lib/promo.js';
import { requireSession } from '../_lib/session.js';
import { integer, string } from '../_lib/validate.js';

const SELECT = `SELECT c.*, (SELECT COUNT(*) FROM promo_redemptions r WHERE r.code = c.code) AS uses FROM promo_codes c`;

async function requireOwner(context) {
  const { user } = await requireSession(context);
  if (!(await isOwner(context.env, user.id))) throw new HttpError(403, 'Only the site owner can manage promo codes.', { code: 'not_owner' });
}

const readCode = async (db, code) => publicCode(await db.prepare(`${SELECT} WHERE c.code = ?`).bind(code).first());

export const onRequest = methods({
  async GET(context) {
    await requireOwner(context);
    const { results } = await getDb(context.env).prepare(`${SELECT} ORDER BY c.created_at DESC, c.code`).all();
    return json({ codes: (results || []).map(publicCode) });
  },

  async POST(context) {
    await requireOwner(context);
    const body = await readJson(context.request);
    const typed = string(body.code, 'code', { max: CODE_MAX, required: false });
    const label = typed ? typed.toUpperCase() : generateCode();
    const code = normalizeCode(label);
    if (!/^[A-Z0-9 -]+$/.test(label)) throw new HttpError(400, 'Use only letters, numbers and dashes in a code.', { field: 'code' });
    if (code.length < CODE_MIN) throw new HttpError(400, `Use at least ${CODE_MIN} letters or numbers, so the code is hard to guess.`, { field: 'code' });
    const note = string(body.note, 'note', { max: 100, required: false });
    const days = integer(body.days, 'days', { min: 1, max: 3650, required: false });
    const maxUses = integer(body.maxUses, 'maxUses', { min: 1, max: 100000, required: false });
    const db = getDb(context.env);
    const added = await db
      .prepare(
        `INSERT INTO promo_codes (code, label, note, days, max_uses, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT (code) DO NOTHING RETURNING code`,
      )
      .bind(code, label, note, days, maxUses, now())
      .first();
    if (!added) throw new HttpError(409, 'You already have that code. Choose another.', { field: 'code', code: 'code_exists' });
    return json({ code: await readCode(db, code) }, 201);
  },

  async PATCH(context) {
    await requireOwner(context);
    const body = await readJson(context.request);
    if (typeof body.active !== 'boolean') throw new HttpError(400, 'active must be true or false', { field: 'active' });
    const db = getDb(context.env);
    const row = await db
      .prepare('UPDATE promo_codes SET active = ? WHERE code = ? RETURNING code')
      .bind(body.active ? 1 : 0, normalizeCode(body.code))
      .first();
    if (!row) throw new HttpError(404, 'That code was not found.', { code: 'not_found' });
    return json({ code: await readCode(db, row.code) });
  },
});
