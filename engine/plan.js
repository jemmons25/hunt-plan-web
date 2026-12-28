/**
 * HuntPlan engine — multi-state, multi-hunter five-year plan (SPEC §21–24).
 *
 * Pure ESM, no I/O. Combines the state adapters into a plain-JSON plan the UI
 * renders directly (planner, application planner, party view). Every odds
 * value is carried through from the adapters with its basis + confidence;
 * nothing is estimated here.
 */

import { getAdapter } from './index.js';
import {
  residencyOf,
  latestByHuntKey,
  huntIdOf,
  findOverlaps,
  yearRange,
  clampYears,
  strategyCategory,
  classifyByOdds,
  isNum,
  CONFIDENCE,
  isYouthHunt,
} from './common.js';

/** Version of the plan JSON shape (bump when the shape changes). */
export const PLAN_VERSION = 1;

export const PLAN_DISCLAIMER =
  'HuntPlan projections are based only on published historical draw data and the rule assumptions shown. ' +
  'They are not guarantees. Always confirm hunt codes, dates, rules and deadlines with the state wildlife agency before applying.';

/**
 * Residency of a hunter profile in one state.
 *   profile.residency as object { [state]: "resident"|"nonresident" } → that value
 *   profile.residency as string + profile.homeState → string in the home state,
 *     "nonresident" elsewhere
 *   profile.residency as string without homeState → used for every state
 *     (a warning is raised by the caller)
 */
export function residencyForState(profile, state) {
  const r = profile?.residency;
  if (r && typeof r === 'object') return residencyOf(profile, state);
  if (typeof r === 'string' && profile.homeState) return profile.homeState === state ? residencyOf({ residency: r }) : 'nonresident';
  return residencyOf({ residency: r });
}

/**
 * Hunter object for one state's adapter. Points are passed ONLY to states
 * whose adapter has points; Idaho and New Mexico never receive or emit them.
 * profile.points may be { [state]: { [species]: n } } or a flat
 * { [species]: n } (treated as points for the points state(s)).
 */
export function hunterForState(profile, state, adapter) {
  let points = {};
  if (adapter?.hasPoints) {
    const p = profile?.points;
    if (p && typeof p === 'object') {
      points = p[state] && typeof p[state] === 'object' ? { ...p[state] } : Object.fromEntries(Object.entries(p).filter(([, v]) => isNum(v)));
    }
  }
  const h = { residency: residencyForState(profile, state), points };
  if (isNum(profile?.age)) h.age = profile.age;
  return h;
}

/** Goals for one hunter: shared goals merged with goals.byHunter[id]. */
function goalsFor(goals, hunterId) {
  const { byHunter, ...shared } = goals ?? {};
  return { ...shared, ...(byHunter?.[hunterId] ?? {}) };
}

/** One application row (SPEC §24 Application Planner fields). */
function applicationRow({ state, profile, hunt, adapter, hunter: hunter0, choice, action, points, note }) {
  // Points states: odds for the points held in that plan year, not today's.
  const key = hunt?.details?.pointKey || hunt?.pointKey || hunt?.species;
  const hunter = adapter.hasPoints && isNum(points) && key ? { ...hunter0, points: { [key]: points } } : hunter0;
  // A second choice draws without points, from the tags first choices leave: never the first-choice odds.
  const leftover = choice === 'second' && adapter.secondChoicePct ? adapter.secondChoicePct(hunt) : undefined;
  const d = leftover === undefined ? adapter.drawOdds(hunt, hunter) : {
    odds: leftover === null ? null : leftover / 100, label: leftover === null ? null : `${leftover}%`,
    basis: 'Chance as a second choice, from the tags left after first choices and the last second-choice applicants published.',
    confidence: leftover === null ? CONFIDENCE.INSUFFICIENT : CONFIDENCE.HISTORICAL,
  };
  const classification = leftover === undefined ? adapter.classify(hunt, hunter) : classifyByOdds(d.odds);
  const row = {
    state,
    hunterId: profile.id ?? null,
    hunterName: profile.name ?? null,
    species: hunt.species ?? null,
    weapon: hunt.weapon ?? null,
    huntId: huntIdOf(hunt),
    huntCode: hunt.huntCode ?? null,
    huntName: hunt.name ?? null,
    choice,
    action,
    odds: d.odds,
    oddsLabel: d.label ?? null, // the app's own label ("12%", "NO APPS", "GEN") when the hunt has app data
    oddsBasis: d.basis,
    confidence: d.confidence,
    dataYear: hunt.year ?? null,
    classification,
    category: strategyCategory(classification, { odds: d.odds, annual: !adapter.hasPoints }),
    seasonStart: hunt.seasonStart ?? null,
    seasonEnd: hunt.seasonEnd ?? null,
    deadline: null, // application deadlines come from the data/sources layer, not the engine
    note: note ?? '',
  };
  if (adapter.hasPoints && isNum(points)) row.points = points;
  return row;
}

