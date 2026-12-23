// POST /api/auth/reset-request  {email} → {ok:true} always (no account enumeration).
// Emails a single-use link valid for 1 hour: <SITE_URL>/account/reset/?token=...
import { randomToken, sha256Hex } from '../../_lib/crypto.js';
import { sendEmail } from '../../_lib/email.js';
import { getDb, now } from '../../_lib/db.js';
import { json, methods, readJson, siteOrigin } from '../../_lib/http.js';
import { rateLimit } from '../../_lib/ratelimit.js';
import * as v from '../../_lib/validate.js';

export const RESET_TTL_MS = 60 * 60 * 1000;

export const onRequest = methods({
  async POST(context) {
    const db = getDb(context.env);
    await rateLimit(context, 'reset-request-ip');
    const body = await readJson(context.request);
    const email = v.email(body.email);
    await rateLimit(context, 'reset-request-email', email);

    const user = await db.prepare('SELECT id, email FROM users WHERE email = ?').bind(email).first();
    if (user) {
      const token = randomToken(32);
      const t = now();
      await db.batch([
        db.prepare('DELETE FROM password_resets WHERE user_id = ? AND (expires_at <= ? OR used = 1)').bind(user.id, t),
        db
          .prepare('INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, used) VALUES (?, ?, ?, ?, 0)')
          .bind(await sha256Hex(token), user.id, t, t + RESET_TTL_MS),
      ]);
      const link = `${siteOrigin(context.env, context.request)}/account/reset/?token=${token}`;
      const text = [
        'Someone (hopefully you) asked to reset the password for your HuntPlan account.',
        '',
        `Reset your password: ${link}`,
        '',
        'This link works once and expires in 1 hour. If you did not ask for this, you can ignore this email — your password has not changed.',
        context.env.SUPPORT_EMAIL ? `\nQuestions? ${context.env.SUPPORT_EMAIL}` : '',
      ].join('\n');
      const send = sendEmail(context.env, { to: user.email, subject: 'Reset your HuntPlan password', text, replyTo: context.env.SUPPORT_EMAIL });
      // Send in the background where possible so response time doesn't reveal whether the account exists.
      if (typeof context.waitUntil === 'function') context.waitUntil(send);
      else await send;
    }
    return json({ ok: true });
  },
});
