// Idaho state pack functions the website's tools use, copied verbatim from the app repo
// (jemmons25/ORHUNTPLAN, branch multi-state; Idaho pack).
// Sources: states/id/src/pack/rules.js, states/id/src/pack/species.js, states/id/src/pack/identity.js, states/id/src/pack/units.js, states/id/src/pack/maps.js.
// The app functions already ported in engine/idaho.js are imported from there (same text, checked by tests).
// `HUNTS` is the app's hunt list (data/hunts.json records = the website's HuntYear.details); functions that read it
// are built by createIdahoPack(HUNTS). Everything else is a pure function of its arguments.
// tests/tools.test.mjs compares every declaration here with the app source and runs the app's own files in a
// node:vm sandbox against these copies. Do not edit by hand: re-copy from the app when its rules change.
/* eslint-disable */
import { formatChance, formatPercent, getSelectedHunterObjects, pointValue } from './app-format.js';
import { NO_POINTS_TEXT, SECOND_CHOICE_COMBINED, agencyOddsSummary, isRandomDrawHunt, isSecondChoiceViable, planningOddsForResidency, printedPercent, randomOddsSummaryForHunt, secondChoiceChanceNumber, targetPointsDisplay } from '../idaho.js';

// ---- states/id/src/pack/data.js
const SHOWN_SPECIES = new Set(['Elk', 'Deer', 'White-tailed Deer', 'Pronghorn', 'Moose', 'Bighorn Sheep', 'Mountain Goat', 'Black Bear']);

function withCoreWeaponWords(hunt) {
  const printed = String(hunt.weaponType || '');
  if (!/any weapon/i.test(printed)) return hunt;
  return { ...hunt, weaponTypePrinted: printed, weaponType: printed.replace(/Any Weapon/g, 'Any Weapon (any legal weapon)') };
}

function withLandText(hunt) {
  const land = hunt.idfgLandByManager;
  if (!land || !land.usable || !Array.isArray(land.managers) || !land.managers.length) {
    return { ...hunt, publicLandText: 'Not published by IDFG' + (land && land.note ? ` (${land.note})` : '') };
  }
  const figures = land.managers.map((m) => `${m.manager} ${m.printed}`).join(', ');
  return { ...hunt, publicLandText: `IDFG publishes no public-land percent. Land by managing agency, ${land.scope} (IDFG Hunt Planner): ${figures}` };
}

// ---- states/id/src/pack/identity.js
export const APP_NAME = 'ID HuntPlan';

export const STATE_NAME = 'Idaho';

export const AGENCY = 'IDFG';

// ---- states/id/src/pack/species.js
export const SPECIES = ['Elk', 'Deer', 'White-tailed Deer', 'Pronghorn', 'Moose', 'Bighorn Sheep', 'Mountain Goat', 'Black Bear'];

export const WEAPONS = ['All', 'Rifle', 'Archery', 'Muzzleloader', 'Short Range Weapons', 'General'];

export const BAG_FILTERS_BY_SPECIES = {
  Elk: ['All'],
  Deer: ['All'],
  'White-tailed Deer': ['All'],
  Pronghorn: ['All', 'Buck', 'Doe / Antlerless'],
  Moose: ['All'],
  'Bighorn Sheep': ['All'],
  'Mountain Goat': ['All'],
  'Black Bear': ['All']
};

export const AI_SPECIES_PLAN_OPTIONS = ['Elk', 'Deer', 'White-tailed Deer', 'Pronghorn', 'Black Bear'];

export const POINT_KEYS = {
  Elk: 'elk',
  Deer: 'deer',
  'White-tailed Deer': 'whiteTailedDeer',
  Pronghorn: 'pronghorn',
  Moose: 'moose',
  'Bighorn Sheep': 'bighornSheep',
  'Mountain Goat': 'mountainGoat',
  'Black Bear': 'blackBear'
};

export const POINT_KEY_TO_SPECIES = {
  elk: 'Elk',
  deer: 'Deer',
  whiteTailedDeer: 'White-tailed Deer',
  pronghorn: 'Pronghorn',
  moose: 'Moose',
  bighornSheep: 'Bighorn Sheep',
  mountainGoat: 'Mountain Goat',
  blackBear: 'Black Bear'
};

export const RANDOM_DRAW_SPECIES = ['Elk', 'Deer', 'White-tailed Deer', 'Pronghorn', 'Moose', 'Bighorn Sheep', 'Mountain Goat', 'Black Bear'];

