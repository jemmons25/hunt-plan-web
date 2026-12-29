// The 20-year plan for a hunting party (public/js/party-years.js, start-years.js). Every plan is audited by hand here: party
// sizes, points, waits, prices and budgets are worked out again from the agencies' printed rules, not with the code under
// test. Run: node --test tests/party-years.test.mjs   (needs a build in dist/)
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
const V = await import('../public/js/party-years.js');
const { partyLimit, partyPoints } = await import('../engine/western/plan.js');
const { speciesMatches } = await import('../engine/western/normalize.js');
const { YEARLY } = await import('../src/point-costs.mjs');
const CLIMB = JSON.parse(readFileSync(`${ROOT}data/point-climb.json`, 'utf8'));

const TODAY = '2026-12-28';
const read = (p) => JSON.parse(readFileSync(`${ROOT}dist/data/${p}`, 'utf8'));
const skip = existsSync(`${ROOT}dist/data/w/party.json`) ? false : 'no build in dist/';
const APP = { oregon: '2027', idaho: '2026' };
const AB = { alaska: 'AK', arizona: 'AZ', california: 'CA', colorado: 'CO', idaho: 'ID', montana: 'MT', nevada: 'NV', 'new-mexico': 'NM', oregon: 'OR', utah: 'UT', washington: 'WA', wyoming: 'WY' };
const SLUGS = Object.keys(AB);
const loaded = new Map();
const docs = new Map();
const rules = skip ? null : read('w/party.json');
const E = { partyPoints, partyLimit, speciesMatches };
if (!skip) {
  for (const slug of SLUGS) {
    const info = { slug, name: slug, hasPoints: !['alaska', 'idaho', 'new-mexico'].includes(slug) };
    const packed = APP[slug] ? null : read(`w/${slug}/index.json`);
    loaded.set(slug, { slug, kind: 'ok', info, records: packed ? statePool(packed, info, { today: TODAY }).records : read(`${slug}/${APP[slug]}.json`).hunts.map((h) => fromAppHunt(h, info)) });
    docs.set(slug, read(`w/${slug}/costs.json`));
  }
}

// Every hunt of the free data with a made-up draw level, as in tests/start.test.mjs. A third of the levels are "lowest drawn".
const level = (F) => { const n = Math.floor(Y.spin(5, F.key) * 24); return n > 21 ? null : n; };
const hunter = ({ slugs = SLUGS, species = [], home = '', held = 0 }) => {
  const m = S.sortHunts({ loaded: new Map(slugs.map((s) => [s, loaded.get(s)])), docs, table: YEARLY, species, residency: (s) => (home === s ? 'resident' : 'nonresident'), today: TODAY });
  const fit = (F) => ({ need: level(F), needKind: Y.spin(9, F.key) < 0.33 ? 'lowest' : 'half', pct: level(F) === null ? null : 60 - level(F) * 2, years: level(F), group: 'x' });
  return { rows: P.candidates(m, { fit, paid: () => null, held: () => held, cost: m.costOf }), linesOf: (F, r) => (m.costOf(F, r) || {}).lines };
};
const kept = new Map();
const listOf = (o) => { const k = JSON.stringify({ ...o, held: 0 }); if (!kept.has(k)) kept.set(k, hunter(o)); const { rows, linesOf } = kept.get(k); return { rows: rows.map((r) => ({ ...r, held: r.held === null ? null : o.held })), linesOf }; };
const mk = (name, home, held = 0, { begin = 0, budget = null, slugs, species } = {}) => ({ id: name, name, home, begin, budget, held, member: { id: name, name, home_state: AB[home] || 'TX', points: {} }, ...listOf({ home, held, slugs, species }) });
const build = (people, o = {}) => V.planParty(people, { rules, E, bySlug: AB, climb: CLIMB, w: P.emptyWants(), ...o });

/* ------------------------------------------------- the rules, by hand -- */

