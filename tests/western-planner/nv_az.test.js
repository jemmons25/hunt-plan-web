// Fixes from the Nevada and Arizona planner data (fixtures: slices of huntplan-states/_planner/NV and AZ in
// fixtures/_planner_real, Nevada app lines in fixtures/state-data-real): features and history by hunt_key, a bar
// that names a species, one_of_classes and words_only limits, Arizona's "a maximum of 20%", lazy loading.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  loadStates, lazyStates, evaluateHunt, checkSameYearLimits, filterHunts, validatePlanner, createProfile, addHunter,
  splitWords,
} from '../../engine/western/index.js';
import { fixtures, FX, APP_ROOTS, PLANNER_ROOT, TODAY } from './helpers.js';
import fs from 'node:fs';

const REAL = { appRoots: [path.join(FX, 'state-data-real', '{st}', 'app')], plannerRoot: path.join(FX, '_planner_real'), drawsFallbackRoots: [] };
const NV = loadStates(['NV'], REAL).bundles.NV;
const { bundles } = fixtures(['MT', 'ID', 'WY', 'NV', 'UT', 'CA']);

function person(home, age = 44) {
  const p = createProfile();
  addHunter(p, { name: 'Joe', home_state: home, age, weapons: ['archery', 'rifle', 'muzzleloader'] });
  return p.hunters[0];
}

test('(1) Nevada: each hunt line gets the hunt_features line with its own hunt_key, not another line on the same units', () => {
  assert.deepEqual(NV.report.problems, []);
  for (const h of NV.hunts) assert.equal(h.features && h.features.hunt_key, h.record_id, h.record_id);
  const late = NV.huntsById.get('NV:2251:pronghorn#033_Late');
  const early = NV.huntsById.get('NV:2251:pronghorn#033');
  assert.deepEqual(late.units, early.units, 'the Early and Late lines share unit 033');
  assert.notEqual(late.features, early.features);
});

