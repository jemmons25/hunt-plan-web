// Entitlement configuration and Access building.
//
// Entitlement IDs are configuration, not logic. The default map is generated
// from the state registry: `state_<slug_with_underscores>` → [slug], plus
// `all_states` → every live state (including states added later).
// The mobile apps' existing entitlements are in APP_ENTITLEMENTS (below): existing OR HuntPlan subscribers own
// RevenueCat entitlement "pro" and keep Oregon access on the website.
// To change or add production entitlement IDs (spec §35), set the optional env var REVENUECAT_ENTITLEMENT_MAP
// to JSON, e.g. {"oregon_premium": ["oregon"], "pro": "all"} (or {"pro": []} to turn the app mapping off),
// which is merged over the defaults.
// A map key may be an entitlement ID or a store product ID; an active entitlement unlocks the states of its
// own ID and of the product it was bought with.

import { getDb, now, parseJsonColumn } from './db.js';
import { fetchSubscriber, isRevenueCatConfigured } from './revenuecat.js';
import { STATES, STATE_SLUGS } from './states.js';

export const ALL = 'all';

export function entitlementIdForState(slug) {
  return `state_${slug.replace(/-/g, '_')}`;
}

/**
 * Entitlements the mobile apps already sell, from each app's own identity file (copied into
 * data/app/<state>/identity.json by scripts/sync-app-data.mjs):
 *   OR HuntPlan — states/or/src/pack/identity.js: REVENUECAT_ENTITLEMENT = 'pro',
 *   REVENUECAT_ENTITLEMENT_ALIASES = ['pro', 'OR Hunt Plan Pro'],
 *   REVENUECAT_PRODUCT_IDS = { monthly: 'orhuntplan_pro_monthly', yearly: 'orhuntplan_pro_yearly' }.
 * The Idaho app (states/id) has no store identity of its own yet; add it here when it ships.
 */
export const APP_ENTITLEMENTS = Object.freeze({
  pro: ['oregon'],
  'OR Hunt Plan Pro': ['oregon'],
  orhuntplan_pro_monthly: ['oregon'],
  orhuntplan_pro_yearly: ['oregon'],
});

export function defaultEntitlementMap(states = STATES) {
  const map = { all_states: ALL };
  for (const s of states) map[entitlementIdForState(s.slug)] = [s.slug];
  const live = new Set(states.map((s) => s.slug));
  for (const [id, slugs] of Object.entries(APP_ENTITLEMENTS)) map[id] = slugs.filter((x) => live.has(x));
  return map;
}

export function entitlementMap(env = {}) {
  const map = defaultEntitlementMap();
  if (env.REVENUECAT_ENTITLEMENT_MAP) {
    try {
      const extra = JSON.parse(env.REVENUECAT_ENTITLEMENT_MAP);
      for (const [id, value] of Object.entries(extra || {})) {
        if (value === ALL) map[id] = ALL;
        else if (Array.isArray(value)) map[id] = value.filter((v) => STATE_SLUGS.includes(v));
      }
    } catch {
      console.error('[entitlements] REVENUECAT_ENTITLEMENT_MAP is not valid JSON; using defaults');
    }
  }
  return map;
}

/**
 * States unlocked by a list of active entitlement IDs: Set of slugs, or ALL. With `entitlements` (the cached
 * shape), the product each entitlement was bought with is looked up in the map too.
 */
export function statesForEntitlements(ids, map, entitlements = {}) {
  const out = new Set();
  const own = (k) => Object.prototype.hasOwnProperty.call(map, k);
  for (const id of ids) {
    const product = entitlements && entitlements[id] && entitlements[id].productId;
    for (const key of [id, product]) {
      if (!key || !own(key)) continue;
      const v = map[key];
      if (v === ALL) return ALL;
      if (Array.isArray(v)) v.forEach((s) => out.add(s));
    }
  }
  return out;
}

/** Normalise RevenueCat v1 `subscriber.entitlements` into our cached shape. */
export function normalizeEntitlements(rcEntitlements) {
  const out = {};
  for (const [id, e] of Object.entries(rcEntitlements || {})) {
    out[id] = {
      expiresDate: e && e.expires_date ? e.expires_date : null,
      graceExpiresDate: e && e.grace_period_expires_date ? e.grace_period_expires_date : null,
      productId: e && e.product_identifier ? e.product_identifier : null,
    };
  }
  return out;
}

