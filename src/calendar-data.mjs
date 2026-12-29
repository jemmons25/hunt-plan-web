// The hunting calendar's data (dist/data/calendar.json, read by public/js/calendar.js). Built only from records the site
// already holds: each state's draws.json, the hunts' own season dates, and the harvest report lines named in HARVEST.
//
// Rules: an event is a full date from a record. "Last published" dates keep their own (past) year. A date HuntPlan worked
// out from an agency's rule, a yearly date printed without a year and a date the agency calls tentative are marked
// (public/js/calendar-core.js STATUS). Nothing here is paid: no odds, applicants or harvest figures.

import { sourceLabel } from './source-names.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE } from '../site.config.mjs';
import { NOT_EVENTS, drawAnchors, drawDates, drawStates, oregonRows, oregonWindows, oregonDeadlineSource } from './deadlines-pages.mjs';
import { westernSlugs, westernState } from './western-data.mjs';
import { finderRows } from './western-emit.mjs';
import { STATES } from './states.mjs';
import { dataYear } from './data.mjs';
import { fromAppHunt, isoRanges, kindGroup, speciesGroup, statePool } from '../public/js/finder-core.js';
import { seriesOf } from '../public/js/species-dates.js';
import { TYPE_KEYS, parseClock, zoneFor } from '../public/js/calendar-core.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const readJson = (...p) => (existsSync(join(ROOT, ...p)) ? JSON.parse(readFileSync(join(ROOT, ...p), 'utf8')) : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/* ----------------------------------------------------------- draw dates -- */

// Kinds of record a hunter buys from without a drawing. "Over the counter" is its own kind of event.
const SALE = ['leftover sale', 'first-come', 'reissue'];
const FIELD = /^(?:last_published\.)?(apply_open|apply_close|results|buy_by|surrender_by|licenses_by|modify_withdraw_by|first_come)(?:\.last_published)?$/;
const PART = /^(?:periods\.\d+\.(apply_open|apply_close|results)|codes\.\d+\.(deadline)|(more_dates)\.\d+)$/;
/** Dates in a draw record that are not a date for a hunter: the day a price was read, and season tables (hunts have them). */
export { NOT_EVENTS };

/** 'apply_close', 'more_dates', … for a date's path in the record; null when it is not a calendar date. */
export function fieldOf(path) {
  const m = FIELD.exec(path);
  if (m) return m[1];
  const p = PART.exec(path);
  return p ? p[1] || p[2] || p[3] : null;
}

/** [type, label] of one date of a draw record. */
export function typeOf(field, kind) {
  const sale = SALE.includes(kind);
  const otc = kind === 'over the counter' || kind === 'add-on';
  const points = kind === 'points only';
  switch (field) {
    case 'apply_open': return sale ? ['sale', 'Tag sale starts'] : otc ? ['otc', 'On sale from'] : points ? ['points', 'Point applications open'] : ['apply-open', 'Applications open'];
    case 'apply_close':
    case 'deadline': return sale ? ['sale', 'Tag sale ends'] : otc ? ['otc', 'Last day of sale or use'] : points ? ['points', 'Point application deadline'] : ['apply-close', 'Application deadline'];
    case 'first_come': return ['sale', 'First-come sale starts'];
    case 'more_dates': return sale ? ['sale', 'Tag sale'] : ['apply-open', 'Another date'];
    case 'results': return ['results', 'Results'];
    case 'licenses_by': return ['results', 'Licenses issued'];
    case 'buy_by': return ['pay', 'Pay for or claim the tag by'];
    case 'surrender_by': return ['change', 'Return the tag by'];
    case 'modify_withdraw_by': return ['change', 'Change or withdraw by'];
    default: return null;
  }
}

