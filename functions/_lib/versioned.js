// One JSON record per account (western_profiles, party_prefs) that two devices can both have open. Its version is
// updated_at, sent as an ISO time. Every save makes it later than the last one, also within the same millisecond.
//
// A PUT may name the version it was made from (`baseVersion`; null = "the account had none"). The check and the write are
// one SQL statement, so of two devices saving at once exactly one is taken and the other is told (409).
import { iso, parseJsonColumn } from './db.js';
import { HttpError, json } from './http.js';

const TABLES = new Set(['western_profiles', 'party_prefs']);
const table = (name) => { if (!TABLES.has(name)) throw new Error(`no versioned table ${name}`); return name; };

/** undefined (not sent: write whatever is stored), null, or the version in ms. */
export function readBaseVersion(body) {
  const v = body ? body.baseVersion : undefined;
  if (v === undefined || v === null) return v;
  const ms = typeof v === 'string' ? Date.parse(v) : NaN;
  if (!Number.isFinite(ms) || iso(ms) !== v) throw new HttpError(400, 'baseVersion is not valid', { field: 'baseVersion' });
  return ms;
}

export async function readRecord(db, name, userId) {
  const row = await db.prepare(`SELECT data, updated_at FROM ${table(name)} WHERE user_id = ?`).bind(userId).first();
  return { data: row ? parseJsonColumn(row.data, null) : null, version: row ? iso(row.updated_at) : null };
}

/** The statement that saves `data` (null deletes). It returns one row { updated_at } when it was done. */
export function saveStatement(db, name, userId, data, t, base) {
  const T = table(name);
  if (data === null) {
    return base === undefined
      ? db.prepare(`DELETE FROM ${T} WHERE user_id = ? RETURNING updated_at`).bind(userId)
      : db.prepare(`DELETE FROM ${T} WHERE user_id = ? AND updated_at = ? RETURNING updated_at`).bind(userId, base);
  }
  const text = JSON.stringify(data);
  if (base === undefined) {
    return db.prepare(`INSERT INTO ${T} (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = MAX(excluded.updated_at, ${T}.updated_at + 1) RETURNING updated_at`).bind(userId, text, t);
  }
  if (base === null) return db.prepare(`INSERT INTO ${T} (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO NOTHING RETURNING updated_at`).bind(userId, text, t);
  return db.prepare(`UPDATE ${T} SET data = ?, updated_at = MAX(?, updated_at + 1) WHERE user_id = ? AND updated_at = ? RETURNING updated_at`).bind(text, t, userId, base);
}

/** Saves with a base version. → { ok: true, version } or { ok: false, data, version } with what is stored now. */
export async function saveFrom(db, name, userId, data, t, base) {
  const row = await saveStatement(db, name, userId, data, t, base).first();
  if (row) return { ok: true, version: data === null ? null : iso(row.updated_at) };
  const now = await readRecord(db, name, userId);
  if (data === null && now.version === null) return { ok: true, version: null }; // already gone
  return { ok: false, ...now };
}

/** The 409 answer. `current` = the record and its version, under the names GET uses. */
export const changedElsewhere = (current) => json({ error: 'This was changed on another device or tab. Reload the page to see it, then try again.', code: 'changed_elsewhere', ...current }, 409);
