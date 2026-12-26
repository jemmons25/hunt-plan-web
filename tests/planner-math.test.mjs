// The planner and odds math checked against the published data and the agencies' rules: Draw Odds tool, Seed Calculator,
// Overlapping Hunt Pressure and the Five-Year Plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTools } from '../engine/tools/index.js';
import { latestSeasonYear, overlapDays, seasonDays, seasonWindows } from '../engine/tools/seasons.js';
import * as oregon from '../engine/oregon.js';
import * as idaho from '../engine/idaho.js';
import { buildMultiStatePlan } from '../engine/plan.js';
import { isYouthHunt } from '../engine/common.js';
import { dataYear } from '../src/data.mjs';

const load = (s) => JSON.parse(readFileSync(new URL(`../data/states/${s}/${dataYear(s)}.json`, import.meta.url), 'utf8')).hunts;
const OR = load('oregon');
const ID = load('idaho');
const tools = createTools('oregon', OR.map((h) => h.details));
const byId = new Map([...OR, ...ID].map((h) => [h.id, h]));
const published = (h) => (h.details.projected2027ByResidency?.Resident?.oddsByPoint2026 || []).filter((r) => r.applicants > 0);
const adult = (extra = {}) => ({ residency: 'resident', age: 40, points: {}, ...extra });

test('Oregon odds are ODFW\'s 2026 result at the hunter\'s points, unless the shared random pool applies', () => {
  let n = 0;
  for (const h of OR) for (const r of published(h)) {
    const got = oregon.appOdds(h.details, r.points, 'resident');
    if (got.planningUsesRandomPool || oregon.isRandomDrawHunt(h.details)) continue;
    const pct = (100 * r.drawn) / r.applicants;
    assert.ok(Math.abs(parseFloat(got.label) - pct) <= 0.6, `${h.huntCode} at ${r.points}: ${got.label}, published ${r.drawn} of ${r.applicants}`);
    n++;
  }
  assert.ok(n > 1500, `${n} rows checked`);
});

test('the Draw Odds tool and the plan use the same figure', () => {
  const h = OR.find((x) => x.huntCode === '210C1');
  const row = published(h).find((r) => r.points === 2);
  const chance = oregon.adapter.drawOdds(h, adult({ points: { elk: 2 } })).odds * 100;
  assert.ok(Math.abs(chance - row.oddsPct) < 0.6);
  const hunter = { ...tools.pack.makeHunter(1), name: 'Pat', selected: true, points: { elk: '2' } };
  assert.ok(Math.abs(tools.drawOdds({ code: '210C1', hunters: [hunter] }).firstChance - row.oddsPct) < 0.6);
});

test('Seed Calculator: sheep and goat tags are all random, and no hunt\'s pools hold more tags than the hunt', () => {
  let random = 0;
  for (const h of tools.HUNTS) {
    const { result: r } = tools.seed({ code: h.huntNumber, pointsAppliedWith: '5' });
    if (r.incomplete) continue;
    assert.ok(r.pointTags + r.randomTags <= r.totalTags, `${h.huntNumber}: ${r.pointTags} + ${r.randomTags} of ${r.totalTags}`);
    if (!/Sheep|Goat/.test(h.species)) continue;
    random++;
    assert.equal(r.randomTags, r.totalTags);
    assert.equal(r.preference, null);
    if (r.randomPool) assert.ok(Math.abs(r.randomPool.baseOdds - (100 * r.totalTags) / r.applicants) < 1e-9);
  }
  assert.ok(random > 20, `${random} random hunts`);
});

test('season text becomes real calendar days, with gaps left out', () => {
  const days = (t) => seasonDays(seasonWindows(t, 2027));
  assert.equal(days('Aug. 28 - Sep. 26'), 30);
  assert.equal(days('Dec. 1 - Jan. 31, 2028'), 62);
  assert.equal(days('Dec. 1 - Feb. 29, 2028'), 91);
  assert.equal(days('Nov. 6-7, 13-14, 20-21, 27-28'), 8);
  assert.equal(days('Archery: Aug 30 - Sep 30; Any Weapon: Oct 10 - Oct 31'), 54);
  assert.deepEqual(seasonWindows('See ODFW regulations', 2027), []);
  assert.equal(latestSeasonYear(['Aug. 1 - Aug. 5', 'Jan. 1 - Mar. 31, 2028']), 2027);
  const o = (a, b) => overlapDays(seasonWindows(a, 2027), seasonWindows(b, 2027));
  assert.equal(o('Nov. 6-7, 13-14, 20-21, 27-28', 'Nov. 8 - Nov. 12'), 0, 'between two weekends');
  assert.equal(o('Dec. 1 - Mar. 31, 2028', 'Jan. 1 - Jan. 31, 2028'), 31);
  assert.equal(o('Apr. 1 - May 31', 'Dec. 1 - Mar. 31, 2028'), 0);
});

