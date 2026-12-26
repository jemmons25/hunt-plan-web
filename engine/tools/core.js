// HuntPlan app core: the planning-tool functions of app/App.js, copied verbatim (OR HuntPlan 2.1.5 build 159,
// branch multi-state). Only top-level, UI-free functions are copied; screens (renderSeedCalculator,
// renderToolDetail, renderTargetHunts, renderSecondChoiceHunts, renderAiHuntPlanner) are rebuilt by
// public/js/tools.js from engine/tools/index.js, which composes these functions the way each screen does.
// `pack` is a state pack from engine/tools/<state>-pack.js; `HUNTS` is the app's hunt list (HuntYear.details).
// tests/tools.test.mjs compares every declaration here with App.js and runs App.js's own copies in a node:vm sandbox
// with the app's own state pack. Do not edit by hand: re-copy from App.js when it changes.
/* eslint-disable */
export function createCore(pack, HUNTS) {
const { APP_NAME, BAG_FILTERS_BY_SPECIES, POINT_KEYS, SECOND_CHOICE_MIN_DRAW_CHANCE, SPECIES, STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD, advancePlanYear, calculateTargetDrawYear, drawChanceNumber, effectivePointsForHunt, effectivePointsForHuntWithMentorFlag, estimateDrawForHuntWithPoints, formatChance, getCanonicalHunt, getCurrentDrawLevel, getPointCreepValue, isBigThreeElkHunt, isRandomDrawHunt, isSecondChoiceViable, mentorUseDecisionForDraw, partyAverage, planningOddsForResidency, pointValue, randomOddsSummaryForHunt, secondChoiceChanceNumber, strategyMilestoneForHunt, strategyRandomChanceNumber, targetPointDisplayFromProjection, unitNumberFromLegacyHuntNumber, usablePointsForHunterSpecies, youthPreferencePointTagNotes } = pack;

const YEARS = ['2027', '2028', '2029', '2030', '2031'];

const PLAN_YEARS = ['2027', '2028', '2029', '2030', '2031', '2032', '2033', '2034', '2035', '2036'];

const AI_STRATEGIES = [`Let ${APP_NAME} choose`, 'Trophy Hunt', 'Draw ASAP', 'Annual Hunter', 'Balanced 5-Year', 'Balanced 10-Year', 'Youth Priority'];

const AI_POINT_STRATEGIES = ['Build points', 'Avoid burning points', 'Hunt second choice while building', 'Spend efficiently', 'Use as soon as possible', 'Apply for premium/random first choice'];

const AI_GROUP_STYLES = ['Always together', 'Split if it improves odds', 'Mix'];

const AI_HUNT_STYLES = ['More glassing / visibility', 'Mixed terrain', 'Close-range / thicker cover', 'No preference'];

const AI_LOCATION_STYLES = ['Go anywhere for best hunt', 'Prefer certain regions', 'Stay near familiar areas'];

const AI_SEASON_STYLES = ['Early (Aug-Sept)', 'Mid (Oct)', 'Late (Nov-Dec)', 'No preference'];

const AI_HUNTER_TYPES = ['Balanced Hunter', 'Trophy Hunter', 'Family Hunter', 'Annual Hunter', 'Opportunist', 'Adventure Hunter', 'Meat Hunter'];

function displayWeaponType(value) {
  const text = String(value || 'N/A');
  return text.toLowerCase().includes('any legal') ? 'Rifle' : text;
}

function hunterShortName(hunter) {
  const name = String(hunter?.name || '').trim();
  if (!name) return 'H';
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return parts.map((part) => part[0]).join('').slice(0, 3).toUpperCase();
  return name.length > 6 ? `${name.slice(0, 5)}.` : name;
}

function bagFiltersForSpecies(species) {
  return BAG_FILTERS_BY_SPECIES[species] || ['All'];
}

function asWeaponList(weapon) {
  if (Array.isArray(weapon)) return weapon.length ? weapon : ['All'];
  if (!weapon) return ['All'];
  return [weapon];
}

function oneWeaponMatches(hunt, weapon) {
  if (weapon === 'All') return true;
  const w = String(hunt.weaponType || '').toLowerCase();
  if (weapon === 'Youth') return hunt.isYouth || w.includes('youth');
  if (weapon === 'General') return hunt.isGeneral || w.includes('general');
  if (weapon === 'Rifle') return w.includes('any legal') || w.includes('rifle');
  return w.includes(String(weapon || '').toLowerCase());
}

function weaponMatches(hunt, weapon) {
  const selected = asWeaponList(weapon);
  if (!selected.length || selected.includes('All')) return true;
  return selected.some((item) => oneWeaponMatches(hunt, item));
}

function toggleWeaponSelection(currentWeapon, item) {
  const selected = asWeaponList(currentWeapon);
  if (item === 'All') return ['All'];
  const withoutAll = selected.filter((value) => value !== 'All');
  const next = withoutAll.includes(item)
    ? withoutAll.filter((value) => value !== item)
    : [...withoutAll, item];
  return next.length ? next : ['All'];
}

function weaponSelectionLabel(weapon) {
  return asWeaponList(weapon).join(', ');
}

function hunterWeaponPreferences(hunter) {
  const prefs = Array.isArray(hunter?.weaponPreferences) ? hunter.weaponPreferences : [];
  return prefs.length ? prefs : ['All'];
}

function hunterCanUseWeaponForHunt(hunter, hunt) {
  return weaponMatches(hunt, hunterWeaponPreferences(hunter));
}

function selectedHuntersCanUseWeaponForHunt(hunt, hunters, names) {
  const nameSet = new Set((names || []).map((name) => String(name || '').trim()).filter(Boolean));
  const selected = hunters.filter((hunter) => nameSet.has(hunter.name));
  if (!selected.length) return true;
  return selected.every((hunter) => hunterCanUseWeaponForHunt(hunter, hunt));
}

function asBagList(bagFilter) {
  if (Array.isArray(bagFilter)) return bagFilter.length ? bagFilter : ['All'];
  if (!bagFilter) return ['All'];
  return [bagFilter];
}

function toggleBagSelection(currentBagFilter, item) {
  const selected = asBagList(currentBagFilter);
  if (item === 'All' || item === 'All Bags') return ['All'];
  const withoutAll = selected.filter((value) => value !== 'All' && value !== 'All Bags');
  const next = withoutAll.includes(item)
    ? withoutAll.filter((value) => value !== item)
    : [...withoutAll, item];
  return next.length ? next : ['All'];
}

function normalizeBagText(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9+ ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function oneBagMatches(hunt, bagFilter) {
  if (!bagFilter || bagFilter === 'All' || bagFilter === 'All Bags') return true;
  const bag = normalizeBagText(hunt.bagLimit);
  const species = String(hunt.species || '').toLowerCase();
  switch (bagFilter) {
    case 'Bull Elk':
      return species === 'elk' && !bag.includes('antlerless') && (bag.includes('bull elk') || bag.includes('either sex') || bag === 'one elk' || bag === '1 elk' || bag.includes('one elk'));
    case 'Antlerless Elk':
      return species === 'elk' && bag.includes('antlerless elk');
    case 'Spike Elk':
      return species === 'elk' && bag.includes('spike elk');
    case '3 Pt+ Bull Elk':
      return species === 'elk' && (bag.includes('3 pt') || bag.includes('three point') || bag.includes('3 point'));
    case 'One Deer':
      return species.includes('deer') && bag === 'one deer';
    case 'Buck Deer':
      return species === 'buck deer' && (bag.includes('buck') || bag.includes('visible antler') || bag.includes('mule deer') || bag.includes('white tailed deer'));
    case 'Antlerless Deer':
      return species === 'antlerless deer' && bag.includes('antlerless');
    case 'Buck':
      return species === 'pronghorn' && bag.includes('buck');
    case 'Doe':
    case 'Doe / Antlerless':
      return species === 'pronghorn' && (bag.includes('doe') || bag.includes('antlerless'));
    default:
      return true;
  }
}

function bagMatches(hunt, bagFilter) {
  const selected = asBagList(bagFilter);
  if (!selected.length || selected.includes('All') || selected.includes('All Bags')) return true;
  return selected.some((item) => oneBagMatches(hunt, item));
}

function normalizeSearchCode(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const SEARCH_SHORT_FORMS = { creek: 'cr', mountain: 'mtn', mountains: 'mtns', mount: 'mt', north: 'n', south: 's', east: 'e', west: 'w', number: 'no', fort: 'ft' };

const SEARCH_LONG_WORDS = Object.keys(SEARCH_SHORT_FORMS);

function searchWords(value, isQuery = false) {
  const words = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  return words.map((word, index) => {
    if (SEARCH_SHORT_FORMS[word]) return SEARCH_SHORT_FORMS[word];
    // While someone is still typing the last word ("pole cre"), treat it as the word it is becoming.
    if (isQuery && index === words.length - 1 && word.length >= 3) {
      const long = SEARCH_LONG_WORDS.find((item) => item.startsWith(word));
      if (long) return SEARCH_SHORT_FORMS[long];
    }
    return word;
  });
}

const searchWordCache = new WeakMap();

function huntSearchWords(hunt) {
  if (!hunt || typeof hunt !== 'object') return { blob: ' ', names: [] };
  let entry = searchWordCache.get(hunt);
  if (!entry) {
    entry = {
      blob: ` ${searchWords(hunt.searchBlob).join(' ')} `,
      names: searchWords([hunt.huntNumber, hunt.huntName, hunt.unitName, hunt.huntArea, hunt.weaponType, hunt.species, hunt.deerHerdRangeName].join(' ')),
    };
    searchWordCache.set(hunt, entry);
  }
  return entry;
}

function shortFormIncludes(textWithSpaces, queryWords) {
  return queryWords.length >= 2 && textWithSpaces.includes(` ${queryWords.join(' ')}`);
}

function huntMatchesSearch(hunt, query) {
  const raw = String(query || '').trim().toLowerCase();
  if (!raw) return true;
  const compact = normalizeSearchCode(raw);
  const blob = String(hunt?.searchBlob || '').toLowerCase();
  if (blob.includes(raw)) return true;
  if (compact && normalizeSearchCode(blob).includes(compact)) return true;
  const words = searchWords(raw, true);
  if (words.length < 2) return false;
  const entry = huntSearchWords(hunt);
  if (shortFormIncludes(entry.blob, words)) return true;
  // Several words in any order ("heppner muzzleloader"): each must match the hunt's own names, not its long notes.
  return words.every((word) => entry.names.some((name) => (word.length < 3 ? name === word : name.startsWith(word))));
}

function searchRank(hunt, query) {
  const q = String(query || '').trim().toLowerCase();
  const compact = normalizeSearchCode(q);
  if (!q && !compact) return 0;
  const fields = [hunt.huntNumber, hunt.huntName, hunt.unitName, hunt.huntArea, hunt.weaponType].map((x) => String(x || '').toLowerCase());
  if (fields.some((x) => x.startsWith(q) || (compact && normalizeSearchCode(x).startsWith(compact)))) return 0;
  if (fields.some((x) => x.includes(q) || (compact && normalizeSearchCode(x).includes(compact)))) return 1;
  return 2;
}

function targetSortValue(hunt) {
  if (hunt?.isGeneral) return -1;
  const projected = targetPointDisplayFromProjection(hunt, 'Resident');
  if (projected && Number.isFinite(Number(projected.points))) return Number(projected.points);
  if (typeof hunt?.modelTargetPoints === 'number') return hunt.modelTargetPoints;
  if (typeof hunt?.targetPoints === 'number') return hunt.targetPoints;
  return null;
}

function assignedTargetSortValue(hunt) {
  const value = targetSortValue(hunt);
  return typeof value === 'number' && value >= 0 ? value : null;
}

function elkBullThenOneRank(hunt) {
  const bag = normalizeBagText(hunt?.bagLimit);
  if (bag.includes('bull elk') && !bag.includes('3 pt')) return 0;
  if (bag === 'one elk' || bag === '1 elk') return 1;
  return 2;
}

function isAntlerlessHunt(hunt) {
  const bag = normalizeBagText(hunt?.bagLimit || hunt?.bag || hunt?.bagLimitText);
  const species = String(hunt?.species || '').toLowerCase();
  if (species === 'elk') return bag.includes('antlerless') || bag.includes('cow');
  if (species === 'pronghorn') return bag.includes('doe') || bag.includes('antlerless');
  if (species === 'antlerless deer') return true;
  return bag.includes('antlerless');
}

function bagSelectionTargetsAntlerless(bagFilter) {
  const selected = asBagList(bagFilter).map((value) => String(value || '').toLowerCase());
  return selected.some((value) => value.includes('antlerless') || value.includes('doe'));
}

function shouldSortAntlerlessToBottom(species, bagFilter, query) {
  if (String(query || '').trim()) return false;
  if (String(species || '').toLowerCase() === 'antlerless deer') return false;
  return !bagSelectionTargetsAntlerless(bagFilter);
}

function filterHunts({ species, weapon, query, avgPoints, plannerMode, bagFilter = 'All', showAll = false, huntRangeMode = null }) {
  const q = String(query || '').trim().toLowerCase();
  const hasPointContext = Number.isFinite(Number(avgPoints));
  const currentPoints = hasPointContext ? Number(avgPoints) : null;
  const mode = huntRangeMode || (showAll ? 'showAll' : 'withinOne');
  return HUNTS
    .filter((hunt) => hunt.species === species)
    .filter((hunt) => weaponMatches(hunt, weapon))
    .filter((hunt) => bagMatches(hunt, bagFilter))
    .filter((hunt) => huntMatchesSearch(hunt, q))
    .filter((hunt) => {
      if (!hasPointContext || q) return true;
      const targetRaw = targetSortValue(hunt);
      const target = typeof targetRaw === 'number' ? targetRaw : null;
      if (mode === 'showAll') return true;
      if (mode === 'general') return !!hunt.isGeneral;
      if (mode === 'secondChoice') return isSecondChoiceViable(hunt);
      if (hunt.isGeneral) return true;
      if (target === null) return true;
      if (mode === 'atOrBelow') return target <= currentPoints;
      if (mode === 'withinOne') return target <= currentPoints + 1 && target >= Math.max(0, currentPoints - 1);
      return true;
    })
    .sort((a, b) => {
      const sr = searchRank(a, q) - searchRank(b, q);
      if (sr !== 0) return sr;
      const aTargetRaw = targetSortValue(a);
      const bTargetRaw = targetSortValue(b);
      const aTarget = typeof aTargetRaw === 'number' ? aTargetRaw : (a.isGeneral ? -1 : -2);
      const bTarget = typeof bTargetRaw === 'number' ? bTargetRaw : (b.isGeneral ? -1 : -2);
      const aHasAssignedTarget = assignedTargetSortValue(a) !== null;
      const bHasAssignedTarget = assignedTargetSortValue(b) !== null;
      if (mode === 'showAll' && !q && aHasAssignedTarget !== bHasAssignedTarget) return aHasAssignedTarget ? -1 : 1;
      const aLowPublic = String(a.huntName || '').toLowerCase().includes('private') || (Number(a.publicLandPercent) > 0 && Number(a.publicLandPercent) < 15);
      const bLowPublic = String(b.huntName || '').toLowerCase().includes('private') || (Number(b.publicLandPercent) > 0 && Number(b.publicLandPercent) < 15);
      if (aLowPublic !== bLowPublic) return aLowPublic ? 1 : -1;
      const sortAntlerlessLast = shouldSortAntlerlessToBottom(species, bagFilter, q);
      if (sortAntlerlessLast) {
        const aAntlerless = isAntlerlessHunt(a);
        const bAntlerless = isAntlerlessHunt(b);
        if (aAntlerless !== bAntlerless) return aAntlerless ? 1 : -1;
      }
      const groupBullThenOneElk = mode === 'showAll' && species === 'Elk' && asBagList(bagFilter).includes('Bull Elk') && !q;
      if (groupBullThenOneElk) {
        const aBagRank = elkBullThenOneRank(a);
        const bBagRank = elkBullThenOneRank(b);
        if (aBagRank !== bBagRank) return aBagRank - bBagRank;
      }
      if (mode === 'showAll') {
        if (aTarget !== bTarget) return bTarget - aTarget;
      } else if (hasPointContext && (plannerMode || !q)) {
        const aReachable = a.isGeneral || (typeof aTargetRaw === 'number' && aTarget <= currentPoints + 1);
        const bReachable = b.isGeneral || (typeof bTargetRaw === 'number' && bTarget <= currentPoints + 1);
        if (aReachable !== bReachable) return aReachable ? -1 : 1;
        if (aTarget !== bTarget) return bTarget - aTarget;
      }
      if (aTarget !== bTarget) return bTarget - aTarget;
      return String(a.huntNumber).localeCompare(String(b.huntNumber), undefined, { numeric: true });
    });
}

function numericValue(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function tagsValue(value) {
  const n = numericValue(value);
  return n === null ? 0 : n;
}

function currentTags(hunt) {
  return hunt?.tagsAuthorized2027 ?? hunt?.tagsAuthorized2026;
}

function currentTagsYear(hunt) {
  return hunt?.tagsAuthorized2027 === undefined || hunt?.tagsAuthorized2027 === null ? 2026 : 2027;
}

function getAreaKey(hunt) {
  return String(hunt?.huntArea || hunt?.unitName || '').trim().toLowerCase();
}

function parseSeasonStart(value) {
  const text = String(value || '');
  const match = text.match(/(Jan\.|Feb\.|Mar\.|Apr\.|May|Jun\.|Jul\.|Aug\.|Sep\.|Sept\.|Oct\.|Nov\.|Dec\.)\s*(\d{1,2})/i);
  if (!match) return 9999;
  const monthMap = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const key = match[1].replace('.', '').toLowerCase();
  return (monthMap[key] || 99) * 100 + Number(match[2]);
}

function sameSeasonDates(a, b) {
  return String(a?.seasonDatesText || '').trim().toLowerCase() === String(b?.seasonDatesText || '').trim().toLowerCase();
}

function parseSeasonRange(value) {
  const text = String(value || '');
  const monthMap = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const matches = [...text.matchAll(/(Jan\.|Feb\.|Mar\.|Apr\.|May|Jun\.|Jul\.|Aug\.|Sep\.|Sept\.|Oct\.|Nov\.|Dec\.)\s*(\d{1,2})(?:,\s*(20\d\d))?/gi)];
  if (!matches.length) return null;
  const toDay = (match) => (monthMap[match[1].replace('.', '').toLowerCase()] || 1) * 31 + (Number(match[2]) || 1);
  const endMatch = matches[matches.length - 1];
  let start = toDay(matches[0]);
  let end = toDay(endMatch);
  // A year is printed only on dates after New Year ("Jan. 1 - Mar. 31, 2028"): both dates are in it unless the season
  // starts the fall before ("Dec. 1 - Mar. 31, 2028"). A year is 12 months of 31 days here, so days stay in order.
  if (end < start) end += 372;
  else if (endMatch[3]) { start += 372; end += 372; }
  return { start, end };
}

function seasonOverlapDays(a, b) {
  const aRange = parseSeasonRange(a?.seasonDatesText);
  const bRange = parseSeasonRange(b?.seasonDatesText);
  if (!aRange || !bRange) return 0;
  const start = Math.max(aRange.start, bRange.start);
  const end = Math.min(aRange.end, bRange.end);
  return Math.max(0, end - start + 1);
}

function seasonLengthDays(hunt) {
  const range = parseSeasonRange(hunt?.seasonDatesText);
  if (!range) return 0;
  return Math.max(0, range.end - range.start + 1);
}

function getRelatedHunts(hunt) {
  const key = getAreaKey(hunt);
  if (!key) return [];
  return HUNTS
    .filter((item) => String(item.huntNumber) !== String(hunt.huntNumber))
    .filter((item) => getAreaKey(item) === key)
    .sort((a, b) => {
      const dateDiff = parseSeasonStart(a.seasonDatesText) - parseSeasonStart(b.seasonDatesText);
      if (dateDiff !== 0) return dateDiff;
      const sameDiff = (sameSeasonDates(b, hunt) ? 1 : 0) - (sameSeasonDates(a, hunt) ? 1 : 0);
      if (sameDiff !== 0) return sameDiff;
      return String(a.huntNumber).localeCompare(String(b.huntNumber), undefined, { numeric: true });
    });
}

function totalTagsFor(hunts) {
  return hunts.reduce((sum, hunt) => sum + tagsValue(currentTags(hunt)), 0);
}

function getLegacyUnitMatchesForHunt(hunt) {
  if (!Array.isArray(hunt?.legacyHunts)) return [];
  return hunt.legacyHunts
    .map((row) => ({
      oldHuntNumber: row.oldHuntNumber,
      oldHuntName: row.oldHuntName,
      percentOverlap: Number(row.percentOverlap) || 0,
      unitNumber: unitNumberFromLegacyHuntNumber(row.oldHuntNumber)
    }))
    .filter((row) => row.percentOverlap >= 15 && Number.isFinite(row.unitNumber));
}

function getHuntOverlapUnitNumbers(hunt) {
  const units = new Map();
  const add = (value, weight = 100, label = '') => {
    const n = Number(String(value || '').replace(/[^0-9]/g, ''));
    if (!Number.isFinite(n) || n <= 0) return;
    const current = units.get(n);
    if (!current || weight > current.weight) units.set(n, { unitNumber: n, weight, label });
  };
  add(hunt?.unitNumber || hunt?.wmuNumber, 100, 'Unit');
  if (hunt?.species === 'Buck Deer' || hunt?.species === 'Antlerless Deer') {
    getLegacyUnitMatchesForHunt(hunt).forEach((row) => add(row.unitNumber, row.percentOverlap || 25, row.oldHuntName || '2025 deer crosswalk'));
  }
  return Array.from(units.values());
}

function isDeerPressureSpecies(species) {
  return species === 'Buck Deer' || species === 'Antlerless Deer';
}

function getOverlapPressureHunts(hunt) {
  if (!hunt) return [];
  const directKey = getAreaKey(hunt);
  const huntUnits = getHuntOverlapUnitNumbers(hunt);
  return HUNTS
    .filter((item) => String(item.huntNumber) !== String(hunt.huntNumber))
    .map((item) => {
      const overlapDays = seasonOverlapDays(item, hunt);
      const tagCount = tagsValue(currentTags(item));
      if (!overlapDays || !tagCount) return null;
      const itemKey = getAreaKey(item);
      const overlapOfThisHunt = seasonLengthDays(hunt);
      if (directKey && itemKey === directKey) {
        const sameDeerArea = isDeerPressureSpecies(hunt.species) && isDeerPressureSpecies(item.species);
        return { hunt: item, matchType: sameDeerArea ? 'Same 2026 Deer Area' : 'Direct', overlapPercent: null, overlapDays, overlapOfThisHunt };
      }

      // Do not use the old 2025 WMU crosswalk to match one 2026 deer hunt area
      // to a different 2026 deer hunt area. Example: JT102T can overlap JT102
      // because both are Juntura 02, but JT101/JT103 should not show as
      // pressure on JT102 just because the old 2025 WMU overlap touched Beulah
      // or Malheur River.  Crosswalk unit matching is still used for deer vs.
      // elk/pronghorn/bear/etc. pressure where the 2026 deer area needs a WMU
      // bridge.
      if (isDeerPressureSpecies(hunt.species) && isDeerPressureSpecies(item.species)) {
        return null;
      }

      const itemUnits = getHuntOverlapUnitNumbers(item);
      const match = huntUnits.find((a) => itemUnits.some((b) => Number(a.unitNumber) === Number(b.unitNumber)));
      if (match) {
        const itemMatch = itemUnits.find((b) => Number(b.unitNumber) === Number(match.unitNumber));
        const pct = Math.min(match.weight || 100, itemMatch?.weight || 100);
        return {
          hunt: item,
          matchType: (hunt.species === item.species) ? 'Same Unit' : 'Cross-Species Unit Overlap',
          overlapPercent: pct === 100 ? null : pct,
          legacyName: match.label || itemMatch?.label || '',
          overlapDays,
          overlapOfThisHunt
        };
      }
      return null;
    })
    .filter(Boolean)
    .sort((a, b) => {
      const aTags = tagsValue(currentTags(a.hunt));
      const bTags = tagsValue(currentTags(b.hunt));
      if ((b.overlapDays || 0) !== (a.overlapDays || 0)) return (b.overlapDays || 0) - (a.overlapDays || 0);
      if (bTags !== aTags) return bTags - aTags;
      const dateDiff = parseSeasonStart(a.hunt.seasonDatesText) - parseSeasonStart(b.hunt.seasonDatesText);
      if (dateDiff !== 0) return dateDiff;
      return String(a.hunt.huntNumber).localeCompare(String(b.hunt.huntNumber), undefined, { numeric: true });
    });
}

function parsePercentValue(value) {
  if (value === null || value === undefined || value === '' || value === 'N/A') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const match = String(value).match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

function getPublicLandPercentForHunt(hunt) {
  return parsePercentValue(hunt?.publicLandPercent ?? hunt?.publicLandText ?? hunt?.huntableLandPercent ?? hunt?.huntableLandText);
}

function isTraditionalBowOnlyHunt(hunt) {
  const text = String([hunt?.huntNumber, hunt?.huntName, hunt?.huntArea, hunt?.unitName, hunt?.weaponType, hunt?.description, hunt?.restrictionNotes].filter(Boolean).join(' ')).toLowerCase();
  return text.includes('traditional bow') || text.includes('traditional archery') || text.includes('longbow') || text.includes('recurve only');
}

function isAiExcludedHunt(hunt, selectedHuntersForPlan = []) {
  const text = String([hunt?.huntNumber, hunt?.huntName, hunt?.huntArea, hunt?.unitName].filter(Boolean).join(' ')).toLowerCase();
  if (text.includes('private')) return true;
  const publicPct = getPublicLandPercentForHunt(hunt);
  if (publicPct !== null && publicPct < 15) return true;
  if (isTraditionalBowOnlyHunt(hunt)) return true;
  const hasYouthHunter = Array.isArray(selectedHuntersForPlan) && selectedHuntersForPlan.some((hunter) => hunter?.youthHunter);
  if (hunt?.isYouth && !hasYouthHunter) return true;
  return false;
}

function huntRejectionKey(hunt) {
  const species = String(hunt?.species || '').trim();
  const code = String(hunt?.huntNumber || '').trim().toUpperCase();
  return species && code ? `${species}:${code}` : code;
}

function isRejectedHuntForPlanner(hunt, prefs = {}) {
  const rejected = prefs?.rejectedHuntKeys || {};
  const key = huntRejectionKey(hunt);
  return !!(key && rejected[key]);
}

function getDrawHistoryText(hunt) {
  if (hunt?.drawHistory) return String(hunt.drawHistory);
  if (Array.isArray(hunt?.pointDrawRows) && hunt.pointDrawRows.length) return `${hunt.pointDrawRows.length} point rows loaded`;
  return 'N/A';
}

function formatHunterPointsLine(hunter, species, currentYear = 2026, planYear = '2026') {
  const values = usablePointsForHunterSpecies(hunter, species, currentYear, planYear);
  const name = hunter?.name || 'Unnamed Hunter';
  if (values.mentor > 0) return `${name}: ${values.base} + ${values.mentor} mentor = ${values.total}`;
  return `${name}: ${values.base}`;
}

function plainEnglishDrawNote(hunt, points, residency = 'Resident') {
  if (!hunt) return '';
  if (hunt.isGeneral) return 'Your best path: This is a general tag opportunity. Controlled-draw point odds do not apply.';
  const p = Math.max(0, Number(points) || 0);
  const selectedOdds = planningOddsForResidency(hunt, p, residency).label;
  const randomOdds = randomOddsSummaryForHunt(hunt, residency);
  const randomOddsLabel = randomOdds?.label && randomOdds.label !== 'N/A' ? randomOdds.label : selectedOdds;
  if (isRandomDrawHunt(hunt, residency)) {
    return `Your best path: This hunt is drawn by random number, so your point total is not used. Your estimated 2026 first-choice draw odds are ${selectedOdds}.`;
  }
  const targetProjection = targetPointDisplayFromProjection(hunt, residency);
  const target = Number.isFinite(Number(targetProjection?.points)) ? Number(targetProjection.points) : getCurrentDrawLevel(hunt);
  const totalTags = tagsValue(hunt.tagsAuthorized2026);
  const pointTags = Number(hunt.modeledPreferenceTags);
  const randomTags = Number(hunt.modeledRandomTags);
  const safePointTags = Number.isFinite(pointTags) ? pointTags : (totalTags ? Math.floor(totalTags * 0.75) : null);
  const safeRandomTags = Number.isFinite(randomTags) ? randomTags : (totalTags && safePointTags !== null ? Math.max(0, totalTags - safePointTags) : null);
  const tagText = safeRandomTags !== null || totalTags ? ` Estimated random tags: ${safeRandomTags ?? 'N/A'} of ${totalTags || 'N/A'}.` : '';
  if (target !== null && Number.isFinite(Number(target)) && p < Number(target)) {
    return `Your best path: You are below the target level of ${target} with ${p} point${p === 1 ? '' : 's'}. Your realistic chance is the 25% random draw, not the 75% point pool. Estimated random odds: ${randomOddsLabel}.${tagText}`;
  }
  if (target !== null && Number.isFinite(Number(target)) && p >= Number(target)) {
    return `Your best path: You are at or above the target level of ${target}. You are competitive in the 75% point pool. Your estimated draw odds at ${p} point${p === 1 ? '' : 's'} are ${selectedOdds}; random odds are still ${randomOddsLabel}.${tagText}`;
  }
  return `Your best path: Target level is not loaded for this hunt. Use your point-level odds (${selectedOdds}) and the random draw estimate (${randomOddsLabel}) before applying.${tagText}`;
}

function youthMentorStrategyNote(hunt, hunters, selectedNames, planYear, currentYear = 2026, threshold = 90) {
  const decision = hunt ? mentorUseDecisionForDraw(hunt, hunters, selectedNames, planYear, currentYear, threshold) : null;
  if (!decision || !decision.mentorUsedNames.length) return 'No mentor point use needed for this first choice based on current draw odds.';
  return `${decision.mentorUsedNames.join(', ')} should use mentor points only if needed to reach the draw threshold. Without mentor: ${decision.withoutMentor} pts (${formatChance(decision.chanceWithout)}). With mentor: ${decision.withMentor} pts (${formatChance(decision.chanceWith)}). If drawn, used mentor points reset to 0 and only rebuild during remaining eligible youth years.`;
}

function getSuccessNumber(hunt) {
  const value = Number(String(hunt?.successRate || '').replace('%', ''));
  return Number.isFinite(value) ? value : null;
}

function findBetterPathOptions(targetHunt, hunters, target, currentYear, limit = 4) {
  const targetCalc = calculateTargetDrawYear(targetHunt, hunters, target, currentYear);
  const targetYear = Number(targetCalc.estimatedDrawYear);
  const targetLevel = getCurrentDrawLevel(targetHunt);
  const targetSuccess = getSuccessNumber(targetHunt);
  const sameWeapon = String(targetHunt?.weaponType || '').toLowerCase();
  return HUNTS.filter((hunt) => String(hunt.huntNumber) !== String(targetHunt.huntNumber))
    .filter((hunt) => hunt.species === targetHunt.species)
    .filter((hunt) => {
      if (!sameWeapon || sameWeapon === 'general') return true;
      const w = String(hunt.weaponType || '').toLowerCase();
      return w === sameWeapon || w.includes(sameWeapon) || sameWeapon.includes(w);
    })
    .map((hunt) => ({ hunt, calc: calculateTargetDrawYear(hunt, hunters, target, currentYear), level: getCurrentDrawLevel(hunt), creep: getPointCreepValue(hunt), success: getSuccessNumber(hunt) }))
    .filter((row) => row.level !== null)
    .filter((row) => targetLevel === null || row.level <= targetLevel)
    .filter((row) => targetSuccess === null || row.success === null || row.success >= Math.max(0, targetSuccess - 5))
    .sort((a, b) => {
      const ay = Number(a.calc.estimatedDrawYear); const by = Number(b.calc.estimatedDrawYear);
      const aScore = Number.isFinite(ay) ? ay : 9999; const bScore = Number.isFinite(by) ? by : 9999;
      if (aScore !== bScore) return aScore - bScore;
      const ac = a.creep === null ? 999 : a.creep; const bc = b.creep === null ? 999 : b.creep;
      if (ac !== bc) return ac - bc;
      return (b.success || 0) - (a.success || 0);
    }).slice(0, limit).map((row) => ({ ...row, reason: Number.isFinite(targetYear) && Number(row.calc.estimatedDrawYear) < targetYear ? 'Earlier expected draw year with similar species and weapon.' : row.creep !== null && getPointCreepValue(targetHunt) !== null && row.creep < getPointCreepValue(targetHunt) ? 'Lower point creep with similar opportunity.' : 'Similar or lower point requirement based on loaded data.' }));
}

function makeEmptyPlanEntry() { return { firstChoice: '', secondChoice: '', backup: '', selectedHunters: [], partyLeader: '', odfwHunterId: '', notes: '', useMentorPoints: false }; }

function collectLockedDrawApplications(huntPlan) {
  const rows = [];
  Object.entries(huntPlan || {}).forEach(([planYear, yearPlan]) => {
    Object.entries(yearPlan || {}).forEach(([storageKey, entry]) => {
      if (!entry?.locked || !entry?.firstChoice || String(entry.firstChoice).toUpperCase() === 'POINT ONLY') return;
      const species = String(storageKey || '').split('__plan')[0];
      rows.push({ planYear: String(planYear), storageKey, species, firstChoice: String(entry.firstChoice || '').toUpperCase(), selectedHunters: Array.isArray(entry.selectedHunters) ? entry.selectedHunters : [] });
    });
  });
  return rows;
}

function getPlanEntry(plan, planYear, species) { return plan?.[planYear]?.[species] || makeEmptyPlanEntry(); }

function lookupHuntByCode(code, species) {
  const raw = String(code || '').trim().toUpperCase();
  if (!raw) return null;
  return HUNTS.find((hunt) => String(hunt.huntNumber || '').toUpperCase() === raw && (!species || hunt.species === species)) || null;
}

function safePlanCodeValue(value) {
  return String(value || '').trim().toUpperCase();
}

function drawChanceTextForPlanChoice(code, species, hunters, selectedNames, planYear, currentYear) {
  try {
    const raw = safePlanCodeValue(code);
    if (!raw) return 'N/A';
    const hunt = lookupHuntByCode(raw, species);
    if (!hunt) return raw.length < 3 ? 'Enter full hunt code' : 'Hunt code not found';
    const points = effectivePointsForHunt(hunt, hunters, selectedNames, planYear, currentYear);
    return formatChance(drawChanceNumber(hunt, points));
  } catch (error) {
    return 'N/A';
  }
}

function drawChanceTextForPlanChoiceWithMentorFlag(code, species, hunters, selectedNames, planYear, currentYear, useMentorPoints = false) {
  try {
    const raw = safePlanCodeValue(code);
    if (!raw) return 'N/A';
    const hunt = lookupHuntByCode(raw, species);
    if (!hunt) return raw.length < 3 ? 'Enter full hunt code' : 'Hunt code not found';
    const points = effectivePointsForHuntWithMentorFlag(hunt, hunters, selectedNames, planYear, currentYear, useMentorPoints);
    return formatChance(drawChanceNumber(hunt, points));
  } catch (error) {
    return 'N/A';
  }
}

function secondChoiceChanceTextForPlanChoice(code, species) {
  try {
    const raw = safePlanCodeValue(code);
    if (!raw) return 'N/A';
    const hunt = lookupHuntByCode(raw, species);
    if (!hunt) return raw.length < 3 ? 'Enter full hunt code' : 'Hunt code not found';
    return formatChance(secondChoiceChanceNumber(hunt));
  } catch (error) {
    return 'N/A';
  }
}

function combinedDrawChanceText(firstCode, secondCode, species, hunters, selectedNames, planYear, currentYear, useMentorPoints = false) {
  try {
    const firstRaw = safePlanCodeValue(firstCode);
    const secondRaw = safePlanCodeValue(secondCode);
    const firstHunt = firstRaw && firstRaw !== 'POINT ONLY' ? lookupHuntByCode(firstRaw, species) : null;
    const secondHunt = secondRaw ? lookupHuntByCode(secondRaw, String(species || '').split('__plan')[0] || species) : null;
    const points = firstHunt ? effectivePointsForHuntWithMentorFlag(firstHunt, hunters, selectedNames, planYear, currentYear, useMentorPoints) : 0;
    const firstChance = firstHunt ? Number(drawChanceNumber(firstHunt, points)) : 0;
    const secondChance = secondHunt && isSecondChoiceViable(secondHunt) ? Number(secondChoiceChanceNumber(secondHunt)) : 0;
    if (!Number.isFinite(firstChance) && !Number.isFinite(secondChance)) return 'N/A';
    const safeFirst = Number.isFinite(firstChance) ? Math.max(0, Math.min(100, firstChance)) : 0;
    const safeSecond = Number.isFinite(secondChance) ? Math.max(0, Math.min(100, secondChance)) : 0;
    const combined = 100 * (1 - ((1 - safeFirst / 100) * (1 - safeSecond / 100)));
    return `${formatChance(combined)} total chance to draw a hunt (${formatChance(safeFirst)} first choice + ${formatChance(safeSecond)} second choice backup)`;
  } catch (error) {
    return 'N/A';
  }
}

function cloneHuntersForPlan(hunters) {
  return hunters.map((hunter) => ({
    ...hunter,
    _virtualPlanActive: true,
    _ageVirtual: Number.isFinite(Number(hunter.age)) ? Number(hunter.age) : undefined,
    _mentorPointsVirtual: pointValue(hunter.mentorPoints),
    points: { ...(hunter.points || {}) },
    demandTagUsed: { ...(hunter.demandTagUsed || {}) }
  }));
}

function wantsSecondChoiceWhileBuilding(prefs = {}) {
  return prefIncludes(prefs.pointStrategy, 'Hunt second choice') || prefIncludes(prefs.pointStrategy, 'Avoid burning') || prefIncludes(prefs.pointStrategy, 'Build points') || prefIncludes(prefs.pointStrategy, 'premium/random');
}

function shouldCoordinateSpecies(prefs = {}) {
  return prefs.coordinateSpecies !== false;
}

function maxMajorControlledHuntsPerYear(prefs = {}) {
  const n = Number(prefs.maxControlledHuntsPerYear || 1);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function planSpeciesList(selectedSpecies, prefs = {}) {
  if (Array.isArray(prefs.includedSpecies) && prefs.includedSpecies.length) return prefs.includedSpecies.filter((sp) => SPECIES.includes(sp));
  return selectedSpecies === 'All' ? SPECIES.filter((sp) => !['Bighorn Sheep', 'Rocky Mountain Goat'].includes(sp)) : [selectedSpecies];
}

function huntRepeatPenalty(hunt, prefs = {}) {
  const key = `${hunt?.species || ''}:${hunt?.huntNumber || ''}`;
  const count = Number((prefs.priorPlanHunts || {})[key] || 0);
  return count > 0 ? count * 180 : 0;
}

function recommendedForLabel(row) {
  if (!row) return 'Recommended';
  if (row.strategyPhase === 'Likely draw year') return `Recommended draw year: ${row.year}`;
  return `Recommended for ${row.year}`;
}

function aiDrawThreshold(strategy, certainty = 'Conservative 90%+') {
  if (String(certainty).includes('Conservative')) return 90;
  if (String(certainty).includes('Moderate')) return 75;
  if (String(certainty).includes('Aggressive')) return 40;
  if ((strategy === 'Best Possible Tag' || strategy === 'Best Possible Tags' || strategy === 'Trophy Hunt')) return 90;
  if (strategy === 'Draw ASAP' || strategy === 'Use Points ASAP') return 90;
  if (strategy === 'Annual Hunter' || strategy === 'Most Tags') return 55;
  if (strategy === 'Youth Priority') return 70;
  return 75;
}

function prefIncludes(pref, text) {
  const list = Array.isArray(pref) ? pref : [pref];
  return list.some((item) => String(item || '').toLowerCase().includes(String(text || '').toLowerCase()));
}

function prefIsAll(pref, options) {
  return Array.isArray(pref) && Array.isArray(options) && pref.length >= options.length;
}

function bestPreferenceScore(hunt, prefs, options, scoreFn) {
  const list = Array.isArray(prefs) ? prefs : [prefs];
  if (!list.length || prefIsAll(list, options)) return 0;
  return Math.max(...list.map((item) => scoreFn(hunt, item)));
}

function huntStylePreferenceScore(hunt, preferredStyle) {
  const text = [hunt?.unitName, hunt?.huntArea, hunt?.description, hunt?.publicLandText, hunt?.travelManagementArea].join(" ").toLowerCase();
  if (!preferredStyle || preferredStyle === "No preference") return 0;
  if (preferredStyle.includes("glassing")) {
    if (/desert|rim|rimrock|sage|malheur|steens|ocho|beulah|snake|columbia|juniper|plateau|open/.test(text)) return 25;
    if (/coast|saddle|alsea|siuslaw|trask|wilson|dense|thick/.test(text)) return -8;
    return 8;
  }
  if (preferredStyle.includes("Mixed")) {
    if (/cascade|ochoco|murderers|murders|mixed|timber|burn|foothill/.test(text)) return 22;
    return 10;
  }
  if (preferredStyle.includes("thicker")) {
    if (/coast|cascade|timber|saddle|wilson|trask|alsea|siuslaw|thick|dense/.test(text)) return 24;
    return 6;
  }
  return 0;
}

function seasonPreferenceScore(hunt, seasonPref) {
  if (!seasonPref || seasonPref === "No preference") return 0;
  const start = parseSeasonStart(hunt?.seasonDatesText);
  if (!Number.isFinite(start) || start >= 9900) return 0;
  const month = Math.floor(start / 100);
  if (seasonPref.includes("Early")) return month <= 9 ? 28 : month === 10 ? 10 : -12;
  if (seasonPref.includes("Mid")) return month === 10 ? 24 : month <= 9 ? 8 : 6;
  if (seasonPref.includes("Late")) return month >= 11 ? 24 : 0;
  return 0;
}

function scoreAiHunt(hunt, points, strategy, isTarget, prefs = {}) {
  const chance = drawChanceNumber(hunt, points);
  const target = getCurrentDrawLevel(hunt);
  const success = getSuccessNumber(hunt) || 0;
  const publicLand = Number(hunt?.publicLandPercent);
  const publicScore = Number.isFinite(publicLand) ? Math.max(0, Math.min(100, publicLand)) : 35;
  const level = target === null ? 0 : target;
  const threshold = aiDrawThreshold(strategy, prefs.certainty);
  const weights = prefs.weights || {};
  const drawWeight = Number(weights.drawOdds || 5);
  const pointUseWeight = Number(weights.pointUse || 5);
  const groupWeight = Number(weights.groupStrategy || 5);
  const styleWeight = Number(weights.huntStyle || 5);
  const locationWeight = 5;
  const seasonWeight = Number(weights.seasonPref || 5);
  const chanceScore = chance === null ? 0 : chance;
  const pointsFit = target === null ? 35 : Math.max(0, 100 - Math.abs(Number(points || 0) - level) * 12);
  const premiumScore = Math.min(100, level * 8);
  const styleBoost = bestPreferenceScore(hunt, prefs.huntStyle, AI_HUNT_STYLES, huntStylePreferenceScore);
  const seasonBoost = bestPreferenceScore(hunt, prefs.season, AI_SEASON_STYLES, seasonPreferenceScore);
  const hunterType = Array.isArray(prefs.hunterType) ? prefs.hunterType[0] : prefs.hunterType;
  let hunterTypeBoost = 0;
  const targetLevel = Number(level || 0);
  if (hunterType === 'Trophy Hunter') hunterTypeBoost += targetLevel * 18 + premiumScore * 2;
  if (hunterType === 'Family Hunter') hunterTypeBoost += publicScore * 1.6 + chanceScore * 1.2 - Math.max(0, targetLevel - 8) * 8;
  if (hunterType === 'Annual Hunter') hunterTypeBoost += secondChoiceChanceNumber(hunt) * 2 + chanceScore;
  if (hunterType === 'Opportunist') hunterTypeBoost += Math.max(chanceScore, secondChoiceChanceNumber(hunt)) * 2;
  if (hunterType === 'Adventure Hunter') hunterTypeBoost += styleBoost * 1.5 + publicScore;
  if (hunterType === 'Meat Hunter') hunterTypeBoost += success * 5 + chanceScore * 1.5;
  const locationBonus = prefIncludes(prefs.locationStyle, 'Go anywhere') ? 0 : publicScore;
  const partyPenalty = groupWeight >= 7 ? 0 : Math.max(0, groupWeight - 5) * 2;
  let score = 0;
  score += chanceScore * drawWeight * 1.5;
  score += pointsFit * pointUseWeight;
  score += premiumScore * Math.max(1, 11 - pointUseWeight);
  score += success * 3;
  score += publicScore * locationWeight * 0.8;
  score += locationBonus * locationWeight * 0.5;
  score += styleBoost * styleWeight;
  score += seasonBoost * seasonWeight;
  score += hunterTypeBoost;
  if (chance !== null && chance >= threshold) score += 500;
  if (isTarget) score += 10000;
  if (strategy === 'Most Tags') score += chanceScore * 8;
  if (strategy === 'Use Points ASAP') score += pointsFit * 4;
  if (strategy === 'Youth Priority' && hunt.isYouth) score += 600;
  if ((strategy === 'Best Possible Tag' || strategy === 'Best Possible Tags' || strategy === 'Trophy Hunt')) score += premiumScore * 8;
  return score - partyPenalty - huntRepeatPenalty(hunt, prefs);
}

function hunterNameCombos(names, maxSize = 4) {
  const clean = names.filter(Boolean);
  const combos = [];
  function walk(start, combo) {
    if (combo.length) combos.push(combo);
    if (combo.length >= maxSize) return;
    for (let i = start; i < clean.length; i += 1) walk(i + 1, [...combo, clean[i]]);
  }
  walk(0, []);
  return combos;
}

function bestHunterComboForHunt(hunt, hunters, candidateNames, planYear, currentYear, strategy, prefs = {}) {
  const combos = hunterNameCombos(candidateNames, Math.min(4, candidateNames.length || 1));
  const threshold = aiDrawThreshold(strategy, prefs.certainty);
  const rows = combos.map((names) => {
    const points = effectivePointsForHunt(hunt, hunters, names, planYear, currentYear);
    const chance = drawChanceNumber(hunt, points);
    const target = getCurrentDrawLevel(hunt) || 0;
    const avgDragPenalty = names.length > 1 ? names.length * 2 : 0;
    return { names, points, chance, score: scoreAiHunt(hunt, points, strategy, false, prefs) - avgDragPenalty + target };
  });
  const ready = rows.filter((row) => row.chance !== null && row.chance >= threshold).sort((a, b) => b.score - a.score)[0];
  return ready || rows.sort((a, b) => (b.chance || 0) - (a.chance || 0) || b.score - a.score)[0] || { names: candidateNames, points: 0, chance: null, score: 0 };
}

function normalizedSuccessPercent(hunt) {
  const raw = getSuccessNumber(hunt);
  if (raw === null) return 0;
  return raw <= 1 ? raw * 100 : raw;
}

function targetLevelForStrategy(hunt) {
  const level = getCurrentDrawLevel(hunt);
  return level === null ? 0 : Number(level) || 0;
}

function isTrophyStrategy(strategy, prefs = {}) {
  return strategy === 'Trophy Hunt' || strategy === 'Best Possible Tag' || strategy === 'Best Possible Tags' || prefIncludes(prefs.pointStrategy, 'Save for premium');
}

function isDrawAsapStrategy(strategy) {
  return strategy === 'Draw ASAP' || strategy === 'Use Points ASAP';
}

function isBalancedStrategy(strategy) {
  return strategy === `Let ${APP_NAME} choose` || strategy === 'Balanced 5-Year' || strategy === 'Balanced 10-Year' || strategy === 'Balanced' || strategy === 'Most Tags Balanced';
}

function desiredBalancedIntervalYears(prefs = {}) {
  const raw = Number(prefs.drawIntervalYears || 5);
  return Number.isFinite(raw) && raw > 0 ? raw : 5;
}

function pointBandScore(points, level, targetLow, targetHigh) {
  const p = Number(points || 0);
  const lvl = Number(level || 0);
  if (!Number.isFinite(lvl)) return -999;
  if (lvl >= targetLow && lvl <= targetHigh) return 120 - Math.abs(lvl - p) * 10;
  const distance = lvl < targetLow ? targetLow - lvl : lvl - targetHigh;
  return 60 - distance * 25;
}

function findAutoBuildTargetForYear({ species, weapon, hunters, planYear, currentYear, prefs = {}, selectedNames = [] }) {
  const pointKey = POINT_KEYS[species];
  const selectedHunterObjects = hunters.filter((h) => selectedNames.includes(h.name));
  const basePoints = selectedHunterObjects.length ? Math.max(...selectedHunterObjects.map((h) => pointValue(h.points?.[pointKey]))) : partyAverage(hunters, species, planYear);
  const buildWindowYears = isTrophyStrategy('Trophy Hunt', prefs) ? 8 : 4;
  const latestYear = Number(planYear) + buildWindowYears;
  const pool = filterHunts({ species, weapon, query: '', avgPoints: basePoints, plannerMode: true, bagFilter: prefs.bagFilter || 'All' })
    .filter((hunt) => !hunt.isGeneral)
    .filter((hunt) => !isAiExcludedHunt(hunt, selectedHunterObjects.length ? selectedHunterObjects : hunters.filter((h) => h.selected)))
    .filter((hunt) => !isRejectedHuntForPlanner(hunt, prefs))
    .map((hunt) => {
      const combo = bestHunterComboForHunt(hunt, hunters, selectedNames, planYear, currentYear, 'Best Possible Tags', prefs);
      if (!selectedHuntersCanUseWeaponForHunt(hunt, hunters, combo.names)) return null;
      const calc = estimateDrawForHuntWithPoints(hunt, combo.points, currentYear);
      const est = Number(calc.estimatedDrawYear);
      const level = targetLevelForStrategy(hunt);
      const success = normalizedSuccessPercent(hunt);
      const publicLand = Number(hunt?.publicLandPercent);
      const publicScore = Number.isFinite(publicLand) ? publicLand : 35;
      const isOchoco = species === 'Elk' && /ochoco/i.test([hunt?.huntName, hunt?.unitName, hunt?.huntArea].join(' '));
      const qualityScore = level * 14 + success * 4 + publicScore * 0.45 + (isOchoco ? 80 : 0);
      return { hunt, points: combo.points, chance: combo.chance, selectedHunters: combo.names, calc, level, score: qualityScore };
    })
    .filter(Boolean)
    .filter((row) => row.level >= Math.max(6, Number(basePoints) + 2))
    .filter((row) => Number.isFinite(Number(row.calc?.estimatedDrawYear)) && Number(row.calc.estimatedDrawYear) <= latestYear)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return Number(a.calc.estimatedDrawYear) - Number(b.calc.estimatedDrawYear);
    });
  return pool[0] || null;
}

function chooseFirstChoiceForYear({ species, weapon, strategy, targetHunts, hunters, planYear, currentYear, prefs = {} }) {
  const selectedNames = hunters.filter((h) => h.selected).map((h) => h.name);
  const threshold = STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD;
  const targetRows = targetHunts
    .map((target) => ({ target, hunt: getCanonicalHunt(target) }))
    .filter((row) => row.hunt?.species === species && weaponMatches(row.hunt, weapon))
    .filter((row) => bagMatches(row.hunt, prefs.bagFilter || 'All'))
    .filter((row) => !isAiExcludedHunt(row.hunt, hunters.filter((h) => (row.target?.selectedHunters || selectedNames).includes(h.name))))
    .filter((row) => !isRejectedHuntForPlanner(row.hunt, prefs));
  const availableTargets = targetRows.map((row) => {
    const candidateNames = (row.target?.selectedHunters && row.target.selectedHunters.length) ? row.target.selectedHunters : selectedNames;
    const combo = bestHunterComboForHunt(row.hunt, hunters, candidateNames, planYear, currentYear, strategy, prefs);
    if (!selectedHuntersCanUseWeaponForHunt(row.hunt, hunters, combo.names)) return null;
    const calc = calculateTargetDrawYear(row.hunt, hunters, { ...row.target, selectedHunters: combo.names }, currentYear);
    return { ...row, points: combo.points, chance: combo.chance, calc, selectedHunters: combo.names, score: scoreAiHunt(row.hunt, combo.points, strategy, true, prefs) };
  });
  const readyTargetRows = availableTargets
    .filter(Boolean)
    .filter((row) => row.chance !== null && row.chance >= threshold)
    .sort((a, b) => b.score - a.score);
  const readyTarget = readyTargetRows[Math.min(Number(prefs.refreshOffset || 0), Math.max(0, readyTargetRows.length - 1))];
  if (readyTarget) return { hunt: readyTarget.hunt, selectedHunters: readyTarget.selectedHunters, targetInfo: readyTarget, isTarget: true };

  const waitTarget = availableTargets
    .filter(Boolean)
    .filter((row) => {
      const est = Number(row.calc?.estimatedDrawYear);
      return Number.isFinite(est) && est > Number(planYear) && est <= Number(planYear) + 1;
    })
    .sort((a, b) => Number(a.calc.estimatedDrawYear) - Number(b.calc.estimatedDrawYear))[0];
  if (waitTarget && (isTrophyStrategy(strategy, prefs))) {
    return { hunt: null, selectedHunters: waitTarget.selectedHunters, targetInfo: waitTarget, isTarget: true, waitReason: 'Get a preference point in ' + planYear + '; ' + waitTarget.hunt.huntNumber + ' projects to be realistic in ' + waitTarget.calc.estimatedDrawYear + '.' };
  }

  const autoBuildTarget = isTrophyStrategy(strategy, prefs)
    ? findAutoBuildTargetForYear({ species, weapon, hunters, planYear, currentYear, prefs, selectedNames })
    : null;
  if (autoBuildTarget && Number(autoBuildTarget.calc?.estimatedDrawYear) > Number(planYear)) {
    return {
      hunt: null,
      selectedHunters: autoBuildTarget.selectedHunters,
      targetInfo: autoBuildTarget,
      isTarget: true,
      waitReason: `Build points toward ${autoBuildTarget.hunt.huntNumber} ${autoBuildTarget.hunt.huntName}. You are not there yet, so make a point-building first choice and use the second-choice search to keep hunting while your points grow. Projected realistic year: ${autoBuildTarget.calc.estimatedDrawYear}.`
    };
  }

  const avgPoints = partyAverage(hunters, species, planYear);

  if (species === 'Elk' && wantsSecondChoiceWhileBuilding(prefs) && !isDrawAsapStrategy(strategy)) {
    const elkLongShotRows = filterHunts({ species, weapon, query: '', avgPoints, plannerMode: true, bagFilter: prefs.bagFilter || 'All' })
      .filter((hunt) => !hunt.isGeneral)
      .filter((hunt) => !isAiExcludedHunt(hunt, hunters.filter((h) => selectedNames.includes(h.name))))
      .filter((hunt) => !isRejectedHuntForPlanner(hunt, prefs))
      .map((hunt) => {
        const combo = bestHunterComboForHunt(hunt, hunters, selectedNames, planYear, currentYear, 'Trophy Hunt', prefs);
        if (!selectedHuntersCanUseWeaponForHunt(hunt, hunters, combo.names)) return null;
        const level = targetLevelForStrategy(hunt);
        const randomChance = strategyRandomChanceNumber(hunt, 'Resident') || 0;
        const bigThree = isBigThreeElkHunt(hunt);
        const aboveCurrent = level >= Number(combo.points || avgPoints) + 4;
        return { hunt, points: combo.points, chance: combo.chance, selectedHunters: combo.names, level, randomChance, score: (bigThree ? 1000 : 0) + level * 45 + randomChance * 4 + normalizedSuccessPercent(hunt) * 2 };
      })
      .filter(Boolean)
      .filter((row) => isBigThreeElkHunt(row.hunt) || row.level >= Math.max(8, Number(row.points || avgPoints) + 4))
      .sort((a, b) => b.score - a.score);
    const elkPick = elkLongShotRows[Math.min(Number(prefs.refreshOffset || 0), Math.max(0, elkLongShotRows.length - 1))] || elkLongShotRows[0] || null;
    if (elkPick) {
      return { hunt: elkPick.hunt, selectedHunters: elkPick.selectedHunters, targetInfo: elkPick, isTarget: true, waitReason: `Elk point-building plan: use ${elkPick.hunt.huntNumber} ${elkPick.hunt.huntName} as a long-shot first choice while protecting points. The second-choice elk hunt is the real annual hunt option until the first-choice preference odds become realistic.` };
    }
  }

  if (isDrawAsapStrategy(strategy)) {
    const asapRows = filterHunts({ species, weapon, query: '', avgPoints, plannerMode: true, bagFilter: prefs.bagFilter || 'All' })
      .filter((hunt) => !hunt.isGeneral)
      .filter((hunt) => !isAiExcludedHunt(hunt, hunters.filter((h) => selectedNames.includes(h.name))))
      .filter((hunt) => !isRejectedHuntForPlanner(hunt, prefs))
      .map((hunt) => {
        const combo = bestHunterComboForHunt(hunt, hunters, selectedNames, planYear, currentYear, strategy, prefs);
        if (!selectedHuntersCanUseWeaponForHunt(hunt, hunters, combo.names)) return null;
        const level = targetLevelForStrategy(hunt);
        const bandDistance = Math.abs(level - Number(combo.points || avgPoints));
        return { hunt, points: combo.points, chance: combo.chance, level, bandDistance, selectedHunters: combo.names, score: (combo.chance || 0) * 6 + normalizedSuccessPercent(hunt) * 2 + Math.max(0, 80 - bandDistance * 30) };
      })
      .filter(Boolean)
      .filter((row) => row.chance !== null && row.chance >= 80)
      .filter((row) => row.level >= Math.max(0, Number(row.points || avgPoints) - 1) && row.level <= Number(row.points || avgPoints) + 1)
      .sort((a, b) => b.score - a.score);
    const asapPick = asapRows[Math.min(Number(prefs.refreshOffset || 0), Math.max(0, asapRows.length - 1))] || asapRows[0] || null;
    if (asapPick) return { hunt: asapPick.hunt, selectedHunters: asapPick.selectedHunters, targetInfo: asapPick, isTarget: false };
  }

  if (isBalancedStrategy(strategy)) {
    const interval = desiredBalancedIntervalYears(prefs);
    const low = Math.max(0, interval - 1);
    const high = interval + 1;
    const balancedRows = filterHunts({ species, weapon, query: '', avgPoints, plannerMode: true, bagFilter: prefs.bagFilter || 'All' })
      .filter((hunt) => !hunt.isGeneral)
      .filter((hunt) => !isAiExcludedHunt(hunt, hunters.filter((h) => selectedNames.includes(h.name))))
      .filter((hunt) => !isRejectedHuntForPlanner(hunt, prefs))
      .map((hunt) => {
        const combo = bestHunterComboForHunt(hunt, hunters, selectedNames, planYear, currentYear, strategy, prefs);
        if (!selectedHuntersCanUseWeaponForHunt(hunt, hunters, combo.names)) return null;
        const calc = estimateDrawForHuntWithPoints(hunt, combo.points, currentYear);
        const level = targetLevelForStrategy(hunt);
        const band = pointBandScore(combo.points, level, low, high);
        const success = normalizedSuccessPercent(hunt);
        const randomChance = strategyRandomChanceNumber(hunt, 'Resident') || 0;
        const milestone = strategyMilestoneForHunt(hunt, combo.points, 'Resident');
        const yearsToCross = Number.isFinite(Number(milestone.crossoverPoints)) ? Math.max(0, Number(milestone.crossoverPoints) - Number(combo.points || 0)) : 9;
        const crossoverScore = Math.max(0, 70 - yearsToCross * 18);
        return { hunt, points: combo.points, chance: combo.chance, selectedHunters: combo.names, calc, level, randomChance, milestone, score: band * 4 + success * 3 + randomChance * 3 + crossoverScore * 2 + (combo.chance || 0) * 1.25 };
      })
      .filter(Boolean)
      .filter((row) => row.level >= low && row.level <= high)
      .sort((a, b) => b.score - a.score);
    const readyBalanced = balancedRows.filter((row) => row.chance !== null && row.chance >= threshold)[0];
    if (readyBalanced) return { hunt: readyBalanced.hunt, selectedHunters: readyBalanced.selectedHunters, targetInfo: readyBalanced, isTarget: false };
    const buildBalanced = balancedRows[0] || null;
    if (buildBalanced) {
      const milestone = buildBalanced.milestone || strategyMilestoneForHunt(buildBalanced.hunt, buildBalanced.points, 'Resident');
      return { hunt: buildBalanced.hunt, selectedHunters: buildBalanced.selectedHunters, targetInfo: buildBalanced, isTarget: true, waitReason: `Balanced ${interval}-year plan: apply for ${buildBalanced.hunt.huntNumber} ${buildBalanced.hunt.huntName} as the first-choice target while you build. Random chance stays ${milestone.randomLabel} while you are below the preference range; it does not increase just because points increase. Crossover: ${milestone.crossoverLabel}. Target: ${milestone.targetLabel}. Use second choice to keep hunting until the first-choice preference odds reach 90%+.` };
    }
  }

  const pool = filterHunts({ species, weapon, query: '', avgPoints, plannerMode: true, bagFilter: prefs.bagFilter || 'All' })
    .filter((hunt) => !hunt.isGeneral)
    .filter((hunt) => !isAiExcludedHunt(hunt, hunters.filter((h) => selectedNames.includes(h.name))))
      .filter((hunt) => !isRejectedHuntForPlanner(hunt, prefs))
    .map((hunt) => {
      const combo = bestHunterComboForHunt(hunt, hunters, selectedNames, planYear, currentYear, strategy, prefs);
      if (!selectedHuntersCanUseWeaponForHunt(hunt, hunters, combo.names)) return null;
      return { hunt, points: combo.points, chance: combo.chance, selectedHunters: combo.names, score: scoreAiHunt(hunt, combo.points, strategy, false, prefs) };
    })
    .filter(Boolean)
    .filter((row) => {
      if (isTrophyStrategy(strategy, prefs)) return row.chance !== null && row.chance >= threshold && (getCurrentDrawLevel(row.hunt) || 0) >= 9;
      if (strategy === 'Most Tags') return row.chance !== null && row.chance >= 55;
      return row.chance !== null && row.chance >= threshold;
    })
    .sort((a, b) => b.score - a.score);
  const fallback = pool[Math.min(Number(prefs.refreshOffset || 0), Math.max(0, pool.length - 1))] || pool[0] || null;
  const longShotTarget = availableTargets.filter(Boolean).sort((a, b) => (b.score || 0) - (a.score || 0))[0] || null;
  return fallback ? { hunt: fallback.hunt, selectedHunters: fallback.selectedHunters, targetInfo: longShotTarget, isTarget: false } : { hunt: longShotTarget?.hunt || null, selectedHunters: longShotTarget?.selectedHunters || selectedNames, targetInfo: longShotTarget, isTarget: !!longShotTarget };
}

function chooseSecondChoiceForYear({ species, weapon, strategy, firstChoice, hunters, planYear, prefs = {} }) {
  const avgPoints = partyAverage(hunters, species, planYear);
  const aiSelectedHunters = hunters.filter((h) => h.selected);
  const pool = filterHunts({ species, weapon, query: '', avgPoints, plannerMode: false, bagFilter: prefs.bagFilter || 'All' })
    .filter((hunt) => String(hunt.huntNumber) !== String(firstChoice?.huntNumber))
    .filter((hunt) => !isAiExcludedHunt(hunt, aiSelectedHunters))
    .filter((hunt) => secondChoiceChanceNumber(hunt) >= SECOND_CHOICE_MIN_DRAW_CHANCE)
    .map((hunt) => {
      const chance = secondChoiceChanceNumber(hunt);
      const success = getSuccessNumber(hunt) || 0;
      const level = getCurrentDrawLevel(hunt) || 0;
      const youthBonus = strategy === 'Youth Priority' && hunt.isYouth ? 100 : 0;
      return { hunt, chance, score: (chance || 0) * 5 + success + level + youthBonus };
    })
    .sort((a, b) => b.score - a.score);
  return pool[0] || null;
}

function buildTopApplicationChoicesForYear({ species, weapon, strategy, targetHunts, hunters, planYear, currentYear, prefs = {}, firstChoice = null }) {
  const choices = [];
  const seen = new Set();
  function addChoice(choice, label = '') {
    const hunt = choice?.hunt || choice?.firstChoice || choice;
    if (!hunt?.huntNumber) return;
    if (isRejectedHuntForPlanner(hunt, prefs)) return;
    const key = String(hunt.huntNumber).toUpperCase();
    if (seen.has(key)) return;
    const selectedNames = choice?.selectedHunters || hunters.filter((h) => h.selected).map((h) => h.name);
    const points = choice?.points ?? effectivePointsForHunt(hunt, hunters, selectedNames, planYear, currentYear);
    const firstChance = drawChanceNumber(hunt, points);
    const milestone = strategyMilestoneForHunt(hunt, points, 'Resident');
    const second = chooseSecondChoiceForYear({ species, weapon, strategy, firstChoice: hunt, hunters, planYear, prefs });
    seen.add(key);
    choices.push({
      hunt,
      selectedHunterNames: selectedNames,
      points,
      firstChance: formatChance(firstChance),
      secondChoice: second?.hunt || null,
      secondChance: formatChance(second?.chance),
      strategyPhase: milestone.phase,
      randomPath: milestone.randomLabel,
      preferencePath: milestone.preferenceLabel,
      crossoverPoint: milestone.crossoverLabel,
      targetPointLevel: milestone.targetLabel,
      label: label || recommendedForLabel({ year: planYear, strategyPhase: milestone.phase }),
      reason: `${milestone.summary} ${second?.hunt ? `Recommended second choice: ${second.hunt.huntNumber}.` : 'No strong second-choice match found.'}`
    });
  }
  if (firstChoice?.huntNumber) addChoice({ hunt: firstChoice, selectedHunters: hunters.filter((h) => h.selected).map((h) => h.name) }, 'Recommended first choice');
  for (let i = 0; i < 12 && choices.length < 5; i += 1) {
    const picked = chooseFirstChoiceForYear({ species, weapon, strategy, targetHunts, hunters, planYear, currentYear, prefs: { ...prefs, refreshOffset: i } });
    addChoice(picked, i === 0 ? 'Best fit' : `Option ${choices.length + 1}`);
  }
  const avgPoints = partyAverage(hunters, species, planYear);
  if (choices.length < 5) {
    filterHunts({ species, weapon, query: '', avgPoints, plannerMode: true, bagFilter: prefs.bagFilter || 'All' })
      .filter((hunt) => !hunt.isGeneral)
      .filter((hunt) => !seen.has(String(hunt.huntNumber).toUpperCase()))
      .filter((hunt) => !isAiExcludedHunt(hunt, hunters.filter((h) => h.selected)))
      .map((hunt) => {
        const combo = bestHunterComboForHunt(hunt, hunters, hunters.filter((h) => h.selected).map((h) => h.name), planYear, currentYear, strategy, prefs);
        if (!selectedHuntersCanUseWeaponForHunt(hunt, hunters, combo.names)) return null;
        return { hunt, selectedHunters: combo.names, points: combo.points, score: scoreAiHunt(hunt, combo.points, strategy, false, prefs) };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .forEach((row) => { if (choices.length < 5) addChoice(row, `Option ${choices.length + 1}`); });
  }
  return choices.slice(0, 5);
}

function buildAiPlanRows({ hunters, targetHunts, planLength, strategy, selectedSpecies, selectedWeapon, currentYear, prefs = {} }) {
  const years = PLAN_YEARS.slice(0, planLength === '10 years' ? 10 : 5);
  const speciesList = planSpeciesList(selectedSpecies, prefs);
  const rows = [];
  const usedPlanHunts = {};
  let virtualHunters = cloneHuntersForPlan(hunters);
  years.forEach((planYear) => {
    let likelyDrawsThisYear = 0;
    speciesList.forEach((species) => {
      const refreshOffset = Number((prefs.refreshOffsets || {})[`${planYear}-${species}`] || 0);
      const key = `${planYear}-${species}`;
      const overrideNames = Array.isArray(prefs.yearHunterSelections?.[key]) && prefs.yearHunterSelections[key].length ? prefs.yearHunterSelections[key] : null;
      const lockedApp = (prefs.lockedApplications || []).find((app) => app.planYear === String(planYear) && app.species === species && app.firstChoice);
      const strategyLockedAsDrawn = !!(prefs.lockedStrategyYears || {})[key];
      const lockedNames = lockedApp?.selectedHunters?.length ? lockedApp.selectedHunters : null;
      const activeVirtualHunters = (lockedNames || overrideNames) ? virtualHunters.map((h) => ({ ...h, selected: (lockedNames || overrideNames).includes(h.name) })) : virtualHunters;
      const first = lockedApp
        ? { hunt: lookupHuntByCode(lockedApp.firstChoice, species), selectedHunters: lockedNames || activeVirtualHunters.filter((h) => h.selected).map((h) => h.name), isTarget: true, targetInfo: null, waitReason: '' }
        : chooseFirstChoiceForYear({ species, weapon: selectedWeapon, strategy, targetHunts, hunters: activeVirtualHunters, planYear, currentYear, prefs: { ...prefs, refreshOffset, priorPlanHunts: usedPlanHunts } });
      const firstChoice = first.hunt;
      const selectedNames = lockedNames || overrideNames || first.selectedHunters || activeVirtualHunters.filter((h) => h.selected).map((h) => h.name);
      const firstPoints = firstChoice ? effectivePointsForHunt(firstChoice, activeVirtualHunters, selectedNames, planYear, currentYear) : 0;
      const firstChance = firstChoice ? drawChanceNumber(firstChoice, firstPoints) : null;
      const primaryStrategyHunt = firstChoice || first.targetInfo?.hunt || null;
      const primaryStrategyPoints = firstChoice ? firstPoints : (first.targetInfo?.points ?? partyAverage(activeVirtualHunters, species, planYear));
      const strategyMilestone = strategyMilestoneForHunt(primaryStrategyHunt, primaryStrategyPoints, 'Resident');
      const second = chooseSecondChoiceForYear({ species, weapon: selectedWeapon, strategy, firstChoice, hunters: activeVirtualHunters, planYear, prefs });
      const secondChoice = second?.hunt || null;
      const backupPool = filterHunts({ species, weapon: selectedWeapon, query: '', avgPoints: firstPoints, plannerMode: false, bagFilter: prefs.bagFilter || 'All' })
        .filter((hunt) => String(hunt.huntNumber) !== String(firstChoice?.huntNumber) && String(hunt.huntNumber) !== String(secondChoice?.huntNumber))
        .filter((hunt) => !isAiExcludedHunt(hunt, activeVirtualHunters.filter((h) => selectedNames.includes(h.name))))
        .filter((hunt) => !isRejectedHuntForPlanner(hunt, prefs))
        .filter((hunt) => secondChoiceChanceNumber(hunt) >= SECOND_CHOICE_MIN_DRAW_CHANCE);
      const backup = backupPool[0] || null;
      const pointKey = POINT_KEYS[species];
      const threshold = STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD;
      const capacityFull = shouldCoordinateSpecies(prefs) && likelyDrawsThisYear >= maxMajorControlledHuntsPerYear(prefs);
      const strategyRecommendedDraw = !!(firstChoice && !lockedApp && !strategyLockedAsDrawn && firstChance !== null && firstChance >= threshold && !capacityFull);
      const lockedAsDrawn = !!(((lockedApp || strategyLockedAsDrawn) && firstChoice) || strategyRecommendedDraw);
      const lockedDrawChanceMeetsThreshold = lockedAsDrawn && firstChance !== null && firstChance >= threshold;
      const userLockedTreatAsDrawn = !!((lockedApp || strategyLockedAsDrawn) && firstChoice);
      const resetNames = (lockedDrawChanceMeetsThreshold || userLockedTreatAsDrawn) ? selectedNames : [];
      const mentorDecision = firstChoice ? mentorUseDecisionForDraw(firstChoice, activeVirtualHunters, selectedNames, planYear, currentYear, threshold) : { mentorUsedNames: [] };
      const mentorUsedNames = resetNames.length ? mentorDecision.mentorUsedNames : [];
      const simulatedHunterPoints = activeVirtualHunters
        .filter((h) => selectedNames.includes(h.name))
        .map((h) => ({ name: h.name, points: pointKey ? pointValue(h.points?.[pointKey]) : firstPoints }));
      const targetDrawText = first.targetInfo?.calc?.estimatedDrawYear ? String(first.targetInfo.calc.estimatedDrawYear) : 'N/A';
      const demandNotes = activeVirtualHunters.some((h) => h.youthHunter && Number(h.age) >= 9 && Number(h.age) <= 17) ? youthPreferencePointTagNotes(firstChoice || secondChoice, activeVirtualHunters, selectedNames) : 'N/A';
      const mentorNotes = firstChoice ? youthMentorStrategyNote(firstChoice, activeVirtualHunters, selectedNames, planYear, currentYear, threshold) : 'N/A';
      const youthNotes = [mentorNotes, demandNotes].filter((note) => note && note !== 'N/A').join(' | ') || 'N/A';
      const topChoices = buildTopApplicationChoicesForYear({ species, weapon: selectedWeapon, strategy, targetHunts, hunters: activeVirtualHunters, planYear, currentYear, prefs: { ...prefs, refreshOffset, priorPlanHunts: usedPlanHunts }, firstChoice });
      rows.push({
        year: planYear,
        species,
        firstChoice,
        choices: topChoices,
        secondChoice,
        backup,
        huntersAssigned: selectedNames.join(', ') || 'N/A',
        selectedHunterNames: selectedNames,
        simulatedHunterPoints,
        ourPoints: firstPoints,
        partyLeader: selectedNames[0] || 'N/A',
        weapon: firstChoice ? displayWeaponType(firstChoice.weaponType) : weaponSelectionLabel(selectedWeapon),
        bagLimit: firstChoice?.bagLimit || 'N/A',
        firstChance: formatChance(firstChance),
        secondChance: formatChance(second?.chance),
        backupChance: formatChance(backup ? secondChoiceChanceNumber(backup) : null),
        targetYear: first.isTarget ? targetDrawText : (first.targetInfo ? targetDrawText : 'N/A'),
        strategyPhase: strategyMilestone.phase,
        randomPath: strategyMilestone.randomLabel,
        preferencePath: strategyMilestone.preferenceLabel,
        crossoverPoint: strategyMilestone.crossoverLabel,
        targetPointLevel: strategyMilestone.targetLabel,
        drawStatus: firstChoice ? `${lockedApp || strategyLockedAsDrawn ? 'Locked as Drawn choice: ' : 'First choice: '}${formatChance(firstChance)} at ${firstPoints} pts. Preference path: ${strategyMilestone.preferenceLabel}. Random path: ${strategyMilestone.randomLabel}. Second choice: ${secondChoice ? formatChance(second?.chance) : 'N/A'}.` : `${first.waitReason || 'Point Only / Wait this year.'}${secondChoice ? ` Recommended second choice while building points: ${secondChoice.huntNumber} (${formatChance(second?.chance)}).` : ''}`,
        pointImpact: firstChoice ? (resetNames.length ? `${strategyRecommendedDraw ? 'Projected draw' : 'Locked/selected draw'} with ${formatChance(firstChance)} chance: ${selectedNames.join(', ')} reset to 0 ${species} points for ${Number(planYear) + 1}.${mentorUsedNames.length ? ` Mentor points used by ${mentorUsedNames.join(', ')} reset to 0, then rebuild only during remaining eligible youth years.` : ' Mentor points are held if they were not needed.'} Second choice does not reset points.` : lockedAsDrawn ? `Locked, but not treated as drawn because the first-choice chance is ${formatChance(firstChance)}. Points carry forward and gain 1 for ${Number(planYear) + 1}.` : `Projected not drawn: ${selectedNames.join(', ')} gain 1 ${species} point for ${Number(planYear) + 1}. Mentor points are not spent unless the first-choice tag is drawn. Second choice does not reset points.`) : `Point-building year: ${selectedNames.join(', ')} gain 1 ${species} point for ${Number(planYear) + 1}. Second choice can still draw without burning points.`,
        reason: `${lockedApp || strategyLockedAsDrawn ? (resetNames.length ? 'Selected/locked first-choice hunt: Strategy treats this as the tag draw year and resets only the selected hunter/party to 0 points the following year.' : 'Locked but below draw threshold: Strategy keeps points because this is not reliable enough to treat as drawn.') : first.waitReason || (strategyRecommendedDraw ? '90%+ first-choice draw chance: Strategy projects this as drawn and correctly resets only the selected hunter/party points in the following year.' : (first.isTarget && firstChoice ? 'Best first choice based on your selected species, weapon, party points, and sliders.' : (first.targetInfo ? `Target hunt not ready yet. Projected target year: ${targetDrawText}. Best move may be to get a point and wait.` : `Strategy: ${strategy}. Year-by-year simulation based on available points and draw odds.`)))} ${strategyMilestone.summary}`,
        youthNotes,
        alternateNotes: secondChoice ? `${secondChoice.huntNumber} is included because its second-choice estimate is 30%+ and drawing second choice does not burn points.` : 'No second-choice hunt found at 30%+ after first-choice demand.'
      });
      if (firstChoice) {
        const usedKey = `${species}:${firstChoice.huntNumber}`;
        usedPlanHunts[usedKey] = Number(usedPlanHunts[usedKey] || 0) + 1;
      }
      if (secondChoice) {
        const usedSecondKey = `${species}:${secondChoice.huntNumber}`;
        usedPlanHunts[usedSecondKey] = Number(usedPlanHunts[usedSecondKey] || 0) + 0.5;
      }
      if (resetNames.length) likelyDrawsThisYear += 1;
      if (pointKey) virtualHunters = advancePlanYear(virtualHunters, resetNames, pointKey, mentorUsedNames);
    });
  });
  return rows;
}

function pointWasteText(points, hunt) {
  const target = getCurrentDrawLevel(hunt);
  const p = Number(points);
  if (!hunt || target === null || !Number.isFinite(p)) return 'N/A';
  const waste = p - Number(target);
  if (waste <= 0) return 'No point waste flagged';
  return `Point Waste: +${Number(waste.toFixed(1))} points above expected draw level`;
}

function premiumConflictText(rows) {
  const byYearHunter = {};
  (rows || []).forEach((row) => {
    const level = getCurrentDrawLevel(row.firstChoice) || 0;
    if (!row.firstChoice || level < 7 || !['Buck Deer', 'Elk'].includes(row.species)) return;
    String(row.huntersAssigned || '').split(',').map((v) => v.trim()).filter(Boolean).forEach((name) => {
      const key = `${row.year}-${name}`;
      byYearHunter[key] = byYearHunter[key] || new Set();
      byYearHunter[key].add(row.species);
    });
  });
  const conflicts = Object.entries(byYearHunter).filter(([, set]) => set.has('Buck Deer') && set.has('Elk')).map(([key]) => key.replace('-', ' '));
  return conflicts.length ? `Premium deer/elk conflict: ${conflicts.join('; ')}.` : 'No premium deer/elk conflict flagged';
}

return { YEARS, PLAN_YEARS, AI_STRATEGIES, AI_POINT_STRATEGIES, AI_GROUP_STYLES, AI_HUNT_STYLES, AI_LOCATION_STYLES, AI_SEASON_STYLES, AI_HUNTER_TYPES, displayWeaponType, hunterShortName, bagFiltersForSpecies, asWeaponList, oneWeaponMatches, weaponMatches, toggleWeaponSelection, weaponSelectionLabel, hunterWeaponPreferences, hunterCanUseWeaponForHunt, selectedHuntersCanUseWeaponForHunt, asBagList, toggleBagSelection, normalizeBagText, oneBagMatches, bagMatches, normalizeSearchCode, SEARCH_SHORT_FORMS, SEARCH_LONG_WORDS, searchWords, searchWordCache, huntSearchWords, shortFormIncludes, huntMatchesSearch, searchRank, targetSortValue, assignedTargetSortValue, elkBullThenOneRank, isAntlerlessHunt, bagSelectionTargetsAntlerless, shouldSortAntlerlessToBottom, filterHunts, numericValue, tagsValue, currentTags, currentTagsYear, getAreaKey, parseSeasonStart, sameSeasonDates, parseSeasonRange, seasonOverlapDays, seasonLengthDays, getRelatedHunts, totalTagsFor, getLegacyUnitMatchesForHunt, getHuntOverlapUnitNumbers, isDeerPressureSpecies, getOverlapPressureHunts, parsePercentValue, getPublicLandPercentForHunt, isTraditionalBowOnlyHunt, isAiExcludedHunt, huntRejectionKey, isRejectedHuntForPlanner, getDrawHistoryText, formatHunterPointsLine, plainEnglishDrawNote, youthMentorStrategyNote, getSuccessNumber, findBetterPathOptions, makeEmptyPlanEntry, collectLockedDrawApplications, getPlanEntry, lookupHuntByCode, safePlanCodeValue, drawChanceTextForPlanChoice, drawChanceTextForPlanChoiceWithMentorFlag, secondChoiceChanceTextForPlanChoice, combinedDrawChanceText, cloneHuntersForPlan, wantsSecondChoiceWhileBuilding, shouldCoordinateSpecies, maxMajorControlledHuntsPerYear, planSpeciesList, huntRepeatPenalty, recommendedForLabel, aiDrawThreshold, prefIncludes, prefIsAll, bestPreferenceScore, huntStylePreferenceScore, seasonPreferenceScore, scoreAiHunt, hunterNameCombos, bestHunterComboForHunt, normalizedSuccessPercent, targetLevelForStrategy, isTrophyStrategy, isDrawAsapStrategy, isBalancedStrategy, desiredBalancedIntervalYears, pointBandScore, findAutoBuildTargetForYear, chooseFirstChoiceForYear, chooseSecondChoiceForYear, buildTopApplicationChoicesForYear, buildAiPlanRows, pointWasteText, premiumConflictText };
}

/** Names copied from app/App.js (in source order). */
export const CORE_NAMES = ["YEARS","PLAN_YEARS","AI_STRATEGIES","AI_POINT_STRATEGIES","AI_GROUP_STYLES","AI_HUNT_STYLES","AI_LOCATION_STYLES","AI_SEASON_STYLES","AI_HUNTER_TYPES","displayWeaponType","hunterShortName","bagFiltersForSpecies","asWeaponList","oneWeaponMatches","weaponMatches","toggleWeaponSelection","weaponSelectionLabel","hunterWeaponPreferences","hunterCanUseWeaponForHunt","selectedHuntersCanUseWeaponForHunt","asBagList","toggleBagSelection","normalizeBagText","oneBagMatches","bagMatches","normalizeSearchCode","SEARCH_SHORT_FORMS","SEARCH_LONG_WORDS","searchWords","searchWordCache","huntSearchWords","shortFormIncludes","huntMatchesSearch","searchRank","targetSortValue","assignedTargetSortValue","elkBullThenOneRank","isAntlerlessHunt","bagSelectionTargetsAntlerless","shouldSortAntlerlessToBottom","filterHunts","numericValue","tagsValue","currentTags","currentTagsYear","getAreaKey","parseSeasonStart","sameSeasonDates","parseSeasonRange","seasonOverlapDays","seasonLengthDays","getRelatedHunts","totalTagsFor","getLegacyUnitMatchesForHunt","getHuntOverlapUnitNumbers","isDeerPressureSpecies","getOverlapPressureHunts","parsePercentValue","getPublicLandPercentForHunt","isTraditionalBowOnlyHunt","isAiExcludedHunt","huntRejectionKey","isRejectedHuntForPlanner","getDrawHistoryText","formatHunterPointsLine","plainEnglishDrawNote","youthMentorStrategyNote","getSuccessNumber","findBetterPathOptions","makeEmptyPlanEntry","collectLockedDrawApplications","getPlanEntry","lookupHuntByCode","safePlanCodeValue","drawChanceTextForPlanChoice","drawChanceTextForPlanChoiceWithMentorFlag","secondChoiceChanceTextForPlanChoice","combinedDrawChanceText","cloneHuntersForPlan","wantsSecondChoiceWhileBuilding","shouldCoordinateSpecies","maxMajorControlledHuntsPerYear","planSpeciesList","huntRepeatPenalty","recommendedForLabel","aiDrawThreshold","prefIncludes","prefIsAll","bestPreferenceScore","huntStylePreferenceScore","seasonPreferenceScore","scoreAiHunt","hunterNameCombos","bestHunterComboForHunt","normalizedSuccessPercent","targetLevelForStrategy","isTrophyStrategy","isDrawAsapStrategy","isBalancedStrategy","desiredBalancedIntervalYears","pointBandScore","findAutoBuildTargetForYear","chooseFirstChoiceForYear","chooseSecondChoiceForYear","buildTopApplicationChoicesForYear","buildAiPlanRows","pointWasteText","premiumConflictText"];
/** Pack names the core reads. */
export const CORE_PACK_NAMES = ["APP_NAME","BAG_FILTERS_BY_SPECIES","POINT_KEYS","SECOND_CHOICE_MIN_DRAW_CHANCE","SPECIES","STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD","advancePlanYear","calculateTargetDrawYear","drawChanceNumber","effectivePointsForHunt","effectivePointsForHuntWithMentorFlag","estimateDrawForHuntWithPoints","formatChance","getCanonicalHunt","getCurrentDrawLevel","getPointCreepValue","isBigThreeElkHunt","isRandomDrawHunt","isSecondChoiceViable","mentorUseDecisionForDraw","partyAverage","planningOddsForResidency","pointValue","randomOddsSummaryForHunt","secondChoiceChanceNumber","strategyMilestoneForHunt","strategyRandomChanceNumber","targetPointDisplayFromProjection","unitNumberFromLegacyHuntNumber","usablePointsForHunterSpecies","youthPreferencePointTagNotes"];
