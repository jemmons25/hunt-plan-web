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

//
// Linked app purchases (docs/APP-LINK.md): an account's access is the union of its own RevenueCat customer
// (App User ID = user id) and every app customer linked to it in app_links ("Use my Pro on the website").

import { STATES as REGISTRY } from '../../src/states.mjs';
import { sha256Hex } from './crypto.js';
import { getDb, iso, now, parseJsonColumn } from './db.js';
import { activePromo } from './promo.js';
import { fetchSubscriber, isRevenueCatConfigured, storePlatform } from './revenuecat.js';
import { STATES, STATE_SLUGS, WESTERN_SLUGS } from './states.js';

export const ALL = 'all';

/**
 * Western HuntPlan (docs/WESTERN-PLAN.md): the 10 western states imported from the app repo are included only
 * through an entitlement mapped to "all" (all_states) or to WESTERN ("western" by default), their own
 * state_<slug> entitlement (state_alaska, …), or a pick plan whose chosen states include them. They never change
 * Access.states (Oregon, Idaho and the registry keep their meaning); their access is
 * Access.western = { <slug>: "included" | "locked" }.
 */
export const WESTERN = 'western';
export const WESTERN_ENTITLEMENT = 'western';

/**
 * "Pick your states" plans (Joe, 2026-12-25: any 3 states for one yearly price). An entitlement mapped to
 * { pick: n } unlocks the n states the account chose on its Account page (table state_picks, /api/picks).
 * The choice is the account's, so the same states open in every app and on the website.
 */
export const PICK_ENTITLEMENT = 'three_states';
export const PICK_COUNT = 3;
/** Days after the first choice (and after each renewal) in which the picks can be changed freely. */
export const PICK_CHANGE_DAYS = 7;

/** Every state a pick plan can choose: the registry's live states and the western states. */
export function pickableSlugs() {
  const out = STATES.filter((s) => s.status === 'available').map((s) => s.slug);
  for (const s of WESTERN_SLUGS) if (!out.includes(s)) out.push(s);
  return out;
}

const isPick = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v) && Number.isInteger(v.pick) && v.pick > 0);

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
  const map = { all_states: ALL, [WESTERN_ENTITLEMENT]: WESTERN, [PICK_ENTITLEMENT]: { pick: PICK_COUNT } };
  for (const s of states) map[entitlementIdForState(s.slug)] = [s.slug];
  // One western state on its own (state_alaska, …): Access.western only, never Access.states.
  for (const slug of WESTERN_SLUGS) map[entitlementIdForState(slug)] = [slug];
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
        else if (value === WESTERN) map[id] = WESTERN;
        else if (isPick(value)) map[id] = { pick: value.pick };
        else if (Array.isArray(value)) map[id] = value.filter((v) => STATE_SLUGS.includes(v) || WESTERN_SLUGS.includes(v));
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
export function statesForEntitlements(ids, map, entitlements = {}, picks = []) {
  const out = new Set();
  const own = (k) => Object.prototype.hasOwnProperty.call(map, k);
  let pickN = 0;
  for (const id of ids) {
    const product = entitlements && entitlements[id] && entitlements[id].productId;
    for (const key of [id, product]) {
      if (!key || !own(key)) continue;
      const v = map[key];
      if (v === ALL) return ALL;
      if (Array.isArray(v)) v.forEach((s) => out.add(s));
      else if (isPick(v)) pickN = Math.max(pickN, v.pick);
    }
  }
  if (pickN) {
    const ok = pickableSlugs();
    (Array.isArray(picks) ? picks : []).filter((s) => ok.includes(s)).slice(0, pickN).forEach((s) => out.add(s));
  }
  return out;
}

/** The largest { pick: n } among the active entitlements (0 when none). */
export function pickAllowance(ids, map, entitlements = {}) {
  const own = (k) => Object.prototype.hasOwnProperty.call(map, k);
  let n = 0;
  for (const id of ids) {
    const product = entitlements && entitlements[id] && entitlements[id].productId;
    for (const key of [id, product]) if (key && own(key) && isPick(map[key])) n = Math.max(n, map[key].pick);
  }
  return n;
}