/** Entitlement IDs active at `at` (ms). A null expiry means non-expiring (lifetime/promotional). */
export function activeEntitlementIds(entitlements, at = Date.now()) {
  const ids = [];
  for (const [id, e] of Object.entries(entitlements || {})) {
    if (!e) continue;
    if (e.expiresDate == null) {
      ids.push(id);
      continue;
    }
    const exp = Date.parse(e.expiresDate);
    const grace = e.graceExpiresDate ? Date.parse(e.graceExpiresDate) : NaN;
    if (exp > at || grace > at) ids.push(id);
  }
  return ids.sort();
}

/** Human-meaningful plan label: product of the broadest active entitlement. */
export function pickPlan(entitlements, activeIds, map) {
  if (!activeIds.length) return null;
  const all = activeIds.find((id) => map[id] === ALL);
  const chosen =
    all ||
    [...activeIds].sort((a, b) => {
      const ea = entitlements[a].expiresDate ? Date.parse(entitlements[a].expiresDate) : Infinity;
      const eb = entitlements[b].expiresDate ? Date.parse(entitlements[b].expiresDate) : Infinity;
      return eb - ea;
    })[0];
  return entitlements[chosen].productId || chosen;
}

/** Build the contract `Access` object. */
export function buildAccess(activeIds = [], { plan = null, source = 'none', map = defaultEntitlementMap(), entitlements = {} } = {}) {
  const unlocked = statesForEntitlements(activeIds, map, entitlements);
  const states = {};
  for (const s of STATES) {
    if (s.status !== 'available') states[s.slug] = 'coming-soon';
    else states[s.slug] = unlocked === ALL || unlocked.has(s.slug) ? 'included' : 'locked';
  }
  return { states, plan: activeIds.length ? plan : null, source };
}

export const CACHE_TTL_MS = 5 * 60 * 1000;

function accessFromCache(env, entitlements, plan) {
  const map = entitlementMap(env);
  const ids = activeEntitlementIds(entitlements);
  return buildAccess(ids, { plan: plan || pickPlan(entitlements, ids, map), source: 'revenuecat', map, entitlements });
}

/** Store fresh RevenueCat entitlements for a user and return them. */
export async function refreshEntitlements(env, userId) {
  const subscriber = await fetchSubscriber(env, userId);
  const entitlements = normalizeEntitlements(subscriber && subscriber.entitlements);
  const map = entitlementMap(env);
  const plan = pickPlan(entitlements, activeEntitlementIds(entitlements), map);
  await getDb(env)
    .prepare(
      `INSERT INTO entitlement_cache (user_id, entitlements, plan, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET entitlements = excluded.entitlements, plan = excluded.plan, updated_at = excluded.updated_at`,
    )
    .bind(userId, JSON.stringify(entitlements), plan, now())
    .run();
  return { entitlements, plan };
}

/**
 * Access for a signed-in user. Uses the D1 cache when younger than CACHE_TTL_MS
 * (expiry dates are always re-checked against the current time), otherwise
 * asks RevenueCat. If RevenueCat is unreachable, a cached copy is used; with
 * no cache everything is locked. With no RevenueCat key: all locked, source "none".
 */
export async function getAccess(env, userId, { fresh = false } = {}) {
  if (!isRevenueCatConfigured(env) || !userId) return buildAccess([], { source: 'none' });
  const db = getDb(env);
  const row = await db.prepare('SELECT entitlements, plan, updated_at FROM entitlement_cache WHERE user_id = ?').bind(userId).first();
  if (row && !fresh && now() - row.updated_at < CACHE_TTL_MS) {
    return accessFromCache(env, parseJsonColumn(row.entitlements, {}), row.plan);
  }
  try {
    const { entitlements, plan } = await refreshEntitlements(env, userId);
    return accessFromCache(env, entitlements, plan);
  } catch (err) {
    console.error('[entitlements] RevenueCat lookup failed:', err && err.message);
    if (row) return accessFromCache(env, parseJsonColumn(row.entitlements, {}), row.plan);
    return buildAccess([], { source: 'none' });
  }
}
