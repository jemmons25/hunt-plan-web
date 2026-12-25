// Copied from jemmons25/ORHUNTPLAN planner/normalize.js at 3c09833f8d1c8b64965d3998c6b0fb72bb476f6d by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Turning each state's own words into the few classes the planner compares on (weapon, species group,
// season months). The agency's words are always kept beside the class; nothing here adds a value the
// agency did not print.

export const STATES = ['AK', 'AZ', 'CA', 'CO', 'ID', 'MT', 'NM', 'NV', 'OR', 'UT', 'WA', 'WY'];
export const STATE_NAMES = {
  AK: 'Alaska', AZ: 'Arizona', CA: 'California', CO: 'Colorado', ID: 'Idaho', MT: 'Montana', NM: 'New Mexico',
  NV: 'Nevada', OR: 'Oregon', UT: 'Utah', WA: 'Washington', WY: 'Wyoming',
};
const POINT_KINDS = /^(preference|bonus|bonus_squared|weighted|hybrid)$/;
/**
 * A state with no points at all (Alaska, Idaho, New Mexico): planner.json has point systems, and not one of them is a
 * points kind or says how many points a year can be earned. Read from the state's own point_systems, never a list.
 */
export function stateHasNoPoints(planner) {
  const sys = (planner && Array.isArray(planner.point_systems)) ? planner.point_systems : [];
  if (!sys.length) return false;
  return sys.every((p) => !POINT_KINDS.test(String(p.kind || '').toLowerCase()) && (p.points_per_year_max === null || p.points_per_year_max === undefined));
}
export const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The weapons a hunter can pick in the profile (PLANNER_FORMAT: "archery, rifle / any weapon, muzzleloader,
// shotgun, handgun, crossbow, as each state names them").
export const WEAPONS = ['archery', 'rifle', 'muzzleloader', 'shotgun', 'handgun', 'crossbow'];
export const WEAPON_WORDS = {
  archery: 'archery',
  rifle: 'rifle / any legal weapon',
  muzzleloader: 'muzzleloader',
  shotgun: 'shotgun',
  handgun: 'handgun',
  crossbow: 'crossbow',
  falconry: 'falconry',
};

/**
 * Weapon classes in an agency's weapon text. Returns { classes, unclear } where unclear holds the words that
 * name no class (for example Utah "multiseason", Idaho "short range weapons", "pursuit only").
 */
export function weaponClasses(text) {
  const classes = new Set();
  const unclear = [];
  if (text === null || text === undefined || String(text).trim() === '') return { classes: [], unclear: [], text: null };
  let t = String(text).toLowerCase();
  if (/crossbow/.test(t)) { classes.add('crossbow'); t = t.replace(/crossbows?/g, ' '); }
  if (/muzzle/.test(t)) { classes.add('muzzleloader'); t = t.replace(/(heritage |restricted )?muzzle[a-z]*( rifles?| shotguns?)?/g, ' '); }
  if (/archery|archequip|\bbows?\b|arch\b/.test(t)) classes.add('archery');
  if (/shotgun/.test(t)) classes.add('shotgun');
  if (/handgun|pistol|revolver/.test(t)) classes.add('handgun');
  if (/falconry/.test(t)) classes.add('falconry');
  if (/any legal weapon|any weapon|any legal\b|general methods|modern firearm|any firearm|legal firearms|\brifles?\b|straight-wall|general \(any|any legal method|^any$/.test(t)) classes.add('rifle');
  if (/multiseason|dedicated hunter|short range|pursuit only|no take|trapping|hounds/.test(t)) {
    const m = t.match(/multiseason|dedicated hunter|short range weapons?|pursuit only|no take|trapping|hunting with hounds|hounds/g) || [];
    unclear.push(...m);
  }
  return { classes: [...classes], unclear: [...new Set(unclear)], text: String(text) };
}

/** Weapon classes for a hunt record: its weapon text plus each season line's own weapon (Montana prints both). */
export function huntWeapons(hunt) {
  const all = new Set();
  const unclear = new Set();
  const texts = [];
  const add = (txt) => {
    if (!txt) return;
    texts.push(String(txt));
    const r = weaponClasses(txt);
    r.classes.forEach((c) => all.add(c));
    r.unclear.forEach((u) => unclear.add(u));
  };
  add(hunt.weapon);
  for (const s of hunt.season_dates || []) if (s && s.weapon) add(s.weapon);
  return { classes: [...all].sort(), unclear: [...unclear], text: hunt.weapon ?? null, texts: [...new Set(texts)] };
}

// Species groups: the hunter's preference words. The state's own species name is always kept.
const SPECIES_GROUPS = [
  ['deer', /\bdeer\b|white-?tailed|whitetail|mule deer|blacktail/],
  ['elk', /\belk\b/],
  ['pronghorn', /pronghorn|antelope/],
  ['moose', /moose/],
  ['barbary sheep', /barbary/],
  ['bighorn sheep', /bighorn|dall sheep|desert sheep|\bsheep\b|\bewes?\b|\brams?\b/],
  ['mountain goat', /mountain goat|\bgoat\b/],
  ['bison', /bison|buffalo/],
  ['bear', /\bbear\b|grizzly/],
  ['mountain lion', /mountain lion|cougar|\blion\b/],
  ['turkey', /turkey/],
  ['wolf', /\bwolf\b|wolves/],
  ['javelina', /javelina/],
  ['oryx', /oryx/],
  ['ibex', /ibex/],
  ['caribou', /caribou/],
  ['muskox', /muskox|musk ox/],
  ['wild pig', /wild pig|feral (hog|pig)/],
];
export const BIG_GAME_GROUPS = ['deer', 'elk', 'pronghorn', 'moose', 'bighorn sheep', 'mountain goat', 'bison', 'bear', 'mountain lion', 'barbary sheep', 'javelina', 'oryx', 'ibex', 'caribou', 'muskox', 'wild pig', 'turkey', 'wolf'];

export function speciesGroup(species) {
  const t = String(species || '').toLowerCase();
  if (!t) return null;
  // "mule deer and pronghorn" names two animals: keep the first one's group and the words.
  for (const [group, re] of SPECIES_GROUPS) if (re.test(t)) return group;
  return t;
}

export function speciesMatches(huntSpecies, wanted) {
  if (!wanted) return true;
  const w = String(wanted).toLowerCase();
  const h = String(huntSpecies || '').toLowerCase();
  return h === w || speciesGroup(h) === w || speciesGroup(h) === speciesGroup(w);
}

export function toNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[$,%\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// --- Seasons -----------------------------------------------------------------------------------------
const MONTH_INDEX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

function isoDay(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

// Text dates such as "Aug. 29 - Sep. 27" or "Sep 05-Oct 18" (same reading as Oregon's finder/filters.js).
function textRanges(text, year) {
  const t = String(text || '');
  const re = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)[a-z]*\.?\s*(\d{1,2})(?:\s*[-–]\s*(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)[a-z]*\.?\s*)?(\d{1,2}))?/g;
  const out = [];
  let m;
  while ((m = re.exec(t)) !== null) {
    const m1 = MONTH_INDEX[m[1].toLowerCase()];
    const d1 = Number(m[2]);
    const m2 = m[3] ? MONTH_INDEX[m[3].toLowerCase()] : m1;
    const d2 = m[4] ? Number(m[4]) : d1;
    if (!(d1 >= 1 && d1 <= 31 && d2 >= 1 && d2 <= 31)) continue;
    const y = Number(year) || 2026;
    let s = Date.UTC(y, m1, d1) / 86400000;
    let e = Date.UTC(m2 < m1 ? y + 1 : y, m2, d2) / 86400000;
    out.push({ start: s, end: e, text: m[0], from: 'text' });
  }
  return out;
}

/** Season ranges in days since 1970 (UTC) from season_dates, ISO dates first, the printed text otherwise. */
export function seasonRanges(hunt) {
  const out = [];
  for (const s of hunt.season_dates || []) {
    if (!s) continue;
    const a = isoDay(s.open);
    const b = isoDay(s.close);
    if (a !== null && b !== null) out.push({ start: a, end: b, text: s.text || `${s.open} - ${s.close}`, weapon: s.weapon || null, from: 'iso' });
    else if (s.text) out.push(...textRanges(s.text, hunt.year).map((r) => ({ ...r, weapon: s.weapon || null })));
  }
  return out;
}

export function monthsOf(ranges) {
  const months = new Set();
  for (const r of ranges || []) {
    let d = new Date(r.start * 86400000);
    const end = new Date(r.end * 86400000);
    let guard = 0;
    while (d <= end && guard < 30) {
      months.add(d.getUTCMonth() + 1);
      d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
      guard += 1;
    }
  }
  return [...months].sort((a, b) => a - b);
}

/** Overlap on the calendar, ignoring the year (seasons of different hunt years compare by month and day). */
export function rangesOverlap(a, b) {
  if (!a || !b || !a.length || !b.length) return null;
  const norm = (r) => {
    const s = new Date(r.start * 86400000);
    const e = new Date(r.end * 86400000);
    const ds = Date.UTC(2001, s.getUTCMonth(), s.getUTCDate()) / 86400000;
    let de = Date.UTC(2001 + (e.getUTCFullYear() - s.getUTCFullYear()), e.getUTCMonth(), e.getUTCDate()) / 86400000;
    return { s: ds, e: de };
  };
  return a.some((x) => b.some((y) => {
    const p = norm(x);
    const q = norm(y);
    return p.s <= q.e && q.s <= p.e;
  }));
}

export function isoToday(today) {
  if (today) return String(today).slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

export function residencyFor(hunter, state) {
  if (!hunter) return null;
  if (hunter.nonresident_alien === true) return 'NR'; // a nonresident everywhere, with the alien prices where a state prints them
  return String(hunter.home_state || '').toUpperCase() === String(state).toUpperCase() ? 'R' : 'NR';
}

/** True for a hunter who is not a U.S. citizen ("nonresident alien"); treated as a nonresident except for costs. */
export function isNonresidentAlien(hunter, residency = null) {
  return (hunter && hunter.nonresident_alien === true) || residency === 'NRA' || residency === 'nonresident_alien';
}

export function residencyMatches(drawResidency, residency) {
  const d = String(drawResidency || 'both').toLowerCase();
  if (d === 'both' || d === 'combined' || d === '' || d === 'null') return true;
  if (residency === 'R') return d === 'r' || d === 'resident';
  if (residency === 'NR') return d === 'nr' || d === 'nonresident';
  return true;
}
