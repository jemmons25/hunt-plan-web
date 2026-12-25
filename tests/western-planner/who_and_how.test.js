// Who a hunt is open to and how it is had, on small made-up states: a nonresident-only hunt, a drawing followed by a sale of
// its leftovers, a hunt kept out of the point system, and general tags that are sold to residents and drawn for nonresidents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { huntDraws, openTo, otcFor, pointSystemFor } from '../../engine/western/evaluate.js';

const rec = (draw_id, kind, o = {}) => ({ draw_id, kind, season_year: 2026, residency: 'both', name: draw_id, requires: [], ...o });
const bundle = (records, planner = {}) => ({ state: 'XX', drawsById: new Map(records.map((r) => [r.draw_id, r])), planner: { point_systems: [], ...planner } });
const hunt = (o) => ({ hunt_id: 'X1', species: 'deer', year: 2026, features: {}, ...o });

test('a hunt the agency lists for nonresidents only is closed to residents', () => {
  const b = bundle([rec('M', 'draw')]);
  for (const residency of ['nonresident', 'Nonresidents only', 'Non-Residents']) assert.equal(openTo(b, hunt({ draws: [{ draw_id: 'M' }], features: { residency } }), 'R').open, false, residency);
  assert.equal(openTo(b, hunt({ draws: [{ draw_id: 'M' }], features: { residency: 'resident and nonresident' } }), 'R').open, true);
});

test('a leftover sale never replaces the drawing it follows', () => {
  const b = bundle([rec('M', 'draw'), rec('L', 'leftover sale', { requires: [{ draw_id: 'M', when: 'wait until a date' }] })]);
  const g = huntDraws(b, hunt({ draws: [{ draw_id: 'M' }, { draw_id: 'L' }] }), 'R');
  assert.deepEqual([g.apply.map((d) => d.draw_id), g.later.map((d) => d.draw_id)], [['M'], ['L']]);
});

test('a second drawing that names the first as a step doesn’t leave only the leftovers', () => {
  const b = bundle([rec('M', 'draw'), rec('J', 'draw', { requires: [{ draw_id: 'M', when: 'must buy before applying' }] }), rec('L', 'leftover sale', { requires: [{ draw_id: 'M', when: 'wait until a date' }] })]);
  const g = huntDraws(b, hunt({ draws: [{ draw_id: 'M' }, { draw_id: 'J', choice_note: 'second or third choice only' }, { draw_id: 'L' }] }), 'R');
  assert.ok(g.apply.some((d) => d.draw_id === 'M'));
});

test('points are not used on a hunt the agency keeps out of its point system', () => {
  const sys = { system_id: 'P', kind: 'bonus_squared', applies_to: { species: [], residency: 'both', draw_ids: ['M'] } };
  const b = bundle([rec('M', 'draw')], { point_systems: [sys] });
  const f = { points_used: false, points_used_source: { quote: 'Elk Depredation hunts do not accumulate points.' } };
  const got = pointSystemFor(b, hunt({ draws: [{ draw_id: 'M' }], features: f }), 'R');
  assert.equal(got.system.kind, 'none');
  assert.match(got.system.words, /do not accumulate points/);
  assert.equal(pointSystemFor(b, hunt({ draws: [{ draw_id: 'M' }] }), 'R').system.kind, 'bonus_squared');
});

test('general tags sold to residents and drawn for nonresidents are over the counter for residents only', () => {
  const b = bundle([rec('S', 'over the counter', { residency: 'resident' }), rec('N', 'draw', { residency: 'nonresident' })]);
  const h = hunt({ draws: [{ draw_id: 'S', residency: 'R' }, { draw_id: 'N', residency: 'NR' }], features: { otc: true } });
  assert.deepEqual([otcFor(b, h, 'R').otc, otcFor(b, h, 'NR').otc], [true, false]);
});
