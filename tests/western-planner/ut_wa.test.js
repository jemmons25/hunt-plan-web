// Engine fixes found on the real Utah, Colorado and Washington planner data (fixtures: slices of
// huntplan-states/_planner/UT and WA planner.json, see fixtures/SOURCES.json): hunt_features.point_system_id,
// resident-only same-year limits with hunt_ids, party rules and entries formulas, and Washington's one weapon
// per species.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadStates, buildPlan, evaluateHunt, createProfile, addHunter, setPreferences, saveHunt, partyPoints, modelFor } from '../../engine/western/index.js';
import { fixtures, FX, APP_ROOTS, TODAY } from './helpers.js';

// Utah's own planner.json slice (the hybrid test planner in _planner/UT is a different fixture).
const UT = loadStates(['UT'], { appRoots: APP_ROOTS, plannerRoot: path.join(FX, '_planner_real'), drawsFallbackRoots: [] }).bundles.UT;
const { bundles: wa } = fixtures(['WA']);

function person(home, weapons = ['archery', 'rifle', 'muzzleloader']) {
  const p = createProfile();
  addHunter(p, { name: 'Joe', home_state: home, age: 44, weapons });
  setPreferences(p, { species: ['elk', 'deer'] });
  return p;
}

test('Utah: hunt_features.point_system_id picks the system inside one drawing (general buck deer is not limited-entry)', () => {
  assert.deepEqual(UT.report.problems, []);
  const h = person('UT').hunters[0];
  const general = evaluateHunt(UT, UT.huntsById.get('UT:DB1502:deer'), { hunter: h, today: TODAY });
  const le = evaluateHunt(UT, UT.huntsById.get('UT:DB1000:deer'), { hunter: h, today: TODAY });
  // Both hunts are in UT-BIGGAME-2026 for deer, so matching by draw and species alone would give both the same system.
  assert.ok(general.main_draws.some((d) => d.draw_id === 'UT-BIGGAME-2026') && le.main_draws.some((d) => d.draw_id === 'UT-BIGGAME-2026'));
  assert.equal(general.point_system.system_id, 'UT-PREF-GENERAL-DEER');
  assert.equal(general.point_system.kind, 'preference');
  assert.equal(le.point_system.system_id, 'UT-BONUS-LE-DEER');
  assert.equal(le.point_system.kind, 'bonus');
});

test('Utah: resident-only same-year limits (hunt_ids, empty draw_ids) block a resident but not a nonresident', () => {
  const lim = UT.planner.same_year_limits.find((l) => l.limit_id === 'UT-RES-ONE-LE-SPECIES');
  assert.deepEqual(lim.draw_ids, []);
  assert.equal(lim.applies_to.residency, 'resident');
  assert.ok(lim.hunt_ids.includes('DB1000') && lim.hunt_ids.includes('EB3000'));
  const planFor = (home) => {
    const p = person(home);
    for (const id of ['UT:DB1000:deer', 'UT:EB3000:elk']) saveHunt(p, { record_id: id });
    return buildPlan({ UT }, p, { today: TODAY }).hunters[0].short_term;
  };
  const r = planFor('UT');
  assert.equal(r.blocked.filter((l) => l.blocked_by.limit_id === 'UT-RES-ONE-LE-SPECIES').length, 1, 'a resident keeps one of the two');
  assert.match(r.blocked[0].blocked_by.words, /A resident may apply in the big game drawing/);
  const nr = planFor('OR');
  assert.deepEqual(nr.blocked.map((l) => l.record_id), [], 'a nonresident is not blocked');
  assert.ok(['UT:DB1000:deer', 'UT:EB3000:elk'].every((id) => nr.apply.some((l) => l.record_id === id)));
});

