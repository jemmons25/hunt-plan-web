// The dates and terms of a hunt as the lists, filters and calendar read them. Every rule about the optional hunt fields
// (more than one window, words for dates, cancelled, not drawn) is in public/js/hunt-terms.js, which the hunt pages and
// compare read too, so a list and the page it opens can't disagree.
import { cancelledOf, obtainOf, seasonRows, term } from '../public/js/hunt-terms.js';

export { cancelledOf, obtainOf };

/** The days a hunt is open: [{ open, close }], one for each window; none where the agency gives words and no dates. */
export function huntSeasons(h) {
  if (cancelledOf(h)) return [];
  const seen = new Set();
  const rows = seasonRows(h).filter((r) => !r.note);
  const dated = rows.some((r) => r.open || r.close); // a row of words beside dated rows adds no days
  return rows.filter((r) => !dated || r.open || r.close).map((d) => ({ open: d.open ?? null, close: d.close ?? null }))
    .filter((d) => { const k = `${d.open}|${d.close}`; return !seen.has(k) && seen.add(k); });
}
/** The agency's season words when no line prints dates, or null. */
export const seasonNote = (h) => term(h, 'season_note');

const dayOf = (iso) => String(iso || '').slice(0, 10);
/** The last day the agency prints for a hunt, or null when a season has no closing day (or no dates at all). */
export function lastDay(h) {
  const s = huntSeasons(h);
  return s.length && s.every((x) => /^\d{4}-\d{2}-\d{2}/.test(x.close || '')) ? s.map((x) => dayOf(x.close)).sort().pop() : null;
}

/** The hunt year most of a state's current hunts are for. */
export function mainYear(hunts) {
  const n = new Map();
  for (const h of hunts) if (h.current !== false) n.set(h.year, (n.get(h.year) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || b[0] - a[0]).map(([y]) => y)[0] ?? null;
}

/**
 * Hunts of an earlier year than the state's list whose season is over are not current hunts: { ...h, current: false,
 * over: true }. A state's own newest list stays, ended or not, because the next one may not be out yet.
 */
export function markEnded(hunts, today) {
  const main = mainYear(hunts);
  return hunts.map((h) => {
    const last = h.current !== false && Number(h.year) < Number(main) ? lastDay(h) : null;
    return last && last < today ? { ...h, current: false, over: true } : h;
  });
}

/**
 * Two pages of one hunt number (New Mexico's 2026-27 and 2027-28 bear seasons) point at each other: the older hunt gets
 * nextYear { code, year }, the newer one lastYear { code, year, end }. `same_hunt_next_year` names the newer record.
 */
export function linkYears(hunts, codeOf) {
  const at = new Map(hunts.map((h, i) => [h.code, i]));
  const out = [...hunts];
  hunts.forEach((h, i) => {
    const key = term(h, 'same_hunt_next_year') || (h.features && h.features.same_hunt_next_year);
    const n = key ? at.get(codeOf(key)) : undefined;
    if (n === undefined || n === i) return;
    out[i] = { ...out[i], nextYear: { code: hunts[n].code, year: hunts[n].year } };
    out[n] = { ...out[n], lastYear: { code: h.code, year: h.year, end: cancelledOf(h) ? null : lastDay(h) } };
  });
  return out;
}
