// "Your next 20 years" on /start/: one hunter's own schedule across the states. No DOM (tests/start.test.mjs).
//
// It is built from this hunter's points, home state, animals, budget, how often they hunt and what matters to them:
//   1. a few points plans are picked to hold for a better hunt (long and medium) and a few to use sooner;
//   2. those hunts go in the first year the points reach the level of the last draw;
//   3. every other hunting year gets the best hunt this hunter could have then, away from the animals of the years just
//      before it.
// The plan moves through different states (Joe, 2026-12-29): a state away from home comes up once in the 20 years while
// there is another way to fill a year. The home state is the short-term option that fills the years between. A state, and
// then a hunt, only comes up again when nothing else fits, and a hunt that does is marked `again`.
// party-years.js plans a whole party with the same code: a party is one hunter whose points are the party's (`crew`), and
// each member's own years are planned around the shared hunts (`fixed`).
// Prices are today's. Levels are the last draw's, raised a little each year by how fast that state's levels really climbed
// (data/point-climb.json, measured from past draws and always shown as HuntPlan's estimate); without that file they stand still. Hunts that are close in quality are ordered by this
// browser's own number (`seed`), so everyone isn't sent to the same few hunts.
import { figures } from './finder-reports.js';
import { needsCombination } from './start-core.js';
import { passes, publicOf, successOf, trophyOf } from './start-picks.js';

/** One in a lifetime in most of these states, so a plan never counts on a second one from the same state... */
const ONCE = new Set(['bighorn sheep', 'mountain goat', 'moose', 'bison']);
/**
 * ...but where the agency prints years instead, those are used. From the app repo's planner-data (waiting_period_years):
 * FWP "seven years" for moose, sheep and goat; CPW "you must wait five years (sixth year after harvest)" for Rocky Mountain
 * bighorn and mountain goat; ADF&G prints no general wait, only "not … the exact same drawing hunt two years in a row"
 * (its bison rules go hunt by hunt, so bison stay at one).
 */
const YEARS_OUT = {
  'montana|moose': 7, 'montana|bighorn sheep': 7, 'montana|mountain goat': 7,
  'colorado|bighorn sheep': 5, 'colorado|mountain goat': 5,
  'alaska|moose': 0, 'alaska|bighorn sheep': 0, 'alaska|mountain goat': 0,
};
/** DWR, 2026 big game guidebook p. 25 and R657-62-20(5): some hunt records print no wait, but the rule names no exception. */
const UTAH_WAIT = { 'UT-BONUS-LE-DEER': 5, 'UT-BONUS-LE-ELK': 5, 'UT-BONUS-LE-PRONGHORN': 2, 'UT-BONUS-BEAR': 2, 'UT-BONUS-ANTLERLESS-MOOSE-EWE-SHEEP': 5, 'UT-BONUS-OIAL': Infinity };
const sysOf = (r) => (r.plan ? r.plan.sys.id.replace(/\.TYPE$/, '') : '');
/** Years a hunter sits out after this hunt; Infinity = never again. */
export function yearsOut(r) {
  const { slug, group, wait } = r.F;
  if (wait >= 99) return Infinity;
  if (slug === 'utah' && r.plan) return Math.max(wait || 0, UTAH_WAIT[sysOf(r)] || 0);
  const own = YEARS_OUT[`${slug}|${group}`];
  // Colorado's desert bighorn are drawn without points and are once in a lifetime, unlike its Rocky Mountain bighorn.
  if (own !== undefined && !(slug === 'colorado' && r.way !== 'points')) return Math.max(wait || 0, own);
  if (slug === 'nevada' && wait > 0) return wait;
  return ONCE.has(group) ? Infinity : wait || 0;
}
/** What a wait covers. Utah's are per kind of permit: "Waiting periods do not apply to general-season permits." */
export const waitKey = (r) => `${r.F.slug}|${r.F.group}${r.F.slug === 'utah' ? `|${sysOf(r)}` : ''}`;
/**
 * The first year open again after hunt `r` in year `t`; 0 = no wait. Idaho: a hunter who draws a limited hunt sits out the
 * next year's drawing for that animal. IDFG's list of which hunts count isn't in the data, so every drawn Idaho hunt is
 * planned that way.
 */
