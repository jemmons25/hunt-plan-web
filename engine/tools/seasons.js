// Season dates as calendar days, for the overlap tool. Reads the text the hunt lists print:
//   "Aug. 28 - Sep. 26", "Dec. 1 - Jan. 31, 2028", "Nov. 6-7, 13-14, 20-21", "Archery: Aug 30 - Sep 30; Any Weapon: Oct 10 - Oct 31"
// A printed year is on the last date only. Dates with no year fall in the season year.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*\\.?';
const RANGE = new RegExp(`${MON}\\s*(\\d{1,2})\\s*[-–]\\s*(?:${MON}\\s*)?(\\d{1,2})(?:,\\s*(20\\d\\d))?((?:,\\s*\\d{1,2}\\s*[-–]\\s*\\d{1,2}(?!\\d))*)`, 'gi');
const month = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());
const day = (y, m, d) => Math.round(Date.UTC(y, m, d) / 86400000);

/** The season year of a hunt list: the year before the latest printed year (printed on dates after New Year), else 2027. */
export function latestSeasonYear(texts) {
  const years = (texts || []).flatMap((t) => (String(t || '').match(/\b20\d\d\b/g) || []).map(Number));
  return years.length ? Math.max(...years) - 1 : 2027;
}

/** Season text → [[firstDay, lastDay], …] in day numbers, in order, joined where they touch or overlap. [] when no dates are printed. */
export function seasonWindows(text, seasonYear) {
  const out = [];
  for (const m of String(text || '').matchAll(RANGE)) {
    const [m1, d1] = [month(m[1]), Number(m[2])];
    const m2 = m[3] ? month(m[3]) : m1;
    const d2 = Number(m[4]);
    const wraps = m2 < m1 || (m2 === m1 && d2 < d1);
    const y2 = m[5] ? Number(m[5]) : seasonYear + (wraps ? 1 : 0);
    out.push([day(wraps ? y2 - 1 : y2, m1, d1), day(y2, m2, d2)]);
    for (const w of (m[6] || '').matchAll(/(\d{1,2})\s*[-–]\s*(\d{1,2})/g)) out.push([day(y2, m2, Number(w[1])), day(y2, m2, Number(w[2]))]);
  }
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const joined = [];
  for (const w of out) {
    const last = joined[joined.length - 1];
    if (last && w[0] <= last[1] + 1) last[1] = Math.max(last[1], w[1]);
    else joined.push([...w]);
  }
  return joined;
}

/** Days open in a list of windows. */
export const seasonDays = (windows) => windows.reduce((n, [a, b]) => n + b - a + 1, 0);

/** Days open in both lists. */
export function overlapDays(a, b) {
  let n = 0;
  for (const [s1, e1] of a) for (const [s2, e2] of b) n += Math.max(0, Math.min(e1, e2) - Math.max(s1, s2) + 1);
  return n;
}
