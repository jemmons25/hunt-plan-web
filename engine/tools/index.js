/**
 * HuntPlan planning tools — the app's Tools screens as pure functions (no I/O, no DOM).
 *
 * Each tool below composes the app's own functions exactly the way the app's screen does:
 *   drawOdds          app/App.js renderToolDetail(), activeToolKey === 'drawOdds'  (First / Second / Combined Draw Odds)
 *   seed              app/App.js renderSeedCalculator()                              (Seed Calculator)
 *   targetHunt        app/App.js renderTargetHunts()                                 (Target Hunts + Better Path Options)
 *   overlapPressure   app/App.js RelatedHuntsList()                                  (Overlapping hunt pressure)
 *   secondChoiceSearch app/App.js renderSecondChoiceHunts()                          (Second Choice Hunts)
 *   myHuntPlan        app/App.js renderAiHuntPlanner() → buildAiPlanRows()           (My Hunt Plan advisor)
 * The functions they call are verbatim copies: engine/tools/core.js (App.js), engine/tools/<state>-pack.js
 * (the state pack's rules.js, species.js, identity.js, units.js, maps.js) and engine/oregon.js / engine/idaho.js.
 *
 * `records` is the state's data/hunts.json list: HuntYear.details of every hunt (the full, paid app record, or the
 * tool record from engine/tools/fields.js), in the app's order, including lines the app hides; the pack's data.js
 * line turns it into the app's HUNTS (Idaho drops mountain lion and gray wolf and rewrites weapon/land words).
 *
 * Residency (CLAUDE.md: residents and nonresidents each use the agency's own table, never derived):
 *   The app's draw-odds tool and My Hunt Plan call drawChanceNumber(hunt, points), which reads the RESIDENT table.
 *   For a resident the website calls exactly that. For a nonresident it reads the app's own nonresident table
 *   (planningOddsForResidency(hunt, points, 'Nonresident'), states/or/plugins/nonResident) with the same
 *   label → number rule as drawChanceNumber; it never shows resident figures as a nonresident's chance. Tools whose
 *   app model is resident-only (Target Hunts years-to-draw, My Hunt Plan, the Seed Calculator's point-pool rows)
 *   say so for nonresidents instead of showing resident numbers.
 * Idaho has no points: the points-only tools (Seed Calculator, Target Hunts years-to-draw) return the Idaho app's
 * own "not available" wording (states/id/src/pack/rules.js SEED_NOT_AVAILABLE, NOT_USED_NO_POINTS).
 */

import { createCore } from './core.js';
import { createOregonPack } from './oregon-pack.js';
import { createIdahoPack } from './idaho-pack.js';
import { isRandomDrawHunt, withPublished2026 } from '../oregon.js';
import { latestSeasonYear, overlapDays, seasonDays, seasonWindows } from './seasons.js';

