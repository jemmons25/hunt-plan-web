// The 20-year plan for a whole hunting party (/party-plan/, docs/PARTY-PLAN.md). No DOM (tests/party-years.test.mjs).
//
// Each person has their own list of hunts, points and prices (start-core.js, start-picks.js), read exactly as /start/ does
// for one hunter. Three steps:
//   1. jointHunts(): the hunts everyone hunting that year can do together. A hunt with no drawing must be open to each of
//      them; a drawing must take their party (people.js partyResult, the agency's own rule); a points hunt goes by the
//      party's points, worked out by that rule from each member's.
//   2. planYears() picks the shared hunts, with the party as one hunter: the price that counts is the member who pays most.
//   3. planYears() again for each person, around the shared hunts: which points they must buy for them and when, and, in
//      the years apart, a hunt of their own.
// A drawing's figures are never blended: residents and nonresidents each keep their own, and the lowest one is used.
import { partyResult } from './people.js';
import { askOf, sideTags } from './finder-fit.js';
import { balanceOf, climbed, inWait, isSmall, openAgain, plannable, planYears, sameTag, waitKey } from './start-years.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const YEARS = 20;
export const MAX_PEOPLE = 12;

/** Years in which the same people hunt: [{ from, to, who: [index] }]. `begin` = the first year each one hunts. */
export function stretches(people, years) {
  const starts = [...new Set([0, ...people.map((p) => p.begin || 0)])].filter((t) => t < years).sort((a, b) => a - b);
  return starts.map((from, i) => ({ from, to: (starts[i + 1] ?? years) - 1, who: people.map((p, k) => k).filter((k) => (people[k].begin || 0) <= from) }));
}

/**
 * The hunts a party can do together, as planYears() rows: { rows, linesOf, no: Map(reason → { n, slugs }) }.
 * people: [{ id, name, begin, member: the profile's hunter, rows: candidates(), linesOf }]
 * settled: each person's own hunts that are settled, [[t, row]] by their place in `people` (t < 0 = hunted before the plan):
 *         a shared hunt keeps clear of their waiting periods and of the points kept for them.
 * rules:  /data/w/party.json   E: the engine's party arithmetic (people-ui.js loadPartyRules)   bySlug: slug → postal code
 */
