// HuntPlan data access layer (Node only — uses node:fs).
//
// Reads the verified data files described in docs/ARCHITECTURE.md:
//   data/sources/<state>.json        source registry (Source[])
//   data/states/<state>/<year>.json  { state, year, status, verifiedAt, hunts: HuntYear[] }
//   data/CHANGELOG.json              [{ date, state, year, summary }]
//   data/app/manifest.json           what scripts/sync-app-data.mjs synced from the app repo
//   data/app/<state>/<name>.json     everything else the apps hold (docs/APP-DATA.md)
//
// Only files with status "verified" are returned by default. A state with no
// verified file has no data → callers must show "Data Coming Soon" (spec §99).
// Pass { includeUnverified: true } to see freshly imported, not-yet-verified files
// (admin/preview use only).
//
// Every function takes an optional final `opts` object; `opts.dataDir` overrides
// the data directory (tests). HUNTPLAN_DATA_DIR does the same from the environment.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { applyAgencyUpdates } from './agency-updates.mjs';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_DATA_DIR = join(REPO_ROOT, 'data');

// Source categories, highest priority first (spec §11–12). When two sources disagree
// on a field, the value from the higher-priority category is kept and the conflict
// is recorded on the hunt.
export const SOURCE_CATEGORY_PRIORITY = [
  'regulations',
  'hunt-codes',
  'draw-results',
  'quotas',
  'harvest',
  'units',
  'deadlines',
];

export const DRAW_TYPES = ['preference-point', 'premium-random', 'random', 'other'];
export const RESIDENCIES = ['resident', 'nonresident', 'both'];

// States whose draws use preference points. Every other state must have
// pointsDrawn === null and may not use drawType "preference-point".
export const POINT_STATES = ['oregon'];
export const OREGON_DRAW_TYPES = ['preference-point', 'premium-random'];
// Hunts synced from the OR HuntPlan app (files with an `origin` block) also carry the app's own classification:
// "random" for Oregon's random-only species (bighorn sheep, mountain goat) and "other" for general-season lines.
export const OREGON_APP_DRAW_TYPES = [...OREGON_DRAW_TYPES, 'random', 'other'];

// Free (public) top-level HuntYear fields. `tags` (how many tags the hunt has) is free, as in the apps (Joe,
// 2026-12): only the count, never applicants, tags drawn, odds or harvest.
export const PUBLIC_FIELDS = [
  'id', 'huntKey', 'state', 'year', 'huntCode', 'name', 'species', 'weapon',
  'residency', 'units', 'seasonStart', 'seasonEnd', 'bagLimit', 'tags', 'sourceIds',
];

// ---------------------------------------------------------------------------
// Public vs paid fields inside `hunt.details` (app-synced hunts, docs/APP-DATA.md).
// Allowlist: any detail field not listed here is paid. Matches what the apps show free (hunt list, seasons,
// weapons, bag limits, tag counts, official descriptions, unit, land and access text); draw odds tables, projections,
// harvest/success statistics, point and strategy fields are paid. Tag counts are free (tagsAuthorized<year>,
// tagsIssued2026, residentTags<year>, nonResidentTags<year>, nonResidentTagLimitsByUnit, zoneTagLimits2026,
// tagsPrintedText); the app's modeled preference/random split (modeledPreferenceTags/modeledRandomTags, part of
// its odds model), sameSeasonTagPressure and the tag columns inside odds/history/second-drawing objects stay paid.

