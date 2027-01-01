// Copied from jemmons25/ORHUNTPLAN planner/plan.js at 8ebf5471cc8b8530035abd038475a12dc4792f7d by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Short, medium and long-term plans per hunter and party, across every loaded state (Oregon's My Plan, run
// across states). Every line carries the record ids it came from; every figure HuntPlan works out carries
// computed_label; a year count is never a forecast.
import { evaluateHunt, nextDraw, sameSeries } from './evaluate.js';
import { reasonsFor, scoreHunt, stepWords } from './score.js';
import { drawThreshold, strategyFor } from './strategies.js';
import { BIG_GAME_GROUPS, residencyFor, speciesGroup, speciesMatches, toNumber } from './normalize.js';
import { computedLabel, costLabel, money, notAForecast, RANK_LABEL } from './labels.js';
import { modelFor } from './models/index.js';
import { FEW_APPLICANTS } from './models/common.js';

const LONG_YEARS = 5; // years_until 5+ means the plan's sixth year or later
const HARD_RANDOM_PCT = 10; // a no-point drawing where under 10% drew (agency counts) is listed with the hard hunts

/** The plan year: the season year of the next drawing that closes on or after today, from draws.json. */
export function planYearFor(bundles, today) {
  let best = null;
  for (const b of Object.values(bundles)) for (const d of b.drawsById.values()) {
    const close = d.apply_close && d.apply_close.date;
    if (close && close >= today && d.kind === 'draw' && Number.isFinite(Number(d.season_year))) {
      if (!best || close < best.close) best = { close, year: Number(d.season_year), draw_id: d.draw_id, state: b.state };
    }
  }
  if (best) return { year: best.year, basis: `season year of the next drawing that closes after ${today} (${best.state} ${best.draw_id}, ${best.close})` };
  const y = Number(String(today).slice(0, 4));
  return { year: y + 1, basis: `no drawing HuntPlan has closes after ${today}; the next calendar year is used` };
}

function chanceSummary(c) {
  if (!c) return { status: 'not published', words: 'No draw figures recorded.' };
  return {
    status: c.status, words: c.words, chance_pct: c.chance_pct ?? null, chance_source: c.chance_source || null,
    odds_pct_published: c.odds_pct_published ?? null, drawn_pct_computed: c.drawn_pct_computed ?? null,
    computed_label: c.computed_label || null, odds_year: c.odds_year ?? null, combined_note: c.combined_note || null, note: c.note || null,
    lowest_point_level_drawn: c.lowest_point_level_drawn ?? null, pool: c.pool || null,
    applicants: c.applicants ?? null, drawn: c.drawn ?? null, all_applicants_drew: !!c.all_applicants_drew, signal: c.signal || null,
    season_kind: c.season_kind || null, not_a_draw_chance: !!c.not_a_draw_chance,
  };
}

function lineFrom(ev, extra) {
  return {
    hunter_id: extra.hunter ? extra.hunter.id : null, hunter_name: extra.hunter ? extra.hunter.name : null,
    state: ev.state, agency: ev.agency, record_id: ev.record_id, hunt_id: ev.hunt_id, species: ev.species, name: ev.name, area_text: ev.area_text,
    residency: ev.residency, action: extra.action, choice: extra.choice || null, saved: !!extra.saved,
    weapon: { match: ev.weapon.match, flag: ev.weapon.flag, words: ev.weapon.words, classes: ev.weapon.classes || [], text: ev.weapon.text ?? null },
    point_system: ev.point_system ? { system_id: ev.point_system.system_id, kind: ev.point_system.kind, describe: ev.point_system.describe } : { reason: ev.point_system_reason },
    points: ev.points, chance: chanceSummary(ev.chance), other_pools: ev.pools.filter((p) => p !== ev.chance).map(chanceSummary),
    years_until: ev.years_until, earlier_years: ev.earlier_years,
    steps: stepWords(ev), steps_all: ev.steps, steps_note: ev.steps_note, steps_not_recorded: ev.steps_not_recorded,
    step_draws: ev.step_draws.map((d) => ({ draw_id: d.draw_id, name: d.name, system_id: d.system_id, points: d.points, chance: chanceSummary(d.chance), deadline: d.deadline, not_combined: d.not_combined, earlier_years: d.earlier_years })),
    deadlines: ev.deadlines, cost: ev.cost, season: ev.season_text, hunt_year: ev.hunt_year,
    reason: reasonsFor(ev, extra.prefs || {}),
    ranking: extra.score ? { score: extra.score.score, computed_label: extra.score.label, what: extra.score.what } : null,
    record_ids: ev.record_ids,
  };
}

/** Kinds where reaching last year's lowest level means a tag: points are drawn in order. Everything else is a lottery. */
const inOrder = (ev) => !!ev.point_system && ev.point_system.kind === 'preference';

/** Every drawing this hunter would enter has closed for the season being planned (Alaska's, in December). */
function closedThisYear(ev, planYear) {
  const ids = new Set(ev.main_draws.map((d) => d.draw_id));
  const main = ev.deadlines.filter((d) => ids.has(d.draw_id) || ev.main_draws.some((m) => sameSeries(m.draw_id, d.draw_id)));
  return ev.otc.otc !== true && main.length > 0 && main.every((d) => /^closed for this year/.test(d.status || '') && Number(d.season_year) >= planYear);
}

/** Why a hunt is listed as hard to draw, from the agency's own figures. */
function hardWords(ev) {
  const c = ev.chance;
  if (c && c.chance_pct !== null && c.chance_pct !== undefined) return `under ${HARD_RANDOM_PCT}% drew in ${ev.agency}'s figures (${c.words})`;
  const all = c && c.hunt_applicants > 0 && c.hunt_drawn !== null ? ` For the whole hunt, ${c.hunt_drawn.toLocaleString('en-US')} of ${c.hunt_applicants.toLocaleString('en-US')} first-choice applicants drew.` : '';
  return `Your points reach the lowest level that drew, but this drawing is by chance, so that does not mean a tag, and ${ev.agency} prints no figure at your points.${all}`;
}

function classify(ev, threshold) {
  if (ev.otc.otc === true) return 'otc';
  const c = ev.chance;
  const pct = c ? c.chance_pct : null;
  const years = ev.years_until ? ev.years_until.years : null;
  const kind = ev.point_system ? ev.point_system.kind : null;
  if (pct !== null && pct !== undefined && pct >= threshold) {
    // One or two applicants (WGFD's "1 of 1") say little about next year, unless points are drawn in order and yours reach it.
    const few = c.applicants !== null && c.applicants !== undefined && c.applicants < FEW_APPLICANTS;
    return few && !(inOrder(ev) && years === 0) ? 'random' : 'ready';
  }
  // Points at last year's lowest level drawn count as ready only where no figure at the hunter's own line says otherwise
  // (Montana's .2 - 1.8 PP group drew 0% in 2026 although 0 PP drew in the random share).
  // In a bonus, weighted or hybrid drawing the lowest level that drew was luck: 18,538 applied for Nevada's 2 moose tags.
  if (years === 0 && kind && kind !== 'none' && (pct === null || pct === undefined)) return inOrder(ev) ? 'ready' : 'hard';
  if (years !== null && years !== undefined && years >= 1 && years < LONG_YEARS) return 'medium';
  if (years !== null && years !== undefined && years >= LONG_YEARS) return 'long';
  if (pct !== null && pct !== undefined) return pct < HARD_RANDOM_PCT ? 'hard' : 'random';
  return 'unknown';
}

const LANDOWNER_VOUCHER = /\b(voucher|authorization)\b/i;
/** Sold only through a landowner or ranch: every way to get it is a landowner's (draws.json landowners_only, or a voucher). */
function landownerOnly(bundle, ev) {
  const recs = ev.main_draws.map((d) => bundle.drawsById.get(d.draw_id)).filter(Boolean);
  return recs.length > 0 && recs.every((r) => r.landowners_only === true || LANDOWNER_VOUCHER.test(String(r.name || '')));
}

/** The first of the preferred list, else of the other, as a list of none or one. */
const first1 = (a, b) => (a.length ? a : b).slice(0, 1);

const MANY_POINTS_OVER = 5;
/** Drawing an easy hunt with many points spends them all: said, never decided for the hunter. */
function pointsSpentWords({ ev, cls }) {
  const y = ev.years_until;
  if (cls !== 'ready' || !ev.point_system || ev.point_system.kind === 'none' || !y || y.years !== 0) return null;
  const over = Number(y.points_now) - Number(y.counted_from.lowest_point_level_drawn);
  if (!(over >= MANY_POINTS_OVER)) return null;
  return `You hold ${y.points_now} points and this hunt drew at ${y.counted_from.lowest_point_level_drawn} in ${y.counted_from.year}. Check what drawing it does to your points before you spend them here.`;
}

function wantedGroups(profile, hunter) {
  const prefs = profile.preferences || {};
  if (prefs.species && prefs.species.length) return prefs.species.map((s) => speciesGroup(s) || s);
  const saved = profile.saved_hunts.filter((s) => !s.hunter_ids.length || s.hunter_ids.includes(hunter.id));
  const fromSaved = saved.map((s) => s.record_id.split(':').slice(2).join(':')).map((sp) => speciesGroup(sp)).filter(Boolean);
  return fromSaved.length ? [...new Set(fromSaved)] : BIG_GAME_GROUPS;
}

