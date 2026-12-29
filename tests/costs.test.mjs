// The fee engine (public/js/costs.js, src/costs-data.mjs) on each state's real fee list and hunts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { COST_STATES, costsDoc, emitCosts, listDoc, loadFees } from '../src/costs-data.mjs';
import { annualBudget, costForHunt, dollars, feeLines, feeTiming, huntCost, oncePerYear, pickCosts, validateFees } from '../public/js/costs.js';
import { costCard, shortTotal } from '../public/js/cost-view.js';
import { evaluateHunt } from '../engine/western/index.js';
import { joinBundle } from '../engine/western/adapter.js';
import { hasTagPrice, readyBundle } from '../public/js/western-plan-lib.js';

const cache = new URL('../.cache/western-planner/', import.meta.url);
const skip = existsSync(new URL('montana/meta.json', cache)) ? false : 'no planner cache (scripts/sync-western-planner.mjs)';
const cost = (slug, code, residency, more = {}) => costForHunt(costsDoc(slug), code, { residency, ...more });
// NMDOW prints nine nonresident elk prices and none names this hunt.
const UNTIED = ['new-mexico', 'elk-12-b1-apre-6-pub'];
const parts = (c) => c.lines.map((l) => l.amount);

// slug, hunt, residency, total, licenses and fees to apply
const REAL = [
  ['montana', '100-general-elk-1', 'NR', 1177, 1177], // FWP: $5 for each license you apply for, the combination license included
  ['montana', '100-general-elk-1', 'R', 38, 38],
  ['montana', '215-30', 'NR', 265, 65], // FWP: $5 on every application, $10 + $50 licenses, Antelope B $200; the $50 "each further" B license is not added to the first
  ['arizona', '2001', 'R', 140, 50], // $103 tag with the $13 application fee in it, $37 license
  ['arizona', 'az-2026pe-001', 'R', 140, 50], // either license, never both
  ['alaska', 'db077', 'NR', 1165, 165],
  ['california', 'c', 'R', 106.92, 106.92],
  ['colorado', 'ef011w4r', 'R', 130.58, 60.18],
  ['idaho', '1001', 'NR', 564.75, 213],
  ['new-mexico', 'der-stw-r1-fad-pub', 'R', 89, 89], // NMDOW booklet p. 18: "Application and full license fees for each species are charged at the time the application is submitted."
  ['nevada', '2151-011', 'R', 112, 52],
  ['utah', 'db1501', 'NR', 764, 165],
  ['washington', '1000', 'NR', 751.37, 751.37],
  ['wyoming', '001-gen', 'NR', 410.5, 410.5],
];
for (const [slug, code, r, total, apply] of REAL) {
  test(`${slug} ${code} ${r}: ${dollars(total)}`, { skip }, () => {
    const c = cost(slug, code, r);
    assert.equal(c.total, total);
    assert.equal(c.applyCost, apply);
    assert.equal(Math.round(parts(c).reduce((a, b) => a + b, 0) * 100), Math.round(total * 100));
    for (const l of c.lines) assert.ok(l.source && l.source.quote, `${l.name} has the agency's line`);
  });
}

test('Montana nonresident elk: Elk Combination, Conservation, Base Hunting, and the Big Game Combination instead', { skip }, () => {
  const c = cost('montana', '100-general-elk-1', 'NR');
  assert.deepEqual(c.lines.map((l) => [l.name, l.amount]), [['Conservation License', 10], ['Base Hunting License', 50], ['Combination license application fee', 5], ['General Elk Combination', 1112]]);
  assert.deepEqual(c.instead.map((x) => [x.name, x.total]), [['General Big Game Combination', 1377]]);
});

test('no timing on file: nothing is claimed about when a fee is charged or refunded', { skip }, () => {
  const doc = { ...costsDoc('nevada'), fees: { items: [] } };
  const c = costForHunt(doc, '2151-011', { residency: 'R' });
  for (const k of ['upfront', 'lostIfNotDrawn', 'ifDrawn']) { assert.equal(c[k], null); assert.ok(c.unknown.some((u) => u.what === k && u.reason)); }
  assert.ok(c.lines.every((l) => l.when === 'not stated' && l.refundable === null));
});

