// The state draw rules (engine/draw-rules/<slug>.js), checked against the agencies' own printed examples.
// Run: node --test tests/draw-rules.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAW_RULE_SLUGS, loadDrawRules } from '../engine/draw-rules/index.js';
import { LIVE_STATES } from '../src/states.mjs';
import { partyPoints as enginePartyPoints } from '../engine/western/plan.js';
import { westernState } from '../src/western-data.mjs';

const R = Object.fromEntries(await Promise.all(DRAW_RULE_SLUGS.map(async (s) => [s, await loadDrawRules(s)])));
const r = (points) => ({ points, residency: 'R' });
const nr = (points) => ({ points, residency: 'NR' });

test('one module per live state, with the same exports', () => {
  assert.deepEqual([...DRAW_RULE_SLUGS].sort(), LIVE_STATES.map((s) => s.slug).sort());
  for (const s of DRAW_RULE_SLUGS) for (const k of ['partyPoints', 'entries', 'split', 'eligibility']) assert.equal(typeof R[s][k], 'function', `${s}.${k}`);
});

test('Oregon: ODFW’s own rounding example', () => {
  // "Average party preference points will be rounded up from .51 and rounded down from .50 to the next whole number
  // (example: 3.51 to 4; 3.50 to 3)." myodfw.com, How to check (and earn) preference points
  const o = R.oregon;
  assert.equal(o.partyPoints([4, 3]).points, 3); // 3.50
  assert.equal(o.partyPoints([...Array(51).fill(4), ...Array(49).fill(3)]).points, 4); // 3.51
  assert.equal(o.partyPoints([4, 4, 3]).points, 4); // 3.67
  assert.equal(o.partyPoints([0]).points, 0);
  assert.equal(o.partyPoints([30, 0, 0]).points, 10);
  // "Most tags (75 percent) are awarded based on preference points."
  assert.deepEqual(o.split(100), { pointExact: 75, randomExact: 25, pointTags: 75, randomTags: 25 });
  assert.equal(o.split(30).pointExact, 22.5);
  assert.equal(o.split(30).pointTags, null, 'no rounding rule is published, so none is made up');
  // Premium: "No preference point advantage."; "No party or group hunts"
  assert.equal(o.split(1, { premium: true }).randomTags, 1);
  assert.equal(o.eligibility([1, 2], { premium: true }).ok, false);
  assert.equal(o.eligibility([1, 2, 3], { tagsLeft: 2 }).ok, false);
  // "only applicants with preference points are drawn in that phase"
  assert.deepEqual(o.phases(0), ['random']);
});

test('Nevada: NDOW’s 10-point example and the squared formula', () => {
  // "if an applicant has 10 bonus points for antlered elk, you square 10 to get 100 and add 1 (applicant with zero
  // bonus points is assigned 1 random number) for a total of 101 random numbers"
  const n = R.nevada;
  assert.equal(n.entries(10), 101);
  assert.equal(n.entries(0), 1);
  assert.equal(n.entries(30), 901);
  assert.equal(n.partyPoints([5, 5, 3]).points, 4); // 4.33, "rounded to the nearest whole number"
  assert.deepEqual(n.partyPoints([5, 2]).either, [3, 4], 'NDOW doesn’t say which way a half goes');
  assert.equal(n.partyPoints([5, 2]).points, null);
  // "If a party of 4 has a low enough draw number to receive a tag but the remaining quota is 2, the collective party
  // will be unsuccessful in the draw."
  assert.equal(n.eligibility([1, 1, 1, 1], { quota: { R: 2, NR: 0 } }).ok, false);
  // "If a party of 4 has a low enough draw number and enough resident quota to draw a tag but 2 members are
  // non-resident with a remaining non-resident quota of 1, the party will be unsuccessful in the draw."
  assert.equal(n.eligibility([r(1), r(1), nr(1), nr(1)], { quota: { R: 9, NR: 1 } }).ok, false);
  assert.equal(n.eligibility([r(1), r(1), nr(1), nr(1)], { quota: { R: 2, NR: 2 } }).ok, true);
  assert.equal(n.eligibility([r(1), nr(1)], { species: 'antlerless elk' }).ok, false);
  assert.equal(n.eligibility([1, 1], { species: 'antlered elk' }).ok, false);
});