/** Years out after a hunt, from the agencies' own pages (see start-years.js for the sources). */
function waitAfter(r) {
  const { slug: s, group: g, wait } = r.F;
  const sys = r.plan ? r.plan.sys.id : '';
  if (wait >= 99) return Infinity;
  if (s === 'utah' && r.plan) return Math.max(wait || 0, /OIAL/.test(sys) ? Infinity : /LE-DEER|LE-ELK$|EWE-SHEEP/.test(sys) && !/TURKEY/.test(sys) ? 5 : /LE-PRONGHORN|BEAR/.test(sys) ? 2 : 0);
  if (s === 'montana' && ['moose', 'bighorn sheep', 'mountain goat'].includes(g)) return 7;
  if (s === 'colorado' && ['bighorn sheep', 'mountain goat'].includes(g) && r.way === 'points') return 5;
  if (s === 'alaska' && g !== 'bison') return wait || 0;
  if (s === 'nevada' && wait > 0) return wait;
  if (['bighorn sheep', 'mountain goat', 'moose', 'bison'].includes(g)) return Infinity;
  return s === 'idaho' && r.way === 'random' ? 1 : wait || 0;
}
const sameWait = (a, b) => a.F.slug === b.F.slug && a.F.group === b.F.group && (a.F.slug !== 'utah' || ((a.plan || {}).sys || {}).id === ((b.plan || {}).sys || {}).id);
const inside = (a, t, b, u) => sameWait(a, b) && u - t <= waitAfter(a) && !(a.F.slug === 'idaho' && b.way === 'open' && waitAfter(a) === 1);
/** The largest party each agency prints for the animal: 0 = none taken, Infinity = no number printed. */
function largest(r) {
  const { slug: s, group: g } = r.F;
  const sys = r.plan ? r.plan.sys.id : '';
  const big = ['deer', 'elk', 'pronghorn'].includes(g);
  return {
    alaska: () => 2, arizona: () => 4, montana: () => 5, nevada: () => Infinity,
    oregon: () => (['bighorn sheep', 'mountain goat'].includes(g) ? 0 : Infinity),
    idaho: () => (big ? 4 : g === 'turkey' ? 0 : 2),
    california: () => (g === 'deer' ? 6 : g === 'elk' || g === 'pronghorn' ? 2 : 0),
    colorado: () => (g === 'moose' || (g === 'bighorn sheep' && r.way !== 'points') ? 0 : ['bighorn sheep', 'mountain goat'].includes(g) ? 2 : Infinity),
    'new-mexico': () => (big || g === 'barbary sheep' || g === 'javelina' ? 4 : g === 'bear' || g === 'bighorn sheep' ? 1 : 2),
    utah: () => (/OIAL|BEAR|EWE-SHEEP/.test(sys) || !r.plan ? 0 : 4),
    washington: () => (g === 'deer' || g === 'elk' ? 8 : g === 'turkey' ? 4 : 2),
    wyoming: () => (big ? 6 : 1),
  }[s]();
}
const ONE_SIDE = { wyoming: () => true, california: (g) => g !== 'deer', colorado: (g) => g === 'bighorn sheep' || g === 'mountain goat', nevada: (g) => g !== 'deer' };
/** The party's points by each agency's printed arithmetic. */
function together(slug, id, list) {
  const avg = list.reduce((a, b) => a + b, 0) / list.length;
  const near = (x, half) => (Math.abs(x - Math.floor(x) - 0.5) < 1e-7 ? Math.floor(x) + (half === 'up' ? 1 : 0) : Math.round(x));
  if (slug === 'colorado') return Math.min(...list);
  if (slug === 'utah') return Math.floor(avg + 1e-9);
  if (slug === 'wyoming') return Math.round(avg * 1e4) / 1e4;
  if (slug === 'california' || slug === 'washington') return avg;
  if (slug === 'montana' && /COMBO/.test(id)) return Math.round(avg * 1e3) / 1e3;
  return near(avg, slug === 'arizona' ? 'up' : 'down');
}
function needed(r, t, climb) {
  let n = r.fit.need + (r.fit.needKind === 'lowest' ? 1 : 0);
  if (!n || !climb) return n;
  const first = n;
  const c = (climb.states[`${r.F.slug}|${r.res === 'nonresident' ? 'NR' : 'R'}`] || climb.all).climb;
  for (let i = 0; i < t; i++) n += n < 7 ? c[0] : n < 15 ? c[1] : c[2];
  return Math.max(first, Math.round(n));
}
const bal = (plan) => `${plan.slug}|${plan.sys.key}`;
const license = (F) => Y.sameTag(F);
const canPlan = (r) => r.total !== null && !(r.F.slug === 'alaska' && r.res === 'nonresident' && ['bear', 'bighorn sheep', 'mountain goat'].includes(r.F.group));

