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
const P = await import('../public/js/start-picks.js');
const Y = await import('../public/js/start-years.js');
const CLIMB = JSON.parse(readFileSync(`${ROOT}data/point-climb.json`, 'utf8'));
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

/* ----------------------------------------------------------- suggestions -- */

const F = (code, o = {}) => ({ slug: 'arizona', group: 'elk', code, bag: 'male', tags: { total: 10 }, ...o });
const paid = (o) => ({ harvest: o.hs === undefined ? { skip: 'x' } : { value: o.hs }, publicLand: o.pl === undefined ? { skip: 'x' } : { value: o.pl }, trophy: { designation: o.name || null }, report: (k) => (o.rp || {})[k] });
const row = (code, o = {}) => ({ F: F(code, o.F), res: 'nonresident', way: o.way || 'points', fit: { need: null, years: null, pct: null, group: 'unknown', ...o.fit }, P: paid(o), held: o.held ?? null, total: o.total ?? 500 });
const codes = (r) => r.rows.map((x) => x.F.code);

test('near my points: reached levels first, then the closest above; nothing is near when no points are entered', () => {
  const at = (code, need, held = 6) => row(code, { held, fit: { need } });
  const rows = [at('far', 12), at('over2', 8), at('over1', 7), at('same', 6), at('under1', 5), at('under9', 1)];
  assert.deepEqual(codes(P.nearHunts(rows)), ['same', 'under1', 'over1', 'over2']);
  assert.deepEqual(codes(P.nearHunts([at('a', 0, 0), at('b', 1, 0), at('c', 2, null)])), []);
  assert.equal(P.nearHunts(rows, { budget: 100 }).over, 4);
  assert.equal(P.levelWords({ need: 1, needKind: 'lowest' }, 6), '1 point was the lowest level drawn last time. You have 6');
});

test('what matters most: ranked by the agency’s figure, and a hunt without it is counted, not guessed', () => {
  const rows = [row('a', { hs: 40, pl: 90 }), row('b', { hs: 70, pl: 20 }), row('c'), row('d', { hs: 100, rp: { hunters: 3 } }), row('cow', { hs: 95, F: { bag: 'female' } })];
  const w = (o) => ({ ...P.emptyWants(), ...o });
  const success = P.fittingHunts(rows, w({ want: 'success', bag: 'male' }));
  assert.deepEqual(codes(success), ['b', 'a']);
  assert.equal(success.blank, 2, 'no figure, and only 3 hunters');
  assert.deepEqual(codes(P.fittingHunts(rows, w({ want: 'success', area: 'public' }))), ['a']);
  assert.deepEqual(codes(P.fittingHunts(rows, w({ want: 'success', rate: '50', bag: 'male' }))), ['b']);
  const big = [row('lo', { rp: { elk6: 20 } }), row('hi', { rp: { elk6: 80 } }), row('q', { F: { slug: 'new-mexico' }, name: 'Q: Quality hunt' }), row('le', { F: { slug: 'utah' }, name: 'Limited Entry' }), row('cow', { rp: { elk6: 99 }, F: { bag: 'female' } })];
  const trophy = P.fittingHunts(big, w({ want: 'trophy' }));
  assert.deepEqual(codes(trophy), ['hi', 'q', 'lo']);
  assert.equal(trophy.blank, 2, '“Limited Entry” is not a trophy figure, and a cow tag has none');
  const herd = P.fittingHunts([...big, row('herd', { rp: { ratio: 60 }, F: { slug: 'oregon' } }), row('herd0', { rp: { ratio: 5 }, F: { slug: 'oregon' } })], w({ want: 'trophy' }));
  assert.deepEqual(codes(herd).slice(0, 3), ['hi', 'q', 'herd'], 'antler size and quality labels before herd counts');
  const draw = [row('open', { way: 'open' }), row('r', { way: 'random', fit: { pct: 30 } }), row('few', { way: 'random', fit: { pct: 100, few: true } })];
  assert.deepEqual(codes(P.fittingHunts(draw, w({ want: 'draw' }))), ['open', 'r']);
});

