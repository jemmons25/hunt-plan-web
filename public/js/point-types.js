// States whose agency keeps points per license or hunt category, where one "Elk" box would not say which points it means:
//   Montana     MyFWP lists "Elk Permit (5 points)" and "Elk B License (1 point)"; points go "for that specific license type"
//   Nevada      NAC 502.4188 lists the categories of "species, subspecies and gender"; none can be moved to another
//   Washington  "Points cannot be transferred between individuals or categories" (WDFW booklet, page 20)
//   Utah        R657-62-8(2)(b) lists limited-entry bear and restricted bear pursuit apart
// So these get one box per category, in the agency's own words, on every page: My Points, the dashboard, both planners'
// box lists, the Hunt Explorer and Compare.
//
// The numbers are kept as { MT: { 'MT-BONUS-SQUARED.TYPE': { 'elk permit': 5 } } }, the Hunt Explorer's own keys
// (src/finder-rules.mjs). A number saved earlier for the animal alone ({ 'MT-BONUS-SQUARED': { elk: 5 } }), or in Nevada
// for all big game ({ 'NV-BG-BONUS': 5 }), stood for all its categories; it is read that way, and becomes one number per
// category the first time one of them is changed.

/** One planner point system split by category. types: [key, the agency's name, the planner's animal, { res, special }]:
 * res 'R' where only residents may apply, special for categories only some hunters may use (youth, 65 and over …). */
const set = (system, types, more = {}) => ({ system, id: `${system}.TYPE`, types: types.map(([key, label, animal, o = {}]) => ({ key, label, animal, ...o })), ...more });
const named = (animal, names) => names.map((label) => [label.toLowerCase(), label, animal, /Hunters/.test(label) ? { special: true } : {}]);
const wa = (kind, animal, names) => set(`WA-SPECIAL-PERMIT-${kind}`, named(animal, names));
const byApplication = (hunt, field) => (hunt.draws || []).map((d) => d[field]).filter(Boolean).map((x) => x.toLowerCase());

/** Nevada's category from the hunt's printed name. Management and depredation hunts and special tags use no points. */
function nevadaCategory(hunt) {
  const name = String(hunt.name || '');
  if (/management|depredation|\btags?\b/i.test(name)) return [];
  const sp = hunt.species;
  // A junior mule deer application earns and uses antlered mule deer points (NAC 502.4187); the list has no junior category.
  const kind = /horns (?:longer|shorter) than ears/i.exec(name) || /any (?:ram|ewe|goat)|antlerless|antlered|spike|either sex/i.exec(name);
  return kind ? [`${sp} - ${kind[0].toLowerCase()}`] : [];
}

