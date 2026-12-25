// The states the Hunt Finder searches (data-states on /hunts/): Oregon and Idaho from their app packs
// (data/states/<slug>, /data/<slug>/<year>.json), and every western state whose imported data is in this build
// (src/western-data.mjs, /data/w/<slug>/index.json). A western state's list loads only when it is picked.
import { WESTERN } from './western-slugs.mjs';
import { westernState } from './western-data.mjs';
import { agencyName } from './western-agency.mjs';

// planner/normalize.js stateHasNoPoints (copied unchanged): a state with no points has point systems and not one of
// them is a points kind or says how many points a year can be earned.
const POINT_KINDS = /^(preference|bonus|bonus_squared|weighted|hybrid)$/;
export function stateHasNoPoints(planner) {
  const sys = planner && Array.isArray(planner.point_systems) ? planner.point_systems : [];
  if (!sys.length) return false;
  return sys.every((p) => !POINT_KINDS.test(String(p.kind || '').toLowerCase()) && (p.points_per_year_max === null || p.points_per_year_max === undefined));
}

/**
 * [{ slug, name, abbr, hasPoints, species, dataYear, source: "app" | "western", agency, count }].
 * `appStates`: the app-pack states with hunt data (pages.mjs passes LIVE_STATES that have /data files).
 */
export function finderStates(appStates, { dataYearOf = () => null, huntCount = () => 0 } = {}) {
  const out = [];
  const western = new Set(WESTERN.map((w) => w.slug));
  for (const s of appStates) {
    if (western.has(s.slug) || !huntCount(s.slug)) continue; // a western slug is served by its western list
    out.push({ slug: s.slug, name: s.name, abbr: s.abbr || null, hasPoints: !!s.hasPoints, species: s.species || [], dataYear: dataYearOf(s), source: 'app', agency: s.agency || null, count: huntCount(s.slug) });
  }
  for (const w of WESTERN) {
    const st = westernState(w.slug);
    if (!st || !st.hunts.length) continue;
    out.push({
      slug: w.slug,
      name: w.name,
      abbr: w.st.toUpperCase(),
      hasPoints: !stateHasNoPoints(st.plannerPublic),
      species: [],
      dataYear: Math.max(...st.hunts.map((h) => Number(h.year) || 0)) || null,
      source: 'western',
      agency: agencyName(w.slug, (st.manifest && st.manifest.agency) || (st.plannerPublic && st.plannerPublic.agency)),
      count: st.hunts.filter((h) => h.current !== false).length, // the Hunt Finder leaves out earlier hunt numbers
    });
  }
  return out;
}
