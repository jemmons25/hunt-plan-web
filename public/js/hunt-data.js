// Hunt data loader shared by the Hunt Finder, Compare and the Five-Year Planner.
// Contract (docs/ARCHITECTURE.md "Hunt data in the browser"):
//   public list   GET /data/index.json, /data/<state>/<year>.json, /data/sources/<state>.json   (static, cacheable)
//   paid summary  GET /api/hunts?state=&year=   only when /api/me says the state is "included" (merged by hunt id)
//   paid detail   GET /api/hunt?state=&code=    one hunt: public fields always, the full app record when entitled
// The app's odds labels come from the engine (engine/oregon.js, engine/idaho.js — ported from the apps) using the
// table the API sends (`appOdds`) or the full record (`details`). Nothing is estimated in the browser.

import { api, getMe, isNum, fmtSeason, listFrom } from './lib.js';
import { getAdapter } from '/engine/index.js';
import { appOddsLabelFromTable, appResidency, hasAppRecord } from '/engine/common.js';
import { unpackRows } from './pack.js';

const cache = new Map();

async function getJSON(path) {
  try {
    const res = await fetch(path, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

let indexPromise = null;
const dataIndex = () => (indexPromise ||= getJSON('/data/index.json').then((d) => (d && d.states) || null));

/** Access to a state from /api/me: "included" | "locked" | "coming-soon" | null (signed out / unavailable). */
export async function accessFor(slug) {
  const me = await getMe();
  return me && me.access && me.access.states ? me.access.states[slug] || 'locked' : null;
}

/**
 * Load one state's hunts. Resolves to { state, kind, hunts, year, sources, verifiedAt, entitled, access, error }:
 * kind 'ok' | 'coming-soon' (no verified data) | 'unavailable'. Paid rows (when entitled) are merged into the
 * public rows by id, so `details` keeps the public detail fields and `appOdds` / tags / counts are added.
 */
export function loadStateHunts(slug) {
  if (!cache.has(slug)) cache.set(slug, load(slug));
  return cache.get(slug);
}

/**
 * The same for a list of hunts (Hunt Explorer, Search, Draw Odds): /data/w/<slug>/list.json, a small packed file without
 * the long texts one hunt's own details show (src/list-emit.mjs). An older build without the file gives the full list.
 */
export function loadStateList(slug) {
  const key = `list|${slug}`;
  if (!cache.has(key)) cache.set(key, load(slug, { list: true }));
  return cache.get(key);
}
const listFile = (slug) => getJSON(`/data/w/${encodeURIComponent(slug)}/list.json`);
async function appListFile(slug) {
  const d = await listFile(slug);
  if (!d || !d.hunts || !d.details || !d.hunts.k) return null;
  const details = unpackRows(d.details);
  return { ...d, details: undefined, hunts: unpackRows(d.hunts).map((h, i) => ({ ...h, details: details[i] })) };
}

async function load(slug, { list = false } = {}) {
  const base = { state: slug, hunts: [], year: null, sources: {}, verifiedAt: null, entitled: false, access: null, error: null };
  const idx = await dataIndex();
  const years = idx && Array.isArray(idx[slug]) ? idx[slug] : null;
  if (idx && (!years || !years.length)) return { ...base, kind: 'coming-soon' };
  const year = years ? Math.max(...years) : null;
  const [pub, sources, access] = await Promise.all([
    year ? (list ? appListFile(slug).then((d) => (d && d.year === year ? d : getJSON(`/data/${slug}/${year}.json`))) : getJSON(`/data/${slug}/${year}.json`)) : null,
    getJSON(`/data/sources/${slug}.json`),
    accessFor(slug),
  ]);
  const srcMap = {};
  for (const s of Array.isArray(sources) ? sources : []) if (s && s.id) srcMap[s.id] = s;

  let hunts = pub && Array.isArray(pub.hunts) ? pub.hunts : null;
  let meta = pub || {};
  let entitled = false;
  if (access === 'included' || !hunts) {
    // Signed-in subscriber: add the paid summary. Static files missing (e.g. old build): the API is the fallback.
    const qs = new URLSearchParams({ state: slug });
    if (year) qs.set('year', year);
    const r = await api(`/api/hunts?${qs}`);
    if (r.ok && r.data) {
      entitled = !!r.data.paid;
      const rows = listFrom(r.data, 'hunts');
      for (const s of listFrom(r.data, 'sources')) if (s && s.id && !srcMap[s.id]) srcMap[s.id] = s;
      if (!hunts) { hunts = rows; meta = r.data; }
      else if (entitled) {
        const byId = new Map(rows.map((h) => [h.id, h]));
        hunts = hunts.map((h) => (byId.has(h.id) ? { ...h, ...byId.get(h.id), details: h.details } : h));
      }
    } else if (!hunts) {
      return { ...base, kind: r.status === 404 ? 'coming-soon' : 'unavailable', error: r.error };
    }
  }
  // The apps hide some lines (Idaho mountain lion and gray wolf); hide them here too.
  if (hunts) hunts = hunts.filter((h) => !(h.details && h.details.shownInApp === false));
  if (!hunts || !hunts.length) return { ...base, kind: 'coming-soon' };
  return {
    ...base,
    kind: meta.status === 'coming-soon' ? 'coming-soon' : 'ok',
    hunts,
    year: meta.year || year,
    verifiedAt: meta.verifiedAt || null,
    sources: srcMap,
    entitled,
    access,
  };
}

/** GET /api/hunt for one hunt (never throws). Resolves to { ok, paid, access, hunt, sources, error }. */
export async function loadHuntDetail(slug, hunt) {
  const qs = new URLSearchParams({ state: slug, code: hunt.huntCode });
  if (hunt.year) qs.set('year', hunt.year);
  const r = await api(`/api/hunt?${qs}`);
  if (!r.ok || !r.data || !r.data.hunt) return { ok: false, paid: false, error: r.error || 'Data unavailable' };
  return { ok: true, paid: !!r.data.paid, access: r.data.access, hunt: r.data.hunt, sources: r.data.sources || [] };
}

/** Season wording: structured dates when the data has them, else the app's season text. */
export function seasonText(h) {
  if (h && (h.seasonStart || h.seasonEnd)) return fmtSeason(h.seasonStart, h.seasonEnd);
  const d = (h && h.details) || {};
  if (d.seasonDatesText) return String(d.seasonDatesText);
  if (Array.isArray(d.seasonDates) && d.seasonDates.length) {
    return d.seasonDates.map((s) => [s.open, s.close].filter(Boolean).join(' – ') || s.text || '').filter(Boolean).join('; ') || fmtSeason(null, null);
  }
  return fmtSeason(null, null);
}

/**
 * The app's odds for a hunt at a residency and point level: { label, odds (0..1|null), basis, confidence } or null
 * when no paid data is loaded. Uses the full record when present (exact app wording), else the label table.
 */
export function appOddsFor(slug, h, residency, points) {
  const adapter = getAdapter(slug);
  if (!adapter || !h) return null;
  const res = residency === 'nonresident' ? 'nonresident' : 'resident';
  const p = adapter.hasPoints ? Math.max(0, Math.floor(Number(points) || 0)) : 0;
  if (hasAppRecord(h) && typeof adapter.appOdds === 'function') {
    const r = adapter.appOdds(h.details, p, res);
    const rec = (h.details.projected2027ByResidency || {})[res === 'nonresident' ? 'Nonresident' : 'Resident'];
    return { label: r.label, basis: rec && rec.workedOut ? rec.workedOut : r.detail, ...pctOf(r.label) };
  }
  if (h.appOdds) {
    const label = appOddsLabelFromTable(h.appOdds, res, p);
    return label === null ? null : { label, basis: '', ...pctOf(label) };
  }
  return null;
}

/** True when the record carries the paid app detail (from /api/hunt with access). */
export const hasPaidDetail = (h) => hasAppRecord(h);

function pctOf(label) {
  const m = /^(\d+(?:\.\d+)?)%$/.exec(String(label || ''));
  return { odds: m ? Math.min(100, Number(m[1])) / 100 : null };
}

/** The app's target points (resident/nonresident) from the table, or null. */
export function targetPointsFor(h, residency) {
  const t = h && h.appOdds && h.appOdds.target;
  const v = t ? t[appResidency(residency)] : null;
  return isNum(v) ? v : null;
}

/* ------------------------------------------------------------ western states -- */
// The 10 western states (docs/WESTERN-DATA.md): the public Hunt Finder list is /data/w/<slug>/list.json (static,
// loaded only when the state is picked; the packed form of index.json, src/list-emit.mjs); the Pro filter figures come from GET /api/w/finder?state=<slug>, asked
// for only when /api/me says the state is included (Access.western), never put in a public file.

const westernCache = new Map();
const westernPaidCache = new Map();

/** Access to a western state from /api/me: "included" | "locked" | null (signed out / unavailable). */
export async function westernAccessFor(slug) {
  const me = await getMe();
  return me && me.access ? ((me.access.western || {})[slug] === 'included' ? 'included' : 'locked') : null;
}

/**
 * One western state's Hunt Finder list. Resolves to { state, kind: 'ok' | 'coming-soon' | 'unavailable', index,
 * access, error }. `index` = { slug, st, agency, count, hunts: rows, earlier: rows, deadlines: { <draw_id>: … } }.
 */
export function loadWesternIndex(slug) {
  if (!westernCache.has(slug)) {
    westernCache.set(slug, (async () => {
      const read = listFile(slug).then((d) => (d && d.hunts && d.hunts.k ? { ...d, hunts: unpackRows(d.hunts), earlier: unpackRows(d.earlier) } : getJSON(`/data/w/${encodeURIComponent(slug)}/index.json`)));
      const [index, access] = await Promise.all([read, westernAccessFor(slug)]);
      if (!index || !Array.isArray(index.hunts)) {
        westernCache.delete(slug); // allow a retry
        return { state: slug, kind: 'unavailable', index: null, access, error: 'Data unavailable' };
      }
      return { state: slug, kind: index.hunts.length ? 'ok' : 'coming-soon', index, access, error: null };
    })());
  }
  return westernCache.get(slug);
}

/** Pro filter figures for a western state: { ok, hunts: { <code>: row } } (GET /api/w/finder), never throws. */
export function loadWesternFinderPaid(slug) {
  if (!westernPaidCache.has(slug)) {
    westernPaidCache.set(slug, api(`/api/w/finder?${new URLSearchParams({ state: slug })}`).then((r) => {
      if (r.ok && r.data && r.data.paid && r.data.hunts) return { ok: true, hunts: r.data.hunts };
      westernPaidCache.delete(slug);
      return { ok: false, hunts: null, error: r.error, status: r.status };
    }));
  }
  return westernPaidCache.get(slug);
}
