// The hunts behind /search/: every state's list, its Pro figures when this visitor has them, and its fees, loaded side by
// side and kept for the page's life. The records, filters and draw figures are the Hunt Explorer's own (finder-core.js,
// finder-fit.js), so both read a hunt the same way. No DOM.

import { hasPaid } from './lib.js';
import { appOddsFor, loadStateList, loadWesternFinderPaid, loadWesternIndex } from './hunt-data.js';
import { fromAppHunt, notPublishedBy, statePool, westernPaidView } from './finder-core.js';
import { fitApp, fitWestern, matchesStrategy, pointsFor, residencyIn, withParty } from './finder-fit.js';
import { costForHunt } from './costs.js';

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

/** One state as the Explorer loads it: { slug, kind: 'ok' | 'unavailable' | 'coming-soon', records, info, entitled, paid, paidMissed, error }. */
export async function loadState(s, today) {
  if (s.source === 'western') {
    const w = await loadWesternIndex(s.slug);
    if (w.kind !== 'ok') return { slug: s.slug, kind: w.kind, records: [], error: w.error };
    const info = { slug: s.slug, name: s.name, agency: w.index.agency || s.agency, hasPoints: s.hasPoints };
    const { records } = statePool(w.index, info, { today });
    let paid = null;
    if (w.access === 'included') {
      let pr = await loadWesternFinderPaid(s.slug);
      if (!pr.ok) pr = await loadWesternFinderPaid(s.slug);
      if (pr.ok) paid = pr.hunts;
    }
    return { slug: s.slug, kind: 'ok', records, info, entitled: !!paid, paid, paidMissed: w.access === 'included' && !paid };
  }
  const r = await loadStateList(s.slug);
  if (r.kind !== 'ok') return { slug: s.slug, kind: r.kind, records: [], error: r.error };
  const info = { slug: s.slug, name: s.name, agency: s.agency, hasPoints: s.hasPoints };
  return { slug: s.slug, kind: 'ok', records: r.hunts.map((h) => fromAppHunt(h, info)), info, entitled: !!r.entitled, paid: null, paidMissed: false };
}

