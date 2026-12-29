// The guided start (/start/): sorts the hunts of the states and animals picked into short, medium and long plans, and
// adds up what a points plan costs from the first year to the tag. No DOM (tests/start.test.mjs). docs/START.md.
//
// Prices are the state's own (costs.js); what a waiting year needs is src/point-costs.mjs. Nothing is forecast: a plan's
// cost is today's prices times the years picked, and the years a hunt takes come only from the agency's last draw (Pro).
import { costForHunt } from './costs.js';
import { BIG_GAME_GROUPS, nextDeadline } from './finder-core.js';
import { closedTo, systemOf } from './finder-fit.js';
import { LICENSE_POINTS } from './point-types.js';
import { skipsDrawing } from './search-core.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const cents = (n) => Math.round(n * 100) / 100;
const sum = (list) => cents(list.reduce((n, x) => n + x, 0));

/** Joe's three horizons, in years from now. A year of 0 means the points held today are enough. */
export const BANDS = { short: [0, 4], medium: [5, 10], long: [11, Infinity] };
export const bandOf = (years) => (!isNum(years) ? null : years <= BANDS.short[1] ? 'short' : years <= BANDS.medium[1] ? 'medium' : 'long');
/** The years each section can add up, and where its slider starts. */
export const SPANS = { medium: { min: 5, max: 10, start: 10 }, long: { min: 11, max: 30, start: 20 } };
export const WHENS = ['short', 'medium', 'long'];

/* ----------------------------------------------------------- answers -- */

export const emptyAnswers = () => ({ states: [], species: [], home: '', budget: null, when: '' });
/** The answers in an address. `known`: { states: [slug], homes: [code] }. Anything it doesn't know is dropped. */
export function readAnswers(params, known) {
  const list = (k, ok) => [...new Set(String(params.get(k) || '').split(',').filter((x) => ok.includes(x)))];
  const budget = /^\d{1,6}$/.test(params.get('budget') || '') ? Number(params.get('budget')) : null;
  return {
    states: list('states', known.states), species: list('species', BIG_GAME_GROUPS),
    home: known.homes.includes(params.get('home')) ? params.get('home') : '',
    budget: budget > 0 ? budget : null, when: WHENS.includes(params.get('when')) ? params.get('when') : '',
  };
}
export function answersQuery(a) {
  const q = new URLSearchParams();
  if (a.states.length) q.set('states', a.states.join(','));
  if (a.species.length) q.set('species', a.species.join(','));
  if (a.home) q.set('home', a.home);
  if (a.budget) q.set('budget', String(a.budget));
  if (a.when) q.set('when', a.when);
  return q;
}

/* -------------------------------------------------------- yearly cost -- */

/** The yearly-cost rule for a hunt's point system (src/point-costs.mjs), or null when the table has none. */
export function ruleFor(table, slug, sys) {
  const mine = table && table[slug] && sys ? table[slug][sys.id.replace(/\.TYPE$/, '')] : null;
  if (!mine) return null;
  const words = `${sys.species || ''}`.toLowerCase();
  return [mine].flat().find((r) => !r.of || new RegExp(r.of).test(words)) || null;
}

/** A waiting year's lines from the fee file: [{ cost_id, name, amount, shared, source }]; null if any price is missing. */
export function yearLines(doc, rule, res) {
  const ids = rule && rule.year[res];
  if (!doc || !ids) return null;
  const lines = ids.map((id) => doc.costs.find((c) => c.cost_id === id));
  if (lines.some((c) => !c || !isNum(c.amount))) return null;
  // A license for the state, not for one animal, is bought once however many animals are applied for.
  return lines.map((c) => ({ cost_id: c.cost_id, name: c.name, item: c.item, amount: c.amount, shared: c.item === 'license' && !c.species && !!c.once_per_year, source: c.source, year: c.year || null }));
}

/**
 * A points plan from the first year to the tag, drawing in year `years`: years - 1 waiting years, then the year of the
 * hunt. `final` is costs.js costForHunt() for one hunt. A line bought every year is one row with both counts added.
 * → { years, rows: [{ name, each, times, sum, item }], total, yearly, draw, missing }
 */
export function lifetime(waiting, final, years) {
  const wait = Math.max(0, years - 1);
  const rows = new Map();
  const put = (l, times) => {
    if (!times) return;
    const key = `${l.cost_id}|${l.amount}`;
    const row = rows.get(key) || { cost_id: l.cost_id, name: l.name, item: l.item, each: l.amount, times: 0, source: l.source || null };
    row.times += times;
    rows.set(key, row);
  };
  for (const l of waiting) put(l, wait);
  const last = ((final && final.lines) || []).filter((l) => !l.owned);
  for (const l of last) put(l, 1);
  const out = [...rows.values()].map((r) => ({ ...r, sum: isNum(r.each) ? cents(r.each * r.times) : null }));
  const rank = { license: 0, 'point fee': 1, 'application fee': 2, tag: 4 };
  out.sort((a, b) => (rank[a.item] ?? 3) - (rank[b.item] ?? 3));
  const yearly = sum(waiting.map((l) => l.amount));
  const draw = final && isNum(final.total) ? final.total : null;
  return { years, rows: out, yearly, draw, waited: cents(yearly * wait), total: draw === null ? null : cents(yearly * wait + draw), missing: draw === null ? ((final && final.unknown && final.unknown[0]) || {}).reason || 'The agency’s price list has no full price for this hunt.' : null };
}