test('with timing on file the four amounts add up', { skip }, () => {
  const say = (cost_ids, charged, refundable_if_not_drawn) => ({ cost_ids, charged, refundable_if_not_drawn, quote: 'q', source_url: 'https://example.gov/x.pdf', page: 1 });
  const doc = { ...costsDoc('new-mexico') };
  const app = doc.costs.find((x) => x.inside_tag && x.residency === 'R').cost_id;
  const base = costForHunt(doc, 'der-stw-r1-fad-pub', { residency: 'R' });
  const tag = base.lines.find((l) => l.item === 'tag').cost_id;
  const rest = base.lines.filter((l) => ![app, tag].includes(l.cost_id)).map((l) => l.cost_id);
  doc.fees = { state: 'new-mexico', checked: null, items: [say([app], 'with application', false), say([tag], 'with application', true), say(rest, 'at purchase', false)] };
  assert.deepEqual(validateFees(doc.fees), []);
  const c = costForHunt(doc, 'der-stw-r1-fad-pub', { residency: 'R' });
  assert.deepEqual([c.upfront, c.lostIfNotDrawn, c.ifDrawn, c.total], [89, 36, 0, 89]);
});

test('a timing item that names only a drawing never speaks for a yearly license', () => {
  const fees = { items: [{ draw_ids: ['D1'], charged: 'only if drawn', refundable_if_not_drawn: null, quote: 'q', source_url: 'https://a.gov' }] };
  assert.equal(feeTiming(fees, { cost_id: 'T', once_per_year: false, species: 'elk' }, ['D1']).when, 'only if drawn');
  assert.equal(feeTiming(fees, { cost_id: 'L', once_per_year: true, species: null }, ['D1']).when, 'not stated');
  assert.equal(feeTiming(fees, { cost_id: 'T', once_per_year: false, species: 'elk' }, ['D2']).when, 'not stated');
});

test('youth: the agency’s youth price, or null with the reason', { skip }, () => {
  const y = { age: 'youth' };
  assert.equal(cost('washington', '1000', 'R', y).total, 34.87);
  assert.equal(cost('california', 'c', 'R', y).total, 59.4);
  const co = cost('colorado', 'ef011w4r', 'R', y);
  assert.equal(co.total, 31.76); // CPW's youth page: elk $20.30, small game $2.53, and the $8.93 application
  assert.ok(co.skipped.some((x) => /Habitat Stamp/.test(x.name)), 'the stamp is for ages 18 to 64');
  const az = cost('arizona', '2001', 'R', y);
  assert.equal(az.lines.find((l) => l.item === 'license').amount, 5);
  assert.equal(az.lines.find((l) => l.item === 'tag').amount, null);
  assert.equal(az.applyCost, 18);
  // Utah prints two youth prices for residents, one for nonresidents.
  const lic = (r, more) => cost('utah', 'db1501', r, { ...y, ...more }).lines.find((l) => l.item === 'license').amount;
  assert.equal(lic('R'), 16, 'every price is known, so the larger total stands until an age is given');
  assert.deepEqual(cost('utah', 'db1501', 'R', y).by_age.map((g) => g.label), ['13 or younger', '14 to 17'], 'and the card has both ages');
  // Its 2026 guidebook p. 15: youth general deer $40 and $499, beside $46 and $599.
  const tag = (code, r, more) => cost('utah', code, r, more).lines.find((l) => l.item === 'tag').amount;
  assert.deepEqual([tag('db1501', 'R', y), tag('db1501', 'NR', y), tag('db1501', 'R', {}), tag('db1501', 'NR', {})], [40, 499, 46, 599]);
  assert.equal(cost('utah', 'db1501', 'R', { ageYears: 66 }).lines.find((l) => l.item === 'license').amount, 31, 'the 65+ license');
  assert.equal(lic('R', { ageYears: 15 }), 16);
  assert.equal(lic('R', { ageYears: 12 }), 11);
  assert.equal(lic('NR'), 44);
  // A youth-only hunt is priced for a youth without being asked.
  assert.equal(cost('arizona', '3063', 'R').age, 'youth');
});