export function jointHunts(people, { rules, E, bySlug, years = YEARS, settled = [] }) {
  const lists = people.map((p) => p.byKey || (p.byKey = new Map(p.rows.map((r) => [r.F.key, r]))));
  const rows = [];
  const no = new Map();
  const lines = new Map();
  const refuse = (reason, F) => { if (!reason) return; const at = no.get(reason) || { n: 0, slugs: new Set() }; at.n += 1; at.slugs.add(F.slug); no.set(reason, at); };
  const own1 = people.map((p, k) => settled[k] || []);
  const anySettled = own1.some((l) => l.length);
  const clash = (k, r, t) => own1[k].some(([u, x]) => inWait(x, u, r, t) || inWait(r, t, x, u) || (u > t && x.way === 'points' && r.way === 'points' && balanceOf(x.plan) === balanceOf(r.plan)));
  for (const s of stretches(people, years)) {
    const crew = s.who.map((k) => people[k]);
    if (crew.length < 2) continue;
    const when = (t) => t >= s.from && t <= s.to;
    const members = crew.map((p) => p.member);
    const crews = new Map(); // one balance and residency → the party's arithmetic, one for all of its hunts
    for (const first of crew[0].rows) {
      const own = s.who.map((k) => lists[k].get(first.F.key));
      if (own.some((r) => !r || r.total === null)) continue;
      const F = first.F;
      const most = own.reduce((a, b) => (b.total > a.total ? b : a));
      const base = { ...most, when, who: s.who, each: new Map(s.who.map((k, i) => [people[k].id, own[i]])), ...(anySettled ? { busy: (t) => s.who.some((k, i) => clash(k, own[i], t)) } : {}) };
      const drawn = own.filter((r) => r.way !== 'open');
      const add = (r) => { rows.push(r); if (!lines.has(F.key) || lines.get(F.key).total < most.total) lines.set(F.key, { total: most.total, lines: people[s.who[own.indexOf(most)]].linesOf(F, most.res) }); };
      if (!drawn.length) { add({ ...base, way: 'open', plan: null, fit: most.fit, held: null }); continue; }
      const points = own.every((r) => r.way === 'points' && r.plan && r.plan.sys.key === own[0].plan.sys.key && r.res === own[0].res);
      if (!points && drawn.some((r) => r.way === 'points')) { if (new Set(own.map((r) => r.res)).size > 1) refuse('Residents and nonresidents are drawn from separate tags, so HuntPlan does not place this points hunt for a mixed party.', F); continue; }
      const state = rules.states[bySlug[F.slug]] || Object.values(rules.states).find((x) => x.slug === F.slug);
      if (!state) { refuse('HuntPlan has no party rule for this state.', F); continue; }
      const ask = askOf(F, points ? own[0].plan.sys : null);
      const held = own.map((r) => r.held ?? 0);
      const said = partyResult(state, members, { ...ask, points: held }, E);
      if (said.ok !== true) { refuse(said.reason, F); continue; }
      // Together means a tag for everyone, also where the agency's text doesn't say what it does with a party the tags don't cover.
      const tags = [[F.tags && F.tags.total, crew.length], ...['resident', 'nonresident'].map((x) => [sideTags(F)[x === 'resident' ? 'R' : 'NR'], drawn.filter((r) => r.res === x).length])].find(([n, of], i) => isNum(n) && (n > 0 || i > 0) && n < of);
      if (tags) { refuse('This hunt has fewer tags than your party has people.', F); continue; }
      // Oregon prints no nonresident number, only the most they can get: 5% of a hunt's deer and elk tags, 3% of pronghorn.
      const away = drawn.filter((r) => r.res === 'nonresident').length;
      const share = F.slug === 'oregon' ? { deer: 0.05, elk: 0.05, pronghorn: 0.03 }[F.group] : null;
      if (share && away && isNum(F.tags && F.tags.total) && Math.floor(F.tags.total * share) < away) { refuse(`Oregon gives nonresidents at most ${share * 100}% of a hunt’s ${F.group} tags, which is fewer than your party needs.`, F); continue; }
      // Fewer tags went out last time, to that member's own residency, than the party needs there.
      const drew = (r) => (points ? (r.fit && r.fit.level ? r.fit.level.all : null) : r.fit ? r.fit.drawn : null);
      if (drawn.some((r) => isNum(drew(r)) && drew(r) < drawn.filter((x) => x.res === r.res).length)) { refuse('Fewer hunters drew last time than your party has.', F); continue; }
      if (!points) {
        const worst = drawn.reduce((a, b) => ((b.fit && isNum(b.fit.pct) ? b.fit.pct : -1) < (a.fit && isNum(a.fit.pct) ? a.fit.pct : -1) ? b : a));
        add({ ...base, way: 'random', plan: null, fit: worst.fit, held: null });
        continue;
      }
      const sys = own[0].plan.sys;
      const k = `${sys.key}|${own[0].res}`;
      if (!crews.has(k)) {
        const seen = new Map();
        // The party in a year is whoever hunts by then: null = not yet.
        const join = (all) => {
          const key = all.join('|');
          if (!seen.has(key)) {
            const who = all.map((n, i) => i).filter((i) => all[i] !== null);
            const x = who.length > 1 ? partyResult(state, who.map((i) => people[i].member), { ...ask, tags: null, tagsR: null, tagsNR: null, points: who.map((i) => all[i]) }, E) : { ok: false };
            seen.set(key, x.ok === true ? x.points : null);
          }
          return seen.get(key);
        };
        const each = people.map((p, i) => {
          const r = lists[i].get(F.key);
          const mine = r ? own1[i].filter(([, x]) => waitKey(x) === waitKey(r)) : [];
          return { held: (r && r.held) ?? 0, begin: p.begin || 0, idle: Math.max(0, ...mine.filter(([u]) => u < 0).map(([u, x]) => openAgain(x, u))), uses: r ? own1[i].filter(([u, x]) => u >= 0 && x.way === 'points' && balanceOf(x.plan) === balanceOf(r.plan)).map(([u, x]) => ({ t: u, from: Math.max(u + 1, openAgain(x, u)) })) : [] };
        });
        crews.set(k, { members: each, join });
      }
      add({ ...base, way: 'points', plan: most.plan, fit: most.fit, held: said.points, drain: Math.max(0, Math.max(...held) - said.points), crew: crews.get(k) });
    }
  }
  return { rows, no, linesOf: (F) => (lines.get(F.key) || {}).lines };
}