/**
 * Build a rolling multi-state plan for one or more hunters.
 *
 * @param {{id:string, name?:string, residency:string|object, homeState?:string, points?:object, age?:number}[]} hunterProfiles
 * @param {{[state:string]: object[]}} huntsByState HuntYear records per state slug
 * @param {object} [goals] { states?, species?, weapons?, exclude?, targetHuntIds?,
 *        targetHunts?: {[state]: id|[id]}, longShots?, preferLongShot?,
 *        actions?: {[state]: {[year]: "build"|"burn"|"apply"}}, byHunter?: {[hunterId]: goals} }
 * @param {number} [startYear] first plan year (default: current UTC year)
 * @param {number} [years=5]
 * @returns {object} plain JSON plan
 */
export function buildMultiStatePlan(hunterProfiles, huntsByState, goals = {}, startYear, years = 5) {
  const y0 = isNum(startYear) ? Math.floor(startYear) : new Date().getUTCFullYear();
  const n = clampYears(years);
  const planYears = yearRange(y0, n);
  const warnings = [];
  const profiles = Array.isArray(hunterProfiles) ? hunterProfiles : [];
  const allStates = Object.keys(huntsByState ?? {});
  const wantedStates = Array.isArray(goals?.states) && goals.states.length ? allStates.filter((s) => goals.states.includes(s)) : allStates;

  // Data summary per state (and Data Coming Soon when empty / unsupported).
  const dataByState = {};
  const states = [];
  for (const state of wantedStates) {
    const adapter = getAdapter(state);
    if (!adapter) {
      warnings.push({ type: 'unsupported-state', state, message: `No draw adapter for "${state}"; it is left out of the plan.` });
      continue;
    }
    const hunts = latestByHuntKey(huntsByState[state]);
    const dataYears = [...new Set(hunts.map((h) => h.year).filter(isNum))].sort();
    dataByState[state] = { hasPoints: adapter.hasPoints, maxChoices: adapter.maxChoices, huntCount: hunts.length, dataYears, status: hunts.length ? 'available' : 'data-coming-soon' };
    if (!hunts.length) {
      warnings.push({ type: 'data-coming-soon', state, message: `No verified ${state} hunt data — Data Coming Soon.` });
      continue;
    }
    states.push({ state, adapter, hunts, byId: new Map(hunts.map((h) => [huntIdOf(h), h])) });
  }
  if (!profiles.length) warnings.push({ type: 'no-hunters', message: 'Add at least one hunter profile to build a plan.' });

  const hunters = profiles.map((profile, idx) => {
    const id = profile.id ?? `hunter-${idx + 1}`;
    const g = goalsFor(goals, id);
    const notes = [];
    if (typeof profile.residency === 'string' && !profile.homeState && states.length > 1) {
      notes.push(`Residency "${profile.residency}" is applied to every state; set a home state or per-state residency for accuracy.`);
    }
    const yearRows = new Map(planYears.map((y) => [y, []]));
    const stateOut = {};

    for (const { state, adapter, hunts, byId } of states) {
      const hunter = hunterForState(profile, state, adapter);
      if (!hunter.residency) {
        notes.push(`${state}: residency not set — no recommendation.`);
        continue;
      }
      const rec = adapter.recommend(hunts, hunter, g);
      const pick = (role) => rec.choices.filter((c) => c.role === role).map((c) => byId.get(c.huntId)).filter(Boolean);
      const firsts = pick('first');
      const ordered = ['first', 'second', 'third'].flatMap(pick);
      const longShots = pick('long-shot');
      const planInput = adapter.hasPoints
        ? { startYear: y0, target: firsts[0], actions: g.actions?.[state] }
        : { startYear: y0, hunts: ordered };
      const projection = adapter.projectYears(hunter, planInput, n);
      stateOut[state] = { hasPoints: adapter.hasPoints, residency: hunter.residency, recommendation: rec, projection };

      projection.forEach((p) => {
        const rows = yearRows.get(p.year);
        if (!rows) return;
        const profileRef = { ...profile, id };
        // A youth-only hunt stays in the plan after the hunter ages out only with a warning.
        const agedOut = (h) => {
          const max = adapter.rules?.youthAges?.max;
          return isYouthHunt(h) && isNum(profile.age) && isNum(max) && profile.age + (p.year - y0) > max ? ` Youth-only hunt: may be too old by ${p.year}.` : '';
        };
        // Preference-point state: the projected first-choice action, then a
        // second choice and Premium/long-shot applications as separate lines.
        if (adapter.hasPoints) {
          if (p.huntId && byId.get(p.huntId)) {
            rows.push(applicationRow({ state, profile: profileRef, hunt: byId.get(p.huntId), adapter, hunter, choice: 'first', action: p.action, points: p.points, note: `${p.note}${agedOut(byId.get(p.huntId))}` }));
          } else if (rec.pointsApply !== false) {
            rows.push({ state, hunterId: id, hunterName: profile.name ?? null, species: null, huntId: null, huntCode: null, choice: 'point', action: p.action, points: p.points, odds: null, confidence: CONFIDENCE.INSUFFICIENT, classification: 'unknown', category: 'build-points', note: p.note });
          }
          pick('second').forEach((h) => rows.push(applicationRow({ state, profile: profileRef, hunt: h, adapter, hunter, choice: 'second', action: 'apply', note: `Second choice — drawn without points.${agedOut(h)}` })));
        } else {
          ordered.forEach((h, i) => rows.push(applicationRow({ state, profile: profileRef, hunt: h, adapter, hunter, choice: ['first', 'second', 'third'][i] ?? 'first', action: 'random', note: `${i === 0 ? p.note : 'Random draw; no preference points.'}${agedOut(h)}` })));
        }
        longShots.forEach((h) => rows.push(applicationRow({ state, profile: profileRef, hunt: h, adapter, hunter, choice: 'long-shot', action: 'random', note: 'Long-shot random application.' })));
      });
    }

    const yearsOut = planYears.map((year) => {
      const applications = yearRows.get(year);
      // Compare month/day only: data-year dates are projected onto plan years.
      const uniq = [...new Map(applications.filter((a) => a.huntId).map((a) => [a.huntId, a])).values()];
      const overlaps = findOverlaps(uniq.map((a) => ({ id: a.huntId, seasonStart: a.seasonStart, seasonEnd: a.seasonEnd })), { ignoreYear: true })
        .map((o) => ({ ...o, note: 'Seasons overlap if both are drawn (dates from the data year; confirm current-year dates).' }));
      const undated = uniq.filter((a) => !a.seasonStart || !a.seasonEnd).map((a) => a.huntId);
      return { year, applications, overlaps, undated };
    });

    return { hunterId: id, name: profile.name ?? null, states: stateOut, years: yearsOut, notes };
  });

  return {
    version: PLAN_VERSION,
    startYear: y0,
    years: planYears,
    data: dataByState,
    hunters,
    party: buildParty(hunters, states),
    warnings,
    disclaimer: PLAN_DISCLAIMER,
  };
}