const count = { shared: 0, points: 0, own: 0, repeats: 0 };
/** Checks a whole plan. `loose`: hunts were settled by hand, so where hunts repeat is the user's own choice. */
function audit(people, R, { climb = CLIMB, every = 1, apart = 'own', off = new Set(), past = null, loose = false, say = '' } = {}) {
  assert.equal(R.rows.length, 20, say);
  const story = new Map(people.map((p) => [p.id, R.rows.filter((y) => y.each[p.id].hunt).map((y) => [y.t, y.each[p.id].hunt])]));
  const history = (p) => ((past && past.own.get(p.id)) || []).map((h) => [h.t, p.rows.find((r) => r.F.key === h.key)]);
  const before = new Map(); // `${person}|${year}` → their points in the balance used that year
  for (const p of people) {
    const mine = [...history(p), ...story.get(p.id)];
    for (const [t, a] of mine) for (const [u, b] of mine) if (t < u) assert.ok(!inside(a, t, b, u), `${say} ${p.id}: ${b.F.key} in year ${u} is inside the wait after ${a.F.key} in year ${t}`);
    const lines = (r) => (p.linesOf(r.F, r.res) || []).filter((l) => !l.owned).map((l) => ({ ...l, once: l.item === 'license' && !l.species && l.once_per_year }));
    const plans = new Map(R.rows.flatMap((y) => [...y.each[p.id].build, ...(y.each[p.id].points !== null ? [y.each[p.id].hunt.plan] : [])]).map((x) => [bal(x), x]));
    // Each balance walked year by year: +points when bought, zero after a use, closed while waiting.
    for (const [k, plan] of plans) {
      const per = plan.sys.perYear || 1;
      const uses = story.get(p.id).filter(([, r]) => r.way === 'points' && bal(r.plan) === k).map(([t]) => t);
      assert.ok(uses.length, `${say} ${p.id}: ${k} points no hunt uses`);
      // A hunt whose level is 0 needs no points, so nothing is bought for it.
      const paid = story.get(p.id).filter(([t, r]) => uses.includes(t) && needed(r, t, climb) > 0).map(([t]) => t);
      let have = p.held;
      let shut = 0;
      for (const [t, r] of history(p)) if (r.way === 'points' && bal(r.plan) === k && waitAfter(r)) shut = Math.max(shut, t + waitAfter(r) + 1);
      for (const y of R.rows) {
        const m = y.each[p.id];
        const bought = m.build.filter((x) => bal(x) === k).length;
        const due = y.t >= p.begin && y.t >= shut && !uses.includes(y.t) && y.t < Math.max(-1, ...paid);
        assert.equal(bought, due ? 1 : 0, `${say} ${p.id} year ${y.t}: ${k} bought ${bought} times`);
        if (uses.includes(y.t)) {
          assert.equal(m.hunt.held, p.held);
          before.set(`${p.id}|${y.t}`, have);
          assert.ok(Math.abs(m.points - have) < 1e-9, `${say} ${p.id} year ${y.t}: ${m.points} points, by hand ${have}`);
          have = 0;
          shut = y.t + (waitAfter(m.hunt) || 0) + 1;
        } else if (bought) have = Math.min(have + per, plan.sys.cap ?? Infinity);
      }
    }
    for (const y of R.rows) {
      const m = y.each[p.id];
      assert.equal(m.on, y.t >= p.begin);
      if (!m.on) { assert.ok(!m.hunt && !m.build.length && m.cost === 0, `${say} ${p.id} does something before the first year`); continue; }
      const once = new Set();
      let sum = 0;
      for (const [l, shared] of [...(m.hunt ? lines(m.hunt).map((x) => [x, x.once]) : []), ...m.build.flatMap((x) => x.waiting).map((x) => [x, x.shared])]) { if (shared && once.has(l.cost_id)) continue; if (shared) once.add(l.cost_id); sum += l.amount; }
      assert.ok(Math.abs(sum - m.cost) < 0.01, `${say} ${p.id} year ${y.t}: ${m.cost}, added up ${sum}`);
      if (p.budget) assert.ok(m.cost <= p.budget, `${say} ${p.id} year ${y.t}: $${m.cost} is over $${p.budget}`);
      if (m.hunt) {
        const r = p.rows.find((x) => x.F.key === m.hunt.F.key);
        assert.ok(r && r.res === (p.home === r.F.slug ? 'resident' : 'nonresident') && r.F.open[r.res === 'resident' ? 'R' : 'NR'] !== false, `${say} ${p.id}: ${m.hunt.F.key} is not open to them`);
        if (!m.together) {
          count.own += 1;
          assert.ok(!y.hunt, `${say}: ${p.id} is away from the shared hunt`);
          if (people.length > 1) assert.equal(loose || apart, loose || 'own');
          if (m.points !== null) assert.ok(m.points >= needed(m.hunt, y.t, climb), `${say} ${p.id} year ${y.t}: own hunt not reached`);
        }
      }
    }
    assert.equal(R.totals[p.id].hunts, story.get(p.id).length);
    assert.ok(Math.abs(R.totals[p.id].cost - R.rows.reduce((n, y) => n + y.each[p.id].cost, 0)) < 0.01);
  }
  for (const y of R.rows) {
    if (!y.hunt) continue;
    count.shared += 1;
    const at = `${say} year ${y.t} ${y.hunt.F.key}`;
    const crew = people.filter((p) => p.begin <= y.t);
    if (!loose) assert.ok(y.t % every === 0 && !off.has(y.t), at);
    assert.ok(crew.length > 1, at);
    for (const p of people) assert.equal(y.each[p.id].together, crew.includes(p), at);
    const rows = crew.map((p) => p.rows.find((r) => r.F.key === y.hunt.F.key));
    const drawn = rows.filter((r) => r.way !== 'open');
    const F = y.hunt.F;
    if (drawn.length) {
      assert.ok(rows.every((r) => crew.length <= largest(r)), `${at}: ${crew.length} is more than the agency takes`);
      if (ONE_SIDE[F.slug] && ONE_SIDE[F.slug](F.group)) assert.equal(new Set(rows.map((r) => r.res)).size, 1, `${at}: a mixed party`);
      if (F.slug === 'california' && F.group !== 'deer') assert.ok(rows.every((r) => r.res === 'resident'), at);
      if (F.slug === 'nevada') assert.match(`${F.species} ${F.name} ${y.hunt.plan.sys.species}`, /mule deer|antlerless|shorter than ears|does?\b/i, at);
      if (F.slug === 'oregon') assert.doesNotMatch(`${F.name}`, /premium/i, at);
      const T = F.tags || {};
      if (T.total > 0) assert.ok(T.total >= crew.length, `${at}: ${T.total} tags for ${crew.length}`);
      for (const res of ['resident', 'nonresident']) if (T[res] > 0) assert.ok(T[res] >= drawn.filter((r) => r.res === res).length, `${at}: ${res} tags`);
    }
    if (y.hunt.way === 'random') assert.ok(drawn.every((r) => r.way === 'random' && r.fit.pct >= 50), at);
    if (drawn.some((r) => r.way === 'points')) {
      count.points += 1;
      assert.equal(y.hunt.way, 'points', at);
      assert.equal(new Set(rows.map((r) => `${r.way}|${r.res}`)).size, 1, `${at}: residents and nonresidents on one points hunt`);
      const each = crew.map((p) => before.get(`${p.id}|${y.t}`));
      const all = together(F.slug, y.hunt.plan.sys.id, each);
      assert.ok(Math.abs(y.points - all) < 1e-3, `${at}: the party has ${y.points}, by hand ${all} from ${each}`);
      const need = needed(y.hunt, y.t, climb);
      assert.equal(y.need, need, at);
      assert.ok(all >= need - 1e-6, `${at}: ${all} of ${need} points`);
    }
  }
  if (loose) return;
  // Joe's rule: another state twice only when neither home nor a state not in the plan could have filled the year.
  const check = (hunts, rowsOf, homes, spare, hist, who) => {
    const visited = new Set([...hunts.map(([, r]) => r.F.slug), ...hist.map((h) => h.slug)]);
    for (const [t, r] of hunts) {
      if (homes.has(r.F.slug) || !(hist.some((h) => h.slug === r.F.slug) || hunts.some(([u, x]) => u !== t && x.F.slug === r.F.slug))) continue;
      if (who && R.rows[t].hunt) continue; // the shared plan's own repeat
      count.repeats += 1;
      const better = rowsOf(t).find((x) => x.way === 'open' && canPlan(x) && (homes.has(x.F.slug) || !visited.has(x.F.slug)) && !hunts.some(([, h]) => license(h.F) === license(x.F) || inside(x, 0, h, 0)) && !waitAfter(x) && !hunts.some(([u, h]) => inside(h, u, x, t)) && x.total <= spare(t));
      assert.ok(!better, `${say} ${who || 'together'} year ${t}: ${r.F.key} comes back to ${r.F.slug} while ${better && better.F.key} could fill it`);
    }
  };
  const built = (p, t) => R.rows[t].each[p.id].build.flatMap((x) => x.waiting).reduce((n, l) => n + l.amount, 0);
  const homes = new Set(people.map((p) => p.home).filter(Boolean));
  if (people.length > 1) check(R.rows.filter((y) => y.hunt).map((y) => [y.t, y.hunt]), (t) => R.joint.rows.filter((r) => r.when(t)), homes, (t) => Math.min(...people.map((p) => (p.budget || Infinity) - built(p, t))), past ? past.together : [], '');
  for (const p of people) check(story.get(p.id), () => p.rows, new Set([p.home].filter(Boolean)), (t) => (p.budget || Infinity) - built(p, t), past ? past.own.get(p.id) || [] : [], p.id);
}
const flat = (R) => JSON.stringify(R.rows.map((y) => [y.t, y.hunt && y.hunt.F.key, y.points, Object.entries(y.each).map(([id, m]) => [id, m.together, m.hunt && m.hunt.F.key, m.points, m.cost, m.build.map(bal).sort()])]));
const lockAll = (R, people, keep = () => true) => ({ together: new Map(R.rows.filter((y) => y.hunt && keep(y.t)).map((y) => [y.t, saved(y.hunt)])), own: new Map(people.map((p) => [p.id, new Map(R.rows.filter((y) => y.each[p.id].hunt && !y.each[p.id].together && keep(y.t)).map((y) => [y.t, saved(y.each[p.id].hunt)]))])) });
const saved = (r) => ({ key: r.F.key, slug: r.F.slug, group: r.F.group, code: r.F.code, name: r.F.name, way: r.way });

