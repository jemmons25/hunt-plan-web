// Filters 2.0 across states: each filter skips hunts whose field is null and says how many and why.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filterHunts, FILTER_KEYS, createProfile, addHunter, setPoints, saveHunt, savedHuntsView } from '../../engine/western/index.js';
import { fixtures, TODAY } from './helpers.js';

const { bundles } = fixtures(['MT', 'ID', 'WY', 'NV', 'UT', 'CA']);
const p = createProfile();
const h = addHunter(p, { name: 'Joe', home_state: 'OR', weapons: ['archery', 'rifle', 'muzzleloader'] });
setPoints(p, h.id, 'MT', 'MT-NR-COMBO-PREF', 2);
setPoints(p, h.id, 'MT', 'MT-BONUS-SQUARED', 3, 'elk');
setPoints(p, h.id, 'WY', 'WY-NR-ELK-PREF', 5, 'elk');
setPoints(p, h.id, 'NV', 'NV-BONUS', 7);
const hunter = p.hunters[0];
const ctx = { hunter, today: TODAY };

test('every filter from PLANNER_FORMAT is offered', () => {
  for (const k of ['states', 'species', 'weapons', 'residency', 'months', 'avoidOverlapWith', 'minChancePct', 'maxPointsNeeded', 'minTags',
    'minNonresidentTags', 'otc', 'minPublicLandPct', 'wilderness', 'minHarvestSuccessPct', 'trophy', 'youth', 'privateLand', 'maxCost', 'deadlineFrom', 'deadlineTo']) {
    assert.ok(FILTER_KEYS.includes(k), k);
  }
  assert.throws(() => filterHunts(bundles, { colour: 'red' }, ctx), /Unknown filters: colour/);
});

test('state, species and "my weapons" work across states', () => {
  const r = filterHunts(bundles, { states: ['MT', 'ID'], species: ['elk'], weapons: 'mine' }, ctx);
  assert.ok(r.kept > 0);
  assert.ok(r.hunts.every((e) => ['MT', 'ID'].includes(e.state) && e.species_group === 'elk'));
  assert.ok(r.hunts.every((e) => e.weapon.match !== false));
  const archeryOnly = filterHunts(bundles, { species: ['elk'], weapons: ['archery'] }, ctx);
  assert.ok(archeryOnly.hunts.some((e) => e.record_id === 'MT:410-21:elk'));
  assert.ok(!archeryOnly.hunts.some((e) => e.record_id === 'MT:250-46:elk'), '250-46 has no archery season');
});

test('public land: hunts without a figure are skipped with the reason, not counted as zero', () => {
  const r = filterHunts(bundles, { states: ['MT', 'WY'], minPublicLandPct: 40 }, ctx);
  assert.ok(r.hunts.length >= 2);
  assert.ok(r.hunts.every((e) => e.features.public_land_pct_measured >= 40));
  assert.ok(r.hunts.some((e) => e.record_id === 'MT:410-21:elk')); // 48.1% measured
  const pf = r.per_filter.minPublicLandPct;
  assert.ok(pf.skipped > 0);
  assert.ok(Object.keys(pf.reasons).some((k) => /no record of this for this hunt/.test(k)));
  assert.match(r.skipped_note, /not counted as zero/);
  // The figure is HuntPlan's measurement, labelled, never shown as FWP's.
  assert.match(r.hunts[0].features.public_land_pct_measured_label, /Not published by Montana Fish, Wildlife & Parks/);
});

test('harvest success and wilderness skip with the agency\'s own reason when not published', () => {
  const r = filterHunts(bundles, { states: ['MT'], minHarvestSuccessPct: 10 }, ctx);
  assert.equal(r.kept, 0);
  assert.ok(Object.keys(r.per_filter.minHarvestSuccessPct.reasons).some((k) => /FWP publishes no success percent/.test(k)));
  const w = filterHunts(bundles, { states: ['MT'], wilderness: true }, ctx);
  assert.ok(Object.keys(w.per_filter.wilderness.reasons).some((k) => /do not list wilderness/.test(k)));
});

