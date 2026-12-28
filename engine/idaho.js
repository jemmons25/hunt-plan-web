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
  isAgeEligible,
  youthNote,
  huntIdOf,
  speciesKey,
  residencyOf,
  rankHunts,
  filterByGoals,
  targetIdsFor,
  randomProjectYears,
  isNum,
  appResidency,
  appOddsLabelFromTable,
  engineOddsFromApp,
  hasAppRecord,
} from './common.js';

export const STATE = 'idaho';

/** Idaho draw rules as understood by HuntPlan. Verify with IDFG every year. */
export const IDAHO_RULES = Object.freeze({
  /** Idaho has no preference/bonus points. */
  hasPoints: false,
  /** Hunt choices HuntPlan offers per controlled-hunt application (first + second). Verify with IDFG — choice rules differ by species/period. */
  maxChoices: 2,
  /** Youth-only controlled hunts: hunters 9 to 17 may apply, and must be 10 to 17 during the hunt (IDFG Big Game 2026, p. 95). */
  youthAges: Object.freeze({ min: 9, max: 17 }),
});

const ONE_APPLICATION = new Set(['moose', 'bighorn sheep', 'mountain goat', 'grizzly bear']);
const detail = (hunt, key) => hunt?.[key] ?? hunt?.details?.[key];
const isOneApplication = (hunt) => ONE_APPLICATION.has(speciesKey(hunt?.species));
const isExempt = (hunt) => ['black bear', 'gray wolf', 'turkey'].includes(speciesKey(hunt?.species))
  || detail(hunt, 'isExtraTagHunt') === true || /unlimited/i.test(String(detail(hunt, 'tagsAuthorized2026') ?? ''));

/**
 * Whether one hunter may apply for both hunts in the same year. IDFG Big Game 2026 Seasons & Rules p. 109: "A person who
 * applied for a bighorn sheep, mountain goat, or moose controlled hunt may not apply for any other controlled hunt in the
 * same year in the first application period, except ... unlimited, extra deer, extra elk, extra pronghorn, black bear,
 * turkey, or a designated depredation hunt." (IDAPA 13.01.04.320.11.a adds gray wolf.)
 */
export function canApplyForBoth(a, b) {
  if (isOneApplication(a)) return isExempt(b);
  if (isOneApplication(b)) return isExempt(a);
  return true;
}

/** Historical odds in the hunter's residency pool. No points involved. */
export function drawOdds(hunt, hunter) {
  const residency = residencyOf(hunter, STATE);
  const app = appDrawOdds(hunt, residency);
  if (app) return app;
  return computeOdds(hunt, residency);
}

/** The app's odds for an app hunt record: states/id/src/pack/rules.js planningOddsForResidency (no points). */
export function appOdds(record, points, residency) {
  return planningOddsForResidency(record, 0, appResidency(residency));
}

/** Engine odds from the Idaho app rules (app record or the build's precomputed table), else null. Never points. */
export function appDrawOdds(hunt, residency) {
  if (!residency) return null;
  if (hasAppRecord(hunt)) return engineOddsFromApp(appOdds(hunt.details, 0, residency));
  if (hunt?.appOdds) {
    const label = appOddsLabelFromTable(hunt.appOdds, residency, 0);
    if (label === null) return null;
    return engineOddsFromApp({ label, detail: `IDFG ${hunt.year ?? ''} first drawing, first choice, ${appResidency(residency).toLowerCase()}s (Idaho HuntPlan app data). Open the hunt for IDFG's counts.` });
  }
  return null;
}

/** The app's odds label for both residencies (build-time table, paid). Idaho has no points: one row each. */
export function oddsTable(hunt) {
  if (!hunt?.details || hunt.details.huntNumber === undefined) return null; // build time: the full record
  const r = planningOddsForResidency(hunt.details, 0, 'Resident').label;
  const n = planningOddsForResidency(hunt.details, 0, 'Nonresident').label;
  const second = secondChoiceChanceNumber(hunt.details);
  return { maxPoints: 0, Resident: [r], Nonresident: [n], secondChoicePct: second === null ? null : second };
}