const feeFiles = new Map();
/** A state's fee file (/data/w/<slug>/costs.json), or null when it could not be loaded (asked for again next time). */
export function loadCosts(slug) {
  if (!feeFiles.has(slug)) {
    feeFiles.set(slug, fetch(`/data/w/${slug}/costs.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => { if (!d) feeFiles.delete(slug); return d; }));
  }
  return feeFiles.get(slug);
}

/** The hunt's key in costs.json, and its page: a western hunt's own code, or the app hunt's number as an address. */
export const pageCode = (F) => (F.source === 'western' ? F.urlCode : F.code.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
export const hrefOf = (F) => F.href || `/${F.slug}/hunts/${encodeURIComponent(pageCode(F))}/`;

/** hunt-finder.js appPaidView: Oregon and Idaho Pro figures in the shape the filters read (tests/search.test.mjs keeps the two the same). */
export function appPaidView(F, info) {
  const h = F.raw;
  const D = h.details || {};
  const agency = info.agency || 'the agency';
  return {
    chance: (res, pts) => {
      if (info.hasPoints && (pts === '' || pts === null || pts === undefined)) return { status: 'points_not_entered', pct: null, words: 'Enter your points to see your level.' };
      const o = appOddsFor(F.slug, h, res, info.hasPoints ? pts : 0);
      if (!o) return { status: 'not_published', pct: null, words: notPublishedBy(agency) };
      return { status: 'app', pct: isNum(o.odds) ? Math.round(o.odds * 1000) / 10 : null, appLabel: o.label, words: o.label };
    },
    low: (res) => {
      if (!info.hasPoints) return { skip: 'No preference point system' };
      const x = fitApp(F, null, info, res, 0); // the app's target points for this residency
      if (isNum(x.need)) return { value: x.need, year: h.year };
      const p = h.pointsDrawn && h.pointsDrawn[res === 'nonresident' ? 'nonresident' : 'resident'];
      return p && isNum(p.min) ? { value: p.min, year: h.year } : { skip: `${agency} prints no lowest point level drawn for this hunt` };
    },
    harvest: isNum(h.harvestSuccess) ? { value: Math.round(h.harvestSuccess * 1000) / 10, year: null } : { skip: notPublishedBy(agency) },
    publicLand: isNum(D.publicLandPercent) ? { value: D.publicLandPercent, label: D.publicLandText || null }
      : h.publicShare ? { value: h.publicShare.value, label: h.publicShare.label } : { skip: notPublishedBy(agency) },
    report: (key, res) => (key === 'applicants' ? h.applicants && h.applicants[res] : (h.reports || {})[key]),
    grades: [],
    trophy: [D.bullCowRatio, D.buckDoeRatio].some((v) => v !== null && v !== undefined && v !== '' && v !== 'N/A')
      ? { designation: null, figures: [['Bull:cow ratio', D.bullCowRatio], ['Buck:doe ratio', D.buckDoeRatio]].filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== 'N/A').map(([kind, value]) => ({ kind, value })) }
      : { skip: notPublishedBy(agency) },
  };
}

/**
 * What the filters ask about a hunt, for one filter set `f`: the Explorer's filter context (hunt-finder.js filterCtx)
 * plus cost(F). loaded: Map(slug → loadState()), fees: Map(slug → costs.json), units: Set of bare unit names,
 * memo: a Map the caller keeps while the data is the same.
 */
export function searchCtx({ f, age = null, today, loaded, fees, units, abbrOf, memo }) {
  const once = (key, fn) => { if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); };
  const st = (slug) => loaded.get(slug) || {};
  const res = (F) => residencyIn(f, abbrOf(F.slug));
  const pts = (F) => pointsFor(F, f, res(F));
  const paid = (F) => once(`p|${F.key}`, () => {
    const s = st(F.slug);
    if (!s.entitled || F.twin) return null; // the figures under a number used again are for its later season
    if (F.source === 'western') { const row = s.paid && s.paid[F.urlCode]; return row ? westernPaidView(row, s.info) : null; }
    return hasPaid(F.raw) ? appPaidView(F, s.info) : null;
  });
  const fit = (F) => {
    const s = st(F.slug);
    if (!s.entitled) return null;
    const [r, p] = [res(F), pts(F)];
    return withParty(once(`f|${F.key}|${r}|${p}`, () => (F.source === 'western'
      ? fitWestern(F, s.paid && s.paid[F.urlCode], s.info, r, p)
      : fitApp(F, appOddsFor(F.slug, F.raw, r, p || 0), s.info, r, p))), F, f, r);
  };
  const cost = (F) => {
    const doc = fees && fees.get(F.slug);
    if (!doc) return null;
    if (F.twin) return { total: null, listed: null, why: 'HuntPlan’s price list is for the next season of this hunt number.' };
    const code = pageCode(F);
    const at = doc.hunts[code];
    if (at === undefined) return { total: null, listed: null, why: 'HuntPlan has no fees from the agency tied to this hunt.' };
    const r = res(F) === 'nonresident' ? 'NR' : 'R';
    // Hunts that share a fee set cost the same, so each set is worked out once.
    return once(`c|${F.slug}|${Array.isArray(at) ? at[0] : at}|${r}|${age}`, () => {
      const c = costForHunt(doc, code, { residency: r, ...(age ? { age: 'youth', ageYears: age } : {}) });
      return c ? { total: c.total, listed: c.listed, why: c.unknown.length ? c.unknown[0].reason : null } : { total: null, listed: null, why: 'HuntPlan has no fees from the agency tied to this hunt.' };
    });
  };
  return {
    today, isUnit: (u) => units.has(u), entitled: (slug) => !!st(slug).entitled, paid, fit, res, cost,
    strategy: (F, v) => matchesStrategy(v, fit(F)), overlaps: () => null, savedClash: null,
  };
}