test('(2) Nevada: history is told apart by hunt_key (Early and Late hunts on unit 033)', () => {
  const late = NV.huntsById.get('NV:2251:pronghorn#033_Late');
  const early = NV.huntsById.get('NV:2251:pronghorn#033');
  assert.ok(late.history.length && late.history.every((h) => h.hunt_key === late.record_id));
  assert.ok(early.history.length && early.history.every((h) => h.hunt_key === early.record_id));
  const h = person('OR');
  const evL = evaluateHunt(NV, late, { hunter: h, today: TODAY });
  const evE = evaluateHunt(NV, early, { hunter: h, today: TODAY });
  const ref = (ev) => [...ev.pools.flatMap((p) => [p.pool_ref, ...(p.also_refs || [])]), ...ev.earlier_years.map((y) => y.record_id)].filter((x) => /history\[/.test(String(x)));
  const idx = (r) => Number(r.match(/history\[(\d+)\]/)[1]);
  const keyAt = (r) => NV.planner.history.find((x) => x._index === idx(r)).hunt_key;
  assert.ok(ref(evL).length > 0 && ref(evE).length > 0);
  for (const r of ref(evL)) assert.equal(keyAt(r), late.record_id, r);
  for (const r of ref(evE)) assert.equal(keyAt(r), early.record_id, r);
});

test('(3) a "bars" limit that names a species bars only that species (test copy of Idaho 320.11.a, elk only)', () => {
  const lim = bundles.ID.planner.same_year_limits.find((l) => l.limit_id === 'ID-IDAPA-320-11-A');
  const copy = { ...bundles.ID, planner: { ...bundles.ID.planner, same_year_limits: [{ ...lim, may_not_apply_for: { ...lim.may_not_apply_for, species: ['elk'] } }] } };
  const r = checkSameYearLimits(copy, ['ID:3001:moose', 'ID:1001:deer', 'ID:2121:elk'], { hunter: person('ID'), today: TODAY });
  assert.deepEqual(r.blocked.map((l) => l.record_id), ['ID:2121:elk']);
  assert.ok(r.kept.some((l) => l.record_id === 'ID:1001:deer'));
  // The real rule (no species in the bar) still bars both.
  const all = checkSameYearLimits(bundles.ID, ['ID:3001:moose', 'ID:1001:deer', 'ID:2121:elk'], { hunter: person('ID'), today: TODAY });
  assert.deepEqual(all.blocked.map((l) => l.record_id).sort(), ['ID:1001:deer', 'ID:2121:elk']);
});

test('(4) Nevada one_of_classes: a junior picks junior or general mule deer; words_only limits are shown as text with their quote', () => {
  const junior = person('NV', 15);
  const ids = ['NV:1106:mule deer#061+062+064+066+067+068', 'NV:1331:mule deer#061+062+064+066+067+068'];
  for (const id of ids) assert.ok(NV.huntsById.has(id), id);
  const r = checkSameYearLimits(NV, ids, { hunter: junior, today: TODAY });
  assert.deepEqual(r.kept.map((l) => l.record_id), [ids[0]]);
  assert.deepEqual(r.blocked.map((l) => l.record_id), [ids[1]]);
  assert.equal(r.blocked[0].blocked_by.limit_id, 'NV-JUNIOR-OR-GENERAL-DEER');
  assert.match(r.blocked[0].blocked_by.words, /Juniors may only apply for either junior mule deer or general antlered mule deer/);
  assert.match(r.blocked[0].blocked_by.words, /is general antlered mule deer/);
  const choice = r.choices.find((c) => c.limit_id === 'NV-JUNIOR-OR-GENERAL-DEER');
  assert.deepEqual(choice.options.map((o) => o.class), ['junior mule deer', 'general antlered mule deer']);
  // Two general hunts are not limited by it.
  assert.equal(checkSameYearLimits(NV, [ids[1]], { hunter: junior, today: TODAY }).blocked.length, 0);
  // words_only: shown, not applied, with the agency's quote and the limit's record id.
  const words = r.rules_in_words;
  const oneTag = words.find((w) => w.limit_id === 'NV-ONE-TAG-PER-SPECIES');
  assert.ok(oneTag);
  assert.equal(oneTag.applied, false);
  assert.match(oneTag.words, /An applicant may draw only one tag per species/);
  assert.ok(oneTag.source && oneTag.source.length);
  assert.match(oneTag.record_ids[0], /^NV\/planner\.json#same_year_limits\[\d+\]:NV-ONE-TAG-PER-SPECIES$/);
  // A words_only rule about mule deer is shown for mule deer lines only.
  const guided = words.find((w) => w.limit_id === 'NV-GUIDED-OR-MAIN-DEER');
  assert.ok(guided);
  const prong = checkSameYearLimits(NV, ['NV:2251:pronghorn#033'], { hunter: person('OR'), today: TODAY }).rules_in_words;
  assert.ok(!prong.some((w) => w.limit_id === 'NV-GUIDED-OR-MAIN-DEER'));
  assert.ok(!NV.report.warnings.some((w) => /same_year_limits.*is not one of/.test(w)));
});

test('(5) Arizona AZ-BONUS: "a maximum of 20%" with the rest in words gives no 100% warning and reads both parts', () => {
  const pl = JSON.parse(fs.readFileSync(path.join(FX, '_planner_real', 'AZ', 'planner.json'), 'utf8'));
  const az = pl.point_systems.find((s) => s.system_id === 'AZ-BONUS');
  assert.equal(az.how_tags_are_split[0].share_is_maximum, true);
  const v = validatePlanner(pl);
  assert.ok(!v.warnings.some((w) => /AZ-BONUS: tag shares add to/.test(w)), v.warnings.join('\n'));
  assert.match(splitWords(az), /^up to 20% .*; the rest at random/);
  // A plain split that does not add to 100% is still flagged.
  const bad = { ...pl, point_systems: [{ ...az, system_id: 'X', how_tags_are_split: [{ share_pct: 60, by: 'points_rank' }], rest_of_tags: undefined }] };
  assert.ok(validatePlanner(bad).warnings.some((w) => /X: tag shares add to 60%/.test(w)));
});

test('(6) lazyStates reads a state only when it is used; a states filter leaves the others unread', () => {
  const lazy = lazyStates(['MT', 'ID'], { appRoots: APP_ROOTS, plannerRoot: PLANNER_ROOT, drawsFallbackRoots: [] });
  assert.deepEqual(Object.keys(lazy.bundles), ['MT', 'ID']);
  assert.equal(lazy.isLoaded('MT'), false);
  const r = filterHunts(lazy.bundles, { states: ['ID'] }, { hunter: person('OR'), today: TODAY });
  assert.ok(r.kept > 0);
  assert.equal(lazy.isLoaded('ID'), true);
  assert.equal(lazy.isLoaded('MT'), false);
  assert.equal(lazy.bundles.MT.state, 'MT');
  assert.equal(lazy.isLoaded('MT'), true);
  assert.deepEqual(lazy.report.MT.problems, []);
});