export const openAgain = (r, t) => (yearsOut(r) > 0 ? t + yearsOut(r) + 1 : r.F.slug === 'idaho' && r.way === 'random' ? t + 2 : 0);
/** Is hunt `b` in year `y` inside the wait after hunt `a` in year `t`? Idaho's one year out doesn't cover a tag sold without a drawing. */
export const inWait = (a, t, b, y) => t < y && waitKey(a) === waitKey(b) && openAgain(a, t) > y && !(b.F.slug === 'idaho' && b.way === 'open' && openAgain(a, t) !== Infinity);
/** One balance of points. Montana's combination license is one, for deer and elk alike. */
export const balanceOf = (plan) => `${plan.slug || ''}|${plan.sys.key}`;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** Smaller trips: only planned ahead of deer, elk and the like when the hunter picked those animals. */
const SMALL = new Set(['turkey', 'javelina', 'wild pig', 'wolf', 'mountain lion', 'bear', 'ibex']);
/** True for a smaller trip the hunter didn't pick. */
export const isSmall = (F, picked = []) => SMALL.has(F.group) && !picked.includes(F.group);
const cents = (n) => Math.round(n * 100) / 100;

/** 0 to 1, always the same for one seed and one word. */
export function spin(seed, text) {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Where a level's climb changes: under 7 points, 7 to 14, 15 and up (the Oregon app's own steps). */
export const TIERS = [0, 7, 15];
export const tierOf = (level) => (level >= TIERS[2] ? 2 : level >= TIERS[1] ? 1 : 0);
/** The last draw's level after `t` more draws, at the climb measured for the state and residency (all states where it has none). */
export function climbed(table, slug, res, level, t) {
  const by = table && ((table.states[`${slug}|${res === 'nonresident' ? 'NR' : 'R'}`] || {}).climb || table.all.climb);
  let at = level;
  if (by) for (let i = 0; i < t; i++) at += by[tierOf(at)];
  return at;
}

const TRACKS = { held: 3, long: 2, medium: 2, short: 2 };
/** Points already held that are worth a year of their own soon. */
const HELD = 4;
/** Points bought at one time, those for a party's shared hunts included. */
const MOST = 7;
/** A random draw is planned on only when at least this share drew last time; under it, it is a long shot to try. */
const COUNT_ON = 50;

/**
 * Points at the draw in year `t` (0 = the first year). `from`: the year the count starts again after a tag, or null.
 * `begin`: the first year this hunter hunts or buys points at all. `idle`: the first year open again after a hunt of the
 * years before the plan. A party's track has a `crew` instead of its own count: { members: [{ held, begin, idle, uses: [{ t,
 * from }] = hunts of their own these points are settled for }], join(points of those hunting by then) → the party's points, or null }.
 */
const pointsAt = (track, t) => {
  const per = track.sys.perYear || 1;
  const one = ({ held, begin, idle = 0, uses = [] }) => {
    const first = Math.max(begin || 0, idle, track.idle || 0);
    const from = Math.max(track.from ?? -1, ...uses.filter((u) => u.t < t).map((u) => u.from));
    const n = from < 0 ? held + Math.max(0, t - first) * per : Math.max(0, t - Math.max(from, first)) * per; // counted from the first year open again
    return isNum(track.sys.cap) ? Math.min(n, track.sys.cap) : n;
  };
  if (!track.crew) return one(track);
  return track.crew.join(track.crew.members.map((m) => (t >= (m.begin || 0) ? one(m) : null))) ?? -1;
};
/** One license sold for many units or weapons (Colorado's over-the-counter codes, Montana's general tags) is one hunt here. */
export const sameTag = (F) => `${F.slug}|${F.slug === 'colorado' ? F.code.replace(/-\d+$/, '') : F.slug === 'montana' ? F.code.replace(/(-general-.*)-\d+$/, '$1') : F.code}|${F.group}`;
/** A draw level that rests on very few people: fewer than five applied at it. */
export const thin = (r) => r.way === 'points' && !!r.fit && !!r.fit.level && r.fit.level.applied < 5;
/** The points to count on: the lowest level drawn only took some hunters, so one more than that. */
const needOf = (r) => (isNum(r.fit && r.fit.need) ? r.fit.need + (r.fit.needKind === 'lowest' ? 1 : 0) : null);
/** The same in year `t`. A level of 0 stays 0: everyone drew, and no wait is measured from it. */
const needIn = (table, r, t) => { const n = needOf(r); return n > 0 && t > 0 ? Math.max(n, Math.round(climbed(table, r.F.slug, r.res, n, t))) : n; };

/** A hunt with a known price that this hunter can plan on by itself. */
export const plannable = (r) => r.total !== null && !(r.fit && r.fit.group === 'party') && !(r.plan && needsCombination(r.F, r.res, r.plan.sys))
  // ADF&G requires a guide for a nonresident's brown bear, Dall sheep and goat, and no agency prints that price.
  && !(r.F.slug === 'alaska' && r.res === 'nonresident' && ['bear', 'bighorn sheep', 'mountain goat'].includes(r.F.group));