const PARTIES = skip ? {} : {
  three: () => [mk('A', 'oregon', 8), mk('B', 'oregon', 2), mk('C', 'oregon', 0)],
  mixed: () => [mk('A', 'oregon', 8), mk('B', 'idaho', 2)],
  mixedBudget: () => [mk('A', 'utah', 3, { budget: 1500 }), mk('B', 'colorado', 6, { budget: 1100 }), mk('C', 'texas', 0)],
  kid: () => [mk('A', 'utah', 5, { budget: 1500 }), mk('B', 'utah', 0, { budget: 1200 }), mk('Kid', 'utah', 0, { begin: 4, budget: 1500 })],
  late: () => [mk('A', 'arizona', 4, { begin: 2 }), mk('B', 'arizona', 1, { begin: 7 })],
  none: () => [mk('A', 'texas'), mk('B', 'texas')],
  many: () => [mk('A', 'wyoming', 20), mk('B', 'wyoming', 17), mk('C', 'wyoming', 25)],
  tiny: () => [mk('A', 'oregon', 3, { budget: 150 }), mk('B', 'oregon', 1, { budget: 200 })],
  one: () => [mk('A', 'texas', 4, { slugs: ['montana'] }), mk('B', 'texas', 1, { slugs: ['montana'] })],
  elk: () => [mk('A', 'texas', 4, { slugs: ['wyoming', 'colorado', 'arizona'], species: ['elk'] }), mk('B', 'texas', 1, { slugs: ['wyoming', 'colorado', 'arizona'], species: ['elk'] })],
};

