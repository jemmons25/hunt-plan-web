// Faults found by the ten-agent check of 2026-12-28, on the real data where the data is in the repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getAdapter } from '../engine/index.js';
import { loadHunts } from '../src/data.mjs';
import { createTools } from '../engine/tools/index.js';
import { binomialCdfAtMost } from '../engine/tools/oregon-pack.js';
import { buildMultiStatePlan } from '../engine/plan.js';
import { isYouthHunt } from '../engine/common.js';

const OR = loadHunts('oregon');
const ID = loadHunts('idaho');
const or = getAdapter('oregon');
const id = getAdapter('idaho');
const by = (list) => new Map(list.map((h) => [h.id, h]));
const code = (c) => OR.find((h) => h.huntCode === c);

test('Oregon pronghorn and antlerless deer: a level with a 2026 result shows it, never the whole hunt’s average', () => {
  let checked = 0;
  for (const h of OR.filter((x) => /Pronghorn|Antlerless Deer/.test(x.species))) {
    const p = h.details.projected2027ByResidency || {};
    if (!p.Resident || p.Resident.pointBased !== false || !p.All || !(p.All.oddsByPoint2026 || []).length) continue;
    const table = or.oddsTable(h);
    const above = p.All.fiftyPercentPointLevel || p.All.targetPointLevel;
    for (const r of p.All.oddsByPoint2026.filter((x) => x.applicants > 0 && above && x.points >= above.points)) {
      const got = parseFloat(table.Resident[r.points]);
      assert.ok(Math.abs(got - r.oddsPct) <= 0.51, `${h.huntCode} at ${r.points}: ${table.Resident[r.points]}, ODFW ${r.oddsPct}%`);
      checked++;
    }
  }
  assert.ok(checked > 200, `${checked} levels`);
  assert.equal(or.oddsTable(code('435')).Resident[17], '100%');
  assert.match(or.appRules.planningOddsForResidency(code('435').details, 17, 'Resident').detail, /all applicants together/);
});

test('Tools: those hunts have a point pool, and a hunt with no draw level gives no draw year', () => {
  const t = createTools('oregon', OR.map((h) => h.details));
  assert.ok(!t.seed({ code: '435', pointsAppliedWith: '16' }).result.allRandom);
  assert.ok(t.seed({ code: '946A' }).result.allRandom);
  for (const c of ['946A', '473']) {
    const r = t.targetHunt({ target: { huntNumber: c, selectedHunters: ['Hunter 1'] }, hunters: [{ name: 'Hunter 1', selected: true, points: {} }] });
    assert.notEqual(r.calc.yearsToDraw, 0, c);
    assert.notEqual(r.calc.status, 'In Range', c);
  }
});

test('the seed chance does not fall to 0% in a large pool', () => {
  assert.ok(binomialCdfAtMost(3000, 0.5, 1600) > 0.99);
  assert.ok(binomialCdfAtMost(3000, 0.5, 1400) < 0.01);
  assert.ok(Math.abs(binomialCdfAtMost(10, 0.3, 3) - 0.6496107184) < 1e-9);
});

test('Oregon plan: the second choice is the same species, open to the hunter, and has leftover tags', () => {
  const B = by(OR);
  let seconds = 0;
  for (const residency of ['resident', 'nonresident']) for (const species of ['Buck Deer', 'Elk', 'Pronghorn', 'Antlerless Deer', null]) for (const n of [0, 3, 8, 15, 25]) {
    const hunter = { residency, age: 40, points: Object.fromEntries(['buckDeer', 'elk', 'pronghorn', 'antlerlessDeer', 'springBear'].map((k) => [k, n])) };
    const c = or.recommend(OR, hunter, species ? { species: [species] } : {}).choices;
    const first = c.find((x) => x.role === 'first');
    const second = c.find((x) => x.role === 'second');
    for (const x of c) assert.ok(!isYouthHunt(B.get(x.huntId)), `${x.huntId} is a youth hunt`);
    if (!second) continue;
    seconds++;
    assert.equal(B.get(second.huntId).species, B.get(first.huntId).species);
    assert.ok(or.secondChoicePct(B.get(second.huntId)) >= 50);
  }
  assert.ok(seconds > 10, `${seconds} second choices`);
  assert.ok(isYouthHunt(code('212T3')) && isYouthHunt(code('623T3')));
});

