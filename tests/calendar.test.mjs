import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIG_GAME, TYPE_KEYS, ZONES, alarmTrigger, clockNote, emptyReason, finderHref, groupEvents, huntingYear, icsCalendar, icsFold, isMine, matches,
  mineOf, monthWeeks, oregonRanges, parseClock, printedTime, savedEvents, seasonWords, timeWords, unreleased, wallToUtc, zoneFor,
} from '../public/js/calendar-core.js';
import { existsSync, readFileSync } from 'node:fs';
import { WESTERN_SLUGS as WESTERN } from '../functions/_lib/states.js';
import { BIG_GAME_GROUPS, applyFilters, parseFilters, statePool } from '../public/js/finder-core.js';
import { NOT_EVENTS, calendarData, drawEvents, fieldOf, seasonEvents, statusOf, stretches } from '../src/calendar-data.mjs';
import { drawDates, drawStates } from '../src/deadlines-pages.mjs';
import { pages } from '../src/calendar-pages.mjs';

const utc = (d, h, z) => new Date(wallToUtc(d, h, z)).toISOString().slice(0, 16);
const ev = (o) => ({ u: 'x', s: 'utah', t: 'apply-close', l: 'Application deadline', d: '2027-02-01', st: 'confirmed', n: 'Elk draw', k: 'draw', r: 'both', sp: ['elk'], y: '2027', ...o });
const base = { states: { utah: { name: 'Utah', agency: 'DWR' }, arizona: { name: 'Arizona', agency: 'AZGFD' }, california: { name: 'California', agency: 'CDFW' } }, sources: [{ url: 'https://x.gov/a', title: 'A, B; C' }], site: 'https://huntplan.example' };
const unfold = (s) => s.replace(/\r\n /g, '');
const D = drawStates().length ? calendarData() : null;
const real = { skip: D ? false : 'western data cache missing' };

test('a clock time becomes the right instant on both sides of daylight saving, and Arizona never moves', () => {
  assert.equal(utc('2027-02-02', '20:00', 'America/Denver'), '2027-02-03T03:00');
  assert.equal(utc('2027-04-06', '20:00', 'America/Denver'), '2027-04-07T02:00');
  // Mar 14 and Nov 7, 2027: the days clocks change.
  assert.equal(utc('2027-03-13', '23:00', 'America/Denver'), '2027-03-14T06:00');
  assert.equal(utc('2027-03-14', '23:00', 'America/Denver'), '2027-03-15T05:00');
  assert.equal(utc('2027-03-14', '02:30', 'America/Denver'), '2027-03-14T09:30'); // skipped: 3:30 MDT
  assert.equal(utc('2027-11-07', '01:30', 'America/Denver'), '2027-11-07T07:30'); // comes twice: the first
  assert.equal(utc('2027-11-07', '23:59', 'America/Denver'), '2027-11-08T06:59');
  assert.equal(utc('2027-02-02', '23:59', 'America/Phoenix'), '2027-02-03T06:59');
  assert.equal(utc('2027-06-08', '23:59', 'America/Phoenix'), '2027-06-09T06:59');
  assert.equal(utc('2026-12-15', '17:00', 'America/Anchorage'), '2026-12-16T02:00');
  assert.equal(utc('2027-05-12', '23:00', 'America/Los_Angeles'), '2027-05-13T06:00');
});

test('printed times and zones are read, and a zone that is not printed is never filled in', () => {
  const clock = { '17:00': '17:00', 'before midnight': '23:59', midnight: '23:59', '5:00 p.m.': '17:00', '8 p.m.': '20:00', '10:00am': '10:00', '10:00 am': '10:00', '10am': '10:00', '12 a.m.': '00:00', '12:30 p.m.': '12:30', 'before 5 p.m.': '17:00', soon: null, 25: null };
  for (const [k, v] of Object.entries(clock)) assert.equal(parseClock(k), v, k);
  assert.equal(printedTime('17:00'), '5:00 p.m.');
  assert.equal(printedTime('00:15'), '12:15 a.m.');
  assert.equal(zoneFor('california', 'not printed (CDFW gives clock times with no time zone)'), null);
  assert.equal(zoneFor('utah', null), null);
  assert.equal(zoneFor('utah', 'Pacific Time'), null);
  assert.equal(zoneFor('montana', 'MST'), 'America/Denver');
  assert.equal(zoneFor('arizona', 'Arizona time'), 'America/Phoenix');
  assert.match(clockNote(ev({ d: '2026-04-01', tm: '23:45', zn: 'MST', h: '23:45' })), /prints MST, but clocks there show MDT/);
  assert.equal(clockNote(ev({ d: '2027-02-01', tm: '23:45', zn: 'MST', h: '23:45' })), '');
  assert.equal(timeWords({ tm: '5:00 p.m.' }), '5:00 p.m. (no time zone printed)');
});