test('the years picked and the turn-taking between states', () => {
  const rows = [row('now', { way: 'open', hs: 10 }), row('mid', { hs: 90, fit: { years: 7 } }), row('unknown', { hs: 99 })];
  const w = { ...P.emptyWants(), want: 'success' };
  assert.deepEqual(codes(P.fittingHunts(rows, w, { when: 'short', bandOf: S.bandOf })), ['now']);
  assert.deepEqual(codes(P.fittingHunts(rows, w, { when: 'medium', bandOf: S.bandOf })), ['mid']);
  const many = [...Array(5)].map((_, i) => row(`a${i}`)).concat(row('u', { F: { slug: 'utah' } }));
  assert.deepEqual(P.mixed(many).map((r) => r.F.code), ['a0', 'a1', 'a2', 'u', 'a3', 'a4']);
  assert.deepEqual(P.readWants(new URLSearchParams('want=__proto__&area=public&rate=25&bag=x')), { want: '', area: 'public', rate: '25', bag: '' });
});

test('every state suggests hunts with a code and a price from free data alone', { skip }, () => {
  for (const slug of SLUGS) {
    const m = sort([slug], []);
    const rows = P.candidates(m, { fit: () => null, paid: () => null, held: () => null, cost: m.costOf });
    const found = P.fittingHunts(rows, { ...P.emptyWants(), want: 'cost' });
    assert.ok(found.rows.length > 5 && found.rows.every((r) => r.F.code && r.total > 0), slug);
    assert.deepEqual(P.nearHunts(rows).rows, []);
  }
});

/* --------------------------------------------------------- next 20 years -- */

// Every hunt of the free data with a made-up draw level, so the rules can be checked on real codes and real prices.
const levels = (F) => { const n = Math.floor(Y.spin(5, F.key) * 24); return n > 21 ? null : n; };
const hunter = ({ slugs = SLUGS, species = [], home = '', held = 0 } = {}) => {
  const res = (s) => (home === s ? 'resident' : 'nonresident');
  const m = S.sortHunts({ loaded: new Map(slugs.map((s) => [s, loaded.get(s)])), docs, table: YEARLY, species, residency: res, today: TODAY });
  const fit = (F) => ({ need: levels(F), needKind: 'half', pct: levels(F) === null ? null : 60 - levels(F) * 2, years: levels(F), group: 'x' });
  return { rows: P.candidates(m, { fit, paid: () => null, held: () => held, cost: m.costOf }), linesOf: (F, r) => (m.costOf(F, r) || {}).lines };
};