/* ------------------------------------------------------------- sorting -- */

// Categories only some hunters may use (65 and over, disabled, master hunters): never offered as anyone's plan.
const SPECIAL = new Set(Object.values(LICENSE_POINTS).flatMap((t) => t.sets.flatMap((s) => s.types.filter((x) => x.special).map((x) => `${s.id}|${x.key}`))));

export const forAnyone = (sys) => !SPECIAL.has(`${sys.id}|${sys.species}`);

// Tags only some hunters may hold (mobility impaired, military, veterans, youth, the Hopi Tribe's own hunts), that need an
// outfitter whose price no agency prints (Nevada's guided draw, Idaho's outfitter tags), or that take no animal
// (pursuit-only permits, Montana's hound license), that need Washington's Master Hunter certificate, or that go with a
// permit already held (Utah's elk control). An agency says it in the name, the limits, the weapon or its odds note.
const SOME_ONLY = /mobility|military|veteran|wounded warrior|\bhopi\b|PTHFV|guided nonresidents|outfitter allocation|outfitter agreement|disab|\byouth\b|pursuit|hound license|master hunter|qualifying permit|falconry|camp navajo:|fort huachuca:|fort huachuca in unit|camp navajo in unit/i;
// Good on one closed piece of ground, by the agency's own line for it. FWP: "Only valid on the Prison Ranch ArchEquip only
// area" (2026 regulations, p. 55). CPW on Unit 512, the Air Force Academy: hunters
// "must pay an AFA access fee" and "all rifle deer hunting is escorted" (2026 big game brochure).
const ONE_PLACE = new Set(['montana|213-20']);
const onePlace = (F) => ONE_PLACE.has(`${F.slug}|${F.code}`) || (F.slug === 'colorado' && F.units.length > 0 && F.units.every((u) => u === '512'));
/** Every line an agency's words about who may hunt can stand in. */
export const wordsOf = (F) => [F.name, F.weaponText, F.category, ...(F.limits || []), F.raw && F.raw.oddsNote, F.raw && F.raw.details && F.raw.details.noOddsAgencyDetail].filter(Boolean).join(' | ');
export const someOnly = (F) => SOME_ONLY.test(wordsOf(F)) || onePlace(F);
/** ODFW on this tag: "nearly 100% private land … Do not purchase this tag unless you already have access to a place to hunt." */
const PRIVATE_ACCESS = new Set(['oregon|GEN-ELK-DAMAGE']);
/** Good on private land only: no use without a landowner's yes, so never suggested. */
export const privateLand = (F) => F.privateOnly === true || PRIVATE_ACCESS.has(`${F.slug}|${F.code}`) || /private[- ]lands?\b/i.test(wordsOf(F));
/** A permit listed with no season at all (Alaska's stranded muskox): nothing to plan a year around. */
const noSeason = (F) => F.source === 'western' && !F.ranges.length && !F.seasonWords;
/** A nonresident's Montana deer or elk permit: the combination license is drawn first, with points of its own. */
export const needsCombination = (F, res, sys) => F.slug === 'montana' && res === 'nonresident' && !!sys && /^(deer|elk) permit$/i.test(sys.species || '');

/** How this residency gets the tag: 'open' (no drawing), 'random' (drawn, no points), 'points', 'other' or 'shut'. */
export function wayOf(F, residency, hasPoints = true) {
  if (closedTo(F, residency)) return 'shut';
  const how = F.how && F.how[residency === 'nonresident' ? 'NR' : 'R'];
  if (how === 'special' || someOnly(F)) return 'other';
  // ADF&G prints no word on who may hunt some of its registration hunts: not one to send a nonresident to.
  if (F.slug === 'alaska' && residency === 'nonresident' && F.closedNR === null) return 'other';
  if (skipsDrawing(F, residency)) return 'open';
  // Idaho draws its nonresident general deer and elk tags, so those general seasons are a random draw here.
  if (how !== 'draw' && F.kind !== 'draw' && !(F.slug === 'idaho' && F.kind === 'general')) return 'other';
  if (hasPoints && F.pointsKnown === false) return 'other'; // the state's file doesn't say if points are used
  const sys = systemOf(F, residency);
  if (sys && !forAnyone(sys)) return 'other';
  return sys ? 'points' : 'random';
}

/** Hunts counted by what they cost: [{ total, listed, n, F, male }], the price most hunts with a male tag have first. */
function pricesOf(hunts, costOf) {
  const by = new Map();
  for (const F of hunts) {
    const c = costOf(F);
    const key = c && isNum(c.total) ? c.total : 'none';
    const at = by.get(key) || { total: key === 'none' ? null : key, n: 0, male: 0, F };
    at.n += 1;
    if (F.bag === 'male' || F.bag === 'either') at.male += 1;
    by.set(key, at);
  }
  return [...by.values()].sort((a, b) => (b.total !== null) - (a.total !== null) || b.male - a.male || b.n - a.n || a.total - b.total);
}

