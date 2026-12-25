// Joe's decision J-14 (2026-12-24): when an earlier year is kept as the same hunt but the agency moved only the
// dates, the record shows "Last year's season was <dates>". The planner builds put that line on the history year
// (season_change_note); state odds records carry it in extra (NV season_change_note, AZ last_years_season). These
// tests check the engine passes the line through to what the app shows, and leaves it null when there is none.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadStates, evaluateHunt, createProfile, addHunter } from '../../engine/western/index.js';
import { readPool } from '../../engine/western/models/common.js';
import { FX, TODAY } from './helpers.js';

const REAL = { appRoots: [path.join(FX, 'state-data-real', '{st}', 'app')], plannerRoot: path.join(FX, '_planner_real'), drawsFallbackRoots: [] };

function person(home) {
  const p = createProfile();
  addHunter(p, { name: 'Joe', home_state: home, age: 44, weapons: ['archery', 'rifle', 'muzzleloader'] });
  return p.hunters[0];
}

test('J-14: a history year\'s season_change_note reaches the earlier years and the history pool', () => {
  const NV = loadStates(['NV'], REAL).bundles.NV;
  const hunt = NV.hunts.find((h) => h.history && h.history.some((x) => (x.years || []).length > 1));
  assert.ok(hunt, 'a Nevada hunt with more than one history year');
  const hist = hunt.history.find((x) => (x.years || []).length > 1);
  const years = [...hist.years].sort((a, b) => b.year - a.year);
  const older = years[1];
  const line = `Last year's season was Aug 22, ${older.year} - Sep 07, ${older.year} (NDOW's ${older.year} draw table); the 2026 season is Aug 15 - Aug 21.`;
  older.season_change_note = line;
  try {
    const ev = evaluateHunt(NV, hunt, { hunter: person('OR'), today: TODAY });
    const shown = [...ev.earlier_years, ...ev.pools].filter((y) => (y.odds_year ?? y.year) === older.year);
    assert.ok(shown.length > 0, 'the year is shown');
    assert.ok(shown.every((y) => y.season_change_note === line), 'the line is passed through unchanged');
    const others = [...ev.earlier_years, ...ev.pools].filter((y) => (y.odds_year ?? y.year) !== older.year && y.from !== 'odds.json');
    assert.ok(others.every((y) => y.season_change_note === null), 'years without a line carry null');
  } finally {
    delete older.season_change_note;
  }
});

test('J-14: a state odds record\'s line in extra reaches the pool (NV season_change_note, AZ last_years_season)', () => {
  const base = { residency: 'R', odds_year: 2025, applicants_first_choice: 10, tags_available: 2, by_point_level: [] };
  const nv = readPool({ ...base, extra: { season_change_note: "Last year's season was Aug 22, 2025 - Sep 07, 2025." } }, 0, 'NDOW');
  assert.equal(nv.season_change_note, "Last year's season was Aug 22, 2025 - Sep 07, 2025.");
  const az = readPool({ ...base, extra: { last_years_season: "Last year's season was Apr 24 - Apr 30, 2026." } }, 0, 'AZGFD');
  assert.equal(az.season_change_note, "Last year's season was Apr 24 - Apr 30, 2026.");
  const none = readPool({ ...base, extra: {} }, 0, 'NDOW');
  assert.equal(none.season_change_note, null);
});

test('J-05: an Arizona "----" hunt\'s report-number label travels with its pool', () => {
  const label = 'HuntPlan matched this hunt to AZGFD report number 2801 by booklet order and permit count; AZGFD does not print the link.';
  const base = { residency: 'R', odds_year: 2026, applicants_first_choice: 10, tags_available: 2, by_point_level: [] };
  assert.equal(readPool({ ...base, extra: { report_number_match: { report_hunt_number: '2801', label } } }, 0, 'AZGFD').report_number_label, label);
  assert.equal(readPool({ ...base, extra: {} }, 0, 'AZGFD').report_number_label, null);
});
