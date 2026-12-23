// Hunt data access for /api/hunts.
//
// Static files are public, so full (paid) hunt data must NOT be served from a
// public path. The build writes full data to dist/_data/states/<state>/<year>.json
// (and optionally dist/_data/index.json = { states: { "<slug>": [years...] } }).
// functions/_middleware.js returns 404 for every direct browser request to /_data/*
// (public/_routes.json must include "/_data/*" so those requests reach the middleware).
// env.ASSETS.fetch() reads the asset store directly, bypassing Functions.

// Public (free) fields — must match docs/ARCHITECTURE.md and src/data.mjs publicFields().
export const PUBLIC_FIELDS = [
  'id', 'huntKey', 'state', 'year', 'huntCode', 'name', 'species', 'weapon',
  'residency', 'units', 'seasonStart', 'seasonEnd', 'bagLimit', 'sourceIds',
];

export function publicFields(hunt) {
  const out = {};
  for (const k of PUBLIC_FIELDS) if (k in hunt) out[k] = hunt[k];
  return out;
}

async function fetchAssetJson(context, path) {
  const { env, request } = context;
  if (!env.ASSETS || typeof env.ASSETS.fetch !== 'function') {
    console.warn('[hunts] env.ASSETS is not available');
    return null;
  }
  const res = await env.ASSETS.fetch(new Request(new URL(path, request.url).toString()));
  if (!res.ok) return null;
  const type = res.headers.get('content-type') || '';
  // A missing file can come back as an HTML 404/fallback page; only trust JSON.
  if (type && !type.includes('json')) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function loadIndex(context) {
  const idx = await fetchAssetJson(context, '/_data/index.json');
  return idx && idx.states && typeof idx.states === 'object' ? idx.states : null;
}

export async function loadStateYear(context, state, year) {
  const doc = await fetchAssetJson(context, `/_data/states/${state}/${year}.json`);
  if (!doc || !Array.isArray(doc.hunts)) return null;
  return doc;
}
