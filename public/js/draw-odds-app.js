// What /draw-odds/ and the Hunt Explorer both need to put a hunt in the same bar: Oregon's applicants by point level
// (asked for once a state is open to this visitor) and the bar one hunt stands in. Used by draw-odds.js and hunt-finder.js.
import { api } from './lib.js';
import { appOddsFor } from './hunt-data.js';
import { appModel } from './odds-model.js';
import { ownYearResult } from './hunt-detail.js';
import { rowsFor } from './draw-odds-core.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const n = (v) => v.toLocaleString('en-US');

/** Oregon's list leaves out who applied: the same figures the Draw Odds tool reads, kept on `st.counts`. True when read. */
export async function appApplicants(st) {
  if (st.counts) return false;
  st.counts = {};
  const r = await api(`/api/hunts?${new URLSearchParams({ state: st.slug, year: st.year, view: 'tools' })}`);
  if (!r.ok || !r.data || !r.data.paid || !Array.isArray(r.data.hunts)) return false;
  for (const h of r.data.hunts) {
    const m = appModel(ownYearResult({ ...h, year: st.year }), { st: st.abbr });
    st.counts[h.huntCode] = Object.fromEntries(m.groups.map((g) => [g.res, g.years[0]]));
  }
  return true;
}
const applicantsOf = (st) => (F, res) => {
  const c = st.counts && st.counts[F.raw && F.raw.huntCode];
  const y = c && (c[res === 'nonresident' ? 'NR' : 'R'] || c.both);
  if (y) return y.applicants;
  const a = F.raw && F.raw.applicants;
  return a && isNum(a[res]) ? a[res] : null;
};
/** The app's label rounds a level into "0%" now and then where somebody drew: the level's own row settles it. */
function settle(st, r) {
  if (r.band !== 'nobody' || !st.counts) return r;
  const y = (st.counts[r.F.raw.huntCode] || {})[r.res === 'nonresident' ? 'NR' : 'R'];
  const l = y && y.levels.find((x) => x.at === r.fit.points);
  return l && l.drawn > 0 ? { ...r, band: 'under10', settled: `${n(l.drawn)} of ${n(l.applicants)} drew at this level` } : r;
}
/** The drawn hunts of one state with the bar each stands in. `st` = { slug, abbr, info, entitled, paid, records, counts }. */
export const drawRows = (st, f) => rowsFor(st, f, { oddsFor: (F, res, pts) => appOddsFor(F.slug, F.raw, res, pts || 0), applicantsOf: applicantsOf(st) }).map((r) => settle(st, r));
