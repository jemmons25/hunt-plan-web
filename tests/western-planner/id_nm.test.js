// Engine fixes found on the real Idaho and New Mexico planner data (fixtures are slices of
// huntplan-states/_planner/ID and NM planner.json and state-data/nm/app, see fixtures/SOURCES.json):
// same-year limits honour except.species and except.hunt_ids; only plan_for hunts are planned or suggested;
// only items the agency calls a license are alternatives, fees, permits, stamps and validations are added.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, suggestHunts, evaluateHunt, createProfile, addHunter, setPreferences, saveHunt } from '../../engine/western/index.js';
import { fixtures, TODAY, resolveRecordId } from './helpers.js';

const { bundles } = fixtures(['ID', 'NM']);

function hunter(home, prefs = {}) {
  const p = createProfile();
  addHunter(p, { name: 'Joe', home_state: home, age: 44, weapons: ['archery', 'rifle', 'muzzleloader'] });
  setPreferences(p, { species: ['elk', 'deer', 'black bear', 'bear', 'moose'], ...prefs });
  return { p, h: p.hunters[0] };
}
const allLines = (H) => [...H.short_term.apply, ...H.short_term.over_the_counter, ...H.short_term.points_only, ...H.short_term.blocked, ...H.medium_term.lines, ...H.long_term.lines];