/** The first year each member would reach this points hunt applying alone, or null within `years`: { id: t }. */
export function aloneYears(row, { climb = null, years = YEARS, begins = {} } = {}) {
  const out = {};
  for (const [id, r] of row.each) {
    if (r.way !== 'points' || !r.plan || !r.fit || !isNum(r.fit.need)) continue;
    const need = r.fit.need + (r.fit.needKind === 'lowest' ? 1 : 0);
    const { perYear = 1, cap } = r.plan.sys;
    const begin = begins[id] || 0;
    let t = begin;
    for (; t < years; t++) {
      const have = Math.min((r.held ?? 0) + (t - begin) * (perYear || 1), isNum(cap) ? cap : Infinity);
      if (have >= (need > 0 && t > 0 ? Math.max(need, Math.round(climbed(climb, r.F.slug, r.res, need, t))) : need)) break;
    }
    out[id] = t < years ? t : null;
  }
  return out;
}

/** A saved hunt in this season's list: by its own key, then its number, then its name (agencies renumber hunts), or null. */
export const findRow = (rows, h) => rows.find((r) => r.F.key === h.key)
  || rows.find((r) => r.F.slug === h.slug && r.F.group === h.group && r.F.code === h.code)
  || rows.find((r) => r.F.slug === h.slug && r.F.group === h.group && !!h.name && r.F.name === h.name) || null;

/**
 * The whole plan.
 * people: jointHunts() people, each with `home` (the state's slug, or '') and `budget`.
 * o: { rules, E, bySlug, years, every: hunt together every so many years, phase: how many years into that rhythm the plan starts, apart: 'own' | 'rest', seed, w, picked, climb,
 *      passed: Set of hunt keys nobody wants, passedBy: Map(id → Set) of one person's own,
 *      hold(t, id or null = shared) → true for a year to leave empty (a kept hunt that isn't in the list stands there),
 *      locked: { together: Map(t → hunt), own: Map(id → Map(t → hunt)) }, a hunt being { key, slug, group, code, name },
 *      off: Set of years nobody hunts together (the shared slot was given up),
 *      frozen: true = fill nothing: work out the points, prices and warnings of the locked hunts and leave the rest empty,
 *      past: { together…: [{ t < 0, key, slug, group }], by id: Map(id → same) } }
 * → { rows: [{ t, hunt, points, need, again, alone, each: { id: { on, hunt, together, build, points, need, again, shot,
 *     shotCost, cost } } }], totals: { id: { hunts, states, cost } }, no, joint, lost: [{ t, id (null = shared), hunt }] }
 */
