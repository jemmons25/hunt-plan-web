// "What can I draw with my points?" (public/js/finder-fit.js) and the hunter it reads (finder-hunter.js helpers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitApp, fitWestern, groupOf, halfLevel, matchesStrategy, needWords, overlapCounter, parsePointsKey, pointsFor, pointsValue, residencyIn, systemsIn, yearsTo } from '../public/js/finder-fit.js';
import { finderPaidRow, finderStated, siteWords } from '../src/finder-emit.mjs';
import { finderHunter, finderSystems } from '../src/finder-rules.mjs';
import { bagClass, monthsOf, printedRange, wordRanges } from '../public/js/finder-core.js';
import { shareTwinOdds } from '../scripts/sync-western-data.mjs';

const AGENCY = 'Test Game Department';
const pref = { key: 'CO~P~elk', id: 'P', species: 'elk', kind: 'preference', name: 'preference points', perYear: 1, cap: null };
const hunt = (x = {}) => ({ key: 'a', slug: 'colorado', group: 'elk', kind: 'draw', pointsKnown: true, points: { R: pref, NR: pref }, how: { R: 'draw', NR: 'draw' }, open: { R: true, NR: true }, units: ['1'], ranges: [], ...x });
const state = { agency: AGENCY, hasPoints: true };
// [level, min, max, printed, applicants, drawn, published percent]
const lv = [[0, null, null, null, 50, 0, null], [1, null, null, null, 40, 4, null], [2, null, null, null, 30, 12, null], [3, null, null, null, 20, 20, null], [5, null, null, null, 2, 2, null]];
const paid = { o: [{ r: 'R', y: 2026, a: 142, d: 38, pub: null, low: null, lv }] };
const fit = (pts, F = hunt(), p = paid) => fitWestern(F, p, state, 'resident', pts);

test('groups use the app’s cut-offs', () => {
  assert.deepEqual([50, 49.9, 25, 24.9, 0, null].map(groupOf), ['likely', 'possible', 'possible', 'longshot', 'longshot', 'unknown']);
});

test('a western hunt is read at the hunter’s own point level', () => {
  assert.equal(fit(1).group, 'longshot');
  assert.equal(fit(1).pct, 10);
  assert.equal(fit(2).group, 'possible');
  assert.equal(fit(3).group, 'likely');
  assert.deepEqual([fit(1).need, fit(1).years], [3, 2]);
  assert.match(needWords(fit(1)), /3 points and up, 2 more than you hold/);
});

test('no points entered asks for them: never read as zero', () => {
  assert.equal(fit(null).group, 'ask');
  assert.equal(fit(0).group, 'longshot');
  assert.deepEqual(matchesStrategy('now', fit(null)), { pending: 'Enter your points to see your level.' });
});

test('a level nobody applied at gets no invented percent', () => {
  for (const pts of [4, 9]) {
    const x = fit(pts);
    assert.equal(x.group, 'likely');
    assert.equal(x.pct, null);
    assert.match(x.words, /no applicants at/);
  }
});

test('one lucky applicant at a low level does not set the points needed', () => {
  assert.equal(halfLevel([[0, null, null, null, 1, 1, null], [1, null, null, null, 100, 2, null], [2, null, null, null, 50, 50, null]]), 2);
  assert.equal(halfLevel([[0, null, null, null, 10, 1, null]]), null);
});

test('residents and nonresidents each read their own table', () => {
  const nr = fitWestern(hunt(), paid, state, 'nonresident', 3);
  assert.equal(nr.group, 'unknown');
  assert.equal(nr.pct, null);
});

test('applicants by points with no word on who drew is not a chance (California elk)', () => {
  const why = 'The agency does not publish how many drew.';
  const x = fit(3, hunt(), { o: [{ r: 'R', y: 2026, a: 11, d: null, pub: null, low: null, why, lv: [[3, null, null, null, 11, null, null]] }] });
  assert.equal(x.group, 'unknown');
  assert.equal(x.words, `11 applied at 3 points in 2026. ${why}`);
});

test('no drawing, and a hunt that is not open to this hunter', () => {
  const none = { o: [{ r: 'R', y: 2026, a: null, d: null, pub: null, low: null, why: 'not drawn: bought over the counter', lv: [] }] };
  assert.equal(fit(3, hunt({ kind: 'general', how: { R: 'otc', NR: 'draw' } }), none).group, 'general');
  assert.equal(fit(3, hunt({ kind: 'general', how: { R: null, NR: 'draw' }, open: { R: false, NR: true } }), none).group, 'unknown');
});