test('ICS: folding, escaping, all-day and timed events, reminders, stable ids', () => {
  const list = [ev({ u: 'a', d: '2027-02-28', n: 'Elk; deer, moose \\ “late”\nsecond line é🦌'.repeat(3), src: [0, 4] }), ev({ u: 'b', tm: '11 p.m.', zn: 'MST', h: '23:00' }), ev({ u: 'c', s: 'california', tm: '5:00 p.m.', st: 'yearly' })];
  const ics = icsCalendar(list, base, { days: 7, stamp: 0 });
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  for (const l of ics.split('\r\n')) { assert.ok(Buffer.byteLength(l) <= 75, l); assert.ok(!/[\n\r]/.test(l)); assert.ok(!l.includes('\ufffd')); }
  const t = unfold(ics);
  assert.match(t, /DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301/);
  assert.match(t, /DTSTART:20270202T060000Z/);
  assert.match(t, /Elk\\; deer\\, moose \\\\ “late”\\nsecond line/);
  assert.match(t, /SUMMARY:Yearly date: California: .*\(5:00 p\.m\. \(no time zone printed\)\)/);
  assert.equal((t.match(/STATUS:TENTATIVE/g) || []).length, 1);
  assert.equal((t.match(/BEGIN:VALARM/g) || []).length, 3);
  assert.match(t, /TRIGGER:-P7D/);
  assert.match(t, /TRIGGER:-P6DT15H/);
  assert.equal(alarmTrigger(1, true), '-PT15H');
  assert.equal(alarmTrigger(30, true), '-P29DT15H');
  assert.ok(!icsCalendar(list, base).includes('VALARM'));
  const uid = (x) => [...unfold(x).matchAll(/UID:(.*)/g)].map((m) => m[1].trim()).sort();
  assert.deepEqual(uid(ics), uid(icsCalendar([...list].reverse(), base)));
  assert.equal(icsFold('é'.repeat(80)).replace(/\r\n /g, ''), 'é'.repeat(80));
});

test('filters: state, species, kind of date, residency and past days', () => {
  const today = () => '2027-02-02';
  const e = ev({});
  assert.ok(!matches(e, {}, today));
  assert.ok(matches(e, { past: true }, today));
  assert.ok(matches(ev({ d: '2027-02-02' }), {}, today));
  assert.ok(matches(e, { states: ['utah', 'idaho'], species: 'elk', types: ['apply-close'], res: 'NR', past: true }));
  assert.ok(!matches(ev({ r: 'R' }), { res: 'NR', past: true }));
  assert.ok(!matches(e, { species: 'deer', past: true }));
  assert.ok(matches(ev({ sp: ['all'] }), { species: 'swan', past: true }));
  assert.ok(matches(ev({ sp: ['big game'] }), { species: 'elk', past: true }));
  assert.ok(!matches(ev({ sp: ['big game'] }), { species: 'swan', past: true }));
  assert.ok(matches(ev({ sp: ['ducks, coot and goose'] }), { species: 'migratory', past: true }));
  assert.ok(matches(ev({ sp: ['bobcat'] }), { species: 'small', past: true }) && !matches(ev({ sp: ['elk'] }), { species: 'small', past: true }));
  assert.deepEqual(BIG_GAME, BIG_GAME_GROUPS);
});

test('an empty result says why: no record, only past dates, or the filters', () => {
  const list = [ev({}), ev({ u: 'y', s: 'arizona', t: 'results', sp: ['deer'], d: '2028-01-01' })];
  const today = () => '2027-06-01';
  assert.equal(emptyReason(list, { states: ['utah'], types: ['harvest'] }, today), 'none-held');
  assert.equal(emptyReason(list, { states: ['utah'], types: ['apply-close'] }, today), 'past-only');
  assert.equal(emptyReason(list, { states: ['arizona'], species: 'elk' }, today), 'no-match');
});