test('Alaska residents 17 and under need no license: said with the agency’s reason, never as a blank zero', { skip }, () => {
  const doc = costsDoc('alaska');
  const code = Object.keys(doc.hunts).find((k) => /-gen-/.test(k) && costForHunt(doc, k, { residency: 'R' }).total === 45);
  const c = costForHunt(doc, code, { residency: 'R', age: 'youth' });
  assert.equal(c.total, 0);
  assert.match(c.skipped[0].why, /17 and under/);
  assert.equal(shortTotal(c), 'No fee');
});

test('missing prices stay missing: New Mexico, California', { skip }, () => {
  const nm = costsDoc('new-mexico').costs.filter((x) => x.amount === null);
  assert.ok(nm.length >= 10 && nm.every((x) => x.why));
  const ca = cost('california', 'youth-waterfowl-ne', 'R');
  // CDFW's Digest page 7: Junior Hunting License $17.02. No waterfowl tag is sold, the state's duck validation is "not
  // under a junior hunting license", and the Federal Duck Stamp ("age 16 and older") isn't a junior's: the total is whole.
  assert.equal(ca.total, 17.02);
  assert.deepEqual(ca.unknown, []);
  assert.ok(ca.skipped.some((x) => /Duck Stamp/.test(x.name)));
  const doc = costsDoc('new-mexico');
  const line = nm.find((x) => x.item === 'tag' && x.residency === 'NR');
  const c = huntCost({ costs: doc.costs, pick: { ids: [line.cost_id], tag: true }, residency: 'NR' });
  assert.equal(c.total, null);
  assert.match(c.unknown[0].reason, /Not issued/i);
});

test('a tag that can’t be tied to a hunt: no total, and the agency’s possible lines', { skip }, () => {
  // AZGFD's fee table (page 7) prices this youth-only elk hunt at $65 with the $15 fee in it, plus the $5 youth license.
  assert.deepEqual([cost('arizona', '3063', 'NR').total, cost('arizona', '3063', 'NR').applyCost], [70, 20]);
  const [slug, code] = UNTIED;
  const c = cost(slug, code, 'NR');
  assert.equal(c.total, null);
  assert.ok(c.possible.length > 1 && c.possible.every((x) => x.amount > 0));
  const html = costCard(costsDoc(slug), code, { agency: 'the agency', slug });
  assert.match(html, /We can’t tell which one this hunt uses/);
});

test('every hunt in every state: no 0 for unknown, a reason for every gap, no double line', { skip }, () => {
  for (const slug of COST_STATES.filter((s) => s !== 'oregon')) {
    const doc = costsDoc(slug);
    for (const code of Object.keys(doc.hunts)) for (const residency of ['R', 'NR']) for (const age of ['adult', 'youth']) {
      const c = costForHunt(doc, code, { residency, age });
      const at = `${slug} ${code} ${residency} ${age}`;
      if (c.total === null) assert.ok(c.unknown.length && c.unknown[0].reason, at);
      if (c.total === 0) assert.ok(c.skipped.length, at);
      assert.equal(new Set(c.lines.map((l) => l.cost_id)).size, c.lines.length, at);
      for (const l of c.lines) if (l.amount === null) assert.ok(l.why, at);
    }
  }
});

