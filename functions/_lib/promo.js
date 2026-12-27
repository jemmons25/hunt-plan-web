// Promo codes: every live state on the website without a purchase, for testers (docs/PROMO-CODES.md).
// Tables promo_codes and promo_redemptions (migrations/0005). Read by getAccess (entitlements.js), written by
// functions/api/promo.js (use a code) and functions/api/promo-codes.js (the owner makes and turns off codes).

import { randomBytes } from './crypto.js';
import { getDb, iso, now } from './db.js';

export const DAY_MS = 24 * 3600 * 1000;
export const CODE_MIN = 6;
export const CODE_MAX = 32;

/** What a typed code is compared by: letters and digits, upper case ("hunt-7k3m 9qxt" → "HUNT7K3M9QXT"). */
export function normalizeCode(value) {
  return typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
}

// 32 characters with no 0/O or 1/I, so a code read over the phone can't be mistyped; 32 divides 256 (no bias).
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** A new hard-to-guess code, e.g. HUNT-7K3M-9QXT (40 random bits). */
export function generateCode() {
  const s = [...randomBytes(8)].map((b) => ALPHABET[b % 32]).join('');
  return `HUNT-${s.slice(0, 4)}-${s.slice(4)}`;
}

/** The account's promo access that lasts longest: { until: ms | null (no end date) }, or null when it has none now. */
export async function activePromo(env, userId, at = now()) {
  if (!userId) return null;
  try {
    const row = await getDb(env)
      .prepare(
        `SELECT r.expires_at FROM promo_redemptions r JOIN promo_codes c ON c.code = r.code
          WHERE r.user_id = ? AND c.active = 1 AND (r.expires_at IS NULL OR r.expires_at > ?)
          ORDER BY r.expires_at IS NULL DESC, r.expires_at DESC LIMIT 1`,
      )
      .bind(userId, at)
      .first();
    return row ? { until: row.expires_at } : null;
  } catch (err) {
    // A promo problem must never take away access somebody paid for.
    console.error('[promo] lookup failed:', err && err.message);
    return null;
  }
}

/** Public shape of a promo_codes row with its number of uses, for the owner's list. */
export function publicCode(row) {
  return {
    code: row.label,
    note: row.note,
    days: row.days,
    maxUses: row.max_uses,
    uses: Number(row.uses || 0),
    active: Boolean(row.active),
    createdAt: iso(row.created_at),
  };
}
