// Deadline cards, window timeline and month columns, shared by the static build (src/deadlines-pages.mjs,
// src/chart-data.mjs) and the browser (deadlines.js). Pure string builders: no DOM. Styles: /deadlines.css, /charts.css.
//
// The build knows no "today": it draws the published dates only. The browser passes `now` and adds the days left, the
// today line and what is open. A deadline is a day on the agency's own calendar, so "today" is read in the state's
// time zone, not the visitor's. Only the clock time and zone the agency printed are ever shown.

import { clock } from './hunt-deadline.js';
import { parseClock, wallToUtc, zoneFor } from './calendar-core.js';

const escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => escMap[c]);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const r2 = (n) => Math.round(n * 100) / 100;
const dayNo = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;
const plural = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

// Where each agency keeps its calendar. Idaho's agency works in Mountain time.
const ZONES = { alaska: 'America/Anchorage', arizona: 'America/Phoenix', california: 'America/Los_Angeles', nevada: 'America/Los_Angeles', oregon: 'America/Los_Angeles', washington: 'America/Los_Angeles' };
/** Today's ISO date in a state's own time zone. */
export function todayIn(slug, now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: ZONES[slug] || 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** True on a deadline's own day once the clock time the agency printed has gone by. Without a printed time and zone: false. */
export function closedAt(slug, iso, clock, now) {
  if (!iso || !clock || !now) return false;
  const m = /^(.*?(?:[ap]\.?\s?m\.?|midnight|noon|\d:\d\d))\s+(.+)$/i.exec(String(clock));
  const tz = m && zoneFor(slug, m[2]);
  const h = tz && parseClock(m[1]);
  return !!h && wallToUtc(iso, h, tz) < new Date(now).getTime();
}
export const daysBetween = (a, b) => dayNo(b) - dayNo(a);
export const shortDate = (iso, year = true) => `${MON[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}${year ? `, ${iso.slice(0, 4)}` : ''}`;
export const leftText = (n) => (n === 0 ? 'Last day' : `${plural(n, 'day')} left`);
export const inText = (n) => (n === 0 ? 'Today' : `In ${plural(n, 'day')}`);

const SALES = ['over the counter', 'leftover sale', 'first-come'];
/** 'sale' for tags anyone can buy without a drawing, else 'draw' (drawings, points, raffles, auctions). */
export const kindGroup = (kind) => (SALES.includes(kind) ? 'sale' : 'draw');

/** The clock time as printed, kept short: a zone the agency did not print is said so in four words. */
export function clockText(time, zone) {
  if (!time) return '';
  const z = String(zone || '');
  if (!z || /^not printed/i.test(z)) return `${clock(time)} (no time zone printed)`;
  return `${clock(time)} ${z.split(' as the booklet')[0]}`;
}

/*
 * A window: { s: slug, n: state name, t: title, k: kind, r: residency label, rc: R|NR|both, sp: species keys,
 *   o: opens, c: closes, ct: clock text, x: results, xt: results are tentative, b: buy by, y: printed as a yearly date,
 *   a: anchor }. Dates are ISO or absent.
 */
/** Species keys of a draw's own words: one word for the same animal, "all" for a draw open to every species. */
export function speciesKeys(list) {
  const out = new Set();
  for (const x of list || []) {
    const s = String(x).toLowerCase();
    const k = { 'wild turkey': 'turkey', 'black bear': 'bear', cougar: 'mountain lion', 'gray wolf': 'wolf', geese: 'goose' }[s] || s;
    if (k) out.add(k);
  }
  return [...out];
}
// "deer" in a draw covers mule deer and white-tailed deer, and a hunter who picks "deer" wants those too.
const KINDS = ['deer', 'bighorn sheep'];
const hasSpecies = (sp, want) => sp.includes('all') || sp.includes(want) || KINDS.some((k) => want === k ? sp.some((s) => s.endsWith(` ${k}`)) : want.endsWith(` ${k}`) && sp.includes(k));
export const matches = (w, f = {}) =>
  (!f.state || w.s === f.state) && (!f.species || hasSpecies(w.sp || [], f.species)) && (!f.res || w.rc === f.res || w.rc === 'both') && (!f.type || kindGroup(w.k) === f.type);

export const VIEWS = [
  ['closing', 'Closing next', 'c'],
  ['open', 'Open now', 'c'],
  ['opening', 'Opening next', 'o'],
  ['results', 'Results next', 'x'],
];
/** The windows of one view, soonest first. todayOf(slug) gives the agency's own day; `now` drops one whose closing time is past. */
export function pick(view, wins, todayOf, now = null) {
  const key = VIEWS.find((v) => v[0] === view)[2];
  return wins
    .filter((w) => w[key] && w[key] >= todayOf(w.s) && (view !== 'open' || (w.o && w.o <= todayOf(w.s))) && !(key === 'c' && closedAt(w.s, w.c, w.ct, now)))
    .sort((a, b) => a[key].localeCompare(b[key]) || (kindGroup(a.k) === 'sale') - (kindGroup(b.k) === 'sale') || a.n.localeCompare(b.n));
}

/** "Dec 15 to Dec 29, 2026, 11 p.m. MDT.", or what the agency did not print. */
export function spanText(w) {
  const at = w.ct ? `, ${w.ct}` : '';
  const yearly = w.y ? ' The agency prints this as a yearly date.' : '';
  return `${spanOf(w, at)}${yearly}`;
}
function spanOf(w, at) {
  if (w.o && w.c) return `${shortDate(w.o, w.o.slice(0, 4) !== w.c.slice(0, 4))} to ${shortDate(w.c)}${at}${/\.$/.test(at) ? '' : '.'}`;
  if (w.c) return `Deadline ${shortDate(w.c)}${at}. No opening date printed.`;
  return `Opens ${shortDate(w.o)}. No closing date printed.`;
}

/** "Deer, elk and 3 more": the animals of some windows. */
export function animalsIn(wins, max = 5) {
  const all = [...new Set(wins.flatMap((w) => w.sp || []))];
  if (!all.length) return '';
  const text = `${all.slice(0, max).join(', ')}${all.length > max ? ` and ${all.length - max} more` : ''}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
/** Where a window's own record is: its state's draws page, or the page it names (Oregon has no draws page). */
const hrefOf = (w, base) => (w.h ? esc(w.h) : `${base ? base.replace('*', w.s) : ''}#${esc(w.a)}`);
const EMPTY = {
  closing: 'No later closing date is published for this yet.',
  open: 'Nothing here is inside a published opening and closing date today. Sales with no closing date are in the list below.',
  opening: 'No later opening date is published for this yet.',
  results: 'No later results date is published for this yet.',
};
/** Up to `max` cards. todayOf null (the static build) leaves out everything that depends on today. */
export function cards(view, list, { todayOf = null, base = '', max = 6 } = {}) {
  if (!list.length) return `<p class="dl-empty">${EMPTY[view]}</p>`;
  const key = VIEWS.find((v) => v[0] === view)[2];
  const rest = list.length - max;
  return `<ul class="dl-cards">${list
    .slice(0, max)
    .map((w) => {
      const iso = w[key];
      const n = todayOf ? daysBetween(todayOf(w.s), iso) : null;
      const foot = n === null ? iso.slice(0, 4) : key === 'c' ? leftText(n) : inText(n);
      let meter = '';
      if (n !== null && key === 'c' && w.o && w.o <= todayOf(w.s)) {
        const whole = daysBetween(w.o, w.c) + 1;
        meter = `<span class="dl-meter" aria-hidden="true"><span style="width:${r2(Math.min(100, (daysBetween(w.o, todayOf(w.s)) / whole) * 100))}%"></span></span>`;
      }
      const line = view === 'results' ? `${w.xt ? 'Tentative results' : 'Results'} ${shortDate(w.x)}${w.b && w.b >= w.x ? `. Buy or pay by ${shortDate(w.b)}` : ''}.` : spanText(w);
      return `<li class="dl-card${n !== null && n <= 7 ? ' is-soon' : ''}"><div class="dl-leaf"><span class="dl-leaf-m">${MON[+iso.slice(5, 7) - 1]}</span><span class="dl-leaf-d">${+iso.slice(8, 10)}</span><span class="dl-leaf-n">${esc(foot)}</span></div>
<div class="dl-card-b"><p class="dl-card-s"><strong>${esc(w.n)}</strong> · ${esc(w.k)}</p><p class="dl-card-t"><a href="${hrefOf(w, base)}">${esc(w.t)}</a></p>${meter}<p class="dl-card-w">${esc(line)}</p><p class="dl-card-w">${esc([animalsIn([w]), w.r].filter(Boolean).join(' · '))}</p></div></li>`;
    })
    .join('')}</ul>${rest > 0 ? `<p class="small dl-rest">The ${max} soonest of ${list.length}. ${todayOf ? 'Every one is in the list below.' : ''}</p>` : ''}`;
}

/* ------------------------------------------------------------ timeline -- */

/** Windows of one state with the same dates share one bar ("and 5 more"). */
export function mergeWindows(wins) {
  const out = [];
  for (const w of wins) {
    const g = out.find((x) => x.s === w.s && x.o === w.o && x.c === w.c && x.ct === w.ct && (!x.x || !w.x || x.x === w.x));
    if (g) {
      g.more.push(w);
      g.x = g.x || w.x;
    } else out.push({ ...w, more: [] });
  }
  return out;
}

const monthStart = (iso, add = 0) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1 + add, 1)).toISOString().slice(0, 10);

