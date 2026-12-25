// RevenueCat REST client (server-side only — the secret key never reaches the browser).
//
// - Subscriber (entitlements): GET  /v1/subscribers/{app_user_id}   Bearer REVENUECAT_SECRET_KEY
// - Delete customer:           DELETE /v1/subscribers/{app_user_id}
// - Public plan list (/api/offerings), in order of preference:
//     1. REVENUECAT_OFFERINGS_JSON  — plans you enter yourself (JSON array, see parseOfferingsJson)
//     2. REVENUECAT_PROJECT_ID      — RevenueCat API v2 current offering (key: REVENUECAT_V2_SECRET_KEY
//                                     or REVENUECAT_SECRET_KEY). The v2 API does not return store
//                                     prices, so `price` is null there; the web purchase flow shows
//                                     the real price at checkout.
//     3. nothing configured         — { configured: false, plans: [] }. Never invent plans or prices.
// App User ID = HuntPlan user id for the website's own customer. App purchases (anonymous app customers) are
// linked to an account through app_links (docs/APP-LINK.md) and are only ever read, never deleted, from here.

import { STATE_SLUGS, WESTERN_SLUGS } from './states.js';

const API = 'https://api.revenuecat.com';

export function isRevenueCatConfigured(env) {
  return Boolean(env && env.REVENUECAT_SECRET_KEY);
}

function headers(key) {
  return { authorization: `Bearer ${key}`, accept: 'application/json', 'content-type': 'application/json' };
}

/** v1 subscriber object ({ entitlements, subscriptions, ... }). Throws on HTTP/network errors. */
export async function fetchSubscriber(env, appUserId) {
  const res = await fetch(`${API}/v1/subscribers/${encodeURIComponent(appUserId)}`, {
    headers: headers(env.REVENUECAT_SECRET_KEY),
  });
  if (!res.ok) throw new Error(`RevenueCat subscriber lookup returned HTTP ${res.status}`);
  const body = await res.json();
  return (body && body.subscriber) || {};
}

// ---------------------------------------------------------- app customers
// The mobile apps have no accounts: Purchases.configure({ apiKey }) without an appUserID (app/App.js), so every
// install is a RevenueCat anonymous customer "$RCAnonymousID:<32 lowercase hex>". Only IDs of exactly that shape
// can be linked to a website account. That matters: a website user's own App User ID is their HuntPlan user id
// (a UUID), so accepting any ID would let one account claim another account's web subscription.
export const RC_ANONYMOUS_ID_RE = /^\$RCAnonymousID:[0-9a-f]{32}$/;

export function isAppCustomerId(value) {
  return typeof value === 'string' && RC_ANONYMOUS_ID_RE.test(value);
}

const STORE_PLATFORM = { app_store: 'ios', mac_app_store: 'ios', play_store: 'android', stripe: 'web', rc_billing: 'web', paddle: 'web' };

/**
 * Store of a subscriber's purchase ('ios' | 'android' | 'web' | 'other' | null), from RevenueCat's
 * `subscriptions[product].store` (or `non_subscriptions`), preferring the given product.
 */
export function storePlatform(subscriber, productId) {
  const subs = (subscriber && subscriber.subscriptions) || {};
  const store = (s) => (s && typeof s.store === 'string' ? STORE_PLATFORM[s.store] || 'other' : null);
  if (productId && subs[productId]) return store(subs[productId]);
  for (const s of Object.values(subs)) if (store(s)) return store(s);
  for (const list of Object.values((subscriber && subscriber.non_subscriptions) || {})) {
    if (Array.isArray(list)) for (const s of list) if (store(s)) return store(s);
  }
  return null;
}

/** Delete the RevenueCat customer. Returns 'deleted' | 'not-configured' | 'failed'. Never throws. */
export async function deleteSubscriber(env, appUserId) {
  if (!isRevenueCatConfigured(env)) return 'not-configured';
  // Never delete an app's customer: it holds the app subscription on the phone (docs/APP-LINK.md).
  if (isAppCustomerId(appUserId)) return 'skipped';
  try {
    const res = await fetch(`${API}/v1/subscribers/${encodeURIComponent(appUserId)}`, {
      method: 'DELETE',
      headers: headers(env.REVENUECAT_SECRET_KEY),
    });
    // 404 = RevenueCat never had this customer: nothing to delete.
    if (res.ok || res.status === 404) return 'deleted';
    console.error(`[revenuecat] delete subscriber returned HTTP ${res.status}`);
    return 'failed';
  } catch (err) {
    console.error('[revenuecat] delete subscriber failed:', err && err.message);
    return 'failed';
  }
}

// ---------------------------------------------------------------- offerings

function cleanStates(value) {
  if (value === 'all') return 'all';
  // A "pick your states" plan: { pick: 3 } (the buyer chooses the states on their Account page).
  if (value && typeof value === 'object' && !Array.isArray(value) && Number.isInteger(value.pick) && value.pick > 0 && value.pick <= 50) {
    return { pick: value.pick };
  }
  if (Array.isArray(value)) {
    const s = value.filter((v) => STATE_SLUGS.includes(v) || WESTERN_SLUGS.includes(v));
    return s.length ? [...new Set(s)] : null;
  }
  return null;
}

