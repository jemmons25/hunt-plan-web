// GET /api/w/hunt?state=<western slug>&code=<hunt code>
// Paid fields of one western-state hunt (docs/WESTERN-DATA.md PaidHunt: odds records, planner history, paid
// hunt_features fields, paid extra lines), for users whose entitlements include the western states
// (all_states or western; functions/_lib/entitlements.js). Public fields are in the static pages and in
// /data/w/<slug>/index.json, so this route never answers with paid data to anyone else.
// → 200 { state, code, access: "included", paid: true, commit, hunt: PaidHunt }
// Errors: 400 bad input; 404 { code: "no-data" | "not-found" }; 403 { code: "subscription_required" }.
import { getAccess } from '../../_lib/entitlements.js';
import { errorResponse, json, methods } from '../../_lib/http.js';
import { getSession } from '../../_lib/session.js';
import { isWesternSlug, loadWesternIndex, loadWesternPaid, normalizeWesternCode, westernAccess } from '../../_lib/western.js';
import * as v from '../../_lib/validate.js';

export const onRequest = methods({
  async GET(context) {
    const params = new URL(context.request.url).searchParams;
    const slug = v.string(params.get('state'), 'state', { max: 40 });
    if (!isWesternSlug(slug)) return errorResponse(400, 'state must be a western state slug', { field: 'state' });
    const raw = v.string(params.get('code'), 'code', { max: 120 });
    const code = normalizeWesternCode(raw);
    if (!code) return errorResponse(400, 'code is not a hunt code', { field: 'code' });
    const headers = { 'cache-control': 'private, no-store', vary: 'cookie' };

    const index = await loadWesternIndex(context, slug);
    if (!index) return errorResponse(404, 'No data for this state yet', { code: 'no-data', headers });
    if (!Object.prototype.hasOwnProperty.call(index.codes, code)) return errorResponse(404, 'Hunt not found', { code: 'not-found', headers });

    const session = await getSession(context);
    const access = session ? await getAccess(context.env, session.user.id) : null;
    if (westernAccess(access, slug) !== 'included') {
      return json({ error: 'Subscription required', code: 'subscription_required', state: slug, access: 'locked' }, 403, headers);
    }
    const hunt = await loadWesternPaid(context, slug, code);
    if (!hunt) return errorResponse(404, 'Hunt not found', { code: 'not-found', headers });
    return json({ state: slug, code, access: 'included', paid: true, commit: index.commit || null, hunt }, 200, headers);
  },
});
