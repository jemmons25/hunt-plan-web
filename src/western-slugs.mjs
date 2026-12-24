// The western states whose data comes from the app repo's one-format files (state-data/<st>/app/*.json and
// planner-data/<st>/planner.json), imported by scripts/sync-western-data.mjs. Plain data, no imports, so the
// build, the loader (src/western-data.mjs) and Pages Functions (functions/_lib/western.js) all share it.
//
// WESTERN: the 10 new states (hunt pages from these files).
// CROSS_STATE: WESTERN plus Idaho. Idaho's draws, glossary, regulations and planner are imported for the
// cross-state pages, but Idaho's hunt pages stay on the Idaho app pack (data/states/idaho).

export const WESTERN = Object.freeze([
  { st: 'ak', slug: 'alaska', name: 'Alaska' },
  { st: 'az', slug: 'arizona', name: 'Arizona' },
  { st: 'ca', slug: 'california', name: 'California' },
  { st: 'co', slug: 'colorado', name: 'Colorado' },
  { st: 'mt', slug: 'montana', name: 'Montana' },
  { st: 'nm', slug: 'new-mexico', name: 'New Mexico' },
  { st: 'nv', slug: 'nevada', name: 'Nevada' },
  { st: 'ut', slug: 'utah', name: 'Utah' },
  { st: 'wa', slug: 'washington', name: 'Washington' },
  { st: 'wy', slug: 'wyoming', name: 'Wyoming' },
]);

export const CROSS_STATE = Object.freeze([...WESTERN, { st: 'id', slug: 'idaho', name: 'Idaho', huntPagesFromAppPack: true }]);

export const WESTERN_SLUGS = Object.freeze(WESTERN.map((s) => s.slug));
export const CROSS_STATE_SLUGS = Object.freeze(CROSS_STATE.map((s) => s.slug));

/** Hunts per shard in dist/_data/w/<slug>/{pub,paid}/<shard>.json. */
export const WESTERN_SHARD_SIZE = 100;

/** Shard file name for shard number n: "000", "001", ... */
export const shardName = (n) => String(n).padStart(3, '0');

/** The URL-safe form used for hunt codes: lower case, every run of other characters → "-", no leading/trailing "-". */
export function codeSlug(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
