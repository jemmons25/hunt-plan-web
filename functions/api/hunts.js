// GET /api/hunts?state=<slug>&year=<yyyy>[&huntCode=<code>]
// → { state, year, status, verifiedAt, access, paid, hunts, sources }
// Reads the per-state index (/_data/<state>/<year>/index.json, ~0.7 MB, kept per isolate), never the full data.
// Everyone gets public fields. Entitled users ("included") get every top-level HuntYear field plus `pointKey`
// and `appOdds` (the app's odds label at each point level for both residencies) — enforced here, server-side.
// Full per-hunt detail (odds tables, projections, history, harvest) is GET /api/hunt.
// status: "verified"/doc status | "no-data" (no verified file) | "coming-soon" (state not live)
import { getAccess } from '../_lib/entitlements.js';
import { json, methods } from '../_lib/http.js';
import { latestYear, loadSources, loadStateIndex, loadToolRecords, normalizeHuntCode, publicFields } from '../_lib/hunts.js';
import { getSession } from '../_lib/session.js';
import { getState } from '../_lib/states.js';
import * as v from '../_lib/validate.js';

export const onRequest = methods({
  async GET(context) {
    const params = new URL(context.request.url).searchParams;
    const slug = v.stateSlug(params.get('state'));
    const state = getState(slug);
    let year = v.integer(params.get('year'), 'year', { min: 1990, max: 2100, required: false });
    const huntCode = v.string(params.get('huntCode'), 'huntCode', { max: 200, required: false });

    const session = await getSession(context);
    const access = session ? await getAccess(context.env, session.user.id) : null;
    const stateAccess = state.status !== 'available' ? 'coming-soon' : access ? access.states[slug] || 'locked' : 'locked';
    const headers = { 'cache-control': 'private, no-store', vary: 'cookie' };

    const empty = (status) => json({ state: slug, year: year ?? null, status, verifiedAt: null, access: stateAccess, paid: false, hunts: [], sources: [] }, 200, headers);
    if (state.status !== 'available') return empty('coming-soon');

    if (year == null) {
      year = await latestYear(context, slug, state.dataYear);
      if (year == null) return empty('no-data');
    }

    const paid = stateAccess === 'included';

    // ?view=tools: every hunt's tool record for the planning tools (engine/tools). Subscribers only.
    if (params.get('view') === 'tools') {
      if (!paid) return json({ error: 'Subscription required', code: 'subscription_required', state: slug, access: stateAccess }, 403, headers);
      const tools = await loadToolRecords(context, slug, year);
      if (!tools) return empty('no-data');
      return json({ state: slug, year, status: tools.status || 'verified', verifiedAt: tools.verifiedAt || null, access: stateAccess, paid: true, hunts: tools.hunts }, 200, headers);
    }

    const doc = await loadStateIndex(context, slug, year);
    if (!doc) return empty('no-data');

    let hunts = doc.hunts.filter((h) => h && typeof h === 'object');
    if (huntCode) {
      const needle = normalizeHuntCode(huntCode);
      hunts = hunts.filter((h) => normalizeHuntCode(h.huntCode) === needle);
    }
    if (!paid) hunts = hunts.map(publicFields);

    return json(
      {
        state: slug,
        year,
        status: doc.status || 'verified',
        verifiedAt: doc.verifiedAt || null,
        access: stateAccess,
        paid,
        hunts,
        sources: await loadSources(context, slug),
      },
      200,
      headers,
    );
  },
});
