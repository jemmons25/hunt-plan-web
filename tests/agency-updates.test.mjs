// Figures laid over the app data (src/agency-updates.mjs, data/agency-updates/) and Wyoming's harvest lines
// (src/wyoming-harvest.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { levelOdds, rangeFor } from '../src/agency-updates.mjs';
import { wyomingHarvest } from '../src/wyoming-harvest.mjs';
import { washingtonHarvest, washingtonIndex } from '../src/washington-harvest.mjs';
import { loadAllSources, loadHunts } from '../src/data.mjs';

const updates = JSON.parse(readFileSync(new URL('../data/agency-updates/oregon.json', import.meta.url)));
const hunts = new Map(loadHunts('oregon').map((h) => [h.huntCode, h]));

test('levels where everyone drew by points are as printed; the rest share the random tags', () => {
  // 10 of 30 drew by points, 5 more at random among the 20 left: 25% of them.
  const rows = levelOdds([[0, 20, 0], [1, 5, 5], [2, 5, 5]], 30, 15);
  assert.deepEqual(rows.map((r) => [r.points, r.drawn, r.oddsPct]), [[0, null, 25], [1, 5, 100], [2, 5, 100]]);
  const part = levelOdds([[0, 10, 0], [1, 10, 5]], 20, 5)[1];
  assert.equal(part.oddsPct, 50);
  assert.deepEqual(rangeFor(100), { lowPct: 95, highPct: 100, label: '95–100%' });
  assert.deepEqual(rangeFor(4.2), { lowPct: 0, highPct: 5, label: '0–5%' });
});

test('every ODFW draw line adds up: its levels hold every applicant and the odds give back the tags drawn', () => {
  const draws = Object.entries(updates.hunts).filter(([, u]) => u.draw);
  assert.equal(draws.length, 19);
  for (const [code, { draw: u }] of draws) {
    const total = (i) => u.levels.reduce((s, l) => s + l[i], 0);
    assert.equal(total(2), u.ra, code);
    assert.equal(total(4), u.na, code);
    assert.equal(u.ra + u.na, u.ta, code);
    assert.equal(u.rd + u.nd, u.td, code);
    const h = hunts.get(code);
    for (const [res, drawn] of [['Resident', u.rd], ['Nonresident', u.nd]]) {
      const got = h.details.projected2027ByResidency[res].oddsByPoint2026.reduce((s, r) => s + (r.applicants * r.oddsPct) / 100, 0);
      assert.ok(Math.abs(got - drawn) < 0.5, `${code} ${res}: ${got} for ${drawn}`);
    }
  }
});

test('Oregon pronghorn, bear, sheep and goat success come from ODFW’s 2025 reports', () => {
  assert.equal(hunts.get('435').harvestSuccess, 0.9);
  assert.match(hunts.get('435').details.description, /Success Rate: 90%/);
  assert.equal(hunts.get('717T').harvestSuccess, 0.35); // 6 taken by 17 hunters on two lines
  assert.equal(hunts.get('546A').harvestSuccess, null); // printed as 133%
  assert.equal(hunts.get('546A').details.successRateLabel, '133%');
  for (const [code, u] of Object.entries(updates.hunts)) {
    const v = hunts.get(code).harvestSuccess;
    assert.ok(v === null || (v >= 0 && v <= 1), code);
    for (const r of u.harvest || []) assert.ok(r.line.includes(code), code);
  }
});

test('every updated figure names a source in the registry', () => {
  const all = loadAllSources();
  for (const s of updates.sources) assert.equal(all.get(s.id).url, s.url);
  for (const code of Object.keys(updates.hunts)) assert.ok(hunts.get(code).sourceIds.every((id) => all.has(id)), code);
});

// Made-up numbers, in the shape of the app data's Wyoming lines.
const line = (over) => ({
  year: 2025, residency: 'all', hunters_published: 10, harvest_published: 5, success_pct_published: 50, hunter_days_published: 20, antler_classes_published: { Buck: 5 },
  source: { file: 'wgfd_harvest_2025_deer_m33467.pdf', page: 11, line: 'GEN', unit_header_line: '1 A' }, ...over,
});
const src = (over) => ({ ...line({}).source, ...over });

test('Wyoming: one line is the printed percent, several areas are added up', () => {
  assert.equal(wyomingHarvest({ trophy_indicators: [line({})], harvest_success_published: 1 }).harvest_success_published, 50);
  const f = wyomingHarvest({ trophy_indicators: [line({}), line({ hunters_published: 30, harvest_published: 5, success_pct_published: 16.7, source: src({ unit_header_line: '2 B' }) })], harvest_success_published: 16.7 });
  assert.equal(f.harvest_success_published, null);
  assert.equal(f.harvest_success_worked_out, 25);
  assert.equal(f.harvest_total.hunters, 40);
});

test('Wyoming: mule deer and white-tailed deer are never added together', () => {
  const f = wyomingHarvest({ trophy_indicators: [line({}), line({ hunters_published: 100, harvest_published: 90, success_pct_published: 90, source: src({ page: 23 }) })], harvest_success_published: 90 });
  assert.equal(f.harvest_success_published, 50);
  assert.match(f.harvest_success_note, /mule deer figure\. White-tailed deer: 90%/);
});

test('Wyoming: no hunters is no figure, another license’s line is left out, and no lines changes nothing', () => {
  const none = wyomingHarvest({ trophy_indicators: [line({ hunters_published: 0, harvest_published: 0, success_pct_published: 0 })], harvest_success_published: 0 });
  assert.equal(none.harvest_success_published, null);
  assert.match(none.harvest_success_published_reason, /no hunters/);
  const other = wyomingHarvest({ trophy_indicators: [line({}), line({ success_pct_published: 9, source: src({ line: '(Other) 6 11' }) })] });
  assert.equal(other.harvest_success_published, 50);
  const f = { harvest_success_published: null };
  assert.equal(wyomingHarvest(f), f);
});

test('Washington: last year’s results need the same number, name and species', () => {
  const rec = (over) => ({ year: 2025, hunt_id: '1', name: 'Hill Buck', species: 'deer', applicants_all_choices: 75, permits_issued: 5, hunters: 4, harvest: 1, success_pct_published: 25, hunter_days: null,
    columns_as_printed: { 'Antlered Harvest': '1', 'Antlerless Harvest': '0', '4 Point': '1' }, source: { url: 'https://wdfw.wa.gov/x', table: '1 - Hill Buck' }, ...over });
  const index = washingtonIndex({ records: [rec({}), rec({ hunt_id: '2', name: 'Quiet', hunters: 0, harvest: 0, success_pct_published: 0 })] });
  const f = { harvest_success_published: null, null_reasons: { harvest_success_published: 'old', wilderness: 'w' } };
  const got = washingtonHarvest(f, { hunt_id: '1', name: 'HILL BUCK', species: 'deer' }, index);
  assert.equal(got.harvest_success_published, 25);
  assert.deepEqual(got.null_reasons, { wilderness: 'w' });
  assert.equal(got.harvest_applicants_2025, 75);
  assert.match(washingtonHarvest(f, { hunt_id: '1', name: 'Other', species: 'deer' }, index).null_reasons.harvest_success_published, /different hunt under this number/);
  assert.match(washingtonHarvest(f, { hunt_id: '2', name: 'Quiet', species: 'deer' }, index).harvest_success_published_reason, /no hunters/);
  assert.equal(washingtonHarvest(f, { hunt_id: '9', name: 'New', species: 'deer' }, index), f);
  assert.equal(washingtonHarvest(f, { hunt_id: '1', name: 'Hill Buck', species: 'deer' }, null), f);
});