export const PUBLIC_DETAIL_FIELDS = new Set([
  'huntNumber', 'huntName', 'huntNameNote', 'species', 'speciesAgency', 'series', 'pointKey', 'state',
  'unitNumber', 'unitName', 'unitCodes', 'huntArea', 'huntAreaCode', 'elkZone', 'elkTag',
  'weaponType', 'weaponTypePrinted', 'agencyWeapon', 'agencyWeaponSource', 'bagLimit', 'seasonStart', 'seasonEnd', 'seasonDatesText', 'seasonDates', 'seasonType', 'season_windows', 'seasonWindows', 'huntYear', 'huntYearNote',
  'tagsIssued2026', 'tagsIssued2026Label', 'tagsIssued2026Source', 'tagsPrintedText',
  'nonResidentTagLimitsByUnit', 'zoneTagLimits2026', 'zoneTagLimits2027',
  'isGeneral', 'isNew', 'isYouth', 'isControlled', 'isExtraTagHunt', 'isOutfitterAllocated', 'isPrivateLandOnly',
  'closedToNonresidents', 'closedToNonresidentsNote', 'huntIdIsAgencyNumber',
  'regulationPage', 'sourcePage', 'sourceFile', 'agencySource', 'restrictionNotes', 'boundaryDescription',
  'specialRequirement', 'specialRequirementSource', 'cwdTestingRequired',
  'officialDescriptionTitle', 'officialDescriptionFull', 'officialDescriptionPreview', 'officialDescriptionSource', 'hasOfficialMap',
  'mapSourceUrl', 'tmaMapUrl', 'travelManagementArea', 'tmaDetails', 'accessNotes', 'conditionalAccessText',
  'publicLandText', 'huntableLandText', 'publicLandPercent', 'huntableLandPercent', 'idfgLandByManager', 'idfgLandByManagerNote',
  'wildernessDetails', 'wildernessAreaNames', 'wildernessRules',
  'legacyHunts', 'legacySummary', 'transitionSource', 'deerTransitionNote', 'newHuntHistoryNote',
  'deerHerdRangeName', 'deerHerdRangeCode', 'deerHerdDataNote', 'deerPopulation2022', 'deerGrowth5Year', 'deerConcernLevel',
  'bullCowRatio', 'buckDoeRatio', 'herdObjectiveStatus', 'estimatedElkPopulation', 'elkSurveyUnit', 'elkDataSource',
  'recapVideoKey', 'shownInApp',
]);
const PUBLIC_DETAIL_PATTERNS = [/^(?:tagsAuthorized|residentTags|nonResidentTags|privateLandWarning|areaChangedFor)\d{4}$/];
export const isPublicDetail = (k) => PUBLIC_DETAIL_FIELDS.has(k) || PUBLIC_DETAIL_PATTERNS.some((re) => re.test(k));

/** Last year's point figures in Oregon's old-hunt notes ("old pts 5", oldPointLabel) are Pro: they are taken out here. */
const POINT_KEY = /point/i;
const freeOf = (v) => (Array.isArray(v) ? v.map(freeOf) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !POINT_KEY.test(k)).map(([k, x]) => [k, freeOf(x)])) : v);
function freeLegacy(k, v) {
  if (k === 'legacyHunts') return freeOf(v);
  const text = String(v ?? '').replace(/,?\s*old pts?\s+[^,;)]*/gi, '').replace(/\s*\(\s*\)/g, '');
  return /\bp(?:oin)?ts?\b/i.test(text) ? null : text;
}

/** Public subset of an app-synced hunt's `details` object. */
export function publicDetails(details) {
  const out = {};
  if (!details || typeof details !== 'object') return out;
  for (const [k, v] of Object.entries(details)) if (isPublicDetail(k)) out[k] = k === 'legacyHunts' || k === 'legacySummary' ? freeLegacy(k, v) : v;
  return out;
}

