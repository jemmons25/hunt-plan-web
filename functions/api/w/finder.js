// GET /api/w/finder?state=<western slug>
// The Hunt Finder's Pro filter figures for one western state (src/finder-emit.mjs finderPaidRow: draw figures by
// residency and point level, harvest success, public land share, the agency's trophy designations and figures),
// for users whose entitlements include the western states (all_states or western). Everyone else gets 403, so the
// finder shows the Pro lock. Read from the blocked /_data/w/<slug>/paid/finder.json through env.ASSETS.
// → 200 { state, access: "included", paid: true, commit, hunts: { <code>: row } }
// Errors: 400 bad state; 404 { code: "no-data" }; 403 { code: "subscription_required" }.
import { getAccess } from '../../_lib/entitlements.js';
import { errorResponse, json, methods } from '../../_lib/http.js';
import { getSession } from '../../_lib/session.js';
import { isWesternSlug, loadWesternIndex, westernAccess, westernAssetJson } from '../../_lib/western.js';
import * as v from '../../_lib/validate.js';

export const onRequest = methods({
  async GET(context) {
    const params = new URL(context.request.url).searchParams;
    const slug = v.string(params.get('state'), 'state', { max: 40 });
    if (!isWesternSlug(slug)) return errorResponse(400, 'state must be a western state slug', { field: 'state' });
    const headers = { 'cache-control': 'private, no-store', vary: 'cookie' };

    const index = await loadWesternIndex(context, slug);
    if (!index) return errorResponse(404, 'No data for this state yet', { code: 'no-data', headers });

    const session = await getSession(context);
    const access = session ? await getAccess(context.env, session.user.id) : null;
    if (westernAccess(access, slug) !== 'included') {
      return json({ error: 'Subscription required', code: 'subscription_required', state: slug, access: 'locked' }, 403, headers);
    }
    const doc = await westernAssetJson(context, `/_data/w/${slug}/paid/finder.json`);
    if (!doc || !doc.hunts || typeof doc.hunts !== 'object') return errorResponse(404, 'No data for this state yet', { code: 'no-data', headers });
    return json({ state: slug, access: 'included', paid: true, commit: doc.commit || index.commit || null, hunts: doc.hunts }, 200, headers);
  },
});
