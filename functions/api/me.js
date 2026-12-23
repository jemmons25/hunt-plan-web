// GET /api/me → {user:{id,email,createdAt}, access: Access} or 401
import { getAccess } from '../_lib/entitlements.js';
import { json, methods } from '../_lib/http.js';
import { requireSession } from '../_lib/session.js';

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    const access = await getAccess(context.env, user.id, { fresh: new URL(context.request.url).searchParams.get('refresh') === '1' });
    return json({ user, access });
  },
});
