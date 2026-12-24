// GET /api/w/planner?state=<slug>&group=<group file>&part=<n>
// One paid part of the Western planner's inputs for one state and species group (src/plan-emit.mjs: odds records,
// planner history lines and paid hunt_features fields, as the app's planner engine reads them), for users whose
// access includes that state (functions/_lib/western.js plannerAccess: the western states through all_states or
// western, Idaho through its own subscription). The public parts are static files in /data/w/<slug>/planner/.
// → 200 the part's JSON { format, st, group, part, parts, hunts: { <record_id>: { odds, features } }, history: [] }
// Errors: 400 bad input; 404 { code: "no-data" | "not-found" }; 403 { code: "subscription_required" }.
import { getAccess } from '../../_lib/entitlements.js';
import { errorResponse, json, methods } from '../../_lib/http.js';
import { getSession } from '../../_lib/session.js';
import { PLANNER_GROUP_RE, fetchPlannerPart, isPlannerSlug, loadPlannerIndex, plannerAccess } from '../../_lib/western.js';
import * as v from '../../_lib/validate.js';

export const onRequest = methods({
  async GET(context) {
    const params = new URL(context.request.url).searchParams;
    const slug = v.string(params.get('state'), 'state', { max: 40 });
    if (!isPlannerSlug(slug)) return errorResponse(400, 'state must be a Western planner state', { field: 'state' });
    const group = v.string(params.get('group'), 'group', { max: 60 });
    if (!PLANNER_GROUP_RE.test(group)) return errorResponse(400, 'group is not a species group', { field: 'group' });
    const rawPart = params.get('part') ?? '0';
    if (!/^\d{1,3}$/.test(rawPart)) return errorResponse(400, 'part must be a whole number', { field: 'part' });
    const part = Number(rawPart);
    const headers = { 'cache-control': 'private, no-store', vary: 'cookie' };

    const index = await loadPlannerIndex(context, slug);
    if (!index) return errorResponse(404, 'No planner data for this state yet', { code: 'no-data', headers });
    const g = Object.prototype.hasOwnProperty.call(index.groups, group) ? index.groups[group] : null;
    if (!g || part >= Number(g.paid || 0)) return errorResponse(404, 'No such planner part', { code: 'not-found', headers });

    const session = await getSession(context);
    const access = session ? await getAccess(context.env, session.user.id) : null;
    if (plannerAccess(access, slug) !== 'included') {
      return json({ error: 'Subscription required', code: 'subscription_required', state: slug, access: 'locked' }, 403, headers);
    }
    const res = await fetchPlannerPart(context, slug, group, part);
    if (!res) return errorResponse(404, 'No such planner part', { code: 'not-found', headers });
    return new Response(res.body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
  },
});
