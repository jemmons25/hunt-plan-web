// Western states' hunt data for Pages Functions (docs/WESTERN-DATA.md).
//
// build.mjs emitWestern() writes, under the blocked /_data path (functions/_middleware.js returns 404 to
// browsers; Functions read it through env.ASSETS):
//   /_data/w/<slug>/pub/index.json       { slug, st, commit, count, shardSize, shards, codes: { <code>: shard } }
//   /_data/w/<slug>/pub/<shard>.json     { slug, shard, hunts: { <code>: PublicHunt } }
//   /_data/w/<slug>/pub/draws.json       { slug, records: draws.json records }
//   /_data/w/<slug>/paid/<shard>.json    { slug, shard, hunts: { <code>: PaidHunt } }
//   /_data/w/<slug>/paid/state.json      state-level paid lines
// Access: a western state is included only through the all_states entitlement (or anything mapped to "all")
// or the `western` entitlement (functions/_lib/entitlements.js westernIncluded / Access.western).

import { CROSS_STATE_SLUGS as PLANNER_SLUGS, WESTERN_SLUGS, codeSlug } from '../../src/western-slugs.mjs';

export { WESTERN_SLUGS };

// Shards are 0.1–4 MB of JSON; keep only a few parsed per isolate (Workers have 128 MB).
const CACHE_MAX = 8;
const CACHES = new WeakMap();

async function fetchAssetJson(context, path) {
  const { env, request } = context;
  if (!env || !env.ASSETS || typeof env.ASSETS.fetch !== 'function') {
    console.warn('[western] env.ASSETS is not available');
    return null;
  }
  const res = await env.ASSETS.fetch(new Request(new URL(path, request.url).toString()));
  if (!res.ok) return null;
  const type = res.headers.get('content-type') || '';
  if (type && !type.includes('json')) return null; // an HTML 404 / fallback page is not data
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** Parsed JSON from the asset store, kept per isolate (small LRU). */
export async function westernAssetJson(context, path) {
  const assets = context.env && context.env.ASSETS;
  if (!assets || typeof assets !== 'object') return fetchAssetJson(context, path);
  let cache = CACHES.get(assets);
  if (!cache) CACHES.set(assets, (cache = new Map()));
  if (cache.has(path)) {
    const v = cache.get(path);
    cache.delete(path);
    cache.set(path, v);
    return v;
  }
  const value = await fetchAssetJson(context, path);
  if (value !== null) {
    cache.set(path, value);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  }
  return value;
}

export const isWesternSlug = (slug) => WESTERN_SLUGS.includes(slug);

/** A hunt code as the URL gives it, in the stored form (codeSlug), or null when it can't be one. */
export function normalizeWesternCode(code) {
  const c = codeSlug(code);
  return c && c.length <= 80 ? c : null;
}

/** The state's shard index, or null when the state has no western data in this build. */
export async function loadWesternIndex(context, slug) {
  if (!isWesternSlug(slug)) return null;
  const doc = await westernAssetJson(context, `/_data/w/${slug}/pub/index.json`);
  return doc && doc.codes && typeof doc.codes === 'object' ? doc : null;
}

async function fromShard(context, slug, code, side) {
  const index = await loadWesternIndex(context, slug);
  const c = normalizeWesternCode(code);
  if (!index || !c || !Object.prototype.hasOwnProperty.call(index.codes, c)) return null;
  const doc = await westernAssetJson(context, `/_data/w/${slug}/${side}/${index.codes[c]}.json`);
  const rec = doc && doc.hunts && Object.prototype.hasOwnProperty.call(doc.hunts, c) ? doc.hunts[c] : null;
  return rec && typeof rec === 'object' ? rec : null;
}

/** One public hunt record (PublicHunt), or null. */
export const loadWesternHunt = (context, slug, code) => fromShard(context, slug, code, 'pub');

/** One paid hunt record (PaidHunt), or null. Call only after the access check. */
export const loadWesternPaid = (context, slug, code) => fromShard(context, slug, code, 'paid');

/** The state's draws.json records ([] when missing). */
export async function loadWesternDraws(context, slug) {
  if (!isWesternSlug(slug)) return [];
  const doc = await westernAssetJson(context, `/_data/w/${slug}/pub/draws.json`);
  return doc && Array.isArray(doc.records) ? doc.records : [];
}

/** "included" | "locked" for a western state from an Access object (null access → locked). */
export function westernAccess(access, slug) {
  return access && access.western && access.western[slug] === 'included' ? 'included' : 'locked';
}

// ---------------------------------------------------------------------------------------------------------
// The Western planner's paid inputs (src/plan-emit.mjs; GET /api/w/planner). The planner covers the 10 western
// states and Idaho (CROSS_STATE). A western state's planner history and odds are paid exactly like its hunt pages
// (Access.western); Idaho's are paid like Idaho's own hunt data (Access.states.idaho, the Idaho subscription).

export const isPlannerSlug = (slug) => PLANNER_SLUGS.includes(slug);
export const PLANNER_GROUP_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** "included" | "locked" for the planner's paid parts of one state. */
export function plannerAccess(access, slug) {
  if (isWesternSlug(slug)) return westernAccess(access, slug);
  if (slug === 'idaho') return access && access.states && access.states.idaho === 'included' ? 'included' : 'locked';
  return 'locked';
}

/** The state's paid planner index ({ groups: { <file>: { group, paid } } }) or null. */
export async function loadPlannerIndex(context, slug) {
  if (!isPlannerSlug(slug)) return null;
  const doc = await westernAssetJson(context, `/_data/w/${slug}/planner/index.json`);
  return doc && doc.groups && typeof doc.groups === 'object' ? doc : null;
}

/** One paid planner part as the asset store has it (a Response streamed through, never parsed here), or null. */
export async function fetchPlannerPart(context, slug, file, part) {
  const { env, request } = context;
  if (!env || !env.ASSETS || typeof env.ASSETS.fetch !== 'function') return null;
  const res = await env.ASSETS.fetch(new Request(new URL(`/_data/w/${slug}/planner/paid-${file}-${part}.json`, request.url).toString()));
  if (!res.ok) return null;
  const type = res.headers.get('content-type') || '';
  if (type && !type.includes('json')) return null;
  return res;
}
