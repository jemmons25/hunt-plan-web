// The hunting calendar's logic, shared by the build (src/calendar-data.mjs), the browser (calendar.js) and the tests.
// Pure functions: no DOM. The data is /data/calendar.json (src/calendar-data.mjs), and every date in it is a date an
// agency's own record holds. Nothing here moves a date to another year.
//
// An event: { u: id, s: state slug, t: type (TYPES), l: label, d: ISO date, tm: time as printed, zn: time zone as printed,
//   h: 'HH:MM' on the state's own clock (only when the agency printed a time and a zone), st: status (STATUS), n: draw or
//   season name, k: kind, r: R | NR | both, sp: species groups, y: season year, q: agency's printed words, nt: notes,
//   src: [source index, page], a: anchor on /<state>/draws/, dr: draw id, lp: from last season's record,
//   se: { g: species, k: draw | general | other, n: hunts, on: hunts on this very day, from, to } for season events }
import { daysBetween, shortDate, todayIn } from './deadlines-core.js';
import { activeHunter } from './people.js';
import { spellMonths } from './hunt-deadline.js';

export const TYPES = [
  ['apply-open', 'Applications open', 'Opens'],
  ['apply-close', 'Application deadlines', 'Deadline'],
  ['points', 'Point purchase windows', 'Points'],
  ['results', 'Draw results', 'Results'],
  ['pay', 'Pay for or claim a tag', 'Pay by'],
  ['change', 'Change, withdraw or return', 'Change by'],
  ['sale', 'Leftover and returned tags', 'Tag sale'],
  ['otc', 'Tags sold without a draw', 'On sale'],
  ['season-open', 'Seasons open', 'Season opens'],
  ['season-close', 'Seasons close', 'Season closes'],
  ['harvest', 'Harvest report deadlines', 'Report by'],
];
export const TYPE_KEYS = TYPES.map((t) => t[0]);
export const typeLabel = (k) => (TYPES.find((t) => t[0] === k) || [k, k])[1];
export const typeShort = (k) => (TYPES.find((t) => t[0] === k) || [k, k, k])[2];

/** How sure a date is, in words. Everything but "confirmed" is drawn with a dashed edge and says so. */
export const STATUS = {
  confirmed: ['Confirmed', 'The agency printed this date.'],
  tentative: ['Tentative', 'The agency’s own words leave room for this date to move.'],
  yearly: ['Yearly date', 'The agency prints the day without a year. Check it before you count on it.'],
  worked: ['Worked out', 'The agency prints a rule, not a date. HuntPlan worked the date out from that rule.'],
};
export const isFirm = (e) => e.st === 'confirmed';

export const REMINDERS = [[0, 'No reminder'], [1, '1 day before'], [7, '7 days before'], [30, '30 days before']];
export const KIND_WORDS = { draw: 'drawn hunts', general: 'general season', other: 'other permits' };
export const RES_WORDS = { R: 'Residents', NR: 'Nonresidents', both: 'Residents and nonresidents' };

// The same groups the Hunt Finder calls big game (finder-core.js BIG_GAME_GROUPS); the tests hold the two together.
export const BIG_GAME = ['deer', 'elk', 'pronghorn', 'moose', 'bighorn sheep', 'mountain goat', 'bison', 'bear', 'mountain lion', 'barbary sheep', 'javelina', 'oryx', 'ibex', 'caribou', 'muskox', 'wild pig', 'turkey', 'wolf'];

/* ---------------------------------------------------- times and zones -- */

/** Each state agency's own clock. Idaho's agency works in Mountain time; Arizona has no daylight time. */
export const ZONES = {
  alaska: 'America/Anchorage', arizona: 'America/Phoenix', california: 'America/Los_Angeles', colorado: 'America/Denver', idaho: 'America/Denver', montana: 'America/Denver',
  nevada: 'America/Los_Angeles', 'new-mexico': 'America/Denver', oregon: 'America/Los_Angeles', utah: 'America/Denver', washington: 'America/Los_Angeles', wyoming: 'America/Denver',
};
const ZONE_WORDS = {
  'America/Anchorage': /^(alaska|ak[sd]?t\b)/i,
  'America/Phoenix': /^(arizona|mst\b)/i,
  'America/Los_Angeles': /^(pacific|p[sd]?t\b)/i,
  'America/Denver': /^(mountain|m[sd]?t\b|mtn\b)/i,
};
/** The IANA zone of a printed time zone, or null when the agency printed none (or one that is not the state's). */
export function zoneFor(slug, printed) {
  const tz = ZONES[slug];
  return tz && ZONE_WORDS[tz].test(String(printed || '').trim()) ? tz : null;
}

