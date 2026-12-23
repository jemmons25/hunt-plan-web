// HuntPlan data access layer (Node only — uses node:fs).
//
// Reads the verified data files described in docs/ARCHITECTURE.md:
//   data/sources/<state>.json        source registry (Source[])
//   data/states/<state>/<year>.json  { state, year, status, verifiedAt, hunts: HuntYear[] }
//   data/CHANGELOG.json              [{ date, state, year, summary }]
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

export const PUBLIC_FIELDS = [
  'id', 'huntKey', 'state', 'year', 'huntCode', 'name', 'species', 'weapon',
  'residency', 'units', 'seasonStart', 'seasonEnd', 'bagLimit', 'sourceIds',
];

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
  return sources;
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
  return Array.isArray(file.hunts) ? file.hunts : [];
}

/** Copy of a hunt with only the free (public) fields. */
export function publicFields(hunt) {
  const out = {};
  for (const key of PUBLIC_FIELDS) if (key in hunt) out[key] = hunt[key];
  return out;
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