for (const [name, make] of Object.entries(PARTIES)) {
  test(`${name}: every hunt, point, wait and price holds up by hand`, () => {
    const people = make();
    for (const every of [1, 2, 3, 5]) for (const [apart, seed] of [['own', 1], ['own', 7], ['rest', 2]]) {
      const climb = seed === 7 ? null : CLIMB;
      const R = build(people, { every, apart, seed, climb });
      audit(people, R, { every, apart, climb, say: `${name} every ${every} ${apart} seed ${seed}` });
      assert.equal(R.lost.length, 0);
    }
  });
}
test('the audits above looked at enough', { skip }, () => {
  assert.ok(count.shared > 500 && count.points > 150 && count.own > 500 && count.repeats > 10, JSON.stringify(count));
});

test('different states, with home between them; two home states both count; one state still gives a full plan', { skip }, () => {
  const R = build(PARTIES.three());
  const slugs = R.rows.map((y) => y.hunt && y.hunt.F.slug);
  assert.ok(slugs.every(Boolean) && new Set(slugs).size >= 9, slugs.join());
  const away = slugs.filter((s) => s !== 'oregon');
  assert.equal(new Set(away).size, away.length);
  assert.ok(slugs.slice(0, 10).includes('oregon') && slugs.slice(10).includes('oregon'));
  const M = build(PARTIES.mixed()).rows.map((y) => y.hunt && y.hunt.F.slug);
  for (const s of ['oregon', 'idaho']) assert.ok(M.filter((x) => x === s).length > 1, `${s} is a home state: ${M}`);
  assert.ok(build(PARTIES.one()).rows.every((y) => y.hunt), 'one state picked');
});

