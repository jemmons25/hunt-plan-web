// Pure helpers for the Western planner page (public/js/western-plan.js). No DOM, no imports, so the tests run
// them in Node (tests/western-plan.test.mjs). Nothing here works out a figure: it decides what to load, what is
// locked and how to group what the engine returned.

export const LOCAL_PROFILE = 'hp_western_profile';
export const LOCAL_SETTINGS = 'hp_western_settings';
/** Kinds whose points a hunter enters (the engine's kinds: engine/western/load.js POINT_KINDS). */
export const POINT_KINDS_WITH_POINTS = ['preference', 'bonus', 'bonus_squared', 'weighted', 'hybrid', 'loyalty'];
export const KIND_WORDS = {
  none: 'No points',
  preference: 'Preference points',
  bonus: 'Bonus points',
  bonus_squared: 'Bonus points (squared)',
  weighted: 'Weighted points',
  hybrid: 'Preference and random (hybrid)',
  loyalty: 'Loyalty points',
  other: 'Other',
};
export const MAX_HUNTERS = 12;
export const LONG_YEARS = 20;

/** "included" | "locked": a western state through Access.western, Idaho through Access.states.idaho. */
export function stateAccess(me, slug) {
  const a = me && me.access;
  if (!a) return 'locked';
  if (slug === 'idaho') return a.states && a.states.idaho === 'included' ? 'included' : 'locked';
  return a.western && a.western[slug] === 'included' ? 'included' : 'locked';
}

/** The files to fetch for one state's groups: public parts (static) and, when included, paid parts (API). */
export function partUrls(slug, meta, groups, access) {
  const out = [];
  for (const g of groups) {
    const info = meta && meta.groups ? meta.groups[g] : null;
    if (!info) continue;
    const pub = [];
    const paid = [];
    for (let n = 0; n < (info.pub || 0); n++) pub.push(`/data/w/${slug}/planner/pub-${info.file}-${n}.json`);
    if (access === 'included') for (let n = 0; n < (info.paid || 0); n++) paid.push(`/api/w/planner?${new URLSearchParams({ state: slug, group: info.file, part: String(n) })}`);
    out.push({ group: g, file: info.file, pub, paid });
  }
  return out;
}

/** Merge a group's fetched parts into one { pub, paid } (paid null when any paid part is missing). */
export function mergeParts(group, pubDocs, paidDocs) {
  const pub = { group, hunts: pubDocs.flatMap((d) => (d && Array.isArray(d.hunts) ? d.hunts : [])) };
  if (!paidDocs || !paidDocs.length || paidDocs.some((d) => !d)) return { pub, paid: null };
  const paid = { group, hunts: {}, history: [] };
  for (const d of paidDocs) {
    Object.assign(paid.hunts, d.hunts || {});
    paid.history.push(...(d.history || []));
  }
  return { pub, paid };
}

/** The hunt page of a plan line: western states by the website's hunt code; Idaho's hunts are on its app pack. */
export function huntHref(slug, meta, recordId) {
  const code = meta && meta.codes ? meta.codes[recordId] : null;
  if (!code) return null;
  if (meta.huntPages === false) return `/${slug}/hunts/`;
  return `/${slug}/hunts/${encodeURIComponent(code)}/`;
}

/**
 * The engine's reasons for a line, for a locked state: the chance words (which read "not published" when the
 * figures are only locked) and anything built on them are left out; everything else is kept word for word.
 */
export function reasonsShown(line, locked) {
  const list = Array.isArray(line && (line.reason || line.why)) ? (line.reason || line.why) : [];
  if (!locked) return list;
  const c = line.chance || {};
  const drop = new Set([c.words, c.combined_note].filter(Boolean));
  return list.filter((r) => !drop.has(r) && !/^That is \d/.test(r) && !/ prints \d+(\.\d+)?% at this level\.$/.test(r)
    && !/^Your \d+(\.\d+)? points are at or above the lowest level/.test(r) && !/more years? of points to reach the lowest level/.test(r)
    && !/^Harvest success /.test(r) && !/^Public land /.test(r));
}