/** Hunting quality for this hunter, 0 to 1, from the agency's own figures. A missing figure counts as middling to low. */
function quality(rows, w) {
  const rank = (list, get) => { const v = list.map(get).filter(isNum).sort((a, b) => a - b); const at = new Map(); v.forEach((x, i) => { if (!at.has(x)) at.set(x, i); }); return (x) => (isNum(x) && v.length > 1 ? at.get(x) / (v.length - 1) : null); };
  const byKind = new Map();
  for (const r of rows) {
    r.trophyFig = trophyOf(r.F, r.P, r.res);
    if (!r.trophyFig) continue;
    const k = `${r.F.slug}|${r.F.group}|${r.trophyFig.key}`;
    if (!byKind.has(k)) byKind.set(k, []);
    byKind.get(k).push(r);
  }
  for (const list of byKind.values()) { const at = rank(list, (r) => r.trophyFig.value); for (const r of list) r.trophyAt = r.trophyFig.key === 'name' ? 0.9 : (at(r.trophyFig.value) ?? 0.5) * (r.trophyFig.key === 'ratio' ? 0.7 : 1); }
  const price = rank(rows, (r) => r.total);
  const tags = rank(rows, (r) => r.F.tags.total);
  const share = { success: [5, 1, 1, 0, 0], trophy: [1, 5, 1, 0, 0], draw: [2, 1, 1, 0, 1], tags: [1, 0, 1, 0, 4], cost: [1, 0, 1, 4, 0] }[w.want] || [2, 2, 1, 1, 0];
  for (const r of rows) {
    const s = successOf(r.P);
    const few = figures(r.P && r.P.report('hunters', r.res)).some((n) => n < 10);
    const cheap = price(r.total);
    const parts = [s === null || few ? 0.3 : s / 100, r.trophyAt ?? 0.25, publicOf(r.P) === null ? 0.3 : publicOf(r.P) / 100, cheap === null ? 0.3 : 1 - cheap, tags(r.F.tags.total) ?? 0.3];
    r.quality = parts.reduce((n, x, i) => n + x * share[i], 0) / share.reduce((n, x) => n + x, 0);
  }
}

/** A year's lines, each state license once: [{ cost_id, amount }] → dollars. */
const yearSum = (lines) => {
  const once = new Map();
  let n = 0;
  for (const l of lines) { if (l.shared) once.set(l.cost_id, l.amount); else n += l.amount; }
  return cents(n + [...once.values()].reduce((a, b) => a + b, 0));
};

/**
 * The schedule, worked out again until every points plan in it leads to a hunt: points nothing uses are never bought, and a
 * plan stops costing money after its last hunt. Arguments and answer are schedule()'s, below.
 */
export function planYears(all, o) {
  // Holding one plan's points for years can leave most hunting years empty (one state, one animal). Then it holds for a
  // nearer hunt instead (5 to 10 years), or for none, but only when that fills at least three more years with new hunts.
  let best = settle(all, o, new Set());
  for (const skip of [['long'], ['long', 'medium']]) {
    if (best.open * 2 <= best.wanted) break;
    const next = settle(all, o, new Set(skip));
    if (next.fresh >= best.fresh + 3) best = next;
  }
  return best.Y;
}
function settle(all, o, skip) {
  const drop = new Set();
  let Y = schedule(all, o, drop, skip);
  for (let i = 0; i < 40; i++) {
    const used = new Set(Y.rows.filter((y) => y.points !== null).map((y) => balanceOf(y.hunt.plan)));
    const idle = Y.tracks.filter((p) => !used.has(balanceOf(p)));
    if (!idle.length) break;
    for (const p of idle) drop.add(balanceOf(p));
    Y = schedule(all, o, drop, skip);
  }
  // A hunt everyone drew at 0 points needs none, so none are bought for it.
  const lastOf = (X) => new Map(X.rows.filter((y) => y.points !== null && y.need > 0).map((y) => [balanceOf(y.hunt.plan), y.t]));
  let last = lastOf(Y);
  // Points stop being bought after their last hunt, and a budget has that much more room from then on: a state not hunted yet may fit.
  for (let i = 0; o.budget && i < 6; i++) {
    const Z = schedule(all, o, drop, skip, last);
    const next = lastOf(Z);
    if (Z.states < Y.states || Z.hunts < Y.hunts || [...last.keys()].some((k) => !next.has(k))) break;
    const same = [...last].every(([k, t]) => next.get(k) === t);
    Y = Z;
    last = next;
    if (same) break;
  }
  for (const y of Y.rows) {
    // Nothing is bought for a hunt that needs no points: what is held there is what was entered, or nothing after a tag.
    if (y.points !== null && y.need === 0 && !(last.get(balanceOf(y.hunt.plan)) >= y.t)) y.points = last.has(balanceOf(y.hunt.plan)) || Y.rows.some((x) => x.t < y.t && x.points !== null && balanceOf(x.hunt.plan) === balanceOf(y.hunt.plan)) ? 0 : y.hunt.held || 0;
    y.build = y.build.filter((p) => last.has(balanceOf(p)) && y.t < last.get(balanceOf(p)));
    y.cost = yearSum([...(y.hunt ? linesIn(o.linesOf, y.hunt) : []), ...y.build.flatMap((p) => p.waiting)]);
  }
  const fresh = Y.rows.filter((y) => y.hunt && y.again === null).length;
  const wanted = Y.rows.filter((y) => y.t >= (o.begin || 0) && (o.fixed && o.fixed.has(y.t) ? true : o.only ? o.only.has(y.t) : y.t % (o.every || 1) === 0)).length;
  return { fresh, wanted, open: wanted - fresh, Y: { ...Y, tracks: Y.tracks.filter((p) => last.has(balanceOf(p))), total: cents(Y.rows.reduce((n, y) => n + y.cost, 0)) } };
}

