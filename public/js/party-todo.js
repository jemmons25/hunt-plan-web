// What each person has to do in one year of the party plan (/party-plan/), by date, and a calendar file of it.
// No DOM (tests/party-todo.test.mjs). docs/PARTY-PLAN.md.
//
// Every date is one an agency published for that very year. A date from another year is never moved: when the year's own
// date isn't out, or is over, the item has no date and says so. The dates come from the hunt itself (F.deadlines) and,
// when the page passes it, from /data/calendar.json (`calendar`). That file adds the point-only and tag sale dates, and
// all of Oregon's and Idaho's, whose hunt records hold none.
import { alarmTrigger, icsFold, icsText, icsUtc, monthName } from './calendar-core.js';
import { nextDeadline, residencyMatches, sexWords } from './finder-core.js';
import { clock, isOpenDraw } from './hunt-deadline.js';
import { licenseLabel, pointKind, sharedBalance } from './point-types.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const cents = (n) => Math.round(n * 100) / 100;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (iso) => `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}`;
const isoOf = (day) => new Date(day * 86400000).toISOString().slice(0, 10);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** An agency's words as the page prints them: no long dashes or arrows, curly apostrophes. */
const plain = (s) => String(s || '').replace(/\s*[—→]\s*/g, ', ').replace(/'/g, '’').trim();
const slugged = (s) => String(s).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const say = (list) => [...new Set(list.filter(Boolean))].join(' ');
const YEARLY = 'Same day every year. Check it first.';
const WORKED = 'HuntPlan worked this day out from the license year. Check it first.';

/** The first year a plan made today can still apply for: most big game draws close by summer (start.js). */
export const firstYear = (today) => Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) > 7 ? 1 : 0);

/* ------------------------------------------------------------- dates -- */

const RES = { resident: 'R', nonresident: 'NR' };
const yearOf = (d) => Number(String(d.seasonYear ?? '').slice(0, 4)) || Number(String(d.close || d.open || '').slice(0, 4)) || 0;
const family = (id) => String(id || '').replace(/20\d\d/, '');
// Drawings and sales for some hunters only, or for no hunt of their own.
const SIDE = /depredation|\bextra\b|landowner|sponsor|pursuit|mentored|\bDAV\b|disabled|native big game|college|youth/i;

/** calendar.json as the hunts' own kind of records, by state: { id, name, kind, residency, seasonYear, open, close, closeTime, sp, yearly }. */
function readCalendar(doc) {
  const by = new Map();
  for (const e of (doc && doc.events) || []) {
    const field = e.t === 'apply-close' || (e.t === 'points' && e.f === 'apply_close') ? 'close' : ['otc', 'sale', 'points'].includes(e.t) && e.f === 'apply_open' ? 'open' : null;
    if (!field || e.lp || e.se || (e.f && !['apply_open', 'apply_close'].includes(e.f))) continue;
    if (!by.has(e.s)) by.set(e.s, new Map());
    const id = e.dr || e.u;
    const at = by.get(e.s).get(id) || { id, name: e.n, kind: e.k, residency: e.r, seasonYear: e.y, open: null, close: null, closeTime: null, sp: e.sp || [], yearly: {} };
    at[field] = e.d;
    at.yearly[field] = e.st === 'yearly' || e.st === 'worked' ? e.st : false;
    if (field === 'close' && e.tm) at.closeTime = `${e.tm} ${e.zn || ''}`.trim();
    by.get(e.s).set(id, at);
  }
  return by;
}

const inSpring = (F) => (isNum(F.seasonStart) ? Number(isoOf(F.seasonStart).slice(5, 7)) < 7 : /spring/i.test(`${F.species} ${F.name}`));
/** Does a state-wide record cover this hunt? For Oregon and Idaho, whose hunts don't name their drawing. */
function covers(d, F) {
  if (!d.sp.includes(F.group) || SIDE.test(d.name)) return false;
  if (/\bspring\b/i.test(d.name) !== (['bear', 'turkey'].includes(F.group) && inSpring(F)) && d.kind !== 'over the counter') return false;
  // Idaho draws its nonresident general season tags apart from its controlled hunts.
  return d.kind === 'over the counter' || /general season/i.test(d.name) === (F.kind === 'general');
}