/** Long-term lines split by when they are reached: within 20 years, later, or no year (hard to draw). */
export function splitLong(lines, planYear) {
  const within = [];
  const later = [];
  const noYear = [];
  for (const l of lines || []) {
    const y = l.year_reached;
    if (y === null || y === undefined) noYear.push(l);
    else if (y < planYear + LONG_YEARS) within.push(l);
    else later.push(l);
  }
  return { within, later, noYear };
}

/** Does a point system apply to this residency ('R' | 'NR')? */
export function systemApplies(sys, residency) {
  const r = String((sys && sys.applies_to && sys.applies_to.residency) || 'both').toLowerCase();
  if (r === 'both') return true;
  return residency === 'R' ? r === 'resident' : r === 'nonresident';
}

/**
 * The points inputs for one hunter in one state: every point system with points that applies to the hunter's
 * residency there, one input per species the system names (narrowed to the species chosen, when any match), or
 * one input for the whole system. speciesMatches is the engine's (normalize.js). With `today`, a system whose rules
 * start later is left out: it is not used in any drawing yet.
 */
export function pointInputs(meta, hunter, residency, wanted, speciesMatches, today = '') {
  const st = meta.st;
  const held = (hunter.points && hunter.points[st]) || {};
  const out = [];
  for (const sys of (meta.planner && meta.planner.point_systems) || []) {
    if (!POINT_KINDS_WITH_POINTS.includes(sys.kind) || !systemApplies(sys, residency)) continue;
    if (today && sys.effective_from && sys.effective_from > today) continue; // rules not in force yet (Colorado's 2028 draws)
    const species = (sys.applies_to && Array.isArray(sys.applies_to.species) ? sys.applies_to.species : []).map((s) => String(s).toLowerCase());
    const narrowed = wanted && wanted.length ? species.filter((s) => wanted.some((w) => speciesMatches(s, w))) : species;
    if (wanted && wanted.length && species.length && !narrowed.length) continue;
    const v = held[sys.system_id];
    if (!species.length) out.push({ system: sys, species: null, value: typeof v === 'number' ? v : null });
    else for (const sp of narrowed) out.push({ system: sys, species: sp, value: v && typeof v === 'object' && typeof v[sp] === 'number' ? v[sp] : (typeof v === 'number' ? v : null) });
  }
  return out;
}

/** Point boxes that would read the same get what tells them apart (`sameName`): who the system is for, else its own id. */
export function sameNames(inputs) {
  const label = (x) => `${x.system.agency_name || x.system.system_id}|${x.species || ''}`;
  const about = (x) => { const r = x.system.applies_to && x.system.applies_to.residency; return r && r !== 'both' ? `${r}s` : ''; };
  return inputs.map((x) => {
    const twins = inputs.filter((y) => label(y) === label(x));
    if (twins.length < 2) return x;
    const own = about(x);
    return { ...x, sameName: own && twins.filter((y) => about(y) === own).length === 1 ? own : String(x.system.system_id) };
  });
}

/** A copy of the hunter's points with one value set (a number 0-99) or cleared (null/''): never 0 for blank. */
export function withPoint(points, st, systemId, species, value) {
  const p = JSON.parse(JSON.stringify(points || {}));
  const blank = value === null || value === undefined || value === '';
  p[st] = p[st] || {};
  if (species) {
    const cur = p[st][systemId] && typeof p[st][systemId] === 'object' ? p[st][systemId] : {};
    if (blank) delete cur[species]; else cur[species] = Number(value);
    if (Object.keys(cur).length) p[st][systemId] = cur; else delete p[st][systemId];
  } else if (blank) delete p[st][systemId];
  else p[st][systemId] = Number(value);
  if (!Object.keys(p[st]).length) delete p[st];
  return p;
}

/** A points value typed by the hunter: '' (blank), or a number 0-99 with at most 3 decimals (the engine's rule). */
export function readPointValue(text) {
  const t = String(text ?? '').trim();
  if (t === '') return { ok: true, value: null };
  if (!/^\d{1,2}(\.\d{1,3})?$/.test(t)) return { ok: false, error: 'Points must be a number from 0 to 99.' };
  return { ok: true, value: Number(t) };
}

export const US_STATES = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'],
  ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'],
  ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'],
  ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'],
  ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'],
  ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'],
  ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
];