test('Montana: FWP’s three printed examples', () => {
  const m = R.montana;
  // "if you have 10 bonus points, you get 101 “raffle tickets” for the drawing … (10 x 10) + 1."
  assert.equal(m.entries(10), 101);
  // "if you have 3 existing bonus points those points will be squared and added to your original application, giving
  // you a total of 10 chances in the drawing"
  assert.equal(m.entries(3), 10);
  // "if you have accumulated 3 bonus points from prior years and purchase one when you apply this year, you'll have
  // 17 total chances in the drawing"
  assert.equal(m.entries(m.pointsUsed(3, true)), 17);
  // "If you do not purchase a bonus point with your application … you’ll have one chance in the drawing."
  assert.equal(m.entries(m.pointsUsed(20, false)), 1);
  assert.equal(m.partyPoints([6, 2, 3]).points, 4);
  assert.deepEqual(m.partyPoints([2, 3]).either, [2, 3]);
  // "rounded to the third decimal point"
  assert.equal(m.partyPoints([3, 2, 2], { kind: 'preference' }).points, 2.333);
  assert.equal(m.partyPoints([3, 3, 2], { kind: 'preference' }).points, 2.667);
  // "a group of 2-5 persons"
  assert.equal(m.eligibility([1, 1, 1, 1, 1]).ok, true);
  assert.equal(m.eligibility([1, 1, 1, 1, 1, 1]).ok, false);
  // "in a hunting district with 100 permits, nonresidents can only draw 10 of those permits"
  assert.equal(m.nonresidentCeiling(100).whole, 10);
  assert.equal(m.nonresidentCeiling(45).whole, null);
  assert.deepEqual([m.split(17000).pointTags, m.split(17000).randomTags], [12750, 4250]);
});

test('Utah: DWR’s 7 + 2 group example', () => {
  // "one member has seven bonus points and the other member has two. Their points will be averaged, 4.5, and then
  // rounded down to four."
  const u = R.utah;
  assert.equal(u.partyPoints([7, 2]).points, 4);
  assert.equal(u.partyPoints([3, 3, 3, 2]).points, 2);
  // "a random drawing number for your current application and a random drawing number for every bonus point you have"
  assert.equal(u.entries(0), 1);
  assert.equal(u.entries(4), 5);
  assert.equal(u.entries(30), 31);
  assert.deepEqual(u.split(20), { reservedExact: 10, reservedTags: 10, randomTags: 10 });
  assert.equal(u.split(7).reservedTags, null);
  assert.equal(u.eligibility([1, 1, 1, 1, 1]).ok, false);
  assert.equal(u.eligibility([1, 1], { hunt: 'once-in-a-lifetime' }).ok, false);
  // "one resident and two nonresidents. If there is only one nonresident permit available, your group can't draw"
  assert.equal(u.eligibility([r(1), nr(1), nr(1)], { quota: { R: 5, NR: 1 } }).ok, false);
});

test('Arizona: .5 goes up, one number per point plus one, 20 percent at most', () => {
  const a = R.arizona;
  // "average number of bonus points is equal to or greater than .5, the total will be rounded to the next higher number."
  assert.equal(a.partyPoints([7, 4]).points, 6);
  assert.equal(a.partyPoints([7, 4, 4]).points, 5);
  assert.equal(a.partyPoints([1, 0, 0]).points, 0);
  assert.equal(a.entries(0), 1);
  assert.equal(a.entries(25), 26);
  assert.equal(a.split(100).bonusTags, 20);
  assert.equal(a.split(9).bonusTags, 1, '1.8: never more than 20 percent');
  assert.equal(a.split(5).bonusTags, 1);
  // "reserve one hunt permit-tag for any hunt number with fewer than five, but more than one"
  for (const n of [2, 3, 4]) assert.equal(a.split(n).bonusTags, 1);
  assert.equal(a.split(1).bonusTags, 0);
  // "no more than 10%, rounded down"; "10 or fewer … no more than one"; "only one … only be available to a resident"
  assert.equal(a.nonresidentCeiling(59), 5);
  assert.equal(a.nonresidentCeiling(4), 1);
  assert.equal(a.nonresidentCeiling(1), 0);
  assert.equal(a.nonresidentCeiling(9, 'antlerless deer'), 0);
  assert.equal(a.eligibility([1, 1, 1, 1, 1]).ok, false);
  assert.equal(a.eligibility([r(1), nr(1)]).ok, true);
});

