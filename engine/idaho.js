/**
 * HuntPlan engine — Idaho adapter (random controlled-hunt draw, NO points).
 *
 * Pure ESM, no I/O. Implements the adapter interface from docs/ARCHITECTURE.md.
 *
 * Idaho has NO preference point system (SPEC §14). This adapter never reads,
 * returns or projects points. Odds come only from the tags / applicants /
 * successful counts on the HuntYear records passed in.
 * VERIFY THE RULE CONSTANTS AGAINST THE CURRENT-YEAR IDFG REGULATIONS.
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

export const STATE = 'idaho';

/** Idaho draw rules as understood by HuntPlan. Verify with IDFG every year. */
export const IDAHO_RULES = Object.freeze({
  /** Idaho has no preference/bonus points. */
  hasPoints: false,
  /** Hunt choices HuntPlan offers per controlled-hunt application (first + second). Verify with IDFG — choice rules differ by species/period. */
  maxChoices: 2,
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

/**
 * Recommend an Idaho application, balancing a high-odds hunt with long shots.
 *  - Default: first choice = best realistic (or stretch) hunt; long-shot
 *    alternatives listed separately (goals.longShots, default 1).
 *  - goals.preferLongShot: first choice = target/long-shot, second = realistic
 *    backup.
 *  - A goal target hunt is always placed as first choice.
 */
export function recommend(hunts, hunter, goals = {}) {
  const residency = residencyOf(hunter, STATE);
  const notes = [
    'No Preference Point System: Idaho controlled hunts are a random draw every year.',
    'Annual opportunity: each year is a fresh chance — nothing is lost by drawing and nothing builds by waiting.',
    'Check IDFG rules for how many controlled hunts you may apply for per species and period.',
  ];
  if (!residency) return { choices: [], notes: [...notes, 'Set hunter residency to get recommendations.'] };

  const ranked = rankHunts(filterByGoals(hunts, goals).filter((h) => isOpenTo(h, residency)), hunter, adapter);
  const targets = targetIdsFor(goals, STATE);
  const highOdds = ranked.filter((r) => r.classification === 'realistic' || r.classification === 'stretch');
  const longShots = ranked.filter((r) => r.classification === 'long-shot');
  const choices = [];
  const used = new Set();
  const push = (row, role, reason) => {
    if (!row || used.has(row.huntId)) return;
    choices.push({ huntId: row.huntId, role, reason });
    used.add(row.huntId);
  };

  const target = ranked.find((r) => targets.has(r.huntId));
  if (target) push(target, 'first', `Your goal hunt (${target.classification}). ${target.basis}`);
  if (goals.preferLongShot && !target) push(longShots[0], 'first', `Long-shot first choice by preference. ${longShots[0]?.basis ?? ''}`.trim());
  const firstTaken = choices.length > 0;
  const backup = highOdds.find((r) => !used.has(r.huntId));
  push(backup, firstTaken ? 'second' : 'first', `${firstTaken ? 'Higher-odds backup' : 'Best historical odds that fit your goals'}: ${backup?.basis ?? ''}`);

  const n = isNum(goals.longShots) ? Math.max(0, goals.longShots) : 1;
  longShots.filter((r) => !used.has(r.huntId)).slice(0, n)
    .forEach((r) => push(r, 'long-shot', `Long-shot alternative (e.g. another species or a future year). ${r.basis}`));

  if (!choices.length) notes.push('No hunts with usable data matched your goals — Data Coming Soon.');
  return { choices, notes };
}

/** Five-year projection: a "random" action every year, no points ever. */
export function projectYears(hunter, plan = {}, years = 5) {
  return randomProjectYears(adapter, hunter, plan, years);
}

/** The Idaho adapter object (ARCHITECTURE adapter interface). */
export const adapter = Object.freeze({
  state: STATE,
  hasPoints: false,
  maxChoices: IDAHO_RULES.maxChoices,
  rules: IDAHO_RULES,
  drawOdds,
  classify,
  recommend,
  projectYears,
});

export default adapter;