/**
 * Party view for 2+ hunters: hunts recommended to more than one hunter and
 * residency mixes per state. Party draw mechanics (e.g. how points combine)
 * are state rules HuntPlan does not compute — flagged for agency confirmation.
 */
function buildParty(hunters, states) {
  if (hunters.length < 2) return null;
  const shared = [];
  for (const { state } of states) {
    const counts = new Map();
    for (const h of hunters) {
      for (const c of h.states[state]?.recommendation.choices ?? []) {
        if (!counts.has(c.huntId)) counts.set(c.huntId, new Set());
        counts.get(c.huntId).add(h.hunterId);
      }
    }
    for (const [huntId, ids] of counts) if (ids.size > 1) shared.push({ state, huntId, hunterIds: [...ids] });
  }
  const residencyMix = {};
  for (const { state } of states) {
    const set = new Set(hunters.map((h) => h.states[state]?.residency).filter(Boolean));
    residencyMix[state] = [...set];
  }
  return {
    hunterIds: hunters.map((h) => h.hunterId),
    sharedHunts: shared,
    residencyMix,
    notes: [
      'Party applications follow each state\'s own rules (eligibility, party size, how points combine). HuntPlan does not compute party odds — confirm with the agency.',
      ...Object.entries(residencyMix).filter(([, m]) => m.length > 1).map(([s]) => `${s}: party mixes residents and nonresidents — check ${s} party rules.`),
    ],
  };
}
