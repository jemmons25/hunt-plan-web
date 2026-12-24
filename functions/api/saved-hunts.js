// /api/saved-hunts (session required)
//   GET                       → { savedHunts: [{ huntId, note, createdAt, updatedAt, state?, code? }] }
//   POST   { huntId, note? }  → { savedHunt }   (creates or updates the note)
//   DELETE { huntId } or ?huntId=  → { ok: true }
import { getDb, iso, now } from '../_lib/db.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { requireSession } from '../_lib/session.js';
import * as v from '../_lib/validate.js';
import { WESTERN_SLUGS } from '../../src/western-slugs.mjs';

export const MAX_SAVED = 500;

// Hunt ids: Oregon and Idaho use their HuntYear id (`<state>-<year>-<huntCode>`); the western states use
// `w:<state slug>:<hunt code>` (the code of /<slug>/hunts/<code>/, lower case, letters, digits and single dashes).
const WESTERN_ID = /^w:([a-z-]+):([a-z0-9]+(?:-[a-z0-9]+)*)$/;

/** { state, code } for a western saved-hunt id, else null. */
export function parseWesternHuntId(id) {
  const m = WESTERN_ID.exec(String(id || ''));
  return m && WESTERN_SLUGS.includes(m[1]) && m[2].length <= 80 ? { state: m[1], code: m[2] } : null;
}

/** A saved-hunt id: the shared huntId check, and a western id must name a western state and a valid code. */
export function savedHuntId(value) {
  const id = v.huntId(value);
  if (id.startsWith('w:') && !parseWesternHuntId(id)) {
    throw new HttpError(400, 'huntId must be w:<western state>:<hunt code>', { field: 'huntId' });
  }
  return id;
}

function out(row) {
  const w = parseWesternHuntId(row.hunt_id);
  return { huntId: row.hunt_id, note: row.note, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), ...(w || {}) };
}

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    const { results } = await getDb(context.env)
      .prepare('SELECT hunt_id, note, created_at, updated_at FROM saved_hunts WHERE user_id = ? ORDER BY created_at DESC')
      .bind(user.id)
      .all();
    return json({ savedHunts: results.map(out) });
  },

  async POST(context) {
    const { user } = await requireSession(context);
    const db = getDb(context.env);
    const body = await readJson(context.request);
    const huntId = savedHuntId(body.huntId);
    const note = v.string(body.note, 'note', { max: 2000, required: false, multiline: true }) || '';

    const exists = await db.prepare('SELECT 1 AS x FROM saved_hunts WHERE user_id = ? AND hunt_id = ?').bind(user.id, huntId).first();
    if (!exists) {
      const { n } = await db.prepare('SELECT COUNT(*) AS n FROM saved_hunts WHERE user_id = ?').bind(user.id).first();
      if (n >= MAX_SAVED) throw new HttpError(409, `You can save up to ${MAX_SAVED} hunts. Remove some first.`, { code: 'limit' });
    }
    const t = now();
    await db
      .prepare(
        `INSERT INTO saved_hunts (user_id, hunt_id, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id, hunt_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
      )
      .bind(user.id, huntId, note, t, t)
      .run();
    const row = await db.prepare('SELECT hunt_id, note, created_at, updated_at FROM saved_hunts WHERE user_id = ? AND hunt_id = ?').bind(user.id, huntId).first();
    return json({ savedHunt: out(row) }, exists ? 200 : 201);
  },

  async DELETE(context) {
    const { user } = await requireSession(context);
    const qs = new URL(context.request.url).searchParams.get('huntId');
    const raw = qs != null ? qs : (await readJson(context.request)).huntId;
    const huntId = savedHuntId(raw);
    await getDb(context.env).prepare('DELETE FROM saved_hunts WHERE user_id = ? AND hunt_id = ?').bind(user.id, huntId).run();
    return json({ ok: true });
  },
});