test('20 years: a hunt again only when nothing new fits, never over the budget, points reached before a hunt and spent by it, sums that add up', { skip }, () => {
  let points = 0;
  for (const who of [{}, { home: 'utah', held: 3 }, { slugs: ['arizona', 'colorado', 'wyoming'], species: ['elk', 'deer'], held: 7 }, { home: 'oregon', held: 12 }]) {
    const { rows, linesOf } = hunter(who);
    for (const budget of [null, 400, 1000, 2500]) for (const every of [1, 3]) for (const seed of [1, 2]) {
      const climb = seed === 1 ? CLIMB : null;
      const plan = Y.planYears(rows, { climb, budget, every, seed, w: P.emptyWants(), linesOf });
      const say = JSON.stringify({ who, budget, every, seed });
      const hunts = plan.rows.filter((y) => y.hunt);
      assert.equal(plan.rows.length, 20);
      const seen = new Map();
      for (const y of hunts) {
        const tag = Y.sameTag(y.hunt.F);
        assert.equal(y.again, seen.has(tag) ? seen.get(tag) : null, `a repeat that doesn't say so ${say}`);
        if (y.again !== null && y.hunt.way !== 'open') assert.ok(y.t - y.again >= 2, `a drawn hunt two years running ${say}`);
        seen.set(tag, y.t);
      }
      if (!who.slugs) assert.ok(hunts.every((y) => y.again === null) || budget, `a repeat with every state to pick from ${say}`);
      assert.ok(hunts.every((y) => y.t % every === 0), say);
      assert.ok(!budget || plan.rows.every((y) => y.cost <= budget), `over budget ${say}`);
      assert.ok(Math.abs(plan.rows.reduce((n, y) => n + y.cost, 0) - plan.total) < 0.01, say);
      const held = new Map();
      const lastUse = new Map(plan.rows.filter((y) => y.points !== null).map((y) => [Y.balanceOf(y.hunt.plan), y.t]));
      assert.ok(plan.rows.every((y) => y.build.every((p) => y.t < lastUse.get(Y.balanceOf(p)))), `points bought that no hunt uses ${say}`);
      // The state's own wait is over before the same kind of tag comes up again.
      hunts.forEach((y, i) => { for (const x of hunts.slice(i + 1)) if (Y.waitKey(x.hunt) === Y.waitKey(y.hunt)) assert.ok(x.t - y.t > Y.yearsOut(y.hunt), `${y.hunt.F.key} then ${x.hunt.F.key}: inside the wait ${say}`); });
      assert.ok(hunts.every((y) => !(y.hunt.plan && S.needsCombination(y.hunt.F, y.hunt.res, y.hunt.plan.sys))), `a Montana permit without its combination license ${say}`);
      hunts.forEach((y) => { if (y.hunt.F.slug === 'idaho' && y.hunt.way === 'random') assert.ok(!hunts.some((x) => x.t === y.t + 1 && x.hunt.F.slug === 'idaho' && x.hunt.way === 'random' && x.hunt.F.group === y.hunt.F.group), `Idaho's year off ${say}`); });
      for (const y of plan.rows) {
        const key = y.hunt && y.hunt.plan && Y.balanceOf(y.hunt.plan);
        if (key) {
          points += 1;
          assert.equal(y.points, Math.min(held.get(key) ?? y.hunt.held, y.hunt.plan.sys.cap ?? Infinity), `points ${say}`);
          assert.ok(y.points >= y.need && y.need >= y.hunt.fit.need, `not enough points ${say}`);
          if (!climb) assert.equal(y.need, y.hunt.fit.need, say);
          held.set(key, 0);
        }
        // The year's cost, added up again from the fee files: the hunt, the points, and each state license once.
        const once = new Set();
        let sum = 0;
        const add = (l, shared) => { if (shared && once.has(l.cost_id)) return; if (shared) once.add(l.cost_id); sum += l.amount; };
        for (const l of y.hunt ? linesOf(y.hunt.F, y.hunt.res) : []) add(l, l.item === 'license' && !l.species && l.once_per_year);
        for (const p of y.build) for (const l of p.waiting) add(l, l.shared);
        assert.ok(Math.abs(sum - y.cost) < 0.01, `cost ${sum} ${y.cost} ${say}`);
        for (const p of y.build) { const k = Y.balanceOf(p); assert.notEqual(k, key); held.set(k, (held.get(k) ?? (who.held || 0)) + (p.sys.perYear || 1)); }
        assert.equal(new Set(y.build.map(Y.balanceOf)).size, y.build.length, `one balance paid for twice ${say}`);
        if (y.shot) assert.ok(y.shotCost >= 0 && y.shot.way === 'random' && (y.shot.F.slug === 'washington' || !(y.hunt && y.hunt.F.slug === y.shot.F.slug)), say);
      }
    }
  }
  assert.ok(points > 40, `only ${points} points hunts planned`);
});

test('20 years: answers and passes change the plan, and the same hunter gets the same plan', { skip }, () => {
  const { rows, linesOf } = hunter();
  const go = (o) => Y.planYears(rows, { w: P.emptyWants(), linesOf, ...o }).rows.map((y) => (y.hunt ? y.hunt.F.key : ''));
  const one = go({ seed: 1 });
  assert.deepEqual(go({ seed: 1 }), one);
  assert.notDeepEqual(go({ seed: 2 }), one);
  assert.notDeepEqual(go({ seed: 1, budget: 600 }), one);
  assert.ok(!go({ seed: 1, passed: new Set([one[0]]) }).includes(one[0]));
  const near = hunter({ held: 9 });
  assert.notDeepEqual(Y.planYears(near.rows, { w: P.emptyWants(), linesOf: near.linesOf, seed: 1 }).rows.map((y) => (y.hunt ? y.hunt.F.key : '')), one);
});