test('California: CDFW’s own printed splits, and an average that is never rounded', () => {
  const c = R.california;
  // Digest and 2026 drawing tables: hunt, quota, points part, random part (public quota columns).
  for (const [kind, hunt, quota, pts, random] of [
    ['deer', 'X3B', 499, 450, 49], ['deer', 'X2', 189, 171, 18], ['deer', 'M9', 15, 14, 1], ['deer', 'C', 8150, 7335, 815],
    ['apprentice', 'J9', 5, 3, 2], ['apprentice', 'J16', 75, 38, 37],
    ['elk', '376', 10, 8, 2], ['elk', '740', 35, 27, 8],
  ]) {
    const s = c.split(quota, kind);
    assert.deepEqual([s.pointTags, s.randomTags], [pts, random], hunt);
  }
  // "For zones or hunts with quotas less than ten (10) tags, one (1) tag shall be awarded using a Draw-by-Choice drawing."
  assert.equal(c.split(9, 'deer').randomTags, 1);
  // "quotas of one (1)", "two (2)", "three (3)"
  assert.deepEqual([1, 2, 3].map((n) => c.split(n, 'elk').pointTags), [0, 1, 2]);
  // "Point averages shall not be rounded." The Digest prints an X2 party at 8.6667.
  assert.equal(c.partyPoints([10, 8, 8]).points.toFixed(4), '8.6667');
  assert.equal(c.eligibility(Array(6).fill(nr(1)), { species: 'deer' }).ok, true);
  assert.equal(c.eligibility(Array(7).fill(r(1)), { species: 'deer' }).ok, false);
  assert.equal(c.eligibility([r(1), nr(1)], { species: 'deer' }).ok, true);
  assert.equal(c.eligibility([r(1), nr(1)], { species: 'elk' }).ok, false);
  assert.equal(c.eligibility([r(1), r(1)], { species: 'sheep' }).ok, false);
  assert.equal(c.eligibility([1, 1], { tagsLeft: 1 }).ok, false);
});

test('Colorado: lowest member, weighted division, hybrid ceiling', () => {
  const c = R.colorado;
  // "Group application priority is based on the member with the fewest points."
  assert.equal(c.partyPoints([12, 3]).points, 3);
  assert.equal(c.partyPoints([12, 0]).points, 0);
  // "Individuals with three preference points and no weighted preference will have their application number divided by one."
  assert.equal(c.weightedNumber(600000, 0), 600000);
  assert.equal(c.weightedNumber(600000, 4), 120000);
  assert.deepEqual(c.afterMiss({ preference: 2, weighted: 0 }), { preference: 3, weighted: 0 });
  assert.deepEqual(c.afterMiss({ preference: 3, weighted: 0 }), { preference: 3, weighted: 1 });
  // "up to 20 percent of the available licenses"
  assert.equal(c.split(4, { hybrid: true }).hybridMax, 0);
  assert.equal(c.split(11, { hybrid: true }).hybridMax, 2);
  assert.equal(c.split(40).hybridMax, 0);
  assert.equal(c.nonresidentCeiling(100, 6).exact, 20);
  assert.equal(c.nonresidentCeiling(100, 5).exact, 25);
  assert.equal(c.eligibility([5], { hybrid: true }).ok, true);
  assert.equal(c.eligibility([4], { hybrid: true }).ok, false);
  assert.equal(c.eligibility([9, 9], { hybrid: true }).ok, false);
  assert.equal(c.eligibility([r(1), nr(1)], { species: 'mountain goat' }).ok, false);
  assert.equal(c.eligibility([r(1), nr(1)], { species: 'elk' }).ok, true);
  assert.equal(c.eligibility([1, 1], { species: 'moose' }).ok, false);
});