test('Idaho IDAPA 320.11.a: a moose application bars deer and elk, but not black bear hunt 8503 (except.species / except.hunt_ids)', () => {
  const lim = bundles.ID.planner.same_year_limits.find((l) => l.limit_id === 'ID-IDAPA-320-11-A');
  assert.ok(lim.except.species.includes('black bear'));
  assert.ok(lim.except.hunt_ids.includes('8503'));
  const { p } = hunter('ID');
  for (const id of ['ID:3001:moose', 'ID:8503:black bear', 'ID:2121:elk', 'ID:1001:deer']) saveHunt(p, { record_id: id });
  const H = buildPlan({ ID: bundles.ID }, p, { today: TODAY }).hunters[0];
  const applied = H.short_term.apply.map((l) => l.record_id);
  const blocked = H.short_term.blocked.map((l) => l.record_id);
  assert.ok(applied.includes('ID:3001:moose'), 'the moose hunt is applied for');
  assert.ok(applied.includes('ID:8503:black bear'), 'black bear 8503 is excepted, so not blocked');
  assert.ok(!blocked.includes('ID:8503:black bear'));
  assert.ok(blocked.includes('ID:2121:elk') && blocked.includes('ID:1001:deer'), 'deer and elk are barred');
  for (const b of H.short_term.blocked) {
    assert.match(b.blocked_by.record_id, /^ID\/planner\.json#same_year_limits\[\d+\]:ID-IDAPA-320-11-A$/);
    assert.ok(resolveRecordId(b.blocked_by.record_id.replace(/:ID-IDAPA.*$/, '')));
  }
});

test('Idaho: a line in except.hunt_ids is not blocked even when its species is not excepted', () => {
  // A test-only copy of the limit with 1001 added to except.hunt_ids (the real rule lists 1012, 1017, ...).
  const lim = bundles.ID.planner.same_year_limits.find((l) => l.limit_id === 'ID-IDAPA-320-11-A');
  const copy = { ...bundles.ID, planner: { ...bundles.ID.planner, same_year_limits: [{ ...lim, except: { ...lim.except, hunt_ids: [...lim.except.hunt_ids, '1001'] } }] } };
  const { p } = hunter('ID');
  for (const id of ['ID:3001:moose', 'ID:1001:deer', 'ID:2121:elk']) saveHunt(p, { record_id: id });
  const H = buildPlan({ ID: copy }, p, { today: TODAY }).hunters[0];
  assert.ok(H.short_term.apply.some((l) => l.record_id === 'ID:1001:deer'));
  assert.ok(H.short_term.blocked.some((l) => l.record_id === 'ID:2121:elk'));
});

test('New Mexico plans the 2027-28 hunts (plan_for); 2026-27 codes ELK-3-204 / DER-3-286 are history only', () => {
  const { p } = hunter('OR', { species: ['elk', 'deer', 'bear'] });
  const old = ['NM:ELK-3-204:elk', 'NM:DER-3-286:deer', 'NM:BER-1-100:bear'];
  for (const id of old) assert.equal(bundles.NM.huntsById.get(id).plan_for, false, id);
  const s = suggestHunts({ NM: bundles.NM }, p, { today: TODAY, limit: 50, perGroup: 50, includeOtherWeapons: true });
  const ids = s.suggestions.map((x) => x.record_id);
  assert.ok(ids.length > 0, 'the 2027-28 hunts are suggested');
  for (const id of old) assert.ok(!ids.includes(id), `${id} must not be suggested for 2027-28`);
  assert.ok(ids.every((id) => bundles.NM.huntsById.get(id).plan_for === true));
  const plan = buildPlan({ NM: bundles.NM }, p, { today: TODAY });
  const lines = allLines(plan.hunters[0]).map((l) => l.record_id);
  for (const id of old) assert.ok(!lines.includes(id), `${id} must not be on the plan`);
  assert.match(plan.hunts_year_notes.NM, /2027-28/);
  assert.ok(bundles.NM.report.notes.some((n) => /earlier year's hunts/.test(n)));
  assert.ok(bundles.NM.planner.history.some((h) => h.hunt_id === 'ELK-3-204'), 'the old codes keep their history');
});

function costOf(st, key, home) {
  const { h } = hunter(home);
  return evaluateHunt(bundles[st], bundles[st].huntsById.get(key), { hunter: h, today: TODAY }).cost;
}

test('costs: Idaho hunt 1001 adds license, access-depredation fee and application fee; the tag is if drawn', () => {
  const r = costOf('ID', 'ID:1001:deer', 'ID');
  assert.equal(r.to_apply.total, 27); // 15.75 hunting license + 5 access-depredation fee + 6.25 application fee
  assert.equal(r.if_drawn.total, 24.75);
  assert.deepEqual(r.or_instead, []);
  assert.ok(r.items.some((x) => x.item === 'fee' && x.amount === 5), 'the fee is added, not an alternative');
  const n = costOf('ID', 'ID:1001:deer', 'OR');
  assert.equal(n.to_apply.total, 213); // 185 + 10 + 18
  assert.equal(n.if_drawn.total, 351.75);
  for (const x of [...r.items, ...n.items]) assert.ok(resolveRecordId(x.record_id), x.record_id);
  assert.equal(r.computed_label, "Added up by HuntPlan from Idaho Department of Fish and Game's printed fees.");
});

test('costs: New Mexico BER-1-100-Y2027 adds the validation; resident $36 / $58, nonresident $107 / $360', () => {
  const r = costOf('NM', 'NM:BER-1-100-Y2027:bear', 'NM');
  assert.equal(r.to_apply.total, 36); // 25 license + 4 validation + 7 application fee
  assert.equal(r.if_drawn.total, 58);
  assert.ok(r.items.some((x) => x.item === 'validation'));
  const n = costOf('NM', 'NM:BER-1-100-Y2027:bear', 'OR');
  assert.equal(n.to_apply.total, 107); // 90 + 4 + 13
  assert.equal(n.if_drawn.total, 360);
  assert.deepEqual(n.or_instead, []);
});

test('costs: two licenses are alternatives (cheapest counted, the other "or"); a permit is still added', () => {
  // A test-only copy of hunt 1001's nonresident cost_ids with IDFG's Combination license and the
  // archery/muzzleloader permit added (both real IDFG cost records in the fixture).
  const hunt = bundles.ID.huntsById.get('ID:1001:deer');
  const ids = [...hunt.features.cost_ids.nonresident, 'ID-NR-combination-hunting-fishing', 'ID-NR-archery-or-muzzleloader-permit'];
  const copy = { ...hunt, features: { ...hunt.features, cost_ids: { ...hunt.features.cost_ids, nonresident: ids } } };
  const { h } = hunter('OR');
  const c = evaluateHunt(bundles.ID, copy, { hunter: h, today: TODAY }).cost;
  assert.equal(c.or_instead.length, 1);
  assert.match(c.or_instead[0].words, /^or Combination.*\(\$264\)$/i);
  assert.ok(c.items.some((x) => x.item === 'permit' && x.amount === 81.75));
  assert.equal(c.to_apply.total, 213 + 81.75);
});

test('load: fee, permit, stamp and validation items and renumbered history (with crosswalk_source) give no format warnings', () => {
  for (const st of ['ID', 'NM']) {
    const w = bundles[st].report.warnings.filter((x) => /is not one of|crosswalk_source/.test(x));
    assert.deepEqual(w, [], st);
    assert.deepEqual(bundles[st].report.problems, [], st);
  }
  assert.ok(bundles.ID.planner.history.some((h) => h.match === "renumbered (agency's crosswalk)" && h.crosswalk_source));
});
