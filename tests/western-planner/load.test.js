// load.js reports what is missing per state instead of failing.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadState, loadStates, describeReport, validatePlanner } from '../../engine/western/index.js';
import { fixtures, FX, APP_ROOTS, PLANNER_ROOT } from './helpers.js';

test('a state with no planner.json (California) still loads, and the report says what that leaves out', () => {
  const ca = loadState('CA', { appRoots: APP_ROOTS, plannerRoot: PLANNER_ROOT, drawsFallbackRoots: [] });
  assert.equal(ca.hunts.length, 2);
  assert.equal(ca.planner, null);
  assert.ok(ca.report.missing.some((m) => /^planner\.json: not at /.test(m)));
  // A missing "requires" list is reported only for draws that lack one (California's draws now all print theirs).
  const lacking = [...ca.drawsById.values()].filter((d) => !Array.isArray(d.requires) || !d.requires.length);
  assert.equal(ca.report.missing.some((m) => /no "requires" steps/.test(m)), lacking.length > 0);
});

test('a cut-short JSON file is reported, not thrown (like state-data/co/app/odds.json)', () => {
  const co = loadState('CO', { appRoots: [path.join(FX, 'broken', 'state-data', '{st}', 'app')], plannerRoot: PLANNER_ROOT, drawsFallbackRoots: [] });
  assert.equal(co.state, 'CO');
  assert.equal(co.hunts.length, 1);
  assert.equal(co.report.files['odds.json'].status, 'unreadable');
  assert.ok(co.report.problems.some((p) => /odds\.json/.test(p)));
  assert.ok(co.report.missing.some((m) => /draws\.json/.test(m)));
  // The hunt is there, with no odds; nothing is made up.
  assert.equal(co.hunts[0].odds.NR.length + co.hunts[0].odds.R.length, 0);
});

test('a state with no files at all is reported per state, and the other states still load', () => {
  const { bundles, report } = loadStates(['MT', 'AZ'], { appRoots: [path.join(FX, 'state-data', '{st}', 'app')], plannerRoot: PLANNER_ROOT, drawsFallbackRoots: [] });
  assert.equal(bundles.MT.hunts.length > 0, true);
  assert.equal(bundles.AZ.hunts.length, 0);
  assert.ok(report.AZ.missing.some((m) => /hunts\.json/.test(m)));
  assert.match(describeReport(report), /AZ: 0 hunts/);
});

test('validatePlanner checks PLANNER_FORMAT: kinds, sources, shares, labels', () => {
  const bad = {
    state: 'XX', agency: 'Test Agency',
    point_systems: [
      { system_id: 'A', kind: 'lottery', applies_to: { residency: 'both' }, source: [] },
      { system_id: 'B', kind: 'preference', applies_to: { residency: 'both' }, how_tags_are_split: [{ share_pct: 75, by: 'points_rank' }, { share_pct: 20, by: 'random' }], source: [{ file: 'x.pdf', quote: 'q' }] },
    ],
    history: [], costs: [{ item: 'snacks', amount: 1 }],
    hunt_features: [{ hunt_id: '1', public_land_pct_published: null, trophy_indicators: { mature_male_pct: 40, computed: true } }],
  };
  const { problems, warnings } = validatePlanner(bad);
  const all = [...problems, ...warnings].join('\n');
  assert.match(all, /lottery/);
  assert.match(all, /source/);
  assert.match(all, /95/); // shares add up to 95, not 100
  assert.match(all, /snacks/);
  assert.match(all, /computed_label/);
});

test('the fixture planner.json files pass validation', () => {
  const { report } = fixtures(['MT', 'ID', 'WY', 'NV', 'UT']);
  for (const st of ['MT', 'ID', 'WY', 'NV', 'UT']) assert.deepEqual(report[st].problems, [], st);
});

test('Nevada lines drawn separately stay separate hunts with their own odds, and every record id is unique', () => {
  const { bundles } = fixtures(['NV']);
  const ids = bundles.NV.hunts.map((h) => h.record_id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('NV:2251:pronghorn#033'));
  assert.ok(ids.includes('NV:2251:pronghorn#033_Late'));
  // The whole-hunt total line (no figures) is not a hunt of its own.
  assert.ok(!bundles.NV.hunts.some((h) => h.raw && h.raw.extra && h.raw.extra.is_whole_hunt_total === true));
});

test('one code sold two ways (MT Deer B 395-01: drawn in HD 380, over the counter in HD 391): the drawing odds join only the drawn line', async () => {
  const { joinHunts } = await import('../../engine/western/load.js');
  const line = (units, season_type) => ({ state: 'MT', year: 2026, hunt_id: '395-01', species: 'deer', units, season_type, season_dates: [], extra: { license_type: 'Deer B License' } });
  const odd = (residency, applicants) => ({ state: 'MT', year: 2026, hunt_id: '395-01', species: 'deer', residency, applicants_first_choice: applicants, tags_drawn_first_choice: null, by_point_level: [], extra: { season_type: 'controlled' } });
  const { hunts } = joinHunts('MT', { join_key_used: 'hunt_id', records: [line(['380'], 'controlled'), line(['391'], 'otc')] },
    { join_key_used: 'hunt_id', records: [odd('R', 333), odd('NR', 6)] });
  assert.deepEqual(hunts.map((h) => h.record_id), ['MT:395-01:deer#380', 'MT:395-01:deer#391']);
  const drawn = hunts[0], otc = hunts[1];
  const count = (h) => Object.values(h.odds).flat().length;
  assert.equal(count(drawn), 2, 'resident and nonresident drawing odds both on the HD 380 line');
  assert.equal(count(otc), 0, 'no drawing odds on the over-the-counter HD 391 line');
});
