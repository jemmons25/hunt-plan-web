// Harvest by year (src/harvest-history.mjs, public/js/harvest-years.js). Every figure here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyIndex, withHarvestHistory, withIdahoHarvestHistory } from '../src/harvest-history.mjs';
import { washingtonIndex, washingtonHarvest } from '../src/washington-harvest.mjs';
import { harvestYearsBlock } from '../public/js/harvest-years.js';
import { isPaidFeatureKey } from '../src/western-fields.mjs';
import { publicDetails } from '../src/data.mjs';

const index = (state, records) => historyIndex({ state, sources: [{ url: 'https://agency.example/a.pdf' }], records: records.map((r) => ({ residency: 'all', src: 0, ...r })) });
const line = (year, extra) => ({ year, hunters: 10, harvest: 4, success_pct: 40, ...extra });
const years = (f, i = 0) => f.harvest_by_year.groups[i].rows.map((r) => r.year);

test('Wyoming: area and license type, never another type; regions take nonresident lines; a renamed area starts over', () => {
  const ix = index('WY', [
    line(2025, { species: 'elk', area: '7', hunt: '1', name: 'Peak' }), line(2024, { species: 'elk', area: '7', hunt: '1', name: 'Peak' }), line(2025, { species: 'elk', area: '7', hunt: '6', name: 'Peak' }),
    line(2025, { species: 'deer', area: '7', hunt: 'GEN', season: 'mule', residency: 'R' }), line(2025, { species: 'deer', area: '7', hunt: 'GEN', season: 'mule', residency: 'NR', hunters: 3 }), line(2025, { species: 'deer', area: '7', season: 'mule' }),
    line(2025, { species: 'gray wolf', area: '2', name: 'New Name' }), line(2024, { species: 'gray wolf', area: '2', name: 'Old Name' }),
  ]);
  assert.deepEqual(years(withHarvestHistory({}, { species: 'elk', hunt_id: '007-1', units: ['7'] }, ix)), [2025, 2024]);
  const region = withHarvestHistory({}, { species: 'deer', hunt_id: 'A', units: ['7'] }, ix).harvest_by_year.groups[0].rows;
  assert.deepEqual(region.map((r) => [r.residency, r.hunters]), [['NR', 3]]);
  const youth = withHarvestHistory({}, { species: 'deer', hunt_id: '007-GEN-YOUTH', units: ['7'] }, ix).harvest_by_year;
  assert.deepEqual(youth.groups[0].rows.map((r) => r.residency), ['R', 'NR']);
  assert.match(youth.note, /every age/);
  assert.deepEqual(years(withHarvestHistory({}, { species: 'gray wolf', hunt_id: '002', units: ['2'] }, ix)), [2025]);
  const f = {};
  assert.equal(withHarvestHistory(f, { species: 'elk', hunt_id: '007-9', units: ['7'] }, ix), f);
});

test('Wyoming: the "no 2025 line" reason gives way only when a 2025 line is shown', () => {
  const f = { harvest_success_published_reason: 'no 2025 WGFD harvest line for this hunt area and type' };
  const h = { species: 'black bear', hunt_id: '001', units: ['1'] };
  assert.match(withHarvestHistory(f, h, index('WY', [line(2025, { species: 'black bear', area: '1' })])).harvest_success_published_reason, /Harvest by year/);
  assert.equal(withHarvestHistory(f, h, index('WY', [line(2023, { species: 'black bear', area: '1' })])).harvest_success_published_reason, f.harvest_success_published_reason);
});

test('Montana: district lines by kind of deer, and 0 hunters beside a harvest is not a count', () => {
  const ix = index('MT', [line(2025, { species: 'deer', area: '100', season: 'md', hunters: 0 }), line(2025, { species: 'deer', area: '100', season: 'wt' }), line(2025, { species: 'deer', area: '100', season: 'all_deer' })]);
  const g = withHarvestHistory({}, { species: 'deer', name: 'Antlered Buck Mule Deer', hunt_id: 'x', units: ['100'] }, ix).harvest_by_year.groups;
  assert.equal(g.length, 1);
  assert.match(g[0].label, /mule deer/);
  assert.equal(g[0].rows[0].hunters, null);
  assert.equal(g[0].rows[0].success_pct, null);
});

test('Washington, Utah and Alaska: the number alone is not enough', () => {
  const wa = index('WA', [line(2025, { species: 'bighorn sheep', hunt: '5000', name: 'Hill - Sheep Unit 7' }), line(2024, { species: 'bighorn sheep', hunt: '5000', name: 'Creek - Sheep Unit 9' })]);
  assert.deepEqual(years(withHarvestHistory({}, { species: 'bighorn sheep', hunt_id: '5000', name: 'Hill' }, wa)), [2025]);
  const ut = index('UT', [line(2024, { species: 'elk', hunt: 'EB1', name: 'Mesa', weapon: 'Any Weapon' }), line(2023, { species: 'elk', hunt: 'EB1', name: 'Mesa', weapon: 'Archery' }), line(2022, { species: 'elk', hunt: 'EB1', name: 'Butte', weapon: 'Any Weapon' })]);
  assert.deepEqual(years(withHarvestHistory({}, { species: 'elk', hunt_id: 'EB1', name: 'Mesa', weapon: 'any legal weapon' }, ut)), [2024]);
  const ak = index('AK', [line(2024, { species: 'moose', hunt: 'DM1' })]);
  assert.deepEqual(years(withHarvestHistory({}, { species: 'moose', hunt_id: 'DM1' }, ak)), [2024]);
  const other = { harvest_success_published_reason: "ADF&G's 2024 hunt of this number is not joined to the current hunt (…)" };
  assert.equal(withHarvestHistory(other, { species: 'moose', hunt_id: 'DM1' }, ak), other);
});