function statesAllowed(bundles, prefs) {
  const t = prefs.travel || {};
  // avoid_states are left out; travel.states only ranks (score.js), so a good hunt elsewhere is still shown.
  return Object.keys(bundles).filter((st) => !(t.avoid_states || []).includes(st)).map((st) => bundles[st]).filter(Boolean);
}

/**
 * A hunter's chosen hunts in one state checked against the state's same_year_limits (for a saved list or an
 * application the hunter builds): returns kept, blocked (with the agency's words), choices, and the limits the
 * state states only in words. `recordIds` are hunt record ids in that state, in the hunter's order of preference.
 */
export function checkSameYearLimits(bundle, recordIds, { hunter = null, residency = null, today } = {}) {
  const res = residency || residencyFor(hunter, bundle.state) || 'NR';
  const lines = recordIds.map((id, i) => {
    const hunt = bundle.huntsById.get(id);
    if (!hunt) throw new Error(`${id} is not a ${bundle.state} hunt`);
    const ev = evaluateHunt(bundle, hunt, { hunter, residency: res, today });
    const l = lineFrom(ev, { hunter, action: 'apply', choice: i === 0 ? 'first' : null });
    l.main_draw_ids = ev.main_draws.map((d) => d.draw_id);
    l.ranking = { score: recordIds.length - i }; // the hunter's own order
    return l;
  });
  const r = applySameYearLimits(bundle, lines, res);
  const a = applyApplicationLimits(bundle, r.kept, res, { hunter });
  return { state: bundle.state, residency: res, kept: a.kept, blocked: [...r.blocked, ...a.blocked], choices: r.choices,
    application_limits: a.limits, rules_in_words: wordsOnlyLimits(bundle, [...r.kept, ...r.blocked]) };
}

/** Which residency a same-year limit covers: applies_to.residency, or applies_to as one word; else both. */
function limitResidency(lim) {
  const a = lim.applies_to;
  const w = String((a && typeof a === 'object' ? a.residency : a) || '').toLowerCase().trim();
  if (w === 'resident' || w === 'residents') return 'R';
  if (w === 'nonresident' || w === 'nonresidents') return 'NR';
  return 'both';
}

/**
 * Same-year limits from planner.json, applied to one hunter's lines in one state for the year.
 * - "bars" / "if_then": applying for a line in if_applying_for (draw_ids, and species / hunt_ids where given)
 *   bars the lines in may_not_apply_for (draw_ids or hunt_ids, or 'all_other_draws'), except lines in
 *   except.draw_ids, except.species or except.hunt_ids (Idaho IDAPA 320.11.a excepts black bear).
 * - "one_of": only one line among the limit's hunt_ids, or its draw_ids (and species where given).
 * - "one_weapon_per_species": one weapon for each of the limit's species (Washington's deer and elk tags);
 *   lines for that species with another weapon are blocked, and the choice is offered.
 * A limit for residents only (applies_to.residency, Utah) is not applied to a nonresident, or the reverse.
 * An empty hunt_ids list means the rule names no hunt this year, so it blocks nothing.
 */
function applySameYearLimits(bundle, lines, residency = null) {
  const limits = (bundle.planner && bundle.planner.same_year_limits) || [];
  const blocked = [];
  const choices = [];
  const kept = [...lines].sort((a, b) => (b.ranking ? b.ranking.score : 0) - (a.ranking ? a.ranking.score : 0));
  const drawIdsOf = (l) => (l.main_draw_ids || []);
  const inDraws = (l, ids) => Array.isArray(ids) && drawIdsOf(l).some((d) => ids.some((x) => sameSeries(d, x)));
  const inHunts = (l, ids) => Array.isArray(ids) && ids.map(String).includes(String(l.hunt_id));
  const inSpecies = (l, sp) => Array.isArray(sp) && sp.some((x) => speciesMatches(l.species, x) || String(l.species).toLowerCase() === String(x).toLowerCase());
  const matchesSet = (l, set, { needAll = false } = {}) => {
    if (!set) return false;
    const tests = [];
    if (Array.isArray(set.draw_ids) && set.draw_ids.length) tests.push(inDraws(l, set.draw_ids));
    if (Array.isArray(set.hunt_ids) && set.hunt_ids.length) tests.push(inHunts(l, set.hunt_ids));
    if (Array.isArray(set.species) && set.species.length) tests.push(inSpecies(l, set.species));
    if (!tests.length) return false;
    return needAll ? tests.every(Boolean) : tests.some(Boolean);
  };
  const excepted = (l, lim) => {
    const e = lim.except && !Array.isArray(lim.except) ? lim.except : {};
    return inDraws(l, e.draw_ids) || inHunts(l, e.hunt_ids) || inSpecies(l, e.species);
  };
  const weaponKey = (l) => ((l.weapon && l.weapon.classes) || []).slice().sort().join('+');
  limits.forEach((lim, i) => {
    const ref = `${bundle.state}/planner.json#same_year_limits[${i}]${lim.limit_id ? `:${lim.limit_id}` : ''}`;
    const agencyWords = lim.agency_words || (lim.may_not_apply_for && lim.may_not_apply_for.words) || lim.words || '';
    const limRes = limitResidency(lim);
    if (residency && limRes !== 'both' && limRes !== residency) return; // e.g. Utah's resident-only limits
    const active = kept.filter((l) => !blocked.some((b) => b.line === l));
    if (lim.kind === 'one_of') {
      const byHunts = Array.isArray(lim.hunt_ids) && lim.hunt_ids.length;
      const byDraws = Array.isArray(lim.draw_ids) && lim.draw_ids.length;
      if (!byHunts && !byDraws) return;
      const hits = active.filter((l) => (byHunts ? inHunts(l, lim.hunt_ids) : inDraws(l, lim.draw_ids))
        && (!(lim.species || []).length || inSpecies(l, lim.species)) && !excepted(l, lim));
      for (const l of hits.slice(1)) blocked.push({ line: l, by: lim, ref, words: `${bundle.agency}: "${agencyWords}" Kept ${hits[0].hunt_id} (${hits[0].species}); ${l.hunt_id} moved out of this year's list.` });
    } else if (lim.kind === 'bars' || lim.kind === 'if_then') {
      // Every set given in if_applying_for must fit (draw and species and hunt), so a species list narrows the draw.
      const trigger = active.find((l) => matchesSet(l, lim.if_applying_for, { needAll: true }));
      if (!trigger) return;
      const bar = lim.may_not_apply_for || {};
      // A bar names draws and/or hunts, and a species where given: a line is barred only if it fits all of them
      // (Nevada: nonresident mule deer in the main draw, not every main-draw hunt).
      const barRes = limitResidency({ applies_to: bar.residency || null });
      if (residency && barRes !== 'both' && barRes !== residency) return;
      for (const l of active) {
        if (l === trigger) continue;
        const barred = bar.draw_ids === 'all_other_draws' ? (!(bar.species || []).length || inSpecies(l, bar.species)) : matchesSet(l, bar, { needAll: true });
        if (barred && !excepted(l, lim)) blocked.push({ line: l, by: lim, ref, words: `${bundle.agency}: "${agencyWords}" Applying for ${trigger.hunt_id} (${trigger.species}) bars ${l.hunt_id} (${l.species}) this year.` });
      }
    } else if (lim.kind === 'one_of_classes') {
      // Only one of the named classes in a year (Nevada: junior or general mule deer). A line's class is taken from
      // the limit's own class lists where given ({ classes: [{ name, hunt_ids }] } or class_hunt_ids), otherwise from
      // the class words in the agency's hunt name; a "general" class is a line that fits no other class.
      const cls = (lim.classes || []).map((c) => (typeof c === 'string' ? { name: c, hunt_ids: (lim.class_hunt_ids || {})[c] || null } : c));
      const words = (c) => String(c.name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && w !== 'general');
      const byWords = (l, c) => { const n = String(l.name || '').toLowerCase(); return words(c).every((w) => n.includes(w)); };
      const classOf = (l) => {
        const listed = cls.find((c) => Array.isArray(c.hunt_ids) && c.hunt_ids.map(String).includes(String(l.hunt_id)));
        if (listed) return { name: listed.name, by: 'the limit\'s hunt list' };
        const named = cls.filter((c) => !/\bgeneral\b/i.test(c.name) && !Array.isArray(c.hunt_ids) && byWords(l, c));
        if (named.length === 1) return { name: named[0].name, by: 'the class words in the agency\'s hunt name' };
        const gen = cls.find((c) => /\bgeneral\b/i.test(c.name) && !Array.isArray(c.hunt_ids) && byWords(l, c));
        if (!named.length && gen) return { name: gen.name, by: 'the class words in the agency\'s hunt name (no other class fits)' };
        return null;
      };
      const hits = active.map((l) => ({ l, c: (!(lim.draw_ids || []).length || inDraws(l, lim.draw_ids)) && (!(lim.species || []).length || inSpecies(l, lim.species)) ? classOf(l) : null })).filter((x) => x.c);
      // A drawing comes before a license bought later: New Mexico bars holding a draw and a private-land elk license, not
      // applying, and the private-land one can still be bought if the drawing fails.
      hits.sort((x, y) => (x.l.action === 'buy over the counter') - (y.l.action === 'buy over the counter'));
      const names = [...new Set(hits.map((x) => x.c.name))];
      if (names.length >= 2) {
        const keep = hits[0].c.name;
        choices.push({ limit_id: lim.limit_id || null, kind: lim.kind, state: bundle.state, words: `${bundle.agency}: "${agencyWords}" Pick one: ${names.join(', or ')}. HuntPlan kept ${keep} (${hits.some((x) => x.c.name !== keep && x.l.action === 'buy over the counter') ? 'the drawing comes first; the other can wait until you know the result' : 'your top-ranked line'}).`,
          options: names.map((n) => ({ class: n, chosen: n === keep, record_ids: hits.filter((x) => x.c.name === n).map((x) => x.l.record_id) })), source: lim.source || null, record_id: ref });
        for (const x of hits.filter((y) => y.c.name !== keep)) blocked.push({ line: x.l, by: lim, ref, words: `${bundle.agency}: "${agencyWords}" ${x.l.hunt_id} is ${x.c.name} (by ${x.c.by}); you kept ${keep} this year.` });
      }
    } else if (lim.kind === 'one_weapon_per_species') {
      for (const sp of lim.species || []) {
        const hits = active.filter((l) => inSpecies(l, [sp]) && (!(lim.draw_ids || []).length || inDraws(l, lim.draw_ids)) && weaponKey(l) && !excepted(l, lim));
        const weapons = [...new Set(hits.map(weaponKey))];
        if (weapons.length < 2) continue;
        const chosen = weaponKey(hits[0]); // the top-ranked line's weapon
        const options = weapons.map((w) => ({ weapon: w.split('+'), chosen: w === chosen, record_ids: hits.filter((l) => weaponKey(l) === w).map((l) => l.record_id) }));
        choices.push({ limit_id: lim.limit_id || null, species: sp, state: bundle.state, words: `${bundle.agency}: "${agencyWords}" Pick one weapon for ${sp} this year: ${options.map((o) => o.weapon.join(' or ')).join(', or ')}. HuntPlan kept ${chosen.split('+').join(' or ')} (your top-ranked ${sp} line); choose another to swap.${lim.except && lim.except.words ? ` ${lim.except.words}` : ''}`, options, source: lim.source || null, record_id: ref });
        for (const l of hits.filter((x) => weaponKey(x) !== chosen)) blocked.push({ line: l, by: lim, ref, words: `${bundle.agency}: "${agencyWords}" ${l.hunt_id} is ${weaponKey(l).split('+').join(' or ')}; your ${sp} weapon this year is ${chosen.split('+').join(' or ')} (${hits[0].hunt_id}).` });
      }
    }
  });
  const blockedSet = new Set(blocked.map((b) => b.line));
  return {
    kept: kept.filter((l) => !blockedSet.has(l)),
    choices,
    blocked: blocked.filter((b, j) => blocked.findIndex((x) => x.line === b.line) === j).map((b) => ({ ...b.line, blocked_from: b.line.action, action: 'blocked this year', blocked_by: { limit_id: b.by.limit_id || null, kind: b.by.kind, words: b.words, source: b.by.source || null, record_id: b.ref }, record_ids: { ...b.line.record_ids, planner: [...(b.line.record_ids.planner || []), b.ref] } })),
  };
}