test('trophy indicators come from agency figures only, labelled when HuntPlan worked them out', () => {
  // FWP's 2025 HD 410 nonresident elk harvest: 28 of 33 bulls had 6 or more points (84.8%, worked out, labelled).
  const r = filterHunts(bundles, { states: ['MT'], trophy: { figure: '6 or More Points', min: 80, residency: 'NR' } }, ctx);
  assert.ok(r.hunts.some((e) => e.record_id === 'MT:410-21:elk'));
  const fig = r.hunts.find((e) => e.record_id === 'MT:410-21:elk').features.trophy_figures.find((x) => x.computed && x.residency === 'NR' && x.year === 2025 && /6 or More/.test(x.name));
  assert.equal(fig.value, 84.8);
  assert.equal(fig.basis, '28 of 33');
  assert.match(fig.computed_label, /^Worked out by HuntPlan from the agency's counts\. Not published by Montana Fish, Wildlife & Parks\.$/);
  const none = filterHunts(bundles, { states: ['MT'], trophy: { designation: 'quality' } }, ctx);
  assert.ok(Object.keys(none.per_filter.trophy.reasons).length > 0, 'FWP prints no designations, so the filter skips and says why');
});

test('chance at my points: hunts with no figure at my points are skipped and counted; over-the-counter hunts pass', () => {
  const r = filterHunts(bundles, { states: ['MT', 'WY', 'CA'], minChancePct: 50 }, ctx);
  assert.ok(r.hunts.some((e) => e.record_id === 'MT:411-general-elk-2:elk')); // FWP 75.77% at 2 PP
  assert.ok(r.hunts.some((e) => e.record_id === 'CA:A31:deer')); // sold first come
  assert.ok(r.per_filter.minChancePct.skipped > 0);
  assert.ok(!r.hunts.some((e) => e.record_id === 'CA:396:elk'));
});

test('points needed last year, OTC, nonresident tags, deadline and cost filters', () => {
  const pts = filterHunts(bundles, { states: ['WY'], maxPointsNeeded: 15 }, ctx);
  assert.ok(pts.hunts.every((e) => Number(e.chance.lowest_point_level_drawn) <= 15));
  const otc = filterHunts(bundles, { otc: true }, ctx);
  assert.ok(otc.hunts.every((e) => e.otc.otc === true));
  assert.ok(otc.hunts.some((e) => e.record_id === 'CA:A31:deer'));
  const nr = filterHunts(bundles, { states: ['NV'], minNonresidentTags: 2 }, ctx);
  assert.ok(nr.kept > 0);
  const dl = filterHunts(bundles, { deadlineFrom: '2026-12-01', deadlineTo: '2026-12-31' }, ctx);
  assert.ok(dl.hunts.every((e) => e.state === 'ID'));
  assert.ok(dl.per_filter.deadlineFrom.skipped > 0, 'hunts whose next dates are not out yet are skipped, not guessed');
  const cost = filterHunts(bundles, { states: ['MT', 'CA'], maxCost: 1200 }, ctx);
  assert.ok(Object.keys(cost.per_filter.maxCost.reasons).length > 0);
});

test('months and overlap read the printed season dates', () => {
  const sep = filterHunts(bundles, { states: ['ID'], months: [9] }, ctx);
  assert.ok(sep.kept > 0);
  assert.equal(sep.months_words, 'Sep');
  const ov = filterHunts(bundles, { states: ['ID'], avoidOverlapWith: ['ID:2121:elk'] }, ctx);
  // A hunt is never compared with itself; the others that share days with 2121 (Aug 30 - Sep 30) are left out.
  assert.ok(ov.hunts.some((e) => e.record_id === 'ID:2121:elk'));
  assert.ok(ov.per_filter.avoidOverlapWith.excluded > 0);
  assert.ok(!ov.hunts.some((e) => e.record_id === 'ID:Panhandle A:elk'));
});

test('saved hunts across states in one list, by deadline', () => {
  const q = createProfile();
  const j = addHunter(q, { name: 'Joe', home_state: 'OR', weapons: ['archery'] });
  saveHunt(q, { record_id: 'WY:007-1:elk' });
  saveHunt(q, { record_id: 'ID:Panhandle A:elk' });
  saveHunt(q, { record_id: 'MT:999-99:elk' });
  const rows = savedHuntsView(bundles, q, { today: TODAY });
  assert.equal(rows.length, 3);
  assert.equal(rows[0].record_id, 'ID:Panhandle A:elk');
  assert.match(rows.find((r) => r.saved.record_id === 'MT:999-99:elk').missing, /no longer in the state files/);
  assert.equal(j.name, 'Joe');
});
