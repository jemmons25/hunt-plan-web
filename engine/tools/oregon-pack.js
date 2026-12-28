// Oregon state pack functions the website's tools use, copied verbatim from the app repo
// (jemmons25/ORHUNTPLAN, branch multi-state; OR HuntPlan 2.1.5 build 159).
// Sources: states/or/src/pack/rules.js, states/or/src/pack/species.js, states/or/src/pack/identity.js, states/or/src/pack/units.js, states/or/src/pack/maps.js.
// The app functions already ported in engine/oregon.js are imported from there (same text, checked by tests).
// `HUNTS` is the app's hunt list (data/hunts.json records = the website's HuntYear.details); functions that read it
// are built by createOregonPack(HUNTS). Everything else is a pure function of its arguments.
// tests/tools.test.mjs compares every declaration here with the app source and runs the app's own files in a
// node:vm sandbox against these copies. Do not edit by hand: re-copy from the app when its rules change
// (and leave SEED_APPLICANT_ESTIMATES empty). Four youth lines differ on purpose, listed in tests/helpers/app-changes.mjs.
/* eslint-disable */
import { formatChance, formatPercent, getSelectedHunterObjects, pointValue } from './app-format.js';
import { STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD, drawOddsForPoint, firstChoiceApplicantsForHunt, isRandomDrawHunt, isSecondChoiceViable, planningOddsForResidency, pointRowsForDrawTable, preferencePoolStartPointsForHunt, randomOddsSummaryForHunt, secondChoiceChanceNumber, tagsAuthorizedForHunt, targetPointDisplayFromProjection, targetPointsDisplay } from '../oregon.js';

// ---- states/or/src/pack/identity.js
export const APP_NAME = 'OR HuntPlan';

export const STATE_NAME = 'Oregon';

export const AGENCY = 'ODFW';

// ---- states/or/src/pack/species.js
export const SPECIES = ['Buck Deer', 'Elk', 'Pronghorn', 'Antlerless Deer', 'Spring Bear', 'Bighorn Sheep', 'Rocky Mountain Goat'];

export const WEAPONS = ['All', 'Rifle', 'Archery', 'Muzzleloader', 'General'];

export const BAG_FILTERS_BY_SPECIES = {
  'Buck Deer': ['All', 'Buck Deer', 'One Deer'],
  Elk: ['All', 'Bull Elk', 'Spike Elk', 'Antlerless Elk'],
  Pronghorn: ['All', 'Buck', 'Doe / Antlerless'],
  'Antlerless Deer': ['All', 'Antlerless Deer', 'One Deer'],
  'Spring Bear': ['All', 'Bear'],
  'Bighorn Sheep': ['All', 'Ram', 'Ewe'],
  'Rocky Mountain Goat': ['All', 'Goat']
};

export const AI_SPECIES_PLAN_OPTIONS = SPECIES.filter((sp) => !['Bighorn Sheep', 'Rocky Mountain Goat'].includes(sp));

export const POINT_KEYS = {
  'Buck Deer': 'buckDeer',
  Elk: 'elk',
  Pronghorn: 'pronghorn',
  'Antlerless Deer': 'antlerlessDeer',
  'Spring Bear': 'springBear',
  'Bighorn Sheep': 'bighornSheep',
  'Rocky Mountain Goat': 'rockyMountainGoat'
};

export const POINT_KEY_TO_SPECIES = {
  buckDeer: 'Buck Deer',
  elk: 'Elk',
  pronghorn: 'Pronghorn',
  antlerlessDeer: 'Antlerless Deer',
  springBear: 'Spring Bear',
  bighornSheep: 'Bighorn Sheep',
  rockyMountainGoat: 'Rocky Mountain Goat'
};

export const RANDOM_DRAW_SPECIES = ['Bighorn Sheep', 'Rocky Mountain Goat'];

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
    demandTagUsed: { buckDeer: false, elk: false, antlerlessDeer: false },
    points: { buckDeer: '', elk: '', pronghorn: '', antlerlessDeer: '', springBear: '', bighornSheep: '', rockyMountainGoat: '' }
  };
}

// ---- states/or/src/pack/rules.js
export const POINT_CREEP_DEFAULTS = { normal: 0.04, better: 0.085, premium: 0.13, big3: 0.17 };

export const BIG_THREE_ELK_NAMES = ['WENAHA', 'MT EMILY', 'MOUNT EMILY', 'WALLA WALLA', 'WALLAWALLA'];

export const SECOND_CHOICE_MIN_DRAW_CHANCE = 30;

export function pointBumpForYear(year) {
  const n = Number(year);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, n - 2027);
}

export function roundedPartyAverage(points) {
  const whole = Math.floor(points);
  const decimal = points - whole;
  return decimal > 0.5 ? whole + 1 : whole;
}

export function partyAverage(hunters, species, year = '2026') {
  const key = POINT_KEYS[species];
  const selected = hunters.filter((h) => h.selected);
  if (!selected.length) return 0;
  const yearBump = pointBumpForYear(year);
  const avg = selected.reduce((sum, h) => sum + pointValue(h.points?.[key]) + yearBump, 0) / selected.length;
  return roundedPartyAverage(avg);
}

export function basePartyAverage(hunters, species) {
  const key = POINT_KEYS[species];
  const selected = hunters.filter((h) => h.selected);
  if (!selected.length) return 0;
  const avg = selected.reduce((sum, h) => sum + pointValue(h.points?.[key]), 0) / selected.length;
  return roundedPartyAverage(avg);
}

export function secondChoiceSummaryText(hunt) {
  if (!hunt) return 'N/A';
  const chance = secondChoiceChanceNumber(hunt);
  if (!Number.isFinite(Number(chance)) || Number(chance) <= 0) return 'No true 2nd-choice backup';
  const first = Number(hunt.firstChoiceApplicants2025);
  const second = Number(hunt.secondChoiceApplicants2025);
  const tags = Number(hunt.tagsAuthorized2026);
  if (Number.isFinite(tags) && Number.isFinite(first) && Number.isFinite(second) && second > 0) {
    return `${formatChance(chance)} based on ${Math.max(0, tags - first).toLocaleString()} possible leftover tags vs ${second.toLocaleString()} second-choice apps`;
  }
  return formatChance(chance);
}