/**
 * Every draw, point and raffle window that still has a published date ahead, as open-to-close bars grouped by state,
 * the state with the next deadline first. `from`: the first day to draw (today in the browser, the data's own date in
 * the build). Returns { html, rows }.
 */
export function timeline(wins, { from, todayOf = null, base = '', cap = 14 } = {}) {
  const day = (s) => (todayOf ? todayOf(s) : from);
  const rows = mergeWindows(wins.filter((w) => kindGroup(w.k) === 'draw' && w.c && (w.c >= day(w.s) || (w.x && w.x >= day(w.s)))));
  if (!rows.length) return { rows: 0, html: '<p class="dl-empty">No application window with a later date is published for this yet.</p>' };
  const start = monthStart(from);
  const last = rows.map((w) => (w.x && w.x > w.c ? w.x : w.c)).sort().pop();
  let n = 1;
  while (n < 12 && monthStart(start, n) <= last) n++;
  n = Math.max(n, 3);
  const a = dayNo(start);
  const span = dayNo(monthStart(start, n)) - a;
  const x = (d) => r2(((d - a) / span) * 100);
  const months = Array.from({ length: n }, (_, i) => monthStart(start, i));
  const grid = months.slice(1).map((m) => `<i style="left:${x(dayNo(m))}%"></i>`).join('');
  const now = todayOf ? `<b style="left:${x(dayNo(from) + 0.5)}%"></b>` : '';
  const inside = (iso) => iso && dayNo(iso) >= a && dayNo(iso) < a + span;

  const groups = new Map();
  const next = (w) => (w.c >= day(w.s) ? w.c : `9${w.x}`);
  for (const w of rows.sort((p, q) => next(p).localeCompare(next(q)) || p.n.localeCompare(q.n))) groups.set(w.s, [...(groups.get(w.s) || []), w]);
  let i = 0;
  const html = [...groups.values()]
    .map((list) => {
      const hideAll = i >= cap;
      const items = list
        .map((w) => {
          const t = day(w.s);
          const closed = w.c < t;
          const open = !!todayOf && !closed && !!w.o && w.o <= t;
          const state = !todayOf ? '' : closed ? 'Closed. ' : open ? `Open now, ${leftText(daysBetween(t, w.c)).toLowerCase()}. ` : w.o ? `Opens in ${plural(daysBetween(t, w.o), 'day')}. ` : `Closes in ${plural(daysBetween(t, w.c), 'day')}. `;
          const res = w.x && w.x >= t ? ` ${w.xt ? 'Tentative results' : 'Results'} ${shortDate(w.x)}.` : '';
          const text = `${spanText(w)}${res}`;
          let bar = '';
          if (w.o) {
            const l = Math.max(a, dayNo(w.o));
            const r = Math.min(a + span, dayNo(w.c) + 1);
            if (r > l) bar = `<span class="ss-bar${closed ? ' is-done' : open ? ' is-open' : ''}${dayNo(w.o) < a ? ' is-cut' : ''}" style="left:${x(l)}%;width:${r2(((r - l) / span) * 100)}%"></span>`;
          } else if (inside(w.c)) bar = `<span class="dl-end" style="left:${x(dayNo(w.c) + 0.5)}%"></span>`;
          const dot = res && inside(w.x) ? `<span class="dl-res" style="left:${x(dayNo(w.x) + 0.5)}%"></span>` : '';
          return `<li${i++ >= cap ? ' class="dl-tl-more"' : ''} data-tip="${esc(`${w.t}: ${text}`)}"><div class="dl-tl-l"><a href="${hrefOf(w, base)}">${esc(w.t)}</a>${w.more.length ? ` <span class="dl-tl-n">and ${w.more.length} more with the same dates</span>` : ''}${animalsIn([w, ...w.more]) ? ` <span class="dl-tl-n">${esc(animalsIn([w, ...w.more]))}</span>` : ''}<span class="dl-tl-d">${state ? `<strong>${esc(state)}</strong>` : ''}${esc(text)}</span></div><div class="dl-track" aria-hidden="true">${grid}${now}${bar}${dot}</div></li>`;
        })
        .join('');
      return `<li class="dl-tl-g${hideAll ? ' dl-tl-more' : ''}"><p class="dl-tl-s">${esc(list[0].n)}</p><ul>${items}</ul></li>`;
    })
    .join('');
  const axis = `<div class="dl-axis" aria-hidden="true"><span></span><div>${months.map((m, k) => `<span style="left:${x(dayNo(m))}%">${MON[+m.slice(5, 7) - 1]}${(k === 0 && m.slice(5, 7) !== '12') || m.slice(5, 7) === '01' ? `<small>${m.slice(0, 4)}</small>` : ''}</span>`).join('')}</div></div>`;
  return { rows: rows.length, html: `${axis}<ul class="dl-tl">${html}</ul>` };
}

