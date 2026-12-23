// POST /api/auth/reset  {token, password} → {ok:true}
// Sets the new password, invalidates every reset token and signs out every session for the account.
import { TOKEN_RE, sha256Hex } from '../../_lib/crypto.js';
import { getDb, now } from '../../_lib/db.js';
import { HttpError, json, methods, readJson } from '../../_lib/http.js';
import { hashPassword } from '../../_lib/password.js';
import { rateLimit } from '../../_lib/ratelimit.js';
import * as v from '../../_lib/validate.js';

const INVALID = 'This reset link is invalid or has expired. Request a new one.';

export const onRequest = methods({
  async POST(context) {
    const db = getDb(context.env);
    await rateLimit(context, 'reset');
    const body = await readJson(context.request);
    if (typeof body.token !== 'string' || !TOKEN_RE.test(body.token)) {
      throw new HttpError(400, INVALID, { field: 'token', code: 'invalid_token' });
    }
    const password = v.password(body.password);
    const t = now();
    const row = await db
      .prepare('SELECT user_id FROM password_resets WHERE token_hash = ? AND used = 0 AND expires_at > ?')
      .bind(await sha256Hex(body.token), t)
      .first();
    if (!row) throw new HttpError(400, INVALID, { field: 'token', code: 'invalid_token' });

    const hash = await hashPassword(password);
    // The password update re-checks the token inside the transaction, so a token
    // can only ever be redeemed once even with concurrent requests.
    const [updated] = await db.batch([
      db
        .prepare(
          `UPDATE users SET password_hash = ?, updated_at = ?
            WHERE id = (SELECT user_id FROM password_resets WHERE token_hash = ? AND used = 0 AND expires_at > ?)`,
        )
        .bind(hash, now(), await sha256Hex(body.token), t),
      db.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ?').bind(row.user_id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id),
    ]);
    if (!updated || !updated.meta || !updated.meta.changes) {
      throw new HttpError(400, INVALID, { field: 'token', code: 'invalid_token' });
    }
    return json({ ok: true });
  },
});