/** 'HH:MM' of a printed clock time. A deadline at "midnight" is the end of its day, so 23:59. */
export function parseClock(text) {
  const t = String(text || '').trim().toLowerCase().replace(/^before /, '');
  if (t === 'midnight') return '23:59';
  if (t === 'noon') return '12:00';
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(a|p)?\.?\s?(?:m\.?)?$/.exec(t);
  if (!m || (!m[3] && !m[2])) return null;
  let h = Number(m[1]);
  if (m[3]) h = (h % 12) + (m[3] === 'p' ? 12 : 0);
  if (h > 23 || Number(m[2] || 0) > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
}

/** "17:00" → "5:00 p.m."; any other printed time stays as printed. */
export function printedTime(text) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(text || ''));
  if (!m) return String(text || '');
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'a.m.' : 'p.m.'}`;
}
/** The agency's zone words, without the build's note beside them. '' when none is printed. */
export const printedZone = (z) => (!z || /^not printed/i.test(z) ? '' : String(z).split(/ as the booklet| \(WGFD/)[0].trim());
/** "5:00 p.m. Alaska time" as printed, or '' with no time. */
export function timeWords(e) {
  if (!e.tm) return '';
  return `${printedTime(e.tm)} ${printedZone(e.zn) || '(no time zone printed)'}`;
}

/**
 * A note when the zone the agency printed is not the one its clocks show that day ("MST" in April). The calendar uses the
 * state's own clock, which can differ from the printed letters by an hour.
 */
export function clockNote(e) {
  const m = /^(AK|M|P)([SD])T\b/.exec(printedZone(e.zn));
  if (!e.h || !m || e.s === 'arizona') return '';
  const at = wallToUtc(e.d, e.h, ZONES[e.s]);
  const jan = offsetAt(Date.UTC(+e.d.slice(0, 4), 0, 15), ZONES[e.s]);
  const now = offsetAt(at, ZONES[e.s]) === jan ? 'S' : 'D';
  return now === m[2] ? '' : `The agency prints ${m[0]}, but clocks there show ${m[1]}${now}T on this day. This entry uses the local clock, so the printed time could mean an hour earlier or later. Don’t wait for the last hour.`;
}

const parts = new Map();
/** Offset of a zone from UTC at an instant, in milliseconds. */
function offsetAt(ms, tz) {
  if (!parts.has(tz)) parts.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = Object.fromEntries(parts.get(tz).formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
/**
 * A clock time in a zone as a UTC instant (ms). When clocks go back, the hour that comes twice is the first one; when
 * they go forward, a time that is skipped moves on by the hour.
 */
export function wallToUtc(date, clock, tz) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, m] = clock.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, m);
  const before = offsetAt(wall - 86400000, tz);
  const after = offsetAt(wall + 86400000, tz);
  const first = wall - before;
  if (offsetAt(first, tz) === before) return first;
  const second = wall - after;
  return offsetAt(second, tz) === after ? second : first;
}

/* ------------------------------------------------------------ filters -- */

// The agencies print some ninety names for birds and small game ("ducks and coot", "coots"), so those are picked by family.
const MIGRATORY = /duck|goose|geese|brant|coot|waterfowl|swan|mergans|scaup|gallinule|snipe|\brail\b|crane|dove|pigeon|migratory|crow/;
const UPLAND = /quail|grouse|pheasant|partridge|chukar|ptarmigan|snowcock|upland|bobwhite/;
export const FAMILIES = [['migratory', 'Ducks, geese, cranes and doves'], ['upland', 'Upland birds'], ['small', 'Small game, furbearers and others']];
const inFamily = (s, f) => !BIG_GAME.includes(s) && s !== 'big game' && (f === 'migratory' ? MIGRATORY.test(s) : f === 'upland' ? UPLAND.test(s) : !MIGRATORY.test(s) && !UPLAND.test(s));
export const isFamily = (k) => FAMILIES.some((f) => f[0] === k);
/** True when an event's species cover the one picked: "all" covers everything and "big game" every big game animal. */
export const coversSpecies = (sp, want) => sp.some((s) => s === want || s === 'all' || (s === 'big game' && BIG_GAME.includes(want)) || (isFamily(want) && inFamily(s, want)));

/**
 * f: { states: [slug], species: group or family | '', types: [key], res: R | NR | '', past: bool }. An empty list means all.
 * todayOf(slug) is the state's own day; without `past`, days before it are left out.
 */
export function matches(e, f = {}, todayOf = null) {
  return (!f.states || !f.states.length || f.states.includes(e.s))
    && (!f.species || coversSpecies(e.sp, f.species))
    && (!f.types || !f.types.length || f.types.includes(e.t))
    && (!f.res || e.r === 'both' || e.r === f.res)
    && (f.past || !todayOf || e.d >= todayOf(e.s));
}

const order = (e) => TYPE_KEYS.indexOf(e.t);
export const byDate = (a, b) => a.d.localeCompare(b.d) || (a.h || '99').localeCompare(b.h || '99') || order(a) - order(b) || a.s.localeCompare(b.s) || a.n.localeCompare(b.n) || a.u.localeCompare(b.u);

/** Events of one day that say the same thing (state, kind of date, time) as one line, so 90 Wyoming draws are one. */
export function groupEvents(list) {
  const map = new Map();
  for (const e of [...list].sort(byDate)) {
    const key = [e.d, e.s, e.t, e.se ? '' : e.l, e.tm || '', e.mine ? e.u : ''].join('|');
    if (!map.has(key)) map.set(key, { key, d: e.d, s: e.s, t: e.t, l: e.l, events: [] });
    const g = map.get(key);
    g.events.push(e);
    if (e.se && g.events.length > 1) g.l = e.t === 'season-open' ? 'First hunts open' : 'Last hunts close';
  }
  // What a hunter must do comes before what opens or closes in the field.
  const rank = { 'apply-close': 0, pay: 1, points: 2, harvest: 3, change: 4, sale: 5, 'apply-open': 6, results: 7, otc: 8, 'season-open': 9, 'season-close': 10 };
  return [...map.values()].sort((a, b) => a.d.localeCompare(b.d) || rank[a.t] - rank[b.t] || a.s.localeCompare(b.s) || a.key.localeCompare(b.key));
}
/** [[date, groups]], in order. */
export function byDay(list) {
  const out = new Map();
  for (const g of groupEvents(list)) {
    if (!out.has(g.d)) out.set(g.d, []);
    out.get(g.d).push(g);
  }
  return [...out];
}

/* -------------------------------------------------------------- months -- */

const pad = (n) => String(n).padStart(2, '0');
export const monthOf = (iso) => iso.slice(0, 7);
export function addMonths(ym, n) {
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (ym) => `${LONG[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const longDay = (iso) => `${DAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]}, ${LONG[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}`;
/** Weeks (Sunday first) of a month: ISO dates, null outside the month. */
export function monthWeeks(ym) {
  const [y, m] = ym.split('-').map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

/* ----------------------------------------------------------- not released -- */

/**
 * Draws whose next date the agency has not released, one row per draw through the years:
 * [{ s, n, k, r, sp, a, y: season with no date yet | null, what, says: agency's words, last: newest past deadline }].
 * A past date is only ever shown as the past date it is.
 */
export function unreleased(draws, events, todayOf) {
  const of = new Map();
  for (const e of events) if (e.dr && !e.lp) of.set(`${e.s}|${e.a}`, [...(of.get(`${e.s}|${e.a}`) || []), e]);
  const series = new Map();
  for (const d of draws) {
    if (d.k === 'over the counter' || d.k === 'add-on') continue; // bought, so there is no date to wait for
    const key = `${d.s}|${d.i}`;
    if (!series.has(key)) series.set(key, []);
    series.get(key).push(d);
  }
  const rows = [];
  for (const list of series.values()) {
    list.sort((a, b) => a.y.localeCompare(b.y));
    const newest = list[list.length - 1];
    const today = todayOf(newest.s);
    const all = list.flatMap((d) => of.get(`${d.s}|${d.a}`) || []);
    const row = { s: newest.s, n: newest.n, k: newest.k, r: newest.r, sp: newest.sp, a: newest.a };
    const ends = all.filter((e) => e.f === 'apply_close').map((e) => e.d).sort();
    const past = ends.filter((x) => x < today).pop() || null;
    const ahead = all.filter((e) => e.d >= today && ['apply_open', 'apply_close', 'more_dates', 'period', 'deadline'].includes(e.f));
    if (!ahead.length) {
      // The newest record may hold no date (the agency has not printed it) or only dates that are over.
      const undated = !(of.get(`${newest.s}|${newest.a}`) || []).some((e) => e.f === 'apply_open' || e.f === 'apply_close');
      rows.push({ ...row, y: undated ? newest.y : nextYear(newest.y), what: 'Application dates', says: undated ? newest.w || '' : '', last: past });
    } else {
      const next = ahead.sort(byDate).pop();
      const rec = list.find((d) => d.a === next.a);
      const mine = of.get(`${rec.s}|${rec.a}`) || [];
      if (['draw', 'second draw', 'points only', 'raffle'].includes(rec.k) && !mine.some((e) => e.f === 'period' || e.f === 'deadline')) {
        const miss = [['apply_open', 'Opening date'], ['apply_close', 'Deadline']].filter(([f]) => !mine.some((e) => e.f === f) && !(f === 'apply_open' && next.d <= today));
        if (rec.k !== 'points only' && !mine.some((e) => e.f === 'results')) miss.push(['results', 'Results date']);
        if (miss.length) rows.push({ ...row, a: rec.a, n: rec.n, y: rec.y, what: miss.map((m, i) => (i ? m[1].toLowerCase() : m[1])).join(' and '), says: miss.map((m) => (rec.pw || {})[m[0]]).filter(Boolean).join('; '), last: past, part: true });
      }
    }
  }
  return rows.sort((a, b) => a.s.localeCompare(b.s) || a.n.localeCompare(b.n));
}
const nextYear = (y) => (/^\d{4}$/.test(y) ? String(Number(y) + 1) : /^(\d{4})-(\d{2})$/.test(y) ? `${Number(y.slice(0, 4)) + 1}-${pad((Number(y.slice(5)) + 1) % 100)}` : null);

/* --------------------------------------------------------- my calendar -- */

/**
 * What "My calendar" shows, from the hunter's own planner profile and saved hunts:
 * { states: { slug: 'R' | 'NR' | '' }, species: [group], draws: Set("slug|draw id"), any }.
 * profile = WHP-PROFILE (or null), picked = the planner's states (slugs), abbr = { UT: 'utah' }.
 */
export function mineOf(profile, picked = [], abbr = {}, saved = []) {
  const h = activeHunter(profile);
  const pref = (profile && profile.preferences) || {};
  const slugs = new Set(picked);
  if (!slugs.size) for (const st of [...((pref.travel && pref.travel.states) || []), ...Object.keys((h && h.points) || {}), h && h.home_state]) if (abbr[st]) slugs.add(abbr[st]);
  const home = h && !h.nonresident_alien ? h.home_state : h ? '--' : null;
  const of = Object.fromEntries(Object.entries(abbr).map(([a, s]) => [s, a]));
  const states = {};
  if (h) for (const s of slugs) states[s] = home ? (home === of[s] ? 'R' : 'NR') : '';
  const homeIn = Object.fromEntries(home ? [...new Set(saved.map((x) => x.s))].map((s) => [s, home === of[s] ? 'R' : 'NR']) : []);
  const draws = new Set(saved.flatMap((x) => (x.draws || []).map((d) => `${x.s}|${d}`)));
  return { states, species: Array.isArray(pref.species) ? pref.species : [], draws, saved: homeIn, any: Object.keys(states).length > 0 || saved.length > 0 };
}
/** Whether an event belongs in My calendar: a saved hunt's own dates and draws, or the profile's states and species. */
export function isMine(e, m) {
  if (e.mine) return true;
  const res = m.states[e.s];
  const own = res ?? (m.saved || {})[e.s]; // a saved hunt's state may not be one of the picked ones
  // A saved hunt's draws, but only the ones for this hunter's residency: Wyoming has a set for each.
  if (e.dr && m.draws.has(`${e.s}|${e.dr}`)) return !own || e.r === 'both' || e.r === own;
  if (res === undefined) return false;
  return (!res || e.r === 'both' || e.r === res) && (!m.species.length || m.species.some((g) => coversSpecies(e.sp, g)));
}
/** A saved hunt's own opening and closing days. hunt = { s, id, n, g, kind, year, href, seasons: [[open, close]], st }. */
export function savedEvents(hunt) {
  const seasons = (hunt.seasons || []).filter(([a, b]) => a && b);
  return seasons.flatMap(([open, close], i) => {
    const base = { s: hunt.s, n: hunt.n, k: 'saved hunt', r: 'both', sp: [hunt.g], y: String(hunt.year || ''), st: hunt.st || 'confirmed', mine: true, href: hunt.href };
    const u = `hunt-${hunt.id.replace(/[^A-Za-z0-9-]+/g, '-')}${i ? `-${i + 1}` : ''}`;
    return [{ ...base, u: `${u}-open`, t: 'season-open', l: 'Your saved hunt opens', d: open }, { ...base, u: `${u}-close`, t: 'season-close', l: 'Your saved hunt closes', d: close }];
  });
}

const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const DAY = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?\\s*(\\d{1,2})(?!\\d)(?:,?\\s+(20\\d\\d)\\b)?';
const RANGE = new RegExp(`\\b${DAY}\\s*[-–]\\s*${DAY}`, 'g');
/**
 * Oregon's printed season dates ("Nov. 1 - Nov. 30", "Dec. 1 - Mar. 31, 2027") as day ranges. ODFW prints a year only
 * beside a date outside the season list's own year, so a date with no year is in that year, or runs into the printed one.
 */
export function oregonRanges(text, year) {
  const out = [];
  for (const m of spellMonths(text).matchAll(RANGE)) {
    const [m1, m2] = [MON[m[1].slice(0, 3).toLowerCase()], MON[m[4].slice(0, 3).toLowerCase()]];
    const wraps = m2 < m1 || (m2 === m1 && Number(m[5]) < Number(m[2]));
    const y2 = Number(m[6]) || (m[3] ? Number(m[3]) : year) + (wraps ? 1 : 0);
    const y1 = Number(m[3]) || (wraps ? y2 - 1 : y2);
    out.push({ start: Date.UTC(y1, m1, Number(m[2])) / 86400000, end: Date.UTC(y2, m2, Number(m[5])) / 86400000 });
  }
  return out;
}


/* ----------------------------------------------------------- Hunt Finder -- */

/** The Hunt Finder with the filters of a season line. `ym` (YYYY-MM) is the finder's filter for one month of one year. */
export function finderHref({ s, g, k, r, ym }) {
  const q = new URLSearchParams();
  if (g) q.set('species', g);
  if (s) q.set('states', s);
  if (r === 'R' || r === 'NR') q.set('res', r === 'R' ? 'resident' : 'nonresident');
  if (ym) { q.set('ym', ym); q.set('youth', 'all'); } // the count holds youth-only hunts, so the list does too
  if (k) q.set('kind', k);
  return `/hunts/?${q}`;
}
export const eventFinder = (e) => (e.se ? finderHref({ s: e.s, g: e.se.g, k: e.se.k, r: e.r, ym: e.d.slice(0, 7) }) : null);

/**
 * Why nothing is shown: 'none-held' (no agency record HuntPlan holds has such a date in the picked states),
 * 'past-only' (every date found is over) or 'no-match'. Never read as "the agency has no such date".
 */
export function emptyReason(events, f, todayOf) {
  const wide = events.filter((e) => matches(e, { ...f, past: true }));
  if (wide.length) return wide.every((e) => e.d < todayOf(e.s)) ? 'past-only' : 'no-match';
  return events.some((e) => matches(e, { states: f.states, types: f.types, past: true })) ? 'no-match' : 'none-held';
}

/* ----------------------------------------------------------- iCalendar -- */

const utf8 = (ch) => { const c = ch.codePointAt(0); return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; };
/** Escape a TEXT value (RFC 5545 3.3.11). Control characters are not allowed in one, so they go. */
export const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
/** Fold a content line at 75 octets (RFC 5545 3.1), never inside a character. */
export function icsFold(line) {
  const out = [];
  let cur = '';
  let n = 0;
  for (const ch of line) {
    const b = utf8(ch);
    if (n + b > 75) { out.push(cur); cur = ' '; n = 1; }
    cur += ch;
    n += b;
  }
  out.push(cur);
  return out.join('\r\n');
}
const day = (iso) => iso.replace(/-/g, '');
const dayAfter = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
export const icsUtc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

/** Before a timed event: n × 24 hours. Before an all-day one: 9 a.m., n days earlier (the event starts at midnight). */
export const alarmTrigger = (days, allDay) => (!allDay ? `-P${days}D` : days === 1 ? '-PT15H' : `-P${days - 1}DT15H`);

/** What an event is, in one line: "Utah: Application deadline: 2027 Turkey, Limited-Entry". */
export function eventTitle(e, name) {
  const pre = isFirm(e) ? '' : `${STATUS[e.st][0]}: `;
  const time = e.tm && !e.h ? ` (${timeWords(e)})` : '';
  return `${pre}${name}: ${e.l}: ${e.n}${time}`;
}

/**
 * An iCalendar file. data = { states: { slug: { name, agency } }, sources: [{ url, title }], site }. A time with a printed
 * zone is written as its UTC instant, so it is right in every calendar and across daylight saving; a date with no time, or
 * with a time but no printed zone, is an all-day event. The same event always has the same UID, so a new file updates it.
 */
export function icsCalendar(events, data, { days = 0, name = 'HuntPlan calendar', stamp = Date.now() } = {}) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HuntPlan//Hunting calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsText(name)}`];
  for (const e of [...events].sort(byDate)) {
    const st = data.states[e.s];
    const src = e.src && data.sources[e.src[0]];
    const link = `${data.site}${e.href || eventFinder(e) || (e.a ? `/${e.s}/draws/#${e.a}` : '/calendar/')}`;
    const title = eventTitle(e, st.name);
    const text = [
      `${e.l}: ${shortDate(e.d)}${e.tm ? `, ${timeWords(e)}` : ''}${e.y && !e.se ? ` (${e.y} season)` : ''}`,
      e.tm === 'midnight' || e.tm === 'before midnight' ? 'Midnight at the end of this day.' : null,
      `${STATUS[e.st][0]}. ${STATUS[e.st][1]}`,
      e.se ? seasonWords(e, st.agency) : null,
      e.k && !e.se ? `${e.k[0].toUpperCase()}${e.k.slice(1)}. ${RES_WORDS[e.r]}.` : null,
      e.q ? `${st.agency} prints: “${e.q}”` : null,
      ...(e.nt || []).map((x) => `Note: ${x}`),
      clockNote(e) || null,
      src ? `Source: ${src.title}${e.src[1] != null ? `, page ${e.src[1]}` : ''}: ${src.url}` : null,
      `HuntPlan: ${link}`,
      'Check with the agency before you count on this date.',
    ].filter(Boolean).join('\n');
    L.push('BEGIN:VEVENT', `UID:${e.u}@calendar.huntplan`, `DTSTAMP:${icsUtc(stamp)}`);
    if (e.h) L.push(`DTSTART:${icsUtc(wallToUtc(e.d, e.h, ZONES[e.s]))}`);
    else L.push(`DTSTART;VALUE=DATE:${day(e.d)}`, `DTEND;VALUE=DATE:${day(dayAfter(e.d))}`);
    L.push(`SUMMARY:${icsText(title)}`, `DESCRIPTION:${icsText(text)}`, `URL:${link}`, `STATUS:${isFirm(e) ? 'CONFIRMED' : 'TENTATIVE'}`, 'TRANSP:TRANSPARENT');
    if (days > 0) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, `TRIGGER:${alarmTrigger(days, !e.h)}`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return `${L.map(icsFold).join('\r\n')}\r\n`;
}

/** The first month of the hunting year (July to June) a month falls in. */
export const huntingYear = (ym) => `${+ym.slice(5) >= 7 ? ym.slice(0, 4) : Number(ym.slice(0, 4)) - 1}-07`;

/** "12 of the 40 hunts that make up these dates open on this day." */
export function seasonWords(e, agency = 'The agency') {
  const { n, on, from, to } = e.se;
  const num = (x) => x.toLocaleString('en-US');
  const verb = e.t === 'season-open' ? ['opens', 'open'] : ['closes', 'close'];
  const many = n === 1 ? `The hunt ${verb[0]} on this day.` : `${num(on)} of ${num(n)} hunts ${on === 1 ? verb[0] : verb[1]} on this day.`;
  return `${many} ${n === 1 ? 'It is' : 'At least one of them is'} open every day from ${shortDate(from)} to ${shortDate(to)}. Dates differ by hunt, so open the list and check yours.`;
}
export { daysBetween, shortDate, todayIn };