export const LICENSE_POINTS = {
  MT: {
    sets: [set('MT-BONUS-SQUARED', [
      ['deer permit', 'Deer Permit', 'deer'], ['deer b license', 'Deer B License', 'deer'],
      ['elk permit', 'Elk Permit', 'elk'], ['elk b license', 'Elk B License', 'elk'],
      ['antelope license', 'Antelope License', 'pronghorn'], ['antelope b license', 'Antelope B License', 'pronghorn'],
    ], { noWait: true })], // FWP's seven-year wait is for moose, sheep and goat (waiting_period_applies_to), none of these
    keysOf: (hunt) => byApplication(hunt, 'license_type_on_application'),
    // One license each, so the number stays under the animal; only the name shown is FWP's.
    names: { 'MT-BONUS-SQUARED': { moose: 'Moose License', 'bighorn sheep': 'Bighorn Sheep License', 'mountain goat': 'Mountain Goat License', 'black bear': 'Black Bear Permit', swan: 'Swan Special License' } },
    // One balance for several licenses: one box, [its name, the licenses it covers].
    shared: { 'MT-NR-COMBO-PREF': ['Nonresident Combination License', 'Big Game, Elk or Deer Combination'] },
    headings: true,
    help: 'Each box is one FWP license or permit. On MyFWP, open “Base Bonus and Preference Points” and copy each number into the box with the same name. FWP keeps them apart: Elk Permit points don’t count for an Elk B License.',
  },
  NV: {
    // The names NDOW prints over its hunts, one per category of NAC 502.4188 that has a hunt.
    sets: [set('NV-BG-BONUS', [
      ['mule deer - antlered', 'Mule Deer - Antlered', 'deer'],
      ['elk - antlered', 'Elk - Antlered', 'elk'], ['elk - antlerless', 'Elk - Antlerless', 'elk'], ['elk - spike', 'Elk - Spike', 'elk', { res: 'R' }],
      ['pronghorn - horns longer than ears', 'Antelope - Horns longer than ears', 'pronghorn'], ['pronghorn - horns shorter than ears', 'Antelope - Horns shorter than ears', 'pronghorn', { res: 'R' }],
      ['desert bighorn sheep - any ram', 'Nelson (Desert) Bighorn Sheep - Any Ram', 'bighorn sheep'], ['desert bighorn sheep - any ewe', 'Nelson (Desert) Bighorn Sheep - Any Ewe', 'bighorn sheep'],
      ['california bighorn sheep - any ram', 'California Bighorn Sheep - Any Ram', 'bighorn sheep'], ['rocky mountain bighorn sheep - any ram', 'Rocky Mountain Bighorn Sheep - Any Ram', 'bighorn sheep', { res: 'R' }],
      ['mountain goat - any goat', 'Mountain Goat - Any Goat', 'mountain goat'], ['moose - antlered', 'Moose - Antlered', 'moose', { res: 'R' }], ['black bear - either sex', 'Black Bear - Either Sex', 'bear'],
    ], { was: { 'mule deer - antlered (junior)': 'mule deer - antlered', 'pronghorn - horns shorter than ears (junior)': 'pronghorn - horns shorter than ears' } })],
    keysOf: nevadaCategory,
    help: 'Each box is one NDOW hunt category, and NDOW keeps its points apart: Elk - Antlered points don’t count for Elk - Antlerless. Junior mule deer hunts use your Mule Deer - Antlered points.',
  },
  WA: {
    sets: [
      wa('DEER', 'deer', ['Quality Deer', 'Buck Deer', 'Antlerless Deer', 'Second Deer', 'Deer - Youth Hunters', 'Deer Hunters - 65 and Over', 'Deer - Disabled Hunters', 'Deer - Master Hunters']),
      wa('ELK', 'elk', ['Quality Elk', 'Bull Elk', 'Antlerless Elk', 'Elk - Youth Hunters', 'Elk - Hunters 65 and Over', 'Elk - Disabled Hunters', 'Elk - Master Hunters']),
      wa('MOUNTAIN-GOAT', 'mountain goat', ['Goat']),
      wa('MOOSE', 'moose', ['Antlered Bull Moose Only', 'Antlerless Moose', 'Moose - Youth Hunters', 'Moose - Hunters 65 and Over', 'Moose - Disabled Hunters']),
      wa('BIGHORN-SHEEP', 'bighorn sheep', ['Sheep Any Ram', 'Sheep Ewe', 'Sheep - Juvenile Ram', 'Sheep - Youth Hunters', 'Sheep - Disabled Hunters (Ewe Only)', 'Sheep - Disabled Hunters (Juvenile Ram Only)']),
      wa('TURKEY', 'turkey', ['Fall Turkey']),
    ],
    keysOf: (hunt) => byApplication(hunt, 'application_type'),
    special: 'Youth, 65 and over, disabled and master hunter categories',
    help: 'Each box is one WDFW special permit category, and WDFW keeps its points apart: Quality Elk points don’t count for Bull Elk.',
  },
  UT: {
    sets: [set('UT-BONUS-BEAR', [['limited-entry bear', 'Limited-entry bear', 'black bear'], ['black bear pursuit', 'Restricted bear pursuit', 'black bear']])],
    keysOf: (hunt) => ((hunt.draws || []).some((d) => /^UT-BEAR-\d{4}$/.test(d.draw_id || '')) ? [/pursue, but not kill/i.test(hunt.bag_limit || '') ? 'black bear pursuit' : 'limited-entry bear'] : []),
  },
};

