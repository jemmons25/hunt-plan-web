// The optional hunt fields the state data may carry (each on its hunts.json line), as the lists, filters and calendar read
// them. Nothing here adds a fact: absent means "nothing special".
//   season_windows  [{ start, end, note }]  the agency prints more than one open window: closed in between
//   season_note     the agency's words when it prints no dates: then the hunt has no dates here
//   cancelled       { text, source }        the agency called the hunt off
//   obtain          { how, text, source }   the tag is not had through the draw shown

const lines = (h) => (h.lines && h.lines.length ? h.lines : [h]);
const same = (h, key) => { const all = lines(h).map((l) => l[key]); return all.every(Boolean) ? all[0] : null; };

/** The days a hunt is open: [{ open, close }]. A window the agency prints wins over the line's outer dates. */
export function huntSeasons(h) {
  if (cancelledOf(h)) return [];
  if (!lines(h).some((l) => (l.season_windows || []).length || l.season_note)) return (h.season_dates || []).map((d) => ({ open: d.open ?? null, close: d.close ?? null }));
  return lines(h).flatMap((l) => (l.season_note ? [] : (l.season_windows || []).length
    ? l.season_windows.map((w) => ({ open: w.start ?? null, close: w.end ?? null }))
    : (l.season_dates || []).map((d) => ({ open: d.open ?? null, close: d.close ?? null }))));
}
/** The agency's season words when no line prints dates, or null. */
export const seasonNote = (h) => same(h, 'season_note');
/** { text, source } when every line of the hunt is called off, or null. */
export const cancelledOf = (h) => same(h, 'cancelled');
/** { how, text, source } when the tag is had another way than the draw shown, or null. */
export const obtainOf = (h) => same(h, 'obtain');

/** How each way of getting the tag reads: [kind, how the tag is had, pill]. */
export const OBTAIN = {
  landowner_permit: ['landowner permit', 'special', 'Landowner permit'],
  cwmu: ['cwmu permit', 'special', 'CWMU permit'],
  first_come: ['first come', 'otc', 'First come, first served'],
  registration: ['registration', 'otc', 'Registration hunt'],
};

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
