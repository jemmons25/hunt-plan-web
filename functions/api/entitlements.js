// GET /api/entitlements → Access  (?refresh=1 bypasses the 5-minute cache, e.g. right after a purchase)
// Access = the account's own RevenueCat customer ∪ every linked app purchase (getAccess, docs/APP-LINK.md).
import { getAccess } from '../_lib/entitlements.js';
import { json, methods } from '../_lib/http.js';
import { requireSession } from '../_lib/session.js';

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    const fresh = new URL(context.request.url).searchParams.get('refresh') === '1';
    return json(await getAccess(context.env, user.id, { fresh }));
  },
});
