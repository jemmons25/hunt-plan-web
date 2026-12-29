// The yearly budget (public/js/budget-core.js) on real fee lists: nothing twice, nothing missing shown as zero.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { costsDoc, setOregonHunts } from '../src/costs-data.mjs';
import { costForHunt } from '../public/js/costs.js';
import { collectHunts, figure, limitWords, pointCost, pointOffers, readLimit, readSettings, yearBudget } from '../public/js/budget-core.js';

const skip = existsSync(new URL('../.cache/western-planner/montana/meta.json', import.meta.url)) ? false : 'no planner cache';
// Oregon's hunts come from the app's list at build time; four real ones are enough here.
if (!skip) setOregonHunts([{ code: '464', species: 'Pronghorn' }, { code: '100', species: 'Buck Deer' }, { code: '200', species: 'Elk' }, { code: 'do101t', species: 'Buck Deer', youth: true }], { agency: 'ODFW' });
const docs = skip ? {} : Object.fromEntries(['montana', 'oregon', 'california', 'nevada', 'wyoming', 'idaho', 'colorado'].map((s) => [s, costsDoc(s)]));
const HOME = { montana: 'MT', oregon: 'OR', california: 'CA', nevada: 'NV', wyoming: 'WY', idaho: 'ID', colorado: 'CO' };
const A = { id: 'a', name: 'Ann', home_state: 'OR' };
const B = { id: 'b', name: 'Bo', home_state: 'MT' };
const residency = (h, slug) => (h.home_state ? (h.home_state === HOME[slug] ? 'R' : 'NR') : null);
const year = (saved, { hunters = [A], ...set } = {}) => yearBudget({ hunts: collectHunts({ saved, hunters }), hunters, docs, residency, settings: { ...readSettings(''), ...set } });

test('Montana elk and deer combinations: one Big Game Combination, one Conservation License', { skip }, () => {
  const y = year(['w:montana:100-general-elk-1', 'w:montana:100-general-deer-1']);
  assert.equal(y.measures.all.value, 1377);
  assert.equal(y.swaps.length, 1);
  assert.equal(y.states[0].lines.filter((l) => l.name === 'Conservation License').length, 1);
  assert.equal(y.states.reduce((n, s) => n + s.all.value, 0), y.measures.all.value, 'states add up to the total');
});

test('several choices on one application are paid for once, and can be counted apart', { skip }, () => {
  const ids = ['w:montana:410-20', 'w:montana:410-21'];
  const y = year(ids);
  assert.deepEqual(y.rows.map((r) => r.role).sort(), ['choice', 'in']);
  const key = [...y.groups.keys()][0];
  const apart = year(ids, { apart: { [key]: true } });
  assert.deepEqual(apart.rows.map((r) => r.role), ['in', 'in']);
  assert.ok(apart.measures.all.value > y.measures.all.value);
});

test('the same number in two states stays two hunts, each at its own state’s price', { skip }, () => {
  const y = year(['oregon-2026-464', 'w:california:464']);
  assert.deepEqual(y.states.map((s) => s.slug).sort(), ['california', 'oregon']);
  assert.equal(y.states.find((s) => s.slug === 'oregon').all.value, 107);
  assert.equal(y.rows.find((r) => r.hunt.state === 'california').youthHunt, true, 'an adult on an apprentice hunt is told');
});

test('two hunters pay for their own licenses, each with their own residency', { skip }, () => {
  const hunters = [A, B];
  const hunts = collectHunts({ planner: [{ record_id: Object.keys(Object.fromEntries(Object.values(docs.montana.hunts).map((v) => [v[1], 1])))[0], hunter_ids: [] }], records: { MT: { slug: 'montana', codes: Object.fromEntries(Object.entries(docs.montana.hunts).map(([c, v]) => [v[1], c])) } }, hunters });
  assert.deepEqual(hunts[0].hunters, ['a', 'b'], 'no hunters named means all of them');
  const y = yearBudget({ hunts: [{ key: 'montana/100-general-elk-1', state: 'montana', code: '100-general-elk-1', hunters: ['a', 'b'], from: ['saved'] }], hunters, docs, residency, settings: readSettings('') });
  assert.deepEqual(y.hunters.map((h) => [h.name, h.all.value]), [['Ann', 1177], ['Bo', 38]]);
  assert.equal(y.measures.all.value, 1215);
});

test('a hunt saved in three places is one hunt', () => {
  const h = collectHunts({ saved: ['w:montana:410-21', 'w:montana:410-21'], planner: [{ record_id: 'MT:x', hunter_ids: ['a'] }], plans: [{ hunter: 'Ann', apps: [{ id: 'w:montana:410-21' }] }], records: { MT: { slug: 'montana', codes: { 'MT:x': '410-21' } } }, hunters: [A, B] });
  assert.equal(h.length, 1);
  assert.deepEqual(h[0].from, ['planner', 'five', 'saved']);
  assert.deepEqual(h[0].hunters, ['a']);
  const all = collectHunts({ saved: ['w:montana:410-21'], planner: [], plans: [], records: {}, hunters: [A, B] });
  assert.deepEqual(all[0].hunters, ['a', 'b'], 'nobody named means everyone, as on My Points');
});

