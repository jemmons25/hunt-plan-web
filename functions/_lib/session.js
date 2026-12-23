// Cookie sessions. Cookie `hp_session` holds a random 32-byte token; the
// database stores only its SHA-256 (sessions.id), so a database leak does not
// leak usable sessions.

import { TOKEN_RE, randomToken, sha256Hex } from './crypto.js';
import { getDb, iso, now } from './db.js';
import { HttpError } from './http.js';

export const COOKIE_NAME = 'hp_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k || k in out) continue;
    out[k] = part.slice(i + 1).trim();
  }
  return out;
}

export function sessionCookie(token, maxAgeSec = SESSION_TTL_MS / 1000) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(maxAgeSec)}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function publicUser(row) {
  return { id: row.id, email: row.email, createdAt: iso(row.created_at) };
}

/** Create a session row; returns the Set-Cookie header value. */
export async function createSession(env, userId) {
  const db = getDb(env);
  const token = randomToken(32);
  const t = now();
  await db
    .prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, t, t + SESSION_TTL_MS)
    .run();
  return sessionCookie(token);
}

function tokenFrom(request) {
  const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
  return token && TOKEN_RE.test(token) ? token : null;
}

/** The signed-in user for this request, or null. Memoised per request in context.data. */
export async function getSession(context) {
  context.data = context.data || {};
  if ('session' in context.data) return context.data.session;
  let session = null;
  const token = tokenFrom(context.request);
  if (token && context.env && context.env.DB) {
    const id = await sha256Hex(token);
    const row = await context.env.DB.prepare(
      `SELECT s.id AS session_id, u.id, u.email, u.created_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id = ? AND s.expires_at > ?`,
    )
      .bind(id, now())
      .first();
    if (row) session = { sessionId: row.session_id, user: publicUser(row) };
  }
  context.data.session = session;
  return session;
}

export async function requireSession(context) {
  const session = await getSession(context);
  if (!session) {
    getDb(context.env); // surface "database not configured" as 503 rather than 401
    throw new HttpError(401, 'Sign in required', { code: 'unauthorized' });
  }
  return session;
}

export async function destroySession(context) {
  const token = tokenFrom(context.request);
  if (!token || !context.env || !context.env.DB) return;
  await context.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256Hex(token)).run();
}
