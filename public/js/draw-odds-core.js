// The arithmetic of /draw-odds/ (draw-odds.js), DOM-free so tests/draw-odds.test.mjs runs it in node. The result at a
// hunter's points comes from finder-fit.js, so a hunt says the same thing here and in the Hunt Explorer.
import { emptyFilters, filtersToParams, parseFilters, poolsFor, sexWords, speciesGroup, FEW_APPLICANTS } from './finder-core.js';
import { codeKey } from './compare-core.js';
import { closedTo, fitApp, fitWestern, noDrawing, pointsFor, residencyIn, withParty } from './finder-fit.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Best to worst. The first six are the chart; the others are counted in words beside it. */
export const BANDS = [
  { key: 'all', label: 'Everyone drew', hint: '100%' },
  { key: 'over50', label: 'Over 50% drew', hint: 'more than half' },
  { key: 'mid', label: '10% to 50% drew', hint: '' },
  { key: 'under10', label: 'Under 10% drew', hint: '' },
  { key: 'nobody', label: 'Nobody drew', hint: '0%' },
  { key: 'none', label: 'No figure', hint: 'no one applied at those points, or not published' },
];
export const SIDE = { ask: 'need your points first', party: 'not for your party', nodraw: 'need no drawing' };

/**
 * The list rows to chart: this season's hunts; but for an animal whose hunts all got new numbers (New Mexico), last
 * season's hunts, which hold the results. { list, last: Map(animal → that season) }.
 */
export function seasonRows(all, paid) {
  const now = all.filter((r) => r.current !== false);
  const has = (r) => ((paid && paid[r.code] && paid[r.code].o) || []).some((p) => isNum(p.a) || isNum(p.pub));
  const last = new Map();
  const known = new Set(now.filter(has).map((r) => speciesGroup(r.species)));
  for (const r of all) if (r.current === false && has(r) && !known.has(speciesGroup(r.species))) last.set(speciesGroup(r.species), r.year);
  return { list: all.filter((r) => (last.has(speciesGroup(r.species)) ? r.current === false : r.current !== false)), last };
}

/** The band of a finder-fit.js result. More drawn than applied (some won on a later choice) gives no figure. */
export function bandOf(fit) {
  if (!fit || fit.group === 'unknown') return fit && isNum(fit.pct) ? band(fit.pct) : 'none';
  if (fit.group === 'general') return 'nodraw';
  if (fit.group === 'ask') return 'ask';
  if (fit.group === 'party') return 'party';
  if (isNum(fit.applicants) && isNum(fit.drawn) && fit.drawn > fit.applicants) return 'none';
  if (!isNum(fit.pct)) return fit.under ? 'under10' : 'none';
  if (fit.pct === 0 && fit.drawn > 0) return 'under10';
  return band(fit.pct);
}
const band = (p) => (p >= 100 ? 'all' : p > 50 ? 'over50' : p >= 10 ? 'mid' : p > 0 ? 'under10' : 'nobody');

/** The page's filters from its address: the Hunt Explorer's own names, so a link works on both pages. */
export function readQuery(params, slugs) {
  const p = parseFilters(params, slugs);
  const f = emptyFilters();
  return { ...f, species: p.species, states: p.states, res: p.res === 'nonresident' ? 'nonresident' : '', home: p.home, pts: p.pts, held: p.held };
}
export const pageQuery = (f) => String(filtersToParams({ ...f, sort: 'code' }));
/** The Hunt Explorer with the same choices, best chance first, showing exactly the hunts of one bar (its `drew` filter). */
export const explorerHref = (f, bandKey) => `/hunts/?${filtersToParams({ ...f, sort: 'chance', drew: bandKey })}`;
/** A hunt's name for a list: Colorado names a hunt by its number, so the unit is said instead of the number twice. */
export function namePlus(F) {
  const units = F.units && F.units.length ? `Unit${F.units.length > 1 ? 's' : ''} ${F.units.slice(0, 3).join(', ')}${F.units.length > 3 ? ' and more' : ''}` : '';
  const named = !!F.name && F.name !== F.code && F.name !== F.no;
  return [F.no || '', named ? F.name : '', units && !(named && F.name.includes(units)) && (!named || F.slug === 'nevada') ? units : '', sexWords(F)].filter(Boolean).join(', ') || F.code;
}
/** The hunt's own page. Oregon's and Idaho's rows carry no address: their pages are named by the hunt number in lower case. */
export const pageOf = (F) => F.href || `/${F.slug}/hunts/${encodeURIComponent(F.source === 'western' ? F.urlCode || F.code : codeKey(F.code))}/`;

/** The drawn hunts of one state this hunter may enter: [{ F, fit, band, few, tags, applicants }]. `st` = one loaded state. */
export function rowsFor(st, f, { oddsFor = () => null, applicantsOf = () => null } = {}) {
  const res = residencyIn(f, st.abbr);
  return st.records
    .filter((F) => (!f.species || F.group === f.species) && !closedTo(F, res) && !(st.info && noDrawing(F, res)))
    .map((F) => {
      const pts = pointsFor(F, f, res);
      const paid = st.paid && st.paid[F.urlCode];
      const fit = !st.entitled ? null : withParty(F.source === 'western' ? fitWestern(F, paid, st.info, res, pts) : fitApp(F, oddsFor(F, res, pts), st.info, res, pts), F, f, res);
      const pool = paid ? poolsFor(paid, res).find((p) => isNum(p.a)) : null;
      const t = F.tags || {};
      const own = res === 'nonresident' ? t.NR : t.R;
      const applicants = pool ? pool.a : st.entitled ? applicantsOf(F, res) : null;
      return {
        F, fit, res, band: bandOf(fit),
        few: !!fit && isNum(fit.applicants) && fit.applicants > 0 && fit.applicants < FEW_APPLICANTS,
        tags: pool && pool.r === 'combined' ? t.total ?? null : own ?? t.total ?? null,
        tagsFor: isNum(own) && !(pool && pool.r === 'combined') ? (res === 'nonresident' ? 'nonresident tags' : 'resident tags') : 'tags for everyone',
        applicants: isNum(applicants) ? applicants : null, year: pool ? pool.y : null,
      };
    });
}
export function countBands(rows) {
  const out = { ask: 0, party: 0, nodraw: 0 };
  for (const b of BANDS) out[b.key] = 0;
  for (const r of rows) out[r.band]++;
  return out;
}
/** Best result first; the same result: more applicants first, because it says more. */
export const byResult = (a, b) => (b.fit?.pct ?? -1) - (a.fit?.pct ?? -1) || (b.applicants ?? -1) - (a.applicants ?? -1) || a.F.code.localeCompare(b.F.code, 'en', { numeric: true });

/** Scatter points (log scales): only hunts with at least one tag and one applicant can stand on it. */
export function scatterOf(rows) {
  const on = rows.filter((r) => r.tags > 0 && r.applicants > 0);
  const top = (k) => 10 ** Math.max(1, Math.ceil(Math.log10(Math.max(1, ...on.map((r) => r[k])))));
  const [X, Y] = [top('tags'), top('applicants')];
  const at = (v, max) => Math.round((Math.log10(v) / Math.log10(max)) * 10000) / 100;
  return { X, Y, left: rows.length - on.length, points: on.map((r) => ({ r, x: at(r.tags, X), y: at(r.applicants, Y) })).sort((a, b) => a.x - b.x || a.y - b.y) };
}
export const ticks = (max) => { const out = []; for (let v = 1; v <= max; v *= 10) out.push(v); return out; };
