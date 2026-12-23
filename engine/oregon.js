/**
 * HuntPlan engine — Oregon adapter (preference points + premium random).
 *
 * Pure ESM, no I/O. Implements the adapter interface from docs/ARCHITECTURE.md.
 *
 * Oregon controlled hunts use preference points; Premium Hunts are a separate
 * random draw and are always treated as long shots (SPEC §13). Every rule
 * below is a configurable constant — VERIFY EACH AGAINST THE CURRENT-YEAR
 * ODFW BIG GAME REGULATIONS before relying on it. The engine never invents
 * odds: all numbers come from the HuntYear records passed in.
 */

import {
  computeOdds,
  classifyByOdds,
  isNum,
  isOpenTo,
  residencyOf,
  speciesKey,
  huntIdOf,
  rankHunts,
  filterByGoals,
  targetIdsFor,
  yearRange,
  planStartYear,
  CONFIDENCE,
} from './common.js';

export const STATE = 'oregon';

/**
 * Oregon draw rules as understood by HuntPlan.
 * VERIFY AGAINST THE CURRENT-YEAR ODFW REGULATIONS (Oregon Big Game
 * Regulations, "Controlled Hunts" / "Preference Points" sections) every year.
 */
export const OREGON_RULES = Object.freeze({
  /** Share of controlled-hunt tags issued to first-choice applicants with the most points. Verify with ODFW. */
  pointPoolShare: 0.75,
  /** Share of controlled-hunt tags issued by random draw among all first-choice applicants. Verify with ODFW. */
  randomPoolShare: 0.25,
  /** Number of hunt choices on an Oregon controlled-hunt application. Verify with ODFW. */
  maxChoices: 5,
  /** Points gained per year applied unsuccessfully with a first choice (or point purchased). Verify with ODFW. */
  pointsPerUnsuccessfulYear: 1,
  /** Drawing a first-choice controlled hunt resets that species' points to 0. Verify with ODFW. */
  resetOnFirstChoiceDraw: true,
  /** Only first choices are drawn by points; second+ choices are considered after, without points. Verify with ODFW. */
  pointsApplyToFirstChoiceOnly: true,
  /** Premium Hunts are a separate random draw that does not use or consume points. Verify with ODFW. */
  premiumIsRandom: true,
});

/**
 * HuntPlan strategy thresholds (product choices, not ODFW rules):
 * when a hunter is below the historical minimum points, a gap of at most
 * BUILD_GAP_MAX points is "build" (reachable within a few years of
 * applications); a larger gap is "long-shot" (only the random pool is
 * realistically in play).
 */
export const OREGON_STRATEGY = Object.freeze({
  BUILD_GAP_MAX: 3,
});

/** Premium Hunts are identified by drawType "premium-random". */
export function isPremium(hunt) {
  return hunt?.drawType === 'premium-random';
}

/** Controlled hunts drawn by preference points. */
export function isPointHunt(hunt) {
  return hunt?.drawType === 'preference-point';
}

/**
 * Points a hunter holds for a hunt's species. Accepts `hunter.points` as a
 * flat `{ [species]: n }` map, or a per-state map `{ oregon: { [species]: n } }`.
 * Missing → 0 (a hunter with no recorded points has none).
 */
export function pointsFor(hunter, species) {
  const p = hunter?.points;
  if (!p || typeof p !== 'object') return 0;
  const src = p[STATE] && typeof p[STATE] === 'object' ? p[STATE] : p;
  const k = speciesKey(species);
  for (const [key, v] of Object.entries(src)) {
    if (speciesKey(key) === k && isNum(v)) return Math.max(0, Math.floor(v));
  }
  return 0;
}

/**
 * Historical points needed for a hunt by residency, from `pointsDrawn`.
 *   min — lowest point level among successful applicants that year
 *   max — point level at/above which applicants historically drew
 * `points` is the planning target (the max: the level that historically
 * drew). Missing data → points null + insufficient-data.
 *
 * @returns {{points:number|null, min:number|null, max:number|null, year:number|null, basis:string, confidence:string}}
 */
export function targetPoints(hunt, residency) {
  const year = hunt?.year ?? null;
  if (!isPointHunt(hunt)) {
    return { points: null, min: null, max: null, year, basis: 'Not a preference-point hunt; points do not apply.', confidence: CONFIDENCE.INSUFFICIENT };
  }
  const pd = hunt.pointsDrawn?.[residency];
  const min = isNum(pd?.min) ? pd.min : null;
  const max = isNum(pd?.max) ? pd.max : null;
  if (min === null && max === null) {
    return { points: null, min: null, max: null, year, basis: `No ${year ?? ''} ${residency ?? ''} points-drawn data published for this hunt.`.replace(/\s+/g, ' '), confidence: CONFIDENCE.INSUFFICIENT };
  }
  const target = max ?? min;
  return {
    points: target,
    min,
    max,
    year,
    basis: `${year} ${residency} applicants drew with ${min ?? '?'}–${max ?? '?'} points; target ${target}.`,
    confidence: CONFIDENCE.HISTORICAL,
  };
}

