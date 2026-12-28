// The next application dates for one animal, state by state. Shared by the Western planner (western-plan.js, from each
// state's planner meta), the Hunt Finder (hunt-finder.js, from /data/w/draw-dates.json) and the build
// (src/draw-dates.mjs). Pure functions: no DOM.
//
// A date shown is always the agency's own. Where the next year's date is not out, the row says so and shows the day the
// agency prints for it, or the last deadline it published. That earlier day only puts the row in order; it is never
// moved to the next year on the page.
import { clockText, closedAt, daysBetween, inText, leftText, shortDate } from './deadlines-core.js';

const escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => escMap[c]);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_DAY = new RegExp(`\\b(${MONTHS.join('|')}) (\\d{1,2})\\b`);
const isoOf = (v) => (v && typeof v === 'object' && ISO.test(v.date || '') ? v.date : null);

// Drawings most hunters use. The rest (landowners, raffles, leftover sales, special programs) fold away.
const MAIN_KINDS = ['draw', 'second draw', 'points only'];
const SPECIAL = /landowner|disabled|come home|youth|incentive|silver state|partnership in|mentor|military|multi-season|SHARE|population management|second chance|extra controlled/i;

/** One draws.json record, cut to what the dates need. `groupOf` is the engine's speciesGroup. */
export function compactDraw(d, groupOf) {
  const close = isoOf(d.apply_close);
  const printed = !close && d.apply_close && MONTH_DAY.exec(d.apply_close.as_printed || '');
  const out = {
    id: d.draw_id, n: d.name || d.draw_id, k: d.kind || 'draw', r: d.residency || 'both', y: Number(d.season_year) || 0,
    sp: [...new Set((d.species || []).map(groupOf).filter(Boolean))],
  };
  const open = isoOf(d.apply_open);
  if (open) out.o = open;
  if (close) out.c = close;
  const time = close && clockText(d.apply_close.time, d.apply_close.time_zone);
  if (time) out.t = time;
  if (printed) out.p = printed[0];
  if (d.landowners_only || [6, 7].includes(Number(d.draw_order)) || (!d.draw_order && SPECIAL.test(out.n))) out.x = 2; // for some hunters only
  else if (!MAIN_KINDS.includes(out.k) || Number(d.draw_order) === 4) out.x = 1; // sold, raffled or auctioned
  return out;
}

/** The same drawing in every year: its id without the year ("ID-NR-GENERAL-2027-2" is "ID-NR-GENERAL-2"). */
export const seriesOf = (id) => String(id).replace(/-20\d\d(?=-|$)/, '');

/** The first time a month and day come round on or after `today` (ISO). For ordering only. */
function comesRound(monthDay, today) {
  const year = Number(today.slice(0, 4));
  const iso = `${year}-${monthDay}`;
  return iso >= today ? iso : `${year + 1}-${monthDay}`;
}
const monthDayOf = (text) => {
  const m = MONTH_DAY.exec(text);
  return `${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
};

/** Where a sentence with a yearly day in it ("Apply by May 15") falls in the order. */
// A draw id starts with its state ("UT-TURKEY-LE-2027").
const SLUG_OF = { AK: 'alaska', AZ: 'arizona', CA: 'california', CO: 'colorado', ID: 'idaho', MT: 'montana', NV: 'nevada', NM: 'new-mexico', OR: 'oregon', UT: 'utah', WA: 'washington', WY: 'wyoming' };
export const sortDay = (text, today) => (MONTH_DAY.test(text) ? comesRound(monthDayOf(text), today) : '9999');

/**
 * One row per drawing that covers the species and residency ('R', 'NR' or '' for both), soonest first.
 * status: 'open' (inside its dates), 'ahead' (its next date is published), 'printed' (the agency prints the day but not
 * yet the year's date), 'last' (only a past deadline is published), 'none' (no date).
 */
export function nextDates(draws, { species, res = '', today, now = null }) {
  const series = new Map();
  for (const d of draws) {
    if (!d.sp.includes(species) || (res && d.r !== 'both' && d.r !== res)) continue;
    const key = seriesOf(d.id);
    if (!series.has(key)) series.set(key, []);
    series.get(key).push(d);
  }
  const rows = [];
  for (const [key, all] of series) {
    const byYear = [...all].sort((a, b) => a.y - b.y);
    const closed = byYear.filter((d) => d.c && (d.c < today || (d.c === today && closedAt(SLUG_OF[String(d.id).slice(0, 2)], d.c, d.t, now)))).pop() || null;
    const base = (d, status, sort) => ({ key, id: d.id, name: d.n, kind: d.k, special: d.x || 0, status, open: d.o || null, close: d.c || null, clock: d.t || '', printed: d.p || null, last: closed ? closed.c : null, year: d.y, sort });
    const over = (d) => d.c === today && closedAt(SLUG_OF[String(d.id).slice(0, 2)], d.c, d.t, now);
    const dated = byYear.filter((d) => d.c && d.c >= today && !over(d)).sort((a, b) => a.c.localeCompare(b.c))[0];
    if (dated) { rows.push(base(dated, dated.o && dated.o <= today ? 'open' : 'ahead', dated.c)); continue; }
    const opens = byYear.find((d) => !d.c && d.o && d.o >= today);
    if (opens) { rows.push(base(opens, 'ahead', opens.o)); continue; }
    const newest = byYear[byYear.length - 1];
    if (newest.p) rows.push(base(newest, 'printed', comesRound(monthDayOf(newest.p), today)));
    else if (closed) rows.push(base(newest, 'last', comesRound(closed.c.slice(5), today)));
    else rows.push(base(newest, 'none', '9999'));
  }
  return rows.sort((a, b) => a.sort.localeCompare(b.sort) || a.name.localeCompare(b.name));
}

/** The date cell: the day in bold, then where it stands. */
export function whenHTML(row, today) {
  const day = (iso) => `<strong><time datetime="${iso}">${esc(shortDate(iso))}</time></strong>`;
  const last = row.last ? ` Last deadline: ${esc(shortDate(row.last))}.` : '';
  if (row.status === 'open') return `${day(row.close)}<span class="sd-now">Open now, ${esc(leftText(daysBetween(today, row.close)).toLowerCase())}</span>`;
  if (row.status === 'ahead') {
    if (!row.close) return `${day(row.open)}<span>Goes on sale</span>`;
    return `${day(row.close)}<span>${row.open ? `Opens ${esc(shortDate(row.open))}` : esc(inText(daysBetween(today, row.close)))}</span>`;
  }
  if (row.status === 'printed') return `<strong>${esc(row.printed)}</strong><span>The agency’s usual day. The exact date isn’t posted yet.${last}</span>`;
  if (row.status === 'last') return `<strong class="sd-past">Last deadline ${esc(shortDate(row.last))}</strong><span>The next date isn’t out yet.</span>`;
  if (row.open) return `<strong class="sd-past">No deadline printed</strong><span>Last went on sale ${esc(shortDate(row.open))}.</span>`;
  return '<strong class="sd-past">No deadline printed</strong>';
}