export function makeHunter(index) {
  return {
    id: String(Date.now()) + '-' + index + '-' + Math.random().toString(16).slice(2),
    name: `Hunter ${index}`,
    selected: index === 1,
    odfwHunterId: '',
    youthHunter: false,
    age: '',
    mentorPoints: '',
    weaponPreferences: ['Rifle', 'Archery', 'Muzzleloader'],
    demandTagUsed: {},
    points: { elk: '', deer: '', whiteTailedDeer: '', pronghorn: '', moose: '', bighornSheep: '', mountainGoat: '', blackBear: '' }
  };
}

// ---- states/id/src/pack/rules.js
export const NOT_USED_NO_POINTS = 'Not used in Idaho: no points';

export const SEED_NOT_AVAILABLE = 'Not available in Idaho: IDFG publishes no draw seed and no applicant random numbers.';

export function waitingPeriodText(hunt) {
  const species = String(hunt?.species || '');
  const bag = String(hunt?.bagLimit || '').toLowerCase();
  if (species === 'Moose') return 'Drawn: 2-year wait before applying for moose again. Lifetime: one antlered and one antlerless moose.';
  if (species === 'Bighorn Sheep') return 'Drawn: 2-year wait before applying for bighorn sheep again. Lifetime: one Rocky Mountain and one California bighorn.';
  if (species === 'Mountain Goat') return 'Drawn: 2-year wait before applying for mountain goat again. Anyone who has killed a mountain goat since 1977 can never apply again.';
  if (species === 'Pronghorn') return 'Drawn in the first drawing: no pronghorn controlled hunt application the next year.';
  if ((species === 'Deer' || species === 'Elk') && /antlered/.test(bag) && !/antlerless|either|any /.test(bag)) {
    return `Drawn in the first drawing: no antlered-only ${species.toLowerCase()} controlled hunt application the next year.`;
  }
  return 'No waiting period printed for this kind of hunt.';
}

export function isOneSpeciesShutOutSpecies(species) {
  return species === 'Moose' || species === 'Bighorn Sheep' || species === 'Mountain Goat';
}

export const ONE_SPECIES_SHUT_OUT_TEXT = 'Moose, bighorn sheep and mountain goat: you may apply for only one of the three, and that application rules out every other controlled hunt that year except unlimited hunts, controlled black bear and gray wolf hunts, and depredation or Extra deer, elk or pronghorn hunts (IDAPA 13.01.04 320.11.a).';

export const STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD = 90;

export const SECOND_CHOICE_MIN_DRAW_CHANCE = 30;

export function partyAverage(hunters, species, year = '2026') {
  return 0;
}

export function basePartyAverage(hunters, species) {
  return 0;
}

export function usablePointsForHunterSpecies(hunter, species, currentYear = 2026, planYear = '2026') {
  return { base: 0, mentor: 0, total: 0 };
}

export function effectivePointsForHunt(hunt, hunters, selectedNames, planYear, currentYear = 2026) {
  return 0;
}

export function effectivePointsForHuntWithMentorFlag(hunt, hunters, selectedNames, planYear, currentYear = 2026, useMentorPoints = false) {
  return 0;
}

export function mentorUseDecisionForDraw(hunt, hunters, selectedNames, planYear, currentYear = 2026, threshold = 90) {
  const chance = drawChanceNumber(hunt, 0);
  return { shouldUse: false, mentorUsedNames: [], withMentor: 0, withoutMentor: 0, chanceWith: chance, chanceWithout: chance };
}

export function youthPreferencePointTagNotes(hunt, hunters, selectedNames) {
  const selected = getSelectedHunterObjects(hunters, selectedNames).filter((h) => h.youthHunter);
  if (!selected.length) return 'N/A';
  return 'Idaho has no youth point or first-time tag program. Youth-only controlled hunts are for ages 9 to 17 at application (10 by the hunt).';
}

export function getPointCreepValue(hunt) {
  return null;
}