test('the same people get the same plan, another seed another one', { skip }, () => {
  const people = PARTIES.mixed();
  const a = flat(build(people, { every: 2 }));
  build(people, { every: 3, seed: 5 });
  assert.equal(flat(build(people, { every: 2 })), a);
  assert.equal(flat(build(PARTIES.mixed(), { every: 2 })), a);
  assert.notEqual(flat(build(people, { every: 2, seed: 2 })), a);
});

test('settled hunts: the same plan back when frozen, and in their years through a rebuild', { skip }, () => {
  for (const name of ['three', 'mixed', 'mixedBudget', 'kid', 'late', 'many', 'tiny', 'elk']) for (const every of [1, 2]) {
    const people = PARTIES[name]();
    const R = build(people, { every });
    const say = `${name} every ${every}`;
    const F = build(people, { every, frozen: true, locked: lockAll(R, people) });
    assert.equal(flat(F), flat(R), say);
    assert.equal(F.lost.length, 0);
    for (const keep of [(t) => t % 4 === 1, (t) => t > 11, (t) => t % 3 === 0]) for (const [other, seed] of [[3 - every, 9]]) {
      const locked = lockAll(R, people, keep);
      const Q = build(people, { every: other, seed, locked });
      for (const [t, h] of locked.together) assert.equal(Q.rows[t].hunt && Q.rows[t].hunt.F.key, h.key, `${say} year ${t}`);
      for (const [id, m] of locked.own) for (const [t, h] of m) assert.equal(Q.rows[t].each[id].hunt && Q.rows[t].each[id].hunt.F.key, h.key, `${say} ${id} year ${t}`);
      assert.equal(Q.lost.length, 0, say);
      audit(people, Q, { every: other, loose: true, say: `${say}, rebuilt every ${other} seed ${seed}` });
    }
  }
});