function strOrNull(v, max = 200) {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

/**
 * REVENUECAT_OFFERINGS_JSON: an array (or { plans: [...] }) of
 *   { id, title, price, period, states: ["oregon"] | "all" | { pick: 3 }, storeProductId }
 * `price` is the display string exactly as charged (e.g. "$29.99"). Invalid entries are dropped.
 */
export function parseOfferingsJson(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    console.error('[offerings] REVENUECAT_OFFERINGS_JSON is not valid JSON');
    return [];
  }
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.plans) ? raw.plans : [];
  const plans = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const id = strOrNull(p.id, 100);
    const title = strOrNull(p.title);
    const states = cleanStates(p.states);
    if (!id || !title || !states) {
      console.error('[offerings] dropping invalid plan entry', id || '(no id)');
      continue;
    }
    plans.push({
      id,
      title,
      price: strOrNull(p.price, 40),
      period: strOrNull(p.period, 40),
      states,
      storeProductId: strOrNull(p.storeProductId, 200),
    });
  }
  return plans;
}

const PERIODS = { P1W: 'week', P1M: 'month', P3M: '3 months', P6M: '6 months', P1Y: 'year' };

function items(listish) {
  if (Array.isArray(listish)) return listish;
  if (listish && Array.isArray(listish.items)) return listish.items;
  return [];
}

async function v2Get(key, path) {
  const res = await fetch(`${API}/v2${path}`, { headers: headers(key) });
  if (!res.ok) throw new Error(`RevenueCat v2 ${path.split('?')[0]} returned HTTP ${res.status}`);
  return res.json();
}

/** Map RevenueCat v2 offerings + entitlements responses to the public plan list. */
export function plansFromV2(offeringsBody, entitlementsBody, entitlementMapping) {
  const offerings = items(offeringsBody);
  const offering = offerings.find((o) => o && o.is_current) || offerings[0];
  if (!offering) return [];

  // product id → set of entitlement lookup keys
  const productEntitlements = new Map();
  for (const ent of items(entitlementsBody)) {
    for (const prod of items(ent.products)) {
      const pid = prod && (prod.id || (prod.product && prod.product.id));
      if (!pid) continue;
      if (!productEntitlements.has(pid)) productEntitlements.set(pid, new Set());
      productEntitlements.get(pid).add(ent.lookup_key);
    }
  }

  const metaStates = (offering.metadata && offering.metadata.states) || {};
  const plans = [];
  for (const pkg of items(offering.packages)) {
    const product = items(pkg.products).map((p) => (p && p.product) || p).find((p) => p && p.id);
    let states = cleanStates(metaStates[pkg.lookup_key]);
    if (!states && product) {
      const ents = [...(productEntitlements.get(product.id) || [])];
      const pickOf = (e) => entitlementMapping[e] && typeof entitlementMapping[e] === 'object' && !Array.isArray(entitlementMapping[e]) ? entitlementMapping[e].pick : 0;
      const pick = Math.max(0, ...ents.map(pickOf).filter(Number.isInteger));
      if (ents.some((e) => entitlementMapping[e] === 'all')) states = 'all';
      else if (pick > 0) states = { pick };
      else {
        const s = new Set();
        ents.forEach((e) => Array.isArray(entitlementMapping[e]) && entitlementMapping[e].forEach((x) => s.add(x)));
        // An entitlement mapped to "western" (entitlements.js WESTERN) unlocks the western states.
        if (ents.some((e) => entitlementMapping[e] === 'western')) WESTERN_SLUGS.forEach((x) => s.add(x));
        states = s.size ? [...s] : null;
      }
    }
    if (!states) continue; // a package that unlocks nothing HuntPlan knows about is not a HuntPlan plan
    const duration = product && product.subscription && product.subscription.duration;
    plans.push({
      id: strOrNull(pkg.lookup_key, 100) || strOrNull(pkg.id, 100),
      title: strOrNull(pkg.display_name) || strOrNull(product && product.display_name) || pkg.lookup_key,
      price: null,
      period: duration ? PERIODS[duration] || duration : null,
      states,
      storeProductId: strOrNull(product && product.store_identifier, 200),
    });
  }
  return plans;
}

let offeringsCache = null; // { at, key, value }
const OFFERINGS_TTL_MS = 5 * 60 * 1000;

export function _resetOfferingsCache() {
  offeringsCache = null;
}

/** → { configured: boolean, plans: [...] } */
export async function getOfferings(env, entitlementMapping) {
  if (env.REVENUECAT_OFFERINGS_JSON) {
    const plans = parseOfferingsJson(env.REVENUECAT_OFFERINGS_JSON);
    return { configured: plans.length > 0, plans };
  }
  const key = env.REVENUECAT_V2_SECRET_KEY || env.REVENUECAT_SECRET_KEY;
  if (!env.REVENUECAT_PROJECT_ID || !key) return { configured: false, plans: [] };

  const cacheKey = env.REVENUECAT_PROJECT_ID;
  if (offeringsCache && offeringsCache.key === cacheKey && Date.now() - offeringsCache.at < OFFERINGS_TTL_MS) {
    return offeringsCache.value;
  }
  const pid = encodeURIComponent(env.REVENUECAT_PROJECT_ID);
  try {
    const [offerings, entitlements] = await Promise.all([
      v2Get(key, `/projects/${pid}/offerings?expand=items.package.product&limit=50`),
      v2Get(key, `/projects/${pid}/entitlements?expand=items.product&limit=100`),
    ]);
    const plans = plansFromV2(offerings, entitlements, entitlementMapping);
    const value = { configured: plans.length > 0, plans };
    offeringsCache = { at: Date.now(), key: cacheKey, value };
    return value;
  } catch (err) {
    console.error('[offerings] RevenueCat v2 lookup failed:', err && err.message);
    return { configured: false, plans: [], error: 'Plans are temporarily unavailable' };
  }
}