/**
 * planner.json application_limits (kind "max_applications"): a cap on how many applications a hunter may send.
 * Read per limit: max; scope from hunt_ids, draw_ids, units (structured) and species; residency from `residency`,
 * applies_to.residency, or the word resident / nonresident in applies_to; `per` "species" (the default: the cap counts
 * each species on its own) or "limit" (one count for every line in scope).
 * A limit is applied only where its scope is structured (hunt_ids, draw_ids or units, or scope_complete: true); one
 * whose area or group is named only in words (Alaska's "nonresident moose drawing hunts in Unit 23") is shown with
 * the agency's quote and not applied, and the plan says why. A limit for guided hunters (applies_to says guide, or
 * guided_only: true) is applied only to a line whose hunt says a guide is required, or for a hunter marked guided.
 * Lines over the cap are blocked, lowest-ranked first, with the agency's words.
 */
export const APPLICATION_LIMIT_KINDS = ['max_applications', 'application_limits'];

function appLimitResidency(lim) {
  const r = String(lim.residency || (lim.applies_to && typeof lim.applies_to === 'object' ? lim.applies_to.residency : '') || '').toLowerCase();
  if (/^(r|resident|residents)$/.test(r)) return 'R';
  if (/^(nr|nonresident|nonresidents)$/.test(r)) return 'NR';
  if (r === 'both') return 'both';
  const w = String(typeof lim.applies_to === 'string' ? lim.applies_to : (lim.applies_to && lim.applies_to.words) || '').toLowerCase();
  if (/non-?residents?/.test(w)) return 'NR';
  if (/residents?/.test(w)) return 'R';
  return 'both';
}

function appLimitScope(lim) {
  const has = (k) => Array.isArray(lim[k]) && lim[k].length > 0;
  const structured = has('hunt_ids') || has('draw_ids') || has('units') || lim.scope_complete === true;
  const words = typeof lim.applies_to === 'string' ? lim.applies_to : (lim.applies_to && lim.applies_to.words) || null;
  const guided = lim.guided_only === true || /guide/i.test(String(words || ''));
  return { structured, words, guided };
}

function applyApplicationLimits(bundle, lines, residency, { hunter = null } = {}) {
  const limits = (bundle.planner && bundle.planner.application_limits) || [];
  const fromSameYear = ((bundle.planner && bundle.planner.same_year_limits) || []).map((l, i) => ({ l, i })).filter((x) => x.l && APPLICATION_LIMIT_KINDS.includes(x.l.kind));
  const all = [...limits.map((l, i) => ({ l, ref: `${bundle.state}/planner.json#application_limits[${i}]${l && l.limit_id ? `:${l.limit_id}` : ''}` })),
    ...fromSameYear.map(({ l, i }) => ({ l, ref: `${bundle.state}/planner.json#same_year_limits[${i}]${l.limit_id ? `:${l.limit_id}` : ''}` }))];
  const isApp = (l) => /^apply/.test(String(l.action || ''));
  let kept = [...lines];
  const blocked = [];
  const shown = [];
  const inDraws = (l, ids) => (l.main_draw_ids || []).some((d) => ids.some((x) => sameSeries(d, x)));
  const unitsOf = (l) => { const h = bundle.huntsById.get(l.record_id); return h ? (h.units || []).map((u) => String(u).toUpperCase()) : []; };
  const guideRequired = (l) => { const h = bundle.huntsById.get(l.record_id); const f = h && h.features; return !!(f && f.guide_required === true); };
  for (const { l: lim, ref } of all) {
    if (!lim || !APPLICATION_LIMIT_KINDS.includes(lim.kind)) continue;
    const max = toNumber(lim.max);
    const quote = lim.agency_words || (lim.source && lim.source.quote) || null;
    const res = appLimitResidency(lim);
    const scope = appLimitScope(lim);
    const sp = Array.isArray(lim.species) ? lim.species : [];
    const resOk = res === 'both' || res === residency;
    const inScope = (l) => isApp(l)
      && (!sp.length || sp.some((x) => speciesMatches(l.species, x)))
      && (!(lim.hunt_ids || []).length || lim.hunt_ids.map(String).includes(String(l.hunt_id)))
      && (!(lim.draw_ids || []).length || inDraws(l, lim.draw_ids))
      && (!(lim.units || []).length || unitsOf(l).some((u) => lim.units.map((x) => String(x).toUpperCase()).includes(u)))
      && (!scope.guided || guideRequired(l) || (hunter && hunter.guided === true));
    // Lines the limit might speak to: its species (any line when it names none) in this state.
    const near = kept.filter((l) => isApp(l) && (!sp.length || sp.some((x) => speciesMatches(l.species, x))));
    if (!resOk || !near.length) continue;
    const row = { state: bundle.state, limit_id: lim.limit_id || null, kind: 'max_applications', max, per: lim.per === 'limit' ? 'limit' : 'species',
      applies_to: scope.words, words: quote ? `${bundle.agency}: "${quote}"` : null, source: lim.source || null, record_ids: [ref] };
    if (max === null || max < 0) { shown.push({ ...row, applied: false, why_not_applied: 'The agency prints no number for this, so the cap is shown as words only.', for: near.map((l) => l.record_id) }); continue; }
    if (!scope.structured) {
      shown.push({ ...row, applied: false, for: near.map((l) => l.record_id),
        why_not_applied: `This limit names its hunts only in words (${scope.words || 'no applies_to'}), so HuntPlan shows the agency's rule and does not count your lines against it. Check your list against it before you apply.` });
      continue;
    }
    const scoped = kept.filter(inScope).sort((a, b) => (b.ranking ? b.ranking.score : 0) - (a.ranking ? a.ranking.score : 0));
    const groups = new Map();
    for (const l of scoped) {
      const k = row.per === 'limit' ? '*' : speciesGroup(l.species);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(l);
    }
    const counted = [];
    for (const [k, ls] of groups) {
      const over = ls.slice(max);
      for (const l of over) {
        blocked.push({ ...l, blocked_from: l.action, action: 'blocked this year',
          blocked_by: { limit_id: lim.limit_id || null, kind: 'max_applications', words: `${row.words || bundle.agency} No more than ${max} application${max === 1 ? '' : 's'}${row.per === 'species' ? ` per species (${k})` : ''}; HuntPlan kept your top-ranked ${max} (${ls.slice(0, max).map((x) => x.hunt_id).join(', ')}) and ${l.hunt_id} is over the cap.`, source: lim.source || null, record_id: ref },
          record_ids: { ...l.record_ids, planner: [...((l.record_ids && l.record_ids.planner) || []), ref] } });
      }
      counted.push({ group: k, applications: Math.min(ls.length, max), room_left: Math.max(0, max - ls.length), over: over.map((l) => l.record_id),
        words: `${Math.min(ls.length, max)} of up to ${max} application${max === 1 ? '' : 's'}${row.per === 'species' ? ` for ${k}` : ''} used in this plan${ls.length < max ? `; room for ${max - ls.length} more` : ''}.` });
    }
    const overSet = new Set(blocked.map((b) => b.record_id));
    kept = kept.filter((l) => !overSet.has(l.record_id));
    shown.push({ ...row, applied: true, counted, for: scoped.map((l) => l.record_id) });
  }
  return { kept, blocked, limits: shown };
}