test('Wyoming: four decimals, 75/25, and a party that goes over the quota', () => {
  const w = R.wyoming;
  // "averaged and rounded out to four (4) decimal places"
  assert.equal(w.partyPoints([8, 5, 0]).points, 4.3333);
  assert.equal(w.partyPoints([1, 1, 0]).points, 0.6667);
  assert.deepEqual([w.split(40).pointTags, w.split(40).randomTags], [30, 10]);
  assert.equal(w.split(3).pointTags, null);
  const n = w.nonresidentSteps(500, 'deer');
  assert.deepEqual([n.share, n.special, n.regular], [100, 40, 60]);
  assert.equal(w.nonresidentSteps(1000, 'elk').share, 160);
  // "if there was only one license remaining on the quota and your party of three was selected, the quota would simply
  // be exceeded by two and all would receive licenses."
  assert.equal(w.overQuota(1, 3), 2);
  assert.equal(w.overQuota(5, 3), 0);
  assert.equal(w.eligibility(Array(7).fill(1)).ok, false);
  assert.equal(w.eligibility([r(1), nr(1)]).ok, false);
  assert.equal(w.eligibility([r(1), nr(1)], { draw: 'leftover' }).ok, true);
  assert.equal(w.eligibility([nr(1), nr(1)], { special: [true, false] }).ok, false);
  assert.equal(w.eligibility([1, 1], { species: 'moose' }).ok, false);
});

test('Washington: average only; the weighting is not published', () => {
  const w = R.washington;
  assert.equal(w.partyPoints([9, 4]).points, 6.5);
  assert.equal(w.partyPoints([9, 4]).roundingPublished, false);
  assert.equal(w.entries(9), null);
  // "If the number of permits available in a hunt category is less than the maximum group size, then the maximum group
  // size is equal to the number of permits."
  assert.equal(w.largestGroup('elk', 5), 5);
  assert.equal(w.largestGroup('elk', 50), 8);
  assert.equal(w.eligibility(Array(6).fill(1), { species: 'elk', permits: 5 }).ok, false);
  assert.equal(w.eligibility([1, 1, 1], { species: 'moose', permits: 50 }).ok, false);
});

test('Idaho: nonresident ceiling and groups', () => {
  const i = R.idaho;
  // "In controlled hunts with 19 or fewer tags, no more than one nonresident tag may be issued. In controlled hunts with
  // more than 19 tags … no more than 10 percent"
  assert.deepEqual([1, 19, 20, 29, 30].map(i.nonresidentCeiling), [1, 1, 2, 2, 3]);
  assert.equal(i.partyPoints([5]).points, null);
  assert.equal(i.eligibility([r(0), nr(0), nr(0)], { tags: 25 }).ok, true);
  assert.equal(i.eligibility([r(0), nr(0), nr(0)], { tags: 19 }).ok, false);
  assert.equal(i.eligibility([r(0), nr(0)], { tags: 25, nonresidentDrawn: 2 }).ok, false);
  assert.equal(i.eligibility(Array(5).fill(r(0))).ok, false);
  assert.equal(i.eligibility(Array(3).fill(r(0)), { kind: 'pair' }).ok, false);
  assert.equal(i.eligibility(Array(3).fill(r(0)), { tags: 2 }).ok, false);
});

test('Alaska: six applications, a party of two, the extra permit, guides', () => {
  const a = R.alaska;
  // "if you exceed six, all applications for that species will be rejected"
  assert.deepEqual([0, 1, 6, 7].map(a.entries), [0, 1, 6, 0]);
  assert.deepEqual(a.lastPermitToParty(10), { issued: 11, known: true });
  assert.equal(a.lastPermitToParty(9).known, false);
  assert.equal(a.eligibility([0, 0, 0]).ok, false);
  assert.equal(a.eligibility([r(0), nr(0)], { huntOpenTo: 'R' }).ok, false);
  assert.equal(a.guideNeeded({ residency: 'NR', species: 'Dall sheep' }), true);
  assert.equal(a.guideNeeded({ residency: 'NR', species: 'Dall sheep', relative: true }), false);
  assert.equal(a.guideNeeded({ residency: 'NR', species: 'moose' }), false);
  assert.equal(a.guideNeeded({ residency: 'NR', citizen: false, species: 'moose', relative: true }), true);
});