/**
 * Historical odds for a hunter. For point hunts this is the hunt's overall
 * draw rate in the hunter's residency pool (all point levels combined); the
 * hunter's own position by points is expressed by classify() and
 * targetPoints(), never by an invented point-adjusted percentage.
 */
export function drawOdds(hunt, hunter) {
  const residency = residencyOf(hunter, STATE);
  const d = computeOdds(hunt, residency);
  if (d.odds === null) return d;
  if (isPremium(hunt)) return { ...d, basis: `${d.basis} Premium Hunt: separate random draw, points not used.` };
  if (isPointHunt(hunt)) {
    return { ...d, basis: `${d.basis} Rate across all point levels; your position depends on your points.` };
  }
  return d;
}

/**
 * Classify one hunt for a hunter.
 *  - Premium Hunt → always "long-shot" (random, separate from points).
 *  - Point hunt with pointsDrawn for the residency:
 *      points ≥ max → realistic; ≥ min → stretch;
 *      below min by ≤ BUILD_GAP_MAX → build; further → long-shot.
 *  - Otherwise fall back to the historical draw rate; no data → unknown.
 */
export function classify(hunt, hunter) {
  const residency = residencyOf(hunter, STATE);
  if (!residency || !isOpenTo(hunt, residency)) return 'unknown';
  if (isPremium(hunt)) return 'long-shot';
  if (isPointHunt(hunt)) {
    const t = targetPoints(hunt, residency);
    if (t.confidence === CONFIDENCE.HISTORICAL) {
      const pts = pointsFor(hunter, hunt.species);
      const max = t.max ?? t.min;
      const min = t.min ?? t.max;
      if (pts >= max) return 'realistic';
      if (pts >= min) return 'stretch';
      return min - pts <= OREGON_STRATEGY.BUILD_GAP_MAX ? 'build' : 'long-shot';
    }
  }
  return classifyByOdds(drawOdds(hunt, hunter).odds);
}

/** Highest historical point requirement, used to prefer the most valuable draw. */
function pointsDemand(hunt, residency) {
  const t = targetPoints(hunt, residency);
  return isNum(t.points) ? t.points : -1;
}

/**
 * Recommend an Oregon application.
 *  - First choice (uses points): a goal target hunt if given; otherwise the
 *    realistic/stretch point hunt that demands the most points (best use of
 *    the points held); if nothing is drawable, the best "build" hunt.
 *  - Second choice: only "realistic" hunts (second choices draw without points).
 *  - Premium Hunts: up to goals.longShots (default 1) as separate long-shot
 *    applications.
 *
 * goals: { species?, weapons?, exclude?, targetHuntIds?, targetHunts?: {oregon},
 *          longShots?: number }
 */
export function recommend(hunts, hunter, goals = {}) {
  const residency = residencyOf(hunter, STATE);
  const notes = [
    'Oregon uses preference points for controlled hunts; Premium Hunts are a separate random draw.',
    `HuntPlan assumes ${Math.round(OREGON_RULES.pointPoolShare * 100)}% of tags go to top-point first-choice applicants and ${Math.round(OREGON_RULES.randomPoolShare * 100)}% are drawn at random — verify against current ODFW regulations.`,
  ];
  if (!residency) return { choices: [], notes: [...notes, 'Set hunter residency to get recommendations.'] };

  const pool = filterByGoals(hunts, goals).filter((h) => isOpenTo(h, residency));
  const ranked = rankHunts(pool, hunter, adapter);
  const targets = targetIdsFor(goals, STATE);
  const choices = [];
  const used = new Set();

  const pointRows = ranked.filter((r) => isPointHunt(r.hunt));
  let first = pointRows.find((r) => targets.has(r.huntId));
  if (!first) {
    const drawable = pointRows.filter((r) => r.classification === 'realistic' || r.classification === 'stretch');
    drawable.sort((a, b) => pointsDemand(b.hunt, residency) - pointsDemand(a.hunt, residency));
    first = drawable[0] ?? pointRows.find((r) => r.classification === 'build');
  }
  if (first) {
    const t = targetPoints(first.hunt, residency);
    const pts = pointsFor(hunter, first.hunt.species);
    const reason =
      t.points === null
        ? `First choice (points apply). No points-drawn data for ${residency}s — draw position unknown.`
        : first.classification === 'realistic'
          ? `First choice: your ${pts} point(s) meet the ${t.year} level that drew (${t.points}). Drawing resets ${first.hunt.species} points.`
          : first.classification === 'stretch'
            ? `First choice: your ${pts} point(s) are within the ${t.year} drawn range (${t.min}–${t.max}). May draw; if not, +1 point.`
            : `First choice to build: ${t.year} ${residency}s needed ${t.min}–${t.max} points; you have ${pts}. An unsuccessful first choice earns a point.`;
    choices.push({ huntId: first.huntId, role: 'first', reason });
    used.add(first.huntId);
  } else {
    notes.push('No preference-point hunt with usable data matched your goals.');
  }

  const second = ranked.find((r) => !used.has(r.huntId) && !isPremium(r.hunt) && r.classification === 'realistic');
  if (second) {
    choices.push({
      huntId: second.huntId,
      role: 'second',
      reason: `Second choice (drawn without points): historically realistic — ${second.basis}`,
    });
    used.add(second.huntId);
  }

  const nPremium = isNum(goals.longShots) ? Math.max(0, goals.longShots) : 1;
  ranked
    .filter((r) => isPremium(r.hunt) && !used.has(r.huntId))
    .slice(0, nPremium)
    .forEach((r) => {
      choices.push({
        huntId: r.huntId,
        role: 'long-shot',
        reason: `Premium Hunt — separate random draw, points not used. ${r.odds === null ? 'Historical odds unavailable.' : r.basis}`,
      });
    });

  return { choices, notes };
}