test('Idaho plan: one application per species', () => {
  const B = by(ID);
  for (const residency of ['resident', 'nonresident']) for (const species of ['Elk', 'Deer', 'Pronghorn', null]) for (const g of [{}, { preferLongShot: true }, { longShots: 4 }]) {
    const c = id.recommend(ID, { residency, age: 40 }, { ...g, ...(species ? { species: [species] } : {}) }).choices;
    const regular = (x) => { const h = B.get(x.huntId); return !h.details.isExtraTagHunt && !/unlimited/i.test(String(h.details.tagsAuthorized2026)) && !/Bear|Wolf|Turkey/.test(h.species); };
    const apps = c.filter((x) => x.role !== 'second' && regular(x)).map((x) => B.get(x.huntId).species);
    assert.equal(new Set(apps).size, apps.length, `two applications: ${apps}`);
    const second = c.find((x) => x.role === 'second');
    if (second) { assert.equal(B.get(second.huntId).species, B.get(c[0].huntId).species); assert.ok((id.secondChoicePct(B.get(second.huntId)) ?? 100) >= 50); }
  }
});

test('Five-Year Plan: a second choice carries its own chance, not the first-choice odds', () => {
  const plan = buildMultiStatePlan([{ id: 'a', residency: 'resident', homeState: 'oregon', age: 40, points: { oregon: { buckDeer: 12 } } }], { oregon: OR }, { species: ['Buck Deer'] }, 2027, 3);
  const B = by(OR);
  const rows = plan.hunters[0].years.flatMap((y) => y.applications).filter((a) => a.choice === 'second');
  assert.ok(rows.length);
  for (const r of rows) assert.equal(r.odds, or.secondChoicePct(B.get(r.huntId)) / 100);
});

/* ------------------------------------------------- search, dates and people -- */

test('search: a "not" it can’t follow is said, never read as its opposite', async () => {
  const { parseQuery } = await import('../public/js/search-core.js');
  const p = (q) => parseQuery(q, { today: '2026-12-28' });
  const none = p('elk not in october colorado');
  assert.deepEqual([none.f.months, none.f.states, none.f.species], [[], ['colorado'], 'elk']);
  assert.match(none.notes.join(' '), /can’t leave out “not in october”/);
  assert.equal(p('bull elk not in unit 61 colorado').f.unit, '');
  assert.equal(p('elk no cows').f.bag, '');
  assert.equal(p('elk not nonresident').f.res, '');
  assert.equal(p('not bull elk').f.species, 'elk');
});

test('search: units before months, points before the animal, and id beside another state', async () => {
  const { parseQuery } = await import('../public/js/search-core.js');
  const p = (q) => parseQuery(q, { today: '2026-12-28' }).f;
  assert.deepEqual([p('elk idaho unit 10 october').unit, p('elk idaho unit 10 october').months], ['10', [10]]);
  assert.deepEqual([p('5 pts elk colorado').pts, p('5 pts elk colorado').unit], ['5', '']);
  assert.equal(p('at least 5 points deer').pts, '5');
  assert.deepEqual(p('elk in ut or id').states.sort(), ['idaho', 'utah']);
  assert.deepEqual(p('id or mt elk').states.sort(), ['idaho', 'montana']);
  assert.equal(p('wyoming elk type 6').unit, '');
});

test('a deadline is over at the agency’s printed closing time, not at midnight', async () => {
  const { closedAt, pick } = await import('../public/js/deadlines-core.js');
  const at = (t) => new Date(t);
  assert.equal(closedAt('utah', '2026-12-29', '11 p.m. MDT', at('2026-12-30T05:59:00Z')), false);
  assert.equal(closedAt('utah', '2026-12-29', '11 p.m. MDT', at('2026-12-30T06:30:00Z')), true);
  assert.equal(closedAt('utah', '2026-12-29', '11 p.m. (no time zone printed)', at('2026-12-31T06:30:00Z')), false, 'no zone, no guess');
  const w = [{ s: 'utah', n: 'Utah', k: 'draw', c: '2026-12-29', ct: '11 p.m. MDT' }];
  assert.equal(pick('closing', w, () => '2026-12-29', at('2026-12-30T06:30:00Z')).length, 0);
  assert.equal(pick('closing', w, () => '2026-12-29').length, 1);
});