export function secondChoiceOutlookLabel(hunt) {
  const chance = secondChoiceChanceNumber(hunt);
  if (!Number.isFinite(Number(chance)) || Number(chance) <= 0) return hunt?.secondChoiceStatus || 'No second-choice leftover expected';
  if (isSecondChoiceViable(hunt)) return `Second Choice ${formatChance(chance)}`;
  return hunt?.secondChoiceStatus || 'No second-choice leftover expected';
}

export function secondChoiceOutlookDetail(hunt) {
  if (!hunt) return 'N/A';
  const tags = tagsAuthorizedForHunt(hunt);
  const first = firstChoiceApplicantsForHunt(hunt);
  const second = Number(hunt.secondChoiceApplicants2025);
  const leftover = Number.isFinite(tags) && Number.isFinite(first) ? Math.max(0, tags - first) : null;
  if (Number.isFinite(leftover) && leftover > 0 && Number.isFinite(second) && second > 0) {
    return `${leftover.toLocaleString()} estimated tags remain after first-choice applicants. Those leftover tags are available to second-choice applicants by random number; points do not apply to second choice.`;
  }
  return hunt.secondChoiceNotes || 'Second choice only applies if tags remain after all first-choice applicants are processed.';
}

// The one place this file differs from the app on purpose: the app holds a hand-made applicant and point estimate for
// TC101 here. The website shows no estimates and this file is public, so the list is empty (tests/tools.test.mjs).
export const SEED_APPLICANT_ESTIMATES = {};

export const SEED_NUMBER_MAX = 10000000;