test('20 years with one state and one animal: no empty years, and points start again after a hunt', { skip }, () => {
  const plan = (slug, group, home = '', held = 0) => { const h = hunter({ slugs: [slug], species: [group], home, held }); return Y.planYears(h.rows, { climb: CLIMB, w: P.emptyWants(), linesOf: h.linesOf, seed: 1 }); };
  const wy = plan('wyoming', 'elk');
  assert.ok(wy.hunts >= 10, `Wyoming elk: ${wy.hunts} hunts`);
  assert.ok(wy.rows.some((y) => y.points >= 5), 'and one hunt worth holding points for');
  assert.ok(wy.rows.filter((y) => y.points !== null).length > 1, 'points are used more than once');
  assert.equal(plan('oregon', 'elk', 'oregon').hunts, 20);
  assert.equal(plan('washington', 'elk', 'washington').hunts, 20);
  assert.ok(plan('wyoming', 'elk', '', 12).hunts >= 10, 'points already held are used too');
});

test('waits come from the agencies: years where they print years, never again where they say so', () => {
  const r = (slug, group, o = {}) => ({ F: { slug, group, wait: o.wait ?? 0 }, way: o.way || 'points', plan: o.sys ? { slug, sys: { id: o.sys, key: o.sys } } : null });
  assert.equal(Y.yearsOut(r('montana', 'moose')), 7);
  assert.equal(Y.yearsOut(r('colorado', 'bighorn sheep')), 5);
  assert.equal(Y.yearsOut(r('colorado', 'bighorn sheep', { way: 'random' })), Infinity, 'desert bighorn');
  assert.equal(Y.yearsOut(r('alaska', 'moose', { way: 'random' })), 0);
  assert.equal(Y.yearsOut(r('nevada', 'bighorn sheep', { wait: 10 })), 10);
  assert.equal(Y.yearsOut(r('nevada', 'moose', { wait: 999 })), Infinity);
  assert.equal(Y.yearsOut(r('wyoming', 'moose')), Infinity);
  assert.equal(Y.yearsOut(r('utah', 'deer', { sys: 'UT-BONUS-LE-DEER' })), 5, 'a record that prints 0');
  assert.equal(Y.yearsOut(r('utah', 'deer', { sys: 'UT-PREF-GENERAL-DEER' })), 0);
  assert.notEqual(Y.waitKey(r('utah', 'deer', { sys: 'UT-BONUS-LE-DEER' })), Y.waitKey(r('utah', 'deer', { sys: 'UT-PREF-GENERAL-DEER' })));
});

test('Montana: deer and elk spend one combination balance; Utah: general deer beside a limited-entry plan', { skip }, () => {
  const mt = hunter({ slugs: ['montana'], species: ['deer', 'elk'] });
  const M = Y.planYears(mt.rows, { w: P.emptyWants(), linesOf: mt.linesOf, seed: 1 });
  assert.ok(M.tracks.filter((p) => p.sys.id === 'MT-NR-COMBO-PREF').length <= 1);
  for (const y of M.rows) assert.ok(y.build.filter((p) => p.sys.id === 'MT-NR-COMBO-PREF').length <= 1);
  const ut = hunter({ slugs: ['utah'], species: ['deer', 'elk'], home: 'utah', held: 3 });
  const U = Y.planYears(ut.rows, { w: P.emptyWants(), linesOf: ut.linesOf, seed: 1 });
  assert.ok(U.rows.some((y) => y.hunt && y.hunt.plan && y.hunt.plan.sys.id === 'UT-PREF-GENERAL-DEER'), 'general deer is planned');
  assert.ok(new Set(U.tracks.filter((p) => /^UT-BONUS-LE-/.test(p.sys.id)).map((p) => p.sys.id)).size <= 1, 'one limited-entry animal');
});

