// POST /api/auth/logout → {ok:true}; deletes the session row and clears the cookie.
import { json, methods } from '../../_lib/http.js';
import { clearSessionCookie, destroySession } from '../../_lib/session.js';

export const onRequest = methods({
  async POST(context) {
    await destroySession(context);
    return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
  },
});