export function dataDir(opts = {}) {
  return opts.dataDir || process.env.HUNTPLAN_DATA_DIR || DEFAULT_DATA_DIR;
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read ${path}: ${err.message}`);
  }
}

/** Lowercase slug used inside ids and huntKeys: "ELK 1-100" → "elk-1-100". */
export function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Normalized searchable hunt code (spec §8): case, spaces, dashes, dots and underscores ignored. */
export function normalizeHuntCode(code) {
  return String(code ?? '').toUpperCase().replace(/[\s\-_.]+/g, '');
}

export function huntId(state, year, huntCode) {
  return `${state}-${year}-${slugify(huntCode)}`;
}

export function huntKeyFor(state, huntCode) {
  return `${state}-${slugify(huntCode)}`;
}

/** Source[] for a state; [] when the state has no registry file. */
export function loadSources(state, opts = {}) {
  const path = join(dataDir(opts), 'sources', `${state}.json`);
  if (!existsSync(path)) return [];
  const sources = readJson(path);
  if (!Array.isArray(sources)) throw new Error(`${path} must contain an array of sources`);
  return [...sources, ...((loadAgencyUpdates(state, opts) || {}).sources || [])];
}

/** Every Source across all registries, keyed by id. */
export function loadAllSources(opts = {}) {
  const dir = join(dataDir(opts), 'sources');
  const map = new Map();
  if (!existsSync(dir)) return map;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    for (const source of loadSources(file.slice(0, -5), opts)) map.set(source.id, source);
  }
  return map;
}

/** data/agency-updates/<state>.json (src/agency-updates.mjs), or null. */
export function loadAgencyUpdates(state, opts = {}) {
  const path = join(dataDir(opts), 'agency-updates', `${state}.json`);
  return existsSync(path) ? readJson(path) : null;
}

/** Raw file for one state/year, or null when it does not exist (ignores status). */
export function loadStateYearFile(state, year, opts = {}) {
  const path = join(dataDir(opts), 'states', state, `${year}.json`);
  return existsSync(path) ? readJson(path) : null;
}

function isVisible(file, opts) {
  return opts.includeUnverified || file.status === 'verified';
}

/** Sorted (ascending) data years for a state. Verified years only unless opts.includeUnverified. */
export function loadStateYears(state, opts = {}) {
  const dir = join(dataDir(opts), 'states', state);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{4}\.json$/.test(f))
    .map((f) => Number(f.slice(0, 4)))
    .filter((year) => isVisible(loadStateYearFile(state, year, opts), opts))
    .sort((a, b) => a - b);
}

/** Latest verified data year for a state, or null (→ "Data Coming Soon"). */
export function dataYear(state, opts = {}) {
  const years = loadStateYears(state, opts);
  return years.length ? years[years.length - 1] : null;
}

/** HuntYear[] for a state and year (latest data year by default); [] when none. Never mixes years. */
export function loadHunts(state, year, opts = {}) {
  if (year && typeof year === 'object') [opts, year] = [year, undefined];
  const y = year ?? dataYear(state, opts);
  if (y == null) return [];
  const file = loadStateYearFile(state, y, opts);
  if (!file || !isVisible(file, opts)) return [];
  if (!Array.isArray(file.hunts)) return [];
  return applyAgencyUpdates(file.hunts, loadAgencyUpdates(state, opts));
}

/**
 * Copy of a hunt with only the free (public) fields. App-synced hunts also keep the public part of
 * `details` (see PUBLIC_DETAIL_FIELDS); hunts without `details` are unchanged.
 */
export function publicFields(hunt) {
  const out = {};
  for (const key of PUBLIC_FIELDS) if (key in hunt) out[key] = hunt[key];
  if (hunt && hunt.details && typeof hunt.details === 'object') out.details = publicDetails(hunt.details);
  return out;
}

// ---------------------------------------------------------------------------
// App data (data/app/, written by scripts/sync-app-data.mjs; shapes in docs/APP-DATA.md)

/** data/app/manifest.json, or null when the app data has never been synced. */
export function loadAppManifest(opts = {}) {
  const path = join(dataDir(opts), 'app', 'manifest.json');
  return existsSync(path) ? readJson(path) : null;
}

/** One data/app/<state>/<name>.json file (name without ".json"), or null when missing. */
export function loadAppFile(state, name, opts = {}) {
  const file = name.endsWith('.json') ? name : `${name}.json`;
  const path = join(dataDir(opts), 'app', state, file);
  return existsSync(path) ? readJson(path) : null;
}

/** The manifest entry for a state, or null. */
export function appStateInfo(state, opts = {}) {
  const m = loadAppManifest(opts);
  return (m && Array.isArray(m.states) && m.states.find((s) => s.slug === state)) || null;
}

/** Changelog entries, newest first. */
export function loadChangelog(opts = {}) {
  const path = join(dataDir(opts), 'CHANGELOG.json');
  if (!existsSync(path)) return [];
  const entries = readJson(path);
  if (!Array.isArray(entries)) throw new Error(`${path} must contain an array`);
  return entries
    .map((entry, i) => ({ entry, i }))
    .sort((a, b) => (b.entry.date || '').localeCompare(a.entry.date || '') || b.i - a.i)
    .map(({ entry }) => entry);
}

/** States that have a data/states/<state>/ directory. */
export function statesWithData(opts = {}) {
  const dir = join(dataDir(opts), 'states');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

/**
 * Find hunts by official hunt code across all states and data years
 * (normalized match, spec §8). Newest year first. opts.state limits to one state.
 */
export function findByHuntCode(code, opts = {}) {
  const needle = normalizeHuntCode(code);
  if (!needle) return [];
  const states = opts.state ? [opts.state] : statesWithData(opts);
  const matches = [];
  for (const state of states) {
    for (const year of loadStateYears(state, opts)) {
      for (const hunt of loadHunts(state, year, opts)) {
        if (normalizeHuntCode(hunt.huntCode) === needle) matches.push(hunt);
      }
    }
  }
  return matches.sort((a, b) => b.year - a.year || a.state.localeCompare(b.state));
}