test('seasons that cross the new year stay one stretch, and split seasons stay two', () => {
  const day = (s) => Date.parse(`${s}T00:00:00Z`) / 86400000;
  const h = (...r) => ({ s: 'utah', g: 'elk', kinds: ['draw'], R: true, NR: true, st: 'confirmed', ranges: r.map(([a, b]) => ({ start: day(a), end: day(b) })) });
  assert.equal(stretches([h(['2026-11-20', '2027-01-10']), h(['2027-01-11', '2027-01-31'])]).length, 1);
  const nr = { ...h(['2027-04-01', '2027-04-30']), NR: false };
  const { events, months } = seasonEvents([h(['2026-11-20', '2027-01-10']), nr]);
  assert.deepEqual(events.map((e) => [e.t, e.d, e.r]), [['season-open', '2026-11-20', 'both'], ['season-close', '2027-01-10', 'both'], ['season-open', '2027-04-01', 'R'], ['season-close', '2027-04-30', 'R']]);
  assert.deepEqual(Object.keys(months[0].m), ['2026-11', '2026-12', '2027-01', '2027-04']);
  assert.deepEqual(months[0].m['2027-04'], [1, 1, 0]);
  assert.match(seasonWords(events[0]), /Jan 10, 2027/);
  const iso = (t) => oregonRanges(t, 2026).map((r) => [r.start, r.end].map((d) => new Date(d * 864e5).toISOString().slice(0, 10)).join(' '));
  assert.deepEqual(iso('Nov. 1 - Nov. 30'), ['2026-11-01 2026-11-30']);
  assert.deepEqual(iso('Dec. 1 - Mar. 31, 2027'), ['2026-12-01 2027-03-31']);
  assert.deepEqual(iso('Jan. 1 - Jan. 31, 2027'), ['2027-01-01 2027-01-31']);
  assert.deepEqual(iso('Aug. 29 - Oct. 31 in Monroe Aug. 1 - Mar. 31, 2027'), ['2026-08-29 2026-10-31', '2026-08-01 2027-03-31']);
  assert.equal(huntingYear('2027-03'), '2026-07');
  assert.deepEqual(monthWeeks('2027-02').map((w) => w.filter(Boolean).length), [6, 7, 7, 7, 1]);
});

test('a past deadline is never moved to the next year: the draw is listed as not released', () => {
  const draw = (y, w = '') => ({ s: 'utah', i: 'UT-ELK', a: `d-${y}`, n: `Elk ${y}`, k: 'draw', r: 'both', sp: ['elk'], y, w, pw: {} });
  const old = ev({ a: 'd-2026', dr: 'UT-ELK-2026', f: 'apply_close', d: '2026-04-23' });
  const today = () => '2026-12-25';
  let r = unreleased([draw('2026'), draw('2027', 'in April')], [old], today);
  assert.deepEqual(r.map((x) => [x.y, x.what, x.says, x.last]), [['2027', 'Application dates', 'in April', '2026-04-23']]);
  r = unreleased([draw('2026')], [old], today);
  assert.equal(r[0].y, '2027');
  r = unreleased([draw('2026'), draw('2027')], [old, ev({ a: 'd-2027', f: 'apply_close', d: '2027-04-22' }), ev({ a: 'd-2027', f: 'apply_open', d: '2027-03-01' })].map((e) => ({ dr: 'x', ...e })), today);
  assert.deepEqual(r.map((x) => x.what), ['Results date']);
});

test('My calendar: saved hunts, and the profile’s states, species and residency', () => {
  const profile = { hunters: [{ home_state: 'UT', points: {} }], preferences: { species: ['elk'], travel: { states: [] } } };
  const m = mineOf(profile, ['utah', 'arizona'], { UT: 'utah', AZ: 'arizona' }, [{ s: 'california', draws: ['CA-1'] }]);
  assert.deepEqual(m.states, { utah: 'R', arizona: 'NR' });
  assert.ok(isMine(ev({ r: 'R' }), m));
  assert.ok(!isMine(ev({ r: 'NR' }), m));
  assert.ok(!isMine(ev({ sp: ['deer'] }), m));
  assert.ok(!isMine(ev({ s: 'california' }), m));
  assert.ok(isMine(ev({ s: 'california', dr: 'CA-1' }), m));
  assert.ok(isMine(ev({ s: 'california', dr: 'CA-1', r: 'NR' }), m) && !isMine(ev({ s: 'california', dr: 'CA-1', r: 'R' }), m), 'a saved hunt’s draw for the other residency');
  assert.equal(mineOf(null, ['utah'], {}, []).any, false);
  const s = savedEvents({ s: 'utah', id: 'utah-eb1', n: 'EB1', g: 'elk', year: 2026, href: '/x/', seasons: [['2026-12-01', '2027-01-05'], [null, '2027-02-01']] });
  assert.deepEqual(s.map((e) => [e.t, e.d]), [['season-open', '2026-12-01'], ['season-close', '2027-01-05']]);
});

test('season links open the Hunt Finder with filters it understands: that month of that year, youth hunts too', () => {
  const f = parseFilters(new URLSearchParams(finderHref({ s: 'utah', g: 'bighorn sheep', k: 'general', r: 'NR', ym: '2027-09' }).split('?')[1]), ['utah']);
  assert.deepEqual([f.states, f.species, f.kind, f.res, f.ym, f.youth], [['utah'], 'bighorn sheep', 'general', 'nonresident', '2027-09', 'all']);
});

