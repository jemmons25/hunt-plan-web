// POST /api/promo (session required) { code } → { ok, alreadyUsed, access }
//   400 invalid_code (not a code) · 409 code_unavailable (turned off or fully used) · 409 code_ended (this account's
//   time on it is over) · 429 rate_limited
// Gives the signed-in account every live state for as long as the code says (functions/_lib/promo.js).
import { getDb, now } from '../_lib/db.js';
import { getAccess } from '../_lib/entitlements.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { DAY_MS, normalizeCode } from '../_lib/promo.js';
import { LIMITS, rateLimit } from '../_lib/ratelimit.js';
import { requireSession } from '../_lib/session.js';

// Tight, so codes can't be guessed by trying many.
Object.assign(LIMITS, {
  'promo-user': LIMITS['promo-user'] || { limit: 10, windowSec: 3600 },
  'promo-ip': LIMITS['promo-ip'] || { limit: 30, windowSec: 3600 },
});

export const onRequest = methods({
  async POST(context) {
    const { env } = context;
    const { user } = await requireSession(context);
    await rateLimit(context, 'promo-ip');
    await rateLimit(context, 'promo-user', user.id);
    const code = normalizeCode((await readJson(context.request)).code);
    if (!code) throw new HttpError(400, 'Enter your promo code.', { field: 'code', code: 'invalid_code' });

    const db = getDb(env);
    const row = await db.prepare('SELECT * FROM promo_codes WHERE code = ?').bind(code).first();
    if (!row) throw new HttpError(400, 'That code isn’t valid. Check it and try again.', { field: 'code', code: 'invalid_code' });

    const t = now();
    // One statement, so two people using the last place at the same moment can't both get in.
    const added = await db
      .prepare(
        `INSERT INTO promo_redemptions (id, code, user_id, redeemed_at, expires_at)
         SELECT ?, c.code, ?, ?, ? + c.days * ${DAY_MS} FROM promo_codes c
          WHERE c.code = ? AND c.active = 1
            AND (c.max_uses IS NULL OR (SELECT COUNT(*) FROM promo_redemptions r WHERE r.code = c.code) < c.max_uses)
         ON CONFLICT (code, user_id) DO NOTHING
         RETURNING id`,
      )
      .bind(crypto.randomUUID(), user.id, t, t, code)
      .first();

    if (!added) {
      const mine = await db.prepare('SELECT expires_at FROM promo_redemptions WHERE code = ? AND user_id = ?').bind(code, user.id).first();
      if (!row.active || !mine) throw new HttpError(409, 'That code is no longer available.', { field: 'code', code: 'code_unavailable' });
      if (mine.expires_at != null && mine.expires_at <= t) {
        throw new HttpError(409, 'You already used that code, and its access has ended.', { field: 'code', code: 'code_ended' });
      }
    }
    return json({ ok: true, alreadyUsed: !added, access: await getAccess(env, user.id) });
  },
});