test('the planner’s engine and the hunt pages agree on every price', { skip }, () => {
  const read = (f) => JSON.parse(readFileSync(new URL(f, cache), 'utf8'));
  let same = 0;
  const off = {};
  for (const slug of COST_STATES.filter((s) => s !== 'oregon')) {
    const meta = read(`${slug}/meta.json`);
    const b = readyBundle(joinBundle(meta, Object.values(meta.groups).map((g) => ({ pub: read(`${slug}/pub-${g.file}.json`), paid: null }))));
    for (const h of b.hunts) for (const residency of ['R', 'NR']) {
      const c = cost(slug, meta.codes[h.record_id], residency);
      if (c.total === null || c.age === 'youth') continue;
      const ev = evaluateHunt(b, h, { residency, today: '2026-12-25' });
      const total = ev.cost.to_apply.total + ev.cost.if_drawn.total;
      if (hasTagPrice(ev.cost, ev.species) && Math.abs(total - c.total) > 0.005) (off[slug] ||= new Set()).add(Math.round((total - c.total) * 100) / 100);
      else same += 1;
    }
  }
  assert.ok(same > 15000, `${same} prices the same`);
  // The app's engine used to count both Arizona licenses and Montana's further Antelope B license; it no longer does.
  assert.deepEqual(Object.fromEntries(Object.entries(off).map(([k, v]) => [k, [...v]])), {});
});

test('a year of hunts: a license is counted once a hunter and state', { skip }, () => {
  const at = (state, code, residency, more = {}) => ({ state, code, residency, doc: costsDoc(state), ...more });
  const id = annualBudget([at('idaho', '1001', 'NR'), at('idaho', '2053', 'NR')]);
  const [deer, elk] = [cost('idaho', '1001', 'NR').total, cost('idaho', '2053', 'NR').total];
  assert.equal(id.total, Math.round((deer + elk - 185 - 10) * 100) / 100);
  assert.deepEqual(id.shared.map((l) => l.amount).sort((a, b) => a - b), [10, 185]);
  const two = annualBudget([at('idaho', '1001', 'NR', { hunter: 'a' }), at('idaho', '1001', 'NR', { hunter: 'b' })]);
  assert.equal(two.total, deer * 2);
  const both = annualBudget([at('idaho', '1001', 'NR'), at('nevada', '2251-011', 'NR'), at(...UNTIED, 'NR')].filter((s) => s.doc.hunts[s.code]));
  assert.equal(both.total, null, 'a hunt with no full price makes the year unknown');
  assert.ok(both.listed > 0 && both.unknown[0].reason);
  assert.equal(annualBudget([]).total, null);
});

test('Montana elk and deer: one Big Game Combination, not two combinations', { skip }, () => {
  const doc = costsDoc('montana');
  const pick = (code) => ({ state: 'montana', code, residency: 'NR', doc });
  const y = annualBudget([pick('100-general-elk-1'), pick('100-general-deer-1')]);
  assert.equal(y.total, 1377, 'one application, so one $5 fee');
  assert.equal(y.swaps[0].name, 'General Big Game Combination');
  assert.equal(annualBudget([pick('100-general-elk-1')]).total, 1177);
});

test('a license already held comes off', { skip }, () => {
  assert.equal(cost('idaho', '1001', 'NR', { owned: true }).total, 369.75);
  assert.equal(cost('idaho', '1001', 'NR', { owned: ['ID-NR-hunting-includes-three-day-fishing'] }).total, 379.75);
  assert.equal(cost('montana', '100-general-elk-1', 'NR', { owned: true }).total, 1117, 'the elk license and its application are still to pay');
});

test('Oregon shape: a fee file with its own costs', () => {
  const src = { file: 'or.pdf', page: 1, url: 'https://www.dfw.state.or.us/x.pdf', quote: 'line' };
  const c = (cost_id, residency, item, species, amount, name, more = {}) => ({ cost_id, residency, item, species, amount, name, required_for: [], source: src, ...more });
  // Made-up prices: only the shape is under test.
  const fees = { state: 'oregon', checked: '2026-12-25', items: [], costs: [c('L', 'resident', 'license', null, 10, 'Hunting license'), c('A', 'both', 'application fee', null, 2, 'Application'), c('E', 'resident', 'tag', 'elk', 30, 'Elk tag'), c('D1', 'resident', 'tag', 'deer', 5, 'Deer tag'), c('D2', 'resident', 'tag', 'deer', 6, 'Late deer tag')] };
  const doc = listDoc({ slug: 'oregon', st: 'OR', agency: 'ODFW', fees, entries: [{ code: 'e', species: 'Elk' }, { code: 'd', species: 'Deer' }, { code: 'g', species: 'Elk', general: true }] });
  assert.equal(costForHunt(doc, 'e', { residency: 'R' }).total, 42);
  assert.equal(costForHunt(doc, 'g', { residency: 'R' }).total, 40);
  const d = costForHunt(doc, 'd', { residency: 'R' });
  assert.equal(d.total, null);
  assert.deepEqual(d.possible.map((x) => x.amount), [5, 6]);
  assert.equal(costForHunt(doc, 'e', { residency: 'NR' }).total, null);
  assert.equal(costForHunt(doc, 'nope', { residency: 'R' }), null);
});