/** Classify by historical draw rate (common ODDS_THRESHOLDS); never "build". */
export function classify(hunt, hunter) {
  const residency = residencyOf(hunter, STATE);
  if (!residency || !isOpenTo(hunt, residency)) return 'unknown';
  return classifyByOdds(drawOdds(hunt, hunter).odds);
}

/** Chance (%) as a second choice (IDFG's printed percent, residents and nonresidents together), or null where none is loaded. */
export function secondChoicePct(hunt) {
  const v = hasAppRecord(hunt) ? secondChoiceChanceNumber(hunt.details) : hunt?.appOdds?.secondChoicePct;
  return isNum(v) ? v : null;
}
const SECOND_CHOICE_MIN_PCT = 50; // lowest second-choice chance suggested as a backup
const SURE_SECOND_PCT = 90; // from here a harder first choice costs almost nothing

/**
 * Recommend an Idaho application, balancing a high-odds hunt with long shots.
 *  - One application per species, with a first and a second choice. The second choice is drawn only from tags the first
 *    choices leave, so a hunt is a second choice only where IDFG's second-choice percent says so.
 *  - Default: first choice = best realistic (or stretch) hunt, or a long shot where the realistic one is nearly sure as a
 *    second choice; long shots of other species are listed separately (goals.longShots, default 1).
 *  - goals.preferLongShot: first choice = target/long-shot, second = realistic
 *    backup.
 *  - A goal target hunt is always placed as first choice.
 */
export function recommend(hunts, hunter, goals = {}) {
  const residency = residencyOf(hunter, STATE);
  const notes = [
    'No Preference Point System: Idaho controlled hunts are a random draw every year.',
    'Annual opportunity: each year is a fresh chance — nothing is lost by drawing and nothing builds by waiting.',
    'One application per species, with a first and a second choice. Check IDFG’s rules for each application period.',
  ];
  if (!residency) return { choices: [], notes: [...notes, 'Set hunter residency to get recommendations.'] };

  const targets = targetIdsFor(goals, STATE);
  const pool = filterByGoals(hunts, goals).filter((h) => isOpenTo(h, residency) && (targets.has(huntIdOf(h)) || isAgeEligible(h, hunter, IDAHO_RULES.youthAges)));
  notes.push(...youthNote(hunts, hunter, IDAHO_RULES.youthAges));
  const ranked = rankHunts(pool, hunter, adapter);
  const highOdds = ranked.filter((r) => r.classification === 'realistic' || r.classification === 'stretch');
  const longShots = ranked.filter((r) => r.classification === 'long-shot');
  const choices = [];
  const used = new Set();
  const picked = [];
  const fits = (r) => !used.has(r.huntId) && picked.every((h) => canApplyForBoth(h, r.hunt));
  const push = (row, role, reason) => {
    if (!row || used.has(row.huntId)) return;
    picked.push(row.hunt);
    choices.push({ huntId: row.huntId, role, reason });
    used.add(row.huntId);
  };

  const target = ranked.find((r) => targets.has(r.huntId));
  if (target) push(target, 'first', `Your goal hunt (${target.classification}). ${target.basis}`);
  if (goals.preferLongShot && !target) push(longShots[0], 'first', `Long-shot first choice by preference. ${longShots[0]?.basis ?? ''}`.trim());
  // Extra-tag, unlimited, bear, wolf and turkey hunts are applied for apart from the species' regular application.
  const sameApplication = (a, b) => speciesKey(a.species) === speciesKey(b.species) && !isExempt(a) && !isExempt(b);
  const asSecond = (r) => { const p = secondChoicePct(r.hunt); return p === null ? r.classification === 'realistic' : p >= SECOND_CHOICE_MIN_PCT; };
  const pushSecond = (row) => { const p = secondChoicePct(row.hunt); push(row, 'second', p === null ? `Higher-odds backup: ${row.basis}` : `Backup: ${p}% of second-choice applicants drew it (IDFG, residents and nonresidents together).`); };
  if (!choices.length) {
    const best = highOdds.find(fits);
    const harder = best && (secondChoicePct(best.hunt) ?? 0) >= SURE_SECOND_PCT ? longShots.find((r) => fits(r) && sameApplication(r.hunt, best.hunt)) : null;
    if (harder) {
      push(harder, 'first', `Long-shot first choice: your second choice is nearly sure, so trying costs little. ${harder.basis}`);
      pushSecond(best);
    } else push(best, 'first', `Best historical odds that fit your goals: ${best?.basis ?? ''}`);
  }
  if (choices.length === 1) {
    const backup = highOdds.find((r) => fits(r) && sameApplication(r.hunt, picked[0]) && asSecond(r));
    if (backup) pushSecond(backup);
  }

  const n = isNum(goals.longShots) ? Math.max(0, goals.longShots) : 1;
  for (let i = 0; i < n; i++) {
    const r = longShots.find((x) => fits(x) && !picked.some((h) => sameApplication(h, x.hunt)));
    if (!r) break;
    push(r, 'long-shot', `Long-shot application. ${r.basis}`);
  }
  if (ranked.some((r) => isOneApplication(r.hunt))) {
    notes.push('Applying for moose, bighorn sheep or mountain goat rules out most other Idaho controlled hunts that year, so this plan never mixes them. Unlimited, extra-tag and black bear hunts are still allowed (IDFG Big Game 2026, p. 109).');
  }

  if (!choices.length) notes.push('No hunts with usable data matched your goals — Data Coming Soon.');
  return { choices, notes };
}