test('a missing price is listed and the total says “or more”', { skip }, () => {
  const code = Object.keys(docs.wyoming.hunts).find((k) => { const x = year([`w:wyoming:${k}`]); return x.unknown.length; });
  const y = year([`w:wyoming:${code}`, 'w:montana:100-general-elk-1']);
  assert.ok(y.unknown.some((u) => u.code === code && u.reason));
  assert.equal(y.measures.all.sure, false);
  assert.match(figure(y.measures.all), / or more$/);
  assert.equal(limitWords(5000, y.measures).state, 'maybe', 'never “under” with a price missing');
  assert.equal(limitWords(100, y.measures).state, 'over');
  assert.equal(figure({ value: 0, sure: false }), 'Not known');
  const gone = year(['w:wyoming:no-such-hunt']);
  assert.equal(gone.rows[0].role, 'nodata');
  assert.equal(gone.unknown.length, 1);
});

test('no home state: nothing is priced as a resident by default', { skip }, () => {
  const y = year(['w:montana:410-21'], { hunters: [{ id: 'me', name: 'Me', home_state: null }] });
  assert.equal(y.rows[0].role, 'home');
  assert.equal(y.count, 0);
});

test('youth: the youth price, or listed as missing', { skip }, () => {
  const kid = { id: 'k', name: 'Kit', home_state: 'OR', youth: true, age: 14 };
  const y = year(['oregon-2026-100'], { hunters: [kid] });
  assert.equal(y.measures.all.value, 53);
  const id = Object.keys(docs.idaho.hunts).slice(0, 400).map((k) => year([`idaho-2026-${k}`], { hunters: [{ ...kid, home_state: 'MT' }] })).find((x) => x.unknown.length);
  if (id) assert.equal(id.measures.all.sure, false);
});

test('up front = lost + back (+ kept); all = up front + if drawn', { skip }, () => {
  for (const s of ['montana', 'nevada', 'wyoming', 'colorado', 'idaho']) {
    for (const code of Object.keys(docs[s].hunts).slice(0, 150)) {
      const m = year([`w:${s}:${code}`]).measures;
      const own = costForHunt(docs[s], code, { residency: 'NR' });
      if (own && !own.closed && own.applyCost !== null && m.apply.sure) assert.equal(m.apply.value, own.applyCost, `${s} ${code} to apply`);
      if (!m.upfront.sure) continue;
      assert.ok(Math.abs(m.all.value - m.upfront.value - m.drawn.value) < 0.011, `${s} ${code}`);
      if (m.lost.sure) assert.ok(m.lost.value + m.back.value <= m.upfront.value + 0.011, `${s} ${code}`);
    }
  }
});

test('a license already held comes off once', { skip }, () => {
  const ids = ['w:nevada:2151-011'];
  const home = { hunters: [{ ...A, home_state: 'NV' }] };
  assert.ok(year(ids, home).measures.all.value - year(ids, { ...home, own: { 'a|nevada': true } }).measures.all.value > 0);
  assert.equal(year(ids).rows[0].role, 'closed', 'a residents-only hunt is not priced for a nonresident');
});

test('points only: the state’s own price; no price in the list is not zero', { skip }, () => {
  assert.deepEqual(pointOffers(docs.wyoming, 'NR').map((o) => [o.species.join(), o.amount]), [['moose', 150], ['bighorn sheep', 150], ['elk', 75], ['deer', 75], ['pronghorn', 75]], 'one year’s price each');
  assert.deepEqual(pointOffers(docs.idaho, 'NR'), []);
  const nv = pointCost(docs.nevada, 'NV-POINT-ONLY', { residency: 'NR', age: 'adult', owned: [] });
  assert.equal(nv.withLicense, true);
  assert.ok(nv.lines.some((l) => l.name && l.amount === 1), 'the $1 processing fee');
  const wy = year(['w:montana:100-general-elk-1'], { points: [{ state: 'wyoming', cost_id: pointOffers(docs.wyoming, 'NR')[2].cost_id, species: 'elk', hunter: 'a' }] });
  assert.equal(wy.measures.all.value, 1177 + 75);
  const ca = year([], { points: [{ state: 'california', cost_id: 'CA-2026-POINT-FEE', species: 'deer', hunter: 'a' }] });
  assert.equal(ca.measures.all.sure, false);
});

test('the limit a hunter types', () => {
  assert.deepEqual(readLimit('$1,500'), { ok: true, value: 1500 });
  assert.deepEqual(readLimit(''), { ok: true, value: null });
  for (const bad of ['abc', '-5', '1.234', '1e9']) assert.equal(readLimit(bad).ok, false, bad);
  const m = { all: { value: 1500, sure: true }, upfront: { value: 400, sure: true } };
  assert.equal(limitWords(1500, m).state, 'under');
  assert.match(limitWords(1000, m).text, /Over by \$500 if you draw everything\. What you pay up front \(\$400\) still fits/);
  assert.equal(limitWords(null, m).state, 'none');
  for (const junk of ['', '{bad', '[]', '{"limit":"x","points":[1,{}]}']) assert.deepEqual(readSettings(junk).points, []);
});
