// States whose agency keeps points per license type, where one "Elk" box would not say which points it means. Montana:
// MyFWP lists "Elk Permit (5 points)" and "Elk B License (1 point)", and a drawing uses only its own license's points
// (FWP deletes points "for that specific license type"). So these states get one box per license, in the agency's own
// words, on every page: My Points, the dashboard, both planners' box lists, the Hunt Explorer and Compare.
//
// The numbers are kept as { MT: { 'MT-BONUS-SQUARED.TYPE': { 'elk permit': 5 } } }, the Hunt Explorer's own keys
// (src/finder-rules.mjs). A number saved earlier for the animal alone ({ 'MT-BONUS-SQUARED': { elk: 5 } }) stood for
// all its licenses; it is read that way, and becomes one number per license the first time one of them is changed.

export const LICENSE_POINTS = {
  MT: {
    system: 'MT-BONUS-SQUARED',
    id: 'MT-BONUS-SQUARED.TYPE',
    // [key, FWP's name on the application, the animal's name in the planner's point system]
    types: [
      ['deer permit', 'Deer Permit', 'deer'], ['deer b license', 'Deer B License', 'deer'],
      ['elk permit', 'Elk Permit', 'elk'], ['elk b license', 'Elk B License', 'elk'],
      ['antelope license', 'Antelope License', 'pronghorn'], ['antelope b license', 'Antelope B License', 'pronghorn'],
    ],
    // One license each, so the number stays under the animal; only the name shown is FWP's.
    names: { moose: 'Moose License', 'bighorn sheep': 'Bighorn Sheep License', 'mountain goat': 'Mountain Goat License', 'black bear': 'Black Bear Permit', swan: 'Swan Special License' },
    // One balance for several licenses: one box, [its name, the licenses it covers].
    shared: { 'MT-NR-COMBO-PREF': ['Nonresident Combination License', 'Big Game, Elk or Deer Combination'] },
    help: 'Each box is one FWP license or permit. On MyFWP, open “Base Bonus and Preference Points” and copy each number into the box with the same name. FWP keeps them apart: Elk Permit points don’t count for an Elk B License.',
  },
};

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const clone = (x) => JSON.parse(JSON.stringify(x));

/** The agency's name for a box ("Elk Permit"), or '' where the state has no license names of its own. */
export function licenseLabel(systemId, key) {
  const t = Object.values(LICENSE_POINTS).find((x) => x.id === systemId || x.system === systemId);
  if (!t || !key) return '';
  return systemId === t.id ? (t.types.find(([k]) => k === key) || [])[1] || '' : t.names[key] || '';
}

/** [key, value] pairs of a state's license points in the agency's order; any other system's as they are. */
export function inLicenseOrder(systemId, entries) {
  const t = Object.values(LICENSE_POINTS).find((x) => x.id === systemId);
  const at = (k) => t.types.findIndex(([key]) => key === k);
  return t ? [...entries].sort(([a], [b]) => at(a) - at(b)) : entries;
}

/** A balance several licenses share: { label, about }, or null. */
export function sharedBalance(systemId) {
  const hit = Object.values(LICENSE_POINTS).map((t) => t.shared[systemId]).find(Boolean);
  return hit ? { label: hit[0], about: hit[1] } : null;
}

/** The license type a hunt is drawn under ("elk permit"), from the names on its draws, or null. */
export function licenseTypeOf(st, draws) {
  const t = LICENSE_POINTS[st];
  if (!t) return null;
  for (const d of draws || []) { const hit = t.types.find(([, name]) => name === d.license_type_on_application); if (hit) return hit[0]; }
  return null;
}

/** A state's points with any number kept for the animal alone written out for each of its licenses (never over one already set). */
export function splitLicensePoints(st, points) {
  const t = LICENSE_POINTS[st];
  const old = t && points && points[t.system];
  if (!isObj(old) || !t.types.some(([, , animal]) => animal in old)) return points;
  const p = clone(points);
  const own = isObj(p[t.id]) ? p[t.id] : {};
  for (const [key, , animal] of t.types) if (typeof old[animal] === 'number' && own[key] === undefined) own[key] = old[animal];
  for (const [, , animal] of t.types) delete p[t.system][animal];
  if (!Object.keys(p[t.system]).length) delete p[t.system];
  if (Object.keys(own).length) p[t.id] = own;
  return p;
}

/** One animal's box as one box per license: [{ system, species, label, value }]; null when the animal needs no split. */
export function licenseBoxes(st, sys, animal, points) {
  const t = LICENSE_POINTS[st];
  if (!t || sys.system_id !== t.system) return null;
  const mine = t.types.filter(([, , a]) => a === animal);
  if (!mine.length) return null;
  const held = (splitLicensePoints(st, points) || {})[t.id] || {};
  return mine.map(([key, label]) => ({ system: { ...sys, system_id: t.id }, species: key, label, value: typeof held[key] === 'number' ? held[key] : null }));
}

/** Boxes named for the agency's licenses, under the kind of point, in the order the agency's page lists them: [{ title, list }]. */
export function pointGroups(st, boxes) {
  if (!LICENSE_POINTS[st]) return [{ title: '', list: boxes }];
  const pref = (b) => b.system.kind === 'preference';
  return [{ title: 'Bonus points', list: boxes.filter((b) => !pref(b)) }, { title: 'Preference points', list: boxes.filter(pref) }].filter((g) => g.list.length);
}

/* The planner's engine reads one number per point system and animal, so for it each license is a system of its own. */
const engineId = (t, key) => `${t.system}.${key.replace(/ /g, '-')}`;

/** A joined bundle whose hunts name their own license's points. The engine and its data stay the app's. */
export function licenseBundle(bundle) {
  const t = LICENSE_POINTS[bundle.state];
  const systems = (bundle.planner && bundle.planner.point_systems) || [];
  const base = t && systems.find((s) => s.system_id === t.system);
  if (!base) return bundle;
  for (const h of bundle.hunts) {
    const key = licenseTypeOf(bundle.state, h.draws);
    if (key) h.features = { ...(h.features || {}), point_system_id: engineId(t, key) };
  }
  // FWP's seven-year wait is for moose, sheep and goat (waiting_period_applies_to), so none of these licenses has it.
  const own = t.types.map(([key, label, animal]) => ({ ...base, system_id: engineId(t, key), agency_name: `${label} bonus point`, applies_to: { ...base.applies_to, species: [animal] }, waiting_period_years: null }));
  bundle.planner = { ...bundle.planner, point_systems: [...systems, ...own] };
  return bundle;
}

/** The profile as licenseBundle's systems read it. A copy: the stored profile keeps the site's own keys. */
export function licenseProfile(profile) {
  const next = clone(profile);
  for (const h of next.hunters || []) {
    for (const [st, t] of Object.entries(LICENSE_POINTS)) {
      if (!h.points || !h.points[st]) continue;
      const { [t.id]: own, ...rest } = splitLicensePoints(st, h.points[st]);
      for (const [key] of t.types) if (own && typeof own[key] === 'number') rest[engineId(t, key)] = own[key];
      h.points[st] = rest;
    }
  }
  return next;
}