export function getCurrentDrawLevel(hunt) {
  return null;
}

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function commas(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function plural(n, one, many) {
  return `${commas(n)} ${Number(n) === 1 ? one : many}`;
}

function secondChoiceSentence(hunt) {
  const apps = finiteNumber(hunt?.secondChoiceApplicants2026);
  const drawn = finiteNumber(hunt?.secondChoiceDrawn2026);
  if (apps === null) return '';
  const pct = finiteNumber(hunt?.secondChoiceDrawOdds2026);
  return `Second choice (${hunt.secondChoiceLabel || SECOND_CHOICE_COMBINED}): ${commas(drawn ?? 0)} of ${plural(apps, 'applicant', 'applicants')} drew${pct === null ? '' : ` (IDFG ${pct}%)`}.`;
}

export function drawChanceLabelForHunt(hunt, points, residency = 'Resident') {
  return planningOddsForResidency(hunt, points, residency).label;
}

export function drawChanceNumber(hunt, points) {
  const result = planningOddsForResidency(hunt, points, 'Resident');
  if (!result || !result.label) return null;
  if (result.label === 'GEN') return 100;
  const n = Number(String(result.label).replace('%', ''));
  return Number.isFinite(n) ? n : null;
}

export function strategyRandomChanceNumber(hunt, residency = 'Resident') {
  const n = Number(String(randomOddsSummaryForHunt(hunt, residency)?.label || '').replace('%', ''));
  return Number.isFinite(n) ? n : null;
}

export function targetPointDisplayFromProjection(hunt, residency = 'Resident') {
  return null;
}

export function secondChoiceSummaryText(hunt) {
  if (!hunt) return 'N/A';
  const sentence = secondChoiceSentence(hunt);
  return sentence || 'IDFG printed no second-choice line for this hunt.';
}

export function secondChoiceOutlookLabel(hunt) {
  if (!hunt) return 'N/A';
  if (hunt.isGeneral) return 'General season tag';
  const chance = secondChoiceChanceNumber(hunt);
  if (chance === null) return 'No second-choice line from IDFG';
  return `Second Choice ${printedPercent(chance)} (${SECOND_CHOICE_COMBINED})`;
}

export function secondChoiceOutlookDetail(hunt) {
  if (!hunt) return 'N/A';
  return agencyOddsSummary(hunt);
}

export function combinedDrawChanceLabel(firstChoice, secondChoice, firstPoints) {
  // IDFG publishes no combined chance, and the second-choice pass is not independent of the first, so the app
  // does not multiply the two. It shows both IDFG figures instead.
  const first = firstChoice ? drawChanceNumber(firstChoice, 0) : null;
  const second = secondChoice ? secondChoiceChanceNumber(secondChoice) : null;
  if (first === null && second === null) return 'N/A';
  return `1st ${first === null ? 'N/A' : printedPercent(first)} · 2nd ${second === null ? 'N/A' : printedPercent(second)} (not combined: IDFG publishes no combined figure)`;
}

export function formatSeedNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 'N/A';
  return commas(Math.round(number));
}

export function formatSeedPercent(value, decimals = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 'N/A';
  if (number > 0 && number < 0.01) return '<0.01%';
  return `${number.toFixed(decimals)}%`;
}

export function calculateSeedResult(hunt, options = {}) {
  if (!hunt) return null;
  const tags = finiteNumber(hunt.tagsAuthorized2026);
  const applicants = finiteNumber(hunt.firstChoiceApplicants2026);
  return { hunt, totalTags: tags, applicants, randomTags: null, pointTags: null, applicantNote: `${SEED_NOT_AVAILABLE} ${agencyOddsSummary(hunt)}`, incomplete: true };
}

export function calculateTargetDrawYear(hunt, hunters, target, currentYear) {
  const selected = getSelectedHunterObjects(hunters, target?.selectedHunters);
  const hunterAges = selected.map((h) => h.youthHunter ? (h.name || 'Youth hunter') + ': age ' + (h.age || 'N/A') : (h.name || 'Hunter') + ': adult').join('; ');
  return {
    effectivePoints: 0,
    currentDrawLevel: NOT_USED_NO_POINTS,
    pointCreep: NOT_USED_NO_POINTS,
    netGain: 'N/A',
    estimatedDrawYear: NOT_USED_NO_POINTS,
    yearsToDraw: 'N/A',
    targetYearPoints: 'N/A',
    hunterAges,
    youthNotes: waitingPeriodText(hunt),
    status: NOT_USED_NO_POINTS
  };
}

export function estimateDrawForHuntWithPoints(hunt, points, currentYear = 2026) {
  if (hunt?.isGeneral) return { estimatedDrawYear: 'Now', yearsToDraw: 0, pointCreep: 0, currentDrawLevel: 'GEN' };
  return { estimatedDrawYear: NOT_USED_NO_POINTS, yearsToDraw: 'N/A', pointCreep: NOT_USED_NO_POINTS, currentDrawLevel: NOT_USED_NO_POINTS };
}

export function strategyMilestoneForHunt(hunt, points, residency = 'Resident') {
  if (!hunt) return { phase: 'No first-choice target', summary: 'Choose a target hunt first.', randomLabel: 'N/A', preferenceLabel: 'N/A', crossoverLabel: 'N/A', targetLabel: 'N/A' };
  if (hunt.isGeneral && !isRandomDrawHunt(hunt, residency)) return { phase: 'General season', summary: 'General season tag: no drawing for residents.', randomLabel: 'N/A', preferenceLabel: 'GEN', crossoverLabel: 'N/A', targetLabel: 'N/A' };
  const odds = planningOddsForResidency(hunt, 0, residency);
  const wait = hunt.isGeneral ? '' : ` Waiting period: ${waitingPeriodText(hunt)}`;
  const shutOut = isOneSpeciesShutOutSpecies(hunt.species) ? ` ${ONE_SPECIES_SHUT_OUT_TEXT}` : '';
  return {
    phase: 'Random draw (no points)',
    summary: `${NO_POINTS_TEXT}. Applying in past years does not change the odds. ${odds.detail}${wait}${shutOut}`.trim(),
    randomLabel: odds.label,
    preferenceLabel: NOT_USED_NO_POINTS,
    crossoverLabel: NOT_USED_NO_POINTS,
    targetLabel: 'Random'
  };
}

