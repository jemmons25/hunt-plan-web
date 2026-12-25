// When a hunt is open, and for which year: the optional fields of a hunts.json line (src/hunt-season.mjs) as the filters
// read them, two years printed under one number, and the points box.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelledOf, huntSeasons, lastDay, markEnded, obtainOf, seasonNote } from '../src/hunt-season.mjs';
import { finderRows, huntFinderRow } from '../src/western-emit.mjs';
import { bookRanges, fromWesternRow, isoRanges, openInMonth, pointsProblem, statePool } from '../public/js/finder-core.js';
import { inDates } from '../public/js/search-core.js';
import { eligibility } from '../engine/draw-rules/california.js';

const day = (s) => Date.parse(`${s}T00:00:00Z`) / 864e5;
const iso = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
const line = (o = {}) => ({ hunt_id: 'X1', name: 'Test hunt', species: 'elk', units: ['1'], weapon: 'any legal weapon', season_dates: [{ open: '2026-09-01', close: '2026-12-31' }], kind: 'draw', year: 2026, current: true, draw_ids: [], ...o });
const hunt = (o = {}) => { const l = line(o); return { ...l, code: 'x1', urlCode: 'x1', lines: [l], kinds: [l.kind], draws: [], odds: [], otherYears: [] }; };
const rec = (o) => fromWesternRow(huntFinderRow(hunt(o), new Map(), { st: 'UT', slug: 'utah' }), { hunts: [] }, { slug: 'utah', name: 'Utah' });

test('a hunt with two windows is not open in the closed gap between them', () => {
  const w = { season_windows: [{ start: '2026-09-01', end: '2026-09-20' }, { start: '2026-12-01', end: '2026-12-31' }] };
  assert.deepEqual(huntSeasons(hunt(w)), [{ open: '2026-09-01', close: '2026-09-20' }, { open: '2026-12-01', close: '2026-12-31' }]);
  const F = rec(w);
  assert.equal(openInMonth(F.ranges, '2026-10'), false);
  assert.equal(openInMonth(F.ranges, '2026-12'), true);
  assert.equal(openInMonth(rec({}).ranges, '2026-10'), true);
});

test('season words with no dates, a cancelled hunt and another way to get the tag are honoured', () => {
  assert.deepEqual(huntSeasons(hunt({ season_note: 'Set by the landowner' })), []);
  assert.equal(seasonNote(hunt({ season_note: 'Set by the landowner' })), 'Set by the landowner');
  const off = { cancelled: { text: 'Hunt cancelled', source: 's' } };
  assert.equal(cancelledOf(hunt(off)).text, 'Hunt cancelled');
  assert.equal(rec(off).ranges.length, 0);
  assert.equal(obtainOf(hunt({ obtain: { how: 'first_come', text: 't', source: 's' } })).how, 'first_come');
  assert.notEqual(rec({ obtain: { how: 'landowner_permit', text: 't', source: 's' } }).kind, 'draw');
});

test('an earlier year’s hunt whose season is over is not current; the state’s own newest list stays', () => {
  const h = (year, close) => ({ year, season_dates: [{ open: `${year}-08-01`, close }] });
  const out = markEnded([h(2027, '2027-12-01'), h(2027, '2027-12-01'), h(2027, '2027-12-01'), h(2027, '2027-12-01'), h(2026, '2026-11-01'), h(2026, '2027-01-31'), h(2026, null)], '2026-12-25');
  assert.deepEqual(out.map((x) => [x.current !== false, !!x.over]), [[true, false], [true, false], [true, false], [true, false], [false, true], [true, false], [true, false]]);
  assert.equal(markEnded([h(2026, '2026-11-01')], '2026-12-25')[0].current, undefined);
  assert.equal(lastDay(h(2026, null)), null);
});

test('one number, two years: both are listed while the older season is open, each with its year and its own id', () => {
  const info = { slug: 'alaska', name: 'Alaska' };
  const of = (year, open, close) => huntFinderRow(hunt({ year, season_dates: [{ open, close }] }), new Map(), { st: 'AK', slug: 'alaska' });
  const index = { hunts: [of(2027, '2027-09-01', '2027-12-31')], earlier: [of(2026, '2026-09-01', '2026-12-31')] };
  const { records } = statePool(index, info, { today: '2026-12-25' });
  assert.deepEqual(records.map((F) => F.seasonYear), ['2027-28 season', '2026-27 season']);
  assert.equal(new Set(records.map((F) => F.key)).size, 2);
  assert.equal(new Set(records.map((F) => F.id)).size, 2);
  assert.match(records[1].href, /#other-years/);
  assert.equal(records[1].drawOver, true);
  assert.equal(statePool(index, info, { today: '2027-01-01' }).records.length, 1, 'gone the day after it closes');
  assert.equal(statePool(index, info, { today: '2027-01-01', past: true }).records.length, 2);
});

test('Alaska’s book year runs July to June: a spring date with no year is in the second one', () => {
  assert.deepEqual(bookRanges('Sept 1 – Feb 15', 2026).map((r) => [iso(r.start), iso(r.end)]), [['2026-09-01', '2027-02-15']]);
  assert.deepEqual(bookRanges('Mar 15 – May 31', 2026).map((r) => [iso(r.start), iso(r.end)]), [['2027-03-15', '2027-05-31']]);
});

test('open between two days means the season overlaps them, never an application date', () => {
  const ranges = isoRanges([{ open: '2026-12-01', close: '2026-12-28' }]);
  assert.equal(ranges[0].start, day('2026-12-01'));
  assert.equal(!!inDates(ranges, { from: [12, 25], to: [12, 25], mode: 'overlap', y: 2026 }), true);
  assert.equal(!!inDates(ranges, { from: [12, 29], to: [12, 31], mode: 'overlap', y: 2026 }), false);
});

test('points: 0 to 99, and anything else gets a message', () => {
  for (const ok of ['', null, '0', '2.5', '99']) assert.equal(pointsProblem(ok), '', String(ok));
  assert.match(pointsProblem('100'), /more points than any state gives/);
  assert.match(pointsProblem('-1'), /below 0/);
  assert.match(pointsProblem('abc'), /not a number/);
});

test('California says "An elk party"', () => {
  const seven = Array.from({ length: 7 }, () => ({ residency: 'R', points: 0 }));
  assert.match(JSON.stringify(eligibility(seven, { species: 'elk' })), /An elk party is/);
  assert.match(JSON.stringify(eligibility(seven, { species: 'deer' })), /A deer party is/);
});

test('finder rows are made once per state', () => {
  const st = { st: 'AK', slug: 'alaska', hunts: [hunt()], draws: [] };
  assert.equal(finderRows(st), finderRows(st));
});