export function planParty(people, o) {
  const { years = YEARS, every = 1, phase = 0, apart = 'own', seed = 1, w = {}, picked = [], climb = null, passed = new Set(), off = new Set(), passedBy = new Map(), hold = () => false, frozen = false } = o;
  const lost = [];
  const locks = (map, rows, id = null) => {
    const out = new Map();
    for (const [t, hunt] of map || []) {
      const r = findRow(rows.filter((x) => !x.when || x.when(t)), hunt);
      if (r) out.set(t, r); else lost.push({ t, id, hunt });
    }
    return out;
  };
  // A hunt that left this season's list still counts: its own words say which wait it started.
  const back = (list, rows) => (list || []).map((x) => { const r = findRow(rows, x); return { ...x, r: r || { F: x, way: x.way, plan: null }, tag: r ? sameTag(r.F) : x.key }; });
  const both = (o.locked && o.locked.together) || new Map();
  // A year with a settled hunt of someone's own is a year apart. The shared hunt settled for the same year comes first.
  const mineIn = people.map((p) => {
    const list = [...((o.locked && o.locked.own && o.locked.own.get(p.id)) || [])];
    const ok = ([t]) => t >= (p.begin || 0) && !(people.length > 1 && both.has(t));
    for (const [t, hunt] of list) if (!ok([t])) lost.push({ t, id: p.id, hunt });
    return locks(list.filter(ok), p.rows, p.id);
  });
  const before = people.map((p) => back(o.past && o.past.own && o.past.own.get(p.id), p.rows));
  const joint = jointHunts(people, { ...o, years, settled: people.map((p, i) => [...mineIn[i], ...before[i].map((x) => [x.t, x.r])]) });
  const homes = new Set(people.map((p) => p.home).filter(Boolean));
  const budget = people.every((p) => p.budget) ? Math.min(...people.map((p) => p.budget)) : Math.min(...people.map((p) => p.budget || Infinity));
  // Points bought for a settled hunt of one's own come out of the same year's budget, and the year of that hunt has to pay
  // for the points of the shared hunts too.
  const owes = (i, t) => (t < (people[i].begin || 0) ? 0 : [...new Map([...mineIn[i]].filter(([u, r]) => u > t && r.way === 'points').map(([, r]) => [balanceOf(r.plan), r])).values()].flatMap((r) => r.plan.waiting).reduce((n, l) => n + l.amount, 0));
  const owed = (t) => Math.max(0, ...people.map((p, i) => owes(i, t)));
  const room = Math.min(Infinity, ...people.flatMap((p, i) => (p.budget ? [...mineIn[i]].map(([t, r]) => p.budget - r.total - owes(i, t)) : [])));
  const fixed = locks(both, joint.rows);
  const turn = (t) => (t + phase) % every === 0;
  const only = new Set(Array.from({ length: years }, (_, t) => t).filter((t) => !frozen && turn(t) && !hold(t, null) && !off.has(t) && !mineIn.some((l) => l.has(t))));
  // A state every member hunted on their own before the plan has had its turn too.
  const shares = before[0].filter((x) => people.length > 1 && before.every((l) => l.some((y) => y.slug === x.slug)));
  const T = people.length > 1
    ? planYears(joint.rows, { years, budget: isNum(budget) ? budget : null, w, seed, passed, picked, climb, linesOf: joint.linesOf, home: homes, fixed, only, owed, room, past: [...back(o.past && o.past.together, joint.rows), ...shares] })
    : null;
  const shared = new Map((T ? T.rows : []).filter((y) => y.hunt).map((y) => [y.t, y]));
  const own = people.map((p, i) => {
    const mine = p.byKey || new Map(p.rows.map((r) => [r.F.key, r]));
    const begin = p.begin || 0;
    const set = new Map([...shared].filter(([t]) => t >= begin && mine.has(shared.get(t).hunt.F.key)).map(([t, y]) => [t, mine.get(y.hunt.F.key)]));
    for (const [t, r] of mineIn[i]) set.set(t, r);
    // Alone in the plan, "how often" is how often this person hunts, as on /start/.
    const free = !T && !frozen && !phase && !o.hold ? null : new Set(Array.from({ length: years }, (_, t) => t).filter((t) => !frozen && t >= begin && !hold(t, p.id) && (T ? apart === 'own' : turn(t))));
    const mineOnly = passedBy.get(p.id);
    return planYears(p.rows, { years, budget: p.budget || null, w, seed: seed + i * 101, passed: mineOnly ? new Set([...passed, ...mineOnly]) : passed, picked, climb, linesOf: p.linesOf, home: new Set(p.home ? [p.home] : []), begin, every, fixed: set, only: free, past: before[i] });
  });
  const begins = Object.fromEntries(people.map((p) => [p.id, p.begin || 0]));
  const rows = Array.from({ length: years }, (_, t) => {
    const y = shared.get(t);
    const each = {};
    people.forEach((p, i) => {
      const m = own[i].rows[t];
      const together = !!y && !!m.hunt && m.hunt.F.key === y.hunt.F.key && t >= (p.begin || 0);
      each[p.id] = { on: t >= (p.begin || 0), together, hunt: m.hunt, points: m.points, need: m.need, again: m.again, build: m.build, shot: m.shot, shotCost: m.shotCost, cost: m.cost };
    });
    // A hunt that needs no points: what the members hold that year, with none bought for it.
    const joined = y && y.need === 0 && y.hunt.crew ? y.hunt.crew.join(people.map((p) => (each[p.id].together ? each[p.id].points ?? 0 : null))) : null;
    return { t, hunt: y ? y.hunt : null, points: y ? joined ?? y.points : null, need: y ? y.need : null, again: y ? y.again : null, alone: y && y.hunt.way === 'points' ? aloneYears(y.hunt, { climb, years, begins }) : null, tried: only.has(t), each };
  });
  const totals = Object.fromEntries(people.map((p, i) => [p.id, { hunts: own[i].hunts, states: own[i].states, cost: own[i].total }]));
  return { rows, totals, no: joint.no, joint, lost, tracks: T ? T.tracks : [], made: { ...o, climb, w, passed, passedBy } };
}

