// Fixes from Alaska's planner data (fixtures: a slice of huntplan-states/_planner/AK in fixtures/_planner_real/AK,
// Alaska app lines in fixtures/state-data-real/ak): Native corporation and undetermined land are not public,
// application_limits caps, the nonresident_alien residency, and "No points in <state>" years-until.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {
  loadStates, evaluateHunt, checkSameYearLimits, buildPlan, createProfile, addHunter, exportProfileCode, importProfileCode, NOT_PUBLIC,
} from '../../engine/western/index.js';
import { fixtures, FX, TODAY } from './helpers.js';

const REAL = { appRoots: [path.join(FX, 'state-data-real', '{st}', 'app')], plannerRoot: path.join(FX, '_planner_real'), drawsFallbackRoots: [] };
const AK = loadStates(['AK'], REAL).bundles.AK;
const OPEN_DAY = '2026-11-10'; // ADF&G's 2027 Drawing: "begins November 1 and ends December 15, 2026"
const { bundles } = fixtures(['ID', 'NM']);

function person(home, extra = {}) {
  const p = createProfile();
  addHunter(p, { name: 'Joe', home_state: home, age: 44, weapons: ['archery', 'rifle', 'muzzleloader'], ...extra });
  return p;
}

test('Alaska loads with no problems; one hunt number\'s 2026 and 2027 records are one hunt, the 2027 record current', () => {
  assert.deepEqual(AK.report.problems, []);
  const h = AK.huntsById.get('AK:DM160:moose');
  assert.equal(h.year, 2027);
  assert.deepEqual(h.years_in_records, [2027, 2026]);
  const ev = evaluateHunt(AK, h, { hunter: person('OR').hunters[0], today: OPEN_DAY });
  // "The Drawing happens first" (the undersubscribed sale's step, when "after the drawing") is not a step to take
  // first: the hunt is applied for in the Drawing.
  assert.deepEqual(ev.main_draws.map((d) => d.draw_id), ['AK-2027-DRAWING']);
});

test('(1) land: Alaska Native corporation land and "Undetermined" never count toward a public-land share', () => {
  for (const name of ['Alaska Native Lands Patented or Interim Conveyed', 'Alaska Native Allotment', 'Undetermined',
    'undetermined on the BLM map', 'Private', 'tribal land', 'Bureau of Indian Affairs', 'Water', 'not assigned on the map']) {
    assert.ok(NOT_PUBLIC.test(name), name);
  }
  for (const name of ['State', 'Bureau of Land Management', 'Forest Service', 'National Park Service', 'Army', 'Local Government', 'Other Federal']) {
    assert.ok(!NOT_PUBLIC.test(name), name);
  }
  const raw = JSON.parse(fs.readFileSync(path.join(FX, '_planner_real', 'AK', 'planner.json'), 'utf8'));
  let checked = 0;
  for (const h of AK.hunts) {
    const f = h.features;
    const src = raw.hunt_features.find((x) => x.hunt_id === h.hunt_id);
    const units = src && src.public_land_measured_by_unit;
    if (!Array.isArray(units) || !units.length || !units.some((u) => u.ownership_pct && 'Alaska Native Lands Patented or Interim Conveyed' in u.ownership_pct)) continue;
    let area = 0; let pub = 0;
    for (const u of units) {
      area += u.area_sq_mi;
      for (const [k, v] of Object.entries(u.ownership_pct)) {
        if (!/^(Private|Undetermined|Alaska Native Lands Patented or Interim Conveyed|Alaska Native Allotment|Bureau of Indian Affairs)$/.test(k)) pub += (v / 100) * u.area_sq_mi;
      }
    }
    assert.equal(f.public_land_pct_measured, Math.round((pub / area) * 1000) / 10, h.record_id);
    const counted = f.public_land_pct_measured_label.match(/units of (.*?) in the measured land map/)[1];
    assert.ok(!/Native|Undetermined|Private|Indian/.test(counted), counted);
    checked += 1;
  }
  assert.ok(checked > 0, 'a fixture hunt has Native corporation land in its units');
});