test('a settled hunt that is gone, or that stands in someone else’s way, is said and never dropped in silence', { skip }, () => {
  const people = PARTIES.kid();
  const R = build(people);
  const gone = { key: 'x', slug: 'utah', group: 'deer', code: 'none', name: 'none' };
  const h = saved(R.rows[5].hunt);
  const Q = build(people, { locked: { together: new Map([[3, gone], [5, h]]), own: new Map([['A', new Map([[5, saved(people[0].rows.find((r) => r.way === 'open'))]])], ['Kid', new Map([[1, h]])]]) } });
  assert.deepEqual(Q.lost.map((x) => [x.t, x.id]).sort((a, b) => a[0] - b[0] || String(a[1]).localeCompare(b[1])), [[1, 'Kid'], [3, null], [5, 'A']]);
  assert.equal(Q.rows[5].hunt.F.key, h.key);
});

test('years nobody hunts together', { skip }, () => {
  const people = PARTIES.three();
  const off = new Set([0, 4, 5]);
  for (const apart of ['own', 'rest']) {
    const R = build(people, { off, apart });
    for (const t of off) { assert.equal(R.rows[t].hunt, null); assert.equal(people.every((p) => !!R.rows[t].each[p.id].hunt), apart === 'own'); }
    audit(people, R, { off, apart, say: `off ${apart}` });
  }
});

test('the years before: a state hunted counts as visited, its wait applies, to the shared hunts and each person’s', { skip }, () => {
  for (const name of ['three', 'mixed', 'none']) {
    const people = PARTIES[name]();
    const pick = (slug, group, p = people[0]) => ({ ...saved(p.rows.find((r) => r.F.slug === slug && r.F.group === group && r.way === 'points')) });
    // Together in Wyoming last year; the first person drew a moose in Montana two years ago and a Utah elk last year.
    const w = { ...pick('wyoming', 'pronghorn'), t: -2 };
    const past = { together: [w], own: new Map(people.map((p, i) => [p.id, i ? [w] : [w, { ...pick('montana', 'moose'), t: -1 }, { ...pick('utah', 'elk'), t: -1 }, { ...pick('colorado', 'mountain goat'), t: -3 }]])) };
    for (const every of [1, 2]) for (const seed of [1, 2, 3, 4]) {
      const R = build(people, { past, every, seed });
      audit(people, R, { past, every, say: `past ${name} every ${every} seed ${seed}` });
      if (name === 'three') assert.ok(!R.rows.some((y) => y.hunt && y.hunt.F.slug === 'wyoming'), 'Wyoming again');
    }
  }
});

