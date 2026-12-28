// /start/: the yearly point costs (src/point-costs.mjs), the lifetime sums and the short, medium and long sorting
// (public/js/start-core.js). Run: node --test tests/start.test.mjs   (the data parts need a build in dist/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
registerHooks({ resolve: (s, c, next) => next(s.startsWith('/engine/') ? pathToFileURL(`${ROOT}${s.slice(1)}`).href : s, c) });
const { fromAppHunt, statePool } = await import('../public/js/finder-core.js');
const S = await import('../public/js/start-core.js');
const { YEARLY, checkYearly } = await import('../src/point-costs.mjs');

const TODAY = '2026-12-28';
const read = (p) => JSON.parse(readFileSync(`${ROOT}dist/data/${p}`, 'utf8'));
const skip = existsSync(`${ROOT}dist/data/w/point-costs.json`) ? false : 'no build in dist/';
const APP = { oregon: '2027', idaho: '2026' };
const SLUGS = ['alaska', 'arizona', 'california', 'colorado', 'idaho', 'montana', 'nevada', 'new-mexico', 'oregon', 'utah', 'washington', 'wyoming'];
const NONE = ['alaska', 'idaho', 'new-mexico'];
const loaded = new Map();
const docs = new Map();
if (!skip) {
  for (const slug of SLUGS) {
    const info = { slug, name: slug, hasPoints: !NONE.includes(slug) };
    const packed = APP[slug] ? null : read(`w/${slug}/index.json`);
    loaded.set(slug, { slug, kind: 'ok', info, records: packed ? statePool(packed, info, { today: TODAY }).records : read(`${slug}/${APP[slug]}.json`).hunts.map((h) => fromAppHunt(h, info)) });
    docs.set(slug, read(`w/${slug}/costs.json`));
  }
}
const sort = (slugs, species, res = 'nonresident', more = {}) => S.sortHunts({ loaded: new Map(slugs.map((s) => [s, loaded.get(s)])), docs, table: YEARLY, species, residency: () => res, today: TODAY, ...more });
const life = (m, p, years) => S.lifetime(p.waiting, m.costOf(p.prices[0].F, p.res), years);

test('Arizona elk for 20 years: the owner’s question, line by line', { skip }, () => {
  const m = sort(['arizona'], ['elk']);
  assert.equal(m.plans.length, 1);
  const L = life(m, m.plans[0], 20);
  assert.deepEqual(L.rows.map((r) => [r.name, r.each, r.times, r.sum]), [
    ['Combination Hunt and Fish license', 160, 20, 3200], ['Bonus Point', 15, 19, 285], ['Application fee', 15, 1, 15], ['Elk Hunt Permit-tag', 650, 1, 650],
  ]);
  assert.equal(L.total, 4150);
  assert.equal(L.yearly, 175);
  assert.equal(S.addOn(m.plans[0].waiting), 15, 'a second Arizona animal shares the license');
  // A resident pays the resident list: 20 licenses at $37, 19 points at $13, and the hunt.
  const r = sort(['arizona'], ['elk'], 'resident');
  const R = life(r, r.plans[0], 20);
  assert.equal(R.waited, 19 * (37 + 13));
  assert.equal(R.total, R.waited + R.draw);
});

test('one year of a plan is the hunt itself, and an unknown tag price is never a total', { skip }, () => {
  const m = sort(['nevada'], ['elk']);
  for (const p of m.plans) assert.equal(life(m, p, 1).total, p.prices[0].total);
  const L = S.lifetime(m.plans[0].waiting, { total: null, listed: 10, lines: [], unknown: [{ reason: 'Not printed.' }] }, 10);
  assert.equal(L.total, null);
  assert.equal(L.missing, 'Not printed.');
  assert.equal(L.waited, 9 * 166);
});

test('every state, both residencies: each plan has a yearly cost, and its rows add up to its total', { skip }, () => {
  for (const res of ['nonresident', 'resident']) {
    const m = sort(SLUGS, [], res);
    assert.ok(m.plans.length > 30, res);
    for (const p of m.plans) {
      const at = `${res} ${p.key}`;
      assert.ok(p.waiting && p.waiting.length, `${at}: no yearly cost`);
      for (const n of [5, 10, 20]) {
        const L = life(m, p, n);
        if (L.total === null) continue;
        assert.equal(Math.round(L.rows.reduce((t, r) => t + r.sum, 0) * 100), Math.round(L.total * 100), `${at}: rows and total`);
        const again = p.waiting.reduce((t, l) => t + Math.round(l.amount * 100), 0) * (n - 1) + Math.round(p.prices[0].total * 100);
        assert.equal(Math.round(L.total * 100), again, `${at}: ${n} years`);
      }
    }
    for (const s of NONE) assert.ok(!m.plans.some((p) => p.slug === s) && m.now.some((g) => g.slug === s), `${s} has no points`);
  }
});