/** A hunt's cost lines, the state's own license marked as shared. */
const linesIn = (linesOf, r) => (linesOf(r.F, r.res) || []).filter((l) => !l.owned).map((l) => ({ cost_id: l.cost_id, amount: l.amount, shared: l.item === 'license' && !l.species && !!l.once_per_year }));

/**
 * all: start-picks.js candidates(), each points row with its `plan` (start-core.js plans[]).
 * o: { years, every, budget, w, seed, passed: Set of hunt keys, linesOf(F, res) → the hunt's cost lines, or null,
 *      home: Set of states to use as the short-term option, begin: first year this hunter hunts,
 *      fixed: Map(year → a row of `all` that is settled), only: Set of the only years to fill, or null,
 *      past: [{ t (below 0), key, slug, group, r, tag }] hunts of the years before,
 *      owed(t): dollars of the budget already spoken for in year t, room: the most points may cost in a year settled outside this plan }
 * A row may carry when(t) → false in a year it can't be planned, busy(t) → true in a year it can only be settled, and `crew` (pointsAt, above).
 * → { rows: [{ t, hunt, again, points, shot, shotCost, build: [plan], cost }], hunts, states, animals, total, tracks }
 *   hunt: null in a year to build points only. again: the year this same hunt was planned last, else null.
 *   shot: a long-shot draw to try. shotCost: what it adds to that year when it isn't drawn.
 * ends: balance → the last year its points are used, where that is known: they are not bought after it.
 * skip: the bands ('long', 'medium') not to hold points for; with both, points are used as they come.
 */
