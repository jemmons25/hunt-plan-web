// Hunt data access for /api/hunts and /api/hunt.
//
// Static files are public, so paid hunt data must NOT be served from a public path. The build (build.mjs
// emitData) writes paid data under dist/_data/ (layout in docs/ARCHITECTURE.md):
//   /_data/index.json                          { states: { <slug>: [years] } }
//   /_data/<state>/<year>/index.json           { state, year, status, verifiedAt, origin, count, hunts: Row[] }
//   /_data/<state>/<year>/meta.json            the index without hunts
//   /_data/<state>/<year>/hunts/<code>.json    one full HuntYear record (details + appOdds)
//   /_data/<state>/sources.json                Source[]
// functions/_middleware.js returns 404 for every direct browser request to /_data/* (public/_routes.json includes
// "/_*" so those requests reach the middleware). env.ASSETS.fetch() reads the asset store directly. The files
// are AES-256-GCM encrypted at build time (functions/_lib/sealed.js), because the static asset server can still
// be reached with odd spellings of the path; they are decrypted here with PAID_DATA_KEY.
//
// Parsed files are kept per isolate (assets only change with a deploy, which starts new isolates), so a warm
// isolate parses a state index (~0.7 MB) once instead of on every request.

import { slugify } from './public-fields.js';
import { readDataJson } from './sealed.js';

export { PUBLIC_FIELDS, publicFields, slugify, normalizeHuntCode } from './public-fields.js';

// One cache per asset binding (a test that swaps env.ASSETS gets a fresh cache).
const CACHES = new WeakMap();
const CACHE_MAX = 300;

// Sealed paths are decrypted with PAID_DATA_KEY (functions/_lib/sealed.js); plain ones parsed as they are.
const fetchAssetJson = (context, path) => readDataJson(context, path);

async function cachedAssetJson(context, path) {
  const assets = context.env && context.env.ASSETS;
  if (!assets || typeof assets !== "object") return fetchAssetJson(context, path);
  let CACHE = CACHES.get(assets);
  if (!CACHE) CACHES.set(assets, (CACHE = new Map()));
  const key = path;
  if (CACHE.has(key)) {
    const v = CACHE.get(key);
    CACHE.delete(key); // refresh LRU position
    CACHE.set(key, v);
    return v;
  }
  const value = await fetchAssetJson(context, path);
  if (value !== null) {
    CACHE.set(key, value);
    if (CACHE.size > CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
  }
  return value;
}

/** { <slug>: [years] } or null. */
export async function loadIndex(context) {
  const idx = await cachedAssetJson(context, '/_data/index.json');
  return idx && idx.states && typeof idx.states === 'object' ? idx.states : null;
}

/** Latest data year for a state from the index, else `fallback`. */
export async function latestYear(context, slug, fallback = null) {
  const index = await loadIndex(context);
  const years = index && Array.isArray(index[slug]) ? index[slug].filter(Number.isInteger) : [];
  return years.length ? Math.max(...years) : fallback;
}

/** The per-state, per-year index (no details; paid summary fields and the app odds table per hunt). */
export async function loadStateIndex(context, state, year) {
  const doc = await cachedAssetJson(context, `/_data/${state}/${year}/index.json`);
  if (!doc || !Array.isArray(doc.hunts)) return null;
  return doc;
}

/** Every hunt's tool record for a state year (paid; see build.mjs emitData), or null. */
export async function loadToolRecords(context, state, year) {
  const doc = await cachedAssetJson(context, `/_data/${state}/${year}/tools.json`);
  return doc && Array.isArray(doc.hunts) ? doc : null;
}

/** { state, year, status, verifiedAt, origin, count } for a state year, or null. */
export async function loadStateMeta(context, state, year) {
  const doc = await cachedAssetJson(context, `/_data/${state}/${year}/meta.json`);
  return doc && typeof doc === 'object' ? doc : null;
}

/** One full hunt record by hunt code (any case/spacing that slugifies the same), or null. */
export async function loadHuntRecord(context, state, year, code) {
  const file = slugify(code);
  if (!file) return null;
  const doc = await cachedAssetJson(context, `/_data/${state}/${year}/hunts/${file}.json`);
  return doc && typeof doc === 'object' && doc.huntCode !== undefined ? doc : null;
}

/** The app's premium hunts for a state (paid), or null where it has none. */
export async function loadPremiumHunts(context, state) {
  const doc = await cachedAssetJson(context, `/_data/${state}/app/premium-hunts.json`);
  const list = Object.values((doc && doc.files) || {}).map((f) => f && f.premiumHunts).find(Array.isArray);
  return list && list.length ? list : null;
}

/** Source[] for a state ([] when missing). */
export async function loadSources(context, state) {
  const doc = await cachedAssetJson(context, `/_data/${state}/sources.json`);
  return Array.isArray(doc) ? doc : [];
}
