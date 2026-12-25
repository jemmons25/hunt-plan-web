// GET /api/premium-hunts?state=<slug>
// → { state, access: "included"|"locked", paid, premiumHunts? }
// The app's Premium Hunts list (dist/_data/<state>/app/premium-hunts.json, sealed). Its odds are paid: the list is
// sent only with access "included". The free facts are on /<state>/premium-hunts/ itself.
import { getAccess } from '../_lib/entitlements.js';
import { errorResponse, json, methods } from '../_lib/http.js';
import { loadPremiumHunts } from '../_lib/hunts.js';
import { getSession } from '../_lib/session.js';
import { getState } from '../_lib/states.js';
import * as v from '../_lib/validate.js';

export const onRequest = methods({
  async GET(context) {
    const slug = v.stateSlug(new URL(context.request.url).searchParams.get('state'));
    const state = getState(slug);
    const headers = { 'cache-control': 'private, no-store', vary: 'cookie' };
    if (state.status !== 'available') return errorResponse(404, 'Data Coming Soon', { code: 'coming-soon', headers });
    const session = await getSession(context);
    const access = session ? await getAccess(context.env, session.user.id) : null;
    if (!access || access.states[slug] !== 'included') return json({ state: slug, access: 'locked', paid: false }, 200, headers);
    const premiumHunts = await loadPremiumHunts(context, slug);
    if (!premiumHunts) return errorResponse(404, 'No premium hunts for this state', { code: 'no-data', headers });
    return json({ state: slug, access: 'included', paid: true, premiumHunts }, 200, headers);
  },
});
