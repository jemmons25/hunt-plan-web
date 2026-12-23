// POST /api/auth/login  {email, password} → {user} + session cookie
import { getDb, now } from '../../_lib/db.js';
import { HttpError, json, methods, readJson } from '../../_lib/http.js';
import { burnPasswordCheck, verifyPassword } from '../../_lib/password.js';
import { rateLimit } from '../../_lib/ratelimit.js';
import { createSession, publicUser } from '../../_lib/session.js';
import * as v from '../../_lib/validate.js';

const INVALID = 'Incorrect email or password';

export const onRequest = methods({
  async POST(context) {
    const db = getDb(context.env);
    await rateLimit(context, 'login-ip');
    const body = await readJson(context.request);
    let email;
    try {
      email = v.email(body.email);
    } catch {
      throw new HttpError(401, INVALID, { code: 'invalid_credentials' });
    }
    if (typeof body.password !== 'string' || !body.password || body.password.length > v.PASSWORD_MAX) {
      throw new HttpError(401, INVALID, { code: 'invalid_credentials' });
    }
    await rateLimit(context, 'login-email', email);

    const user = await db.prepare('SELECT id, email, password_hash, created_at FROM users WHERE email = ?').bind(email).first();
    const ok = user ? await verifyPassword(body.password, user.password_hash) : await burnPasswordCheck(body.password);
    if (!ok) throw new HttpError(401, INVALID, { code: 'invalid_credentials' });

    await db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').bind(user.id, now()).run();
    const cookie = await createSession(context.env, user.id);
    return json({ user: publicUser(user) }, 200, { 'set-cookie': cookie });
  },
});