/** Utah keeps up to three kinds of points for one animal: which kind a system holds, in plain words, or ''. */
export const pointKind = (systemId) => (/^UT-/.test(systemId) ? (/ANTLERLESS/.test(systemId) ? 'antlerless' : /GENERAL/.test(systemId) ? 'general season' : /-LE(-|$)/.test(systemId) ? 'limited entry' : /OIAL/.test(systemId) ? 'once in a lifetime' : '') : '');

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const clone = (x) => JSON.parse(JSON.stringify(x));
const SETS = Object.values(LICENSE_POINTS).flatMap((t) => t.sets);
const setsOf = (st) => (LICENSE_POINTS[st] || { sets: [] }).sets;

/** The agency's name for a box ("Elk Permit"), or '' where the state has no names of its own for it. */
export function licenseLabel(systemId, key) {
  const s = SETS.find((x) => x.id === systemId);
  if (s) return (s.types.find((x) => x.key === key) || {}).label || '';
  return Object.values(LICENSE_POINTS).map((t) => ((t.names || {})[systemId] || {})[key]).find(Boolean) || '';
}

/** [key, value] pairs of a state's category points in the agency's order; any other system's as they are. */
export function inLicenseOrder(systemId, entries) {
  const s = SETS.find((x) => x.id === systemId);
  const at = (k) => s.types.findIndex((x) => x.key === k);
  return s ? [...entries].sort(([a], [b]) => at(a) - at(b)) : entries;
}

/** True for a category only the state's residents may apply in (Nevada's Elk - Spike). */
export const residentsOnly = (systemId, key) => { const s = SETS.find((x) => x.id === systemId); return !!s && s.types.some((x) => x.key === key && x.res === 'R'); };

/** A balance several licenses share: { label, about }, or null. */
export function sharedBalance(systemId) {
  const hit = Object.values(LICENSE_POINTS).map((t) => (t.shared || {})[systemId]).find(Boolean);
  return hit ? { label: hit[0], about: hit[1] } : null;
}

/** The category whose points a hunt is drawn with ("elk permit"), or null. For a hunt whose drawing uses the state's split points. */
export function licenseTypeOf(st, hunt) {
  const t = LICENSE_POINTS[st];
  if (!t || !hunt) return null;
  const keys = t.keysOf(hunt);
  return keys.find((k) => t.sets.some((s) => s.types.some((x) => x.key === k))) || null;
}

/** True for a system id that holds split points, whole or by category. */
export const isLicenseSystem = (st, id) => setsOf(st).some((s) => s.id === id || s.system === id);

/** The split a system id belongs to, whole or by category: { system, id, types }, or null. */
export const licenseSet = (st, id) => setsOf(st).find((s) => s.id === id || s.system === id) || null;

/** What a hunter holds in one category, or null. */
export function licensePoints(st, points, key) {
  const s = setsOf(st).find((x) => x.types.some((y) => y.key === key));
  const v = s && ((splitLicensePoints(st, points) || {})[s.id] || {})[key];
  return typeof v === 'number' ? v : null;
}

/** A state's points with any number kept for the animal (or the whole system) written out for each of its categories, never over one already set. */
export function splitLicensePoints(st, points) {
  return setsOf(st).reduce(splitSet, points);
}
function splitSet(points, s) {
  const old = points && points[s.system];
  const whole = typeof old === 'number';
  const byAnimal = isObj(old) && s.types.some((x) => x.animal in old);
  const renamed = Object.keys(s.was || {}).filter((k) => isObj((points || {})[s.id]) && k in points[s.id]);
  if (!whole && !byAnimal && !renamed.length) return points;
  const p = clone(points);
  const own = isObj(p[s.id]) ? p[s.id] : {};
  for (const k of renamed) { if (own[s.was[k]] === undefined) own[s.was[k]] = own[k]; delete own[k]; }
  for (const { key, animal } of s.types) { const n = whole ? old : byAnimal ? old[animal] : null; if (typeof n === 'number' && own[key] === undefined) own[key] = n; }
  if (whole) delete p[s.system];
  else if (byAnimal) {
    for (const { animal } of s.types) delete p[s.system][animal];
    if (!Object.keys(p[s.system]).length) delete p[s.system];
  }
  if (Object.keys(own).length) p[s.id] = own;
  return p;
}