test('one person alone gets the /start/ plan', { skip }, () => {
  for (const [home, held, budget] of [['oregon', 5, null], ['texas', 0, 900], ['utah', 12, 2000]]) for (const every of [1, 3]) {
    const p = mk('A', home, held, { budget });
    const R = build([p], { every, seed: 4 });
    const alone = Y.planYears(p.rows, { years: 20, every, budget, w: P.emptyWants(), seed: 4, climb: CLIMB, linesOf: p.linesOf, home: new Set([home]) });
    const see = (y) => [y.t, y.hunt && y.hunt.F.key, y.points, y.need, y.again, y.shot && y.shot.F.key, y.shotCost, y.build.map(bal), y.cost];
    assert.deepEqual(R.rows.map((y) => see({ t: y.t, ...y.each.A })), alone.rows.map(see));
    audit([p], R, { every, say: `alone ${home}` });
  }
});

test('twelve people, and six in under 3 seconds', { skip }, () => {
  const homes = ['oregon', 'idaho', 'utah', 'oregon', 'texas', 'oregon'];
  const six = homes.map((h, i) => mk(`P${i}`, h, i));
  const t0 = performance.now();
  const R = build(six, { every: 2 });
  assert.ok(performance.now() - t0 < 3000, `${performance.now() - t0} ms`);
  audit(six, R, { every: 2, say: 'six' });
  for (const all of [homes, ['oregon']]) {
    const people = Array.from({ length: 12 }, (_, i) => mk(`P${i}`, all[i % all.length], i % 5, { begin: i > 9 ? 3 : 0 }));
    const Q = build(people, { every: 3, apart: 'own' });
    assert.ok(Q.rows.filter((y) => y.hunt).length >= 6);
    audit(people, Q, { every: 3, say: 'twelve' });
  }
});

/** The same people with only the settled hunts in their lists: a frozen plan looks at no others. */
const only = (people, locked) => { const keys = new Set([locked.together, ...locked.own.values()].flatMap((m) => [...m.values()].map((h) => h.key))); return people.map((p) => ({ ...p, byKey: null, rows: p.rows.filter((r) => keys.has(r.F.key)) })); };
test('every hunt offered for a year can really be put there', { skip }, () => {
  let tried = 0;
  for (const name of ['three', 'mixedBudget', 'kid', 'tiny', 'elk']) {
    const people = PARTIES[name]();
    const R = build(people, { every: 2 });
    for (const t of [0, 3, 6, 9, 14, 19]) for (const who of [null, people[0].id, people[people.length - 1].id]) {
      const list = V.choices(people, R, t, { who, climb: CLIMB, w: P.emptyWants() });
      if (who && people.find((p) => p.id === who).begin > t) { assert.deepEqual(list, []); continue; }
      if (name === 'three') assert.ok(list.length > 3, `${name} ${t} ${who}: ${list.length}`);
      assert.ok(!list.some((x) => { const now = who ? R.rows[t].each[who].hunt : R.rows[t].hunt; return now && license(now.F) === license(x.r.F); }));
      for (const { r, points } of list) {
        tried += 1;
        const locked = lockAll(R, people, (u) => u !== t);
        if (who) { for (const p of people) if (p.id !== who && R.rows[t].each[p.id].hunt && !R.rows[t].each[p.id].together) locked.own.get(p.id).set(t, saved(R.rows[t].each[p.id].hunt)); locked.own.get(who).set(t, saved(r)); } else locked.together.set(t, saved(r));
        const Q = build(only(people, locked), { every: 2, frozen: true, locked });
        const say = `${name} year ${t} ${who || 'together'} ${r.F.key}`;
        assert.equal(Q.lost.length, 0, say);
        assert.equal((who ? Q.rows[t].each[who] : Q.rows[t]).hunt.F.key, r.F.key, say);
        assert.equal((who ? Q.rows[t].each[who] : Q.rows[t]).points, points, say);
        audit(people, Q, { every: 2, loose: true, say });
      }
    }
  }
  assert.ok(tried > 300, `${tried} tried`);
});
