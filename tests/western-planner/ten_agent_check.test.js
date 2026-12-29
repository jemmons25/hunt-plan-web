// Faults found by the December 2026 check of every plan: each test is one of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, createProfile, addHunter, setPreferences } from '../../engine/western/index.js';
import { printedRange, readPool } from '../../engine/western/models/common.js';
import { priceForAge } from '../../engine/western/evaluate.js';

const row = (level, applicants, drawn, extra = {}) => ({ point_level: level, applicants, drawn, extra });

test('Wyoming\'s "<= 1" line covers 0 and 1 point', () => {
  assert.deepEqual(printedRange('<= 1'), { min: 0, max: 1, printed: '<= 1' });
  const pool = { residency: 'NR', odds_year: 2026, by_point_level: [row(2, 4, 4), { point_level: null, point_level_printed: '<= 1', applicants: 10, drawn: 3 }] };
  assert.equal(readPool(pool, 0, 'WGFD').chance_pct, 30);
  assert.equal(readPool(pool, 1, 'WGFD').chance_pct, 30);
  assert.equal(readPool(pool, 2, 'WGFD').drawn, 4);
});

test('Colorado moose, sheep and goat: 3 preference points and 7 weighted ones are 10 points', () => {
  const pool = { residency: 'R', odds_year: 2026, lowest_point_level_drawn: 3, by_point_level: [
    row(3, 1, 0, { weighted_points: 15 }), row(3, 3, 1, { weighted_points: 7 }), row(3, 8, 0), row(2, 5, 0)] };
  const at10 = readPool(pool, 10, 'CPW');
  assert.equal(at10.applicants, 3);
  assert.equal(at10.drawn, 1);
  assert.equal(at10.lowest_point_level_drawn, 10);
  assert.equal(readPool(pool, 3, 'CPW').applicants, 8); // three points and no weighted one yet
  assert.equal(readPool({ ...pool, by_point_level: [row(3, 8, 0)] }, 3, 'CPW').lowest_point_level_drawn, 3); // no weighted lines: as recorded
});

const c = (cost_id, name, amount, more = {}) => ({ cost_id, item: 'license', residency: 'resident', species: null, name, amount, ...more });
test('a price is changed for age only where the agency prints the ages', () => {
  const utah = [c('A', '365-day hunting license (18–64)', 40), c('Y', '365-day hunting license (14–17)', 16), c('YC', '365-day combination license (14–17)', 20), c('S', '365-day hunting license (65+)', 31)];
  const pick = (list, age) => { const x = priceForAge(list, list[0], 'resident', age); return x ? x.cost_id : null; };
  assert.equal(pick(utah, 14), 'Y');
  assert.equal(pick(utah, 70), 'S');
  assert.equal(pick(utah, 40), null);
  assert.equal(pick(utah, null), null);
  const wy = [c('A', null, 374, { species: 'deer', required_for: ['Nonresident full price deer license (regular)'] }),
    c('SP', null, 200, { species: 'deer', required_for: ['Nonresident full price deer license, youth (special)'], note: 'Youth license: at least 11 and under 18 when you apply.' }),
    c('Y', null, 110, { species: 'deer', required_for: ['Nonresident full price deer license, youth (regular)'], note: 'Youth license: at least 11 and under 18 when you apply.' })];
  assert.equal(pick(wy, 14), 'Y');
  assert.equal(pick(wy, 18), null);
  assert.equal(pick([c('A', 'Junior Hunting', 5), c('B', 'Hunting (youth)', 3)], 12), null); // no ages printed: left alone
});