test('(2) application_limits: six applications per species in the 2027 Drawing, with ADF&G\'s words; area caps in words', () => {
  const hunter = person('OR').hunters[0];
  const ids = ['DM160', 'DM167', 'DM335', 'DM336', 'DM337', 'DM338', 'DM339', 'DM421'].map((x) => `AK:${x}:moose`);
  const r = checkSameYearLimits(AK, ids, { hunter, today: OPEN_DAY });
  assert.equal(r.kept.length, 6);
  assert.deepEqual(r.kept.map((l) => l.record_id), ids.slice(0, 6), 'the hunter\'s first six are kept');
  assert.deepEqual(r.blocked.map((l) => l.record_id), ids.slice(6));
  for (const b of r.blocked) {
    assert.equal(b.blocked_by.limit_id, 'AK-SIX-PER-SPECIES');
    assert.equal(b.blocked_by.kind, 'max_applications');
    assert.match(b.blocked_by.words, /"Applicants may submit up to six applications \(individual or party\) per species, regardless of how many separate orders are placed\."/);
    assert.match(b.blocked_by.record_id, /^AK\/planner\.json#application_limits\[4\]:AK-SIX-PER-SPECIES$/);
    assert.ok(b.record_ids.planner.includes(b.blocked_by.record_id));
  }
  const six = r.application_limits.find((x) => x.limit_id === 'AK-SIX-PER-SPECIES');
  assert.equal(six.applied, true);
  assert.deepEqual(six.counted.map((c) => [c.group, c.applications, c.room_left]), [['moose', 6, 0]]);
  // "nonresident moose drawing hunts in Unit 23": its hunts are named in words only, so it is shown, not applied.
  const u23 = r.application_limits.find((x) => x.limit_id === 'AK-UNIT23-NR-MOOSE');
  assert.equal(u23.applied, false);
  assert.match(u23.why_not_applied, /only in words \(nonresident moose drawing hunts in Unit 23\)/);
  assert.match(u23.words, /apply for more than one moose drawing permit for a nonresident in Unit 23/);
  // Kodiak brown bear and Unit 8 goat limits name other species: not shown for a moose list.
  assert.ok(!r.application_limits.some((x) => x.limit_id === 'AK-KODIAK-GUIDED-NR' || x.limit_id === 'AK-UNIT8-GOAT-GUIDED-NR'));
  assert.ok(AK.report.notes.some((n) => /application_limits\[1\] AK-UNIT23-NR-MOOSE: its hunts are named only in words/.test(n)));
  assert.ok(!AK.report.warnings.some((n) => /application_limits/.test(n)));
});

test('(2) application_limits in the short-term plan: the room left under the cap and the agency quote', () => {
  const p = person('OR');
  p.preferences.species = ['moose'];
  const plan = buildPlan({ AK }, p, { today: OPEN_DAY });
  const st = plan.hunters[0].short_term;
  const six = st.application_limits.find((x) => x.limit_id === 'AK-SIX-PER-SPECIES');
  assert.ok(six && six.applied, JSON.stringify(st.application_limits.map((x) => x.limit_id)));
  assert.equal(six.counted[0].applications, st.apply.filter((l) => l.species === 'moose').length);
  assert.match(six.counted[0].words, /of up to 6 applications for moose used in this plan; room for \d+ more\./);
  assert.ok(six.record_ids.every((id) => /^AK\/planner\.json#application_limits\[\d+\]:/.test(id)));
  assert.ok(st.application_limits.some((x) => x.limit_id === 'AK-UNIT23-NR-MOOSE' && x.applied === false));
  // The 21E one_of limit (DM837 or DM839) still applies beside the caps.
  const r = checkSameYearLimits(AK, ['AK:DM837:moose', 'AK:DM839:moose'], { hunter: p.hunters[0], today: OPEN_DAY });
  assert.deepEqual(r.blocked.map((b) => [b.record_id, b.blocked_by.limit_id]), [['AK:DM839:moose', 'AK-21E-MOOSE']]);
});

test('(3) nonresident_alien: the alien license and tag replace the nonresident ones; everything else is nonresident', () => {
  const alienP = person('OR', { nonresident_alien: true });
  assert.equal(alienP.hunters[0].nonresident_alien, true);
  const back = importProfileCode(exportProfileCode(alienP));
  assert.equal(back.hunters[0].nonresident_alien, true, 'kept through the WHP-PROFILE code');
  const h = AK.huntsById.get('AK:DM335:moose');
  const nr = evaluateHunt(AK, h, { hunter: person('OR').hunters[0], today: OPEN_DAY });
  const al = evaluateHunt(AK, h, { hunter: alienP.hunters[0], today: OPEN_DAY });
  const keys = (ev) => ev.cost.items.map((x) => x.key).sort();
  assert.deepEqual(keys(nr), ['AK-2027-DRAW-APP-MOOSE', 'AK-NR-HUNTING-LICENSE', 'AK-NR-TAG-MOOSE']);
  assert.deepEqual(keys(al), ['AK-2027-DRAW-APP-MOOSE', 'AK-ALIEN-HUNTING-LICENSE', 'AK-ALIEN-TAG-MOOSE']);
  assert.equal(al.cost.items.find((x) => x.key === 'AK-ALIEN-HUNTING-LICENSE').amount, 630);
  assert.equal(al.cost.items.find((x) => x.key === 'AK-ALIEN-TAG-MOOSE').amount, 1000);
  assert.ok(!keys(al).includes('AK-ALIEN-HUNTING-LICENSE-STATUTE'), 'the statute figure is optional: never added');
  // Draws, chance and residency are the nonresident ones.
  assert.equal(al.residency, 'NR');
  assert.equal(al.residency_detail, 'nonresident_alien');
  assert.deepEqual(al.main_draws, nr.main_draws);
  assert.deepEqual(al.chance, nr.chance);
  // A nonresident who is a U.S. citizen never gets an alien-only price.
  assert.ok(!nr.cost.items.some((x) => x.nonresident_alien_only));
  // An alien whose home_state is Alaska is still a nonresident.
  const akAlien = evaluateHunt(AK, h, { hunter: person('AK', { nonresident_alien: true }).hunters[0], today: OPEN_DAY });
  assert.equal(akAlien.residency, 'NR');
  // The residency word "nonresident_alien" works the same way.
  const byWord = evaluateHunt(AK, h, { hunter: person('OR').hunters[0], residency: 'nonresident_alien', today: OPEN_DAY });
  assert.deepEqual(keys(byWord), keys(al));
});

test('(4) states with no points: years-until reads "No points in <state>: every year is a fresh random draw"', () => {
  const hunter = person('OR').hunters[0];
  const ak = evaluateHunt(AK, AK.huntsById.get('AK:DM160:moose'), { hunter, today: OPEN_DAY });
  assert.equal(ak.years_until.reason, 'No points in Alaska: every year is a fresh random draw.');
  assert.equal(ak.years_until.no_points, true);
  for (const [st, name] of [['ID', 'Idaho'], ['NM', 'New Mexico']]) {
    const b = bundles[st];
    for (const h of b.hunts) {
      const ev = evaluateHunt(b, h, { hunter, today: TODAY });
      assert.equal(ev.years_until.reason, `No points in ${name}: every year is a fresh random draw.`, h.record_id);
    }
  }
  // A no-points state gets no "points_per_year_max" warning for its non-point systems (Tier II's one-year score).
  assert.ok(!AK.report.warnings.some((w) => /points_per_year_max/.test(w)));
});
