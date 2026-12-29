// The saved 20-year party plan: its shape, what may be in it, and what a shared link shows. Used by the page
// (party-plan.js) and by the server (functions/api/party-plan.js), so both keep to one rule. No DOM.
//
// A plan holds hunts, years, names and today's prices only. Draw levels, odds and point counts are Pro figures or one
// person's own, so they are never saved here: the page works them out again each time it opens.
export const PLAN_VERSION = 1;
export const LIMITS = Object.freeze({ people: 12, rows: 60, buy: 12, log: 600, passed: 300, bytes: 128 * 1024 });
/** Room left for a few more years of results: an older year is let go before a plan gets too big to save. */
const FULL = 116 * 1024;
export function trimPlan(plan) {
  let p = plan;
  while (p.rows.length > 20 && JSON.stringify(p).length > FULL) { const [old, ...rows] = p.rows; p = { ...p, rows, log: p.log.filter((x) => x.year !== old.year) }; }
  return p;
}
export const RESULTS = ['drew', 'not', 'points', 'bought', 'skipped'];
export const WAYS = ['open', 'random', 'points'];
const SLUGS = ['alaska', 'arizona', 'california', 'colorado', 'idaho', 'montana', 'nevada', 'new-mexico', 'oregon', 'utah', 'washington', 'wyoming'];
const CONTROL = /[\u0000-\u001f\u007f]/;
const ID = /^[A-Za-z0-9_.:-]{1,80}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export class PlanError extends Error {}
const bad = (m) => new PlanError(m);
const text = (v, where, max, { empty = true } = {}) => {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string' || v.length > max || CONTROL.test(v) || (!empty && !v.trim())) throw bad(`${where} is not valid`);
  return v;
};
const int = (v, where, lo, hi) => { if (!Number.isInteger(v) || v < lo || v > hi) throw bad(`${where} must be a whole number from ${lo} to ${hi}`); return v; };
const money = (v, where) => { if (v === null || v === undefined) return null; if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e6) throw bad(`${where} is not a price`); return Math.round(v * 100) / 100; };
const list = (v, where, max) => { if (v === undefined || v === null) return []; if (!Array.isArray(v) || v.length > max) throw bad(`${where} must be a list of at most ${max}`); return v; };
const only = (o, keys, where) => { if (!isObj(o)) throw bad(`${where} must be an object`); for (const k of Object.keys(o)) if (!keys.includes(k)) throw bad(`${where} has a field that is not known`); };
const slugOf = (v, where) => { if (!SLUGS.includes(v)) throw bad(`${where} names a state that is not known`); return v; };
const idOf = (v, where) => { if (typeof v !== 'string' || !ID.test(v) || RESERVED.has(v)) throw bad(`${where} is not valid`); return v; };

function huntIn(h, where) {
  if (h === null || h === undefined) return null;
  only(h, ['key', 'slug', 'group', 'code', 'name', 'way', 'href', 'animal', 'units', 'weapon', 'total'], where);
  const href = text(h.href, `${where}.href`, 300);
  if (href && !/^\/(?!\/)[^\s\\]*$/.test(href)) throw bad(`${where}.href is not a page here`);
  if (!WAYS.includes(h.way)) throw bad(`${where}.way is not known`);
  return { key: text(h.key, `${where}.key`, 200, { empty: false }), slug: slugOf(h.slug, where), group: text(h.group, `${where}.group`, 40, { empty: false }), code: text(h.code, `${where}.code`, 120), name: text(h.name, `${where}.name`, 240), way: h.way, href,
    animal: text(h.animal, `${where}.animal`, 80), units: text(h.units, `${where}.units`, 240), weapon: text(h.weapon, `${where}.weapon`, 240), total: money(h.total, `${where}.total`) };
}

