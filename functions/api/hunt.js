// GET /api/hunt?state=<slug>&code=<huntCode>[&year=<yyyy>]   (or &id=<state>-<year>-<code>)
// → { state, year, status, verifiedAt, access: "included"|"locked", paid, hunt, sources }
// `hunt` always has the public fields (src/data.mjs publicFields: top-level public fields + public `details`).
// With access "included" it is the whole record: every HuntYear field, the app's full `details` (point-level
// draw tables, 2027 projections, history, harvest) and `appOdds`. Enforced here, server-side.
// Errors: 400 bad input, 404 { code: "not-found" | "no-data" | "coming-soon" }.
import { getAccess } from '../_lib/entitlements.js';
import { errorResponse, json, methods } from '../_lib/http.js';
import { latestYear, loadHuntRecord, loadSources, loadStateMeta, publicFields } from '../_lib/hunts.js';
import { getSession } from '../_lib/session.js';
import { getState } from '../_lib/states.js';
import * as v from '../_lib/validate.js';

export const onRequest = methods({
  async GET(context) {
    const params = new URL(context.request.url).searchParams;
    const slug = v.stateSlug(params.get('state'));
    const state = getState(slug);
    let year = v.integer(params.get('year'), 'year', { min: 1990, max: 2100, required: false });
    let code = v.string(params.get('code'), 'code', { max: 200, required: false });
    const id = v.string(params.get('id'), 'id', { max: 240, required: false });
    if (!code && id) {
      const m = new RegExp(`^${slug}-(\\d{4})-(.+)$`).exec(id);
      if (!m) return errorResponse(400, 'id must look like <state>-<year>-<hunt code>', { field: 'id' });
      if (year == null) year = Number(m[1]);
      code = m[2];
    }
    if (!code) return errorResponse(400, 'code is required', { field: 'code' });

    const headers = { 'cache-control': 'private, no-store', vary: 'cookie' };
    if (state.status !== 'available') return errorResponse(404, 'Data Coming Soon', { code: 'coming-soon', headers });

    const session = await getSession(context);
    const access = session ? await getAccess(context.env, session.user.id) : null;
    const stateAccess = access && access.states[slug] === 'included' ? 'included' : 'locked';

    if (year == null) year = await latestYear(context, slug, state.dataYear);
    if (year == null) return errorResponse(404, 'No verified data for this state yet', { code: 'no-data', headers });

    const record = await loadHuntRecord(context, slug, year, code);
    if (!record) return errorResponse(404, 'Hunt not found', { code: 'not-found', headers });

    const paid = stateAccess === 'included';
    const doc = await loadStateMeta(context, slug, year);
    const registry = await loadSources(context, slug);
    const ids = new Set(Array.isArray(record.sourceIds) ? record.sourceIds : []);
    return json(
      {
        state: slug,
        year,
        status: (doc && doc.status) || 'verified',
        verifiedAt: (doc && doc.verifiedAt) || null,
        access: stateAccess,
        paid,
        hunt: paid ? record : publicFields(record),
        sources: registry.filter((s) => s && ids.has(s.id)),
      },
      200,
      headers,
    );
  },
});