test('Nevada: same hunt, residency, weapon and units, with a season opening within a week', () => {
  const same = { species: 'elk', name: 'Antlered', weapon: 'Archery', area: '61, 62', residency: 'NR' };
  const ix = index('NV', [line(2025, { ...same, season: 'Aug 25 - Sep 16' }), line(2024, { ...same, season: 'Aug 24 - Sep 16' }), line(2023, { ...same, season: 'Nov 06 - Nov 20' }), line(2022, { ...same, residency: 'R', season: 'Aug 25 - Sep 16' })]);
  const f = { harvest_2025: { hunt_key: 'NR | Antlered | Archery | 61, 62 | Aug 25 - Sep 16' } };
  assert.deepEqual(years(withHarvestHistory(f, { species: 'elk', name: 'Nonresident Elk', hunt_id: '4251' }, ix)), [2025, 2024]);
});

test('Idaho: controlled hunts need the matched 2025 line; the result is paid only', () => {
  const ix = index('ID', [line(2025, { species: 'elk', hunt: '2001', area: '11', weapon: 'Any Weapon' }), line(2024, { species: 'elk', hunt: '2001', area: '11', weapon: 'Any Weapon' }), line(2023, { species: 'elk', hunt: '2001', area: '12', weapon: 'Any Weapon' }),
    line(2025, { species: 'deer', area: '1', weapon: 'Archery', season_type: 'general' }), line(2025, { species: 'deer', area: '1', weapon: 'Any Weapon', season_type: 'general' })]);
  const hunt = { huntCode: '2001', species: 'Elk', weapon: 'Any Weapon', units: ['11'], details: { successRateRows: [{ huntCode: '2001', year: 2025, area: '11', weapon: 'any weapon' }] } };
  const got = withIdahoHarvestHistory(hunt, ix);
  assert.deepEqual(got.details.harvestByYear.groups[0].rows.map((r) => r.year), [2025, 2024]);
  assert.equal(publicDetails(got.details).harvestByYear, undefined);
  const unmatched = { ...hunt, details: { successRateRows: [] } };
  assert.equal(withIdahoHarvestHistory(unmatched, ix), unmatched);
  const gen = withIdahoHarvestHistory({ huntCode: 'GEN-WD-1', species: 'White-tailed Deer', weapon: 'Archery', units: ['1'], details: {} }, ix);
  assert.deepEqual(gen.details.harvestByYear.groups.map((g) => g.label), ['Unit 1, archery']);
  assert.ok(isPaidFeatureKey('harvest_by_year'));
});

test('without the reports nothing changes', () => {
  const f = { harvest_year: 2025 };
  assert.equal(withHarvestHistory(f, { species: 'elk', hunt_id: '1' }, null), f);
});

test('the block: escaped, https sources only, missing figures in words, long lists folded', () => {
  const rows = [{ year: 2025, hunters: null, taken: 3, success_pct: null }, { year: 2024, hunters: 1200, taken: 3, success_pct: 0.3 }, { year: 2023, hunters: 0, taken: 0, success_pct: null }];
  const html = harvestYearsBlock({ note: 'N <b>', sources: [{ year: 2025, url: 'https://a.example/x' }, { year: 2024, url: 'javascript:1' }], groups: [{ label: 'Unit <1>', rows }] });
  assert.match(html, /Unit &lt;1&gt;/);
  assert.doesNotMatch(html, /<b>|javascript:/);
  assert.match(html, /1,200/);
  assert.match(html, /Not published/);
  assert.match(html, /No hunters/);
  assert.equal((harvestYearsBlock({ groups: Array(5).fill({ label: 'U', rows }) }).match(/<details>/g) || []).length, 5);
  assert.equal(harvestYearsBlock(null), '');
});

test('Washington 2025 results: the unit WDFW adds to a goat or sheep hunt’s name is not a different hunt', () => {
  const ix = washingtonIndex({ records: [{ hunt_id: '6000', name: 'Pass (3-6) - Mountain Goat Unit 3-6', species: 'mountain goat', year: 2025, hunters: 1, harvest: 1, success_pct_published: 100, columns_as_printed: {}, source: {} }] });
  assert.equal(washingtonHarvest({}, { hunt_id: '6000', name: 'Pass (3-6)', species: 'mountain goat' }, ix).harvest_success_published, 100);
});
