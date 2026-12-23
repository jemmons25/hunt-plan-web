// GET /api/hunts?state=<slug>&year=<yyyy>[&huntCode=<code>]
// → { state, year, status, verifiedAt, access, paid, hunts }
// Everyone gets public fields. Paid fields are included only when the signed-in
// user's Access for that state is "included" — enforced here, server-side.
// status: "verified"/doc status | "no-data" (no verified file) | "coming-soon" (state not live)
import { getAccess } from '../_lib/entitlements.js';
import { json, methods } from '../_lib/http.js';
import { loadIndex, loadStateYear, publicFields } from '../_lib/hunts.js';
import { getSession } from '../_lib/session.js';
import { getState } from '../_lib/states.js';
import * as v from '../_lib/validate.js';

export const onRequest = methods({
  async GET(context) {
    const params = new URL(context.request.url).searchParams;
    const slug = v.stateSlug(params.get('state'));
    const state = getState(slug);
    let year = v.integer(params.get('year'), 'year', { min: 1990, max: 2100, required: false });
    const huntCode = v.string(params.get('huntCode'), 'huntCode', { max: 60, required: false });

    const session = await getSession(context);
    const access = session ? await getAccess(context.env, session.user.id) : null;
    const stateAccess = state.status !== 'available' ? 'coming-soon' : access ? access.states[slug] || 'locked' : 'locked';
    const headers = { 'cache-control': 'private, no-store', vary: 'cookie' };

    const empty = (status) => json({ state: slug, year: year ?? null, status, verifiedAt: null, access: stateAccess, paid: false, hunts: [] }, 200, headers);
    if (state.status !== 'available') return empty('coming-soon');

    if (year == null) {
      const index = await loadIndex(context);
      const years = index && Array.isArray(index[slug]) ? index[slug].filter(Number.isInteger) : [];
      year = years.length ? Math.max(...years) : state.dataYear;
      if (year == null) return empty('no-data');
    }

    const doc = await loadStateYear(context, slug, year);
    if (!doc) return empty('no-data');

    const paid = stateAccess === 'included';
    let hunts = doc.hunts.filter((h) => h && typeof h === 'object');
    if (huntCode) hunts = hunts.filter((h) => String(h.huntCode).toLowerCase() === huntCode.toLowerCase());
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
      },
      200,
      headers,
    );
  },
});