/**
 * Hunts that could take the place of year `t`: [{ r, points, visits }], best first. `who`: a person's id, or null for the
 * shared one. Each one is tried in the plan with everything else settled: its points are reached, no later hunt loses the
 * points it needs, no waiting period is broken and no year goes over anyone's budget because of it.
 */
/* skip: hunt keys to leave out. extra: dollars the change adds to each person's other years: { id: n }. */
export function choices(people, plan, t, { who = null, skip = new Set(), climb = plan.made.climb, w = plan.made.w, passed = plan.made.passed, budget = null, n = 12 } = {}) {
  const p = who && people.find((x) => x.id === who);
  const rows = p ? p.rows : plan.joint.rows;
  const now = who ? plan.rows[t].each[who].hunt : plan.rows[t].hunt;
  const taken = new Set(plan.rows.filter((y) => y.t !== t).map((y) => (who ? y.each[who].hunt : y.hunt)).filter(Boolean).map((r) => sameTag(r.F)));
  const seen = new Set(now ? [sameTag(now.F)] : []);
  const not = (who && plan.made.passedBy.get(who)) || new Set();
  const visits = new Map();
  for (const y of plan.rows) { const h = who ? y.each[who].hunt : y.hunt; if (h && y.t !== t) visits.set(h.F.slug, (visits.get(h.F.slug) || 0) + 1); }
  const homes = new Set(people.filter((x) => !who || x.id === who).map((x) => x.home));
  const spent = new Map(); // balance → the last year before t it was used
  for (const y of plan.rows) { const h = who ? y.each[who].hunt : y.hunt; if (h && h.way === 'points' && y.t < t) spent.set(balanceOf(h.plan), y.t); }
  const going = (p ? [p] : people).filter((x) => t >= (x.begin || 0));
  if (!going.length) return [];
  const past = plan.made.past || {};
  const have = new Map(going.map((x) => [x.id, [...plan.rows.filter((y) => y.t !== t && y.each[x.id].hunt).map((y) => [y.t, y.each[x.id].hunt]),
    ...((past.own && past.own.get(x.id)) || []).map((h) => [h.t, findRow(x.rows, h) || { F: h, way: h.way, plan: null }])]]));
  const max = (x) => Math.min(x.budget || Infinity, budget || Infinity);
  const least = Math.min(...going.map(max));
  // The plan as it stands, with `r` in year `t` and nothing else changed.
  const lists = people.map((x) => x.byKey || new Map(x.rows.map((r) => [r.F.key, r])));
  const attempt = (r) => {
    const together = new Map(plan.rows.filter((y) => y.hunt && y.t !== t).map((y) => [y.t, y.hunt.F]));
    const own = new Map(people.map((x) => [x.id, new Map(plan.rows.filter((y) => y.each[x.id].hunt && !y.each[x.id].together && (y.t !== t || (who && x.id !== who))).map((y) => [y.t, y.each[x.id].hunt.F]))]));
    if (who) own.get(who).set(t, r.F); else together.set(t, r.F);
    const keys = new Set([...together.values(), ...[...own.values()].flatMap((m) => [...m.values()])].map((F) => F.key));
    // Copies: planYears() writes its ranking on the rows it is given.
    const few = people.map((x, i) => ({ ...x, byKey: null, rows: [...keys].filter((k) => lists[i].has(k)).map((k) => ({ ...lists[i].get(k) })) }));
    return planParty(few, { ...plan.made, climb, frozen: true, locked: { together, own } });
  };
  const short = (Q, y, id) => { const m = id ? Q.rows[y].each[id] : Q.rows[y]; return m.points !== null && !(id && m.together) && m.points < m.need; };
  const fits = (r) => {
    const Q = attempt(r);
    if (Q.lost.length > plan.lost.length || short(Q, t, who)) return null;
    const sum = (P, id) => P.rows.reduce((n, y) => n + (y.t === t ? 0 : y.each[id].cost || 0), 0);
    for (const y of Q.rows) {
      if (short(Q, y.t, null) && !short(plan, y.t, null)) return null;
      for (const x of people) if ((short(Q, y.t, x.id) && !short(plan, y.t, x.id)) || (y.each[x.id].cost > max(x) && y.each[x.id].cost > plan.rows[y.t].each[x.id].cost)) return null;
    }
    return { ...Q.rows[t], extra: Object.fromEntries(people.map((x) => [x.id, Math.round((sum(Q, x.id) - sum(plan, x.id)) * 100) / 100])) };
  };
  const out = [];
  for (const r of rows) {
    let waste = false;
    if ((r.when && !r.when(t)) || passed.has(r.F.key) || not.has(r.F.key) || skip.has(r.F.key) || taken.has(sameTag(r.F)) || !plannable(r) || r.total > least) continue;
    if (w.bag && (w.bag === 'male' ? !['male', 'either'].includes(r.F.bag) : r.F.bag !== 'female')) continue;
    if (r.way === 'random' && !(r.fit && isNum(r.fit.pct) && r.fit.pct >= 50 && !r.fit.few)) continue;
    if (r.way === 'points') {
      if (!r.plan || !r.plan.waiting || !r.fit || !isNum(r.fit.need)) continue;
      // Quick look first: more points than this nobody can have by then.
      const need = r.fit.need + (r.fit.needKind === 'lowest' ? 1 : 0);
      const { perYear = 1, cap } = r.plan.sys;
      const from = spent.has(balanceOf(r.plan)) ? spent.get(balanceOf(r.plan)) + 1 : null;
      const at = (held, begin) => Math.min(from === null ? held + Math.max(0, t - begin) * (perYear || 1) : Math.max(0, t - Math.max(from, begin)) * (perYear || 1), isNum(cap) ? cap : Infinity);
      const top = r.crew ? r.crew.join(r.crew.members.map((m) => (t >= m.begin ? at(m.held, m.begin) : null))) : at(r.held ?? 0, p ? p.begin || 0 : 0);
      if (top === null || top < (need > 0 && t > 0 ? Math.max(need, Math.round(climbed(climb, r.F.slug, r.res, need, t))) : need)) continue;
      waste = top >= 4 && need < top * 0.6;
    }
    if (going.some((x) => { const m = p ? r : r.each.get(x.id); return have.get(x.id).some(([u, h]) => inWait(h, u, m, t) || inWait(m, t, h, u)); })) continue;
    out.push({ r, last: (isSmall(r.F, plan.made.picked || []) ? 2 : 0) + (waste ? 1 : 0), visits: homes.has(r.F.slug) ? 0.5 : visits.get(r.F.slug) || 0 });
  }
  // A bear or a lion nobody asked for, and a hunt far below the points it would spend, come after everything else.
  out.sort((a, b) => a.last - b.last || a.visits - b.visits || (b.r.worth ?? 0) - (a.r.worth ?? 0));
  // Two from each state first, so the list isn't one state's.
  const by = new Map();
  const picks = [];
  for (const x of out) {
    const tag = sameTag(x.r.F);
    if (seen.has(tag) || (by.get(x.r.F.slug) || 0) >= 2) continue;
    const y = fits(x.r);
    if (!y) continue;
    seen.add(tag);
    by.set(x.r.F.slug, (by.get(x.r.F.slug) || 0) + 1);
    picks.push({ ...x, points: who ? y.each[who].points : y.points, need: who ? y.each[who].need : y.need, extra: y.extra });
    if (picks.length === n) break;
  }
  return picks;
}