/** Tools the website offers (keys are URL slugs under /tools/). `app` names the app screen it is ported from. */
export const TOOLS = Object.freeze([
  {
    key: 'draw-odds', appKey: 'drawOdds', app: 'Tools > Draw Odds Tools > First / Second / Combined Draw Odds',
    title: 'First / Second / Combined Draw Odds',
    summary: 'Your first-choice draw chance, whether the hunt is a real second-choice backup, and the combined chance of drawing a hunt that year.',
    states: ['oregon', 'idaho'], pointsOnly: false,
  },
  {
    key: 'seed-calculator', appKey: 'seed', app: 'Tools > Draw Odds Tools > Seed Calculator',
    title: 'Seed Calculator',
    summary: 'Type a hunt code, the points you applied with and, after the draw, the seed and your application number. Shows the point-pool, random-pool and second-choice leftover estimates.',
    states: ['oregon'], pointsOnly: true,
  },
  {
    key: 'target-hunts', appKey: 'targetHunts', app: 'Strategy > Target Hunts',
    title: 'Target Hunts: Years to Draw',
    summary: 'For a long-term hunt: the current draw level, point creep, net gain per year, the estimated draw year, and better-path options.',
    states: ['oregon'], pointsOnly: true,
  },
  {
    key: 'overlap-pressure', appKey: 'overlapPressure', app: 'Hunt detail > View Description > Overlapping hunt pressure',
    title: 'Overlapping Hunt Pressure',
    summary: 'Other hunts whose seasons overlap a hunt in the same area or unit, and how many extra tags that puts in the field.',
    states: ['oregon', 'idaho'], pointsOnly: false,
  },
  {
    key: 'second-choice', appKey: 'secondChoice', app: 'Strategy > Second Choice Hunts',
    title: 'Second Choice Search',
    summary: 'Hunts that had tags left after every first-choice applicant was drawn, ranked by second-choice odds. Second choice never burns points.',
    states: ['oregon', 'idaho'], pointsOnly: false,
  },
  {
    key: 'my-hunt-plan', appKey: 'myHuntPlan', app: 'Plan > My Hunt Plan',
    title: 'My Hunt Plan Advisor',
    summary: 'A 5- or 10-year plan for your party: five first-choice options per year and species, a second-choice backup, point resets and the reason for each pick.',
    states: ['oregon', 'idaho'], pointsOnly: false,
  },
]);

const PACKS = { oregon: createOregonPack, idaho: createIdahoPack };

/** States the tools support. */
export const TOOL_STATE_SLUGS = Object.freeze(Object.keys(PACKS));

/** The tool entry for a key, or null. */
export const toolByKey = (key) => TOOLS.find((t) => t.key === key) || null;

/** True when the tool applies to the state (points-only tools do not apply where there are no points). */
export const toolAppliesTo = (tool, slug) => !!tool && tool.states.includes(slug);

const isNon = (residency) => String(residency || '').toLowerCase().includes('non');
const R = (residency) => (isNon(residency) ? 'Nonresident' : 'Resident');

/**
 * Build the tools for one state from its app hunt records. Returns null for a state without a ported pack.
 * Heavy: the core binds every hunt; build once per state and reuse.
 */
