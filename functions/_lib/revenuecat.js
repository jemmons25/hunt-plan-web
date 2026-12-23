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
// App User ID = HuntPlan user id (one customer across web, iOS and Android).

import { STATE_SLUGS } from './states.js';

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

/** Delete the RevenueCat customer. Returns 'deleted' | 'not-configured' | 'failed'. Never throws. */
export async function deleteSubscriber(env, appUserId) {
  if (!isRevenueCatConfigured(env)) return 'not-configured';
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
  if (Array.isArray(value)) {
    const s = value.filter((v) => STATE_SLUGS.includes(v));
    return s.length ? [...new Set(s)] : null;
  }
  return null;
}

function strOrNull(v, max = 200) {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

/**
 * REVENUECAT_OFFERINGS_JSON: an array (or { plans: [...] }) of
 *   { id, title, price, period, states: ["oregon"] | "all", storeProductId }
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
      if (ents.some((e) => entitlementMapping[e] === 'all')) states = 'all';
      else {
        const s = new Set();
        ents.forEach((e) => Array.isArray(entitlementMapping[e]) && entitlementMapping[e].forEach((x) => s.add(x)));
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