/**
 * One planner system's boxes, one per category: [{ system, species, label, value, special }]; null when it isn't split.
 * animal: one of the system's animals, or null for a system that names none (Nevada big game), narrowed by `fits`.
 */
export function licenseBoxes(st, sys, animal, points, residency, fits = () => true) {
  const s = setsOf(st).find((x) => x.system === sys.system_id);
  const mine = s ? s.types.filter((x) => (animal ? x.animal === animal : fits(x.animal)) && (!x.res || x.res === residency)) : [];
  if (!s || (animal && !s.types.some((x) => x.animal === animal))) return null;
  const held = (splitLicensePoints(st, points) || {})[s.id] || {};
  return mine.map(({ key, label, special }) => ({ system: { ...sys, system_id: s.id, label: undefined }, species: key, label, value: typeof held[key] === 'number' ? held[key] : null, ...(special ? { special } : {}) }));
}

/**
 * A state's boxes in the order the agency's page lists them: [{ title, list, fold }]. Montana's stand under the kind of point.
 * Categories only some hunters may use fold away (`fold`), unless one holds a number.
 */
export function pointGroups(st, boxes) {
  const t = LICENSE_POINTS[st] || {};
  const pref = (b) => b.system.kind === 'preference';
  const groups = t.headings ? [{ title: 'Bonus points', list: boxes.filter((b) => !pref(b)) }, { title: 'Preference points', list: boxes.filter(pref) }]
    : [{ title: '', list: boxes.filter((b) => !b.special) }, { title: '', fold: t.special, list: boxes.filter((b) => b.special) }];
  return groups.filter((g) => g.list.length);
}

/* The planner's engine reads one number per point system and animal, so for it each category is a system of its own. */
const engineId = (s, key) => `${s.system}.${key.replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')}`;

/**
 * A joined bundle whose hunts name their own category's points. The engine and its data stay the app's.
 * pointSystemFor is the engine's (evaluate.js): only a hunt it reads with the split system is changed, for that residency.
 */
export function licenseBundle(bundle, pointSystemFor) {
  const systems = (bundle.planner && bundle.planner.point_systems) || [];
  const sets = setsOf(bundle.state).filter((s) => systems.some((x) => x.system_id === s.system));
  if (!sets.length) return bundle;
  const uses = (h, s, r) => { const { system } = pointSystemFor(bundle, h, r); return !!system && system.system_id === s.system; };
  const change = [];
  for (const h of bundle.hunts) {
    const key = licenseTypeOf(bundle.state, h);
    const s = key && sets.find((x) => x.types.some((y) => y.key === key));
    if (!s) continue;
    const [R, NR] = [uses(h, s, 'R'), uses(h, s, 'NR')];
    if (R || NR) change.push([h, R && NR ? engineId(s, key) : { ...(R ? { resident: engineId(s, key) } : {}), ...(NR ? { nonresident: engineId(s, key) } : {}) }]);
  }
  for (const [h, id] of change) h.features = { ...(h.features || {}), point_system_id: id };
  const own = sets.flatMap((s) => {
    const base = systems.find((x) => x.system_id === s.system);
    return s.types.map(({ key, label, animal }) => ({ ...base, system_id: engineId(s, key), agency_name: `${label} ${/bonus/.test(base.kind) ? 'bonus ' : ''}point`, applies_to: { ...base.applies_to, species: [animal] }, ...(s.noWait ? { waiting_period_years: null } : {}) }));
  });
  bundle.planner = { ...bundle.planner, point_systems: [...systems, ...own] };
  return bundle;
}

/** The profile as licenseBundle's systems read it. A copy: the stored profile keeps the site's own keys. */
export function licenseProfile(profile) {
  const next = clone(profile);
  for (const h of next.hunters || []) {
    for (const st of Object.keys(LICENSE_POINTS)) {
      if (!h.points || !h.points[st]) continue;
      const p = clone(splitLicensePoints(st, h.points[st]));
      for (const s of setsOf(st)) {
        for (const { key } of s.types) if (p[s.id] && typeof p[s.id][key] === 'number') p[engineId(s, key)] = p[s.id][key];
        delete p[s.id];
      }
      h.points[st] = p;
    }
  }
  return next;
}