/* ------------------------------------------------------- month columns -- */

/** Deadlines still ahead in each of the 12 months from `from` (ISO). A month with deadlines links to its place in the list. */
export function monthColumns(dates, from, { base = '' } = {}) {
  const items = Array.from({ length: 12 }, (_, i) => {
    const m = monthStart(from, i);
    return { m, key: m.slice(0, 7), n: dates.filter((d) => d >= from && d.slice(0, 7) === m.slice(0, 7)).length };
  });
  const top = Math.max(...items.map((x) => x.n));
  if (!top) return '';
  // The home page draws these too and doesn't load deadlines.css, so the link carries its own layout.
  const lay = 'style="display:flex;flex-direction:column-reverse;color:inherit;text-decoration:none"';
  return `<ul class="ch-cols ch-months" style="--n:12">${items
    .map(({ m, key, n }, i) => {
      const mi = +m.slice(5, 7) - 1;
      const inner = `<span class="ch-tick" style="min-height:3.6em">${MON[mi]}${(i === 0 && mi !== 11) || mi === 0 ? ` ${m.slice(0, 4)}` : ''}</span><span class="ch-col"><span class="ch-cap">${n}</span><span class="ch-fill" style="height:${r2((n / top) * 100)}%"></span></span>`;
      return `<li data-month="${key}" data-tip="${MONTHS[mi]} ${m.slice(0, 4)}: ${plural(n, 'deadline')}">${n ? `<a class="dl-m" ${lay} href="${base}#m-${key}">${inner}</a>` : `<span class="dl-m" ${lay}>${inner}</span>`}</li>`;
    })
    .join('')}</ul>`;
}