/** One hunt's records for one season: its own, then the calendar's for the same drawings. */
function recordsOf(F, year, cal) {
  const out = new Map((F.deadlines || []).filter((d) => yearOf(d) === year).map((d) => [d.id, d]));
  const all = cal.get(F.slug);
  if (all) {
    const mine = new Set((F.deadlines || []).map((d) => family(d.id)));
    for (const d of all.values()) {
      if (yearOf(d) !== year || (mine.size ? !mine.has(family(d.id)) : !(F.source === 'app' && covers(d, F)))) continue;
      const had = out.get(d.id);
      // The hunt's own date wins: an agency can print one for a hunt alone.
      out.set(d.id, had ? { ...had, open: had.open || d.open, close: had.close || d.close, closeTime: had.closeTime || (had.close === d.close || !had.close ? d.closeTime : null), yearly: { open: d.yearly.open && (had.open || d.open) === d.open, close: d.yearly.close && (had.close || d.close) === d.close } } : d);
    }
  }
  return [...out.values()];
}

/** "Closes at 11 p.m. Pacific Time.", as the agency printed it, or ''. */
function timeWords(d) {
  const t = String((d && d.closeTime) || '').replace(/ as the booklet.*$/i, '').replace(/ not printed.*$/i, ' (no time zone printed)').trim();
  if (!t) return '';
  const m = /^(\d{1,2}:\d{2})(?![\d:]|\s*[ap]\.?m)(.*)$/i.exec(t);
  const words = plain(m ? `${clock(m[1])}${m[2]}` : t);
  return `Closing time: ${words}${/\.$/.test(words) ? '' : '.'}`;
}

/** The next deadline of one hunt in one season: { d } or, when there is none ahead, { past: its last date or null }. */
function applyDate(F, res, { year, today, cal }) {
  const G = { ...F, deadlines: recordsOf(F, year, cal) };
  const d = nextDeadline(G, res, today);
  if (d) return { d };
  const over = G.deadlines.filter((x) => x.close && x.close < today && isOpenDraw(x) && residencyMatches(x.residency, RES[res])).map((x) => x.close).sort().pop();
  return { d: null, past: over || null };
}

/** The point-only purchase or application of one points plan, in one season: { d } or { past }. */
function pointDate(p, { year, today, cal }) {
  const own = new Map();
  for (const F of p.hunts || []) for (const d of F.deadlines || []) if (d.kind === 'points only' && yearOf(d) === year) own.set(d.id, d);
  for (const d of (cal.get(p.slug) || new Map()).values()) if (d.kind === 'points only' && yearOf(d) === year && d.sp.includes(p.group)) own.set(d.id, d);
  // Montana sells two kinds of points, each with dates of its own. Utah's second chance is for hunters who missed the first.
  const id = p.sys.id || '';
  const list = [...own.values()].filter((d) => d.close && !SIDE.test(d.name) && !/second chance/i.test(d.name) && residencyMatches(d.residency, RES[p.res])
    && !(/PREF/.test(id) && /bonus/i.test(d.name) && !/preference/i.test(d.name)) && !(/BONUS/.test(id) && /preference/i.test(d.name) && !/bonus/i.test(d.name)))
    .sort((a, b) => a.close.localeCompare(b.close));
  // ODFW, on preference points: "you can also apply for a point saver for each hunt series July 1 through November 30."
  if (p.slug === 'oregon' && !list.length) list.push({ open: `${year}-07-01`, close: `${year}-11-30`, yearly: { close: 'yearly' } });
  return { d: list.find((d) => d.close >= today) || null, past: (list.filter((d) => d.close < today).pop() || {}).close || null };
}

/** When a tag with no drawing goes on sale: its over-the-counter record with an opening day, or null. Two different days count as unknown. */
function saleDate(F, res, { year, today, cal }) {
  const list = recordsOf(F, year, cal).filter((d) => d.kind === 'over the counter' && d.open && !(d.close && d.close < today) && residencyMatches(d.residency, RES[res]) && !SIDE.test(d.name));
  return new Set(list.map((d) => d.open)).size === 1 ? list[0] : null;
}

/* ------------------------------------------------------------- words -- */