test('short plans: only hunts open to this hunter, and no drawing means no drawing', { skip }, () => {
  const nr = sort(['idaho'], ['deer', 'elk']);
  assert.ok(nr.now.length && nr.now.every((g) => g.way === 'random'), 'Idaho draws nonresident general deer and elk tags');
  assert.ok(sort(['idaho'], ['elk'], 'resident').now.some((g) => g.way === 'open'));
  for (const g of sort(SLUGS, []).now) for (const F of g.hunts) assert.ok(F.open.NR !== false && F.youth !== true, F.key);
});

test('the point systems read the right yearly line', { skip }, () => {
  const each = (slug, group, res, find) => sort([slug], [group], res).plans.filter((p) => !find || p.sys.species.includes(find)).map((p) => p.waiting.reduce((t, l) => t + Math.round(l.amount * 100), 0) / 100);
  assert.deepEqual(each('wyoming', 'elk', 'nonresident'), [75]);
  assert.deepEqual(each('wyoming', 'elk', 'resident'), []);
  assert.deepEqual(each('wyoming', 'moose', 'nonresident'), [150]);
  assert.deepEqual(each('washington', 'elk', 'resident', 'quality'), [88.01]);
  assert.deepEqual(each('washington', 'elk', 'resident', 'bull'), [78.9]);
  assert.ok(sort(['washington'], []).plans.every((p) => !/65|disabled|master|youth/.test(p.sys.species)), 'no category most hunters can’t use');
  assert.deepEqual(each('montana', 'moose', 'nonresident'), [75]);
  assert.deepEqual(each('montana', 'elk', 'nonresident', 'elk permit'), [25]);
  assert.deepEqual(each('colorado', 'moose', 'nonresident'), [229.11]);
  assert.deepEqual(each('oregon', 'elk', 'nonresident'), [203]);
  const combo = sort(['montana'], ['elk']).plans.find((p) => p.sys.id === 'MT-NR-COMBO-PREF');
  assert.equal(combo.cap, 3);
  assert.ok(S.plansIn([combo], 'short').length && !S.plansIn([combo], 'medium').length && !S.plansIn([combo], 'long').length);
});

test('Pro: hunts go to the horizon their years fall in; without Pro nothing is said', { skip }, () => {
  assert.equal(sort(['arizona'], ['elk']).plans[0].bands, null);
  let i = 0;
  const m = sort(['arizona'], ['elk'], 'nonresident', { entitled: () => true, fit: () => ({ years: [0, 4, 5, 10, 11, null][i++ % 6], need: 1 }) });
  const b = m.plans[0].bands;
  assert.ok(b.short.every((x) => x.years <= 4) && b.medium.every((x) => x.years >= 5 && x.years <= 10) && b.long.every((x) => x.years >= 11) && b.unknown.every((x) => x.years === null));
  assert.equal(Object.values(b).flat().length, m.plans[0].hunts.length);
});

test('a price that left the fee file stops the build', () => {
  assert.throws(() => checkYearly(() => ({ costs: [] })), /AZ-POINT-NR is not in the fee file/);
});

test('the public file holds cost ids and words only', { skip }, () => {
  assert.deepEqual(read('w/point-costs.json'), JSON.parse(JSON.stringify(YEARLY)));
});

test('answers survive the address, and junk in it is dropped', () => {
  const known = { states: SLUGS, homes: ['OR', 'ID'] };
  const a = { states: ['arizona', 'utah'], species: ['elk'], home: 'OR', budget: 1200, when: 'long' };
  assert.deepEqual(S.readAnswers(S.answersQuery(a), known), a);
  assert.deepEqual(S.readAnswers(new URLSearchParams('states=texas,<b>&species=dragon&home=ZZ&budget=-5&when=never'), known), S.emptyAnswers());
  assert.ok(S.affords(null, 100) && S.affords(100, 100) && !S.affords(101, 100) && S.affords(9999, null));
});