test('fee files: present for 12 states, valid, and a bad one is caught', () => {
  assert.equal(COST_STATES.length, 12);
  for (const slug of COST_STATES) assert.ok(Array.isArray(loadFees(slug).items));
  const bad = validateFees({ state: 'utah', checked: 'soon', items: [{ cost_ids: [], charged: 'later', refundable_if_not_drawn: 'no' }, { cost_ids: ['X'], charged: 'at purchase', refundable_if_not_drawn: null }] }, { slug: 'utah', costIds: new Set() });
  assert.equal(bad.length, 9);
});

test('yearly or per hunt, names and money in plain words', () => {
  assert.equal(oncePerYear({ item: 'license' }), true);
  assert.equal(oncePerYear({ item: 'tag' }), false);
  const [a] = feeLines([{ cost_id: 'x', residency: 'nonresident', item: 'tag', species: 'moose', name: 'Nonresident locking-tag fees: Moose', amount: 800 }]);
  assert.equal(a.name, 'Moose locking tag');
  assert.equal(dollars(1172), '$1,172');
  assert.equal(dollars(79.5), '$79.50');
  assert.equal(dollars(null), null);
  assert.deepEqual(pickCosts([a], { species: 'moose', residency: 'NR' }).ids, ['x']);
});

test('the card escapes agency text and keeps working notes out', { skip }, () => {
  const doc = JSON.parse(JSON.stringify(costsDoc('montana')));
  doc.costs.forEach((c) => { c.name = `<img src=x> ${c.name}`; });
  assert.ok(!costCard(doc, '100-general-elk-1', { residency: 'NR' }).includes('<img'));
  assert.ok(!/Joe|J-13|not loaded/.test(COST_STATES.map((s) => JSON.stringify(costsDoc(s))).join('')));
  assert.equal(typeof emitCosts, 'function');
});

// ODFW's 2027 fee table (page 10): Hunting $39 / $193, big game application $10, then the animal's tag.
test('Oregon: one license, one application and one tag; no Sports Pac, duplicate or late fees added in', () => {
  const kinds = ['Buck Deer', 'Elk', 'Pronghorn', 'Bighorn Sheep', 'Rocky Mountain Goat', 'Spring Bear'];
  const doc = listDoc({ slug: 'oregon', st: 'OR', agency: 'ODFW', fees: loadFees('oregon'), entries: [...kinds.map((s) => ({ code: s, species: s })), { code: 'kid', species: 'Elk', youth: true }] });
  const of = (code, residency) => costForHunt(doc, code, { residency });
  assert.deepEqual(kinds.map((k) => of(k, 'R').total), [82, 105, 107, 208, 208, 65.5]);
  assert.deepEqual(kinds.map((k) => of(k, 'NR').total), [703, 863, 646, 1898, 1898, 219.5]);
  assert.deepEqual([of('Elk', 'R').lines.length, of('Elk', 'R').applyCost, of('Elk', 'R').ifDrawn], [3, 49, 56]);
  // The youth license is $10; ODFW prints no youth tag price, and youth pay the regular one.
  assert.deepEqual([of('kid', 'R').total, of('kid', 'NR').total], [76, 680]);
});