test('party rules "lowest", "average_truncated" and "not allowed", with the group size limit; entries_formula {square, per_point, plus}', () => {
  const sys = (id) => UT.planner.point_systems.find((s) => s.system_id === id);
  assert.equal(partyPoints(sys('UT-BONUS-LE-DEER'), [3, 4]).points, 3); // average 3.5, truncated
  assert.equal(partyPoints(sys('UT-BONUS-LE-DEER'), [3, 4, 5, 6, 7]).points, null); // max_group_size 4
  assert.equal(partyPoints(sys('UT-BONUS-OIAL'), [3, 4]).not_allowed, true);
  assert.equal(partyPoints({ system_id: 'X', kind: 'preference', party_rule: { method: 'lowest', decimals: 0 } }, [2, 5]).points, 2);
  // Utah: one random number for the application and one per bonus point (per_point 1, plus 1).
  assert.equal(modelFor(sys('UT-BONUS-LE-DEER')).entries(sys('UT-BONUS-LE-DEER'), 4).entries, 5);
  // An explicit square:false is honoured even by the squared model; square:true squares.
  assert.equal(modelFor({ kind: 'bonus_squared' }).entries({ entries_formula: { square: false, per_point: 1, plus: 1 } }, 4).entries, 5);
  assert.equal(modelFor({ kind: 'bonus' }).entries({ entries_formula: { square: true, plus: 1 } }, 4).entries, 17);
  const w = UT.report.warnings.filter((x) => /party_rule|entries_formula|same_year_limits/.test(x));
  assert.deepEqual(w, []);
});

test('Washington one_weapon_per_species: elk lines with two weapons in one year, one is blocked with WDFW\'s words and the choice is offered', () => {
  const p = person('WA');
  for (const id of ['WA:GEN-ELK-ARCHERY-GENERAL-ELK-SEASONS-01:elk', 'WA:2069:elk']) saveHunt(p, { record_id: id });
  const S = buildPlan(wa, p, { today: TODAY }).hunters[0].short_term;
  const ours = ['WA:GEN-ELK-ARCHERY-GENERAL-ELK-SEASONS-01:elk', 'WA:2069:elk'];
  const blocked = S.blocked.filter((l) => ours.includes(l.record_id));
  const kept = [...S.apply, ...S.over_the_counter].filter((l) => ours.includes(l.record_id));
  assert.equal(blocked.length, 1);
  assert.equal(kept.length, 1);
  assert.equal(blocked[0].blocked_by.limit_id, 'WA-ONE-WEAPON-ELK');
  assert.match(blocked[0].blocked_by.words, /You must select one hunting method: modern firearm, archery, or muzzleloader/);
  assert.match(blocked[0].blocked_by.record_id, /^WA\/planner\.json#same_year_limits\[\d+\]:WA-ONE-WEAPON-ELK$/);
  const choice = S.choices.find((c) => c.limit_id === 'WA-ONE-WEAPON-ELK');
  assert.ok(choice);
  assert.deepEqual(choice.options.map((o) => o.weapon.join('+')).sort(), ['archery', 'muzzleloader']);
  assert.equal(choice.options.filter((o) => o.chosen).length, 1);
  const offered = choice.options.flatMap((o) => o.record_ids);
  assert.ok(ours.every((id) => offered.includes(id)));
  assert.ok(offered.every((id) => [...S.blocked, ...S.apply, ...S.over_the_counter].some((l) => l.record_id === id)));
  // Two elk lines with the same weapon (archery general season and archery permit 2046) are both kept; only the
  // muzzleloader general season the plan also listed is moved out.
  const p2 = person('WA');
  const archery = ['WA:GEN-ELK-ARCHERY-GENERAL-ELK-SEASONS-01:elk', 'WA:2046:elk'];
  for (const id of archery) saveHunt(p2, { record_id: id });
  const S2 = buildPlan(wa, p2, { today: TODAY }).hunters[0].short_term;
  assert.ok(archery.every((id) => [...S2.apply, ...S2.over_the_counter].some((l) => l.record_id === id)));
  assert.ok(S2.blocked.every((l) => l.weapon.classes.join() === 'muzzleloader'));
});