/** What a registration hunt or an Alaska general season takes besides the license and tag. */
const registers = (F) => (F.kind === 'registration' ? 'You also need a registration permit from the agency, often in person. The season can close early.' : F.slug === 'alaska' ? 'You also need a harvest ticket.' : '');
export { registers };
function huntWords(F, nameOf) {
  const name = plain(F.name);
  const sex = sexWords(F);
  return `${nameOf(F.slug)} ${F.group}${sex ? `, ${sex}` : ''}${name && name !== F.code ? `: ${name}` : ''}${F.no && !name.includes(F.no) ? ` (hunt ${F.no})` : ''}`;
}
/** "Washington elk (Quality)": the agency's own name for the kind of point, where the state keeps more than one. */
function pointWords(p, nameOf) {
  const label = pointLabel(p);
  return `${nameOf(p.slug)} ${p.group}${label ? ` (${plain(label)})` : ''}`;
}
/** The kind of point a plan buys, in the agency's words: "Elk Permit", "antlerless", or '' when the animal says it all. */
export function pointLabel(p) {
  const { id = '', species = '' } = p.sys;
  const label = (sharedBalance(id) || {}).label || licenseLabel(id, species) || [species && species !== p.group ? cap(species) : '', pointKind(id)].filter(Boolean).join(', ');
  return label.toLowerCase() === p.group ? '' : label;
}
const pageOf = (F) => F.href || `/${F.slug}/hunts/${encodeURIComponent(F.source === 'app' ? F.code.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') : F.urlCode)}/`;
const drawPage = (slug, part = '') => `/draw-systems/${slug}/${part}`;

/** No date ahead: `past` is this season's, already over; `last` is the season before's. */
const missing = (past, last, year) => (past ? `The deadline for ${year} was ${longDate(past)}.` : `Not out yet.${last ? ` Last time it was ${longDate(last)}.` : ''}`);
const sameDay = (d, field) => (d.yearly && d.yearly[field] ? (d.yearly[field] === 'worked' ? WORKED : YEARLY) : '');

/* -------------------------------------------------------------- list -- */

/** What one person pays for each of the year's points, each state license counted once, so the sums are the year's own cost. */
function pointCosts(list, m) {
  const seen = new Set();
  // A license the hunt of the year already pays for is what the year's cost leaves out.
  const all = [];
  for (const p of list) {
    const lines = (p.waiting || []).map((l) => ({ ...l, skip: l.shared && seen.has(l.cost_id) }));
    for (const l of lines) if (l.shared) seen.add(l.cost_id);
    all.push({ p, lines, known: !!p.waiting && lines.every((l) => isNum(l.amount)) });
  }
  if (m.hunt && isNum(m.hunt.total) && isNum(m.cost) && all.every((x) => x.known)) {
    let over = cents(all.reduce((n, x) => n + x.lines.reduce((s, l) => s + (l.skip ? 0 : l.amount), 0), 0) - (m.cost - m.hunt.total));
    for (const x of all) if (x.p.slug === m.hunt.F.slug) for (const l of x.lines) if (!l.skip && l.shared && over > 0 && l.amount <= over + 0.005) { l.skip = true; over = cents(over - l.amount); }
  }
  return new Map(all.map((x) => [x.p, { cost: x.known ? cents(x.lines.reduce((n, l) => n + (l.skip ? 0 : l.amount), 0)) : null, note: x.lines.some((l) => l.skip) ? 'License counted with another item.' : '' }]));
}

/**
 * What to do in one year of the plan, soonest first; items with no date go last.
 * row: a year of planParty() rows   people: [{ id, name }]   nameOf(slug): the state's name   today: YYYY-MM-DD
 * calendar: /data/calendar.json, or null   year: the calendar year of the row, or null = counted from firstYear(today)
 * → [{ id, date, who: [names], what, slug, href, cost, kind: 'apply' | 'points' | 'buy', note }]
 *   cost: what everyone named pays together, or null when a price isn't known. For a hunt it is the whole hunt, tag included.
 */