/** True when the active entitlements include the western states (an "all" or a "western" mapping). */
export function westernIncluded(ids, map, entitlements = {}) {
  const own = (k) => Object.prototype.hasOwnProperty.call(map, k);
  for (const id of ids) {
    const product = entitlements && entitlements[id] && entitlements[id].productId;
    for (const key of [id, product]) {
      if (key && own(key) && (map[key] === ALL || map[key] === WESTERN)) return true;
    }
  }
  return false;
}

/** Normalise RevenueCat v1 `subscriber.entitlements` into our cached shape. */
export function normalizeEntitlements(rcEntitlements) {
  const out = {};
  for (const [id, e] of Object.entries(rcEntitlements || {})) {
    out[id] = {
      expiresDate: e && e.expires_date ? e.expires_date : null,
      graceExpiresDate: e && e.grace_period_expires_date ? e.grace_period_expires_date : null,
      productId: e && e.product_identifier ? e.product_identifier : null,
      purchaseDate: e && e.purchase_date ? e.purchase_date : null,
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
  const all = activeIds.find((id) => map[id] === ALL) || activeIds.find((id) => map[id] === WESTERN);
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
export function buildAccess(activeIds = [], { plan = null, source = 'none', map = defaultEntitlementMap(), entitlements = {}, picks = [] } = {}) {
  const unlocked = statesForEntitlements(activeIds, map, entitlements, picks);
  const states = {};
  for (const s of STATES) {
    if (s.status !== 'available') states[s.slug] = 'coming-soon';
    else states[s.slug] = unlocked === ALL || unlocked.has(s.slug) ? 'included' : 'locked';
  }
  const westernOn = westernIncluded(activeIds, map, entitlements);
  const western = {};
  for (const slug of WESTERN_SLUGS) western[slug] = westernOn || unlocked === ALL || unlocked.has(slug) ? 'included' : 'locked';
  const access = { states, western, plan: activeIds.length ? plan : null, source };
  const n = pickAllowance(activeIds, map, entitlements);
  if (n) {
    const ok = pickableSlugs();
    access.picks = { allowed: n, chosen: (Array.isArray(picks) ? picks : []).filter((s) => ok.includes(s)).slice(0, n) };
  }
  return access;
}

export const CACHE_TTL_MS = 5 * 60 * 1000;

function accessFromCache(env, entitlements, plan, picks = []) {
  const map = entitlementMap(env);
  const ids = activeEntitlementIds(entitlements);
  return buildAccess(ids, { plan: plan || pickPlan(entitlements, ids, map), source: 'revenuecat', map, entitlements, picks });
}

/** The account's chosen states (state_picks row) or null. */
export async function readPicks(env, userId) {
  const row = await getDb(env).prepare('SELECT slugs, first_picked_at, updated_at FROM state_picks WHERE user_id = ?').bind(userId).first();
  if (!row) return null;
  return { slugs: parseJsonColumn(row.slugs, []), firstPickedAt: row.first_picked_at, updatedAt: row.updated_at };
}

/**
 * When the picks may be changed: before the first choice, within PICK_CHANGE_DAYS of it, and within
 * PICK_CHANGE_DAYS of the latest purchase or renewal of the pick plan. → { canChange, changeUntil (ms|null) }
 */
export function pickWindow(entitlements, activeIds, map, picked, at = Date.now()) {
  if (!picked) return { canChange: true, changeUntil: null };
  const own = (k) => Object.prototype.hasOwnProperty.call(map, k);
  const day = 24 * 3600 * 1000;
  let latestPurchase = -Infinity;
  for (const id of activeIds) {
    const e = entitlements[id];
    if (!e) continue;
    if (![id, e.productId].some((k) => k && own(k) && isPick(map[k]))) continue;
    const p = e.purchaseDate ? Date.parse(e.purchaseDate) : NaN;
    if (!Number.isNaN(p)) latestPurchase = Math.max(latestPurchase, p);
  }
  const until = Math.max(picked.firstPickedAt + PICK_CHANGE_DAYS * day, latestPurchase + PICK_CHANGE_DAYS * day);
  return at < until ? { canChange: true, changeUntil: until } : { canChange: false, changeUntil: null };
}

/** The moment an entitlement stops counting (ms): Infinity when it never expires. */
function entitlementEnd(e) {
  if (!e || e.expiresDate == null) return Infinity;
  const exp = Date.parse(e.expiresDate);
  const grace = e.graceExpiresDate ? Date.parse(e.graceExpiresDate) : NaN;
  return Math.max(Number.isNaN(exp) ? -Infinity : exp, Number.isNaN(grace) ? -Infinity : grace);
}

/**
 * Union of several normalized entitlement sets (the account's own customer + linked app customers).
 * When the same entitlement ID appears more than once, the one that lasts longest wins.
 */
export function mergeEntitlements(list) {
  const out = {};
  for (const ents of list) {
    for (const [id, e] of Object.entries(ents || {})) {
      if (!e) continue;
      if (!out[id] || entitlementEnd(e) > entitlementEnd(out[id])) out[id] = { ...e };
    }
  }
  return out;
}

/** True when the entitlements hold an active entitlement that unlocks at least one state. */
export function unlocksAnyState(entitlements, map, at = Date.now()) {
  const ids = activeEntitlementIds(entitlements, at);
  const states = statesForEntitlements(ids, map, entitlements);
  return states === ALL || states.size > 0 || westernIncluded(ids, map, entitlements) || pickAllowance(ids, map, entitlements) > 0;
}

/** RevenueCat IDs of the app purchases linked to an account. */
export async function linkedAppIds(env, userId) {
  const { results } = await getDb(env)
    .prepare('SELECT rc_app_user_id FROM app_links WHERE user_id = ? ORDER BY linked_at')
    .bind(userId)
    .all();
  return (results || []).map((r) => r.rc_app_user_id);
}

/** What one linked app customer holds: { entitlements, active, plan, platform }. */
export function appCustomerSummary(subscriber, map) {
  const entitlements = normalizeEntitlements(subscriber && subscriber.entitlements);
  const ids = activeEntitlementIds(entitlements);
  const active = unlocksAnyState(entitlements, map);
  const plan = active ? pickPlan(entitlements, ids, map) : null;
  const latest = Object.values(entitlements).sort((a, b) => entitlementEnd(b) - entitlementEnd(a))[0];
  return { entitlements, active, plan, platform: storePlatform(subscriber, plan || (latest && latest.productId)) };
}

/**
 * Store fresh RevenueCat entitlements for a user (own customer ∪ linked app customers) and return them.
 * Also records, per linked app, when it was checked and whether it is active now. Throws if any lookup fails
 * (the caller then falls back to the cache), so a RevenueCat outage never removes access that was cached.
 */
export async function refreshEntitlements(env, userId) {
  const db = getDb(env);
  const linked = await linkedAppIds(env, userId);
  const subscribers = await Promise.all([userId, ...linked].map((id) => fetchSubscriber(env, id)));
  const map = entitlementMap(env);
  const own = normalizeEntitlements(subscribers[0] && subscribers[0].entitlements);
  const apps = subscribers.slice(1).map((sub) => appCustomerSummary(sub, map));
  const entitlements = mergeEntitlements([own, ...apps.map((a) => a.entitlements)]);
  const plan = pickPlan(entitlements, activeEntitlementIds(entitlements), map);
  const t = now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO entitlement_cache (user_id, entitlements, plan, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET entitlements = excluded.entitlements, plan = excluded.plan, updated_at = excluded.updated_at`,
      )
      .bind(userId, JSON.stringify(entitlements), plan, t),
    ...linked.map((rcId, i) =>
      db
        .prepare(
          `UPDATE app_links SET last_checked_at = ?, active = ?, plan = ?, platform = COALESCE(?, platform)
            WHERE rc_app_user_id = ? AND user_id = ?`,
        )
        .bind(t, apps[i].active ? 1 : 0, apps[i].plan, apps[i].platform, rcId, userId),
    ),
  ]);
  return { entitlements, plan };
}

/** Short, stable reference to a linked app (the account page never sees the full RevenueCat ID). */
export async function appLinkRef(rcAppUserId) {
  return (await sha256Hex(`app-link:${rcAppUserId}`)).slice(0, 16);
}

const PLATFORM_LABEL = { ios: 'App Store', android: 'Google Play', web: 'Web', other: 'Other store' };

/** Public shape of one app_links row. */
export async function publicAppLink(row) {
  const reg = REGISTRY.find((s) => s.slug === row.state);
  return {
    ref: await appLinkRef(row.rc_app_user_id),
    idEnding: row.rc_app_user_id.slice(-6),
    state: row.state || null,
    stateName: reg ? reg.name : null,
    appName: reg && reg.app ? reg.app.name : null,
    platform: row.platform || null,
    store: row.platform ? PLATFORM_LABEL[row.platform] || null : null,
    active: Boolean(row.active),
    plan: row.plan || null,
    linkedAt: iso(row.linked_at),
    lastCheckedAt: iso(row.last_checked_at),
  };
}

/** Linked app purchases of an account, oldest first, in their public shape. */
export async function listAppLinks(env, userId) {
  const { results } = await getDb(env)
    .prepare('SELECT * FROM app_links WHERE user_id = ? ORDER BY linked_at, rc_app_user_id')
    .bind(userId)
    .all();
  return Promise.all((results || []).map(publicAppLink));
}

/**
 * The site owner's own accounts: OWNER_EMAILS (a Cloudflare secret, comma separated) get every state without a
 * purchase. Kept out of the repository. Sign-up does not check that an email belongs to the person, so the owner
 * creates the account first and only then sets the secret (docs/INSTALL.md §5).
 */
export async function isOwner(env, userId) {
  const emails = String((env && env.OWNER_EMAILS) || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!emails.length || !userId) return false;
  const row = await getDb(env).prepare('SELECT email FROM users WHERE id = ?').bind(userId).first();
  return !!row && emails.includes(String(row.email).toLowerCase());
}

/**
 * Adds a promo code's access (functions/_lib/promo.js) to what the account bought: every live state is included and
 * access.promo = { until: ISO | null }. The plan, its source and its picks stay as they are.
 */
export function withPromo(access, promo) {
  if (!promo) return access;
  const { states, western } = buildAccess(['all_states']);
  return { ...access, states, western, source: access.source === 'none' ? 'promo' : access.source, promo: { until: iso(promo.until) } };
}

/** Access for a signed-in user: the owner's, or what the account bought plus any promo code it used. */
export async function getAccess(env, userId, options = {}) {
  if (await isOwner(env, userId)) return buildAccess(['all_states'], { plan: 'owner', source: 'owner' });
  const [access, promo] = await Promise.all([purchasedAccess(env, userId, options), userId ? activePromo(env, userId) : null]);
  return withPromo(access, promo);
}

/**
 * What the account bought. Uses the D1 cache when younger than CACHE_TTL_MS
 * (expiry dates are always re-checked against the current time), otherwise
 * asks RevenueCat. If RevenueCat is unreachable, a cached copy is used; with
 * no cache everything is locked. With no RevenueCat key: all locked, source "none".
 */
async function purchasedAccess(env, userId, { fresh = false } = {}) {
  if (!isRevenueCatConfigured(env) || !userId) return buildAccess([], { source: 'none' });
  const db = getDb(env);
  const row = await db.prepare('SELECT entitlements, plan, updated_at FROM entitlement_cache WHERE user_id = ?').bind(userId).first();
  const picked = await readPicks(env, userId);
  const picks = picked ? picked.slugs : [];
  if (row && !fresh && now() - row.updated_at < CACHE_TTL_MS) {
    return accessFromCache(env, parseJsonColumn(row.entitlements, {}), row.plan, picks);
  }
  try {
    const { entitlements, plan } = await refreshEntitlements(env, userId);
    return accessFromCache(env, entitlements, plan, picks);
  } catch (err) {
    console.error('[entitlements] RevenueCat lookup failed:', err && err.message);
    if (row) return accessFromCache(env, parseJsonColumn(row.entitlements, {}), row.plan, picks);
    return buildAccess([], { source: 'none' });
  }
}
