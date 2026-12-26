// /api/picks (session required): the states an account chose for a "pick your states" plan (any 3 states for one
// yearly price, Joe 2026-12-25). The plan is a RevenueCat entitlement mapped to { pick: n }
// (functions/_lib/entitlements.js); the choice is stored on the account (table state_picks), so the same states open
// in every app and on the website.
//   GET               → Picks
//   PUT { states }    → Picks   (1 to n state slugs from `pickable`; refused once the change window has closed)
// Picks = { allowed: n (0 = no pick plan), chosen: [slug], pickable: [{ slug, name }], canChange: boolean,
//           changeUntil: ISO | null, changeDays }
// Picks can be changed freely before the first choice, for 7 days after it, and for 7 days after each renewal.
import { getDb, iso, now } from '../_lib/db.js';
import {
  PICK_CHANGE_DAYS, activeEntitlementIds, entitlementMap, getAccess, pickAllowance, pickWindow, pickableSlugs, readPicks,
  refreshEntitlements,
} from '../_lib/entitlements.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { isRevenueCatConfigured } from '../_lib/revenuecat.js';
import { LIMITS, rateLimit } from '../_lib/ratelimit.js';
import { requireSession } from '../_lib/session.js';
import { STATES } from '../_lib/states.js';

Object.assign(LIMITS, { 'picks-write': LIMITS['picks-write'] || { limit: 30, windowSec: 600 } });

function pickableList() {
  return pickableSlugs().map((slug) => ({ slug, name: (STATES.find((s) => s.slug === slug) || {}).name || slug }));
}

/** Current entitlements straight from RevenueCat (a change of picks must not rest on a stale cache). */
async function currentEntitlements(env, userId) {
  if (!isRevenueCatConfigured(env)) return {};
  try {
    return (await refreshEntitlements(env, userId)).entitlements;
  } catch (err) {
    console.error('[picks] RevenueCat lookup failed:', err && err.message);
    throw new HttpError(503, 'Subscriptions can’t be checked right now. Try again in a minute.');
  }
}

async function picksState(env, userId, entitlements) {
  const map = entitlementMap(env);
  const ids = activeEntitlementIds(entitlements);
  const allowed = pickAllowance(ids, map, entitlements);
  const picked = await readPicks(env, userId);
  const ok = pickableSlugs();
  const chosen = picked ? picked.slugs.filter((s) => ok.includes(s)) : [];
  const win = pickWindow(entitlements, ids, map, picked);
  return {
    allowed,
    chosen: allowed ? chosen.slice(0, allowed) : chosen,
    pickable: pickableList(),
    canChange: allowed > 0 && win.canChange,
    changeUntil: win.changeUntil ? iso(win.changeUntil) : null,
    changeDays: PICK_CHANGE_DAYS,
    picked,
  };
}

const publicShape = ({ picked, ...rest }) => rest;

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    const entitlements = await currentEntitlements(context.env, user.id);
    return json(publicShape(await picksState(context.env, user.id, entitlements)));
  },

  async PUT(context) {
    const { user } = await requireSession(context);
    await rateLimit(context, 'picks-write', user.id);
    const body = await readJson(context.request);
    const raw = body && body.states;
    if (!Array.isArray(raw)) throw new HttpError(400, 'states must be a list of states', { field: 'states' });

    const entitlements = await currentEntitlements(context.env, user.id);
    const st = await picksState(context.env, user.id, entitlements);
    if (!st.allowed) throw new HttpError(403, 'Choosing states needs an active 3-state plan.', { code: 'no_pick_plan' });
    if (!st.canChange) {
      throw new HttpError(409, 'Your states are set until your plan renews. You can change them for 7 days after each renewal.', { code: 'picks_locked' });
    }

    const ok = pickableSlugs();
    const states = [];
    for (const s of raw) {
      if (typeof s !== 'string' || !ok.includes(s)) throw new HttpError(400, 'One of the states is not a HuntPlan state', { field: 'states' });
      if (!states.includes(s)) states.push(s);
    }
    if (!states.length) throw new HttpError(400, 'Choose at least one state', { field: 'states' });
    if (states.length > st.allowed) throw new HttpError(400, `Your plan includes ${st.allowed} states`, { field: 'states' });

    const t = now();
    await getDb(context.env)
      .prepare(
        `INSERT INTO state_picks (user_id, slugs, first_picked_at, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET slugs = excluded.slugs, updated_at = excluded.updated_at`,
      )
      .bind(user.id, JSON.stringify(states), t, t)
      .run();

    const after = await picksState(context.env, user.id, entitlements);
    return json({ ...publicShape(after), access: await getAccess(context.env, user.id) });
  },
});
