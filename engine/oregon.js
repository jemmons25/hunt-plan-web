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
  isAgeEligible,
  youthNote,
  residencyOf,
  speciesKey,
  huntIdOf,
  rankHunts,
  filterByGoals,
  targetIdsFor,
  yearRange,
  planStartYear,
  CONFIDENCE,
  ODDS_THRESHOLDS,
  insufficient,
  appFormatPercent,
  appResidency,
  appOddsLabelFromTable,
  engineOddsFromApp,
  hasAppRecord,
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
  /** Youth controlled hunts are for hunters 12 to 17 at the time of the hunt (ODFW Big Game Regulations, youth hunts). */
  youthAges: Object.freeze({ min: 12, max: 17 }),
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
/** states/or/src/pack/rules.js STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD: first-choice odds (%) the app's Strategy treats as a draw year. */
export const STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD = 90;

export const OREGON_STRATEGY = Object.freeze({
  BUILD_GAP_MAX: 3,
  /** Lowest second-choice chance (%) suggested as a backup. */
  SECOND_CHOICE_MIN_PCT: 50,
});

/** Premium Hunts are identified by drawType "premium-random". */
export function isPremium(hunt) {
  return hunt?.drawType === 'premium-random';
}

/** Controlled hunts drawn fully at random without points (bighorn sheep, Rocky Mountain goat). Premium Hunts are separate. */
export function isRandomHunt(hunt) {
  return hunt?.drawType === 'random';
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
export function pointsFor(hunter, species, hunt) {
  const p = hunter?.points;
  if (!p || typeof p !== 'object') return 0;
  const src = p[STATE] && typeof p[STATE] === 'object' ? p[STATE] : p;
  const k = speciesKey(species);
  // The app keys points by its own point key (species.js POINT_KEYS, e.g. "Buck Deer" → "buckDeer"), carried
  // on each app hunt as details.pointKey (and on index rows as pointKey).
  const pk = speciesKey(hunt?.details?.pointKey ?? hunt?.pointKey ?? '');
  for (const [key, v] of Object.entries(src)) {
    const kk = speciesKey(key);
    if ((kk === k || (pk && kk === pk)) && isNum(Number(v)) && v !== '' && v !== null) return Math.max(0, Math.floor(Number(v)));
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
    const app = appTargetPoints(hunt, residency);
    if (app) return app;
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
  const app = appDrawOdds(hunt, residency, pointsFor(hunter, hunt?.species, hunt));
  if (app) return app;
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
  const app = appDrawOdds(hunt, residency, pointsFor(hunter, hunt?.species, hunt));
  if (app) {
    // App hunts: the app's odds for the hunter's own points decide. A point hunt the hunter cannot draw yet but
    // whose app target point level is at most BUILD_GAP_MAX points away is "build".
    if (app.odds === null) {
      // No one applied at exactly these points last year, but the hunter is at or past the level that drew.
      const t = app.label === 'NO APPS' && isPointHunt(hunt) ? appTargetPoints(hunt, residency) : null;
      return t && pointsFor(hunter, hunt.species, hunt) >= t.points ? 'realistic' : 'unknown';
    }
    if (isPointHunt(hunt) && app.odds < ODDS_THRESHOLDS.STRETCH) {
      const t = appTargetPoints(hunt, residency);
      const pts = pointsFor(hunter, hunt.species, hunt);
      if (t && isNum(t.points) && pts < t.points && t.points - pts <= OREGON_STRATEGY.BUILD_GAP_MAX) return 'build';
    }
    return classifyByOdds(app.odds);
  }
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

/** Chance (%) as a second choice: from the build's row, or the app record's own counts. Null where no count is published. */
export function secondChoicePct(hunt) {
  if (isNum(hunt?.secondChoicePct)) return hunt.secondChoicePct;
  return hasAppRecord(hunt) ? secondChoiceChanceNumber(hunt.details) : null;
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
 *  - Second choice: a hunt of the same species that had tags left after every first choice (second choices draw
 *    without points, so the odds at the hunter's points never apply), at SECOND_CHOICE_MIN_PCT or better.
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

  const targets = targetIdsFor(goals, STATE);
  const pool = filterByGoals(hunts, goals).filter((h) => isOpenTo(h, residency) && (targets.has(huntIdOf(h)) || isAgeEligible(h, hunter, OREGON_RULES.youthAges)));
  notes.push(...youthNote(hunts, hunter, OREGON_RULES.youthAges));
  const ranked = rankHunts(pool, hunter, adapter);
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
    const pts = pointsFor(hunter, first.hunt.species, first.hunt);
    const reason =
      t.confidence === 'projection'
        ? `First choice (points apply): ${first.basis || ''} ${t.basis}; you have ${pts}.`.replace(/\s+/g, ' ').trim()
        : t.points === null
        ? `First choice (points apply). No points-drawn data for ${residency}s — draw position unknown.`
        : first.classification === 'realistic'
          ? `First choice: your ${pts} point(s) meet the ${t.year} level that drew (${t.points}). Drawing resets ${first.hunt.species} points.`
          : first.classification === 'stretch'
            ? `First choice: your ${pts} point(s) are within the ${t.year} drawn range (${t.min}–${t.max}). May draw; if not, +1 point.`
            : `First choice to build: ${t.year} ${residency}s needed ${t.min}–${t.max} points; you have ${pts}. An unsuccessful first choice earns a point.`;
    choices.push({ huntId: first.huntId, role: 'first', reason });
    used.add(first.huntId);
  } else if (pointRows.length || !ranked.some((r) => isRandomHunt(r.hunt))) {
    notes.push('No preference-point hunt with usable data matched your goals.');
  }

  // Bighorn sheep and Rocky Mountain goat: every tag is drawn at random, no points. Suggested when picked by species or as a goal.
  const randomRows = ranked.filter((r) => isRandomHunt(r.hunt));
  const wantsRandom = Array.isArray(goals?.species) && goals.species.length > 0;
  const nRandom = isNum(goals.longShots) ? Math.max(1, goals.longShots) : 1;
  const randomPicks = [...randomRows.filter((r) => targets.has(r.huntId)), ...(wantsRandom ? randomRows.filter((r) => !targets.has(r.huntId)).slice(0, nRandom) : [])];
  randomPicks.forEach((r) => {
    choices.push({ huntId: r.huntId, role: 'long-shot', reason: `${r.hunt.species} tags are drawn at random; points are not used. ${r.odds === null ? 'Historical odds unavailable.' : r.basis}` });
    used.add(r.huntId);
  });

  // One application has five choices of the same species, so the second choice follows the first choice's species.
  const second = !first ? null : ranked
    .filter((r) => !used.has(r.huntId) && isPointHunt(r.hunt) && r.hunt.species === first.hunt.species)
    .map((r) => ({ ...r, pct: secondChoicePct(r.hunt) }))
    .filter((r) => r.pct !== null && r.pct >= OREGON_STRATEGY.SECOND_CHOICE_MIN_PCT)
    .sort((a, b) => b.pct - a.pct)[0];
  if (second) {
    choices.push({
      huntId: second.huntId,
      role: 'second',
      reason: `Second choice (drawn without points): about ${second.pct}% of second-choice applicants could draw the tags left after first choices, from the last counts published.`,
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

  // pointsApply false: only sheep or goat hunts match, so there are no points to build.
  return { choices, notes, pointsApply: pointRows.length > 0 || !randomRows.length };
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
  let pts = species ? pointsFor(hunter, species, target) : 0;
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
    // App hunts: the app's Strategy treats a year as the planned draw year when the first-choice odds at the
    // points held reach STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD (states/or/src/pack/rules.js strategyMilestoneForHunt).
    const app = appDrawOdds(target, residency, held);
    if (!override && app && isNum(app.odds) && app.odds * 100 >= STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD) {
      pts = OREGON_RULES.resetOnFirstChoiceDraw ? 0 : held;
      out.push({ ...base, action: 'burn', huntId, pointsAfter: pts, note: `Projected draw: the app's odds at ${held} point${held === 1 ? '' : 's'} are ${app.label} (${target.year ?? ''} data). Points reset after drawing a first choice.`.replace(/\s+\)/, ')') });
      continue;
    }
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

// ---------------------------------------------------------------------------
// Website side of the app rules (below): turn the app's { label, detail } into engine odds.

const PUBLISHED_2026 = new WeakMap();

/**
 * The app record with ODFW's published 2026 resident results in place of the app's 2025 model rows, so the tools, the
 * planner and the finder show the odds the hunt page shows. The app keeps a model for elk even where the 2026 results
 * are loaded (projected2027ByResidency.Resident.oddsByPoint2026). Records without those results come back unchanged.
 * Pronghorn and antlerless deer: the app holds the 2026 point levels only for all applicants together ("All") and marks
 * the resident record as not drawn by points. 75% of those tags go by points, so the levels are used for residents, and
 * the words say they count everyone who applied. Nonresidents keep their own overall result.
 */
export function withPublished2026(record) {
  const by = record?.projected2027ByResidency;
  const levels = (rec) => (rec && rec.pointBased !== false && Array.isArray(rec.oddsByPoint2026) ? rec.oddsByPoint2026.filter((r) => Number(r.applicants) > 0 && isNum(r.oddsPct)) : []);
  const together = !levels(by?.Resident).length && by?.Resident?.pointBased === false && levels(by.All).length > 0;
  const rows = levels(together ? by.All : by?.Resident);
  if (!rows.length) return record;
  if (PUBLISHED_2026.has(record)) return PUBLISHED_2026.get(record);
  const byPoint = {};
  const top = Math.max(...rows.map((r) => Number(r.points)));
  for (let p = 0; p < top; p++) byPoint[p] = { points: p, residentApplicants: 0, status: 'NO_APPS' };
  for (const r of rows) {
    byPoint[r.points] = { points: Number(r.points), residentApplicants: r.applicants, preferenceDrawn: r.drawn, modeledDrawPct: r.oddsPct, source: '2026 exact first-choice draw report', projected2027Range: r.projected2027Range };
  }
  const out = { ...record, modeledDrawOddsByPoint: byPoint };
  if (together) {
    out.projected2027ByResidency = { ...by, Resident: { ...by.All, residency: 'Resident' } };
    out.levelsOfAllApplicants = true;
    if (!isNum(record.firstChoiceApplicants2026)) out.firstChoiceApplicants2026 = rows.reduce((n, r) => n + Number(r.applicants), 0);
  }
  const nonres = by.Nonresident?.oddsByPoint2026;
  // The first-choice count decides "every first-choice applicant drew": use 2026's, not 2025's, when both sides are published.
  if (!isNum(out.firstChoiceApplicants2026) && Array.isArray(nonres) && !by.Nonresident.dataUnavailable) {
    out.firstChoiceApplicants2026 = [...rows, ...nonres].reduce((n, r) => n + (Number(r.applicants) || 0), 0);
  }
  if (rows.some((r) => Number(r.drawn) < Number(r.applicants))) out.notAllDrew2026 = true;
  PUBLISHED_2026.set(record, out);
  return out;
}

/** The app's planning odds for an app hunt record (states/or/src/pack/rules.js planningOddsForResidency), on the published 2026 results. */
export function appOdds(record, points, residency) {
  return planningOddsForResidency(withPublished2026(record), Math.max(0, Number(points) || 0), appResidency(residency));
}

/**
 * Engine odds from the app's rules for a hunt that carries the app record (details) or the build's
 * precomputed table (appOdds). Null for hunts without either (generic HuntYear math is used then).
 */
export function appDrawOdds(hunt, residency, points) {
  if (!residency) return null;
  if (hasAppRecord(hunt)) return engineOddsFromApp(appOdds(hunt.details, points, residency), { points });
  if (hunt?.appOdds) {
    const label = appOddsLabelFromTable(hunt.appOdds, residency, points);
    if (label === null) return null;
    return engineOddsFromApp(
      { label, detail: `OR HuntPlan odds at ${points} point${points === 1 ? '' : 's'} for ${appResidency(residency).toLowerCase()}s (${hunt.year ?? ''} app data). Open the hunt for the full line.` },
      { points },
    );
  }
  return null;
}

/** The app's target point level (2027 projection), or null. states/or/src/pack/rules.js targetPointDisplayFromProjection. */
export function appTargetPoints(hunt, residency) {
  const R = appResidency(residency);
  let pts = null;
  if (hasAppRecord(hunt)) {
    const t = targetPointDisplayFromProjection(hunt.details, R);
    pts = t ? t.points : null;
  } else if (hunt?.appOdds?.target) {
    pts = hunt.appOdds.target[R] ?? null;
  }
  if (!isNum(pts)) return null;
  return {
    points: pts, min: null, max: null, year: 2027,
    basis: `OR HuntPlan 2027 projected target: ${pts} point${pts === 1 ? '' : 's'} (a projection, not a published number)`,
    confidence: 'projection',
  };
}

/** Highest point level in an app record's point rows (resident modeled rows, both residencies' 2026 rows, 2025 rows). */
export function maxPointRow(record) {
  let m = 0;
  const see = (v) => { const n = Number(v); if (Number.isFinite(n) && n > m) m = n; };
  for (const r of Object.values(record?.modeledDrawOddsByPoint || {})) see(r?.points);
  for (const k of ['Resident', 'Nonresident', 'All']) {
    const rec = record?.projected2027ByResidency?.[k];
    for (const r of rec?.oddsByPoint2026 || []) see(r?.points);
    for (const r of rec?.projected2027DrawOdds || []) see(r?.points);
  }
  for (const r of record?.pointDrawRows || []) see(r?.points);
  see(record?.modeledMaxApplicantPoint);
  return m;
}

/**
 * The app's odds label at every point level, both residencies, for one hunt (build-time table, paid).
 * Rows run 0..maxPoints where maxPoints = max(20, highest point row + 1); above that the app's label does not change.
 */
export function oddsTable(hunt) {
  if (!hunt?.details || hunt.details.huntNumber === undefined) return null; // build time: the full record
  const record = withPublished2026(hunt.details);
  const maxPoints = Math.max(20, Math.floor(maxPointRow(record)) + 1);
  const out = { maxPoints, Resident: [], Nonresident: [], target: {}, poolStart: {} };
  for (const R of ['Resident', 'Nonresident']) {
    for (let p = 0; p <= maxPoints; p++) out[R].push(appOdds(record, p, R).label);
    const t = targetPointDisplayFromProjection(record, R);
    out.target[R] = t && isNum(t.points) ? t.points : null;
    const ps = preferencePoolStartPointsForHunt(record, R);
    out.poolStart[R] = isNum(ps) ? ps : null;
  }
  out.targetLabel = String(labelFor(record));
  return out;
}

// ===========================================================================
// OR HuntPlan app draw-odds rules — ported verbatim.
//
// Source (read-only app repo, branch multi-state):
//   states/or/src/pack/rules.js           projectedRecordForResidency, projectedRangeForPoint, isRandomDrawHunt,
//                                         actual2026OverallOdds, actual2026OddsForPoint,
//                                         targetPointDisplayFromProjection, fiftyPercentDisplayFromProjection,
//                                         labelFor, targetPointsDisplay, preferencePoolStartPointsForHunt,
//                                         isBelowPreferencePoolStart, planningRandomOddsForBelowPool,
//                                         planningOddsForResidency, drawOddsForPoint,
//                                         residentModeledPointRowsForDisplay, pointRowsForDrawTable,
//                                         firstChoiceApplicantsForHunt, tagsAuthorizedForHunt,
//                                         allFirstChoiceApplicantsDraw, firstChoiceAllDrawDetail,
//                                         randomOddsSummaryForHunt, isPremiumHuntRecord, isSecondChoiceViable,
//                                         secondChoiceChanceNumber
//   states/or/plugins/nonResident/index.js nonResidentCapPercentForHunt, estimateNonResidentTagCap,
//                                         getNonResidentPointRow, formatPercentLabel,
//                                         nonResidentProjectedRowForPoint, nonResidentOddsForPoint,
//                                         oddsForResidency, nonResidentTargetPointsLabel
//   app/src/core/format.js               formatPercent (common.js appFormatPercent)
//
// The function bodies below are the app's code unchanged (copied by tooling, not retyped), so the website shows
// exactly the label and wording the app shows. `hunt` here is the app's own hunt record, which the website keeps
// as HuntYear.details. Residency is the app's word: 'Resident' | 'Nonresident'.
// tests/engine.test.mjs runs the app's own files in a node:vm sandbox and compares every hunt x residency x points.
// Do not edit these functions by hand: re-port them when the app changes.
// ===========================================================================

const formatPercent = appFormatPercent;

export function projectedRecordForResidency(hunt, residency = 'Resident') {
  const records = hunt?.projected2027ByResidency || null;
  if (!records) return null;
  return records[residency] || records.Resident || records.All || null;
}

export function projectedRangeForPoint(hunt, points, residency = 'Resident') {
  const rec = projectedRecordForResidency(hunt, residency);
  const p = Math.max(0, Number(points) || 0);
  const rows = Array.isArray(rec?.projected2027DrawOdds) ? rec.projected2027DrawOdds : [];
  const found = rows.find((row) => Number(row.points) === p);
  if (found?.range?.label) return found.range.label;
  const rawRows = Array.isArray(rec?.oddsByPoint2026) ? rec.oddsByPoint2026 : [];
  const raw = rawRows.find((row) => Number(row.points) === p);
  return raw?.projected2027Range?.label || null;
}

export function isRandomDrawHunt(hunt, residency = 'Resident') {
  if (!hunt || hunt.isGeneral) return false;
  const rec = projectedRecordForResidency(hunt, residency);
  return rec?.pointBased === false || String(hunt?.targetPointsLabel || '').toLowerCase() === 'random';
}

export function actual2026OverallOdds(hunt, residency = 'Resident') {
  const rec = projectedRecordForResidency(hunt, residency);
  const projectedRows = Array.isArray(rec?.projected2027DrawOdds) ? rec.projected2027DrawOdds : [];
  const overall = projectedRows.find((row) => row && (row.points === null || row.points === undefined) && row.source2026ActualOddsPct !== undefined && row.source2026ActualOddsPct !== null);
  if (!overall) return null;
  return {
    label: formatPercent(overall.source2026ActualOddsPct),
    detail: `${formatPercent(overall.source2026ActualOddsPct)} actual 2026 overall first-choice draw result for ${residency}.`
  };
}

export function actual2026OddsForPoint(hunt, points, residency = 'Resident') {
  const rec = projectedRecordForResidency(hunt, residency);
  const randomOverall = isRandomDrawHunt(hunt, residency) ? actual2026OverallOdds(hunt, residency) : null;
  if (randomOverall) return randomOverall;
  const p = Math.max(0, Number(points) || 0);
  const rawRows = Array.isArray(rec?.oddsByPoint2026) ? rec.oddsByPoint2026 : [];
  const raw = rawRows.find((row) => Number(row.points) === p);
  if (raw && raw.oddsPct !== undefined && raw.oddsPct !== null) {
    return { label: formatPercent(raw.oddsPct), detail: `${formatPercent(raw.oddsPct)} actual 2026 result at ${p} point${p === 1 ? '' : 's'} for ${residency}.` };
  }
  return null;
}

export function targetPointDisplayFromProjection(hunt, residency = 'Resident') {
  const rec = projectedRecordForResidency(hunt, residency);
  const target = rec?.targetPointLevel;
  if (target && target.points !== undefined && target.points !== null) {
    const range = target.range2027?.label;
    return { points: Number(target.points), label: `${target.points} pt${Number(target.points) === 1 ? '' : 's'}`, range };
  }
  return null;
}

export function fiftyPercentDisplayFromProjection(hunt, residency = 'Resident') {
  const rec = projectedRecordForResidency(hunt, residency);
  const level = rec?.fiftyPercentPointLevel;
  if (level && level.points !== undefined && level.points !== null) {
    const range = level.range2027?.label;
    return { points: Number(level.points), label: `${level.points} pt${Number(level.points) === 1 ? '' : 's'}`, range };
  }
  return null;
}

export function labelFor(hunt) {
  if (hunt.isGeneral) return 'GEN';
  const projected = targetPointDisplayFromProjection(hunt, 'Resident');
  if (projected && Number.isFinite(Number(projected.points))) return String(projected.points);
  if (hunt.targetPointsLabel !== undefined && hunt.targetPointsLabel !== null) return String(hunt.targetPointsLabel);
  if (hunt.targetPoints === 0) return '0';
  if (hunt.isNew) return 'NEW';
  return hunt.targetPoints ?? 'N/A';
}

export function targetPointsDisplay(hunt, residency = 'Resident') {
  if (!hunt) return { label: 'Target', value: 'N/A' };
  if (hunt.isGeneral) return { label: 'Target', value: 'GEN' };
  const projected = targetPointDisplayFromProjection(hunt, residency);
  if (projected) return { label: 'Target', value: projected.label };
  if (hunt.species === 'Bighorn Sheep' || hunt.species === 'Rocky Mountain Goat') return { label: 'Target', value: 'Random' };
  return { label: 'Target', value: labelFor(hunt) };
}

export function preferencePoolStartPointsForHunt(hunt, residency = 'Resident') {
  if (!hunt || hunt.isGeneral || isRandomDrawHunt(hunt, residency)) return null;
  const level = fiftyPercentDisplayFromProjection(hunt, residency);
  if (level && Number.isFinite(Number(level.points))) return Number(level.points);
  const rec = projectedRecordForResidency(hunt, residency);
  const rows = Array.isArray(rec?.oddsByPoint2026) ? rec.oddsByPoint2026 : [];
  const meaningful = rows
    .map((row) => ({ points: Number(row.points), oddsPct: Number(row.oddsPct ?? row.residentDrawPct ?? row.totalDrawPct) }))
    .filter((row) => Number.isFinite(row.points) && Number.isFinite(row.oddsPct) && row.oddsPct >= 10)
    .sort((a, b) => a.points - b.points);
  if (meaningful.length) return meaningful[0].points;
  const target = targetPointDisplayFromProjection(hunt, residency);
  if (target && Number.isFinite(Number(target.points))) return Number(target.points);
  return null;
}

export function isBelowPreferencePoolStart(hunt, points, residency = 'Resident') {
  const p = Math.max(0, Number(points) || 0);
  const start = preferencePoolStartPointsForHunt(hunt, residency);
  return Number.isFinite(Number(start)) && p < Number(start);
}

export function planningRandomOddsForBelowPool(hunt, points, residency = 'Resident') {
  if (!isBelowPreferencePoolStart(hunt, points, residency)) return null;
  const random = randomOddsSummaryForHunt(hunt, residency);
  if (!random || !random.label || random.label === 'N/A') return null;
  const start = preferencePoolStartPointsForHunt(hunt, residency);
  const p = Math.max(0, Number(points) || 0);
  return {
    label: random.label,
    detail: `Below the loaded point-pool cutoff of ${start} point${Number(start) === 1 ? '' : 's'}. Your ${p} point${p === 1 ? '' : 's'} do not improve this first-choice hunt; planning odds use the shared 25% random pool. ${random.detail || ''}`.trim(),
    planningUsesRandomPool: true,
    pointPoolStart: start
  };
}

export function planningOddsForResidency(hunt, points, residency = 'Resident') {
  const p = Math.max(0, Number(points) || 0);
  const randomOverride = planningRandomOddsForBelowPool(hunt, p, residency);
  if (randomOverride) return randomOverride;
  return oddsForResidency(hunt, p, residency, drawOddsForPoint);
}

export function drawOddsForPoint(hunt, points) {
  if (!hunt) return { label: 'N/A', detail: 'No hunt selected.' };
  const p = Math.max(0, Number(points) || 0);
  if (hunt.isGeneral) return { label: 'GEN', detail: 'General tag. No controlled-draw odds needed.' };
  if (allFirstChoiceApplicantsDraw(hunt)) {
    return { label: '100%', detail: `All first-choice applicants drew in the loaded draw data (${firstChoiceAllDrawDetail(hunt)}). Points do not reduce that first-choice chance.` };
  }
  const belowPoolRandom = planningRandomOddsForBelowPool(hunt, p, 'Resident');
  if (belowPoolRandom) return belowPoolRandom;
  const modeled = hunt.modeledDrawOddsByPoint || {};
  const exact = modeled[String(p)];
  if (exact && exact.status === 'NO_APPS') {
    const maxModeledPoint = Math.max(...Object.values(modeled).map((row) => Number(row.points)).filter(Number.isFinite));
    if (Number.isFinite(maxModeledPoint) && p > maxModeledPoint) return { label: '100%', detail: `Above highest resident modeled point row. Display guarded so higher points never show lower odds.` };
    return { label: 'NO APPS', detail: `No resident first-choice applicants were listed at ${p} point${p === 1 ? '' : 's'} in the 2026 row history.` };
  }
  if (exact && exact.modeledDrawPct !== undefined && exact.modeledDrawPct !== null && Number.isFinite(Number(exact.modeledDrawPct))) {
    const rows = residentModeledPointRowsForDisplay(hunt);
    const row = rows.find((item) => item.points === p);
    const pct = row ? row.oddsPct : Number(exact.modeledDrawPct);
    return {
      label: formatPercent(pct),
      // Website change (tests/helpers/app-changes.mjs): rows without a source are the app's 2025 model, not a 2026 result.
      detail: `${formatPercent(pct)} ${hunt.levelsOfAllApplicants ? 'odds for all applicants together' : 'resident odds'} at ${p} point${p === 1 ? '' : 's'} ${exact.source ? 'from the loaded 2026 point row' : 'worked out from 2025 applicants and 2026 tags'}. Use the Random Chance row when below the point-pool cutoff.`
    };
  }
  const actual2026 = actual2026OddsForPoint(hunt, p, 'Resident');
  if (actual2026) return actual2026;
  if (hunt.areaChangedFor2027) return { label: 'N/A', detail: hunt.drawNotes };
  if (hunt.isNew) {
    const target = Number(hunt.modelTargetPoints || hunt.targetPoints || hunt.pointValueLabel);
    if (Number.isFinite(target)) {
      const diff = Math.max(0, target - p);
      const pct = Math.max(2, Math.min(95, 95 - diff * 22));
      return { label: formatPercent(pct), detail: `New hunt estimate using the 2026 deer model. Estimated target ${target} point${target === 1 ? '' : 's'}; hunter/party has ${p}.` };
    }
    return { label: 'N/A', detail: 'New hunt. ODFW has no draw results for it yet, so there is no chance to show.' };
  }
  const maxApplicantPoint = Number(hunt.modeledMaxApplicantPoint);
  if (Number.isFinite(maxApplicantPoint) && p > maxApplicantPoint) {
    return { label: '100%', detail: `No resident applicants were listed at ${p} points in 2025, and that level is above the highest applicant point row.` };
  }
  return { label: 'N/A', detail: `No 2025 resident point-row data was listed at ${p} point${p === 1 ? '' : 's'}.` };
}

export function residentModeledPointRowsForDisplay(hunt) {
  const modeled = hunt?.modeledDrawOddsByPoint || null;
  if (!modeled || typeof modeled !== 'object') return [];
  let runningOdds = 0;
  return Object.values(modeled)
    .map((row) => ({
      points: Number(row.points),
      applicants: Number(row.residentApplicants ?? 0),
      drawn: Number(row.preferenceDrawn ?? 0),
      oddsPct: Number(row.modeledDrawPct),
      projected: row.projected2027Range?.label || row.range?.label || null,
      source: 'modeled-resident-preference'
    }))
    .filter((row) => Number.isFinite(row.points) && Number.isFinite(row.oddsPct))
    .sort((a, b) => a.points - b.points)
    .map((row) => {
      // Website change (tests/helpers/app-changes.mjs): each level keeps its own result; the app raises it to the best lower one.
      runningOdds = row.oddsPct;
      return { ...row, oddsPct: runningOdds };
    });
}

export function pointRowsForDrawTable(hunt, residency = 'Resident') {
  if (String(residency || '').toLowerCase() !== 'nonresident' && allFirstChoiceApplicantsDraw(hunt)) return [];
  if (String(residency || '').toLowerCase() !== 'nonresident') {
    const modeledRows = residentModeledPointRowsForDisplay(hunt);
    if (modeledRows.length) return modeledRows;
  }
  const rec = projectedRecordForResidency(hunt, residency);
  const rawRows = Array.isArray(rec?.oddsByPoint2026) ? rec.oddsByPoint2026.slice() : [];
  let runningOdds = 0;
  return rawRows
    .map((row) => ({
      points: Number(row.points),
      applicants: Number(row.applicants ?? row.residentApplicants ?? row.totalApplicants ?? 0),
      drawn: Number(row.drawn ?? row.residentDrawn ?? row.totalDrawn ?? 0),
      oddsPct: Number(row.oddsPct ?? row.residentDrawPct ?? row.totalDrawPct),
      projected: row.projected2027Range?.label || row.range?.label || null,
      source: 'loaded-point-row'
    }))
    .filter((row) => Number.isFinite(row.points))
    .sort((a, b) => a.points - b.points)
    .map((row) => {
      if (Number.isFinite(row.oddsPct)) {
        runningOdds = Math.max(runningOdds, row.oddsPct);
        return { ...row, oddsPct: runningOdds };
      }
      return row;
    });
}

export function firstChoiceApplicantsForHunt(hunt) {
  const candidates = [
    hunt?.firstChoiceApplicants2026,
    hunt?.firstChoiceApplicants,
    hunt?.firstChoiceApplicants2025,
    hunt?.totalFirstChoiceApplicants,
  ];
  const found = candidates.find((value) => Number.isFinite(Number(value)) && Number(value) >= 0);
  return found === undefined ? null : Number(found);
}

export function tagsAuthorizedForHunt(hunt) {
  const candidates = [hunt?.tagsAuthorized2026, hunt?.tagsAuthorized, hunt?.tags];
  const found = candidates.find((value) => Number.isFinite(Number(value)) && Number(value) >= 0);
  return found === undefined ? null : Number(found);
}

export function allFirstChoiceApplicantsDraw(hunt) {
  // Website change (tests/helpers/app-changes.mjs): never "everyone drew" when the 2026 results show some did not.
  if (!hunt || hunt.isGeneral || hunt.notAllDrew2026) return false;
  const tags = tagsAuthorizedForHunt(hunt);
  const firstChoiceApps = firstChoiceApplicantsForHunt(hunt);
  return Number.isFinite(tags) && Number.isFinite(firstChoiceApps) && firstChoiceApps > 0 && tags >= firstChoiceApps;
}

export function firstChoiceAllDrawDetail(hunt) {
  const tags = tagsAuthorizedForHunt(hunt);
  const firstChoiceApps = firstChoiceApplicantsForHunt(hunt);
  const leftover = Number.isFinite(tags) && Number.isFinite(firstChoiceApps) ? Math.max(0, tags - firstChoiceApps) : null;
  const pieces = [];
  if (Number.isFinite(firstChoiceApps)) pieces.push(`${firstChoiceApps.toLocaleString()} first-choice apps`);
  if (Number.isFinite(tags)) pieces.push(`${tags.toLocaleString()} tags`);
  if (Number.isFinite(leftover)) pieces.push(`${leftover.toLocaleString()} est. leftover`);
  return pieces.length ? pieces.join(' / ') : 'all first-choice applicants drew';
}

export function randomOddsSummaryForHunt(hunt, residency = 'Resident') {
  if (!hunt || hunt.isGeneral) return { label: 'N/A', detail: '' };
  const lower = String(residency || '').toLowerCase();
  if (!lower.includes('non') && allFirstChoiceApplicantsDraw(hunt)) {
    return { label: '100%', detail: firstChoiceAllDrawDetail(hunt) };
  }
  const exact = lower.includes('non') ? hunt.nonresidentRandomOddsPctApprox : hunt.modeledRandomOddsPct;
  // 0% only because no one was left in the random pool is not a real 0% chance: use the 2026 result instead.
  const emptyPool = Number(exact) === 0 && Number(hunt.modeledRandomPoolApplicants) === 0;
  if (exact !== undefined && exact !== null && exact !== '' && Number.isFinite(Number(exact)) && !emptyPool) {
    const pool = hunt.modeledRandomPoolApplicants ? `${Number(hunt.modeledRandomPoolApplicants).toLocaleString()} pool apps` : '';
    const tags = hunt.modeledRandomTags ? `${hunt.modeledRandomTags} random tags` : '';
    return { label: formatPercent(exact), detail: [tags, pool].filter(Boolean).join(' / ') };
  }
  const overall = actual2026OverallOdds(hunt, residency);
  if (overall) return { label: overall.label, detail: 'overall random/no-point result' };
  return { label: 'N/A', detail: 'random pool not loaded' };
}

export function isPremiumHuntRecord(hunt) {
  const species = String(hunt?.species || '').toLowerCase();
  const weapon = String(hunt?.weaponType || '').toLowerCase();
  const code = String(hunt?.huntNumber || '').toLowerCase();
  return !!hunt?._isPremiumHunt || species.includes('premium') || weapon === 'premium' || code.includes('premium');
}

// First-choice applicants of a past drawing. Spring bear, sheep and goat hunts carry the 2026 count, all others 2025.
function pastFirstChoiceCount(hunt) {
  const only2026 = ['Spring Bear', 'Bighorn Sheep', 'Rocky Mountain Goat'].includes(hunt?.species);
  return Number(only2026 ? hunt?.firstChoiceApplicants2026 : hunt?.firstChoiceApplicants2025);
}

export function isSecondChoiceViable(hunt) {
  const status = String(hunt?.secondChoiceStatus || '').toLowerCase();
  if (status.includes('likely')) return true;
  const tags = Number(hunt?.tagsAuthorized2026);
  const first = pastFirstChoiceCount(hunt);
  return Number.isFinite(tags) && Number.isFinite(first) && tags > first;
}

export function secondChoiceChanceNumber(hunt) {
  if (!hunt) return null;
  if (!isSecondChoiceViable(hunt)) return 0;
  const tags = Number(hunt.tagsAuthorized2026);
  const first = pastFirstChoiceCount(hunt);
  const second = Number(hunt.secondChoiceApplicants2025);
  if (Number.isFinite(tags) && Number.isFinite(first) && Number.isFinite(second) && second > 0) {
    return Math.max(1, Math.min(100, Math.round(((tags - first) / second) * 100)));
  }
  return null;
}
// ---- states/or/plugins/nonResident/index.js
function nonResidentCapPercentForHunt(hunt) {
  const species = String(hunt?.species || '').toLowerCase();
  if (species.includes('pronghorn')) return 3;
  if (species.includes('deer') || species.includes('elk') || species.includes('bear')) return 5;
  if (species.includes('goat') || species.includes('sheep')) return 10;
  return 5;
}

function estimateNonResidentTagCap(hunt) {
  const explicit = Number(hunt?.nonResidentTags2027 ?? hunt?.nonResidentTags2026 ?? hunt?.nonresidentTags2026 ?? hunt?.nonResidentTagsAuthorized2026);
  if (Number.isFinite(explicit) && explicit >= 0) return explicit;
  const total = Number(hunt?.tagsAuthorized2027 ?? hunt?.tagsAuthorized2026 ?? hunt?.totalTags ?? hunt?.tags);
  if (!Number.isFinite(total) || total <= 0) return null;
  const cap = nonResidentCapPercentForHunt(hunt) / 100;
  return Math.max(0, Math.floor(total * cap));
}

function getNonResidentPointRow(hunt, points) {
  const rows = Array.isArray(hunt?.pointDrawRows) ? hunt.pointDrawRows : [];
  const p = Math.max(0, Number(points) || 0);
  return rows.find((row) => Number(row.points) === p) || null;
}

function formatPercentLabel(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n)) return 'N/A';
  if (n >= 99.95) return '100%';
  if (n <= 0) return '0%';
  if (n < 0.1) return `${n.toFixed(2)}%`;
  if (n < 1) return `${n.toFixed(1)}%`;
  return `${Math.round(n)}%`;
}

function nonResidentProjectedRowForPoint(hunt, points) {
  const p = Math.max(0, Number(points) || 0);
  const nr = hunt?.projected2027ByResidency?.Nonresident;
  const rows = Array.isArray(nr?.oddsByPoint2026) ? nr.oddsByPoint2026 : [];
  return rows.find((row) => Number(row.points) === p) || null;
}

function nonResidentOddsForPoint(hunt, points) {
  if (!hunt) return { label: 'N/A', detail: 'No hunt selected.' };
  if (hunt.isGeneral) return { label: 'GEN', detail: 'General tag. No controlled-draw odds needed.' };
  if (hunt.areaChangedFor2027 || (hunt.isNew && !hunt.projected2027ByResidency)) return { label: 'Unavailable', detail: hunt.drawNotes || 'New hunt. ODFW has no draw results for it yet.' };
  const p = Math.max(0, Number(points) || 0);
  const nrRecord = hunt?.projected2027ByResidency?.Nonresident;
  const projectedOverall = Array.isArray(nrRecord?.projected2027DrawOdds)
    ? nrRecord.projected2027DrawOdds.find((row) => row && (row.points === null || row.points === undefined) && row.source2026ActualOddsPct !== undefined && row.source2026ActualOddsPct !== null)
    : null;
  if ((nrRecord?.pointBased === false || String(hunt?.targetPointsLabel || '').toLowerCase() === 'random') && projectedOverall) {
    return { label: formatPercentLabel(projectedOverall.source2026ActualOddsPct), detail: `${formatPercentLabel(projectedOverall.source2026ActualOddsPct)} actual 2026 nonresident overall first-choice draw result.` };
  }
  const projectedRow = nonResidentProjectedRowForPoint(hunt, p);
  if (projectedRow) {
    const applicants = Number(projectedRow.applicants) || 0;
    const drawn = Number(projectedRow.drawn) || 0;
    const pct = Number(projectedRow.oddsPct);
    if (applicants <= 0) return { label: 'NO APPS', detail: `No nonresident first-choice applicants were listed at ${p} point${p === 1 ? '' : 's'} in the loaded 2026 results.` };
    return { label: formatPercentLabel(pct), detail: `${drawn} of ${applicants} nonresident applicant${applicants === 1 ? '' : 's'} drew at ${p} point${p === 1 ? '' : 's'} in the loaded 2026 results.` };
  }
  const nr = hunt?.projected2027ByResidency?.Nonresident;
  if (nr?.dataUnavailable) return { label: 'Unavailable', detail: 'No true nonresident 2026 point row was loaded for this hunt. Resident odds are not used as a substitute.' };
  const row = getNonResidentPointRow(hunt, p);
  const cap = estimateNonResidentTagCap(hunt);
  const capText = cap === null ? 'unknown nonresident cap' : `estimated nonresident cap: ${cap} tag${cap === 1 ? '' : 's'}`;
  if (row) {
    const applicants = Number(row.nonResidentApplicants) || 0;
    const drawn = Number(row.nonResidentDrawn) || 0;
    if (applicants <= 0) return { label: 'NO APPS', detail: `No nonresident first-choice applicants were listed at ${p} point${p === 1 ? '' : 's'}. ${capText}.` };
    const pct = Math.max(0, Math.min(100, (drawn / applicants) * 100));
    return { label: formatPercentLabel(pct), detail: `${drawn} of ${applicants} nonresident applicant${applicants === 1 ? '' : 's'} drew at ${p} point${p === 1 ? '' : 's'}. ${capText}.` };
  }
  return { label: 'Unavailable', detail: `No true nonresident point-row data was loaded at ${p} point${p === 1 ? '' : 's'}. Resident odds are not used as a substitute.` };
}

function oddsForResidency(hunt, points, residency, residentOddsFn) {
  return residency === 'Nonresident' ? nonResidentOddsForPoint(hunt, points) : residentOddsFn(hunt, points);
}

function nonResidentTargetPointsLabel(hunt) {
  if (!hunt || hunt.isGeneral) return 'GEN';
  const target = hunt?.projected2027ByResidency?.Nonresident?.targetPointLevel;
  if (target && Number.isFinite(Number(target.points))) return String(target.points);
  const rows = Array.isArray(hunt?.projected2027ByResidency?.Nonresident?.oddsByPoint2026) ? hunt.projected2027ByResidency.Nonresident.oddsByPoint2026 : [];
  const hit = rows
    .filter((row) => Number(row.applicants) > 0)
    .map((row) => ({ points: Number(row.points), applicants: Number(row.applicants), drawn: Number(row.drawn) || 0 }))
    .filter((row) => Number.isFinite(row.points) && row.applicants > 0)
    .sort((a, b) => a.points - b.points)
    .find((row) => row.drawn / row.applicants >= 0.90);
  return hit ? String(hit.points) : 'NR unavailable';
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
  secondChoicePct,
  appOdds,
  oddsTable,
  // The ported app functions the pages use directly (each takes the app record, HuntYear.details).
  appRules: Object.freeze({ planningOddsForResidency: (h, p, r) => planningOddsForResidency(withPublished2026(h), p, r), pointRowsForDrawTable: (h, r) => pointRowsForDrawTable(withPublished2026(h), r), targetPointsDisplay: (h, r) => targetPointsDisplay(withPublished2026(h), r), labelFor, randomOddsSummaryForHunt, secondChoiceChanceNumber, isSecondChoiceViable, nonResidentTargetPointsLabel, projectedRangeForPoint }),
});

export default adapter;