test('Overlapping Hunt Pressure: every row really overlaps, never by more days than either season', () => {
  const year = latestSeasonYear(tools.HUNTS.map((h) => h.seasonDatesText));
  const len = (h) => seasonDays(seasonWindows(h.seasonDatesText, year));
  let rows = 0;
  for (const h of tools.HUNTS) for (const r of tools.overlapPressure({ code: h.huntNumber }).rows) {
    rows++;
    assert.ok(r.overlapDays > 0 && r.overlapDays <= Math.min(len(h), len(r.hunt)), `${h.huntNumber} / ${r.hunt.huntNumber}: ${r.overlapDays}`);
  }
  assert.ok(rows > 1000, `${rows} rows`);
});

for (const [state, list, engine, ages] of [['oregon', OR, oregon, [12, 17]], ['idaho', ID, idaho, [9, 17]]]) {
  test(`${state}: youth-only hunts are suggested only to a hunter of youth age, or as the hunter's own goal`, () => {
    const pickYouth = (age, goals = {}) => engine.recommend(list, { residency: 'resident', points: {}, ...(age === null ? {} : { age }) }, goals).choices.filter((c) => isYouthHunt(byId.get(c.huntId)));
    const species = [...new Set(list.map((h) => h.species))];
    for (const sp of species) for (const age of [null, 40, ages[1] + 1, ages[0] - 1]) assert.deepEqual(pickYouth(age, { species: [sp], longShots: 3 }), [], `${sp}, age ${age}`);
    assert.ok(species.some((sp) => pickYouth(14, { species: [sp], longShots: 3 }).length), 'a 14-year-old still sees them');
    const goal = list.find(isYouthHunt);
    if (state === 'idaho') assert.equal(pickYouth(40, { targetHuntIds: [goal.id] })[0].huntId, goal.id);
    assert.ok(engine.recommend(list, { residency: 'resident', points: {} }, {}).notes.some((n) => /Add an age/.test(n)));
  });
}

test('Oregon sheep and goat: a random application, no points to build', () => {
  const plan = buildMultiStatePlan([{ id: 'a', name: 'Pat', residency: { oregon: 'resident' }, age: 40 }], { oregon: OR }, { species: ['Bighorn Sheep'] }, 2027, 5);
  for (const y of plan.hunters[0].years) {
    assert.ok(y.applications.length);
    for (const a of y.applications) { assert.equal(a.species, 'Bighorn Sheep'); assert.equal(a.action, 'random'); assert.equal(a.points, undefined); }
  }
  const all = oregon.recommend(OR, adult(), {});
  assert.ok(!all.choices.some((c) => /Sheep|Goat/.test(byId.get(c.huntId).species)), 'not added unless picked');
});

test('Idaho: moose, sheep or goat is never planned beside a hunt IDFG does not allow with it', () => {
  const ONE = /Moose|Sheep|Goat/;
  const goals = [{}, { preferLongShot: true, longShots: 3 }, { longShots: 5 }, ...ID.filter((h) => ONE.test(h.species)).slice(0, 20).map((h) => ({ targetHuntIds: [h.id], longShots: 3 }))];
  let seen = 0;
  for (const residency of ['resident', 'nonresident']) for (const g of goals) {
    const picks = idaho.recommend(ID, { residency, age: 40 }, g).choices.map((c) => byId.get(c.huntId));
    picks.forEach((a, i) => picks.slice(i + 1).forEach((b) => assert.ok(idaho.canApplyForBoth(a, b), `${a.huntCode} ${a.species} with ${b.huntCode} ${b.species}`)));
    if (picks.some((h) => ONE.test(h.species))) seen++;
  }
  assert.ok(seen > 20);
  const bear = ID.find((h) => h.species === 'Black Bear' && h.drawType === 'random');
  const moose = ID.find((h) => h.species === 'Moose');
  const deer = ID.find((h) => h.species === 'Deer' && !h.details.isExtraTagHunt && !/unlimited/i.test(String(h.details.tagsAuthorized2026)));
  assert.equal(idaho.canApplyForBoth(moose, bear), true);
  assert.equal(idaho.canApplyForBoth(moose, deer), false);
});