test('every month cell opens exactly the hunts it counts', { skip: D && existsSync('dist/data/w/index.json') ? false : 'needs a build' }, () => {
  const wrong = [];
  let cells = 0;
  const today = D.months.flatMap((m) => Object.keys(m.m)).sort()[0] + '-01'; // the cells of months gone by hold hunts now over
  for (const slug of new Set(D.months.map((m) => m.s))) {
    if (!WESTERN.includes(slug)) continue; // Idaho and Oregon are read from the app's own file
    const { records } = statePool(JSON.parse(readFileSync(`dist/data/w/${slug}/index.json`)), { slug, name: slug }, { today });
    const all = records.filter((F) => F.raw.season_type !== 'closed');
    for (const row of D.months.filter((m) => m.s === slug)) for (const [ym, counts] of Object.entries(row.m)) {
      const f = parseFilters(new URL(finderHref({ s: slug, g: row.g, k: row.k, ym }), 'https://x.y').searchParams, [slug]);
      const n = applyFilters(all, f, { today }).rows.length;
      cells++;
      if (n !== counts[0]) wrong.push(`${slug} ${row.g} ${row.k} ${ym}: cell ${counts[0]}, Explorer ${n}`);
    }
  }
  assert.ok(cells > 500, `${cells} cells`);
  assert.deepEqual(wrong, []);
});

test('how sure a date is comes from the record’s words', () => {
  assert.equal(statusOf('Feb. 12', ["the booklet's column 'Tentative Results Available'"]), 'tentative');
  assert.equal(statusOf('third Friday', ['Date worked out by HuntPlan from ADF&G’s words']), 'worked');
  assert.equal(statusOf('April 15', ["Standing rule printed without a year: 'each year on April 15'."]), 'yearly');
  assert.equal(statusOf('July 29th', ["The 2026 sheet prints 'July 29th' with no year; it is the 2026 draw sheet."]), 'confirmed');
  assert.equal(statusOf('April 1, 2026', []), 'confirmed');
});

test('every state: dates in the records reach the calendar with the state’s own clock', real, () => {
  for (const st of drawStates()) {
    const { events } = drawEvents(st);
    for (const rec of st.draws) for (const d of drawDates(rec)) {
      const f = fieldOf(d.path);
      assert.ok(f || NOT_EVENTS.test(d.path), `${st.slug}: unknown date path ${d.path}`);
      // Dropped only as a repeat of another record's own date.
      if (f) assert.ok(events.some((e) => e.d === d.date && (d.lastPublished || e.dr === rec.draw_id)), `${st.slug} ${rec.draw_id} ${d.path}`);
    }
    for (const e of events) if (e.tm && e.zn && !/^not printed/.test(e.zn)) assert.ok(e.h, `${e.u}: ${e.tm} ${e.zn}`);
  }
  assert.equal(Object.keys(D.states).length, 12);
  assert.equal(new Set(D.events.map((e) => e.u)).size, D.events.length);
  assert.ok(D.events.every((e) => /^\d{4}-\d\d-\d\d$/.test(e.d) && ZONES[e.s] && TYPE_KEYS.includes(e.t) && (e.se || e.src)));
  const or = D.events.filter((e) => e.s === 'oregon' && !e.se);
  assert.deepEqual(or.map((e) => [e.t, e.d, e.st]), [['apply-close', '2027-02-10', 'yearly'], ['results', '2027-02-20', 'yearly'], ['apply-close', '2027-05-15', 'yearly'], ['results', '2027-06-12', 'yearly']]);
  assert.ok(D.states.oregon.year && D.states.idaho.year, 'the newest list’s year, for hunts saved from an older one');
  const wy = groupEvents(D.events.filter((e) => e.s === 'wyoming' && e.d === '2027-01-04'));
  assert.equal(wy.length, 1);
  const text = JSON.stringify([D.events, D.draws, D.months]); // source titles may name an odds report
  assert.ok(!/date_read|odds|applicants_first|harvest_success/.test(text));
});

test('the page says what each state has no record for', real, () => {
  const html = pages()[0].body;
  const n = TYPE_KEYS.reduce((a, t) => a + Object.values(D.coverage).filter((c) => !c[t].n && !c[t].words).length, 0);
  assert.equal((html.match(/>No record</g) || []).length, n);
  assert.ok(n > 0 && !/<script(?![^>]*(?:src=|ld\+json))/.test(html) && !/ on\w+=| style=/.test(html));
});