/**
 * planner.json same_year_limits of kind "words_only": the agency's rule as text with its quote, shown in the plan
 * for any state the hunter has a line in (and for the limit's species where it names one). Not applied.
 */
function wordsOnlyLimits(bundle, lines) {
  if (!lines.length) return [];
  const limits = (bundle.planner && bundle.planner.same_year_limits) || [];
  const out = [];
  limits.forEach((lim, i) => {
    if (lim.kind !== 'words_only') return;
    const sp = [...((lim.rule && lim.rule.may_not_apply_for && lim.rule.may_not_apply_for.species) || []), ...(lim.species || [])];
    const forLines = lines.filter((l) => !sp.length || sp.some((x) => speciesMatches(l.species, x)));
    if (!forLines.length) return;
    out.push({ state: bundle.state, rule_id: `${bundle.state}/planner.json#same_year_limits[${i}]${lim.limit_id ? `:${lim.limit_id}` : ''}`, limit_id: lim.limit_id || null, kind: 'words_only', applied: false, words: lim.agency_words || lim.words || null,
      shown_because: 'The agency\'s rule, shown as text; HuntPlan does not apply it to the list.', note: lim.engine_note || null,
      source: lim.source || null, for: forLines.map((l) => l.record_id), record_ids: [`${bundle.state}/planner.json#same_year_limits[${i}]${lim.limit_id ? `:${lim.limit_id}` : ''}`] });
  });
  return out;
}

/**
 * Same-year rules a state prints only in words (draws.json requires, when "same year ..."): shown, not applied.
 * Each has a stable `rule_id` (its draws.json record id) for the screen to key on, and `for` (the plan lines it was
 * seen on). Where planner.json same_year_limits holds the same agency words, `applied_as` names that limit (Idaho's
 * IDAPA 13.01.04.320.11.a is applied as ID-IDAPA-320-11-A).
 */
function sameYearNotes(bundle, lines) {
  const notes = [];
  const limits = (bundle && bundle.planner && bundle.planner.same_year_limits) || [];
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const sameWords = (a, b) => { const x = norm(a); const y = norm(b); return x.length > 40 && y.length > 40 && (x.includes(y.slice(0, 80)) || y.includes(x.slice(0, 80))); };
  for (const l of lines) for (const s of l.steps_all || []) {
    if (!/same year/i.test(String(s.when || ''))) continue;
    const quote = (s.source && (s.source.quote || s.source.line)) || s.what;
    const li = limits.findIndex((x) => x && [x.agency_words, x.source && x.source.quote, x.words].some((w) => sameWords(w, quote)));
    const rid = (s.record_ids && s.record_ids[0]) || `${l.state}:${l.hunt_id}:same-year`;
    notes.push({ state: l.state, rule_id: rid, limit_id: li >= 0 ? limits[li].limit_id || null : null, kind: 'draw_step_same_year',
      applied: li >= 0, applied_as: li >= 0 ? { limit_id: limits[li].limit_id || null, record_id: `${l.state}/planner.json#same_year_limits[${li}]${limits[li].limit_id ? `:${limits[li].limit_id}` : ''}` } : null,
      shown_because: li >= 0 ? 'The agency\'s printed rule. HuntPlan applies it to your list.' : 'The agency\'s printed rule. HuntPlan does not apply it to the list.',
      hunt_id: l.hunt_id, for: [l.record_id], words: s.what, source: s.source, record_ids: s.record_ids || [] });
  }
  const seen = new Map();
  const out = [];
  for (const n of notes) {
    const k = `${n.state}|${n.words}`;
    if (seen.has(k)) { const o = seen.get(k); for (const r of n.for) if (!o.for.includes(r)) o.for.push(r); continue; }
    seen.set(k, n); out.push(n);
  }
  return out;
}


function pointFee(bundle, system, residency) {
  const b = system && system.buy_without_applying;
  const resWord = residency === 'R' ? 'resident' : 'nonresident';
  if (b && b.allowed) {
    const fee = toNumber(residency === 'R' ? b.fee_resident : b.fee_nonresident);
    if (fee !== null) return { amount: fee, record_id: `${bundle.state}/planner.json:point_systems:${system.system_id}.buy_without_applying`, draw_id: b.draw_id || null };
  }
  const costs = (bundle.planner && bundle.planner.costs) || [];
  const i = costs.findIndex((c) => c.item === 'point fee' && (c.residency === 'both' || c.residency === resWord) && (c.required_for || []).some((r) => (system.applies_to.draw_ids || []).some((d) => sameSeries(d, r)) || r === system.system_id));
  if (i >= 0) return { amount: toNumber(costs[i].amount), record_id: `${bundle.state}/planner.json#costs[${i}]`, draw_id: (b && b.draw_id) || null };
  return { amount: null, record_id: null, draw_id: (b && b.draw_id) || null };
}

/**
 * The year's totals. "To apply" is every non-tag item (licenses, application and point fees, permits, stamps,
 * validations); "if all drawn" is the tags. An item bought once a year (a license) is counted once and lists every
 * line it serves. Each total lists what it includes, and what is left out is said.
 */
function sumCosts(lines, extraItems = [], otcLines = []) {
  const byKey = new Map();
  let unknown = 0;
  const noCost = [];
  const orInstead = [];
  const nullAmounts = [];
  const add = (it, l, state, agency) => {
    const key = it.once_per_year ? `${state}|${it.key}` : `${state}|${it.key}|${l ? l.record_id : it.for}`;
    if (!byKey.has(key)) {
      byKey.set(key, { state, agency, kind: it.item, name: it.name, amount: it.amount ?? null, amount_words: money(it.amount), counted: it.once_per_year ? 'once for the year' : 'for this line',
        total: (it.paid ? it.paid === 'if_drawn' : it.item === 'tag') ? 'if_all_drawn' : 'to_apply', refundable: it.refundable ?? null, timed: !!it.paid, for: [], record_id: it.record_id || null, note: it.note || null });
    }
    const row = byKey.get(key);
    // One yearly item on two lines: paid up front if either needs it, refundable only if both lines say so.
    if (it.paid === 'to_apply') row.total = 'to_apply';
    if (it.paid && (it.refundable ?? null) !== row.refundable) row.refundable = row.refundable === false || it.refundable === false ? false : null;
    const f = l ? l.record_id : it.for;
    if (f && !row.for.includes(f)) row.for.push(f);
    if (it.amount === null || it.amount === undefined) nullAmounts.push(`${state} ${it.name}: amount not printed`);
  };
  for (const l of lines) {
    if (!l.cost || !l.cost.known) { unknown += 1; noCost.push(`${l.state} ${l.hunt_id}: ${(l.cost && l.cost.reason) || 'no cost recorded'}`); continue; }
    // The parts as charged (a tag price with the application fee in it is two charges), not only the printed lines.
    for (const it of [...l.cost.to_apply.items, ...l.cost.if_drawn.items]) add(it, l, l.state, l.agency);
    for (const o of l.cost.or_instead || []) orInstead.push(`${l.state} ${l.hunt_id}: ${o.words} (not counted; the lower-priced license is)`);
  }
  for (const it of extraItems) {
    if (it.amount === null || it.amount === undefined) { unknown += 1; noCost.push(`${it.name}: point fee not recorded`); continue; }
    add({ ...it, once_per_year: false, key: it.name }, null, it.state || String(it.for || '').slice(0, 2), it.agency || null);
  }
  const rows = [...byKey.values()];
  const sum = (list) => Math.round(list.reduce((a, r) => a + (r.amount || 0), 0) * 100) / 100;
  const applyRows = rows.filter((r) => r.total === 'to_apply');
  const tagRows = rows.filter((r) => r.total === 'if_all_drawn');
  const backRows = applyRows.filter((r) => r.refundable === true);
  const tagsUpFront = applyRows.some((r) => r.timed && r.kind === 'tag');
  const byState = {};
  for (const r of rows) {
    const b = byState[r.state] || (byState[r.state] = { to_apply: 0, if_all_drawn: 0, agency: r.agency, computed_label: costLabel(r.agency) });
    b[r.total] = Math.round((b[r.total] + (r.amount || 0)) * 100) / 100;
  }
  for (const b of Object.values(byState)) { b.to_apply_words = money(b.to_apply); b.if_all_drawn_words = money(b.if_all_drawn); }
  const otcKnown = otcLines.filter((l) => l.cost && l.cost.known);
  const otcTotal = Math.round(otcKnown.reduce((a, l) => a + (l.cost.to_apply.total || 0) + (l.cost.if_drawn.total || 0), 0) * 100) / 100;
  const items = rows.map((r) => ({ ...r }));
  return {
    to_apply: sum(applyRows), to_apply_words: money(sum(applyRows)),
    to_apply_includes: applyRows,
    to_apply_means: 'Licenses, application fees, point fees, permits, stamps and validations for the lines you apply for this year (a license bought once a year is counted once). Where an agency\'s license includes the tag (Montana\'s general licenses, California\'s deer tag application), it is here and the line shows no tag.' + (tagsUpFront ? ' Where the agency charges the tag or license price when you apply, that price is here too.' : '') + (backRows.length ? ` ${money(sum(backRows))} of it can be refunded if you draw nothing.` : ''),
    // The part of "to apply" the agency gives back if you don't draw (planner.json fee_timing); 0 where none is recorded.
    refunded_if_not_drawn: sum(backRows), refunded_if_not_drawn_words: money(sum(backRows)), refunded_if_not_drawn_includes: backRows,
    if_all_drawn: sum(tagRows), if_all_drawn_words: money(sum(tagRows)),
    if_all_drawn_includes: tagRows,
    if_all_drawn_means: 'Tags bought only if drawn, for every line you apply for, as if every one were drawn. Added to "To apply", not instead of it.',
    by_state: byState,
    not_included: [
      ...(otcLines.length ? [`${otcLines.length} over-the-counter lines are listed apart (${money(otcTotal)} where costs are recorded): buy one only if you hunt it.`] : []),
      ...orInstead, ...noCost, ...nullAmounts,
    ],
    over_the_counter_total: otcTotal, over_the_counter_total_words: money(otcTotal),
    lines_without_cost: unknown, items,
  };
}