test('Washington permits are long shots beside the general season, with the application as the cost', { skip }, () => {
  const h = hunter({ slugs: ['washington'], species: ['elk', 'moose'], home: 'washington' });
  const rows = h.rows.map((r) => (r.way === 'points' ? { ...r, fit: { ...r.fit, need: null, pct: null, overall: { pct: 5, permits: 5, applications: 100, year: 2025 } } } : r));
  const Q = Y.planYears(rows, { w: P.emptyWants(), linesOf: h.linesOf, seed: 1 });
  const shots = Q.rows.filter((y) => y.shot);
  assert.ok(shots.length > 5, `${shots.length} shots`);
  for (const y of shots) assert.ok(y.shotCost > 0 && y.shotCost < 60, `${y.shot.F.code} ${y.shotCost}`);
  const low = Y.planYears(rows.map((r) => (r.way === 'points' ? { ...r, fit: { need: null, pct: null, under: 1 } } : r)), { w: P.emptyWants(), linesOf: h.linesOf, seed: 1 });
  assert.ok(low.rows.every((y) => !y.shot), 'fewer than 1 in 100 is no long shot');
});

test('hunts only some hunters may use, pursuit-only permits and private-land-only hunts are never suggested', { skip }, () => {
  const never = /mobility|military|veteran|wounded|hopi hunt|PTHFV|guided nonresidents|outfitter allocation|outfitter agreement|pursuit|hound license|\byouth\b|private[- ]lands? only|master hunter|qualifying permit|Fort Carson|Piñon Canyon/i;
  for (const home of ['', ...SLUGS]) {
    const { rows } = hunter({ home });
    assert.deepEqual(rows.filter((r) => r.F.privateOnly === true || never.test(S.wordsOf(r.F))).map((r) => `${r.F.slug} ${r.F.code}`), [], home);
  }
  const codes2 = (slug, home = '') => new Set(hunter({ slugs: [slug], home }).rows.map((r) => r.F.code));
  assert.ok(!codes2('arizona', 'arizona').has('AZ-2026-27-084') && !codes2('california').has('G10') && !codes2('idaho').has('1148') && !codes2('oregon', 'oregon').has('623T3') && !codes2('oregon', 'oregon').has('GEN-ELK-DAMAGE') && !codes2('utah', 'utah').has('EA2000') && !codes2('alaska', 'alaska').has('RX055'));
  assert.ok(![...codes2('colorado')].some((c) => /-(591|142)$/.test(c)), 'Fort Carson and Piñon Canyon');
  assert.ok(codes2('idaho').size > 50 && codes2('oregon', 'oregon').size > 50 && codes2('arizona').has('AZ-2026-27-038'), '“except Camp Navajo” is open to everyone');
});

test('the climb: measured, never downward, and level by level', () => {
  const t = { all: { climb: [0, 0.2, 0.5] }, states: { 'utah|NR': { climb: [0.5, 1, 2] } } };
  assert.equal(Y.climbed(t, 'utah', 'nonresident', 6, 3), 8.0, '6 → 6.5 → 7 → 8');
  assert.equal(Y.climbed(t, 'nowhere', 'resident', 15, 2), 16);
  assert.equal(Y.climbed(null, 'utah', 'resident', 15, 9), 15);
  assert.ok(Object.values(CLIMB.states).every((s) => s.climb.length === 3 && s.climb.every((n) => n >= 0 && n < 1)));
  assert.ok(CLIMB.test.climb[2].off < CLIMB.test.none[2].off, 'closer to what happened than a level that stands still');
});

