// Figures laid over the app data (src/agency-updates.mjs, data/agency-updates/) and Wyoming's harvest lines
// (src/wyoming-harvest.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyAgencyUpdates, levelOdds, rangeFor, unappliedUpdates, updateApplies } from '../src/agency-updates.mjs';
import { startsOver, withPastDraw } from '../src/past-draw.mjs';
import { computeOdds } from '../engine/common.js';
import { wyomingHarvest } from '../src/wyoming-harvest.mjs';
import { washingtonHarvest, washingtonIndex } from '../src/washington-harvest.mjs';
import { dataYear, loadAllSources, loadHunts, loadStateYearFile } from '../src/data.mjs';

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
    if (updates.notCarried[code]) continue;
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
    if (updates.notCarried[code]) continue;
    const v = hunts.get(code).harvestSuccess;
    assert.ok(v === null || (v >= 0 && v <= 1), code);
    for (const r of u.harvest || []) assert.ok(r.line.includes(code), code);
  }
});

test('no agency figure is dropped without a reason, and no reason stands where the figure is used', () => {
  const file = loadStateYearFile('oregon', dataYear('oregon')).hunts;
  const dropped = unappliedUpdates(file, updates);
  assert.deepEqual(dropped.filter((x) => !x.reason), []);
  assert.deepEqual(dropped.map((x) => x.code).sort(), Object.keys(updates.notCarried).sort());
  // The reasons are true: two codes are not in the file any more, the third is printed on another area.
  assert.deepEqual(dropped.filter((x) => !file.some((h) => h.huntCode === x.code)).map((x) => x.code).sort(), ['477R', '543D2']);
  assert.ok(startsOver(file.find((h) => h.huntCode === '543D1')));
  // Every other line really reaches its hunt.
  for (const [code, u] of Object.entries(updates.hunts)) {
    if (updates.notCarried[code]) continue;
    const h = hunts.get(code);
    const id = (re) => h.sourceIds.some((x) => updates.sources.some((s) => s.id === x && re.test(x)));
    if (u.draw) assert.ok(id(/draw$/) && h.applicants.total === u.draw.ta && h.successful.total === u.draw.td && h.drawYear === updates.year, code);
    if (u.harvest) assert.ok(id(/harvest|bear|bighorn|goat|pronghorn/) && h.harvestYear === 2025, code);
  }
  // A hunt that disappears without a word is reported.
  const gone = Object.keys(updates.hunts).find((c) => !updates.notCarried[c]);
  assert.deepEqual(unappliedUpdates(file.filter((h) => h.huntCode !== gone), updates).filter((x) => !x.reason), [{ code: gone, reason: null }]);
});

test('last year’s draw never touches this year’s tags', () => {
  const file = loadStateYearFile('oregon', dataYear('oregon')).hunts;
  for (const f of file) {
    const h = hunts.get(f.huntCode);
    assert.equal(h.tags, f.tags, f.huntCode);
    assert.equal(h.details[`tagsAuthorized${h.year}`], f.details[`tagsAuthorized${h.year}`], f.huntCode);
    if (h.applicants && h.applicants.total !== null) assert.equal(h.drawYear, h.year - 1, f.huntCode);
  }
  const changed = Object.keys(updates.hunts).filter((c) => !updates.notCarried[c] && updates.hunts[c].draw && updates.hunts[c].draw.tags !== hunts.get(c).tags);
  for (const c of changed) assert.equal(hunts.get(c).details.tagsAuthorized2026, updates.hunts[c].draw.tags, c);
  // On the same year's file the report's own tags stand.
  const [code, u] = Object.entries(updates.hunts).find(([c, x]) => x.draw && !updates.notCarried[c]);
  const old = { ...file.find((h) => h.huntCode === code), year: updates.year, tags: -1 };
  assert.equal(applyAgencyUpdates([old], updates)[0].tags, u.draw.tags);
});

test('a new hunt or one on another area starts with no history', () => {
  const file = loadStateYearFile('oregon', dataYear('oregon')).hunts;
  const over = file.filter(startsOver).map((h) => h.huntCode).sort();
  for (const c of ['543D1', 'SW602T', 'SW602T1']) assert.ok(over.includes(c), c);
  for (const c of over) {
    const h = hunts.get(c);
    for (const f of [h.applicants, h.successful]) assert.ok(!f || Object.values(f).every((v) => v === null), c);
    assert.equal(h.harvestSuccess, null, c);
    assert.ok(!h.drawYear && !h.harvestYear, c);
    assert.ok(h.details.drawNotes, `${c}: the app says why`);
  }
  const made = { year: 2027, huntCode: 'X', details: { firstChoiceApplicants2026: 10, firstChoiceDrawn2026: 2 } };
  assert.deepEqual([withPastDraw(made).drawYear, withPastDraw(made).applicants.total], [2026, 10]);
  for (const d of [{ isNew: true }, { areaChangedFor2027: true }]) {
    const x = { ...made, details: { ...made.details, ...d } };
    assert.equal(withPastDraw(x).applicants, undefined);
    assert.equal(updateApplies(x, updates), false);
  }
  // Two years on, the 2026 results are not "last year's" any more.
  assert.equal(updateApplies({ ...made, year: 2028 }, updates), false);
});

test('odds from last year’s counts carry that year and are never set against the new tags', () => {
  const h = { year: 2027, drawYear: 2026, tags: 50, residency: 'both', applicants: { resident: 10, total: 12 }, successful: { resident: 4, total: 5 } };
  assert.match(computeOdds(h, 'resident').basis, /^2026 resident draw rate/);
  assert.equal(computeOdds({ ...h, successful: null }, 'resident').odds, null);
  assert.equal(computeOdds({ ...h, successful: null, drawYear: undefined }, 'resident').odds, 1);
});

test('every updated figure names a source in the registry', () => {
  const all = loadAllSources();
  for (const s of updates.sources) assert.equal(all.get(s.id).url, s.url);
  for (const code of Object.keys(updates.hunts).filter((c) => !updates.notCarried[c])) assert.ok(hunts.get(code).sourceIds.every((id) => all.has(id)), code);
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