function chanceThen(bundle, hunt, hunter, residency, today, years, ev) {
  if (!ev.years_until || !ev.years_until.points_per_year || ev.points === null) return null;
  const pts = ev.points + years * ev.years_until.points_per_year;
  const later = evaluateHunt(bundle, hunt, { hunter, residency, today, pointsOverride: pts });
  if (!later.chance) return null;
  return { points: pts, words: `At ${pts} points, ${later.chance.words}`, chance_pct: later.chance.chance_pct ?? null, chance_source: later.chance.chance_source || null,
    computed_label: computedLabel(bundle.agency), not_a_forecast: notAForecast(bundle.agency, later.chance.odds_year) };
}

function waitingPeriods(bundle, hunter, lines) {
  const out = [];
  const seen = new Set();
  for (const l of lines) {
    if (l.state && l.state !== bundle.state) continue; // a state's waiting rules are read only for its own lines
    const sys = ((bundle.planner && bundle.planner.point_systems) || []).find((p) => l.point_system && p.system_id === l.point_system.system_id);
    if (sys && toNumber(sys.waiting_period_years) !== null && !seen.has(sys.system_id)) {
      seen.add(sys.system_id);
      out.push({ state: bundle.state, system_id: sys.system_id, years: toNumber(sys.waiting_period_years), words: `${bundle.agency}: wait ${sys.waiting_period_years} years after drawing (${sys.agency_name || sys.system_id}).`, source: sys.source, record_ids: [`${bundle.state}/planner.json:point_systems:${sys.system_id}`] });
    }
    for (const s of l.steps_all || []) {
      if (!/lifetime|decided by earlier drawings|decided by last year|waiting/i.test(`${s.when || ''} ${s.what || ''}`)) continue;
      const k = `${bundle.state}|${s.what}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const past = (hunter.past_draws || []).filter((p) => p.state === bundle.state && speciesMatches(l.species, p.species));
      out.push({ state: bundle.state, species: l.species, words: s.what, when: s.when, source: s.source, record_ids: s.record_ids,
        your_history: past.length ? past.map((p) => `You drew ${p.species} in ${p.year}${p.harvested ? ' and took one' : ''}.`).join(' ') : null });
    }
  }
  return out;
}

/**
 * The most hunters the agency lets on one application, or null where planner.json has no figure. party_rule spells it
 * max_group_size, max_hunters, max_party_size or group_size_max; a map (or max_hunters_by_species) gives one per species.
 */
export function partyLimit(rule, { species = null, tags = null } = {}) {
  if (!rule) return null;
  let max = null;
  for (const v of [rule.max_group_size, rule.max_hunters, rule.max_party_size, rule.group_size_max, rule.max_hunters_by_species]) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'object') {
      if (!species) continue;
      const k = Object.keys(v).find((x) => x.toLowerCase() === String(species).toLowerCase()) || Object.keys(v).find((x) => speciesMatches(species, x));
      if (k) max = toNumber(v[k]);
    } else max = toNumber(v);
    if (max !== null) break;
  }
  if (max === null || max <= 0) return null;
  // Washington: "the maximum group size is equal to the number of permits" where a hunt has fewer.
  if (rule.never_more_than_permits === true && toNumber(tags) !== null && toNumber(tags) > 0 && toNumber(tags) < max) return { max: toNumber(tags), by_permits: true };
  return { max, by_permits: false };
}

/**
 * Party points by the state's party rule (planner.json point_systems.party_rule); never assumed.
 * opts: { species, tags, residencies } of the hunt and members, where known (a limit may depend on them).
 * refused: true means the agency doesn't take this party in this drawing; `reason` says why.
 */
export function partyPoints(system, memberPoints, opts = {}) {
  if (!system) return { points: null, reason: 'no point system recorded' };
  const rule = system.party_rule;
  const source = (rule && rule.source) || null;
  const size = memberPoints.length;
  if (rule && size > 1) {
    if (rule.method === 'not allowed') return { points: null, not_allowed: true, refused: true, reason: 'the agency does not allow party applications in this drawing', source };
    const lim = partyLimit(rule, opts);
    if (lim && size > lim.max) {
      return { points: null, refused: true, max_party_size: lim.max, party_size: size, source,
        reason: lim.by_permits && lim.max === 1 ? 'a party may not be larger than the hunt\'s permits, and this hunt has 1'
          : lim.max === 1 ? `the agency takes no party applications for ${opts.species || 'this hunt'}: one hunter to an application`
          : `the agency allows at most ${lim.max} hunters in a party for this drawing${lim.by_permits ? ' (never more than the hunt\'s permits)' : ''}; yours has ${size}` };
    }
    const res = [...new Set(opts.residencies || [])];
    if (rule.residents_only === true && res.includes('NR')) return { points: null, refused: true, reason: 'the agency lets only residents apply as a party in this drawing', source };
    if (rule.same_residency_only === true && res.length > 1) return { points: null, refused: true, reason: 'the agency does not let residents and nonresidents share a party in this drawing', source };
  }
  if (system.kind === 'none') return { points: 0, reason: null };
  if (!rule || !rule.method) return { points: null, reason: `HuntPlan has no party rule from the agency for these points; points are shown per hunter` };
  if (rule.method === 'not allowed') return { points: null, not_allowed: true, reason: 'the agency does not allow party applications in this drawing', source };
  if (memberPoints.some((p) => p === null || p === undefined)) return { points: null, reason: 'a member\'s points are not entered' };
  const avg = memberPoints.reduce((a, b) => a + b, 0) / size;
  const d = Number.isFinite(Number(rule.decimals)) ? Number(rule.decimals) : 0;
  const f = 10 ** d;
  let pts;
  if (rule.method === 'average_rounded') {
    const low = Math.floor(avg * f + 1e-9);
    const half = Math.abs(avg * f - low - 0.5) < 1e-9;
    if (half && !['up', 'down'].includes(rule.half_rule)) {
      // The agency says "nearest" and not which way a half goes: the average is given as it is, and figures use the lower.
      const lower = low / f;
      const upper = (low + 1) / f;
      return { points: Math.round(avg * 1e6) / 1e6, points_for_figures: lower, half_not_stated: true, either: [lower, upper], rule: rule.method, decimals: d, source, computed_label: null,
        note: `The party's average is ${Math.round(avg * 1e6) / 1e6}. The agency rounds to the nearest ${d ? `${1 / f}` : 'whole number'} but doesn't print how a half is rounded, so HuntPlan uses the lower, ${lower}, for the figures shown (${upper} is the other).` };
    }
    pts = half && rule.half_rule === 'down' ? low / f : Math.round(avg * f) / f;
  } else if (rule.method === 'average_truncated') pts = Math.trunc(avg * f) / f;
  else if (rule.method === 'average') pts = Math.round(avg * 1e6) / 1e6;
  else if (rule.method === 'lowest') pts = Math.min(...memberPoints);
  else return { points: null, reason: 'HuntPlan cannot work out this agency\'s party points; points are shown per hunter' };
  return { points: pts, rule: rule.method, decimals: d, source, computed_label: null };
}

function planForHunter(bundles, profile, hunter, ctx) {
  const prefs = profile.preferences || {};
  const strategy = strategyFor(ctx.strategy || prefs.strategy);
  const threshold = drawThreshold(strategy.key, prefs.certainty);
  const groups = wantedGroups(profile, hunter);
  const savedIds = new Set(profile.saved_hunts.filter((s) => !s.hunter_ids.length || s.hunter_ids.includes(hunter.id)).map((s) => s.record_id));
  const counts = { considered: 0, earlier_year: 0, not_open: 0, youth_only: 0, other_weapon: 0, unknown_chance: 0 };
  const apply = [];
  const closed = [];
  const otc = [];
  const pointsOnly = [];
  const blocked = [];
  const medium = [];
  const long = [];
  const sameYear = [];
  const appLimits = [];
  const choicesOut = [];
  const enterPoints = [];
  const waits = [];
  const notes = [];
  for (const bundle of statesAllowed(bundles, prefs)) {
    const residency = residencyFor(hunter, bundle.state);
    const byGroup = new Map();
    for (const hunt of bundle.hunts) {
      // An earlier year's hunt kept for its history (hunt_features.plan_for false) is never planned.
      if (hunt.plan_for === false) { counts.earlier_year += 1; continue; }
      const saved = savedIds.has(hunt.record_id);
      if (!saved && !groups.some((g) => speciesMatches(hunt.species, g))) continue;
      counts.considered += 1;
      const ev = evaluateHunt(bundle, hunt, { hunter, residency, today: ctx.today });
      if (ev.open.open === false) { counts.not_open += 1; continue; }
      if (ev.youth.youth_only && !ev.youth.eligible) { counts.youth_only += 1; continue; }
      if (ev.weapon.match === false && !saved) { counts.other_weapon += 1; continue; }
      const cls = classify(ev, threshold);
      if (cls === 'unknown') counts.unknown_chance += 1;
      const s = scoreHunt(ev, prefs, strategy.key, { saved });
      const g = ev.species_group;
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push({ ev, s, cls, hunt, saved, shut: closedThisYear(ev, ctx.planYear) });
    }
    const stateApply = [];
    const stateOtc = [];
    for (const [g, items] of byGroup) {
      items.sort((a, b) => b.s.score - a.s.score || a.ev.record_id.localeCompare(b.ev.record_id));
      const ready = items.filter((x) => x.cls === 'ready' && !x.shut);
      const random = items.filter((x) => x.cls === 'random' && !x.shut);
      const targets = items.filter((x) => !x.shut && (x.cls === 'medium' || x.cls === 'long' || x.cls === 'hard'));
      // A permit only a landowner or a CWMU operator can hand out is not something a hunter buys over the counter.
      const otcs = items.filter((x) => x.cls === 'otc' && (x.saved || !landownerOnly(bundle, x.ev)));
      const savedItems = items.filter((x) => x.saved && x.cls !== 'otc' && !x.shut);
      const shut = items.filter((x) => x.shut);
      for (const x of (shut.some((y) => y.saved) ? shut.filter((y) => y.saved) : first1(shut.filter((y) => y.cls === 'ready' || y.cls === 'random'), shut))) {
        closed.push({ ...lineFrom(x.ev, { hunter, action: 'closed for this year', saved: x.saved, prefs, score: x.s }), main_draw_ids: x.ev.main_draws.map((d) => d.draw_id) });
      }
      let first = null;
      let why = null;
      if (savedItems.length) { first = savedItems[0]; why = 'your saved hunt'; }
      else if (strategy.key === 'Trophy Hunt' && ready.length && (!targets.length || ready[0].s.score >= targets[0].s.score)) { first = ready[0]; why = 'Trophy Hunt: the top hunt, and your points already reach it'; }
      else if (strategy.key === 'Trophy Hunt' && targets.length) { first = targets[0]; why = 'Trophy Hunt: the top hunt your points are building towards'; }
      else if (ready.length && (strategy.key !== 'Balanced 10-Year' || !targets.length || ready[0].s.score >= targets[0].s.score * 0.8)) { first = ready[0]; why = `chance at or above your ${threshold}% certainty, or your points reach last year's lowest level drawn`; }
      else if (strategy.key === 'Annual Hunter' && otcs.length) { first = null; }
      else if (random.length) { first = random[0]; why = first.ev.chance.applicants !== null && first.ev.chance.applicants < FEW_APPLICANTS ? `the best published chance, but only ${first.ev.chance.applicants} applied at your level, so it is a weak guide` : 'no-point or random drawing: the best published chance'; }
      else if (targets.length && strategy.build_points) { first = targets[0]; why = 'nothing reachable this year: apply for the top target (or buy a point only, where the state allows it)'; }
      if (first) {
        const line = lineFrom(first.ev, { hunter, action: first.cls === 'ready' || first.cls === 'random' ? 'apply' : (first.cls === 'hard' ? 'apply (hard to draw)' : 'apply (building points)'), choice: 'first', saved: first.saved, prefs, score: first.s });
        line.why_chosen = why;
        const spent = pointsSpentWords(first);
        if (spent) line.reason = [spent, ...line.reason];
        line.main_draw_ids = first.ev.main_draws.map((d) => d.draw_id);
        line.also_consider = items.filter((x) => x !== first && x.cls !== 'otc').slice(0, 2).map((x) => ({ record_id: x.ev.record_id, hunt_id: x.ev.hunt_id, name: x.ev.name, chance: chanceSummary(x.ev.chance).words, record_ids: x.ev.record_ids }));
        stateApply.push(line);
      }
      for (const o of [...otcs.filter((x) => x.saved), ...otcs.filter((x) => !x.saved)].slice(0, 2)) stateOtc.push({ ...lineFrom(o.ev, { hunter, action: 'buy over the counter', saved: o.saved, prefs, score: o.s }), main_draw_ids: o.ev.main_draws.map((d) => d.draw_id) });
      // By-point-level hunts whose points are left blank: shown with the prompt, not dropped.
      for (const u of items.filter((x) => x.cls === 'unknown' && x.ev.chance && x.ev.chance.status === 'points_not_entered').slice(0, 2)) {
        enterPoints.push({ ...lineFrom(u.ev, { hunter, action: 'enter your points', saved: u.saved, prefs, score: u.s }), points_prompt: u.ev.chance.points_prompt, main_draw_ids: u.ev.main_draws.map((d) => d.draw_id) });
      }
      for (const m of items.filter((x) => x.cls === 'medium').slice(0, 3)) {
        const yrs = m.ev.years_until.years;
        medium.push({ ...lineFrom(m.ev, { hunter, action: 'keep building points', prefs, score: m.s }), year_reached: ctx.planYear + yrs, chance_then: chanceThen(bundle, m.hunt, hunter, residency, ctx.today, yrs, m.ev) });
      }
      for (const l of items.filter((x) => x.cls === 'long' || x.cls === 'hard').slice(0, 3)) {
        const yrs = l.ev.years_until ? l.ev.years_until.years : null;
        long.push({ ...lineFrom(l.ev, { hunter, action: l.cls === 'hard' ? 'apply each year (hard to draw)' : 'build points for the long term', prefs, score: l.s }), year_reached: l.cls === 'hard' || yrs === null || yrs === undefined ? null : ctx.planYear + yrs, hard_because: l.cls === 'hard' ? hardWords(l.ev) : null });
      }
    }
    const limited = applySameYearLimits(bundle, [...stateApply, ...stateOtc], residency);
    otc.push(...limited.kept.filter((l) => l.action === 'buy over the counter'));
    limited.kept = limited.kept.filter((l) => l.action !== 'buy over the counter');
    // Caps on how many applications may be sent (planner.json application_limits), with the agency's words.
    const capped = applyApplicationLimits(bundle, limited.kept, residency, { hunter });
    appLimits.push(...capped.limits);
    limited.blocked.push(...capped.blocked);
    limited.kept = capped.kept;
    choicesOut.push(...limited.choices);
    apply.push(...limited.kept);
    blocked.push(...limited.blocked);
    sameYear.push(...sameYearNotes(bundle, limited.kept));
    sameYear.push(...wordsOnlyLimits(bundle, [...limited.kept, ...limited.blocked]));

    // Points only: systems the hunter builds in this state this year without a draw that uses them.
    // Any application counts, "apply (building points)" too: a hunter may not also buy a point for that species (Arizona, Colorado, Utah).
    const applied = limited.kept.filter((l) => /^apply/.test(l.action));
    const isApplied = (sys, group) => applied.some((l) => speciesGroup(l.species) === group && l.point_system.system_id
      && (l.point_system.system_id === sys || (bundle.state === 'CO' && !/TURKEY/.test(sys)))); // Colorado's hybrid draw spends the same points
    // Same-year limits cover a point as well as a permit (Utah residents: one limited-entry species, one once-in-a-lifetime).
    const oneOf = ((bundle.planner && bundle.planner.same_year_limits) || []).filter((lim) => lim.kind === 'one_of' && (lim.hunt_ids || []).length
      && ['both', residency].includes(limitResidency(lim)));
    const taken = applied.map((l) => String(l.hunt_id));
    const barredBy = (id) => oneOf.find((lim) => lim.hunt_ids.map(String).includes(String(id)) && lim.hunt_ids.map(String).some((x) => taken.includes(x)));
    const targetLines = [...medium, ...long].filter((l) => l.state === bundle.state && l.point_system.system_id && l.point_system.kind !== 'none');
    const seenSys = new Set();
    for (const t of targetLines) {
      const key = `${t.point_system.system_id}|${speciesGroup(t.species)}`;
      if (seenSys.has(key) || isApplied(t.point_system.system_id, speciesGroup(t.species))) continue;
      seenSys.add(key);
      const bar = barredBy(t.hunt_id);
      if (bar) { notes.push(`${bundle.agency}: "${bar.agency_words || bar.words || ''}" So no separate ${t.species} point is planned this year.`); continue; }
      const sys = bundle.planner.point_systems.find((p) => p.system_id === t.point_system.system_id);
      const b = sys.buy_without_applying;
      if (!b || !b.allowed) { notes.push(`${bundle.state} ${sys.agency_name || sys.system_id}: HuntPlan has no record of a way to buy a point without applying${b && b.words ? ` (${b.words})` : ''}.`); continue; }
      const fee = pointFee(bundle, sys, residency);
      const dl = fee.draw_id ? nextDraw(bundle, fee.draw_id, ctx.today) : null;
      taken.push(String(t.hunt_id));
      pointsOnly.push({ hunter_id: hunter.id, hunter_name: hunter.name, state: bundle.state, agency: bundle.agency, action: 'buy a point only', system_id: sys.system_id, species: t.species,
        for_target: t.record_id, fee: fee.amount, fee_words: money(fee.amount), deadline: dl, words: b.words || null,
        reason: [`Builds ${sys.agency_name || 'points'} towards ${t.name} (${t.hunt_id}).`],
        record_ids: { planner: [`${bundle.state}/planner.json:point_systems:${sys.system_id}`, fee.record_id].filter(Boolean), draws: dl && dl.record_ids ? dl.record_ids : [], hunts: t.record_ids.hunts, odds: t.record_ids.odds } });
    }
    // Only this state's lines: a waiting rule belongs to the state that has it (Idaho's is not Montana's).
    waits.push(...waitingPeriods(bundle, hunter, [...limited.kept, ...long].filter((l) => l.state === bundle.state)));
  }
  // Points spent on this year's draw are not there for a later one.
  for (const m of [...medium, ...long]) {
    const now = apply.find((l) => l.action === 'apply' && l.state === m.state && l.point_system.system_id && l.point_system.system_id === m.point_system.system_id
      && l.point_system.kind !== 'none' && speciesGroup(l.species) === speciesGroup(m.species));
    if (now) { m.only_if_not_drawn = now.record_id; m.reason = [`Only if you don't draw ${now.name} (${now.hunt_id}) this year: that uses the same points.`, ...m.reason]; }
  }
  // Deadlines in date order (draws.json), each with the lines it serves.
  const dl = new Map();
  const addDl = (d, forId) => {
    if (!d || !d.draw_id) return;
    const k = `${d.draw_id}`;
    if (!dl.has(k)) dl.set(k, { ...d, for: [] });
    if (forId) dl.get(k).for.push(forId);
  };
  for (const l of [...apply, ...otc]) { for (const d of l.deadlines) addDl(d, l.record_id); for (const s of l.step_draws) addDl(s.deadline, l.record_id); }
  for (const p of pointsOnly) addDl(p.deadline, p.for_target);
  const deadlines = [...dl.values()].map((d) => ({ ...d, state: d.record_ids ? String(d.record_ids[0]).slice(0, 2) : null }))
    .sort((a, b) => String(a.apply_close || '9999').localeCompare(String(b.apply_close || '9999')));
  const costOf = (lines, points) => sumCosts(lines, points.map((p) => ({ item: 'point fee', name: `${p.system_id} point`, amount: p.fee, record_id: (p.record_ids.planner || [])[1] || null, for: p.for_target, state: p.state, agency: p.agency })), otc);
  const cost = costOf(apply, pointsOnly);
  const budget = toNumber(prefs.budget_per_year);
  let overBudget = [];
  if (budget !== null && cost.to_apply > budget) {
    // Leave out the lowest-ranked apply lines until the known costs fit (the hunter decides; nothing is dropped silently).
    const sorted = [...apply].sort((a, b) => (a.ranking ? a.ranking.score : 0) - (b.ranking ? b.ranking.score : 0));
    // The total is added up again after each one: a license several lines share is saved only when the last of them goes.
    let total = cost.to_apply;
    let left = apply;
    let points = pointsOnly;
    for (const l of sorted) {
      if (total <= budget) break;
      if (!l.cost.known || l.saved) continue;
      left = left.filter((x) => x !== l);
      total = costOf(left, points).to_apply;
      overBudget.push({ record_id: l.record_id, to_apply: l.cost.to_apply.words, words: `Over your ${money(budget)} yearly budget: ${l.name} (${l.state} ${l.hunt_id}) is ranked lowest.` });
    }
    for (const p of [...pointsOnly].reverse()) {
      if (total <= budget) break;
      if (!p.fee) continue;
      points = points.filter((x) => x !== p);
      total = costOf(left, points).to_apply;
      overBudget.push({ record_id: p.for_target, to_apply: p.fee_words, words: `Over your ${money(budget)} yearly budget: the ${p.species} point in ${p.state} (${p.fee_words}).` });
    }
    if (overBudget.length) overBudget.push({ record_id: null, to_apply: money(total), words: total <= budget ? `Without these, applying costs ${money(total)}.` : `Without these, applying still costs ${money(total)}, over your ${money(budget)}.` });
  }
  return {
    hunter_id: hunter.id, hunter_name: hunter.name, home_state: hunter.home_state, weapons: hunter.weapons,
    strategy: { key: strategy.key, title: strategy.title, text: strategy.text }, threshold_pct: threshold,
    short_term: { year: ctx.planYear, apply, closed, over_the_counter: otc, points_only: pointsOnly, blocked, choices: choicesOut, enter_points: enterPoints, same_year_rules_in_words: sameYear, application_limits: appLimits, deadlines,
      cost: { ...cost, computed_label: costLabel(Object.values(cost.by_state).map((x) => x.agency)) }, over_budget: overBudget },
    medium_term: { years: `${ctx.planYear + 1}-${ctx.planYear + 4}`, lines: medium.sort((a, b) => a.year_reached - b.year_reached) },
    long_term: { from_year: ctx.planYear + LONG_YEARS, lines: long, waiting_periods: waits },
    left_out: counts, notes,
  };
}