export function normalizeHuntCodeForSeed(value) {
  return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function numericSeedValue(value) {
  if (value === undefined || value === null) return null;
  const cleaned = String(value).replace(/,/g, '').trim();
  if (!cleaned || cleaned.toUpperCase() === 'N/A') return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

export function seedApplicantInfo(hunt) {
  const code = normalizeHuntCodeForSeed(hunt?.huntNumber);
  const direct = numericSeedValue(hunt?.firstChoiceApplicants2025);
  if (direct && direct > 0) return { applicants: direct, note: 'Uses loaded 2025 first-choice applicant count.' };
  const estimate = SEED_APPLICANT_ESTIMATES[code];
  if (estimate?.applicants) return estimate;
  const modeled = numericSeedValue(hunt?.modeledRandomPoolApplicants);
  if (modeled && modeled > 0) return { applicants: modeled, note: 'Uses modeled random-pool applicant estimate from loaded draw data.' };
  const last = numericSeedValue(hunt?.firstChoiceApplicants2026);
  if (last && last > 0) return { applicants: last, note: 'Uses loaded 2026 first-choice applicant count.' };
  return { applicants: null, note: 'No first-choice applicant count is loaded for this hunt yet.' };
}

export function seedSecondChoiceApplicants(hunt) {
  const direct = numericSeedValue(hunt?.secondChoiceApplicants2025);
  if (direct && direct > 0) return direct;
  return null;
}

export function seedPointRows(hunt) {
  if (!Array.isArray(hunt?.pointDrawRows)) return [];
  return hunt.pointDrawRows
    .map((row) => ({
      points: Number(row.points),
      applicants: numericSeedValue(row.residentApplicants ?? row.totalApplicants),
      drawn: numericSeedValue(row.residentDrawn ?? row.totalDrawn)
    }))
    .filter((row) => Number.isFinite(row.points) && Number.isFinite(row.applicants) && row.applicants > 0)
    .sort((a, b) => b.points - a.points);
}

export function formatSeedNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 'N/A';
  return Math.round(number).toLocaleString();
}

export function formatSeedPercent(value, decimals = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 'N/A';
  if (number > 0 && number < 0.01) return '<0.01%';
  return `${number.toFixed(decimals)}%`;
}

export function binomialCdfAtMost(n, p, k) {
  if (!Number.isFinite(n) || !Number.isFinite(p) || !Number.isFinite(k) || n < 0 || k < 0) return null;
  if (p <= 0) return 1;
  if (p >= 1) return k >= n ? 1 : 0;
  const maxK = Math.min(Math.floor(k), Math.floor(n));
  let logTerm = n * Math.log(1 - p);
  let sum = Math.exp(logTerm);
  for (let i = 1; i <= maxK; i += 1) {
    logTerm += Math.log((n - i + 1) / i) + Math.log(p / (1 - p));
    sum += Math.exp(logTerm);
  }
  return Math.max(0, Math.min(1, sum));
}

export function seedDistanceAbove(seedNumberInput, applicationNumberInput) {
  const seed = numericSeedValue(seedNumberInput);
  const app = numericSeedValue(applicationNumberInput);
  if (seed === null || app === null) return null;
  const cleanSeed = ((Math.round(seed) % SEED_NUMBER_MAX) + SEED_NUMBER_MAX) % SEED_NUMBER_MAX;
  const cleanApp = ((Math.round(app) % SEED_NUMBER_MAX) + SEED_NUMBER_MAX) % SEED_NUMBER_MAX;
  return cleanApp >= cleanSeed ? cleanApp - cleanSeed : (SEED_NUMBER_MAX - cleanSeed) + cleanApp;
}

export function seedPoolStats(tagsAvailable, applicants, distanceAbove) {
  const tags = numericSeedValue(tagsAvailable);
  const apps = numericSeedValue(applicants);
  if (!tags || !apps || tags <= 0 || apps <= 0) return null;
  const averageSpacing = SEED_NUMBER_MAX / apps;
  const cutoffAboveSeed = tags * averageSpacing;
  const baseOdds = Math.min(100, (tags / apps) * 100);
  let positionEstimate = null;
  let conditionalChance = null;
  let distanceStatus = '';
  if (distanceAbove !== null && distanceAbove !== undefined && Number.isFinite(Number(distanceAbove))) {
    const d = Math.max(0, Number(distanceAbove));
    positionEstimate = d / averageSpacing;
    const p = Math.max(0, Math.min(1, d / SEED_NUMBER_MAX));
    const cdf = binomialCdfAtMost(apps - 1, p, tags - 1);
    conditionalChance = cdf === null ? null : cdf * 100;
    distanceStatus = d <= cutoffAboveSeed
      ? 'Inside the average-spacing cutoff.'
      : 'Past the average-spacing cutoff, but random spacing can still leave a chance.';
  }
  return { tags, applicants: apps, averageSpacing, cutoffAboveSeed, baseOdds, positionEstimate, conditionalChance, distanceStatus };
}

export function calculateSeedResult(hunt, options = {}) {
  if (!hunt) return null;
  const totalTags = numericSeedValue(hunt.tagsAuthorized2026 || hunt.tagsAuthorized || hunt.tags);
  const applicantInfo = seedApplicantInfo(hunt);
  const applicants = applicantInfo.applicants;
  const userPoints = numericSeedValue(options.pointsAppliedWith);
  const distanceAbove = seedDistanceAbove(options.seedNumber, options.applicationNumber);
  const fallbackDistance = numericSeedValue(options.distanceAbove);
  const resolvedDistance = distanceAbove !== null ? distanceAbove : fallbackDistance;
  const loadedPointTags = numericSeedValue(hunt?.modeledPreferenceTags);
  const loadedRandomTags = numericSeedValue(hunt?.modeledRandomTags);
  const pointTags = loadedPointTags || (totalTags ? Math.floor(totalTags * 0.75) : null);
  const randomTags = loadedRandomTags || (totalTags && pointTags !== null ? Math.max(0, totalTags - pointTags) : null);
  if (!totalTags || !applicants || !randomTags || pointTags === null) {
    return { hunt, totalTags, applicants, randomTags, pointTags, applicantNote: applicantInfo.note, incomplete: true };
  }

  const allFirstChoiceDraw = applicants <= totalTags;
  const rows = seedPointRows(hunt);
  let preference = {
    hasPointRows: rows.length > 0,
    status: rows.length ? 'Point rows loaded.' : 'Point-level applicant rows are not loaded for this hunt yet.',
    pointTags,
    tagsAwardedInPointPool: Math.min(pointTags, applicants),
    randomPoolApplicants: Math.max(0, applicants - Math.min(pointTags, applicants)),
    cutoffPoint: null,
    applicantsAtYourPoints: null,
    remainingTagsAtYourPoints: null,
    yourPointPoolChance: null,
    pointPoolStats: null
  };

  if (rows.length) {
    let remainingPointTags = pointTags;
    let cutoffPoint = null;
    let cutoffApplicants = null;
    let cutoffRemaining = null;
    let awarded = 0;
    for (const row of rows) {
      if (remainingPointTags <= 0) break;
      if (row.applicants <= remainingPointTags) {
        remainingPointTags -= row.applicants;
        awarded += row.applicants;
      } else {
        cutoffPoint = row.points;
        cutoffApplicants = row.applicants;
        cutoffRemaining = remainingPointTags;
        awarded += remainingPointTags;
        remainingPointTags = 0;
        break;
      }
    }
    preference.cutoffPoint = cutoffPoint;
    preference.tagsAwardedInPointPool = Math.min(pointTags, applicants, awarded || pointTags);
    preference.randomPoolApplicants = Math.max(0, applicants - preference.tagsAwardedInPointPool);
    if (userPoints !== null) {
      const row = rows.find((r) => Number(r.points) === Number(userPoints));
      preference.applicantsAtYourPoints = row?.applicants ?? 0;
      const higherApplicants = rows.filter((r) => r.points > userPoints).reduce((sum, r) => sum + r.applicants, 0);
      const remainingAtUser = Math.max(0, pointTags - higherApplicants);
      preference.remainingTagsAtYourPoints = remainingAtUser;
      if (!row) {
        preference.status = 'No applicant row was loaded for your entered point level.';
      } else if (remainingAtUser >= row.applicants) {
        preference.yourPointPoolChance = 100;
        preference.status = 'Your point level is above the cutoff based on loaded rows.';
      } else if (remainingAtUser > 0) {
        preference.yourPointPoolChance = (remainingAtUser / row.applicants) * 100;
        preference.status = 'Your point level is the cutoff group for the preference-point pool.';
        preference.pointPoolStats = seedPoolStats(remainingAtUser, row.applicants, resolvedDistance);
      } else {
        preference.yourPointPoolChance = 0;
        preference.status = 'Your point level is below the preference-point cutoff. You still move to the random pool if not drawn.';
      }
    } else {
      preference.status = cutoffPoint !== null
        ? `Cutoff group appears near ${cutoffPoint} point${cutoffPoint === 1 ? '' : 's'} based on loaded rows.`
        : 'Loaded point rows suggest the point pool did not reach a partial cutoff group.';
    }
  } else if (userPoints !== null && applicantInfo?.estimatedPoints) {
    preference.status = `Legacy estimate only: old target point label was about ${applicantInfo.estimatedPoints}. Full point-level rows are not loaded yet.`;
  }

  const randomPoolApplicants = allFirstChoiceDraw ? 0 : Math.max(1, preference.randomPoolApplicants || numericSeedValue(hunt?.modeledRandomPoolApplicants) || applicants - Math.min(pointTags, applicants));
  const randomPool = allFirstChoiceDraw ? null : seedPoolStats(randomTags, randomPoolApplicants, resolvedDistance);
  const secondChoiceApplicants = seedSecondChoiceApplicants(hunt);
  const leftoverTags = allFirstChoiceDraw ? Math.max(0, totalTags - applicants) : 0;
  const secondChoicePool = leftoverTags > 0 && secondChoiceApplicants ? seedPoolStats(leftoverTags, secondChoiceApplicants, resolvedDistance) : null;
  const simplePool = seedPoolStats(randomTags, applicants, resolvedDistance);

  return {
    hunt,
    totalTags,
    applicants,
    applicantNote: applicantInfo.note,
    randomTags,
    pointTags,
    userPoints,
    distanceAbove: resolvedDistance,
    seedNumber: numericSeedValue(options.seedNumber),
    applicationNumber: numericSeedValue(options.applicationNumber),
    preference,
    randomPool,
    secondChoicePool,
    secondChoiceApplicants,
    leftoverTags,
    allFirstChoiceDraw,
    simplePool,
    incomplete: false
  };
}

export function getPointCreepTier(hunt) {
  if (!hunt || hunt?.isGeneral) return 'normal';
  const name = String([hunt.unitName, hunt.huntName, hunt.huntArea, hunt.huntNumber].filter(Boolean).join(' ')).toUpperCase();
  if (hunt.species === 'Elk' && BIG_THREE_ELK_NAMES.some((needle) => name.includes(needle))) return 'big3';
  const level = getCurrentDrawLevel(hunt);
  if (level !== null) {
    if (level >= 15) return 'premium';
    if (level >= 7) return 'better';
  }
  return 'normal';
}

export function getPointCreepValue(hunt) {
  if (!hunt) return null;
  if (hunt?.isGeneral) return 0;
  const tier = getPointCreepTier(hunt);
  return POINT_CREEP_DEFAULTS[tier] ?? POINT_CREEP_DEFAULTS.normal;
}

export function getCurrentDrawLevel(hunt) {
  const projected = targetPointDisplayFromProjection(hunt, 'Resident');
  if (projected && Number.isFinite(Number(projected.points))) return Number(projected.points);
  const direct = Number(hunt?.currentDrawLevel ?? NaN);
  if (Number.isFinite(direct)) return direct;
  const modeled = Number(hunt?.modelTargetPoints ?? NaN);
  if (Number.isFinite(modeled)) return modeled;
  const target = Number(hunt?.targetPoints ?? NaN);
  if (Number.isFinite(target) && !hunt?.isGeneral && !hunt?.isNew && !hunt?.areaChangedFor2027) return target;
  return null;
}

export function huntSeriesKey(hunt) {
  const series = String(hunt?.series || '').trim();
  if (series.startsWith('100')) return 'buckDeer';
  if (series.startsWith('200')) return 'elk';
  if (series.startsWith('400')) return 'pronghorn';
  if (series.startsWith('600')) return 'antlerlessDeer';
  return POINT_KEYS[hunt?.species || 'Elk'] || 'elk';
}

export function isMentorPointSeries(hunt) {
  const series = String(hunt?.series || '').trim();
  return series.startsWith('100') || series.startsWith('200') || series.startsWith('400') || series.startsWith('600');
}

export function projectedYouthAge(hunter, currentYear, planYear) {
  if (hunter?._ageVirtual !== undefined) {
    const age = Number(hunter._ageVirtual);
    return Number.isFinite(age) ? age : null;
  }
  const age = Number(hunter?.age);
  const start = Number(currentYear || 2026);
  const target = Number(planYear || start);
  if (!Number.isFinite(age)) return null;
  return age + Math.max(0, target - start);
}

export function projectedMentorPoints(hunter, currentYear, planYear) {
  if (!hunter?.youthHunter) return 0;
  if (hunter._mentorPointsVirtual !== undefined) return pointValue(hunter._mentorPointsVirtual);
  const entered = pointValue(hunter.mentorPoints);
  const ageNow = Number(hunter.age);
  const start = Number(currentYear || 2026);
  const target = Number(planYear || start);
  if (!Number.isFinite(ageNow)) return entered;
  let futureEarned = 0;
  for (let y = start + 1; y <= target; y += 1) {
    const ageThatYear = ageNow + (y - start);
    if (ageThatYear >= 9 && ageThatYear <= 15) futureEarned += 1;
  }
  return Math.min(7, entered + futureEarned);
}

export function mentorPointsCanAccrueAtAge(age) {
  const n = Number(age);
  return Number.isFinite(n) && n >= 9 && n <= 15;
}

export function basePointsForHunterHunt(hunter, hunt, planYear) {
  const key = huntSeriesKey(hunt);
  const bump = hunter?._virtualPlanActive ? 0 : pointBumpForYear(planYear || '2027');
  return pointValue(hunter?.points?.[key]) + bump;
}

export function mentorPointsForHunterHunt(hunter, hunt, currentYear, planYear) {
  if (!canUseMentorPointsForHunt(hunt, hunter, currentYear, planYear)) return 0;
  return projectedMentorPoints(hunter, currentYear, planYear);
}

export function canUseMentorPointsForHunt(hunt, hunter, currentYear, planYear) {
  const age = projectedYouthAge(hunter, currentYear, planYear);
  return !!hunter?.youthHunter && isMentorPointSeries(hunt) && (age === null || age >= 9);
}

export function isPreferencePointTagCandidate(hunt) {
  const series = String(hunt?.series || '').trim();
  const bag = String(hunt?.bagLimit || '').toLowerCase();
  const tags = Number(hunt?.tagsAuthorized2027 ?? hunt?.tagsAuthorized2026);
  const hasEnoughTags = Number.isFinite(tags) && tags >= (series.startsWith('100') ? 201 : 51);
  const eligibleSeries = series.startsWith('100') || series.startsWith('200') || series.startsWith('600');
  const isBullElk = hunt?.species === 'Elk' && bag.includes('bull');
  const isAntlerlessElk = hunt?.species === 'Elk' && /^one (antlerless|cow)/.test(bag);
  const isAntlerlessDeer = hunt?.species === 'Antlerless Deer' || series.startsWith('600') || bag.includes('antlerless');
  const isBuckDeer = hunt?.species === 'Buck Deer' || series.startsWith('100');
  if (!eligibleSeries || !hasEnoughTags || isBullElk) return false;
  if (series.startsWith('200')) return isAntlerlessElk;
  if (series.startsWith('600')) return isAntlerlessDeer || bag.includes('one deer');
  if (series.startsWith('100')) return isBuckDeer || bag.includes('one deer');
  return false;
}

export function preferencePointTagUsedKey(hunt) {
  const key = huntSeriesKey(hunt);
  if (key === 'buckDeer') return 'buckDeer';
  if (key === 'elk') return 'elk';
  if (key === 'antlerlessDeer') return 'antlerlessDeer';
  return key;
}

export function youthPreferencePointTagNotes(hunt, hunters, selectedNames) {
  const selected = getSelectedHunterObjects(hunters, selectedNames).filter((h) => h.youthHunter);
  if (!selected.length) return 'N/A';
  if (!isPreferencePointTagCandidate(hunt)) return 'Not eligible based on loaded hunt series, bag limit, and tag count.';
  const usedKey = preferencePointTagUsedKey(hunt);
  return selected.map((hunter) => {
    const used = !!hunter.demandTagUsed?.[usedKey];
    return (hunter.name || 'Youth hunter') + ': ' + (used ? 'already marked used' : 'potential backup if they apply and do not draw, if they have not possessed a tag in this series');
  }).join('; ');
}

export function speciesPointKey(species) {
  return POINT_KEYS[species] || 'elk';
}

export function usablePointsForHunterSpecies(hunter, species, currentYear = 2026, planYear = '2026') {
  const key = speciesPointKey(species);
  const seriesByKey = { buckDeer: '100', elk: '200', pronghorn: '400', bighornSheep: '500', antlerlessDeer: '600', springBear: '700', rockyMountainGoat: '900' };
  const pseudoHunt = { species, series: seriesByKey[key] || '' };
  const base = basePointsForHunterHunt(hunter, pseudoHunt, planYear);
  const mentor = mentorPointsForHunterHunt(hunter, pseudoHunt, currentYear, planYear);
  return { base, mentor, total: base + mentor };
}

export function drawChanceLabelForHunt(hunt, points, residency = 'Resident') {
  return planningOddsForResidency(hunt, points, residency).label;
}

export function effectivePointsForHunt(hunt, hunters, selectedNames, planYear, currentYear = 2026) {
  const selected = getSelectedHunterObjects(hunters, selectedNames);
  if (!selected.length) return 0;
  const avgRaw = selected.reduce((sum, hunter) => {
    const base = basePointsForHunterHunt(hunter, hunt, planYear);
    const mentor = mentorPointsForHunterHunt(hunter, hunt, currentYear, planYear);
    return sum + base + mentor;
  }, 0) / selected.length;
  return roundedPartyAverage(avgRaw);
}

export function effectivePointsForHuntNoMentor(hunt, hunters, selectedNames, planYear) {
  const selected = getSelectedHunterObjects(hunters, selectedNames);
  if (!selected.length) return 0;
  const avgRaw = selected.reduce((sum, hunter) => sum + basePointsForHunterHunt(hunter, hunt, planYear), 0) / selected.length;
  return roundedPartyAverage(avgRaw);
}

export function effectivePointsForHuntWithMentorFlag(hunt, hunters, selectedNames, planYear, currentYear = 2026, useMentorPoints = false) {
  return useMentorPoints ? effectivePointsForHunt(hunt, hunters, selectedNames, planYear, currentYear) : effectivePointsForHuntNoMentor(hunt, hunters, selectedNames, planYear);
}

export function mentorUseDecisionForDraw(hunt, hunters, selectedNames, planYear, currentYear = 2026, threshold = 90) {
  const selected = getSelectedHunterObjects(hunters, selectedNames);
  const withMentor = effectivePointsForHunt(hunt, hunters, selectedNames, planYear, currentYear);
  const withoutMentor = effectivePointsForHuntNoMentor(hunt, hunters, selectedNames, planYear);
  const chanceWith = drawChanceNumber(hunt, withMentor);
  const chanceWithout = drawChanceNumber(hunt, withoutMentor);
  const needed = getCurrentDrawLevel(hunt);
  const improvesToThreshold = chanceWith !== null && chanceWith >= threshold && (chanceWithout === null || chanceWithout < threshold);
  const neededForPointLevel = needed !== null && withoutMentor < needed && withMentor >= needed;
  const shouldUse = selected.some((hunter) => mentorPointsForHunterHunt(hunter, hunt, currentYear, planYear) > 0) && (improvesToThreshold || neededForPointLevel);
  const mentorUsedNames = shouldUse ? selected.filter((hunter) => mentorPointsForHunterHunt(hunter, hunt, currentYear, planYear) > 0).map((hunter) => hunter.name) : [];
  return { shouldUse, mentorUsedNames, withMentor, withoutMentor, chanceWith, chanceWithout };
}

export function targetCalculationForYear(hunt, hunters, target, currentYear, planYear) {
  const currentDrawLevel = getCurrentDrawLevel(hunt);
  const creep = getPointCreepValue(hunt) ?? 0;
  const yearsOut = Math.max(0, Number(planYear) - Number(currentYear || 2026));
  const neededLevel = currentDrawLevel === null ? null : Number((currentDrawLevel + (creep * yearsOut)).toFixed(2));
  const effectivePoints = effectivePointsForHunt(hunt, hunters, target?.selectedHunters, planYear, currentYear);
  return { effectivePoints, neededLevel };
}

export function calculateTargetDrawYear(hunt, hunters, target, currentYear) {
  const year = Number(currentYear || 2026);
  const currentDrawLevel = getCurrentDrawLevel(hunt);
  const creep = getPointCreepValue(hunt);
  const effectivePoints = effectivePointsForHunt(hunt, hunters, target?.selectedHunters, String(year), year);
  const selected = getSelectedHunterObjects(hunters, target?.selectedHunters);
  const youthNotes = youthPreferencePointTagNotes(hunt, hunters, target?.selectedHunters);
  const currentAges = selected.map((h) => h.youthHunter ? (h.name || 'Youth hunter') + ': age ' + (h.age || 'N/A') : (h.name || 'Hunter') + ': adult').join('; ');
  if (currentDrawLevel === null || creep === null) {
    return { effectivePoints, currentDrawLevel: currentDrawLevel ?? 'N/A', pointCreep: creep ?? 'N/A', netGain: 'N/A', estimatedDrawYear: 'N/A', yearsToDraw: 'N/A', targetYearPoints: 'N/A', hunterAges: currentAges, youthNotes, status: 'N/A' };
  }
  const netGain = 1 - creep;
  if (effectivePoints >= currentDrawLevel) return { effectivePoints, currentDrawLevel, pointCreep: creep, netGain: Number(netGain.toFixed(2)), estimatedDrawYear: year, yearsToDraw: 0, targetYearPoints: effectivePoints, hunterAges: currentAges, youthNotes, status: 'In Range' };
  if (netGain <= 0) return { effectivePoints, currentDrawLevel, pointCreep: creep, netGain: Number(netGain.toFixed(2)), estimatedDrawYear: 'Never', yearsToDraw: 'N/A', targetYearPoints: 'N/A', hunterAges: currentAges, youthNotes, status: 'Uncatchable' };
  let estimatedDrawYear = 'Never';
  let yearsToDraw = 'N/A';
  let targetYearPoints = 'N/A';
  for (let checkYear = year; checkYear <= year + 30; checkYear += 1) {
    const row = targetCalculationForYear(hunt, hunters, target, year, checkYear);
    if (row.neededLevel !== null && row.effectivePoints >= row.neededLevel) {
      estimatedDrawYear = checkYear;
      yearsToDraw = checkYear - year;
      targetYearPoints = row.effectivePoints;
      break;
    }
  }
  let status = 'Long Term';
  if (yearsToDraw === 'N/A') status = 'Uncatchable';
  else if (yearsToDraw <= 5) status = 'Short Term';
  else if (yearsToDraw <= 15) status = 'Mid Term';
  const ageYear = typeof estimatedDrawYear === 'number' ? estimatedDrawYear : year;
  const hunterAges = selected.map((h) => h.youthHunter ? (h.name || 'Youth hunter') + ': age ' + (projectedYouthAge(h, year, ageYear) ?? 'N/A') : (h.name || 'Hunter') + ': adult').join('; ');
  return { effectivePoints, currentDrawLevel, pointCreep: creep, netGain: Number(netGain.toFixed(2)), estimatedDrawYear, yearsToDraw, targetYearPoints, hunterAges, youthNotes, status };
}

export function estimateDrawForHuntWithPoints(hunt, points, currentYear = 2026) {
  const level = getCurrentDrawLevel(hunt);
  const creep = getPointCreepValue(hunt);
  const p = Number(points) || 0;
  const baseYear = Number(currentYear || 2026);
  if (hunt?.isGeneral || level === null) return { estimatedDrawYear: 'Now', yearsToDraw: 0, pointCreep: creep ?? 0, currentDrawLevel: level ?? 'GEN' };
  if (p >= level) return { estimatedDrawYear: baseYear, yearsToDraw: 0, pointCreep: creep, currentDrawLevel: level };
  const netGain = 1 - (Number(creep) || 0);
  if (netGain <= 0) return { estimatedDrawYear: 'N/A', yearsToDraw: 'N/A', pointCreep: creep, currentDrawLevel: level };
  const yearsToDraw = Math.max(0, Math.ceil((level - p) / netGain));
  return { estimatedDrawYear: baseYear + yearsToDraw, yearsToDraw, pointCreep: creep, currentDrawLevel: level };
}

export function drawChanceNumber(hunt, points) {
  const result = drawOddsForPoint(hunt, points);
  if (!result || !result.label) return null;
  if (result.label === 'GEN') return 100;
  const n = Number(String(result.label).replace('%', ''));
  return Number.isFinite(n) ? n : null;
}

export function combinedDrawChanceLabel(firstChoice, secondChoice, firstPoints) {
  const first = firstChoice ? drawChanceNumber(firstChoice, firstPoints) : null;
  const second = secondChoice ? secondChoiceChanceNumber(secondChoice) : null;
  if (!Number.isFinite(Number(first)) && !Number.isFinite(Number(second))) return 'N/A';
  const f = Math.max(0, Math.min(100, Number(first) || 0)) / 100;
  const s = Math.max(0, Math.min(100, Number(second) || 0)) / 100;
  const combined = 1 - ((1 - f) * (1 - s));
  return formatPercent(combined * 100);
}

export function parseStrategyChance(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).replace('%', '').trim();
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function strategyRandomChanceNumber(hunt, residency = 'Resident') {
  const random = randomOddsSummaryForHunt(hunt, residency);
  const n = parseStrategyChance(random?.label);
  return Number.isFinite(n) ? n : null;
}

export function strategyPreferenceChanceAtPoints(hunt, points, residency = 'Resident') {
  if (!hunt || hunt.isGeneral || isRandomDrawHunt(hunt, residency)) return null;
  const p = Math.max(0, Number(points) || 0);
  const rows = pointRowsForDrawTable(hunt, residency);
  const exact = rows.find((row) => Number(row.points) === p);
  if (exact && Number.isFinite(Number(exact.oddsPct))) return Number(exact.oddsPct);
  const lower = rows
    .filter((row) => Number.isFinite(Number(row.points)) && Number(row.points) <= p && Number.isFinite(Number(row.oddsPct)))
    .sort((a, b) => Number(b.points) - Number(a.points))[0];
  if (lower) return Number(lower.oddsPct);
  return null;
}

export function strategyCrossoverForHunt(hunt, residency = 'Resident') {
  const randomChance = strategyRandomChanceNumber(hunt, residency);
  const rows = pointRowsForDrawTable(hunt, residency)
    .filter((row) => Number.isFinite(Number(row.points)) && Number.isFinite(Number(row.oddsPct)))
    .sort((a, b) => Number(a.points) - Number(b.points));
  const crossover = Number.isFinite(Number(randomChance))
    ? rows.find((row) => Number(row.oddsPct) > Number(randomChance))
    : null;
  const target = targetPointDisplayFromProjection(hunt, residency);
  const currentTarget = getCurrentDrawLevel(hunt);
  return {
    randomChance,
    randomLabel: Number.isFinite(Number(randomChance)) ? formatPercent(randomChance) : 'N/A',
    crossoverPoints: crossover ? Number(crossover.points) : null,
    crossoverChance: crossover ? Number(crossover.oddsPct) : null,
    targetPoints: Number.isFinite(Number(currentTarget)) ? Number(currentTarget) : (target && Number.isFinite(Number(target.points)) ? Number(target.points) : null),
    preferenceStart: preferencePoolStartPointsForHunt(hunt, residency)
  };
}

export function strategyMilestoneForHunt(hunt, points, residency = 'Resident') {
  if (!hunt) return { phase: 'No first-choice target', summary: 'Choose a target hunt before points can be projected.', randomLabel: 'N/A', preferenceLabel: 'N/A', crossoverLabel: 'N/A', targetLabel: 'N/A' };
  if (hunt.isGeneral) return { phase: 'General season', summary: 'General tag; preference/random pool planning is not needed.', randomLabel: 'N/A', preferenceLabel: 'GEN', crossoverLabel: 'N/A', targetLabel: 'N/A' };
  if (isRandomDrawHunt(hunt, residency)) {
    const randomChance = strategyRandomChanceNumber(hunt, residency);
    return { phase: 'Random/no-point', summary: `This hunt is a random/no-point opportunity. Points are not the main path. Estimated chance: ${Number.isFinite(Number(randomChance)) ? formatPercent(randomChance) : 'N/A'}.`, randomLabel: Number.isFinite(Number(randomChance)) ? formatPercent(randomChance) : 'N/A', preferenceLabel: 'N/A', crossoverLabel: 'N/A', targetLabel: 'Random' };
  }
  const p = Math.max(0, Number(points) || 0);
  const cross = strategyCrossoverForHunt(hunt, residency);
  const prefChance = strategyPreferenceChanceAtPoints(hunt, p, residency);
  const prefLabel = Number.isFinite(Number(prefChance)) ? formatPercent(prefChance) : 'Below target';
  const crossoverLabel = Number.isFinite(Number(cross.crossoverPoints)) ? `${cross.crossoverPoints} pts (${formatPercent(cross.crossoverChance)})` : 'Not loaded';
  const targetLabel = Number.isFinite(Number(cross.targetPoints)) ? `${cross.targetPoints} pts` : 'N/A';
  if (Number.isFinite(Number(prefChance)) && prefChance >= STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD) {
    return { phase: 'Likely draw year', summary: `Preference path is ${formatPercent(prefChance)} at ${p} points, so Strategy treats this as the planned draw year and resets points next year if selected. Random chance still exists: ${cross.randomLabel}.`, randomLabel: cross.randomLabel, preferenceLabel: prefLabel, crossoverLabel, targetLabel, crossoverPoints: cross.crossoverPoints };
  }
  if (Number.isFinite(Number(prefChance)) && Number.isFinite(Number(cross.randomChance)) && prefChance > cross.randomChance) {
    return { phase: 'Preference path is now better', summary: `At ${p} points your preference-pool odds (${formatPercent(prefChance)}) are better than the random pool (${cross.randomLabel}). Keep this as first choice unless you choose a different target.`, randomLabel: cross.randomLabel, preferenceLabel: prefLabel, crossoverLabel, targetLabel, crossoverPoints: cross.crossoverPoints };
  }
  const yearsToCross = Number.isFinite(Number(cross.crossoverPoints)) ? Math.max(0, Number(cross.crossoverPoints) - p) : null;
  return { phase: 'Building / random path', summary: `You are still mainly relying on the 25% random pool (${cross.randomLabel}) while building points. ${Number.isFinite(Number(cross.crossoverPoints)) ? `Preference becomes the better path around ${cross.crossoverPoints} points${yearsToCross ? `, about ${yearsToCross} year${yearsToCross === 1 ? '' : 's'} away` : ''}.` : 'Crossover point is not loaded for this hunt.'} Use second choice to keep hunting without burning points.`, randomLabel: cross.randomLabel, preferenceLabel: prefLabel, crossoverLabel, targetLabel, crossoverPoints: cross.crossoverPoints };
}

export function advancePlanYear(hunters, resetNames, pointKey, mentorUsedNames = []) {
  return hunters.map((hunter) => {
    const shouldReset = resetNames.includes(hunter.name);
    const mentorWasUsed = mentorUsedNames.includes(hunter.name);
    const nextPoints = { ...(hunter.points || {}) };
    nextPoints[pointKey] = shouldReset ? '0' : String(pointValue(nextPoints[pointKey]) + 1);
    const nextAge = hunter._ageVirtual !== undefined && Number.isFinite(Number(hunter._ageVirtual)) ? Number(hunter._ageVirtual) + 1 : hunter._ageVirtual;
    let nextMentor = pointValue(hunter._mentorPointsVirtual);
    if (mentorWasUsed) nextMentor = 0;
    if (hunter.youthHunter && mentorPointsCanAccrueAtAge(nextAge)) nextMentor += 1;
    return { ...hunter, _ageVirtual: nextAge, _mentorPointsVirtual: nextMentor, mentorPoints: String(nextMentor), points: nextPoints };
  });
}

export function isBigThreeElkHunt(hunt) {
  if (!hunt || hunt.species !== 'Elk') return false;
  const text = [hunt.huntName, hunt.unitName, hunt.huntArea, hunt.description, hunt.huntNumber].join(' ').toUpperCase();
  return BIG_THREE_ELK_NAMES.some((name) => text.includes(name));
}

// ---- states/or/src/pack/units.js
export function plannerHuntPlainDescription(hunt) {
  const text = String([hunt?.huntNumber, hunt?.huntName, hunt?.huntArea, hunt?.unitName].filter(Boolean).join(' ')).toLowerCase();
  if (text.includes('snake river') || text.includes('snake rvr') || text.includes('259')) return 'Steep canyon country and backcountry-style access. Better for experienced hunters who are comfortable with difficult terrain and pack-outs.';
  if (text.includes('ochoco') || text.includes('237')) return 'Quality elk opportunity with more manageable access than the steep canyon hunts. Good fit for hunters trying to spend points efficiently.';
  if (isBigThreeElkHunt(hunt)) return 'Premium elk target with long wait expectations. Best for hunters intentionally building points and chasing a top-tier opportunity.';
  const access = huntAccessDescription(hunt);
  return access && access !== 'N/A' ? access : 'Review access, terrain, public land, and weapon type before locking this hunt into your application.';
}

export function terrainStyleForHunt(hunt) {
  const text = [hunt?.unitName, hunt?.huntArea, hunt?.huntName, hunt?.accessNotes, hunt?.publicLandText].join(' ').toLowerCase();
  const westWords = ['coast', 'willamette', 'western oregon', 'west cascade', 'alsea', 'siuslaw', 'santiam', 'mckenzie', 'indigo', 'tioga', 'sixes', 'melrose', 'powers'];
  if (westWords.some((word) => text.includes(word))) return 'Dense cover / west-side style';
  if (hunt?.species === 'Buck Deer' || hunt?.species === 'Pronghorn') return 'Open terrain / glassing country';
  return 'Mixed terrain';
}

export function huntAccessDescription(hunt) {
  const text = [hunt?.huntName, hunt?.unitName, hunt?.huntArea, hunt?.travelManagementArea, hunt?.tmaAreaNames].filter(Boolean).join(' ').toLowerCase();
  const unitNo = Number(hunt?.unitNumber);
  if (text.includes('snake river') || text.includes('wenaha') || text.includes('walla walla')) return 'Rugged, steep, backcountry-style country. Better fit for experienced hunters who are comfortable with difficult access and pack-outs.';
  if (text.includes('ochoco')) return 'More approachable Central Oregon elk country than Snake River/Wenaha-style hunts, but still requires scouting, road-access planning, and pressure management.';
  if (text.includes('mount emily') || text.includes('murderers creek') || text.includes('desolation') || text.includes('sumpter')) return 'Blue Mountain style hunt with mixed timber, roads, elevation, and access complexity. Check TMA/private access and pressure before selecting.';
  if (text.includes('coast') || text.includes('trask') || text.includes('wilson') || text.includes('saddle') || (Number.isFinite(unitNo) && unitNo <= 28)) return 'West-side hunt where private timber access, permits, gates, and fire closures can matter as much as draw odds.';
  if (Number.isFinite(unitNo) && unitNo >= 60) return 'Eastern Oregon open-country hunt with more glassing opportunity; plan water, roads, heat, and long travel distances.';
  return 'Review map, public/private land, access permits, fire restrictions, and terrain before locking this application.';
}

// ---- states/or/src/pack/maps.js
export function unitNumberFromLegacyHuntNumber(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (!raw) return null;
  // Legacy Oregon deer crosswalk rows often store the old WMU as a 100-series
  // deer hunt code, such as 146 or 146R1.  Those both mean WMU 46
  // Murderers Creek.  The previous parser only read values ending in two
  // digits, so 146R1 was missed and bow deer pressure failed to show on 246R.
  const leadingThree = raw.match(/^(\d{3})/);
  if (leadingThree) {
    const n = Number(leadingThree[1]);
    if (Number.isFinite(n)) {
      if (n >= 100 && n < 200) return n - 100;
      if (n >= 200 && n < 300) return n - 200;
      return Number(String(n).slice(-2));
    }
  }
  const trailingTwo = raw.match(/(\d{2})(?:\D*\d*)?$/);
  return trailingTwo ? Number(trailingTwo[1]) : null;
}

/** The pack object the tools' core (engine/tools/core.js) reads: every name above, with HUNTS bound. */
export function createOregonPack(huntsPayload) {
// ---- states/or/src/pack/data.js (the app's hunt list, made from data/hunts.json exactly as the app makes it)
const HUNTS = huntsPayload.hunts;

// ---- states/or/src/pack/rules.js
function findHuntForSeedCalculator(code) {
  const normalized = normalizeHuntCodeForSeed(code);
  if (!normalized) return null;
  return HUNTS.find((hunt) => normalizeHuntCodeForSeed(hunt?.huntNumber) === normalized) || null;
}

// ---- states/or/src/pack/maps.js
function getCanonicalHunt(hunt) {
  if (!hunt) return null;
  const found = HUNTS.find((item) => String(item.huntNumber) === String(hunt.huntNumber));
  return found ? { ...hunt, ...found } : hunt;
}

return { HUNTS, formatChance, formatPercent, getSelectedHunterObjects, pointValue, APP_NAME, STATE_NAME, AGENCY, SPECIES, WEAPONS, BAG_FILTERS_BY_SPECIES, AI_SPECIES_PLAN_OPTIONS, POINT_KEYS, POINT_KEY_TO_SPECIES, RANDOM_DRAW_SPECIES, makeHunter, POINT_CREEP_DEFAULTS, BIG_THREE_ELK_NAMES, SECOND_CHOICE_MIN_DRAW_CHANCE, pointBumpForYear, roundedPartyAverage, partyAverage, basePartyAverage, secondChoiceSummaryText, secondChoiceOutlookLabel, secondChoiceOutlookDetail, SEED_APPLICANT_ESTIMATES, SEED_NUMBER_MAX, normalizeHuntCodeForSeed, findHuntForSeedCalculator, numericSeedValue, seedApplicantInfo, seedSecondChoiceApplicants, seedPointRows, formatSeedNumber, formatSeedPercent, binomialCdfAtMost, seedDistanceAbove, seedPoolStats, calculateSeedResult, getPointCreepTier, getPointCreepValue, getCurrentDrawLevel, huntSeriesKey, isMentorPointSeries, projectedYouthAge, projectedMentorPoints, mentorPointsCanAccrueAtAge, basePointsForHunterHunt, mentorPointsForHunterHunt, canUseMentorPointsForHunt, isPreferencePointTagCandidate, preferencePointTagUsedKey, youthPreferencePointTagNotes, speciesPointKey, usablePointsForHunterSpecies, drawChanceLabelForHunt, effectivePointsForHunt, effectivePointsForHuntNoMentor, effectivePointsForHuntWithMentorFlag, mentorUseDecisionForDraw, targetCalculationForYear, calculateTargetDrawYear, estimateDrawForHuntWithPoints, drawChanceNumber, combinedDrawChanceLabel, parseStrategyChance, strategyRandomChanceNumber, strategyPreferenceChanceAtPoints, strategyCrossoverForHunt, strategyMilestoneForHunt, advancePlanYear, isBigThreeElkHunt, plannerHuntPlainDescription, terrainStyleForHunt, huntAccessDescription, getCanonicalHunt, unitNumberFromLegacyHuntNumber, STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD, drawOddsForPoint, firstChoiceApplicantsForHunt, isRandomDrawHunt, isSecondChoiceViable, planningOddsForResidency, pointRowsForDrawTable, preferencePoolStartPointsForHunt, randomOddsSummaryForHunt, secondChoiceChanceNumber, tagsAuthorizedForHunt, targetPointDisplayFromProjection, targetPointsDisplay };
}