test('New Mexico: 84 / 10 / 6, the law’s rounding, and the four-nonresident example', () => {
  const n = R['new-mexico'];
  assert.deepEqual(n.split(50).exact, { resident: 42, outfitter: 5, nonresident: 3 });
  // "five-tenths or greater … rounded up"; "less than five-tenths … rounded down"
  assert.equal(n.statuteRound(5, 10), 1);
  assert.equal(n.statuteRound(8, 6), 0);
  assert.equal(n.split(15).addsUp, false); // 13 + 2 + 1 = 16
  assert.equal(n.split(100).addsUp, true);
  // "if there are four unguided nonresident applicants, but only three licenses/permits remaining to fill the 6% quota"
  assert.equal(n.eligibility(Array(4).fill(nr(0)), { left: { resident: 9, outfitter: 9, nonresident: 3 } }).ok, false);
  assert.equal(n.eligibility([r(0), nr(0)], { left: { resident: 9, nonresident: 1 } }).ok, true);
  assert.equal(n.eligibility([r(0), nr(0)], { residentOnly: true }).ok, false);
  assert.equal(n.eligibility([0, 0, 0], { species: 'oryx' }).ok, false);
  assert.equal(n.eligibility([0, 0], { species: 'bighorn sheep' }).ok, false);
});

test('bad input is refused, never guessed', () => {
  for (const s of ['oregon', 'arizona', 'california', 'colorado', 'montana', 'nevada', 'utah', 'washington', 'wyoming']) {
    for (const bad of [[-1], [1.5], ['4'], [NaN], [null], []]) assert.throws(() => R[s].partyPoints(bad), RangeError, `${s} ${String(bad)}`);
    assert.throws(() => R[s].split(-1), RangeError, s);
  }
});

test('every calculator answers with its starting values and says no odds', () => {
  for (const s of DRAW_RULE_SLUGS) {
    assert.ok(R[s].calculators.length, s);
    for (const c of R[s].calculators) {
      const v = Object.fromEntries(c.fields.map((f) => [f.key, f.type === 'members' ? f.start.map(r) : f.start]));
      const out = c.run(v);
      assert.ok(out.big && out.bigLabel && out.steps.length >= 2, `${s} ${c.id}`);
      assert.doesNotMatch(JSON.stringify(out), /undefined|NaN|\bodds\b|% chance/i, `${s} ${c.id}`);
      for (const f of c.fields) assert.ok(f.label && f.key && f.start !== undefined, `${s} ${c.id} ${f.key}`);
    }
  }
});

// The planner's own party arithmetic (engine/western/plan.js partyPoints on planner.json) against these modules.
const cached = westernState('nevada') && westernState('nevada').plannerPublic;
test('the planner agrees on party points wherever the rule is fully published', { skip: cached ? false : 'western cache missing' }, () => {
  const sys = (slug, id) => westernState(slug).plannerPublic.point_systems.find((p) => p.system_id === id);
  const groups = [[0, 0], [7, 2], [7, 4], [10, 8, 8], [1, 0, 0], [12, 3], [25, 24, 1]];
  for (const [slug, id] of [['arizona', 'AZ-BONUS'], ['utah', 'UT-BONUS-LE-ELK'], ['utah', 'UT-PREF-GENERAL-DEER'], ['colorado', 'CO-PREF-DEER-ELK-PRONGHORN-BEAR'], ['wyoming', 'WY-PREF-NR-ELK-DEER-ANTELOPE'], ['california', 'CA-PREF-DEER-PREMIUM']]) {
    const s = sys(slug, id);
    assert.ok(s, id);
    for (const g of groups) assert.ok(Math.abs(enginePartyPoints(s, g).points - R[slug].partyPoints(g).points) < 1e-5, `${id} ${g}`);
  }
});
