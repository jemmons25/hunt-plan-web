// Build-time view of verified hunt data for the static pages.
//
// Reads src/data.mjs (owned by the Data area) when it exists. If it doesn't
// exist yet, every state has no verified data and pages show "Data Coming Soon"
// (spec §99). Works whether the data functions are sync or async, because
// everything is resolved once here with top-level await.

import { LIVE_STATES } from './states.mjs';

let mod = null;
try {
  mod = await import('./data.mjs');
} catch (err) {
  const missing = err && err.code === 'ERR_MODULE_NOT_FOUND' && String(err.message).includes('data.mjs');
  if (!missing) throw err;
}

const call = async (name, ...args) => {
  if (!mod || typeof mod[name] !== 'function') return null;
  try {
    return await mod[name](...args);
  } catch (err) {
    // A missing state directory is "no data", not a build failure.
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
};

const arr = (v) => (Array.isArray(v) ? v : []);
const normYear = (y) => (y && typeof y === 'object' ? y : { year: y });

const byState = {};
for (const s of LIVE_STATES) {
  const [sources, years, hunts, year] = await Promise.all([
    call('loadSources', s.slug),
    call('loadStateYears', s.slug),
    call('loadHunts', s.slug),
    call('dataYear', s.slug),
  ]);
  // loadStateYears returns year numbers; status / verifiedAt live in the year file.
  const yearInfo = [];
  for (const y of arr(years).map(normYear).filter((x) => x.year != null)) {
    const file = y.verifiedAt || y.status ? null : await call('loadStateYearFile', s.slug, y.year);
    yearInfo.push(file ? { year: y.year, status: file.status ?? null, verifiedAt: file.verifiedAt ?? null } : y);
  }
  byState[s.slug] = {
    sources: arr(sources),
    years: yearInfo,
    hunts: arr(hunts),
    dataYear: year ?? null,
  };
}

const changelog = arr(await call('loadChangelog'));

export const hasDataModule = !!mod;

/** Verified data for one live state: { sources, years, hunts, dataYear }. */
export const stateData = (slug) => byState[slug] || { sources: [], years: [], hunts: [], dataYear: null };

/** Data year for a state: from verified data, else the registry value (null → Data Coming Soon). */
export const dataYearOf = (s) => stateData(s.slug).dataYear ?? s.dataYear ?? null;

/** Public (free) fields only — spec §97 / ARCHITECTURE. Falls back to the contract's field list. */
const PUBLIC_FIELDS = ['id', 'huntKey', 'state', 'year', 'huntCode', 'name', 'species', 'weapon', 'residency', 'units', 'seasonStart', 'seasonEnd', 'bagLimit', 'tags', 'sourceIds'];
export const publicFields = (h) => {
  if (mod && typeof mod.publicFields === 'function') return mod.publicFields(h);
  const out = {};
  for (const k of PUBLIC_FIELDS) if (h && k in h) out[k] = h[k];
  return out;
};

export const changelogEntries = () =>
  [...changelog].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