test('older results: New Mexico’s renumbered hunts, one to one, and Washington’s permits and applications', async () => {
  const O = await import('../src/older-results.mjs');
  const { fitWestern } = await import('../public/js/finder-fit.js');
  const nm = (code, year, name, open, close, more = {}) => ({ code: code.toLowerCase(), hunt_id: code, year, kind: 'draw', species: 'elk', units: ['15'], weapon: 'muzzle', bag_limit: 'MB', name, season_dates: [{ open, close }], odds: [{ no_odds_reason: year === 2027 ? 'New Mexico changed the hunt (new code X)' : null }], ...more });
  const now = nm('ELK-15-M1-MB-PUB', 2027, 'Unit 15: Muzzle', '2027-10-16', '2027-10-20');
  const then = [nm('ELK-3-267', 2026, 'Unit 15: Muzzle', '2026-10-17', '2026-10-21'), nm('ELK-3-268', 2026, 'Unit 15: Muzzle', '2026-10-24', '2026-10-28'), nm('ELK-3-266', 2026, 'Unit 15: Muzzle - Youth Only', '2026-10-17', '2026-10-21')];
  assert.equal(O.renumbered([now, ...then]).get(now.code).hunt_id, 'ELK-3-267');
  assert.equal(O.renumbered([now, ...then, nm('ELK-3-999', 2026, 'Unit 15: Muzzle', '2026-10-17', '2026-10-21')]).size, 0, 'two matches are no match');
  assert.equal(O.renumbered([now, nm('ELK-2-1', 2026, 'Unit 15: Muzzle', '2026-10-17', '2026-10-21', { bag_limit: 'ES' })]).size, 0);
  assert.equal(O.renumbered([{ ...now, odds: [{ no_odds_reason: null }] }, ...then]).size, 0, 'its own result stays');
  assert.equal(O.areaWords('Units 6A & 6C (CWD detected in this area, see page 29): Muzzle / Youth Only'), O.areaWords('Units 6A and 6C (CWD detected in this area. See page 28): Muzzle - Youth Only'));
  assert.notEqual(O.areaWords('Unit 9: Bow'), O.areaWords('Unit 9 Marquez/LBar WMA Only: Bow'));
  const row = O.withOlderRow({ o: [{ r: 'NR', a: null }], hs: null }, then[0], { o: [{ r: 'NR', y: 2026, a: 400, d: 5, pub: null, low: null, lv: [] }], hs: 27 });
  const F0 = { slug: 'new-mexico', open: {}, how: {}, say: {}, kind: 'draw', kinds: ['draw'], points: null, pointsKnown: true };
  const fit = fitWestern(F0, row, { agency: 'NMDOW', hasPoints: false }, 'nonresident', null);
  assert.equal(fit.pct, 1.3);
  assert.deepEqual(fit.older, { year: 2026, hunt: 'ELK-3-267' });
  assert.match(fit.words, /2026 result of hunt ELK-3-267/);
  assert.match(row.hsn, /old number, ELK-3-267/);
  const ov = O.washingtonOverall({ history: [{ years: [{ year: 2024, applicants: 9, tags: 9 }, { year: 2025, applicants: 1802, tags: 1, average_points: 9 }, { year: 2026, applicants: 5, tags: null }] }] });
  assert.deepEqual(ov, { y: 2025, a: 1802, t: 1, avg: 9 });
  const wa = fitWestern({ ...F0, slug: 'washington', pointsKnown: false }, { o: [], ov }, { agency: 'WDFW', hasPoints: true }, 'nonresident', 4);
  assert.equal(wa.pct, null, 'never a chance at these points');
  assert.deepEqual(wa.overall, { pct: 0.1, applications: 1802, permits: 1, year: 2025 });
});

test('a renumbered New Mexico hunt page links to its match, and the public files hold no figure from it', { skip }, async () => {
  const { renderHuntPage } = await import('../src/western-hunt-render.mjs');
  const { codeOf } = await import('../src/western-slugs.mjs').then((m) => ({ codeOf: m.codeSlug }));
  const base = `${ROOT}dist/_data/w/new-mexico/pub/`;
  const get = (f) => JSON.parse(readFileSync(base + f, 'utf8'));
  const code = codeOf('ELK-13-M1-MB-PUB');
  const hunt = get(`${get('index.json').codes[code]}.json`).hunts[code];
  assert.deepEqual(Object.keys(hunt.older_hunt), ['code', 'hunt_id', 'year']);
  assert.ok(get('index.json').codes[hunt.older_hunt.code], 'its page exists');
  const page = renderHuntPage({ site: read('../_data/w/site.json'), meta: get('page.json'), hunt, draws: get('draws.json').records, costs: null, today: TODAY });
  assert.match(page.html, new RegExp(`href="/new-mexico/hunts/${hunt.older_hunt.code}/"`));
});