/**
 * Project Oregon points and actions year by year for one species.
 *
 * plan = {
 *   startYear?: number,              // default: current year
 *   target?: HuntYear,               // first-choice goal hunt (preference-point)
 *   species?: string,                // defaults to target.species
 *   actions?: { [year]: "build"|"burn"|"apply" }  // user overrides ("move hunts")
 * }
 *
 * Model: points held at application → if ≥ target points (historical max),
 * "burn" (projected draw, points reset to 0); if ≥ historical min, "apply"
 * (may draw; assumed unsuccessful → +1); otherwise "build" (+1). No target or
 * no data → "build"/"apply" with +1 and a note. Point creep (rising
 * requirements) is not modelled because no future data exists.
 *
 * @returns {{year:number, action:string, points:number, pointsAfter:number, huntId?:string, note:string}[]}
 */
export function projectYears(hunter, plan = {}, years = 5) {
  const residency = residencyOf(hunter, STATE);
  const target = plan.target && isPointHunt(plan.target) ? plan.target : null;
  const species = plan.species ?? target?.species ?? null;
  let pts = species ? pointsFor(hunter, species) : 0;
  const t = target ? targetPoints(target, residency) : null;
  const gain = OREGON_RULES.pointsPerUnsuccessfulYear;
  const out = [];

  for (const year of yearRange(planStartYear(plan), years)) {
    const override = plan.actions?.[year];
    const held = pts;
    const base = { year, points: held };
    if (!target) {
      pts += gain;
      out.push({ ...base, action: 'build', pointsAfter: pts, note: `No target hunt selected; purchase a ${species ?? ''} preference point (+${gain}).`.replace(/\s+/g, ' ') });
      continue;
    }
    const huntId = huntIdOf(target);
    if (override === 'burn' || (!override && t.points !== null && held >= t.points)) {
      pts = OREGON_RULES.resetOnFirstChoiceDraw ? 0 : held;
      out.push({
        ...base,
        action: 'burn',
        huntId,
        pointsAfter: pts,
        note:
          t.points !== null && held >= t.points
            ? `Projected draw: ${held} point(s) meet the ${t.year} level (${t.points}). Points reset after drawing a first choice.`
            : `Planned burn with ${held} point(s); ${t.points === null ? 'no points-drawn data to confirm.' : `${t.year} level was ${t.points} — draw not projected.`} Points reset if drawn.`,
      });
      continue;
    }
    if (override === 'build') {
      pts += gain;
      out.push({ ...base, action: 'build', huntId, pointsAfter: pts, note: `Planned build year: +${gain} point.` });
      continue;
    }
    if (t.points === null) {
      pts += gain;
      out.push({ ...base, action: 'apply', huntId, pointsAfter: pts, note: `Insufficient points-drawn data to project a draw year; if unsuccessful, +${gain} point (assumed).` });
      continue;
    }
    if (t.min !== null && held >= t.min) {
      pts += gain;
      out.push({ ...base, action: 'apply', huntId, pointsAfter: pts, note: `Within the ${t.year} drawn range (${t.min}–${t.max}); may draw. If unsuccessful, +${gain} point (assumed here).` });
      continue;
    }
    pts += gain;
    out.push({ ...base, action: 'build', huntId, pointsAfter: pts, note: `Build: ${held} of ${t.points} point(s) needed (${t.year} data). Apply first choice or buy a point (+${gain}).` });
  }
  return out;
}

/** The Oregon adapter object (ARCHITECTURE adapter interface). */
export const adapter = Object.freeze({
  state: STATE,
  hasPoints: true,
  maxChoices: OREGON_RULES.maxChoices,
  rules: OREGON_RULES,
  drawOdds,
  classify,
  recommend,
  projectYears,
  targetPoints,
});

export default adapter;