test('Oregon’s two deadlines come from ODFW’s booklet table', async () => {
  const { oregonWindows } = await import('../src/deadlines-pages.mjs');
  assert.deepEqual(oregonWindows('').map((w) => [w.c, w.x]), [['2027-02-10', '2027-02-20'], ['2027-05-15', '2027-06-12']]);
});

test('Oregon keeps points per hunt series, and a party can’t be larger than the tags', async () => {
  const { memberPoints, partyResult } = await import('../public/js/people.js');
  const matches = (a, b) => a.includes('deer') && b.includes('deer');
  const h = { id: 'a', name: 'Joe', home_state: 'OR', points: { OR: { 'OR-PREF': { 'buck deer': 7 } } } };
  const refs = [['OR-PREF', 'antlerless deer'], ['OR-PREF', 'deer'], ['OR-PREF', null]];
  assert.equal(memberPoints(h, 'OR', refs, matches), null);
  assert.equal(memberPoints(h, 'OR', [['OR-PREF', 'Buck Deer']], matches), 7);
  const E = { speciesMatches: (a, b) => a === b, partyLimit: () => null, partyPoints: () => ({ points: 5 }) };
  const four = [1, 2, 3, 4].map((i) => ({ id: `${i}`, name: `P${i}`, home_state: 'AZ', points: { AZ: { 'AZ-BONUS': { elk: 5 } } } }));
  const az = { st: 'AZ', agency: 'AZGFD', systems: [{ system_id: 'AZ-BONUS', kind: 'bonus', species: ['elk'], res: 'both', rule: { method: 'average_rounded', all_or_none: true } }] };
  const ask = (tags) => partyResult(az, four, { system: 'AZ-BONUS', species: 'elk', refs: [['AZ-BONUS', 'elk']], tags }, E);
  assert.match(ask(2).reason, /2 tags/);
  assert.equal(ask(4).ok, true);
  const or = { st: 'OR', agency: 'ODFW', systems: [{ system_id: 'OR-NO-PARTY', kind: 'none', no_parties: true, species: ['bighorn sheep', 'rocky mountain goat'], res: 'both', rule: { method: 'not allowed' } }] };
  assert.equal(partyResult(or, four, { system: null, species: 'Bighorn Sheep', refs: [], tags: 5 }, E).ok, false);
});

test('signing in: people entered before are offered, and an empty account gets them', async () => {
  const { BACKUP, createStore } = await import('../public/js/my-hunter.js');
  const prof = (id, name, home) => ({ format: 'WHP-PROFILE', version: 1, hunters: [{ id, name, home_state: home, points: {} }] });
  const run = async (local, western) => {
    const kept = { hp_western_profile: local ? JSON.stringify(local) : null };
    const sent = [];
    const store = createStore({ get: (k) => kept[k] ?? null, set: (k, v) => { kept[k] = v; return true; }, blank: () => prof('n', 'Me', null), account: { load: async () => ({ ok: true, western }), save: async (b) => { sent.push(b); return { ok: true }; } } });
    return { r: await store.connect(), kept, sent };
  };
  const both = await run(prof('x', 'Ana', 'OR'), prof('y', 'Joe', 'ID'));
  assert.deepEqual(both.r.others.map((h) => h.name), ['Ana']);
  assert.match(both.kept[BACKUP], /Ana/);
  assert.match(both.kept.hp_western_profile, /Ana/, 'left alone until the hunter answers');
  assert.equal((await run(prof('x', 'Ana', 'OR'), null)).sent.length, 1);
  assert.match((await run(null, prof('y', 'Joe', 'ID'))).kept.hp_western_profile, /Joe/);
});

test('a note about our own reading of a rule never shows in a plan', async () => {
  const { plainText } = await import('../public/js/plain-text.js');
  assert.equal(plainText("None printed (over-the-counter sale). [none printed (HuntPlan's reading)] Utah's text: R657-62-8(2)(a)."), "None printed (over-the-counter sale). Utah's text: R657-62-8(2)(a).");
});