export function advancePlanYear(hunters, resetNames, pointKey, mentorUsedNames = []) {
  return hunters.map((hunter) => {
    const nextAge = hunter._ageVirtual !== undefined && Number.isFinite(Number(hunter._ageVirtual)) ? Number(hunter._ageVirtual) + 1 : hunter._ageVirtual;
    return { ...hunter, _ageVirtual: nextAge, points: { ...(hunter.points || {}) } };
  });
}

export function isBigThreeElkHunt(hunt) {
  return false;
}

// ---- states/id/src/pack/units.js
export function plannerHuntPlainDescription(hunt) {
  const text = String(hunt?.boundaryDescription || hunt?.officialDescriptionPreview || '').trim();
  return text || 'Check the IDFG hunt map, land ownership and weapon rules before applying.';
}

export function terrainStyleForHunt(hunt) {
  return 'Not published by IDFG';
}

export function huntAccessDescription(hunt) {
  return plannerHuntPlainDescription(hunt);
}

// ---- states/id/src/pack/maps.js
export function unitNumberFromLegacyHuntNumber(value) {
  return null;
}

/** The pack object the tools' core (engine/tools/core.js) reads: every name above, with HUNTS bound. */
export function createIdahoPack(huntsPayload) {
// ---- states/id/src/pack/data.js (the app's hunt list, made from data/hunts.json exactly as the app makes it)
const HUNTS = huntsPayload.hunts.filter((hunt) => SHOWN_SPECIES.has(hunt.species)).map(withCoreWeaponWords).map(withLandText);

// ---- states/id/src/pack/rules.js
function findHuntForSeedCalculator(code) {
  const normalized = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized) return null;
  return HUNTS.find((hunt) => String(hunt?.huntNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === normalized) || null;
}

// ---- states/id/src/pack/maps.js
function getCanonicalHunt(hunt) {
  if (!hunt) return null;
  const found = HUNTS.find((item) => String(item.huntNumber) === String(hunt.huntNumber));
  return found ? { ...hunt, ...found } : hunt;
}

return { HUNTS, formatChance, formatPercent, getSelectedHunterObjects, pointValue, SHOWN_SPECIES, withCoreWeaponWords, withLandText, APP_NAME, STATE_NAME, AGENCY, SPECIES, WEAPONS, BAG_FILTERS_BY_SPECIES, AI_SPECIES_PLAN_OPTIONS, POINT_KEYS, POINT_KEY_TO_SPECIES, RANDOM_DRAW_SPECIES, makeHunter, NOT_USED_NO_POINTS, SEED_NOT_AVAILABLE, waitingPeriodText, isOneSpeciesShutOutSpecies, ONE_SPECIES_SHUT_OUT_TEXT, STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD, SECOND_CHOICE_MIN_DRAW_CHANCE, partyAverage, basePartyAverage, usablePointsForHunterSpecies, effectivePointsForHunt, effectivePointsForHuntWithMentorFlag, mentorUseDecisionForDraw, youthPreferencePointTagNotes, getPointCreepValue, getCurrentDrawLevel, finiteNumber, commas, plural, secondChoiceSentence, drawChanceLabelForHunt, drawChanceNumber, strategyRandomChanceNumber, targetPointDisplayFromProjection, secondChoiceSummaryText, secondChoiceOutlookLabel, secondChoiceOutlookDetail, combinedDrawChanceLabel, findHuntForSeedCalculator, formatSeedNumber, formatSeedPercent, calculateSeedResult, calculateTargetDrawYear, estimateDrawForHuntWithPoints, strategyMilestoneForHunt, advancePlanYear, isBigThreeElkHunt, plannerHuntPlainDescription, terrainStyleForHunt, huntAccessDescription, getCanonicalHunt, unitNumberFromLegacyHuntNumber, NO_POINTS_TEXT, SECOND_CHOICE_COMBINED, agencyOddsSummary, isRandomDrawHunt, isSecondChoiceViable, planningOddsForResidency, printedPercent, randomOddsSummaryForHunt, secondChoiceChanceNumber, targetPointsDisplay };
}
