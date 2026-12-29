// Planner pictures: public/js/planner-charts.js (timeline, costs, deadlines, points) and src/charts-planner.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../public/js/planner-charts.js';
import { pointKindsFor } from '../src/charts-planner.mjs';
import { pointInputs } from '../public/js/western-plan-lib.js';
import * as E from '../engine/western/index.js';

const line = (state, hunt_id, species, more = {}) => ({ state, hunt_id, species, record_id: `${state}:${hunt_id}:${species}`, ...more });
const plan = () => ({
  short_term: { apply: [line('NV', 'A1', 'mule deer')], over_the_counter: [line('AZ', 'O1', 'elk')] },
  medium_term: { lines: [line('NV', 'M1', 'mule deer', { year_reached: 2029 }), line('NV', 'M1', 'mule deer', { year_reached: 2029 })] },
  long_term: {
    lines: [line('NV', 'L1', 'deer', { year_reached: 2046 }), line('NV', 'L2', 'deer', { year_reached: 2047 }), line('NV', 'H1', 'deer', { year_reached: null }), line('NV', 'H2', 'deer', { year_reached: 2027 })],
    point_purchases_by_year: [2027, 2028].map((year) => ({ year, state: 'NV', species: 'mule deer' })),
  },
});
const states = (locked) => [{ st: 'NV', name: 'Nevada', locked, groups: ['deer'] }, { st: 'AZ', name: 'Arizona', locked: true, groups: ['elk'] }];
const opts = (locked) => ({ py: 2027, states: states(locked), groupOf: E.speciesGroup });

test('timelineRows: only what the engine returned, by state and species, within 20 years', () => {
  const [nv, az] = C.timelineRows(plan(), opts(false));
  assert.deepEqual([nv.apply, nv.buy, nv.reach, nv.hard, nv.later], [['A1'], [2027, 2028], [{ year: 2029, hunts: ['M1'] }, { year: 2046, hunts: ['L1'] }], ['H1', 'H2'], ['L2']]);
  assert.deepEqual(az.otc, ['O1']);
});

test('a locked state shows over-the-counter hunts only, even if the engine returned more', () => {
  const rows = C.timelineRows(plan(), opts(true));
  assert.equal(rows.length, 2);
  const html = C.timelineChart(rows, { py: 2027 });
  for (const paid of ['A1', 'M1', 'L1', 'L2', 'H1', '2029', 'tl-reach', 'tl-buy']) assert.ok(!html.includes(paid), paid);
  assert.match(html, /tl-lock/);
  assert.match(html, /1 over-the-counter hunt</);
});

test('timelineChart escapes names and prints every mark as text', () => {
  const p = plan();
  p.short_term.apply[0].hunt_id = '<b>"x';
  const html = C.timelineChart(C.timelineRows(p, opts(false)), { py: 2027 });
  assert.ok(!html.includes('<b>"x'));
  assert.match(html, /<strong>Points:<\/strong> 2027 to 2028/);
  assert.match(html, /<strong>Points reach:<\/strong> 2029 \(M1\), 2046 \(L1\)/);
});

test('cost charts keep the engine words and labels, and draw nothing for an empty total', () => {
  const nameOf = (s) => ({ NV: 'Nevada', AZ: 'Arizona' })[s];
  assert.equal(C.stateCostChart({ by_state: {}, to_apply: 0 }, { py: 2027, nameOf }), '');
  const html = C.stateCostChart({ to_apply_words: '$188', if_all_drawn_words: '$800', computed_label: 'Added up by HuntPlan from X.', by_state: { NV: { to_apply: 188, to_apply_words: '$188', if_all_drawn: 0, if_all_drawn_words: '$0' } } }, { py: 2027, nameOf });
  assert.match(html, /Added up by HuntPlan from X\./);
  assert.ok(!html.includes('pc-tag'));
  const cost = { known: true, to_apply: { total: 602.8100000000001, words: '$602.81' }, if_drawn: { total: 10, words: '$10' } };
  const rows = C.huntCostRows([line('AZ', '1', 'elk', { cost }), line('AZ', '1', 'elk', { cost }), line('AZ', '2', 'elk', { cost }), line('AZ', '3', 'elk', { cost: { known: false } })], { nameOf });
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].hunts, ['1', '2']);
  assert.ok(C.costBars(rows).includes('$602.81') && !C.costBars(rows).includes('0000001'));
});

