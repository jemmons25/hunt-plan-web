/**
 * HuntPlan engine — New Mexico adapter (random draw, 3 choices, NO points).
 *
 * Pure ESM, no I/O. Implements the adapter interface from docs/ARCHITECTURE.md.
 *
 * New Mexico has NO preference point system (SPEC §15). This adapter never
 * reads, returns or projects points. Odds are computed per residency pool
 * from the applicants / successful / tags counts on the HuntYear records.
 * VERIFY THE RULE CONSTANTS AGAINST THE CURRENT-YEAR NMDGF RULES & INFO BOOKLET.
 */

import {
  computeOdds,
  classifyByOdds,
  isOpenTo,
  residencyOf,
  rankHunts,
  filterByGoals,
  targetIdsFor,
  randomProjectYears,
  isNum,
} from './common.js';

export const STATE = 'new-mexico';

/** New Mexico draw rules as understood by HuntPlan. Verify with NMDGF every year. */
export const NEW_MEXICO_RULES = Object.freeze({
  /** New Mexico has no preference/bonus points. */
  hasPoints: false,
  /** Hunt choices per species application. Verify with NMDGF. */
  maxChoices: 3,
  /**
   * Odds are computed per residency pool from published draw results only.
   * NM allocates licenses to separate resident / nonresident pools by
   * statute — HuntPlan does NOT apply any allocation percentage itself;
   * it uses the published per-residency applicant and success counts.
   */
  oddsByResidencyPool: true,
});

/** Historical odds in the hunter's residency pool. No points involved. */
export function drawOdds(hunt, hunter) {
  return computeOdds(hunt, residencyOf(hunter, STATE));
}

/** Classify by historical draw rate (common ODDS_THRESHOLDS); never "build". */
export function classify(hunt, hunter) {
  const residency = residencyOf(hunter, STATE);
  if (!residency || !isOpenTo(hunt, residency)) return 'unknown';
  return classifyByOdds(drawOdds(hunt, hunter).odds);
}

/** Best row of a classification: higher harvest success, then higher odds. */
function best(rows, cls, used) {
  const pick = rows.filter((r) => r.classification === cls && !used.has(r.huntId));
  pick.sort((a, b) => (b.hunt.harvestSuccess ?? -1) - (a.hunt.harvestSuccess ?? -1) || (b.odds ?? -1) - (a.odds ?? -1));
  return pick[0];
}

/**
 * Recommend a three-choice New Mexico application ordered long shot →
 * realistic: 1st = goal target or best long shot (quality hunt), 2nd =
 * stretch, 3rd = realistic. Empty slots are filled from the remaining ranked
 * hunts with usable data, keeping the long-shot → realistic order.
 */
export function recommend(hunts, hunter, goals = {}) {
  const residency = residencyOf(hunter, STATE);
  const notes = [
    'No Preference Point System: New Mexico is a random draw every year.',
    'Order choices from long shot (1st) to most realistic (3rd); later choices are only reached if earlier ones are not drawn.',
  ];
  if (!residency) return { choices: [], notes: [...notes, 'Set hunter residency to get recommendations.'] };

  const ranked = rankHunts(filterByGoals(hunts, goals).filter((h) => isOpenTo(h, residency)), hunter, adapter)
    .filter((r) => r.classification !== 'unknown');
  const targets = targetIdsFor(goals, STATE);
  const used = new Set();
  const slots = [];

  const target = ranked.find((r) => targets.has(r.huntId));
  const firstRow = target ?? best(ranked, 'long-shot', used) ?? best(ranked, 'stretch', used);
  if (firstRow) used.add(firstRow.huntId);
  const secondRow = best(ranked, 'stretch', used) ?? best(ranked, 'long-shot', used);
  if (secondRow) used.add(secondRow.huntId);
  const thirdRow = best(ranked, 'realistic', used) ?? best(ranked, 'stretch', used);
  if (thirdRow) used.add(thirdRow.huntId);
  for (const r of [firstRow, secondRow, thirdRow]) if (r) slots.push(r);

  // Keep long shot → realistic order (lowest odds first) for the non-target slots.
  const ordered = target ? [slots[0], ...slots.slice(1).sort((a, b) => a.odds - b.odds)] : slots.sort((a, b) => a.odds - b.odds);
  const roles = ['first', 'second', 'third'];
  const choices = ordered.slice(0, NEW_MEXICO_RULES.maxChoices).map((r, i) => ({
    huntId: r.huntId,
    role: roles[i],
    reason: `${i === 0 ? (target && r === target ? 'Your goal hunt' : 'Quality long shot') : i === 1 ? 'Middle choice' : 'Most realistic choice'} (${r.classification}). ${r.basis}`,
  }));

  const nLong = isNum(goals.longShots) ? Math.max(0, goals.longShots) : 0;
  ranked.filter((r) => r.classification === 'long-shot' && !used.has(r.huntId)).slice(0, nLong)
    .forEach((r) => choices.push({ huntId: r.huntId, role: 'long-shot', reason: `Additional long-shot option for another species application. ${r.basis}` }));

  if (!choices.length) notes.push('No hunts with usable data matched your goals — Data Coming Soon.');
  return { choices, notes };
}

/** Five-year projection: a "random" action every year, no points ever. */
export function projectYears(hunter, plan = {}, years = 5) {
  return randomProjectYears(adapter, hunter, plan, years);
}

/** The New Mexico adapter object (ARCHITECTURE adapter interface). */
export const adapter = Object.freeze({
  state: STATE,
  hasPoints: false,
  maxChoices: NEW_MEXICO_RULES.maxChoices,
  rules: NEW_MEXICO_RULES,
  drawOdds,
  classify,
  recommend,
  projectYears,
});

export default adapter;