/** Five-year projection: a "random" action every year, no points ever. */
export function projectYears(hunter, plan = {}, years = 5) {
  return randomProjectYears(adapter, hunter, plan, years);
}

// ===========================================================================
// Idaho HuntPlan app draw-odds rules — ported verbatim.
//
// Source (read-only app repo, branch multi-state): states/id/src/pack/rules.js
//   COMPUTED_LABEL, NO_POINTS_TEXT, SECOND_CHOICE_COMBINED, isNonresident, residencyKey, finiteNumber,
//   printedPercent, commas, plural, firstChoiceForResidency, firstChoiceSentence, workedOutNote, unlimitedNote,
//   tagsText, secondChoiceSentence, secondDrawingSentence, nonResidentGeneralDrawRows, choiceText, ordinal,
//   nonResidentGeneralOdds, agencyOddsSummary, projectedRecordForResidency, isRandomDrawHunt,
//   actual2026OverallOdds, planningOddsForResidency (its per-object cache is kept, below), planningOddsUncached,
//   randomOddsSummaryForHunt, targetPointsDisplay, isPremiumHuntRecord, secondChoiceChanceNumber,
//   isSecondChoiceViable
//
// Bodies are the app's code unchanged (copied by tooling). `hunt` is the app's hunt record (HuntYear.details).
// Idaho has no points: `points` is accepted and ignored, exactly as in the app.
// tests/engine.test.mjs compares these with the app's own file in a node:vm sandbox.
// ===========================================================================

export const COMPUTED_LABEL = "Worked out by HuntPlan from the agency's counts. Not published by Idaho Department of Fish and Game.";
export const NO_POINTS_TEXT = 'No points in Idaho (random draw)';
export const SECOND_CHOICE_COMBINED = 'residents and nonresidents combined';
function isNonresident(residency) {
  return String(residency || '').toLowerCase().includes('non');
}

function residencyKey(residency) {
  return isNonresident(residency) ? 'Nonresident' : 'Resident';
}

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function printedPercent(value) {
  const n = finiteNumber(value);
  return n === null ? 'N/A' : `${n}%`;
}