test('strategies follow the app: this year, 1-3 years, 4 or more, second choice', () => {
  assert.equal(matchesStrategy('now', fit(3)), true);
  assert.equal(matchesStrategy('soon', fit(1)), true);
  assert.equal(matchesStrategy('long', fit(1)), false);
  assert.equal(matchesStrategy('soon', fit(3)), false);
  assert.equal(matchesStrategy('second', { ...fit(1), second: 30 }), true);
  assert.ok(matchesStrategy('second', fit(1)).skip);
  assert.equal(yearsTo(9, 2, pref), 7);
  assert.equal(yearsTo(9, 2, { ...pref, cap: 5 }), null, 'past the most points anyone can hold');
  assert.equal(pointsValue(fit(3)), 3);
  assert.equal(pointsValue(fit(1)), null);
});

test('the app states read the app’s own label; a nonresident never gets the resident target', () => {
  const F = hunt({ slug: 'oregon', raw: { targetPoints: 4, appOdds: { target: { Resident: 4, Nonresident: null } } } });
  const r = fitApp(F, { label: '12%', odds: 0.12 }, state, 'resident', 1);
  assert.deepEqual([r.group, r.need, r.years], ['longshot', 4, 3]);
  const nr = fitApp(F, { label: 'NO APPS', odds: null }, state, 'nonresident', 6);
  assert.deepEqual([nr.group, nr.need], ['unknown', null]);
  assert.equal(fitApp(F, { label: 'NO APPS', odds: null }, state, 'resident', 6).group, 'likely');
  const gen = hunt({ kind: 'general', raw: {} });
  assert.equal(fitApp(gen, { label: 'GEN', odds: null }, { agency: AGENCY, hasPoints: false }, 'resident', null).group, 'general');
  assert.equal(fitApp(gen, { label: 'Varies by unit', odds: null }, { agency: AGENCY, hasPoints: false }, 'nonresident', null).group, 'unknown', 'Idaho draws these for nonresidents');
});

test('whose points: home state, one number for all, or each state’s own', () => {
  assert.equal(residencyIn({ home: 'CO', res: '' }, 'CO'), 'resident');
  assert.equal(residencyIn({ home: 'OR', res: '' }, 'CO'), 'nonresident');
  const F = hunt();
  assert.equal(pointsFor(F, { pts: '', held: {} }, 'resident'), null);
  assert.equal(pointsFor(F, { pts: '4', held: {} }, 'resident'), 4);
  assert.equal(pointsFor(F, { pts: '4', held: { 'CO~P~elk': '0' } }, 'resident'), 0);
  assert.equal(pointsFor(F, { pts: '4', held: { 'CO~P~': '7' } }, 'resident'), 7);
  assert.deepEqual(parsePointsKey('CO~P~elk'), { st: 'CO', system: 'P', species: 'elk' });
  assert.equal(parsePointsKey('<x>'), null);
  assert.equal(systemsIn([F, F], { home: 'CO' }, () => 'CO')[0].count, 2);
});

test('overlap counts drawn hunts for the same animal in the same unit and days', () => {
  const d = (start, end) => [{ start, end }];
  const a = hunt({ key: 'a', ranges: d('2026-10-01', '2026-10-05') });
  const b = hunt({ key: 'b', ranges: d('2026-10-05', '2026-10-09') });
  const c = hunt({ key: 'c', units: ['2'], ranges: d('2026-10-01', '2026-10-05') });
  const n = overlapCounter([a, b, c, hunt({ key: 'd' })]);
  assert.deepEqual([n(a), n(c), n(hunt({ key: 'd' }))], [1, 0, null]);
});

test('the agency’s own words say who a hunt is not for, and what is never drawn', () => {
  const is = (x) => ({ R: finderStated(x).R.is, NR: finderStated(x).NR.is });
  const h = (R, NR) => ({ odds: [{ residency: 'R', no_odds_reason: R }, { residency: 'NR', no_odds_reason: NR }] });
  assert.deepEqual(is(h('Not offered to residents under this hunt number: x', null)), { R: 'closed', NR: null });
  assert.deepEqual(is(h('Resident general license, no drawing by hunt area: x', 'Not open to nonresidents. x')), { R: 'otc', NR: 'closed' });
  assert.deepEqual(is(h('Not offered in the 2026 drawing: x', 'Not published')), { R: null, NR: null });
});