test('pointFeeChart: a year with no recorded fee is left out and named, never $0', () => {
  const y = (year, point_fees, unknown_fees) => ({ year, point_fees, unknown_fees, states: ['NV'], point_fees_words: `$${point_fees}`, computed_label: 'Added up.' });
  const html = C.pointFeeChart([y(2027, 99, 0), y(2028, 10, 1), y(2029, 0, 2), y(2030, 10, 0)], { py: 2027 });
  assert.ok(!html.includes('$0'));
  assert.ok(!html.includes('$99'), 'the plan year’s points are in that year’s own cost');
  assert.match(html, /2028 \(1 fee\), 2029 \(2 fees\)/);
  assert.equal(C.pointFeeChart([y(2027, 10, 0)], { py: 2027 }), '');
});

test('drawWindows: dates ahead first, past dates marked as last printed, sales and raffles left out', () => {
  const w = C.drawWindows([
    { draw_id: 'a', name: 'Main', kind: 'draw', apply_open: null, apply_close: null, last_published: { apply_close: '2026-05-13' } },
    { draw_id: 'b', name: 'Second', kind: 'second draw', apply_open: '2027-02-05', apply_close: '2027-02-15' },
    { draw_id: 'c', name: 'Sale', kind: 'over the counter', apply_close: '2027-03-31' },
    { draw_id: 'd', name: 'No date', kind: 'draw', apply_close: null },
  ], '2026-12-24');
  assert.deepEqual(w.map((x) => [x.names[0], x.next, x.open]), [['Second', true, '2027-02-05'], ['Main', false, null]]);
  const html = C.drawCalendar([{ name: 'Nevada', windows: w }], { species: 'elk' });
  assert.match(html, /Feb 5 to Feb 15, 2027/);
  assert.match(html, /May 13, 2026<\/strong> <em>last printed/);
  assert.equal(C.drawCalendar([{ name: 'X', windows: [] }], { species: 'elk' }), '');
});

test('planPreview holds words only: no figure that could read as a sample plan', () => {
  assert.ok(!/[$%]/.test(C.planPreview()));
  assert.match(C.planPreview(), />Free</);
});

test('pointsHeldChart: the engine’s own point figures, nothing without them', () => {
  const y = (year, points, action) => ({ year, applications: [{ state: 'oregon', choice: 'first', species: 'Elk', points, action }] });
  const html = C.pointsHeldChart([y(2027, 4, 'build'), y(2028, 5, 'burn'), y(2029, 0, 'build')], { state: 'oregon', name: 'Oregon' });
  assert.match(html, /Oregon elk points you hold each year/);
  assert.match(html, /2028: use your points/);
  assert.equal(C.pointsHeldChart([y(2027, undefined, 'random'), y(2028, undefined, 'random')], { state: 'oregon', name: 'Oregon' }), '');
});

test('point systems: residency, later rules and systems that name no species', () => {
  const sys = (kind, species, to = {}, more = {}) => ({ system_id: kind, kind, ...more, applies_to: { species, residency: 'both', ...to } });
  const meta = {
    st: 'XX',
    groups: { elk: {}, deer: {}, moose: {} },
    planner: { point_systems: [
      sys('preference', ['elk'], { residency: 'nonresident' }),
      sys('none', ['elk', 'deer']),
      sys('hybrid', ['deer'], {}, { effective_from: '2999-01-01' }),
      sys('bonus', [], { draw_ids: ['D1'] }),
    ] },
  };
  assert.deepEqual(pointKindsFor(meta, 'elk', 'nonresident'), ['preference']);
  assert.deepEqual(pointKindsFor(meta, 'elk', 'resident'), []);
  assert.deepEqual(pointKindsFor(meta, 'deer', 'resident'), []);
  assert.deepEqual(pointKindsFor(meta, 'moose', 'resident', () => new Set(['D1'])), ['bonus']);
  assert.equal(pointKindsFor(meta, 'moose', 'resident'), null);
  assert.equal(pointKindsFor(meta, 'pronghorn', 'resident'), null);
  assert.ok(!pointInputs(meta, { points: {} }, 'R', ['deer'], E.speciesMatches, '2026-12-24').some((x) => x.system.kind === 'hybrid'));
  assert.ok(pointInputs(meta, { points: {} }, 'R', ['deer'], E.speciesMatches).some((x) => x.system.kind === 'hybrid'));
});