const WORKED = /worked out|the date is the last day of|from the licence year rule|so the first sale is/i;
const YEARLY = /printed with no year|standing (?:rule|date)|without a year|prints? (?:these dates |the day |this date )?(?:with )?no year|no year;|for each year|each year/i;
const YEAR_KNOWN = /it is the 20\d\d(?:-\d\d)? (?:draw sheet|season)/i;
const SOFT = /tentative|on or around|approximately|generally|as early as|subject to change|expected/i;
/** How sure a date is, from the record's own words. */
export function statusOf(printed, notes) {
  const n = notes.join(' ');
  if (WORKED.test(n) || /so the first sale is|last day of (?:the next )?February/i.test(printed || '')) return 'worked';
  if (SOFT.test(`${printed || ''} ${n}`)) return 'tentative';
  if ((YEARLY.test(n) || /each year|every year/i.test(printed || '')) && !YEAR_KNOWN.test(n)) return 'yearly';
  return 'confirmed';
}

const groupsOf = (list) => {
  const out = [...new Set(arr(list).map((x) => (/^any species|^all$/i.test(x) ? 'all' : speciesGroup(x))).filter(Boolean))];
  return out.length ? out : ['all'];
};

/** Collects each source file once: its index in `list`. */
function sourceBook() {
  const draw = (readJson('data', 'western', 'draw-sources.json') || {}).states || {};
  const hunts = {};
  const list = [];
  const at = new Map();
  const add = (url, title) => {
    if (!at.has(url)) { at.set(url, list.length); list.push({ url, title }); }
    return at.get(url);
  };
  return {
    list,
    /** [index, page] of a cite ({ file, page, url }), or null when its web address is not on record. */
    cite(slug, c) {
      if (!isObj(c)) return null;
      if (!(slug in hunts)) hunts[slug] = (readJson('data', 'western', 'sources', `${slug}.json`) || {}).files || {};
      const f = (draw[slug] && draw[slug].files[c.file]) || hunts[slug][c.file];
      const url = (f && f.url) || c.url;
      return url && /^https:\/\//.test(url) ? [add(url, (f && f.title) || c.booklet || sourceLabel(c.file)), c.page ?? null] : null;
    },
    link: (url, title) => [add(url, title), null],
  };
}
const firstCites = (rec) => [rec.sources, rec.source].filter(isObj).flatMap((p) => Object.values(p)).flatMap((v) => (Array.isArray(v) ? v : [v])).filter((c) => isObj(c) && c.file);