function schedule(all, { years = 20, every = 1, budget = null, w = {}, seed = 1, passed = new Set(), picked = [], climb = null, linesOf, home = new Set(), begin = 0, fixed = new Map(), only = null, past = [], owed = () => 0, room = Infinity }, drop, skip, ends = new Map()) {
  const can = (r, t) => (!r.when || r.when(t)) && !(r.busy && r.busy(t));
  const pool = all.filter((r) => !passed.has(r.F.key) && passes(r, w) === true && (!budget || r.total <= budget) && plannable(r) && !(r.plan && drop.has(balanceOf(r.plan))));
  quality(pool, w);
  for (const r of pool) r.worth = r.quality + 0.12 * spin(seed, r.F.key) - (isSmall(r.F, picked) ? 0.15 : 0)
    // A spike-only tag isn't a trip across the West; a level set by a handful of applicants is a weak one; and points one
    // member spends far past what the party needs are wasted (`drain`, party-years.js).
    - (r.F.spike && r.res === 'nonresident' ? 0.25 : 0) - (thin(r) ? 0.2 : 0) - Math.min(0.3, 0.02 * (r.drain || 0));
  // A bear or a lion fills a year only when nothing bigger does, unless the hunter picked it.
  const wanted = (r) => !isSmall(r.F, picked);
  const sameKind = (r) => `${r.F.slug}|${r.F.group}`;
  const huntLines = (r) => linesIn(linesOf, r);

  /* 1. the points to build */
  const tracks = new Map();
  const spendable = budget ? budget * 0.5 : Infinity; // the rest is left for the hunt itself
  const waitingOf = (list) => yearSum(list.flatMap((x) => x.plan.waiting));
  // Every held hunt must still fit the budget in its own year, with the other points being bought.
  const most = Math.max(...Array.from({ length: years }, (_, t) => owed(t)));
  const payable = (list, held) => !budget || (waitingOf(list) <= Math.min(spendable, room) && held.every((r) => yearSum([...huntLines(r), ...list.filter((x) => !r.plan || balanceOf(x.plan) !== balanceOf(r.plan)).flatMap((x) => x.plan.waiting)]) + most <= budget));
  // Utah lets a resident apply for one limited-entry deer, elk or pronghorn hunt, and one once-in-a-lifetime animal, a year
  // (R657-62-18). General-season deer and antlerless permits are outside that.
  const oneOf = (r) => (r.F.slug === 'utah' && r.res === 'resident' && r.plan ? (sysOf(r) === 'UT-BONUS-OIAL' ? 'once' : /^UT-BONUS-LE-/.test(sysOf(r)) ? 'limited' : null) : null);
  const before = past.filter((p) => p.r);
  const idle = (r) => Math.max(0, ...before.filter((p) => waitKey(p.r) === waitKey(r)).map((p) => openAgain(p.r, p.t)));
  const kept = new Map(); // one balance and party → its points year by year with nothing used
  const freshOf = (r) => {
    const i = idle(r);
    const who = r.crew || balanceOf(r.plan);
    if (!kept.has(who)) kept.set(who, new Map());
    if (!kept.get(who).has(i)) { const x = { sys: r.plan.sys, held: r.held || 0, begin, idle: i, crew: r.crew, from: null }; kept.get(who).set(i, Array.from({ length: years }, (_, t) => pointsAt(x, t))); }
    return kept.get(who).get(i);
  };
  const bigger = pool.some(wanted); // points aren't bought for a bear or a lion nobody asked for
  const open = new Map(); // points plan → its hunts with a level
  for (const r of pool) {
    if (r.way !== 'points' || !r.plan || !r.plan.waiting || needOf(r) === null || (bigger && !wanted(r))) continue;
    const fresh = freshOf(r);
    r.at = begin;
    while (r.at < years && (!can(r, r.at) || fresh[r.at] < needIn(climb, r, r.at))) r.at += 1;
    if (r.at < years) { const k = balanceOf(r.plan); if (!open.has(k)) open.set(k, []); open.get(k).push(r); }
  }
  const slots = new Map(); // year → the hunt held for it
  const isHuntYear = (t) => t >= begin && (fixed.has(t) || (only ? only.has(t) : t % every === 0));
  const track = (r, until) => ({ key: balanceOf(r.plan), one: oneOf(r), plan: r.plan, sys: r.plan.sys, held: r.held || 0, begin, idle: idle(r), crew: r.crew, from: null, until, stop: ends.has(balanceOf(r.plan)) ? ends.get(balanceOf(r.plan)) + 1 : null });
  // A later year must still reach the level (a cap or a new member can leave it short) and stand clear of every wait.
  const clear = (r, y) => !before.some((p) => inWait(p.r, p.t, r, y)) && ![...slots].some(([t, x]) => inWait(x, t, r, y) || inWait(r, y, x, t));
  const freeFrom = (r) => { for (let y = r.at; y < years; y++) if (isHuntYear(y) && !slots.has(y) && can(r, y) && clear(r, y) && freshOf(r)[y] >= needIn(climb, r, y)) return y; return null; };
  // The settled years first: their points are kept for them.
  for (const [t, r] of [...fixed].sort((a, b) => a[0] - b[0])) {
    slots.set(t, r);
    if (r.way === 'points' && r.plan && !tracks.has(balanceOf(r.plan))) tracks.set(balanceOf(r.plan), track(r, t));
  }
  const away = pool.some((r) => !home.has(r.F.slug));
  // Years are held for other states first; the home state's points are used as they come.
  const holdable = (r) => !(away && home.has(r.F.slug)) && ![...slots.values(), ...past.map((p) => ({ F: p }))].some((x) => x.F.slug === r.F.slug);
  // With nothing to hold for elsewhere, the home state's better hunts are held for; another state's only where no home hunt is planned.
  const athome = pool.some((r) => home.has(r.F.slug));
  const second = (r) => holdable(r) || home.has(r.F.slug) || !athome;
  const take = (band, [lo, hi], again = false) => {
    const best = [];
    for (const [key, rows] of open) {
      if (tracks.has(key)) continue;
      const mine = rows.filter((r) => r.at >= lo && r.at <= hi && (band === 'short' || (again ? second(r) : holdable(r)))).sort((a, b) => b.worth - a.worth)[0];
      if (mine) best.push(mine);
    }
    for (let n = 0; n < TRACKS[band] && tracks.size < MOST; n++) {
      const got = [...tracks.values()];
      // A point that costs a lot each year has to lead to a hunt worth it: $1,000 over the wait counts like a fifth, and
      // three times that for a cow or a doe nobody asked for.
      const waitCost = (r) => Math.min(1, ((yearSum(r.plan.waiting) * Math.max(band === 'short' ? 5 : 1, r.at)) / 5000) * (r.F.bag === 'female' && w.bag !== 'female' ? 3 : 1));
      const score = (r) => r.worth - waitCost(r) - 0.2 * got.filter((x) => x.plan.group === r.F.group).length - 0.12 * got.filter((x) => x.plan.slug === r.F.slug).length;
      const next = best.filter((r) => (band === 'short' || (again ? second(r) : holdable(r))) && !tracks.has(balanceOf(r.plan)) && !(oneOf(r) && got.some((x) => x.one === oneOf(r))) && payable([...got, r], [...slots.values(), ...(band === 'short' ? [] : [r])])).sort((a, b) => score(b) - score(a))[0];
      if (!next) return;
      const y = freeFrom(next);
      if (y === null) { best.splice(best.indexOf(next), 1); n -= 1; continue; }
      tracks.set(balanceOf(next.plan), track(next, band === 'short' ? null : y));
      if (band !== 'short') slots.set(y, next);
    }
  };
  // The points this hunter already has come first: the best hunt they reach in the next few years, in a state of its own.
  const reached = [...open].filter(([key]) => !tracks.has(key)).map(([, rows]) => rows
    .filter((r) => r.at <= 4 && (r.held || 0) >= HELD && needOf(r) >= Math.max(1, freshOf(r)[r.at] * 0.6) && second(r)).sort((a, b) => b.worth - a.worth)[0]).filter(Boolean)
    .sort((a, b) => (b.held - a.held) * 0.03 + b.worth - a.worth);
  for (const r of reached) {
    const got = [...tracks.values()];
    if (got.length >= MOST || [...slots.keys()].filter((t) => !fixed.has(t)).length >= TRACKS.held) break;
    if (!second(r) || [...slots.values()].some((x) => x.F.slug === r.F.slug) || (oneOf(r) && got.some((x) => x.one === oneOf(r))) || !payable([...got, r], [...slots.values(), r])) continue;
    const y = freeFrom(r);
    if (y === null || y > 7) continue;
    tracks.set(balanceOf(r.plan), track(r, y));
    slots.set(y, r);
  }
  if (!skip.has('long')) take('long', [11, years - 1]);
  if (!skip.has('medium')) take('medium', [5, 10]);
  // One state picked, or only the home state: a better hunt there is still worth holding for.
  if (![...slots.keys()].some((t) => !fixed.has(t))) { if (!skip.has('long')) take('long', [11, years - 1], true); if (!skip.has('medium')) take('medium', [5, 10], true); }
  take('short', [0, skip.has('medium') ? years - 1 : 4]);

  /* 2 and 3. year by year */
  const used = new Set([...slots.values()].map((r) => sameTag(r.F)));
  const last = new Map(); // state, animal and state|animal → the year last hunted
  const barred = new Map(); // waitKey → first year open again, by the state's waiting period
  const when = new Map(); // license → the year it was last planned
  const ago = (k, t) => (last.has(k) ? t - last.get(k) : Infinity);
  const visits = new Map(); // state → hunts there so far
  const out = [];
  const shots = new Set();
  const tried = new Map(); // state|animal → long shots so far
  const paying = (t, but = null) => [...tracks.values()].filter((x) => x.key !== but && (x.stop === null || t < x.stop) && !(x.from > t) && t >= Math.max(begin, x.idle));
  const bar = openAgain;
  const costWith = (r, t) => yearSum([...(r ? huntLines(r) : []), ...paying(t, r && r.plan ? balanceOf(r.plan) : null).flatMap((x) => x.plan.waiting)]);
  // Is there still a hunt ahead, in the years left, that makes good use of these points?
  const worthMore = (x, t) => (open.get(x.key) || []).some((r) => {
    if (used.has(sameTag(r.F))) return false;
    for (let y = t; y < years; y++) if (isHuntYear(y)) { const have = pointsAt(x, y); const need = needIn(climb, r, y); if (have >= need && need >= have * 0.6) return true; }
    return false;
  });
  // What a long shot adds to the year when it isn't drawn, or null when it can't go beside that year's hunt. WDFW prints no
  // refund for a special permit application, so all of it counts as spent; and its deer and elk permits are used on the
  // same license as the general season, so they go beside that hunt and add the application only.
  const shotCost = (r, hunt) => {
    if (r.F.slug !== 'washington') return hunt && hunt.F.slug === r.F.slug ? null : isNum(r.lost) ? r.lost : null;
    const mine = (linesOf(r.F, r.res) || []).filter((l) => !l.owned && l.when !== 'only if drawn');
    if (!mine.length || mine.some((l) => !isNum(l.amount))) return null;
    const has = new Set(hunt ? (linesOf(hunt.F, hunt.res) || []).map((l) => l.cost_id) : []);
    const more = mine.filter((l) => !has.has(l.cost_id));
    if (hunt && more.some((l) => l.item === 'license')) return null;
    return cents(more.reduce((n, l) => n + l.amount, 0));
  };
  for (const p of past) {
    used.add(p.tag);
    when.set(p.tag, p.t);
    visits.set(p.slug, (visits.get(p.slug) || 0) + 1);
    for (const k of [`${p.slug}|${p.group}`, p.slug, p.group]) if (!(last.get(k) > p.t)) last.set(k, p.t);
    const back = p.r ? bar(p.r, p.t) : 0;
    if (back > (p.r && barred.get(waitKey(p.r)) || 0)) barred.set(waitKey(p.r), back);
  }
  // Other states are spread over the open years, with the home state between them.
  const placeable = (r) => r.way === 'open' || (r.way === 'random' ? !!r.fit && isNum(r.fit.pct) && r.fit.pct >= COUNT_ON && !r.fit.few : !!r.plan && tracks.has(balanceOf(r.plan)) && r.at < years);
  const freeYears = Array.from({ length: years }, (_, t) => t).filter((t) => isHuntYear(t) && !slots.has(t));
  const held0 = new Set([...slots.values()].map((r) => r.F.slug));
  const newStates = new Set(pool.filter((r) => !home.has(r.F.slug) && !visits.has(r.F.slug) && !held0.has(r.F.slug) && wanted(r) && placeable(r)).map((r) => r.F.slug)).size;
  let went = 0;
  for (let t = 0; t < years; t++) {
    let hunt = null;
    if (isHuntYear(t)) {
      const held = slots.get(t);
      const ahead = [...slots].filter(([y]) => y > t);
      const near = new Map(); // state and animal → years until the next one held for
      for (const [y, r] of ahead) near.set(sameKind(r), Math.min(near.get(sameKind(r)) ?? Infinity, y - t));
      const waits = new Map(); // waitKey → the years held for it
      for (const [y, r] of ahead) waits.set(waitKey(r), [...(waits.get(waitKey(r)) || []), y]);
      const turn = new Map();
      const visit = (slug) => { if (!turn.has(slug)) turn.set(slug, (visits.get(slug) || 0) + ahead.filter(([, r]) => r.F.slug === slug).length); return turn.get(slug); };
      if (held) hunt = held;
      else {
        const heldTags = new Set(ahead.map(([, r]) => sameTag(r.F)));
        const atHome = (r) => home.has(r.F.slug);
        const best = (repeat, fits = () => true) => {
          let top = -Infinity;
          let pick = null;
          for (const r of pool) {
            const tag = sameTag(r.F);
            if (!fits(r) || !can(r, t)) continue;
            // A second time only when nothing new fits, and not two years running for a drawn hunt.
            if (repeat ? !when.has(tag) || heldTags.has(tag) || (r.way !== 'open' && t - when.get(tag) < 2) : used.has(tag)) continue;
            const kind = sameKind(r);
            // Idaho's one-year wait is for its limited hunts: a general tag can still be bought.
            const free = r.F.slug === 'idaho' && r.way === 'open' && barred.get(waitKey(r)) !== Infinity;
            if ((!free && (barred.get(waitKey(r)) || 0) > t) || (waits.has(waitKey(r)) && waits.get(waitKey(r)).some((y) => y < bar(r, t)))) continue;
            let use = 0;
            if (r.way === 'points') {
              const x = r.plan && tracks.get(balanceOf(r.plan));
              if (!x || x.until !== null || (x.stop !== null && t >= x.stop) || x.from > t || needOf(r) === null) continue;
              const have = pointsAt(x, t);
              const need = needIn(climb, r, t);
              if (have < need) continue; // not reached
              if (need < have * 0.6 && worthMore(x, t)) continue; // a waste of the points held
              use = need < have * 0.6 ? 0 : 0.15;
            } else if (r.way === 'random' && !(r.fit && isNum(r.fit.pct) && r.fit.pct >= COUNT_ON && !r.fit.few)) continue;
            // Variety: not the same trip again soon, and not just before one that is being held for.
            const score = r.worth + use - Math.max(0, 0.6 - 0.1 * ago(kind, t)) - Math.max(0, 0.24 - 0.08 * ago(r.F.slug, t)) - Math.max(0, 0.24 - 0.08 * ago(r.F.group, t)) - (near.get(kind) <= 2 ? 0.2 : 0)
              - (repeat ? Math.max(0, 0.5 - 0.1 * (t - when.get(tag))) : 0);
            if (score <= top || (budget && costWith(r, t) + owed(t) > budget)) continue;
            top = score;
            pick = r;
          }
          return pick;
        };
        const other = (any = false) => best(false, (r) => !atHome(r) && !visit(r.F.slug) && (any || wanted(r)));
        const due = went < Math.ceil(((freeYears.indexOf(t) + 1) * newStates) / freeYears.length);
        // Members from more than one state: the home hunted least so far has its turn first.
        const homeFew = Math.min(...[...home].map(visit));
        const turnHome = (r) => atHome(r) && wanted(r) && visit(r.F.slug) === homeFew;
        hunt = (due && other()) || best(false, turnHome) || best(false, (r) => atHome(r) && wanted(r)) || (!due && other()) || best(true, turnHome) || best(true, (r) => atHome(r) && wanted(r)) || best(false, atHome) || other(true) || best(true, atHome);
        if (!hunt) {
          // Every state here has had its turn: the one hunted fewest times comes first.
          const turns = new Map(pool.map((r) => [r.F.slug, visit(r.F.slug)]));
          for (const n of [...new Set(turns.values())].sort((a, b) => a - b)) if (!hunt) hunt = best(false, (r) => turns.get(r.F.slug) === n);
          hunt = hunt || best(true);
        }
        if (hunt && !atHome(hunt) && !visit(hunt.F.slug)) went += 1;
      }
    }
    const cost = costWith(hunt, t);
    const own = hunt && hunt.way === 'points' ? tracks.get(balanceOf(hunt.plan)) : null;
    const points = own ? pointsAt(own, t) : null;
    const build = paying(t, own ? own.key : null).map((x) => x.plan);
    // One long shot a year, from what the budget leaves: a random draw, by what is lost when it isn't drawn.
    let shot = null;
    for (const r of only || fixed.size ? [] : pool) { // long shots are one hunter's own
      if (t < begin) break;
      // Washington's points hunts have no draw level to plan on, only last year's permits and applications.
      const shotOnly = r.way === 'points' && r.fit && r.fit.overall && needOf(r) === null;
      if ((r.way !== 'random' && !shotOnly) || used.has(sameTag(r.F)) || shots.has(sameTag(r.F)) || (barred.get(waitKey(r)) || 0) > t || (r.fit && isNum(r.fit.pct) && r.fit.pct >= COUNT_ON)) continue;
      const lost = shotCost(r, hunt);
      if (lost === null || (budget && cost + lost > budget)) continue;
      const odds = r.fit && (r.fit.overall ? r.fit.overall.pct : r.fit.pct);
      if ((isNum(odds) && odds < 1) || (r.fit && r.fit.under)) continue; // fewer than 1 in 100 drew: not worth the fee
      const s = r.worth + (isNum(odds) ? Math.min(odds, 30) / 100 : -0.1) - 0.3 * (tried.get(sameKind(r)) || 0) + 0.2 * spin(seed + t, sameKind(r));
      if (!shot || s > shot.s) shot = { s, r, lost };
    }
    if (shot) { shots.add(sameTag(shot.r.F)); tried.set(sameKind(shot.r), (tried.get(sameKind(shot.r)) || 0) + 1); }
    const again = hunt && when.has(sameTag(hunt.F)) ? when.get(sameTag(hunt.F)) : null;
    if (hunt) {
      const kind = sameKind(hunt);
      const back = bar(hunt, t);
      used.add(sameTag(hunt.F));
      when.set(sameTag(hunt.F), t);
      for (const k of [kind, hunt.F.slug, hunt.F.group]) last.set(k, t);
      if (back) barred.set(waitKey(hunt), back);
      visits.set(hunt.F.slug, (visits.get(hunt.F.slug) || 0) + 1);
      if (own) {
        // The points go back to zero and start again, after the state's wait where it has one.
        const later = [...slots].filter(([y, r]) => y > t && r.way === 'points' && r.plan && balanceOf(r.plan) === own.key).map(([y]) => y);
        own.until = later.length ? Math.min(...later) : null;
        own.from = Math.max(t + 1, back);
        if (own.from >= years) own.stop = t + 1;
      }
    }
    out.push({ t, hunt, again, points, need: own ? needIn(climb, hunt, t) : null, build, shot: shot ? shot.r : null, shotCost: shot ? shot.lost : null, cost });
  }
  const hunts = out.filter((y) => y.hunt);
  return {
    rows: out, hunts: hunts.length, total: cents(out.reduce((n, y) => n + y.cost, 0)), tracks: [...tracks.values()].map((x) => x.plan),
    states: new Set(hunts.map((y) => y.hunt.F.slug)).size, homeYears: hunts.filter((y) => home.has(y.hunt.F.slug)).length, animals: new Set(hunts.map((y) => y.hunt.F.group)).size,
  };
}
