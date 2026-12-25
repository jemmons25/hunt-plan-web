// dist/data/w/<slug>/list.json: the hunt lists as the Hunt Explorer, Search and Draw Odds load them (public/js/hunt-data.js).
// The same public records as /data/w/<slug>/index.json and /data/<state>/<year>.json, packed by column (public/js/pack.js).
// Oregon's and Idaho's leave out the long texts and tables only one hunt's own details show: those come from /api/hunt
// when a hunt is opened. Nothing else is dropped, so every count, filter and sort reads the same values.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { packRows } from '../public/js/pack.js';

/** `details` fields no list, filter, sort or card reads (tests/list-emit.test.mjs checks the pages' code against it). */
export const LONG_DETAILS = Object.freeze(['idfgLandByManager', 'idfgLandByManagerNote', 'agencySource', 'agencyWeaponSource', 'huntYearNote', 'zoneTagLimits2027', 'boundaryDescription', 'officialDescriptionFull', 'officialDescriptionPreview',
  'officialDescriptionTitle', 'officialDescriptionSource', 'tmaDetails', 'tmaMapUrl', 'legacyHunts', 'legacySummary', 'wildernessDetails', 'wildernessRules', 'accessNotes', 'restrictionNotes',
  'nonResidentTagLimitsByUnit', 'zoneTagLimits2026', 'huntableLandText', 'conditionalAccessText', 'deerTransitionNote', 'deerHerdDataNote', 'herdObjectiveStatus', 'mapSourceUrl', 'travelManagementArea']);

const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const write = (f, v) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(v)); };

/** An app state's list: `details` in its own packed table beside the rows. */
export function appList(doc) {
  const { hunts, ...meta } = doc;
  return {
    ...meta,
    hunts: packRows(hunts.map(({ details, ...h }) => h)),
    details: packRows(hunts.map((h) => Object.fromEntries(Object.entries(h.details || {}).filter(([k]) => !LONG_DETAILS.includes(k))))),
  };
}
export function westernList(doc) {
  return { ...doc, hunts: packRows(doc.hunts), earlier: packRows(doc.earlier || []) };
}

/** Called by build.mjs once dist/data holds every list. */
export function emitLists(out) {
  const done = [];
  const w = join(out, 'data', 'w', 'index.json');
  for (const slug of existsSync(w) ? read(w).states : []) {
    write(join(out, 'data', 'w', slug, 'list.json'), westernList(read(join(out, 'data', 'w', slug, 'index.json'))));
    done.push(slug);
  }
  const index = join(out, 'data', 'index.json');
  for (const [slug, years] of Object.entries(existsSync(index) ? read(index).states : {})) {
    if (done.includes(slug)) continue;
    write(join(out, 'data', 'w', slug, 'list.json'), appList(read(join(out, 'data', slug, `${Math.max(...years)}.json`))));
    done.push(slug);
  }
  return done;
}