/* ------------------- rules found by checking every state against the agency files ------------------- */

test('Wyoming’s "<= 10" line holds everyone at 10 points and below; "< 11" is past it', () => {
  assert.deepEqual([printedRange('<= 10').min, printedRange('<= 10').max], [0, 10]);
  const p = { o: [{ r: 'NR', y: 2026, n: 'Nonresident Preference Point', a: 52, d: 6, pub: null, low: null, lv: [[null, null, null, '< 11', 6, 6, 100], [null, null, null, '<= 10', 46, null, 0]] }, { r: 'NR', y: 2026, n: 'Nonresident Random', a: 46, d: null, pub: null, low: null, lv: [] }] };
  const x = fitWestern(hunt(), p, state, 'nonresident', 3);
  assert.deepEqual([x.group, x.pct, x.need, x.years], ['longshot', 0, 11, 8]);
  assert.match(x.words, /no result for the random share/);
  assert.equal(fitWestern(hunt(), p, state, 'nonresident', 12).group, 'likely');
});

test('fewer than five applicants is never a good chance', () => {
  const p = { o: [{ r: 'R', y: 2026, a: 2, d: 2, pub: null, low: null, lv: [[3, null, null, null, 2, 2, null]] }] };
  assert.equal(fit(3, hunt(), p).group, 'possible');
  assert.equal(fit(3, hunt(), p).need, null);
});

test('a preference drawing stops at the first level where most did not draw (Montana’s 0-point pool)', () => {
  const t = [[3, null, null, null, 500, null, 100], [2, null, null, null, 9609, 7281, 75.77], [null, 0.2, 1.8, null, 700, null, 0], [0, null, null, null, 784, 420, 53.61]];
  assert.equal(halfLevel(t, true), 2);
});

test('closed hunts and hunts outside the public drawing show no chance, whatever last year printed', () => {
  assert.equal(fit(3, hunt({ open: { R: false, NR: true }, say: { R: 'Cancelled', NR: null } })).words, 'Cancelled');
  const x = fit(3, hunt({ how: { R: 'special', NR: 'draw' }, say: { R: 'Not in the public drawing: raffle.', NR: null } }));
  assert.deepEqual([x.group, x.pct, x.words], ['unknown', null, 'Not in the public drawing: raffle.']);
});

test('everyone drew: the lowest level is not a bar', () => {
  const p = { o: [{ r: 'combined', y: 2025, a: 40, d: 40, pub: null, low: 0, lv: [] }] };
  assert.equal(fit(0, hunt(), p).group, 'likely');
});

test('points kept per category fall back to the planner’s number for the animal', () => {
  const sys = { key: 'NV~B.TYPE~elk - spike', id: 'B.TYPE', species: 'elk - spike', of: 'B', kind: 'bonus_squared' };
  const F = hunt({ species: 'elk', points: { R: sys, NR: null } });
  assert.equal(pointsFor(F, { pts: '1', held: { 'NV~B~elk': '4' } }, 'resident'), 4);
  assert.equal(pointsFor(F, { pts: '1', held: { 'NV~B~elk': '4', [sys.key]: '7' } }, 'resident'), 7);
});

test('a nonresident target in Oregon counts only when a level at or above it drew', () => {
  const F = { ...hunt({ raw: { appOdds: { Nonresident: ['0%', 'NO APPS', 'NO APPS'], target: { Nonresident: 0 } } } }) };
  const x = fitApp(F, { odds: null, label: 'NO APPS' }, state, 'nonresident', 2);
  assert.deepEqual([x.group, x.need], ['unknown', null]);
});

test('Colorado turkey uses its own preference points; the hybrid draw uses the primary draw’s', () => {
  const planner = { state: 'CO', point_systems: [{ system_id: 'CO-HYBRID-DRAW', kind: 'hybrid', applies_to: { species: ['elk'], residency: 'both', draw_ids: ['CO-BG-HYBRID-2026'] } }] };
  const draws = new Map(['CO-TURKEY-SPRING-2026', 'CO-BG-HYBRID-2026'].map((draw_id) => [draw_id, { draw_id, kind: 'draw', season_year: 2026, residency: 'both' }]));
  const read = (species, draw_id) => finderHunter({ species, year: 2026, draws: [{ draw_id }], lines: [], odds: [], season_dates: [] }, { st: 'CO', planner, drawsById: draws });
  assert.deepEqual(read('turkey', 'CO-TURKEY-SPRING-2026').ps, ['CO-PREF-TURKEY|turkey', 'CO-PREF-TURKEY|turkey']);
  assert.equal(read('elk', 'CO-BG-HYBRID-2026').ps[0], 'CO-PREF-DEER-ELK-PRONGHORN-BEAR|elk');
  assert.ok(finderSystems(planner, 'CO')['CO-PREF-TURKEY']);
});

