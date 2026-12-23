// /api/saved-hunts (session required)
//   GET                       → { savedHunts: [{ huntId, note, createdAt, updatedAt }] }
//   POST   { huntId, note? }  → { savedHunt }   (creates or updates the note)
//   DELETE { huntId } or ?huntId=  → { ok: true }
import { getDb, iso, now } from '../_lib/db.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { requireSession } from '../_lib/session.js';
import * as v from '../_lib/validate.js';

export const MAX_SAVED = 500;

function out(row) {
  return { huntId: row.hunt_id, note: row.note, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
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
    const huntId = v.huntId(body.huntId);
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
    const huntId = v.huntId(raw);
    await getDb(context.env).prepare('DELETE FROM saved_hunts WHERE user_id = ? AND hunt_id = ?').bind(user.id, huntId).run();
    return json({ ok: true });
  },
});
