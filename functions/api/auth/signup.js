// POST /api/auth/signup  {email, password} → 201 {user} + session cookie
import { uuid } from '../../_lib/crypto.js';
import { getDb, now } from '../../_lib/db.js';
import { HttpError, json, methods, readJson } from '../../_lib/http.js';
import { hashPassword } from '../../_lib/password.js';
import { rateLimit } from '../../_lib/ratelimit.js';
import { createSession, publicUser } from '../../_lib/session.js';
import * as v from '../../_lib/validate.js';

export const onRequest = methods({
  async POST(context) {
    const db = getDb(context.env);
    await rateLimit(context, 'signup');
    const body = await readJson(context.request);
    const email = v.email(body.email);
    const password = v.password(body.password);

    const existing = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) throw new HttpError(409, 'An account with this email already exists. Sign in or reset your password.', { field: 'email', code: 'email_taken' });

    const id = uuid();
    const t = now();
    const hash = await hashPassword(password);
    try {
      await db
        .prepare('INSERT INTO users (id, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .bind(id, email, hash, t, t)
        .run();
    } catch (err) {
      if (/UNIQUE/i.test(String(err && err.message))) {
        throw new HttpError(409, 'An account with this email already exists. Sign in or reset your password.', { field: 'email', code: 'email_taken' });
      }
      throw err;
    }
    const cookie = await createSession(context.env, id);
    return json({ user: publicUser({ id, email, created_at: t }) }, 201, { 'set-cookie': cookie });
  },
});