/** One made-up state whose hunts, drawings and rules are given by the test. */
function bundle({ hunts, draws, planner }) {
  const all = hunts.map((h) => ({ record_id: `UT:${h.hunt_id}:${h.species}`, state: 'UT', join_key: h.hunt_id, species_group: h.species, name: h.hunt_id, area_text: '', year: 2027, units: [],
    weapons: ['rifle'], weapon_text: 'rifle', season_dates: [], season_months: [], season_type: 'controlled', features: null, refs: { hunts: [] }, ...h,
    odds: { R: h.pools || [], NR: [], combined: [] } }));
  return { state: 'UT', agency: 'the agency', report: { missing: [], problems: [], warnings: [] }, hunts: all, huntsById: new Map(all.map((h) => [h.record_id, h])), drawsById: new Map(draws.map((d) => [d.draw_id, d])), planner: { costs: [], history: [], hunt_features: [], same_year_limits: [], ...planner } };
}
const draw = (draw_id, close, more = {}) => ({ draw_id, name: draw_id, kind: 'draw', season_year: 2027, residency: 'both', apply_close: close ? { date: close } : null, requires: [], ...more });
const system = (system_id, kind, species, draw_ids) => ({ system_id, kind, applies_to: { residency: 'both', species, draw_ids }, points_per_year_max: 1, buy_without_applying: { allowed: true, fee_resident: 10, fee_nonresident: 10 }, source: [] });
const pool = (applicants, drawn, lowest, lines) => ({ residency: 'R', odds_year: 2026, applicants_first_choice: applicants, tags_drawn_first_choice: drawn, lowest_point_level_drawn: lowest, by_point_level: lines });
const inDraw = (id) => ({ draw_ids: [{ draw_id: id }], draws: [{ draw_id: id }] });
function planOf(b, points, prefs = {}) {
  const p = createProfile();
  addHunter(p, { name: 'A', home_state: 'UT', age: 40, weapons: ['rifle'], points: { UT: points } });
  setPreferences(p, { species: ['deer', 'elk', 'moose'], ...prefs });
  return buildPlan({ UT: b }, p, { today: '2026-12-28', planYear: 2027 }).hunters[0];
}

test('reaching the lowest level that drew is a tag in a preference drawing, only luck in a bonus drawing', () => {
  const lines = [row(3, 900, 1), row(9, 5, 0)];
  const make = (kind) => bundle({ hunts: [{ hunt_id: 'M1', species: 'moose', ...inDraw('D-2027'), pools: [pool(18538, 2, 3, lines)] }], draws: [draw('D-2027', '2027-04-01')],
    planner: { point_systems: [system('S', kind, ['moose'], ['D-2027'])] } });
  const lottery = planOf(make('bonus'), { S: { moose: 4 } });
  assert.equal(lottery.short_term.apply[0].action, 'apply (hard to draw)');
  assert.match(lottery.long_term.lines[0].hard_because, /2 of 18,538/);
  assert.equal(lottery.long_term.lines[0].year_reached, null);
  assert.equal(planOf(make('preference'), { S: { moose: 4 } }).short_term.apply[0].action, 'apply');
});

test('a drawing already closed for the season planned is listed as closed, not to apply for, and not in the total', () => {
  const b = bundle({ hunts: [{ hunt_id: 'E1', species: 'elk', ...inDraw('D-2027'), pools: [pool(100, 40, null, [])] }], draws: [draw('D-2027', '2026-12-15')],
    planner: { point_systems: [system('N', 'none', ['elk'], ['D-2027'])], costs: [{ cost_id: 'F', item: 'application fee', residency: 'both', amount: 5, required_for: ['D-2027'], name: 'fee' }] } });
  const H = planOf(b, {});
  assert.equal(H.short_term.apply.length, 0);
  assert.equal(H.short_term.closed[0].hunt_id, 'E1');
  assert.equal(H.short_term.cost.to_apply, 0);
});

test('points only: never beside an application for the same points, nor against a one-species rule', () => {
  const hunts = [{ hunt_id: 'D1', species: 'deer' }, { hunt_id: 'E1', species: 'elk' }].map((h) => ({ ...h, ...inDraw('D-2027'), pools: [pool(50, 1, 6, [row(6, 2, 1), row(4, 9, 0)])] }));
  const systems = [system('SD', 'bonus', ['deer'], ['D-2027']), system('SE', 'bonus', ['elk'], ['D-2027'])];
  const b = (limits) => bundle({ hunts, draws: [draw('D-2027', '2027-04-01')], planner: { point_systems: systems, same_year_limits: limits } });
  const held = { SD: { deer: 4 }, SE: { elk: 4 } };
  const free = planOf(b([]), held).short_term;
  assert.equal(free.apply.length, 2);
  assert.equal(free.points_only.length, 0); // "apply (building points)" is an application
  const one = planOf(b([{ limit_id: 'ONE', kind: 'one_of', hunt_ids: ['D1', 'E1'], applies_to: { residency: 'resident' }, agency_words: 'only one' }]), held);
  assert.equal(one.short_term.apply.length, 1);
  assert.equal(one.short_term.points_only.length, 0);
  assert.ok(one.notes.some((n) => /only one/.test(n)));
});