test('a cancelled Alaska hunt is closed for its newest year, not for the year before', () => {
  const h = { species: 'moose', year: 2027, lines: [], season_dates: [], odds: [], draws: [{ draw_id: 'AK-2026-DRAWING' }, { draw_id: 'AK-2027-DRAWING', open_for_applications: false, why_not: 'Cancelled' }] };
  const x = finderHunter(h, { st: 'AK' });
  assert.deepEqual([x.open, x.say], [{ R: false, NR: false }, ['Cancelled', 'Cancelled']]);
});

test('results of one drawing printed on two lines reach both (Montana 411-20)', () => {
  const recs = [{ residency: 'R' }, { residency: 'NR' }, { residency: 'R' }, { residency: 'NR' }];
  assert.deepEqual(shareTwinOdds([{ key: 'a', odds: [0] }, { key: 'a', odds: [1] }, { key: 'b', odds: [2, 3] }], recs), [[0, 1], [0, 1], [2, 3]]);
  assert.deepEqual(shareTwinOdds([{ key: 'a', odds: [0] }, { key: 'a', odds: [2] }], recs), [[0], [2]]);
});

test('a youth-only Colorado hunt reads the youth columns; Arizona second choices add both passes', () => {
  const youth = finderPaidRow({ odds: [{ residency: 'R', year: 2026, odds_year: 2026, applicants_first_choice: 0, tags_drawn_first_choice: 0, by_point_level: [], extra: { by_group: { youth_res: { applicants_first_choice: 29, tags_drawn_first_choice: 2, by_point_level: [{ point_level: 5, applicants: 4, drawn: 2 }] } } } }] }, { year: 2026, youth: { youth_only: true } });
  assert.deepEqual([youth.o[0].a, youth.o[0].d, youth.o[0].lv.length], [29, 2, 1]);
  const az = finderPaidRow({ odds: [{ residency: 'R', year: 2026, extra: { 'bonus point pass columns': { 'Second Choice Applicants': 847, 'Second Choice Drawn': 85 }, '1-2 pass columns': { 'Second Choice Drawn': 253 } } }] }, { year: 2026 });
  assert.deepEqual(az.o[0].c2, [847, 338]);
});

test('bag words, and notes meant for the people who load the data', () => {
  const want = { '3 pt. min.': 'male', '3 pt. min. or antlerless': 'either', 'Any elk with at least one antler': 'male', 'Any Goat': 'either', 'APRE/6/A': 'either', 'Cow or calf': 'female', 'Either': 'either' };
  for (const [text, bag] of Object.entries(want)) assert.equal(bagClass(text), bag, text);
  assert.equal(siteWords('No figure; Joe to download by hand'), 'No figure');
  assert.equal(siteWords('Not printed (report_2026.pdf page 4).'), 'Not printed.');
});

test('few applicants cut both ways: no good chance on one who drew, no long shot on one who missed', () => {
  const low = { o: [{ r: 'NR', y: 2026, a: 1, d: 1, pub: null, low: 0, lv: [[0, null, null, null, 1, 1, null]] }] };
  assert.deepEqual([0, 1].map((p) => fitWestern(hunt(), low, state, 'nonresident', p).group), ['possible', 'possible']);
  const x = fit(4, hunt(), { o: [{ r: 'R', y: 2026, a: 40, d: 30, pub: null, low: 2, lv: [[2, null, null, null, 26, 23, null], [4, null, null, null, 1, 0, null], [7, null, null, null, 6, 6, null]] }] });
  assert.equal(x.group, 'possible');
  assert.match(x.words, /At 2 points and up, at least half drew/);
});

test('seasons printed only in words still have months', () => {
  assert.deepEqual(monthsOf(wordRanges('Nov 07 2026 - Jan 31 2027', 2026)), [1, 11, 12]);
  assert.deepEqual(monthsOf(wordRanges('Aug 10 – Sept 20', 2026)), [8, 9]);
  assert.equal(monthsOf(wordRanges('no closed season', 2026)).length, 12);
  assert.deepEqual(wordRanges('may be announced –', 2026), []);
});
