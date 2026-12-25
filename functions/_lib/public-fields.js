// Public (free) vs paid fields for the API. A copy of src/data.mjs PUBLIC_FIELDS / PUBLIC_DETAIL_FIELDS /
// publicFields() / slugify(): src/data.mjs uses node:fs and cannot be bundled into Pages Functions.
// tests/api.test.mjs asserts that this copy equals src/data.mjs — change both together (docs/APP-DATA.md).

export const PUBLIC_FIELDS = [
  'id', 'huntKey', 'state', 'year', 'huntCode', 'name', 'species', 'weapon',
  'residency', 'units', 'seasonStart', 'seasonEnd', 'bagLimit', 'tags', 'sourceIds',
];

export const PUBLIC_DETAIL_FIELDS = new Set([
  'huntNumber', 'huntName', 'huntNameNote', 'species', 'speciesAgency', 'series', 'pointKey', 'state',
  'unitNumber', 'unitName', 'unitCodes', 'huntArea', 'huntAreaCode', 'elkZone', 'elkTag',
  'weaponType', 'weaponTypePrinted', 'agencyWeapon', 'agencyWeaponSource', 'bagLimit', 'seasonStart', 'seasonEnd', 'seasonDatesText', 'seasonDates', 'seasonType', 'season_windows', 'seasonWindows', 'huntYear', 'huntYearNote',
  'tagsIssued2026', 'tagsIssued2026Label', 'tagsIssued2026Source', 'tagsPrintedText',
  'nonResidentTagLimitsByUnit', 'zoneTagLimits2026', 'zoneTagLimits2027',
  'isGeneral', 'isNew', 'isYouth', 'isControlled', 'isExtraTagHunt', 'isOutfitterAllocated', 'isPrivateLandOnly',
  'closedToNonresidents', 'closedToNonresidentsNote', 'huntIdIsAgencyNumber',
  'regulationPage', 'sourcePage', 'sourceFile', 'agencySource', 'restrictionNotes', 'boundaryDescription',
  'specialRequirement', 'specialRequirementSource', 'cwdTestingRequired',
  'officialDescriptionTitle', 'officialDescriptionFull', 'officialDescriptionPreview', 'officialDescriptionSource', 'hasOfficialMap',
  'mapSourceUrl', 'tmaMapUrl', 'travelManagementArea', 'tmaDetails', 'accessNotes', 'conditionalAccessText',
  'publicLandText', 'huntableLandText', 'publicLandPercent', 'huntableLandPercent', 'idfgLandByManager', 'idfgLandByManagerNote',
  'wildernessDetails', 'wildernessAreaNames', 'wildernessRules',
  'legacyHunts', 'legacySummary', 'transitionSource', 'deerTransitionNote', 'newHuntHistoryNote',
  'deerHerdRangeName', 'deerHerdRangeCode', 'deerHerdDataNote', 'deerPopulation2022', 'deerGrowth5Year', 'deerConcernLevel',
  'bullCowRatio', 'buckDoeRatio', 'herdObjectiveStatus', 'estimatedElkPopulation', 'elkSurveyUnit', 'elkDataSource',
  'recapVideoKey', 'shownInApp',
]);
export const PUBLIC_DETAIL_PATTERNS = [/^(?:tagsAuthorized|residentTags|nonResidentTags|privateLandWarning|areaChangedFor)\d{4}$/];
export const isPublicDetail = (k) => PUBLIC_DETAIL_FIELDS.has(k) || PUBLIC_DETAIL_PATTERNS.some((re) => re.test(k));

/** Last year's point figures in Oregon's old-hunt notes ("old pts 5", oldPointLabel) are Pro: they are taken out here. */
const POINT_KEY = /point/i;
const freeOf = (v) => (Array.isArray(v) ? v.map(freeOf) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !POINT_KEY.test(k)).map(([k, x]) => [k, freeOf(x)])) : v);
function freeLegacy(k, v) {
  if (k === 'legacyHunts') return freeOf(v);
  const text = String(v ?? '').replace(/,?\s*old pts?\s+[^,;)]*/gi, '').replace(/\s*\(\s*\)/g, '');
  return /\bp(?:oin)?ts?\b/i.test(text) ? null : text;
}

export function publicDetails(details) {
  const out = {};
  if (!details || typeof details !== 'object') return out;
  for (const [k, v] of Object.entries(details)) if (isPublicDetail(k)) out[k] = k === 'legacyHunts' || k === 'legacySummary' ? freeLegacy(k, v) : v;
  return out;
}

/** Copy of a hunt (HuntYear or an index row) with only the free fields. */
export function publicFields(hunt) {
  const out = {};
  for (const key of PUBLIC_FIELDS) if (key in hunt) out[key] = hunt[key];
  if (hunt && hunt.details && typeof hunt.details === 'object') out.details = publicDetails(hunt.details);
  return out;
}

/** Same as src/data.mjs slugify: the file name of a hunt record ("ELK 1-100" → "elk-1-100"). */
export function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Same as src/data.mjs normalizeHuntCode: case, spaces, dashes, dots and underscores ignored. */
export function normalizeHuntCode(code) {
  return String(code ?? '').toUpperCase().replace(/[\s\-_.]+/g, '');
}