function pointSchedule(hunterPlan, bundles, planYear, horizon) {
  const rows = [];
  const targets = [...hunterPlan.medium_term.lines, ...hunterPlan.long_term.lines].filter((l) => !l.hard_because && l.point_system && l.point_system.system_id && l.point_system.kind !== 'none');
  const seen = new Set();
  for (const t of targets) {
    const key = `${t.state}|${t.point_system.system_id}|${speciesGroup(t.species)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const bundle = bundles[t.state];
    const sys = bundle.planner.point_systems.find((p) => p.system_id === t.point_system.system_id);
    const fee = pointFee(bundle, sys, t.residency);
    const until = t.year_reached ? Math.min(t.year_reached - 1, planYear + horizon - 1) : planYear + horizon - 1;
    for (let y = planYear; y <= until; y += 1) {
      rows.push({ year: y, state: t.state, agency: t.agency, system_id: sys.system_id, species: t.species, towards: t.record_id, fee: fee.amount, fee_words: money(fee.amount),
        how: sys.buy_without_applying && sys.buy_without_applying.allowed ? (sys.buy_without_applying.words || 'buy a point without applying') : 'apply (HuntPlan has no record of a point-only purchase)',
        record_ids: { planner: [`${t.state}/planner.json:point_systems:${sys.system_id}`, fee.record_id].filter(Boolean), hunts: t.record_ids.hunts, odds: t.record_ids.odds } });
    }
  }
  rows.sort((a, b) => a.year - b.year || a.state.localeCompare(b.state));
  const byYear = {};
  for (const r of rows) {
    byYear[r.year] = byYear[r.year] || { year: r.year, states: [], point_fees: 0, unknown_fees: 0 };
    if (!byYear[r.year].states.includes(r.state)) byYear[r.year].states.push(r.state);
    byYear[r.year].agencies = [...new Set([...(byYear[r.year].agencies || []), r.agency].filter(Boolean))];
    if (r.fee === null || r.fee === undefined) byYear[r.year].unknown_fees += 1; else byYear[r.year].point_fees += r.fee;
  }
  return { rows, by_year: Object.values(byYear).map((y) => ({ ...y, point_fees_words: money(y.point_fees), computed_label: costLabel(y.agencies) })) };
}

function partyPlan(bundles, profile, party, ctx) {
  const members = party.hunter_ids.map((id) => profile.hunters.find((h) => h.id === id)).filter(Boolean);
  const prefs = profile.preferences || {};
  const strategy = strategyFor(ctx.strategy || prefs.strategy);
  const threshold = drawThreshold(strategy.key, prefs.certainty);
  const groups = wantedGroups(profile, members[0]);
  const lines = [];
  const refused = new Map();
  for (const bundle of statesAllowed(bundles, prefs)) {
    const residencies = [...new Set(members.map((m) => residencyFor(m, bundle.state)))];
    const byGroup = new Map();
    for (const hunt of bundle.hunts) {
      if (hunt.plan_for === false) continue;
      if (!groups.some((g) => speciesMatches(hunt.species, g))) continue;
      const evs = members.map((m) => evaluateHunt(bundle, hunt, { hunter: m, today: ctx.today }));
      if (evs.some((e) => e.open.open === false || (e.youth.youth_only && !e.youth.eligible))) continue;
      const lead = evs[0];
      const sys = lead.point_system ? bundle.planner.point_systems.find((p) => p.system_id === lead.point_system.system_id) : null;
      const asked = partyPoints(sys, evs.map((e) => e.points), { species: hunt.species, tags: hunt.tags_total, residencies: evs.map((e) => e.residency) });
      // A hunt marked over the counter can still be a drawing for these members (Wyoming's and Idaho's general hunts for nonresidents).
      const inDrawing = lead.main_draws.some((d) => /^(second )?draw$/i.test(String((bundle.drawsById.get(d.draw_id) || {}).kind || '')));
      const sold = lead.otc.otc === true && !inDrawing;
      // The agency takes no such party in this drawing (too many hunters, or none at all): never listed as "apply as a party".
      if (asked.refused && !sold) {
        const k = `${bundle.state}|${asked.reason}`;
        if (!refused.has(k)) refused.set(k, { state: bundle.state, agency: bundle.agency, system_ids: [], species: [], hunts: 0, reason: asked.reason, max_party_size: asked.max_party_size ?? null, source: asked.source || null });
        const row = refused.get(k);
        row.hunts += 1;
        if (!row.system_ids.includes(sys.system_id)) row.system_ids.push(sys.system_id);
        if (!row.species.includes(lead.species)) row.species.push(lead.species);
        continue;
      }
      const pp = asked.refused ? { points: null, reason: 'sold without a drawing, so there is no party application' } : residencies.length === 1 ? asked : { points: null, reason: 'members apply as residents and nonresidents here; see the agency group rules' };
      const figurePoints = pp.points_for_figures ?? pp.points;
      const joint = figurePoints !== null && figurePoints !== undefined;
      // Residents and nonresidents have their own tables, so no one figure is the party's. Then the hunt has to be within
      // reach of every member, and the line shows the member with the lowest chance, by name.
      const each = joint ? [evaluateHunt(bundle, hunt, { hunter: members[0], today: ctx.today, pointsOverride: figurePoints })] : residencies.length === 1 ? [lead] : evs;
      const classes = each.map((e) => classify(e, threshold));
      if (each.some((e) => closedThisYear(e, ctx.planYear))) continue;
      if (!classes.every((c) => ['ready', 'otc', 'random'].includes(c))) continue;
      const pctOf = (i) => (classes[i] === 'otc' ? 101 : each[i].chance && each[i].chance.chance_pct !== null && each[i].chance.chance_pct !== undefined ? each[i].chance.chance_pct : -1);
      // On a tie the nonresident's, whatever order the names are in.
      const low = each.reduce((a, e, i) => (pctOf(i) < pctOf(a) || (pctOf(i) === pctOf(a) && e.residency === 'NR' && each[a].residency !== 'NR') ? i : a), 0);
      const at = each[low];
      const cls = classes[low];
      const own = `${bundle.agency} has a table for residents and one for nonresidents, so there is no one figure for this party.`;
      const as = at.residency === 'NR' ? 'a nonresident' : 'a resident';
      const shownFor = each.length < 2 || cls === 'otc' ? null : pctOf(low) < 0 ? `HuntPlan has no chance to show for ${members[low].name} as ${as}. ${own}` : `The chance shown is for ${members[low].name} as ${as}. No one in the party has a lower one. ${own}`;
      const s = evs.reduce((a, e) => a + scoreHunt(e, prefs, strategy.key).score, 0);
      const noWeapon = members.filter((m, i) => evs[i].weapon.match === false).map((m) => m.name);
      const g = lead.species_group;
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push({ hunt, at, evs, pp, s, cls, noWeapon, shownFor });
    }
    for (const items of byGroup.values()) {
      items.sort((a, b) => b.s - a.s);
      const top = items.find((x) => !x.noWeapon.length) || items[0];
      if (!top) continue;
      const group = (top.at.main_draws || []).map((d) => bundle.drawsById.get(d.draw_id)).filter(Boolean).map((d) => ({ draw_id: d.draw_id, group_rules: d.group_rules || null }));
      const line = lineFrom(top.at, { hunter: null, action: top.cls === 'otc' ? 'buy over the counter' : 'apply as a party', prefs, score: { score: top.s, label: RANK_LABEL, what: 'HuntPlan ranking (all members added); not an agency figure.' } });
      if (top.pp.note) line.reason = [top.pp.note, ...line.reason];
      if (top.shownFor) line.reason = [top.shownFor, ...line.reason];
      lines.push({ ...line,
        party_id: party.id, members: members.map((m, i) => ({ hunter_id: m.id, name: m.name, residency: top.evs[i].residency, points: top.evs[i].points, weapon_flag: top.evs[i].weapon.flag })),
        party_points: top.pp, agency_group_rules: group, weapon_note: top.noWeapon.length ? `Not one of the weapons of: ${top.noWeapon.join(', ')}` : null });
    }
  }
  return { party_id: party.id, name: party.name, members: members.map((m) => m.id), short_term: lines.sort((a, b) => (b.ranking.score - a.ranking.score)),
    // Drawings that don't take this party, with the reason (its size, or no parties at all).
    not_as_party: [...refused.values()].map((x) => ({ ...x, words: `${x.agency}: ${x.reason} (${x.species.join(', ')}).` })) };
}

/**
 * The whole plan. opts: { today (YYYY-MM-DD), hunterIds (default all), partyIds (default all), strategy, planYear }.
 */
export function buildPlan(bundles, profile, opts = {}) {
  const today = String(opts.today || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const py = opts.planYear ? { year: Number(opts.planYear), basis: 'given' } : planYearFor(bundles, today);
  const ctx = { today, planYear: py.year, strategy: opts.strategy };
  const strategy = strategyFor(opts.strategy || (profile.preferences || {}).strategy);
  const hunters = profile.hunters.filter((h) => !opts.hunterIds || opts.hunterIds.includes(h.id));
  const plans = hunters.map((h) => {
    const p = planForHunter(bundles, profile, h, ctx);
    const sched = pointSchedule(p, bundles, py.year, strategy.horizon_years);
    p.long_term.point_purchases_by_year = sched.rows;
    p.long_term.yearly_cost = sched.by_year.map((y) => (y.year === py.year ? { ...y, plus_this_years_applications: p.short_term.cost.to_apply_words } : y));
    return p;
  });
  const parties = profile.parties.filter((p) => !opts.partyIds || opts.partyIds.includes(p.id)).map((p) => partyPlan(bundles, profile, p, ctx));
  const huntYears = {};
  for (const b of Object.values(bundles)) {
    const ys = [...new Set(b.hunts.filter((h) => h.plan_for !== false).map((h) => h.year).filter(Boolean))];
    if (b.planner && b.planner.season_year && b.hunts.some((h) => h.plan_for === true)) huntYears[b.state] = `${b.agency}: planning the ${b.planner.season_year} hunts; earlier hunts are kept for their history only.`;
    else if (ys.length && Math.max(...ys) < py.year) huntYears[b.state] = `${b.agency}'s ${py.year} hunts are not out yet; these are the ${Math.max(...ys)} hunts and numbers.`;
  }
  return {
    format: 'WHP-PLAN', built_utc: new Date().toISOString(), today, plan_year: py.year, plan_year_basis: py.basis,
    strategy: { key: strategy.key, title: strategy.title, text: strategy.text },
    rules: {
      computed_label: 'Each chance HuntPlan works out carries "Worked out by HuntPlan from the agency\'s counts. Not published by" and the agency\'s name. A figure the agency printed carries no such label.',
      cost_label: 'Each cost HuntPlan adds up carries "Added up by HuntPlan from" the agency\'s "printed fees."',
      rank_label: `Each ranking and suggestion order carries "${RANK_LABEL}"`,
      land_label: 'Each public-land share HuntPlan measured carries "Measured by HuntPlan from" the map it was measured on, and "Not published by" and the agency\'s name.',
      not_a_forecast: 'Years until your points reach a hunt count from the lowest point level drawn in the agency\'s latest published year, with earlier years beside it. They are not forecasts.',
      never_simulated: 'No drawing is simulated. Chances are the agency\'s figures at your point level, or the overall figure (said so), or "not published".',
    },
    hunts_year_notes: huntYears,
    hunters: plans, parties,
    states: Object.fromEntries(Object.values(bundles).map((b) => [b.state, { agency: b.agency, missing: b.report.missing, problems: b.report.problems }])),
  };
}

/** Every record id a plan line names (for checking that each line traces to its records). */
export function lineRecordIds(line) {
  const r = line.record_ids || {};
  return [...(r.hunts || []), ...(r.odds || []), ...(r.draws || []), ...(r.planner || [])];
}