export function partyTodo({ row, people, nameOf, today, calendar = null, year = null }) {
  const Y = year ?? firstYear(today) + (row.t || 0);
  const at = { year: Y, today, cal: readCalendar(calendar) };
  const items = new Map();
  const put = (key, p, cost, item) => {
    const k = `${key}|${item.date}`;
    if (!items.has(k)) items.set(k, { ...item, who: [], ids: [], costs: [], notes: [], base: key });
    const x = items.get(k);
    x.who.push(p.name);
    x.ids.push(p.id);
    x.costs.push(cost);
    x.notes.push(...item.notes);
  };
  for (const p of people) {
    const m = row.each[p.id];
    if (!m || m.on === false) continue;
    if (m.hunt) {
      const { F, res, way, total } = m.hunt;
      const agency = F.agency || nameOf(F.slug);
      const words = huntWords(F, nameOf);
      const cost = isNum(total) ? total : null;
      if (way === 'open') {
        const sale = saleDate(F, res, at);
        const ahead = !!sale && sale.open >= today;
        const start = isNum(F.seasonStart) ? isoOf(F.seasonStart) : null;
        const opens = start && start >= today && (Number(F.year) === Y || start.startsWith(String(Y))) ? `${ahead ? `The season opens on ${longDate(start)}.` : 'The season opens this day. Buy before then.'}` : '';
        put(`buy|${F.key}`, p, cost, {
          date: ahead ? sale.open : opens ? start : null, what: `Buy the license and tag for ${words}`, slug: F.slug, href: pageOf(F), kind: 'buy',
          notes: [registers(F), ahead ? 'Tags go on sale this day.' : sale ? `On sale now, since ${longDate(sale.open)}.` : '', ahead ? sameDay(sale, 'open') : '', opens, sale || opens ? '' : `No ${Y} date yet. Check with ${plain(agency)}.`],
        });
      } else {
        const { d, past } = applyDate(F, res, at);
        const together = !!m.together && !!row.hunt && row.hunt.F.key === F.key;
        put(`apply|${F.key}|${together ? 'party' : 'own'}`, p, cost, {
          date: d ? d.close : null, words, together, slug: F.slug, href: pageOf(F), kind: 'apply',
          notes: d ? [timeWords(d), sameDay(d, 'close')] : [missing(past, past ? null : applyDate(F, res, { ...at, year: Y - 1 }).past, Y)],
        });
      }
    }
    const build = m.build || [];
    const paid = pointCosts(build, m);
    for (const b of build) {
      const only = pointDate(b, at);
      let { d, past } = only;
      const notes = [];
      if (d) {
        notes.push(d.open && d.open > today ? `Opens ${longDate(d.open)}.` : '', timeWords(d), sameDay(d, 'close'));
      } else {
        const with_ = (b.hunts || []).map((F) => applyDate(F, b.res, at));
        d = with_.map((x) => x.d).filter(Boolean).sort((x, y) => x.close.localeCompare(y.close))[0] || null;
        past = past || with_.map((x) => x.past).filter(Boolean).sort().pop() || null;
        if (d) notes.push('Apply for the point by this day, the earliest deadline for these hunts.', timeWords(d), sameDay(d, 'close'));
        else notes.push(missing(past, past ? null : pointDate(b, { ...at, year: Y - 1 }).past, Y));
      }
      const { cost, note } = paid.get(b);
      // The window for this year has closed: said, and never priced as something to do.
      if (!d && past) { put(`late|${b.slug}|${b.group}|${b.sys.key}`, p, null, { date: null, late: true, what: `Too late for the ${Y} point: ${pointWords(b, nameOf)}`, slug: b.slug, href: drawPage(b.slug), kind: 'points', notes: [...notes, 'Leave it out this year. The year’s total still counts it.'] }); continue; }
      put(`points|${b.slug}|${b.group}|${b.sys.key}`, p, cost, { date: d ? d.close : null, what: `Get the ${Y} point for ${pointWords(b, nameOf)}`, slug: b.slug, href: drawPage(b.slug), kind: 'points', notes: [...notes, note] });
    }
  }
  const rank = { apply: 0, points: 1, buy: 2 };
  const ids = new Map();
  // The same job keeps its id whoever joins in, so a calendar that has it is brought up to date, not given a second one.
  const idOf = (x) => { const id = slugged(`${Y}-${x.base.replace(/\|(party|own)$/, '')}`); ids.set(id, (ids.get(id) || 0) + 1); return ids.get(id) > 1 ? `${id}-${ids.get(id)}` : id; };
  return [...items.values()].map((x) => {
    const party = x.together && x.who.length > 1;
    const what = x.what || `Apply${party ? ' together' : ''} for ${x.words}`;
    return {
      id: idOf(x), late: !!x.late, shares: x.who.map((name, i) => ({ name, cost: x.costs[i] })), date: x.date, who: x.who, what, slug: x.slug, href: party ? drawPage(x.slug, '#t-party') : x.href,
      cost: x.costs.every(isNum) ? cents(x.costs.reduce((a, b) => a + b, 0)) : null, kind: x.kind,
      note: say([party ? 'Apply as one group.' : '', ...x.notes]),
    };
  }).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || rank[a.kind] - rank[b.kind] || a.what.localeCompare(b.what));
}

/* ---------------------------------------------------------- calendar -- */

/** "Ann", "Ann and Bo", "Ann, Bo and Cy". */
export const namesText = (who) => (who.length < 2 ? who.join('') : `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}`);
const day = (iso) => iso.replace(/-/g, '');
const dayAfter = (iso) => isoOf(Date.parse(`${iso}T00:00:00Z`) / 86400000 + 1);