export function createTools(slug, records) {
  const make = PACKS[slug];
  if (!make) return null;
  // The pack builds the app's HUNTS from the records with the app's own data.js line (Idaho: shown species only,
  // the core's weapon words and land text), so the tools see exactly the list the app sees.
  // Oregon records carry ODFW's published 2026 results in place of the app's 2025 model (engine/oregon.js).
  const list = Array.isArray(records) ? records.filter((r) => r && typeof r === 'object') : [];
  const pack = make({ hunts: slug === 'oregon' ? list.map(withPublished2026) : list });
  const HUNTS = pack.HUNTS;
  const core = createCore(pack, HUNTS);
  const hasPoints = slug !== 'idaho';
  const { formatChance, formatPercent } = pack;

  /**
   * First-choice chance (number 0..100 or null) for the residency. Resident: the app's drawChanceNumber.
   * Nonresident: the same label → number rule (rules.js drawChanceNumber) on the app's nonresident table.
   */
  function firstChoiceChance(hunt, points, residency) {
    if (!isNon(residency)) return pack.drawChanceNumber(hunt, points);
    const result = pack.planningOddsForResidency(hunt, hasPoints ? points : 0, 'Nonresident');
    if (!result || !result.label) return null;
    if (result.label === 'GEN') return 100;
    const n = Number(String(result.label).replace('%', ''));
    return Number.isFinite(n) ? n : null;
  }

  /**
   * App/App.js combinedDrawChanceText's math and wording with the first-choice chance for the residency
   * (for residents this is exactly combinedDrawChanceText; tests check it).
   */
  function combinedText(firstHunt, secondHunt, points, residency) {
    const firstChance = firstHunt ? Number(firstChoiceChance(firstHunt, points, residency)) : 0;
    const secondChance = secondHunt && pack.isSecondChoiceViable(secondHunt) ? Number(pack.secondChoiceChanceNumber(secondHunt)) : 0;
    if (!Number.isFinite(firstChance) && !Number.isFinite(secondChance)) return 'N/A';
    const safeFirst = Number.isFinite(firstChance) ? Math.max(0, Math.min(100, firstChance)) : 0;
    const safeSecond = Number.isFinite(secondChance) ? Math.max(0, Math.min(100, secondChance)) : 0;
    const combined = 100 * (1 - ((1 - safeFirst / 100) * (1 - safeSecond / 100)));
    return `${formatChance(combined)} total chance to draw a hunt (${formatChance(safeFirst)} first choice + ${formatChance(safeSecond)} second choice backup)`;
  }

  const selectedNamesOf = (hunters) => (hunters || []).filter((h) => h.selected).map((h) => h.name || 'Unnamed Hunter');

  /** renderToolDetail 'drawOdds': First / Second / Combined Draw Odds. */
  function drawOdds({ code, hunters = [], year = '2027', residency = 'Resident' } = {}) {
    const oddsHunt = pack.findHuntForSeedCalculator(code);
    if (!oddsHunt) return { found: false, code: String(code || '') };
    const displaySpecies = oddsHunt.species;
    const selectedNames = selectedNamesOf(hunters);
    const oddsPoints = pack.effectivePointsForHunt(oddsHunt, hunters, selectedNames, year, year);
    const res = R(residency);
    const first = firstChoiceChance(oddsHunt, oddsPoints, res);
    const secondText = pack.isSecondChoiceViable(oddsHunt) ? formatChance(pack.secondChoiceChanceNumber(oddsHunt)) : 'Not a true second-choice leftover';
    const combined = res === 'Resident'
      ? core.combinedDrawChanceText(oddsHunt.huntNumber, oddsHunt.huntNumber, displaySpecies, hunters, selectedNames, year, year, false)
      // combinedDrawChanceText reads the party points without mentor points (useMentorPoints = false), as here.
      : combinedText(oddsHunt, oddsHunt, pack.effectivePointsForHuntWithMentorFlag(oddsHunt, hunters, selectedNames, year, year, false), res);
    return {
      found: true,
      hunt: oddsHunt,
      residency: res,
      points: oddsPoints,
      firstChance: first,
      firstText: formatChance(first),
      firstLabel: pack.planningOddsForResidency(oddsHunt, oddsPoints, res),
      path: pack.strategyMilestoneForHunt(oddsHunt, oddsPoints, res),
      secondText,
      secondSummary: pack.secondChoiceSummaryText(oddsHunt),
      secondOutlook: pack.secondChoiceOutlookLabel(oddsHunt),
      secondOutlookDetail: pack.secondChoiceOutlookDetail(oddsHunt),
      combinedText: combined,
      plainNote: core.plainEnglishDrawNote(oddsHunt, oddsPoints, res),
      hunterPoints: pack.getSelectedHunterObjects(hunters, selectedNames).map((h) => core.formatHunterPointsLine(h, displaySpecies, year, year)),
    };
  }

  /** renderSeedCalculator. Inputs are the app's text fields (strings). */
  function seed({ code, pointsAppliedWith = '', seedNumber = '', applicationNumber = '', distanceAbove = '' } = {}) {
    const seedHunt = pack.findHuntForSeedCalculator(code);
    const options = { pointsAppliedWith, seedNumber, applicationNumber, distanceAbove };
    if (!seedHunt || !hasPoints) return { found: !!seedHunt, hunt: seedHunt, result: pack.calculateSeedResult(seedHunt, options), available: hasPoints };
    // Same year for every figure: the published 2026 point rows. The two pools share the hunt's tags, never more: a
    // modeled random pool that does not fit is dropped and the app's own rule (tags left after the point pool) applies.
    const rows = Object.values(seedHunt.modeledDrawOddsByPoint || {}).filter((r) => r.residentApplicants > 0 && r.source);
    const input = rows.length ? { ...seedHunt, pointDrawRows: rows.map((r) => ({ points: r.points, residentApplicants: r.residentApplicants, residentDrawn: r.preferenceDrawn })) } : { ...seedHunt };
    if (rows.length && Number.isFinite(seedHunt.firstChoiceApplicants2026)) { delete input.firstChoiceApplicants2025; delete input.modeledRandomPoolApplicants; }
    const first = pack.calculateSeedResult(input, options);
    if (first.pointTags + first.randomTags > first.totalTags) { delete input.modeledRandomTags; delete input.modeledPreferenceTags; }
    const result = pack.calculateSeedResult(input, options);
    result.hunt = seedHunt;
    // Bighorn sheep and Rocky Mountain goat: every tag is drawn at random, so there is no point pool.
    if (isRandomDrawHunt(seedHunt)) {
      result.allRandom = true;
      result.pointTags = 0;
      result.randomTags = result.totalTags;
      result.incomplete = !result.totalTags || !result.applicants;
      result.preference = null;
      if (!result.incomplete) {
        result.randomPool = result.allFirstChoiceDraw ? null : pack.seedPoolStats(result.totalTags, result.applicants, result.distanceAbove);
        result.simplePool = pack.seedPoolStats(result.totalTags, result.applicants, result.distanceAbove);
      }
    }
    return { found: true, hunt: seedHunt, result, available: hasPoints };
  }

  /** renderTargetHunts for one target: { huntNumber, selectedHunters } (a target as markAsTargetHunt saves it). */
  function targetHunt({ target, hunters = [], year = '2027' } = {}) {
    if (!target) return null;
    const hunt = pack.getCanonicalHunt(target);
    if (!hunt || !hunt.huntNumber || !pack.findHuntForSeedCalculator(hunt.huntNumber)) return { found: false };
    const calc = pack.calculateTargetDrawYear(hunt, hunters, target, year);
    if (hasPoints && calc.status === 'N/A') calc.status = isRandomDrawHunt(hunt) ? 'Every tag is drawn at random. Points are not used.' : 'No point level where about 90% or more drew, so no draw year is worked out.';
    const better = hasPoints ? core.findBetterPathOptions(hunt, hunters, target, year) : [];
    return {
      found: true,
      hunt,
      calc,
      chanceLabel: pack.drawChanceLabelForHunt(hunt, calc.effectivePoints),
      drawHistory: core.getDrawHistoryText(hunt),
      better,
    };
  }

  /**
   * The app's area and unit matching (core.getOverlapPressureHunts) with real calendar days. The app counts every month as
   * 31 days and reads a season with gaps as one long season. The matching runs on hunts that all share one date; the days come from
   * engine/tools/seasons.js.
   */
  let matcher = null;
  const byNumber = new Map(HUNTS.map((h) => [String(h.huntNumber), h]));
  const seasonYear = latestSeasonYear(HUNTS.map((h) => h.seasonDatesText));
  function overlappingHunts(hunt) {
    const sameDate = (h) => ({ ...h, seasonDatesText: 'Aug. 1 - Aug. 2' });
    matcher ||= createCore(pack, HUNTS.map(sameDate));
    const mine = seasonWindows(hunt.seasonDatesText, seasonYear);
    const start = (h) => seasonWindows(h.seasonDatesText, seasonYear)[0]?.[0] ?? Infinity;
    const tags = (h) => core.tagsValue(core.currentTags(h));
    return matcher.getOverlapPressureHunts(sameDate(hunt))
      .map((row) => {
        const other = byNumber.get(String(row.hunt.huntNumber));
        return { ...row, hunt: other, overlapDays: overlapDays(mine, seasonWindows(other.seasonDatesText, seasonYear)), overlapOfThisHunt: seasonDays(mine) };
      })
      .filter((row) => row.overlapDays > 0)
      .sort((a, b) => b.overlapDays - a.overlapDays || tags(b.hunt) - tags(a.hunt) || start(a.hunt) - start(b.hunt)
        || String(a.hunt.huntNumber).localeCompare(String(b.hunt.huntNumber), undefined, { numeric: true }));
  }

  /** RelatedHuntsList: overlapping hunt pressure for one hunt. Preview fields use the residency's own tables. */
  function overlapPressure({ code, residency = 'Resident' } = {}) {
    const hunt = pack.findHuntForSeedCalculator(code);
    if (!hunt) return { found: false };
    const related = overlappingHunts(hunt);
    const res = R(residency);
    const visibleRows = related.slice(0, 12);
    return {
      found: true,
      hunt,
      rows: related,
      visibleRows,
      hiddenCount: Math.max(0, related.length - visibleRows.length),
      totalTags: related.reduce((sum, row) => sum + core.tagsValue(core.currentTags(row.hunt)), 0),
      preview: (row) => ({
        target: pack.targetPointsDisplay(row.hunt, res),
        random: pack.randomOddsSummaryForHunt(row.hunt, res),
        secondChoice: pack.secondChoiceSummaryText(row.hunt),
      }),
    };
  }

  /** renderSecondChoiceHunts: viable second-choice hunts for a species (the app's filter and sort, first 100). */
  function secondChoiceSearch({ species, weapon = ['All'], query = '', hunters = [] } = {}) {
    const displaySpecies = species;
    const secondChoiceWeapon = weapon;
    const queryText = String(query || '').trim().toLowerCase();
    const queryCompact = core.normalizeSearchCode(queryText);
    const rows = HUNTS
      .filter((hunt) => hunt.species === displaySpecies)
      // The app's App.js passes hunt.weaponType here, which matches no hunt once a weapon is picked; the hunt itself
      // is what weaponMatches reads.
      .filter((hunt) => core.weaponMatches(hunt, secondChoiceWeapon))
      .filter((hunt) => pack.isSecondChoiceViable(hunt))
      .filter((hunt) => !core.isAiExcludedHunt(hunt, hunters.filter((h) => h.selected)))
      .filter((hunt) => {
        if (!queryText && !queryCompact) return true;
        const haystack = [hunt.huntNumber, hunt.unitName, hunt.huntArea, hunt.huntName, hunt.travelManagementArea, hunt.tmaAreaNames]
          .filter(Boolean).join(' ').toLowerCase();
        return haystack.includes(queryText) || (queryCompact && core.normalizeSearchCode(haystack).includes(queryCompact));
      })
      .sort((a, b) => pack.secondChoiceChanceNumber(b) - pack.secondChoiceChanceNumber(a) || String(a.huntNumber).localeCompare(String(b.huntNumber), undefined, { numeric: true }))
      .slice(0, 100);
    return rows.map((hunt) => ({ hunt, chance: pack.secondChoiceChanceNumber(hunt), chanceText: formatChance(pack.secondChoiceChanceNumber(hunt)), weapon: core.displayWeaponType(hunt.weaponType) }));
  }

  /**
   * renderAiHuntPlanner: the app's aiPrefs and buildAiPlanRows call. `answers` are the screen's multi-select
   * answers (arrays; empty = all, as selectedAiOptions does). Resident tables only, as the app.
   */
  function myHuntPlan({
    hunters = [], planLength = '5 years', year = '2027', weapon = ['All'], bagFilter = ['All'], answers = {},
    weights = {}, refreshOffsets = {}, yearHunterSelections = {}, lockedStrategyYears = {}, rejectedHuntKeys = {},
    targetHunts = [], includeYouthHunts = false, aiSpecies = 'Elk',
  } = {}) {
    const pick = (group, options) => {
      const current = Array.isArray(answers[group]) ? answers[group].filter((item) => options.includes(item)) : [];
      return current.length ? current : options;
    };
    const aiPrefs = {
      pointStrategy: pick('pointStrategy', core.AI_POINT_STRATEGIES),
      groupStyle: pick('groupStyle', core.AI_GROUP_STYLES),
      huntStyle: pick('huntStyle', core.AI_HUNT_STYLES),
      locationStyle: pick('locationStyle', core.AI_LOCATION_STYLES),
      season: pick('seasonStyle', core.AI_SEASON_STYLES),
      certainty: 'Conservative 90%+',
      bagFilter,
      strategy: pick('strategy', core.AI_STRATEGIES),
      hunterType: pick('hunterType', core.AI_HUNTER_TYPES),
      includedSpecies: pick('includedSpecies', pack.AI_SPECIES_PLAN_OPTIONS),
      coordinateSpecies: true,
      maxControlledHuntsPerYear: 1,
      refreshOffsets,
      yearHunterSelections,
      weights: { drawOdds: 7, pointUse: 6, groupStrategy: 5, huntStyle: 5, seasonPref: 5, ...weights }, // App.js aiSliderWeights defaults
      lockedApplications: [],
      lockedStrategyYears,
      rejectedHuntKeys,
    };
    const aiRows = core.buildAiPlanRows({ hunters, targetHunts, planLength, strategy: pick('strategy', core.AI_STRATEGIES)[0], selectedSpecies: aiSpecies, selectedWeapon: weapon, currentYear: year, prefs: aiPrefs });
    const visibleAiRows = includeYouthHunts ? aiRows : aiRows.map((row) => ({ ...row, firstChoice: row.firstChoice?.isYouth ? null : row.firstChoice, secondChoice: row.secondChoice?.isYouth ? null : row.secondChoice }));
    return { rows: visibleAiRows, prefs: aiPrefs, premiumConflict: core.premiumConflictText(visibleAiRows), years: core.PLAN_YEARS.slice(0, planLength === '10 years' ? 10 : 5) };
  }

  /** The "Current Application Selection" block of a My Hunt Plan row (renderAiHuntPlanner). */
  function planSelection({ row, entry = {}, hunters = [], year = '2027' }) {
    const selectedFirstHunt = entry.firstChoice && entry.firstChoice !== 'POINT ONLY' ? core.lookupHuntByCode(entry.firstChoice, row.species) : row.firstChoice;
    const selectedSecondHunt = entry.secondChoice ? core.lookupHuntByCode(entry.secondChoice, row.species) : row.secondChoice;
    const selectedNamesForRow = entry.selectedHunters?.length ? entry.selectedHunters : (row.selectedHunterNames || String(row.huntersAssigned || '').split(',').map((name) => name.trim()).filter(Boolean));
    const points = selectedFirstHunt ? pack.effectivePointsForHunt(selectedFirstHunt, hunters, selectedNamesForRow, row.year, year) : 0;
    return {
      first: selectedFirstHunt,
      second: selectedSecondHunt,
      selectedNames: selectedNamesForRow,
      firstChanceText: selectedFirstHunt ? formatChance(pack.drawChanceNumber(selectedFirstHunt, points)) : 'Build points',
      secondChanceText: selectedSecondHunt ? formatChance(pack.secondChoiceChanceNumber(selectedSecondHunt)) : null,
      combined: pack.combinedDrawChanceLabel(selectedFirstHunt, selectedSecondHunt, points),
      hunterPoints: pack.getSelectedHunterObjects(hunters, selectedNamesForRow).map((hunter) => core.formatHunterPointsLine(hunter, row.species, year, row.year)),
    };
  }

  return {
    slug, hasPoints, pack, core, HUNTS, formatChance, formatPercent,
    firstChoiceChance, combinedText,
    drawOdds, seed, targetHunt, overlapPressure, secondChoiceSearch, myHuntPlan, planSelection,
    findHunt: (code) => pack.findHuntForSeedCalculator(code),
    makeHunter: (i) => pack.makeHunter(i),
  };
}