/** A plan with nothing in it that isn't known, or a PlanError that says what is wrong. */
export function cleanPlan(p) {
  only(p, ['version', 'name', 'seed', 'set', 'people', 'passed', 'rows', 'log'], 'plan');
  if (p.version !== PLAN_VERSION) throw bad('plan.version is not known');
  only(p.set, ['every', 'apart', 'states', 'species', 'budget', 'bag', 'weapons'], 'plan.set');
  const set = {
    every: int(p.set.every, 'plan.set.every', 1, 10), apart: ['own', 'rest'].includes(p.set.apart) ? p.set.apart : 'own',
    states: [...new Set(list(p.set.states, 'plan.set.states', SLUGS.length).map((s) => slugOf(s, 'plan.set.states')))],
    species: [...new Set(list(p.set.species, 'plan.set.species', 30).map((s) => text(s, 'plan.set.species', 40, { empty: false })))],
    budget: p.set.budget === null || p.set.budget === undefined ? null : int(p.set.budget, 'plan.set.budget', 1, 1_000_000),
    bag: ['male', 'female'].includes(p.set.bag) ? p.set.bag : '',
    weapons: [...new Set(list(p.set.weapons, 'plan.set.weapons', 10).filter((w) => ['rifle', 'archery', 'muzzleloader'].includes(w)))],
  };
  const people = list(p.people, 'plan.people', LIMITS.people).map((x, i) => {
    only(x, ['id', 'name', 'home', 'begin'], `plan.people[${i}]`);
    return { id: idOf(x.id, 'a person’s id'), name: text(x.name, 'a person’s name', 60, { empty: false }), home: x.home ? slugOf(x.home, 'a person’s home') : '', begin: x.begin === null || x.begin === undefined ? null : int(x.begin, 'a person’s first year', 2000, 2200) };
  });
  const ids = new Set(people.map((x) => x.id));
  if (!people.length || ids.size !== people.length) throw bad('plan.people must name each person once');
  const years = new Set();
  const rows = list(p.rows, 'plan.rows', LIMITS.rows).map((r) => {
    only(r, ['year', 'hunt', 'locked', 'off', 'each'], 'a year');
    const year = int(r.year, 'a year', 2000, 2200);
    if (years.has(year)) throw bad(`${year} is in the plan twice`);
    years.add(year);
    if (!isObj(r.each)) throw bad(`${year} has no people`);
    const each = {};
    for (const [id, m] of Object.entries(r.each)) {
      if (!ids.has(id)) throw bad(`${year} names someone who is not in the plan`);
      only(m, ['on', 'together', 'hunt', 'locked', 'buy', 'cost'], `${year}, one person`);
      each[id] = {
        on: m.on !== false, together: m.together === true, hunt: m.together === true ? null : huntIn(m.hunt, `${year}, one person’s hunt`), locked: m.locked === true,
        buy: list(m.buy, `${year}, points to buy`, LIMITS.buy).map((b) => { only(b, ['slug', 'group', 'label'], 'points to buy'); return { slug: slugOf(b.slug, 'points to buy'), group: text(b.group, 'points to buy', 40), label: text(b.label, 'points to buy', 120) }; }),
        cost: money(m.cost, `${year}, a cost`),
      };
    }
    return { year, hunt: huntIn(r.hunt, `${year}, the shared hunt`), locked: r.locked === true, off: r.off === true, each };
  }).sort((a, b) => a.year - b.year);
  const log = list(p.log, 'plan.log', LIMITS.log).map((x) => {
    only(x, ['year', 'who', 'key', 'result', 'harvested', 'at'], 'a result');
    if (!RESULTS.includes(x.result)) throw bad('a result is not known');
    if (!ids.has(x.who)) throw bad('a result names someone who is not in the plan');
    if (typeof x.at !== 'string' || !DATE.test(x.at)) throw bad('a result has no date');
    return { year: int(x.year, 'a result’s year', 2000, 2200), who: x.who, key: text(x.key, 'a result’s hunt', 200), result: x.result, harvested: typeof x.harvested === 'boolean' ? x.harvested : null, at: x.at };
  });
  return { version: PLAN_VERSION, name: text(p.name, 'plan.name', 80), seed: int(p.seed, 'plan.seed', 0, 2 ** 31), set, people, passed: [...new Set(list(p.passed, 'plan.passed', LIMITS.passed).map((k) => text(k, 'plan.passed', 200, { empty: false })))], rows, log };
}

/** What someone with the link sees: names, years, hunts and prices. No home states, ids, budget, passes or results. */
export function sharedPlan(plan, year = 0) {
  const at = new Map(plan.people.map((p, i) => [p.id, `p${i + 1}`]));
  // The first name only, and never an address. Two people with one first name: the next name's first letter, then a number.
  const parts = plan.people.map((p) => p.name.trim().replace(/@.*$/, '').split(/\s+/).filter(Boolean));
  const first = parts.map((x) => x[0] || 'Hunter');
  const count = (l, n) => l.filter((y) => y === n).length;
  const longer = parts.map((x, i) => (count(first, first[i]) > 1 && x[1] ? `${first[i]} ${/^\d+$/.test(x[1]) ? x[1] : `${[...x[1]][0]}.`}` : first[i]));
  const names = longer.map((n, i) => (count(longer, n) > 1 ? `${n} (${longer.slice(0, i + 1).filter((y) => y === n).length})` : n));
  return {
    version: PLAN_VERSION, name: plan.name, people: plan.people.map((p, i) => ({ id: at.get(p.id), name: names[i] })),
    rows: plan.rows.filter((r) => r.year >= year).map((r) => ({ year: r.year, hunt: r.hunt, each: Object.fromEntries(Object.entries(r.each).map(([id, m]) => [at.get(id), { on: m.on, together: m.together, hunt: m.hunt, buy: m.buy, cost: m.cost }])) })),
  };
}

/**
 * The first year still to plan. It moves on early once everyone who hunts that year has a result for it: the year is
 * settled then, and the points they hold are next year's.
 */
export function planStart(plan, first) {
  const r = plan && plan.rows.find((x) => x.year === first);
  const on = r ? plan.people.filter((p) => r.each[p.id] && r.each[p.id].on) : [];
  return on.length && on.every((p) => resultOf(plan, first, p.id)) ? first + 1 : first;
}
/** The last result recorded for one person's year, or null. */
export const resultOf = (plan, year, who) => plan.log.filter((x) => x.year === year && x.who === who).pop() || null;
/** One result kept for a person's year: a new one takes the old one's place; result '' takes it away. */
export function withResult(plan, { year, who, key, result, harvested = null, at }) {
  const log = plan.log.filter((x) => !(x.year === year && x.who === who));
  return { ...plan, log: result ? [...log, { year, who, key, result, harvested, at }].slice(-LIMITS.log) : log };
}
/** The hunts of the years before `first` that were really hunted, for planParty()'s `past` (years counted from `first`). */
export function pastOf(plan, first) {
  const together = [];
  const own = new Map(plan.people.map((p) => [p.id, []]));
  for (const r of plan.rows) {
    if (r.year >= first) continue;
    let went = 0;
    for (const p of plan.people) {
      const m = r.each[p.id];
      const h = m && (m.together ? r.hunt : m.hunt);
      const said = resultOf(plan, r.year, p.id);
      if (!m || !m.on || !h || (said && ['not', 'points', 'skipped'].includes(said.result))) continue;
      own.get(p.id).push({ ...h, t: r.year - first });
      if (m.together) went += 1;
    }
    if (r.hunt && went) together.push({ ...r.hunt, t: r.year - first });
  }
  return { together, own };
}