/**
 * The three horizons for the hunts picked.
 *   loaded  Map(slug → search-data.js loadState())   docs  Map(slug → costs.json)   table  point-costs.json
 *   residency(slug) → 'resident' | 'nonresident'     fit(F) → finder-fit.js result, or null without Pro
 * → { now: [{ slug, group, way, hunts, prices, next, likely }], plans: [{ slug, group, sys, kind, cap, rule, waiting,
 *     hunts, prices, bands: { short, medium, long, unknown } | null }], other, youth }
 */
export function sortHunts({ loaded, docs, table, species, residency, fit = () => null, entitled = () => false, today }) {
  const want = new Set(species.length ? species : BIG_GAME_GROUPS);
  const now = new Map();
  const plans = new Map();
  const left = { other: 0, youth: 0 };
  const memo = new Map();
  const costOf = (F, res) => {
    const doc = docs.get(F.slug);
    const code = F.source === 'western' ? F.urlCode : F.code.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const at = doc && doc.hunts[code];
    if (at === undefined || at === null) return null;
    const key = `${F.slug}|${Array.isArray(at) ? at[0] : at}|${res}`;
    if (!memo.has(key)) memo.set(key, costForHunt(doc, code, { residency: res === 'nonresident' ? 'NR' : 'R' }));
    return memo.get(key);
  };
  for (const [slug, st] of loaded) {
    if (st.kind !== 'ok') continue;
    const res = residency(slug);
    for (const F of st.records) {
      if (!want.has(F.group) || F.drawOver || F.twin) continue;
      const way = wayOf(F, res, !st.info || st.info.hasPoints !== false);
      if (way === 'shut') continue;
      if ((costOf(F, res) || {}).closed) continue; // the agency's price list has no way in for this residency
      if (F.youth === true) { left.youth += 1; continue; }
      if (way === 'other' || (way === 'open' && (privateLand(F) || noSeason(F)))) { left.other += 1; continue; }
      if (way === 'points') {
        const sys = systemOf(F, res);
        const key = `${slug}|${F.group}|${sys.key}`;
        if (!plans.has(key)) plans.set(key, { key, slug, group: F.group, sys, res, hunts: [] });
        plans.get(key).hunts.push(F);
      } else {
        const key = `${slug}|${F.group}|${way}`;
        if (!now.has(key)) now.set(key, { key, slug, group: F.group, way, res, hunts: [] });
        now.get(key).hunts.push(F);
      }
    }
  }
  const order = (a, b) => a.slug.localeCompare(b.slug) || BIG_GAME_GROUPS.indexOf(a.group) - BIG_GAME_GROUPS.indexOf(b.group);
  return {
    costOf,
    left,
    now: [...now.values()].map((g) => {
      const dates = g.way === 'random' ? g.hunts.map((F) => nextDeadline(F, g.res, today)).filter(Boolean).sort((a, b) => a.close.localeCompare(b.close)) : [];
      const fits = entitled(g.slug) && g.way === 'random' ? g.hunts.map(fit) : null;
      return { ...g, prices: pricesOf(g.hunts, (F) => costOf(F, g.res)), next: dates[0] || null, likely: fits ? fits.filter((x) => x && x.group === 'likely').length : null };
    }).sort((a, b) => (a.way === 'random') - (b.way === 'random') || order(a, b)),
    plans: [...plans.values()].map((p) => {
      const rule = ruleFor(table, p.slug, p.sys);
      const out = { ...p, rule, cap: (rule && rule.cap) || null, waiting: yearLines(docs.get(p.slug), rule, p.res === 'nonresident' ? 'NR' : 'R'), prices: pricesOf(p.hunts, (F) => costOf(F, p.res)), bands: null };
      if (entitled(p.slug)) {
        out.bands = { short: [], medium: [], long: [], unknown: [] };
        for (const F of p.hunts) { const x = fit(F); const years = x ? x.years : null; out.bands[bandOf(years) || 'unknown'].push({ F, years, need: x ? x.need : null }); }
        for (const b of Object.values(out.bands)) b.sort((x, y) => (x.years ?? 0) - (y.years ?? 0) || x.F.code.localeCompare(y.F.code));
      }
      return out;
    }).sort(order),
  };
}

/** What another year of this plan adds for a hunter who already pays the state's own license for another animal. */
export const addOn = (waiting) => (waiting.some((l) => l.shared) ? sum(waiting.filter((l) => !l.shared).map((l) => l.amount)) : null);

/** The points plans a section shows. One the agency caps below the section's first year fills up sooner, so it is a short plan. */
export const plansIn = (plans, band) => plans.filter((p) => (band === 'short' ? p.cap !== null && p.cap < BANDS.medium[0] : p.cap === null || p.cap >= BANDS[band][0]));

/** Within the yearly budget: a hunt by its whole price, a plan by its waiting year. An unknown price is never hidden. */
export const affords = (amount, budget) => !budget || !isNum(amount) || amount <= budget;