/** The calendar's events and draw list of one state's draw records. */
export function drawEvents(st, book = sourceBook()) {
  const anchors = drawAnchors(st.draws);
  const events = [];
  const draws = [];
  st.draws.forEach((rec, i) => {
    const kind = rec.kind || 'draw';
    const sp = groupsOf(rec.species);
    const y = String(rec.season_year ?? rec.year ?? '');
    const words = (k) => { const v = rec[k]; return isObj(v) && !ISO.test(v.date || '') ? v.as_printed || v.text || v.note || '' : typeof v === 'string' && !ISO.test(v) ? v : ''; };
    draws.push({ s: st.slug, i: seriesOf(rec.draw_id || anchors[i]), a: anchors[i], n: rec.name || rec.draw_id, k: kind, r: rec.residency || 'both', sp, y, w: words('apply_close') || words('apply_open'), pw: Object.fromEntries(['apply_open', 'apply_close', 'results'].map((k) => [k, words(k)]).filter(([, v]) => v)) });
    for (const d of drawDates(rec)) {
      const f = fieldOf(d.path);
      const type = f && typeOf(f, kind);
      if (!type) continue;
      // Colorado's sheep and goat brochure prints the clock time beside the date ("8 p.m. MT").
      const beside = !d.time && /^Time as printed: (.+?) (MT|PT|AKT)$/.exec(d.notes.find((x) => x.startsWith('Time as printed: ')) || '');
      const tm = d.time || (beside && beside[1]) || null;
      const zn = d.time ? d.time_zone : beside ? beside[2] : null;
      const tz = tm && zoneFor(st.slug, zn);
      const h = tz && parseClock(tm);
      const notes = d.notes.filter((x) => !x.startsWith('Time as printed: ') && !/^printed(?: \(.*\))?$/.test(x));
      const src = [...d.cites, ...firstCites(rec)].map((c) => book.cite(st.slug, c)).find(Boolean);
      const part = /^(?:periods|codes)\./.test(d.path) ? d.label.split(': ')[0] : '';
      const field = /^(?:periods)\./.test(d.path) ? 'period' : f;
      events.push({
        u: `${st.slug}-${anchors[i].slice(2)}-${d.path.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
        s: st.slug, t: type[0], l: type[1], f: field, d: d.date,
        ...(tm ? { tm } : {}), ...(tm && zn ? { zn } : {}), ...(h ? { h } : {}),
        st: statusOf(d.printed, d.notes), n: `${rec.name || rec.draw_id}${part ? `: ${part}` : ''}`, k: kind, r: rec.residency || 'both', sp,
        y: d.lastPublished && d.lastPublished.year ? String(d.lastPublished.year) : y,
        ...(d.printed ? { q: d.printed } : {}), ...(notes.length ? { nt: [...new Set(notes)] } : {}), ...(src ? { src } : {}),
        a: anchors[i], dr: rec.draw_id || null, ...(d.lastPublished ? { lp: 1 } : {}),
      });
    }
  });
  // A later record often repeats the season before as "last published". The season's own record is the one kept.
  const own = new Set(events.filter((e) => !e.lp).flatMap((e) => [`${seriesOf(e.dr)}|${e.l}|${e.d}`, `${e.l}|${e.d}|${e.q || ''}`]));
  const kept = events.filter((e) => !e.lp || !(own.has(`${seriesOf(e.dr)}|${e.l}|${e.d}`) || own.has(`${e.l}|${e.d}|${e.q || ''}`)));
  return { events: kept, draws };
}

/* --------------------------------------------------------------- seasons -- */

/**
 * The hunts of every state as { s, g: species group, kinds, R, NR, ranges, st, old }, read from the Hunt Explorer's own
 * records, so a number here and the list it opens hold the same hunts. `old` = an earlier year's hunt. NR is null when
 * the agency files don't say whether nonresidents may hunt it. `full` = the agency prints whole dates: words with no year ("Sept 1 – Nov 30")
 * count toward a month but make no dated event.
 */
export function seasonHunts() {
  const out = [];
  const add = (F, st) => out.push({ s: F.slug, g: F.group, kinds: [...new Set((F.kinds && F.kinds.length ? F.kinds : [F.kind]).map(kindGroup).filter(Boolean))], R: F.open.R !== false, NR: F.open.NR, ranges: F.ranges, st, old: !!F.drawOver, full: F.source === 'app' || isoRanges(F.raw.season).length > 0 });
  for (const slug of westernSlugs()) {
    const state = westernState(slug);
    if (!state) continue;
    for (const F of statePool(finderRows(state), { slug, name: slug }, { past: true }).records) if (F.raw.season_type !== 'closed') add(F, 'confirmed');
  }
  for (const slug of ['idaho', 'oregon']) {
    const file = readJson('data', 'states', slug, `${dataYear(slug)}.json`);
    for (const h of arr(file && file.hunts)) {
      add(fromAppHunt(h, { slug, name: slug }), slug === 'oregon' ? 'yearly' : 'confirmed');
    }
  }
  return out;
}

const isoOf = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
/** Stretches of days on which at least one of the hunts is open: [{ from, to, hunts: Set }], as day numbers. */
export function stretches(hunts) {
  const all = hunts.flatMap((h) => h.ranges.map((r) => ({ ...r, h }))).filter((r) => r.end >= r.start).sort((a, b) => a.start - b.start || a.end - b.end);
  const out = [];
  for (const r of all) {
    const last = out[out.length - 1];
    if (last && r.start <= last.to + 1) { last.to = Math.max(last.to, r.end); last.hunts.add(r.h); } else out.push({ from: r.start, to: r.end, hunts: new Set([r.h]) });
  }
  return out;
}

/**
 * Season events, one opening and one closing per stretch of open days, for each state, species and kind of hunt; and the
 * number of hunts open in each month. Residents and nonresidents get one line when their hunts share the same days.
 */
export function seasonEvents(hunts = seasonHunts()) {
  const groups = new Map();
  const undated = {};
  for (const h of hunts) {
    if (!h.g) continue;
    if (!h.ranges.length && !h.old) undated[h.s] = (undated[h.s] || 0) + 1;
    for (const k of h.kinds) {
      const key = `${h.s}|${h.g}|${k}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(h);
    }
  }
  const events = [];
  const months = [];
  for (const [key, list] of groups) {
    const [s, g, k] = key.split('|');
    const lines = new Map();
    for (const r of ['R', 'NR']) {
      for (const x of stretches(list.filter((h) => h.full !== false && h[r] !== false))) {
        const id = `${x.from}|${x.to}`;
        const was = lines.get(id);
        if (was) { was.r = 'both'; for (const h of x.hunts) was.hunts.add(h); } else lines.set(id, { ...x, r });
      }
    }
    for (const x of lines.values()) {
      const from = isoOf(x.from);
      const to = isoOf(x.to);
      const base = { s, n: `${g}, ${{ draw: 'drawn hunts', general: 'general season', other: 'other permits' }[k]}`, k, r: x.r, sp: [g], st: list[0].st };
      const on = (d, end) => [...x.hunts].filter((h) => h.ranges.some((r) => r[end] === d)).length;
      const id = `season-${s}-${g}-${k}-${x.r}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      events.push({ u: `${id}-open-${from}`, t: 'season-open', l: x.hunts.size === 1 ? 'Season opens' : 'First hunts open', d: from, ...base, y: from.slice(0, 4), se: { g, k, n: x.hunts.size, on: on(x.from, 'start'), from, to } });
      events.push({ u: `${id}-close-${to}`, t: 'season-close', l: x.hunts.size === 1 ? 'Season closes' : 'Last hunts close', d: to, ...base, y: to.slice(0, 4), se: { g, k, n: x.hunts.size, on: on(x.to, 'end'), from, to } });
    }
    const m = {};
    for (const h of list) {
      const seen = new Set();
      for (const r of h.ranges) for (let ym = isoOf(r.start).slice(0, 7); ym <= isoOf(r.end).slice(0, 7); ym = next(ym)) seen.add(ym);
      for (const ym of seen) { const c = (m[ym] ??= [0, 0, 0]); c[0]++; if (h.R) c[1]++; if (h.NR === true) c[2]++; }
    }
    if (Object.keys(m).length) months.push({ s, g, k, m });
  }
  return { events, months, undated };
}
const next = (ym) => (ym.endsWith('-12') ? `${Number(ym.slice(0, 4)) + 1}-01` : `${ym.slice(0, 5)}${String(Number(ym.slice(5)) + 1).padStart(2, '0')}`);

/* -------------------------------------------------------- harvest reports -- */

// The harvest report deadlines the agencies' regulation records print, each with the record and the words it rests on.
// The build stops if a record no longer holds its words, so a date can't outlive its source.
export const HARVEST = [
  { s: 'california', rec: 'digest-p24-mandatory-harvest-reporting-for-all-deer-tag-holders', d: '2027-01-31', words: 'submit the report by January 31', sp: ['deer'], n: 'Deer tag harvest report', y: '2026', st: 'yearly', nt: ['The 2026 digest prints January 31 with no year. It is the end of the 2026 deer tags’ reporting time. A deer you take must also be reported within 30 days.'] },
  { s: 'california', rec: 'digest-p63-mandatory-presentation-of-bear-skull', d: '2027-02-01', words: 'all bear tags must be returned to the CDFW no later than February 1, 2027', sp: ['bear'], n: 'Bear tag return', y: '2026' },
  { s: 'new-mexico', rec: 'NM-p10-1', d: '2026-02-15', words: 'Feb. 15 Deadline to submit 2025–26 harvest reports for deer, elk, pronghorn and turkey license holders', sp: ['deer', 'elk', 'pronghorn', 'turkey'], n: 'Harvest report, deer, elk, pronghorn and turkey', y: '2025-26' },
  { s: 'new-mexico', rec: 'NM-p10-1', d: '2026-03-18', words: 'Mar. 18 Deadline to submit late 2025–26 harvest reports for deer, elk, pronghorn and turkey', sp: ['deer', 'elk', 'pronghorn', 'turkey'], n: 'Late harvest report, deer, elk, pronghorn and turkey', y: '2025-26' },
  { s: 'new-mexico', rec: 'NM-p10-1', d: '2026-04-07', words: 'April 7 Deadline to submit 2025–26 harvest reports for Barbary Sheep, Ibex, Javelina, Oryx and Trapper License holders', sp: ['barbary sheep', 'ibex', 'javelina', 'oryx'], n: 'Harvest report, Barbary sheep, ibex, javelina and oryx', y: '2025-26' },
  { s: 'nevada', rec: 'NV-SG-upland-game-bird-rabbit-dove-crow-himalayan-snowcock', d: '2026-12-31', words: 'Please provide questionnaire results for Himalayan Snowcock by Dec. 31, 2026', sp: ['himalayan snowcock'], n: 'Himalayan snowcock questionnaire', y: '2026' },
  { s: 'nevada', rec: 'NV-SG-migratory-game-bird-seasons-intro-3', d: '2027-02-28', words: 'This questionnaire must be completed by Feb. 28 of each year', sp: ['swan'], n: 'Swan harvest questionnaire', y: '2026', st: 'yearly' },
  { s: 'utah', rec: 'UT-REG-0535', d: '2027-02-15', words: 'for hunts ending Jan. 16 or later, by Feb. 15, 2027', sp: ['big game'], n: 'Harvest report for hunts ending Jan. 16 or later', y: '2026', nt: ['For every other hunt the report is due within 30 days of the end of the hunt.'] },
  { s: 'washington', rec: 'mandatory-hunter-reporting-06', d: '2027-01-31', words: 'Reports Due By: January 31, 2027', sp: ['deer', 'elk', 'bear', 'moose', 'bighorn sheep', 'mountain goat', 'turkey'], n: 'Hunter report for every 2026 tag and permit', y: '2026', tm: 'midnight' },
];
// Agencies that print only a rule counted from the kill or the season's end: said in the table, never turned into a date.
export const HARVEST_RULES = [
  { s: 'alaska', find: /Successful hunters must report within 15 days of kill, unless specified otherwise on permit/, text: 'Permit hunts: within 15 days of the kill, unless the permit says otherwise' },
  { s: 'arizona', find: /All hunters must report their bear or mountain lion harvest online within 48 hours/, text: 'Bear and mountain lion: within 48 hours' },
  { s: 'colorado', find: /All moose license holders must complete and return a mandatory report provided by CPW within 30 days after their hunting season ends/, text: 'Moose: within 30 days after the season ends' },
  { s: 'idaho', find: /For each deer, elk, or pronghorn tag purchased, hunters must submit a report within 10 days after harvest, or if the hunter does not hunt or harvest, within 10 days after the closing date/, text: 'Deer, elk and pronghorn: within 10 days of the kill or of the season’s end' },
  { s: 'montana', find: /must personally report their black bear harvest within 48 hours/, text: 'Black bear: within 48 hours' },
  { s: 'utah', find: /within 30 days of the end of the hunt season/, text: 'Big game: within 30 days of the hunt’s end' },
  { s: 'wyoming', find: /Within three \(3\) consecutive days \(seventy-two \(72\) hours\) after taking a wild bison/, text: 'Bison: within 72 hours' },
];

export function harvestEvents(book = sourceBook()) {
  const flat = (s) => String(s || '').replace(/\s+/g, ' ');
  return HARVEST.flatMap((x) => {
    const st = westernState(x.s);
    if (!st) return [];
    const rec = arr(st.regulations).find((r) => r.id === x.rec);
    if (!rec || !flat(rec.text).includes(x.words)) throw new Error(`calendar: ${x.s} ${x.rec} no longer prints “${x.words}”`);
    const src = book.cite(x.s, rec.source);
    return [{ u: `${x.s}-harvest-${x.rec}-${x.sp[0]}-${x.d}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase(), s: x.s, t: 'harvest', l: 'Harvest report due', f: 'harvest', d: x.d, ...(x.tm ? { tm: x.tm } : {}), st: x.st || 'confirmed', n: x.n, k: 'harvest report', r: 'both', sp: x.sp, y: x.y, q: x.words, ...(x.nt ? { nt: x.nt } : {}), ...(src ? { src } : {}) }];
  });
}

/* ------------------------------------------------------------- the whole -- */

/** Everything the calendar page and the browser need. */
export function calendarData() {
  const book = sourceBook();
  const states = drawStates();
  const events = [];
  const draws = [];
  for (const st of states) {
    const r = drawEvents(st, book);
    events.push(...r.events);
    draws.push(...r.draws);
  }
  // ODFW's booklet prints Oregon's draw days in a table of its own; the year is the booklet's.
  const printed = oregonDeadlineSource();
  const orDraws = oregonWindows().flatMap((w) => [['apply-close', 'Application deadline', w.c], ['results', 'Results', w.x]].filter((x) => x[2]).map(([t, l, d]) => ({
    u: `oregon-${w.t.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${t}`, s: 'oregon', t, l, d, st: 'yearly', n: w.t, k: 'draw', r: 'both', sp: w.sp, y: d.slice(0, 4), href: w.h,
    ...(printed ? { src: [book.link(printed.url, printed.booklet)[0], printed.page ?? null] } : {}),
  })));
  events.push(...orDraws);
  const harvest = harvestEvents(book);
  const season = seasonEvents();
  events.push(...harvest, ...season.events);
  const uids = new Set();
  for (const e of events) {
    if (uids.has(e.u)) throw new Error(`calendar: two events share the id ${e.u}`);
    uids.add(e.u);
  }
  const app = Object.fromEntries(STATES.map((s) => [s.slug, s]));
  const names = Object.fromEntries(states.map((s) => [s.slug, { name: s.name, abbr: s.st, agency: s.agencyShort, read: (s.generated || '').slice(0, 10) || null, ...(dataYear(s.slug) ? { year: dataYear(s.slug) } : {}) }]));
  const or = oregonRows();
  if (events.some((e) => e.s === 'oregon') || or.length) names.oregon = { name: 'Oregon', abbr: 'OR', agency: (app.oregon && app.oregon.agencyShort) || 'ODFW', read: null, year: dataYear('oregon') };
  const slugs = Object.keys(names).sort((a, b) => names[a].name.localeCompare(names[b].name));
  // Oregon's app prints its days in sentences with no year, so they are words here. Its draw days are dated above.
  const yearless = or.filter((r) => !(r.kind === 'draw' && orDraws.length)).map((r) => ({ s: 'oregon', t: r.kind === 'draw' ? 'apply-close' : 'sale', n: r.what, text: r.text, src: r.url ? book.link(r.url, r.urlLabel) : null }));
  const rules = HARVEST_RULES.flatMap((x) => {
    const st = westernState(x.s);
    if (!st) return [];
    if (!arr(st.regulations).some((r) => x.find.test(String(r.text || '').replace(/\s+/g, ' ')))) throw new Error(`calendar: ${x.s} no longer prints its harvest report rule`);
    return [{ s: x.s, t: 'harvest', text: x.text }];
  });
  const coverage = Object.fromEntries(slugs.map((s) => [s, Object.fromEntries(TYPE_KEYS.map((t) => {
    const n = events.filter((e) => e.s === s && e.t === t).length;
    const word = [...yearless, ...rules].find((x) => x.s === s && x.t === t);
    return [t, { n, ...(word ? { words: word.text } : {}) }];
  }))]));
  return {
    site: SITE.url,
    read: Object.values(names).map((x) => x.read).filter(Boolean).sort().pop() || null,
    states: Object.fromEntries(slugs.map((s) => [s, names[s]])),
    sources: book.list,
    events: events.sort((a, b) => a.d.localeCompare(b.d) || a.u.localeCompare(b.u)),
    draws, yearless, months: season.months, undated: season.undated, coverage,
  };
}