/** A calendar file of the items with a date: all-day events, each with a reminder a week before. The same item keeps its UID. */
export function todoICS(items, { title = 'HuntPlan party plan', site = 'https://hunt-plan.pages.dev', stamp = Date.now() } = {}) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HuntPlan//Party plan//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsText(title)}`];
  for (const x of items) {
    if (!x.date) continue;
    const words = `${x.what} (${namesText(x.who)})`;
    const url = `${site}${x.href}`;
    L.push('BEGIN:VEVENT', `UID:${x.id}@party.huntplan`, `DTSTAMP:${icsUtc(stamp)}`, `DTSTART;VALUE=DATE:${day(x.date)}`, `DTEND;VALUE=DATE:${day(dayAfter(x.date))}`,
      `SUMMARY:${icsText(words)}`, `DESCRIPTION:${icsText([x.note, `HuntPlan: ${url}`, 'Check with the agency before you count on this date.'].filter(Boolean).join('\n'))}`, `URL:${url}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(words)}`, `TRIGGER:${alarmTrigger(Date.parse(x.date) - stamp < 8 * 86400000 ? 1 : 7, true)}`, 'END:VALARM', 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return `${L.map(icsFold).join('\r\n')}\r\n`;
}

/* -------------------------------------------------------------- page -- */

/** "$28 Monty, $135 each Wyatt and Cody" when they don't all pay the same, else ''. */
export function sharesText(x, dollars) {
  const by = new Map();
  for (const s of x.shares || []) { if (!isNum(s.cost)) return ''; by.set(s.cost, [...(by.get(s.cost) || []), s.name]); }
  return by.size < 2 ? '' : [...by].sort((a, b) => a[0] - b[0]).map(([c, names]) => `${dollars(c)} ${names.length > 1 ? 'each ' : ''}${namesText(names)}`).join(', ');
}
/** The list as a text message, one line a job. */
export function todoText(items, { dollars, fmtDate, year }) {
  const line = (x) => { const each = new Set((x.shares || []).map((s) => s.cost)); return `${x.date ? `${fmtDate(x.date)}: ` : ''}${x.what} (${namesText(x.who)})${x.cost === null ? '' : `, ${sharesText(x, dollars) || `${dollars([...each][0])}${x.who.length > 1 ? ' each' : ''}`}`}`; };
  const [dated, later, late] = [items.filter((x) => x.date), items.filter((x) => !x.date && !x.late), items.filter((x) => x.late)];
  return [`Our ${year} hunting to-do list`, ...dated.map(line), ...(later.length ? ['No date yet:', ...later.map(line)] : []), ...(late.length ? ['Too late this year:', ...late.map(line)] : []), 'Check each date with the agency.'].join('\n');
}

/** The list by month: the date, who, what, and what it costs. `level`: the month headings' level. */
export function todoHTML(items, { esc, dollars, fmtDate, level = 4 }) {
  if (!items.length) return '<p class="pp-todo-none">Nothing to apply for or buy this year.</p>';
  const months = new Map();
  for (const x of items) { const k = x.date ? x.date.slice(0, 7) : ''; if (!months.has(k)) months.set(k, []); months.get(k).push(x); }
  const price = (x) => (x.late ? '' : x.cost === null ? '<b>Price not listed</b>' : `<b>${esc(dollars(x.cost))}</b><span>${[x.kind === 'points' ? '' : 'whole hunt', x.who.length > 1 ? `for ${x.who.length === 2 ? 'both' : `all ${x.who.length}`}` : ''].filter(Boolean).join(', ')}</span>${esc(sharesText(x, dollars)) && `<span>${esc(sharesText(x, dollars))}</span>`}`);
  const item = (x) => `<li class="pp-todo-item pp-todo-${x.kind}"><div class="pp-todo-date">${x.date ? `<time datetime="${esc(x.date)}">${esc(fmtDate(x.date))}</time>` : 'No date'}</div><div class="pp-todo-main"><span class="pp-todo-who">${esc(namesText(x.who))}</span><a class="pp-todo-what" href="${esc(x.href)}">${esc(x.what)}</a>${x.note ? `<span class="pp-todo-note">${esc(x.note)}</span>` : ''}</div><div class="pp-todo-cost">${price(x)}</div></li>`;
  return `<div class="pp-todo">${[...months].map(([k, list]) => `<h${level} class="pp-todo-month">${k ? monthName(k) : 'No date yet'}</h${level}><ul class="pp-todo-list">${list.map(item).join('')}</ul>`).join('')}</div>`;
}
