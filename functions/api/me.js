// GET /api/me → {user:{id,email,createdAt}, access: Access, appLinks: AppLink[]} or 401
// access = the account's own RevenueCat customer ∪ every linked app purchase (docs/APP-LINK.md);
// appLinks = those linked app purchases (same shape as GET /api/link-app).
import { getAccess, listAppLinks } from '../_lib/entitlements.js';
import { json, methods } from '../_lib/http.js';
import { requireSession } from '../_lib/session.js';

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    const access = await getAccess(context.env, user.id, { fresh: new URL(context.request.url).searchParams.get('refresh') === '1' });
    return json({ user, access, appLinks: await listAppLinks(context.env, user.id) });
  },
});