function commas(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function plural(n, one, many) {
  return `${commas(n)} ${Number(n) === 1 ? one : many}`;
}

export function firstChoiceForResidency(hunt, residency = 'Resident') {
  if (!hunt || hunt.isGeneral) return null;
  const printed = hunt.drawOddsPrintedPct2026;
  if (!printed || typeof printed !== 'object') return null;
  const key = residencyKey(residency);
  const nonres = key === 'Nonresident';
  const applicants = finiteNumber(nonres ? hunt.nonResidentFirstChoiceApplicants2026 : hunt.residentFirstChoiceApplicants2026);
  const drawn = finiteNumber(nonres ? hunt.nonResidentFirstChoiceDrawn2026 : hunt.residentFirstChoiceDrawn2026);
  if (applicants === null && drawn === null) return null;
  const printedPct = finiteNumber(printed[key]);
  const workedOut = finiteNumber(hunt.drawnPctWorkedOut2026?.[key]);
  return { residency: key, applicants, drawn, printedPct, workedOut };
}

function firstChoiceSentence(fc) {
  if (!fc) return '';
  const who = fc.residency === 'Nonresident' ? 'nonresidents' : 'residents';
  const base = `${who}: ${commas(fc.drawn ?? 0)} of ${plural(fc.applicants ?? 0, 'applicant', 'applicants')} drew`;
  const printed = fc.printedPct === null ? 'IDFG prints no percent (no applicants)' : `IDFG ${fc.printedPct}%`;
  return `${base} (${printed})`;
}

function workedOutNote(hunt) {
  const w = hunt?.drawnPctWorkedOut2026;
  if (!w) return '';
  const parts = [];
  if (finiteNumber(w.Resident) !== null) parts.push(`residents ${w.Resident}%`);
  if (finiteNumber(w.Nonresident) !== null) parts.push(`nonresidents ${w.Nonresident}%`);
  return parts.length ? `Secondary figure: ${parts.join(', ')}. ${COMPUTED_LABEL}` : '';
}

function unlimitedNote(hunt) {
  if (String(hunt?.tagsAuthorized2026 || '').toLowerCase() !== 'unlimited') return '';
  const issued = finiteNumber(hunt.tagsIssued2026);
  return issued === null ? 'Tags: Unlimited.' : `Tags: Unlimited (${commas(issued)} ${hunt.tagsIssued2026Label || 'tags issued in 2026'}).`;
}

function tagsText(hunt) {
  const unlimited = unlimitedNote(hunt);
  if (unlimited) return unlimited;
  const tags = finiteNumber(hunt?.tagsAuthorized2026);
  return tags === null ? '' : `${plural(tags, 'tag', 'tags')}.`;
}

function secondChoiceSentence(hunt) {
  const apps = finiteNumber(hunt?.secondChoiceApplicants2026);
  const drawn = finiteNumber(hunt?.secondChoiceDrawn2026);
  if (apps === null) return '';
  const pct = finiteNumber(hunt?.secondChoiceDrawOdds2026);
  return `Second choice (${hunt.secondChoiceLabel || SECOND_CHOICE_COMBINED}): ${commas(drawn ?? 0)} of ${plural(apps, 'applicant', 'applicants')} drew${pct === null ? '' : ` (IDFG ${pct}%)`}.`;
}

function secondDrawingSentence(hunt) {
  const d = hunt?.secondDrawing2026;
  if (!d) return '';
  const res = d.resident || {};
  const nr = d.nonResident || {};
  const pieces = [`${d.label || 'IDFG 2026 second drawing'}: ${plural(d.tagsAvailable ?? 0, 'tag', 'tags')} available`];
  pieces.push(`residents ${commas(res.drawn ?? 0)} of ${commas(res.applicants ?? 0)} drew${finiteNumber(res.drawOddsPrinted) === null ? '' : ` (IDFG ${res.drawOddsPrinted}%)`}`);
  pieces.push(`nonresidents ${commas(nr.drawn ?? 0)} of ${commas(nr.applicants ?? 0)} drew${finiteNumber(nr.drawOddsPrinted) === null ? '' : ` (IDFG ${nr.drawOddsPrinted}%)`}`);
  if (finiteNumber(d.secondChoiceApplicants) !== null) pieces.push(`second choice (${d.secondChoiceLabel || SECOND_CHOICE_COMBINED}) ${commas(d.secondChoiceDrawn ?? 0)} of ${commas(d.secondChoiceApplicants)} drew${finiteNumber(d.secondChoiceDrawOddsPrinted) === null ? '' : ` (IDFG ${d.secondChoiceDrawOddsPrinted}%)`}`);
  return pieces.join('; ') + '.';
}

export function nonResidentGeneralDrawRows(hunt) {
  const d = hunt?.nonResidentGeneralDraw2026;
  if (!d) return [];
  if (Array.isArray(d.byUnit)) return d.byUnit.map((row) => ({ where: `Unit ${row.unit}`, drawCode: row.drawCode, tags: row.tags, choices: row.choices || [] }));
  if (Array.isArray(d.choices)) return [{ where: hunt.elkZone ? `${hunt.elkZone} zone` : (hunt.huntName || 'Zone'), drawCode: d.drawCode, tags: d.tags, choices: d.choices }];
  return [];
}

function choiceText(choice) {
  const pct = finiteNumber(choice.drawOddsPrinted);
  return `${ordinal(choice.choice)} choice ${commas(choice.drawn ?? 0)} of ${commas(choice.applicants ?? 0)} drew (${pct === null ? 'IDFG printed no percent' : `IDFG ${pct}%`})`;
}

function ordinal(n) {
  return ({ 1: '1st', 2: '2nd', 3: '3rd' })[n] || `${n}th`;
}

function nonResidentGeneralOdds(hunt) {
  const d = hunt?.nonResidentGeneralDraw2026;
  if (!d) return null;
  if (d.noOddsReason) return { label: 'N/A', detail: `${d.noOddsReason}. ${d.agencyDetail || ''}`.trim() };
  const rows = nonResidentGeneralDrawRows(hunt);
  if (!rows.length) return null;
  const firsts = rows.map((row) => finiteNumber((row.choices.find((c) => Number(c.choice) === 1) || {}).drawOddsPrinted));
  const printed = firsts.filter((value) => value !== null);
  const same = printed.length === firsts.length && printed.every((value) => value === printed[0]);
  const label = !printed.length ? 'NO APPS' : (same ? printedPercent(printed[0]) : 'Varies by unit');
  const detail = `${d.label}. ` + rows.map((row) => `${row.where} (${row.drawCode}, ${plural(row.tags ?? 0, 'tag', 'tags')}): ${row.choices.map(choiceText).join('; ')}`).join('. ') + '.';
  return { label, detail };
}

export function agencyOddsSummary(hunt) {
  if (!hunt) return 'N/A';
  if (hunt.isGeneral) {
    const nr = nonResidentGeneralOdds(hunt);
    const resident = hunt.nonResidentGeneralDraw2026?.residentNote || 'General season tag: no drawing for residents.';
    return nr ? `${resident} Nonresidents: ${nr.detail}` : resident;
  }
  if (hunt.noOddsReason) return `${hunt.noOddsReason}. ${hunt.noOddsAgencyDetail || ''}`.trim();
  const res = firstChoiceForResidency(hunt, 'Resident');
  const nr = firstChoiceForResidency(hunt, 'Nonresident');
  const parts = [`IDFG 2026 first drawing, first choice. ${tagsText(hunt)}`.trim()];
  if (res) parts.push(firstChoiceSentence(res) + '.');
  if (nr) parts.push(firstChoiceSentence(nr) + '.');
  const second = secondChoiceSentence(hunt);
  if (second) parts.push(second);
  const drawing2 = secondDrawingSentence(hunt);
  if (drawing2) parts.push(drawing2);
  const worked = workedOutNote(hunt);
  if (worked) parts.push(worked);
  return parts.join(' ');
}

export function projectedRecordForResidency(hunt, residency = 'Resident') {
  const records = hunt?.projected2027ByResidency || null;
  if (!records) return null;
  return records[residencyKey(residency)] || null;
}

export function isRandomDrawHunt(hunt, residency = 'Resident') {
  if (!hunt) return false;
  // Nonresident general deer and elk tags are drawn at random (RULES.md section 5).
  if (hunt.isGeneral) return isNonresident(residency) && !!nonResidentGeneralOdds(hunt);
  return true;
}

export function actual2026OverallOdds(hunt, residency = 'Resident') {
  const odds = planningOddsForResidency(hunt, 0, residency);
  if (!odds || odds.label === 'N/A' || odds.label === 'GEN') return null;
  return { label: odds.label, detail: odds.detail };
}

function planningOddsUncached(hunt, residency) {
  if (!hunt) return { label: 'N/A', detail: 'No hunt selected.' };
  if (hunt.isGeneral) {
    if (isNonresident(residency)) {
      const nr = nonResidentGeneralOdds(hunt);
      if (nr) return nr;
    }
    return { label: 'GEN', detail: hunt.nonResidentGeneralDraw2026?.residentNote || 'General season tag. No controlled-hunt drawing.' };
  }
  if (hunt.noOddsReason) return { label: 'N/A', detail: `${hunt.noOddsReason}. ${hunt.noOddsAgencyDetail || ''}`.trim() };
  const fc = firstChoiceForResidency(hunt, residency);
  const who = isNonresident(residency) ? 'nonresident' : 'resident';
  if (!fc) return { label: 'N/A', detail: `IDFG's 2026 drawing odds have no ${who} line for this hunt.` };
  if (!fc.applicants) return { label: 'NO APPS', detail: `No ${who}s listed this hunt as first choice in IDFG's 2026 first drawing. ${unlimitedNote(hunt)}`.trim() };
  if (fc.printedPct === null) return { label: 'N/A', detail: `IDFG printed no ${who} percent for this hunt. ${firstChoiceSentence(fc)}.` };
  return { label: printedPercent(fc.printedPct), detail: `IDFG 2026 first drawing, first choice, ${firstChoiceSentence(fc)}. ${unlimitedNote(hunt)}`.trim() };
}

export function randomOddsSummaryForHunt(hunt, residency = 'Resident') {
  if (!hunt || (hunt.isGeneral && !isRandomDrawHunt(hunt, residency))) return { label: 'N/A', detail: '' };
  return planningOddsForResidency(hunt, 0, residency);
}

export function targetPointsDisplay(hunt, residency = 'Resident') {
  if (!hunt) return { label: 'Target', value: 'N/A' };
  if (hunt.isGeneral) return { label: 'Target', value: 'GEN' };
  return { label: 'Target', value: 'Random' };
}

export function isPremiumHuntRecord(hunt) {
  return !!hunt?._isPremiumHunt;
}

export function secondChoiceChanceNumber(hunt) {
  if (!hunt || hunt.isGeneral) return null;
  return finiteNumber(hunt.secondChoiceDrawOdds2026);
}

export function isSecondChoiceViable(hunt) {
  const drawn = finiteNumber(hunt?.secondChoiceDrawn2026);
  return !hunt?.isGeneral && drawn !== null && drawn > 0;
}
// Idaho odds depend only on the hunt and residency (no points); the app keeps each hunt object's result
// (states/id/src/pack/rules.js planningOddsForResidency). Returned objects are copies.
const ODDS_CACHE = { Resident: new WeakMap(), Nonresident: new WeakMap() };
export function planningOddsForResidency(hunt, points, residency = 'Resident') {
  if (!hunt || typeof hunt !== 'object') return { label: 'N/A', detail: 'No hunt selected.' };
  const cache = ODDS_CACHE[isNonresident(residency) ? 'Nonresident' : 'Resident'];
  let result = cache.get(hunt);
  if (!result) { result = planningOddsUncached(hunt, residency); cache.set(hunt, result); }
  return { ...result };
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
  appOdds,
  oddsTable,
  secondChoicePct,
  // The ported app functions the pages use directly (each takes the app record, HuntYear.details).
  appRules: Object.freeze({ planningOddsForResidency, agencyOddsSummary, targetPointsDisplay, randomOddsSummaryForHunt, secondChoiceChanceNumber, isSecondChoiceViable }),
});

export default adapter;
