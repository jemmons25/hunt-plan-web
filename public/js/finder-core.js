// Hunt Finder filter logic, shared by the browser (public/js/hunt-finder.js) and the tests (tests/finder.test.mjs).
// Pure functions, no DOM, so it runs unchanged under node.
//
// Every state's hunts become one record shape (fromAppHunt for Oregon and Idaho, fromWesternRow for the western
// states' /data/w/<slug>/index.json rows), and one set of filters runs over all of them. The filters follow the app
// repo's planner (planner/filters.js "Filters 2.0"): a filter reads only a figure the agency publishes; a hunt whose
// figure is missing is never read as zero. It is left out of that filter's results and counted, with the reason, in
// `left`, and the finder offers to show those hunts too, marked "Not published by <agency>".
// Word-for-word copies from the planner are named above each block (planner/normalize.js, planner/models/common.js).

import { isOpenDraw, nextOf, spellMonths } from './hunt-deadline.js';
import { REPORTS, LAND_OPTIONS, WAIT_OPTIONS, figures, reportFits, reportWords } from './finder-reports.js';

/* ------------------------------------------------------------ words -- */

export const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// planner/normalize.js WEAPONS + WEAPON_WORDS (copied unchanged; falconry is a class the agencies print too).
export const WEAPONS = ['archery', 'rifle', 'muzzleloader', 'shotgun', 'handgun', 'crossbow', 'falconry'];
export const WEAPON_WORDS = {
  archery: 'archery',
  rifle: 'rifle / any legal weapon',
  muzzleloader: 'muzzleloader',
  shotgun: 'shotgun',
  handgun: 'handgun',
  crossbow: 'crossbow',
  falconry: 'falconry',
};

/** planner/normalize.js weaponClasses (copied unchanged): weapon classes in an agency's weapon text. */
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

/**
 * The weapons a hunter can pick in the finder: the planner's classes, plus the agency's own words that name no single
 * weapon (Idaho's short-range weapon hunts; Colorado's season choice, Utah's multiseason and dedicated hunter), so those
 * hunts can be found too.
 */
export const HUNT_WEAPON_WORDS = { ...WEAPON_WORDS, shortrange: 'short-range weapons', seasons: 'season choice / multiseason' };
export const HUNT_WEAPONS = Object.keys(HUNT_WEAPON_WORDS);
/** HUNT_WEAPONS an agency's weapon text names. */
export function huntWeapons(text) {
  const { classes } = weaponClasses(text);
  if (/short[- ]range/i.test(text ?? '')) classes.push('shortrange');
  if (/multiseason|season choice|dedicated hunter/i.test(text ?? '')) classes.push('seasons');
  return classes.sort();
}

// planner/normalize.js SPECIES_GROUPS + speciesGroup (copied unchanged).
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
  for (const [group, re] of SPECIES_GROUPS) if (re.test(t)) return group;
  return t.replace(/\bgeese\b/g, 'goose').replace(/\bswans\b/g, 'swan'); // the agencies print both
}

/** planner/normalize.js residencyMatches (copied unchanged). residency: "R" | "NR". */
export function residencyMatches(drawResidency, residency) {
  const d = String(drawResidency || 'both').toLowerCase();
  if (d === 'both' || d === 'combined' || d === '' || d === 'null') return true;
  if (residency === 'R') return d === 'r' || d === 'resident';
  if (residency === 'NR') return d === 'nr' || d === 'nonresident';
  return true;
}

/** Search form of a hunt code: case-, space- and punctuation-insensitive (same as lib.js normCode). */
export const normCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[$,%\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};

/* ---------------------------------------------------------- seasons -- */

const MONTH_INDEX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
function isoDay(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 : null;
}

/** planner/normalize.js textRanges (copied unchanged): "Aug. 29 - Sep. 27", "Sep 05-Oct 18" as day ranges. */
export function textRanges(text, year) {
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
    const s = Date.UTC(y, m1, d1) / 86400000;
    const e = Date.UTC(m2 < m1 ? y + 1 : y, m2, d2) / 86400000;
    out.push({ start: s, end: e });
  }
  return out;
}

/** planner/normalize.js monthsOf (copied unchanged): calendar months 1–12 a set of day ranges touches. */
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

const YEAR_RANGE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)[a-z]*\.?\s*(\d{1,2})(?!\d)(?:,?\s+(20\d\d)\b)?(?:\s*[-–]\s*(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)[a-z]*\.?\s*)?(\d{1,2})(?!\d)(?:,?\s+(20\d\d)\b)?)?/g;
/** Seasons the agency prints only in words ("Nov 07 2026 - Jan 31 2027", "Aug 10 – Sept 20", "no closed season"). */
export function wordRanges(text, year) {
  const t = String(text || '');
  const y = Number((/\b(20\d\d)\b/.exec(t) || [])[1]) || Number(year) || 2026;
  if (/^no closed season$/i.test(t.trim())) return [{ start: Date.UTC(y, 6, 1) / 86400000, end: Date.UTC(y + 1, 5, 30) / 86400000 }];
  return yearRanges(t, y);
}

/**
 * Alaska's regulation book runs July 1 to June 30, so a date it prints with no year before July ("Mar 1 – June 15" in the
 * 2026-2027 book) is in the book's second year.
 */
export function bookRanges(text, year) {
  if (/\b20\d\d\b/.test(String(text || ''))) return wordRanges(text, year);
  return wordRanges(text, year).map((r) => {
    const [a, b] = [r.start, r.end].map((d) => new Date(d * 86400000));
    if (a.getUTCMonth() >= 6) return r;
    return { start: Date.UTC(a.getUTCFullYear() + 1, a.getUTCMonth(), a.getUTCDate()) / 86400000, end: Date.UTC(b.getUTCFullYear() + 1, b.getUTCMonth(), b.getUTCDate()) / 86400000 };
  });
}

/** The same, where `y` is the year of the dates that print none. A printed year belongs to the dates beside it: "Aug. 15 - Dec. 31, 2026 and Jan. 1 - Mar. 31, 2027". */
export function yearRanges(text, y) {
  const t = spellMonths(text);
  if (!/\b20\d\d\b/.test(t)) return textRanges(t, y);
  const out = [];
  for (const m of t.matchAll(YEAR_RANGE)) {
    const [d1, d2] = [Number(m[2]), Number(m[5] || m[2])];
    if (!(d1 >= 1 && d1 <= 31 && d2 >= 1 && d2 <= 31)) continue;
    const m1 = MONTH_INDEX[m[1].toLowerCase()];
    const m2 = m[4] ? MONTH_INDEX[m[4].toLowerCase()] : m1;
    const y1 = Number(m[3]) || (m[6] ? Number(m[6]) - (m2 < m1 ? 1 : 0) : y);
    const y2 = Number(m[6]) || (m2 < m1 ? y1 + 1 : y1);
    out.push({ start: Date.UTC(y1, m1, d1) / 86400000, end: Date.UTC(y2, m2, d2) / 86400000 });
  }
  return out;
}

/** Seasons with both dates printed, as day ranges. */
export function isoRanges(list) {
  const out = [];
  for (const s of list || []) {
    const a = isoDay(s && s.open);
    const b = isoDay(s && s.close);
    if (a !== null && b !== null) out.push({ start: a, end: b });
  }
  return out;
}

/** An app hunt's own list of open windows (`season_windows`), as day ranges; null when it has none. */
export function windowRanges(d) {
  const w = d && (d.season_windows || d.seasonWindows);
  const r = Array.isArray(w) ? isoRanges(w.map((x) => ({ open: x && x.start, close: x && x.end }))) : [];
  return r.length ? r : null;
}

/* ---------------------------------------------------- the bag limit -- */

// New Mexico prints codes (its rules glossary): FAD / FAMD / FAWTD fork-antlered deer, MB mature bull, ES either sex,
// A antlerless, APRE/6 six-point elk, F/IM a female or a young male, ESWTD either-sex white-tailed deer.
const NM_BAG = { FAD: 'male', FAMD: 'male', FAWTD: 'male', MB: 'male', ES: 'either', ESWTD: 'either', A: 'female', 'MB/A': 'either', 'F/IM': 'either', 'APRE/6': 'male', 'APRE/6/A': 'either', Ram: 'male', Ewe: 'female' };

const SEX_WORDS = { deer: ['buck', 'antlerless'], elk: ['bull', 'antlerless'], moose: ['bull', 'antlerless'], pronghorn: ['buck', 'doe'], 'bighorn sheep': ['ram', 'ewe'] };
/** "antlerless", "bull", "either sex": what a big game tag is for, in two words at most. '' when the agency's words don't say. */
export function sexWords(F) {
  if (!F.bag || !BIG_GAME_GROUPS.includes(F.group)) return '';
  if (F.spike) return 'spike bull';
  if (F.bag === 'either') return SEX_WORDS[F.group] ? 'either sex' : '';
  const w = SEX_WORDS[F.group] || ['male', 'female'];
  return F.bag === 'male' ? w[0] : w[1];
}
/** The agency's own hunt number to print beside a hunt, or "No hunt number" when the agency prints none: HuntPlan's own id is never shown as one. */
export const numberText = (F) => F.no ?? 'No hunt number';
const unitsShort = (units) => (!units.length ? '' : `Unit${units.length > 1 ? 's' : ''} ${units.slice(0, 4).join(', ')}${units.length > 4 ? ` and ${units.length - 4} more` : ''}`);

/** "male" | "female" | "either" | null from the agency's bag limit words. null when the words don't say. */
export function bagClass(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  if (NM_BAG[raw]) return NM_BAG[raw];
  // What may NOT be taken ("cows accompanied by calves prohibited") says nothing about what may.
  const t = raw.toLowerCase().replace(/(\d) ?(?:pt|point)s?\. ?min\.?/g, '$1 point antlered').replace(/\bdoes not\b/g, ' ')
    .split(/[.;]|,(?=[^,]*(?:prohibit|may not|except))/).filter((x) => !/prohibit|may not|except|accompanied|discouraged/.test(x)).join(' ; ');
  if (/any [a-z ]+ with at least one antler/.test(t)) return 'male';
  if (/either[- ]sex|either sex|^\s*(either|both)\s*$|preferably (a )?(male|female)|hunter.?s choice|any (deer|elk|moose|pronghorn|antelope|bison|sheep|mountain goat|goat|(wild )?turkey|mule deer|white-?tailed deer|whitetail deer)\b(?! with)/.test(t)) return 'either';
  if (/^\s*one (elk|deer|pronghorn|(?:white|black)-tailed deer)\s*$/.test(t)) return 'either';
  const female = /antlerless|\bfemales?\b|\bcows?\b|\bdoes?\b|\bewes?\b|\bnann(y|ies)\b|horns shorter than/.test(t);
  const male = /\bantlered\b|\bmales?\b|\bfull[- ]curl\b|\bbulls?\b|\bbucks?\b|\brams?\b|\bspikes?\b|forked horn|visible antler|horns longer than|\bbilly\b/.test(t.replace(/spike(-| )?(fork)? or (smaller|less)/g, ' '));
  if (male && female) return /or|and|[;,/]/.test(t) ? 'either' : null;
  return male ? 'male' : female ? 'female' : null;
}

/* ------------------------------------------------------- the record -- */

export const KIND_WORDS = { draw: 'Drawn hunt', general: 'General season' };
/** The kind group a filter uses: "draw", "general" or "other" (registration, Tier II, …); null when not stated. */
export const kindGroup = (kind) => (!kind ? null : kind === 'draw' || kind === 'general' ? kind : 'other');

const newestKey = (d, stem) => Object.keys(d || {}).filter((k) => k.startsWith(stem) && /^\d{4}$/.test(k.slice(stem.length)) && d[k] !== null).sort().pop();
/** The newest year's value of a field the app names by year: newestField(details, 'residentTags') → residentTags2027. */
export const newestField = (d, stem) => { const k = newestKey(d, stem); return k ? d[k] : undefined; };

/**
 * An Oregon or Idaho hunt (public row from /data/<state>/<year>.json, paid fields merged when entitled).
 * `state` = { slug, name, agency, hasPoints }.
 */
export function fromAppHunt(h, state) {
  const d = h.details || {};
  const total = isNum(h.tags) ? h.tags : toNum(newestField(d, 'tagsAuthorized'));
  const iso = windowRanges(d) || isoRanges([{ open: h.seasonStart || d.seasonStart, close: h.seasonEnd || d.seasonEnd }, ...(Array.isArray(d.seasonDates) ? d.seasonDates : [])]);
  const ranges = iso.length ? iso : yearRanges(d.seasonDatesText || '', h.year);
  const closedNR = typeof d.closedToNonresidents === 'boolean' ? d.closedToNonresidents : null;
  const weapon = h.weapon || d.weaponType || null;
  const kind = d.isGeneral === true ? 'general' : d.isControlled === true ? 'draw' : null;
  return {
    key: `${state.slug}|${h.id}`,
    slug: state.slug,
    source: 'app',
    id: h.id,
    code: String(h.huntCode ?? ''),
    no: /^GEN-/.test(String(h.huntCode)) ? null : String(h.huntCode ?? ''),
    codes: [normCode(h.huntCode)],
    name: h.name || String(h.huntCode ?? ''),
    nameLower: String(h.name || '').toLowerCase(),
    species: h.species || null,
    group: speciesGroup(h.species),
    weaponText: weapon,
    weapons: huntWeapons(weapon),
    units: (h.units || []).map(String),
    ranges,
    months: monthsOf(ranges),
    seasonStart: ranges.length ? Math.min(...ranges.map((r) => r.start)) : null,
    kind,
    tags: { total, R: toNum(d[`residentTags${h.year}`]), NR: toNum(d[`nonResidentTags${h.year}`]) },
    closedNR,
    open: { R: h.residency !== 'nonresident', NR: h.residency === 'resident' || closedNR === true || h.nrNote ? false : true },
    youth: typeof d.isYouth === 'boolean' ? d.isYouth : null,
    ...appYouth(h, d, state.slug),
    how: { R: null, NR: null },
    say: { R: null, NR: null },
    limits: appLimits(d),
    seasonWords: null,
    pointsKnown: true,
    points: appPoints(h, state),
    bag: bagClass(h.bagLimit || d.bagLimit),
    spike: /^one spike elk\b/i.test(String(h.bagLimit || d.bagLimit || '')),
    category: null,
    privateOnly: typeof d.isPrivateLandOnly === 'boolean' ? d.isPrivateLandOnly : null,
    wait: null,
    drawIds: [],
    deadlines: [],
    year: h.year ?? null,
    current: true,
    agency: state.agency || null,
    href: null,
    raw: h,
  };
}

// The ages the agency prints for every youth-only big game hunt in its rules, for the two app packs (their records hold none):
// 27_BG_regs.pdf page 22, "Youth Specific Regulations"; Idaho's 2026 big game rules, "Youth Only" hunts.
const APP_YOUTH_AGES = { oregon: [12, 17], idaho: [10, 17] };
/** What a youth finds in an app-pack hunt: { youthKind, ages, first } (see YOUTH_OPTIONS). */
function appYouth(h, d, slug) {
  const youthKind = d.isYouth === true ? 'only' : /\([^)]*youth[^)]*\)/i.test(String(d.seasonDatesText || '')) ? 'days' : null;
  return { youthKind, ages: youthKind === 'only' ? APP_YOUTH_AGES[slug] || null : null, first: slug === 'oregon' && firstTimeYouth(h, d) };
}
/**
 * Does the hunt meet ODFW's printed minimum for a "First Time" youth tag (27_BG_regs.pdf page 22)? "Buck Deer (100 series):
 * at least 201 tags; Elk (200 series) antlerless only: at least 51 tags; Antlerless deer (600 series): at least 51 tags."
 */
export function firstTimeYouth(h, d = h.details || {}) {
  const series = String(d.series || '');
  if (d.isControlled !== true || !isNum(h.tags)) return false;
  if (series === '100') return h.tags >= 201;
  if (series === '200') return h.tags >= 51 && /^one antlerless elk/i.test(String(h.bagLimit || d.bagLimit || ''));
  return series === '600' && h.tags >= 51;
}

/** Limits the app's own record prints on a hunt: "(Youth hunt only)" in the dates, or tags kept for outfitters. */
function appLimits(d) {
  const out = [];
  if (d.isOutfitterAllocated === true) out.push('Outfitter allocation tags');
  const seasons = String(d.seasonDatesText || '').split(';');
  const only = seasons.map((x) => (/\(((?:youth|private land|\d-point|white-tailed)[^)]*only[^)]*)\)/i.exec(x) || [])[1]);
  if (only.length && only.every(Boolean)) out.push(...new Set(only));
  return out;
}

// Oregon's points by animal: the keys OR HuntPlan's points code uses (engine/western/profile.js importOregonPointsCode).
// An animal the app draws at random (bighorn sheep, mountain goat) has no point key.
const OREGON_POINTS = { buckDeer: 'buck deer', elk: 'elk', pronghorn: 'pronghorn', antlerlessDeer: 'antlerless deer', springBear: 'spring bear' };
function appPoints(h, state) {
  const species = state.hasPoints ? OREGON_POINTS[(h.details || {}).pointKey || h.pointKey] : null;
  if (!species) return { R: null, NR: null };
  const ref = { key: `OR~OR-PREF~${species}`, id: 'OR-PREF', species, kind: 'preference', name: 'preference points', perYear: 1, cap: null };
  return { R: ref, NR: ref };
}

/** A western row's point systems ("<system id>|<species>" for residents and nonresidents) with the state's facts. */
function westernPoints(row, index) {
  const one = (ref) => {
    if (!ref) return null;
    const [id, species = ''] = String(ref).split('|');
    const s = (index && index.systems && index.systems[id]) || {};
    return { key: `${(index && index.st) || ''}~${id}~${species}`, id, species, kind: s.kind || null, name: s.name || id, perYear: s.perYear ?? null, cap: s.cap ?? null, of: s.of || null, hunts: s.hunts || null };
  };
  const p = Array.isArray(row.ps) ? row.ps : [];
  return { R: one(p[0]), NR: one(p[1]) };
}

/** Days of open season the agency prints, counted once where two of its seasons overlap; null with no dates. */
export function seasonDays(ranges) {
  let days = 0;
  let last = -Infinity;
  for (const r of [...(ranges || [])].sort((a, b) => a.start - b.start)) {
    const from = Math.max(r.start, last + 1);
    if (r.end >= from) days += r.end - from + 1;
    last = Math.max(last, r.end);
  }
  return days || null;
}

/** Each line's own tag figure (0 total, 1 resident, 2 nonresident) of a hunt whose lines print different ones. */
export const lineTags = (F, i) => ((F.tags && F.tags.lines) || []).map((l) => l[i]).filter(isNum);

/** The saved-hunt id of a western hunt (functions/api/saved-hunts.js): w:<state slug>:<hunt code>. */
export const westernSavedId = (slug, code) => `w:${slug}:${code}`;
/** { state, code } from a western saved-hunt id, or null. */
export function parseWesternSavedId(id) {
  const m = /^w:([a-z-]+):([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(String(id || ''));
  return m ? { state: m[1], code: m[2] } : null;
}

/**
 * A western state's Hunt Finder row (dist/data/w/<slug>/index.json, src/western-emit.mjs huntFinderRow).
 * `index` is the whole file (its `deadlines` map and `agency`), `state` = { slug, name, agency, hasPoints }.
 */
export function fromWesternRow(row, index, state, { twin = false } = {}) {
  const dated = isoRanges(row.season);
  const ranges = dated.length ? dated : (state.slug === 'alaska' ? bookRanges : wordRanges)(row.stext, row.year);
  // `due`: a closing date the agency prints for this hunt alone; it wins over the drawing's (src/western-emit.mjs).
  // Next year's drawing of the same name counts too, once its dates are out (California: 2026 hunts, 2027 deadline).
  const family = (id) => String(id).replace(/20\d\d/, '');
  const known = (index && index.deadlines) || {};
  const own = row.draws || [];
  const later = own.length ? Object.keys(known).filter((id) => /20\d\d/.test(id) && !own.includes(id) && known[id].close
    && own.some((x) => family(x) === family(id) && Number(known[id].seasonYear) > Number((known[x] || {}).seasonYear))) : [];
  const deadlines = [...own, ...later].map((id) => ({ id, ...((index && index.deadlines && index.deadlines[id]) || {}), ...(row.due && row.due[id] ? { close: row.due[id], closeTime: null } : {}) }));
  const t = row.tags || {};
  const closedNR = typeof row.closedNR === 'boolean' ? row.closedNR : null;
  const open = row.open && typeof row.open === 'object' ? row.open : { R: true, NR: closedNR === true ? false : null };
  return {
    // A number used again for a later season is another hunt: its key and id carry the year.
    key: `${state.slug}|${row.code}${twin ? `@${row.year}` : ''}`,
    slug: state.slug,
    source: 'western',
    id: `${westernSavedId(state.slug, row.code)}${twin ? `@${row.year}` : ''}`,
    twin,
    code: String(row.hunt_id || row.code),
    no: row.no === undefined ? String(row.hunt_id || row.code) : row.no,
    urlCode: row.code,
    codes: [...new Set([normCode(row.hunt_id), normCode(row.code), normCode(row.no)].filter(Boolean))],
    // Colorado names no hunt: its units and what the tag is for stand in.
    name: row.name || [unitsShort((row.units || []).filter(Boolean).map(String)), sexWords({ bag: row.bag, group: speciesGroup(row.species) })].filter(Boolean).join(', ') || String(row.hunt_id || row.code),
    nameLower: String(row.name || '').toLowerCase(),
    species: row.species || null,
    group: speciesGroup(row.species),
    weaponText: row.weapon ?? null,
    weapons: huntWeapons(row.weapon),
    units: (row.units || []).filter((u) => u !== null && u !== undefined).map(String),
    ranges,
    months: monthsOf(ranges),
    seasonStart: ranges.length ? Math.min(...ranges.map((r) => r.start)) : null,
    kind: row.kind ?? null,
    // Every line's kind: a general line and a drawn line under one hunt number match either filter.
    kinds: Array.isArray(row.kinds) && row.kinds.length ? row.kinds : [row.kind ?? null],
    tags: {
      total: isNum(t.total) ? t.total : null,
      R: isNum(t.resident) ? t.resident : null,
      NR: isNum(t.nonresident) ? t.nonresident : null,
      // The agency's word for an unlimited hunt, and each line's own figures when the lines differ (never summed).
      printed: typeof t.printed === 'string' && t.printed ? t.printed : null,
      lines: Array.isArray(t.lines) ? t.lines.map((l) => (Array.isArray(l) ? l.map((v) => (isNum(v) ? v : null)) : [null, null, null])) : [],
    },
    closedNR,
    open: { R: open.R === undefined ? true : open.R, NR: open.NR === undefined ? null : open.NR },
    youth: typeof row.youthOnly === 'boolean' ? row.youthOnly : null,
    youthKind: row.youthOnly === true ? 'only' : row.yd ? 'days' : null,
    ages: Array.isArray(row.ya) ? row.ya : null,
    first: false,
    how: { R: (row.how && row.how[0]) ?? null, NR: (row.how && row.how[1]) ?? null },
    say: { R: (row.say && row.say[0]) ?? null, NR: (row.say && row.say[1]) ?? null },
    limits: Array.isArray(row.lim) ? row.lim : [],
    noDraw: row.nd || null,
    seasonWords: row.stext || null,
    pointsKnown: Array.isArray(row.ps),
    points: westernPoints(row, index),
    bag: row.bag ?? null,
    spike: row.spk === 1,
    category: row.cat ?? null,
    privateOnly: typeof row.prv === 'boolean' ? row.prv : null,
    wait: isNum(row.wait) ? row.wait : null,
    drawIds: row.draws || [],
    deadlines,
    year: row.year ?? null,
    current: row.current !== false,
    drawOver: false,
    seasonYear: null,
    agency: (index && index.agency) || state.agency || null,
    // A twin's own dates are further down the page of the number both seasons share.
    href: `/${state.slug}/hunts/${encodeURIComponent(row.code)}/${twin ? '#other-years:~:text=Other%20years' : ''}`,
    raw: row,
  };
}

/** "2026-27 season" where the agency's book covers a hunting year (Alaska, New Mexico), else "2026 season". */
export const seasonYearWords = (slug, year) => (!Number(year) ? null : ['alaska', 'new-mexico'].includes(slug) ? `${year}-${String((Number(year) + 1) % 100).padStart(2, '0')} season` : `${year} season`);

/** The last open day of a record (YYYY-MM-DD), or null when no dates are printed. */
export const lastOpenDay = (F) => (F.ranges.length ? new Date(Math.max(...F.ranges.map((r) => r.end)) * 86400000).toISOString().slice(0, 10) : null);

/**
 * The hunts of one western state to search: { records, older }. This year's list, and the earlier years' hunts whose
 * season is not over on `today`, each with its season year when the state's list holds more than one. `past` keeps every
 * earlier hunt with dates (a month of the calendar can lie behind us). `older` counts the ones left out.
 */
export function statePool(index, info, { today, past = false } = {}) {
  const now = index.hunts.filter((r) => r.current !== false).map((r) => fromWesternRow(r, index, info));
  const before = [...index.hunts.filter((r) => r.current === false).map((r) => fromWesternRow(r, index, info)), ...(index.earlier || []).map((r) => fromWesternRow(r, index, info, { twin: true }))];
  const kept = before.filter((F) => F.ranges.length && (past || lastOpenDay(F) >= today));
  for (const F of kept) F.drawOver = true;
  const records = [...now, ...kept];
  if (new Set(records.map((F) => F.year)).size > 1) for (const F of records) F.seasonYear = seasonYearWords(info.slug, F.year);
  return { records, older: before.filter((F) => !F.twin).length - kept.filter((F) => !F.twin).length, kept: kept.length };
}

/* --------------------------------------------------------- deadlines -- */

const RES_CODE = { resident: 'R', nonresident: 'NR' };

/** The hunt's application deadlines for a residency ('' = both), sorted, as { id, name, close, closeTime }. */
export function deadlinesFor(F, residency = '') {
  const r = RES_CODE[residency] || null;
  // A tag that is simply bought, or had from a landowner or an operator, has no application deadline.
  if (r && ((F.how && F.how[r] === 'otc') || F.noDraw === r)) return [];
  // The main and second drawings only: never a landowner, points, raffle, leftover or sale date (hunt-deadline.js).
  return (F.deadlines || [])
    .filter((d) => d.close && isOpenDraw(d) && (!r || residencyMatches(d.residency, r)))
    .sort((a, b) => a.close.localeCompare(b.close));
}

/** The next deadline on or after `today` (YYYY-MM-DD), or null: the main drawing's, else the second one's. */
export function nextDeadline(F, residency, today) {
  return nextOf(deadlinesFor(F, residency), today);
}

/** "for 2027 hunts" when a deadline is for a later season than the hunt's own dates, else ''. */
export const laterWords = (d, F) => (Number(d.seasonYear) > Number(F.year) ? `for ${d.seasonYear} hunts` : '');

/** today (YYYY-MM-DD) + n days. */
export function addDays(today, n) {
  const t = isoDay(today);
  return t === null ? today : new Date((t + Number(n)) * 86400000).toISOString().slice(0, 10);
}

/* ------------------------------------------------------ draw figures -- */

// planner/models/common.js printedRange, levelOf, inRange, rowFor (reading the compact paid row; "<=" added).
function pnum(t) {
  const x = String(t);
  return Number(x.startsWith('.') ? `0${x}` : x);
}
export function printedRange(text) {
  const t = String(text || '').replace(/\s*(PP|BP|points?|pts?)\s*$/i, '').trim();
  let m = t.match(/^(?:<=|≤)\s*(\.?\d+(?:\.\d+)?)$/); // Wyoming's "<= 5": that level and every one below it
  if (m) return { min: 0, max: pnum(m[1]), printed: text };
  m = t.match(/^<\s*(\.?\d+(?:\.\d+)?)$/);
  if (m) return { min: -Infinity, max: pnum(m[1]), max_exclusive: true, printed: text };
  m = t.match(/^(\.?\d+(?:\.\d+)?)\s*[–-]\s*(\.?\d+(?:\.\d+)?)$/);
  if (m) return { min: pnum(m[1]), max: pnum(m[2]), printed: text };
  m = t.match(/^(\.?\d+(?:\.\d+)?)\s*(\+|or more)$/);
  if (m) return { min: pnum(m[1]), max: Infinity, printed: text };
  m = t.match(/^(\.?\d+(?:\.\d+)?)$/);
  if (m) return { exact: pnum(m[1]), printed: text };
  return null;
}
// A compact level line: [point_level, point_level_min, point_level_max, printed, applicants, drawn, odds_pct_published]
export function levelOf(row) {
  const [l, a, b, pr] = row;
  if (isNum(l)) return { exact: l };
  if (isNum(a) || isNum(b)) return { min: isNum(a) ? a : -Infinity, max: isNum(b) ? b : Infinity, printed: pr };
  return pr ? printedRange(pr) : null;
}
function inRange(l, p) {
  if ('exact' in l) return l.exact === p;
  return p >= l.min && (l.max_exclusive ? p < l.max : p <= l.max);
}
function rowFor(rows, p) {
  const exact = rows.find((r) => { const l = levelOf(r); return l && 'exact' in l && l.exact === p; });
  if (exact) return exact;
  const ranges = rows.map((r) => ({ r, l: levelOf(r) })).filter((x) => x.l && !('exact' in x.l) && inRange(x.l, p));
  ranges.sort((x, y) => (x.l.max - x.l.min) - (y.l.max - y.l.min) || x.l.max - y.l.max);
  return ranges.length ? ranges[0].r : null;
}
const pct1 = (n) => Math.round(n * 10) / 10;
/** A range line as the agency prints it ("<= 5"), else its two ends. */
const printedLevel = (row) => String(row[3] || [row[1], row[2]].filter(isNum).join(' to ')).replace(/\s*(PP|BP|points?|pts?)\s*$/i, '');

/** planner/labels.js computedLabel (Joe's approved words). */
export const computedLabel = (agency) => `Worked out by HuntPlan from the agency's counts. Not published by ${agency || 'the agency'}.`;
/** "CPW’s", "Utah Division of Wildlife Resources’". */
export const own = (name) => `${name || 'the agency'}${/s$/i.test(name || '') ? '’' : '’s'}`;
export const notPublishedBy = (agency) => `Not published by ${agency || 'the agency'}`;

/**
 * planner/models/common.js readPool, reduced to what the finder sorts and filters on: the agency's line at the
 * hunter's points (or the whole-hunt line), as { status, pct, source: "published" | "computed", label, words, low }.
 * A percent the agency printed is used as printed; one worked out from drawn ÷ applicants carries computedLabel.
 */
export function readPool(pool, points, agency, { usesPoints = true } = {}) {
  const low = isNum(pool.low) ? pool.low : null;
  const year = pool.y ?? '';
  const rows = (pool.lv || []).filter((r) => levelOf(r));
  const p = points === null || points === undefined || points === '' ? null : Number(points);
  const fig = (applicants, drawn, published) => {
    const computed = isNum(applicants) && applicants > 0 && isNum(drawn) ? pct1((drawn / applicants) * 100) : null;
    const pct = isNum(published) ? published : computed;
    return { pct, source: isNum(published) ? 'published' : computed !== null ? 'computed' : null, label: !isNum(published) && computed !== null ? computedLabel(agency) : null };
  };
  if (rows.length && usesPoints) {
    if (p === null || !Number.isFinite(p)) return { status: 'points_not_entered', pct: null, low, words: `${agency} prints this drawing by point level. Enter your points to see your level.` };
    const row = rowFor(rows, p);
    if (!row) return { status: 'no_line_at_your_points', pct: null, low, words: `${own(agency)} ${year} table has no line at ${p} points. HuntPlan does not fill the gap.` };
    const [, , , , applicants, drawn, published] = row;
    if (applicants === 0) return { status: 'no_applicants_at_level', pct: null, low, words: `No applicants at this level in ${own(agency)} ${year} drawing.` };
    const f = fig(applicants, drawn, published);
    const lv = levelOf(row);
    const where = 'exact' in lv ? `at ${p} point${p === 1 ? '' : 's'}` : `for its “${printedLevel(row)}” points line (you hold ${p})`;
    const words = isNum(drawn) ? `${own(agency)} ${year} drawing ${where}: ${drawn} of ${applicants} drew.` : `${own(agency)} ${year} drawing ${where}: ${applicants ?? 'not printed'} applied.`;
    return { status: f.pct === null ? 'drawn_not_published' : 'by_point_level', ...f, low, applicants, drawn, words: withSignal(words, applicants, drawn, f.pct, agency, 'at this level') };
  }
  if (pool.a === 0) return { status: 'no_applicants', pct: null, low, words: `No applicants in ${own(agency)} ${year} drawing.` };
  if (isNum(pool.a) || isNum(pool.pub)) {
    const f = fig(pool.a, pool.d, pool.pub);
    const words = isNum(pool.d) ? `${own(agency)} ${year} drawing, first-choice applicants: ${pool.d} of ${pool.a} drew.` : `${own(agency)} ${year} drawing, first-choice applicants: ${pool.a ?? 'not printed'}.`;
    return { status: f.pct === null ? 'drawn_not_published' : 'overall_only', ...f, low, applicants: pool.a, drawn: pool.d, words: withSignal(words, pool.a, pool.d, f.pct, agency, 'applied') };
  }
  return { status: 'not_published', pct: null, low, words: pool.why || `Draw figures for this hunt are not published by ${agency}.` };
}

// planner/models/common.js allDrewFields / fewFields wording: a figure every applicant drew in, or one resting on
// fewer than 5 applications, says so (a weak signal, not how hard the hunt is to draw).
export const FEW_APPLICANTS = 5;
function withSignal(words, applicants, drawn, pct, agency, where) {
  if (isNum(applicants) && applicants > 0 && isNum(drawn) && drawn >= applicants) {
    return `${words} Every applicant drew (${drawn.toLocaleString('en-US')} of ${applicants.toLocaleString('en-US')}), so ${own(agency)} figure says how many applied, not how hard the hunt is to draw.`;
  }
  if (isNum(applicants) && applicants > 0 && applicants < FEW_APPLICANTS && isNum(pct)) {
    return `${words} Only ${applicants} applicant${applicants === 1 ? '' : 's'} ${where}, so ${own(agency)} ${pct}% rests on ${applicants} application${applicants === 1 ? '' : 's'}.`;
  }
  return words;
}

/** planner/evaluate.js poolsFor (odds part): the residency's own pools, else the combined ones. */
export function poolsFor(paid, residency) {
  const all = (paid && paid.o) || [];
  const r = residency === 'nonresident' ? 'NR' : 'R';
  const mine = all.filter((x) => x.r === r);
  const both = all.filter((x) => x.r === 'combined');
  // A residency's own record with no figure in it never hides the one the agency prints for everybody together.
  const holds = (x) => isNum(x.a) || isNum(x.pub) || isNum(x.low) || (x.lv || []).length > 0;
  return mine.length && (mine.some(holds) || !both.some(holds)) ? mine : both;
}

/** The primary line, chosen as planner/models/common.js makeModel().chance does. */
export function chanceFor(paid, residency, points, agency, opts = {}) {
  const read = poolsFor(paid, residency).map((p) => readPool(p, points, agency, opts));
  return read.find((r) => r.status === 'by_point_level') || read.find((r) => r.status === 'overall_only')
    || read.find((r) => r.status === 'drawn_not_published') || read[0] || null;
}

/**
 * The Pro figures of a western hunt from its paid row (GET /api/w/finder), in the shape the filters read:
 * { chance(res, pts), low(res), harvest, publicLand, trophy }. `state` = { agency, hasPoints }.
 */
export function westernPaidView(paid, state) {
  const agency = state.agency || 'the agency';
  const why = (w) => w || notPublishedBy(agency);
  return {
    chance: (res, pts) => chanceFor(paid, res, pts, agency, { usesPoints: state.hasPoints !== false }),
    low: (res) => {
      if (state.hasPoints === false) return { skip: 'No points in this state' };
      const all = poolsFor(paid, res);
      const pools = all.filter((p) => isNum(p.low));
      if (pools.length) return { value: pools[0].low, year: pools[0].y };
      // The agency printed a level that is not one number ("< 10"): shown as printed, never compared.
      const text = all.find((p) => typeof p.lowp === 'string' && p.lowp);
      return text
        ? { skip: `${agency} prints “${text.lowp}”, not one number`, printed: text.lowp, year: text.y }
        : { skip: `${agency} prints no lowest point level drawn for this hunt` };
    },
    harvest: isNum(paid.hs) ? { value: paid.hs, year: paid.hsy ?? null, note: [paid.hsn || '', fewHunters(paid)].filter(Boolean).join(' ') } : { skip: why(paid.hsw) },
    publicLand: isNum(paid.pl) ? { value: paid.pl } : isNum(paid.plm) ? { value: paid.plm, measured: true, label: paid.plml || null } : { skip: why(paid.plw) },
    report: (key, res) => (key === 'applicants' ? poolsFor(paid, res).map((p) => p.a) : (paid.rp || {})[key]),
    grades: paid.gr || [],
    trophy: paid.tq || (paid.ti && paid.ti.length) ? { designation: paid.tq || null, figures: paid.ti || [] } : { skip: why(paid.tw) },
  };
}

/** Animals an agency has seasons for that HuntPlan's list leaves out, with the agency's own page of them. */
export const NOT_LISTED = {
  // Read on 2026-12-27 under the page's heading "2027 Big Game Seasons".
  oregon: { groups: ['mountain lion'], text: 'Oregon’s cougar season isn’t in HuntPlan’s hunt list. ODFW’s 2027 dates: open statewide January 1 to December 31 with a general season cougar tag, on sale until October 1.', href: 'https://myodfw.com/big-game-hunting/seasons', link: 'See Oregon’s season dates at ODFW' },
};
/** The notes to show for the animals and states searched ([] states = all). */
export const notListed = (groups, states) => Object.entries(NOT_LISTED).filter(([slug, x]) => (!states.length || states.includes(slug)) && x.groups.some((g) => groups.includes(g))).map(([, x]) => x);

/* ------------------------------------------------------------ filters -- */

export const RES_OPTIONS = { resident: 'Resident', nonresident: 'Open to nonresidents', 'closed-nr': 'Closed to nonresidents' };
export const KIND_OPTIONS = { draw: 'Drawn hunts', general: 'General season / over the counter', other: 'Other permits (registration, Tier II, …)' };
export const YOUTH_OPTIONS = { any: 'Every youth hunt', only: 'Youth-only hunts', days: 'Regular hunts with youth days', first: 'Oregon First Time Youth tag hunts', all: 'Adult and youth hunts together', exclude: 'Leave out youth-only hunts' };
/** The choices that show a youth's hunts and nothing else: what /youth/hunts/ offers, and where a hunter's age is asked. */
export const YOUTH_VIEWS = ['any', 'only', 'days', 'first'];
/**
 * Does a hunt belong under a youth choice? `youthKind`: "only" (youth-only hunt), "days" (a wider hunt that sets days or
 * dates aside for youth, alone or with veterans and military) or null. True, false, or null when the agency files don't say.
 */
export function youthFits(F, v) {
  if (v === 'all') return true;
  if (v === 'quiet') return F.youth !== true;
  if (v === 'any') return !!F.youthKind;
  if (v === 'days') return F.youthKind === 'days';
  if (v === 'first') return F.first === true;
  return F.youth === null ? null : v === 'only' ? F.youth : !F.youth;
}
export const DEADLINE_OPTIONS = { 30: 'Deadline in the next 30 days', 60: 'Deadline in the next 60 days', 90: 'Deadline in the next 90 days' };
export const TROPHY_OPTIONS = { any: 'Any agency trophy or quality figure', designation: 'Agency quality or trophy designation' };
export const SORTS = { code: 'Hunt code', name: 'Hunt name', season: 'Season start', tags: 'Most tags', nrtags: 'Most nonresident tags', species: 'Species', state: 'State', deadline: 'Next deadline', chance: 'Best draw chance', points: 'Best use of my points', harvest: 'Highest harvest success', public: 'Most public land' };
/** A sort by one reported figure: "rep:hunters". */
export const reportSort = (sort) => (/^rep:/.test(sort || '') && REPORTS[sort.slice(4)] ? sort.slice(4) : null);

/** Filters that read Pro (paid) figures. */
export const PAID_FILTERS = ['strategy', 'fit', 'drew', 'minChance', 'maxPtsNeeded', 'minHarvest', 'minPublic', 'trophy', 'rep', 'grade'];

/** Defaults; list filters are arrays. */
export function emptyFilters() {
  return { cat: '', land: '', wait: '', minDays: '', grade: '', rep: {}, code: '', states: [], species: '', weapons: [], res: '', unit: '', months: [], kind: '', minTags: '', maxTags: '', minNRTags: '', youth: '', deadline: '', unpublished: false,
    home: '', held: {}, bag: '', alone: false, apart: false, strategy: '', fit: '', drew: '', nodraw: false, ym: '', age: '', pts: '', minChance: '', maxPtsNeeded: '', minHarvest: '', minPublic: '', trophy: '', sort: 'code', dir: '' };
}

/** One limit for every points box on the site, the one My Points uses. No agency's table goes past it. */
export const POINTS_MAX = 99;
/** What is wrong with typed points, in words, or '' when they can be used (or the box is empty). */
export function pointsProblem(v) {
  const t = String(v ?? '').trim();
  if (!t) return '';
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return `“${t.slice(0, 20)}” is not a number. Type your points as a number from 0 to ${POINTS_MAX}.`;
  if (Number(t) < 0) return `Points can’t be below 0. Type a number from 0 to ${POINTS_MAX}.`;
  if (Number(t) > POINTS_MAX) return `${t.slice(0, 20)} is more points than any state gives. Type a number from 0 to ${POINTS_MAX}.`;
  return '';
}
/** Draw results in bands, best to worst (/draw-odds/ draws them; a link from a bar brings one here as `drew`). */
export const DREW_OPTIONS = { all: 'Everyone drew', over50: 'Over 50% drew', mid: '10% to 50% drew', under10: 'Under 10% drew', nobody: 'Nobody drew', none: 'No figure' };
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "2026-10" → "October 2026". */
export const ymWords = (ym) => `${MONTH_FULL[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
/** True when one of the day ranges has a day in the month "YYYY-MM". */
export function openInMonth(ranges, ym) {
  const [y, m] = ym.split('-').map(Number);
  const from = Date.UTC(y, m - 1, 1) / 86400000;
  const to = Date.UTC(y, m, 0) / 86400000;
  return ranges.some((r) => r.start <= to && r.end >= from && r.end >= r.start);
}

const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
const numStr = (v, max = 100000) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n >= 0 && n <= max ? String(n) : '';
};

/**
 * Filters from the URL (shareable). `states` = every slug the finder knows. Old links keep working: ?state=oregon,
 * ?weapon=Archery (an agency word, read through huntWeapons) and ?species=Deer (read as its species group).
 */
export function parseFilters(params, states = []) {
  const known = new Set(states);
  const f = emptyFilters();
  const get = (k) => (params.get(k) ?? '');
  f.code = get('code');
  f.states = [...new Set([...list(get('states')), ...list(get('state'))])].filter((s) => known.has(s));
  f.species = get('species') ? speciesGroup(get('species')) : '';
  const ws = new Set(list(get('weapons')).filter((w) => HUNT_WEAPONS.includes(w)));
  if (get('weapon')) for (const w of huntWeapons(get('weapon'))) ws.add(w);
  f.weapons = HUNT_WEAPONS.filter((w) => ws.has(w));
  f.res = RES_OPTIONS[get('res')] ? get('res') : '';
  f.unit = get('unit');
  f.months = [...new Set(list(get('months')).map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b);
  f.kind = KIND_OPTIONS[get('kind')] ? get('kind') : '';
  f.minTags = numStr(get('minTags'));
  f.maxTags = numStr(get('maxTags'));
  f.minNRTags = numStr(get('minNRTags'));
  f.youth = YOUTH_OPTIONS[get('youth')] ? get('youth') : '';
  f.age = numStr(get('age'), 17);
  f.deadline = DEADLINE_OPTIONS[get('deadline')] ? get('deadline') : '';
  f.unpublished = get('unpublished') === '1';
  f.home = /^[A-Z]{2}$/.test(get('home')) ? get('home') : '';
  // Points held in one state's system: "CO~CO-PREF-…~elk~5" (pointsKey in finder-fit.js, then the points).
  for (const x of params.getAll('held')) {
    const m = /^([A-Z]{2}~[A-Za-z0-9_.:-]{1,80}~[a-z0-9 '()/-]{0,60})~(\d{1,2}(?:\.\d{1,3})?)$/.exec(x);
    if (m) f.held[m[1]] = m[2];
  }
  f.bag = ['male', 'female', 'either'].includes(get('bag')) ? get('bag') : '';
  f.alone = get('alone') === '1';
  f.apart = get('apart') === '1';
  f.strategy = ['now', 'soon', 'long', 'second'].includes(get('strategy')) ? get('strategy') : '';
  f.fit = ['general', 'likely', 'possible', 'longshot', 'ask', 'party', 'unknown'].includes(get('fit')) ? get('fit') : '';
  f.drew = DREW_OPTIONS[get('drew')] ? get('drew') : '';
  f.nodraw = get('nodraw') === '1';
  f.ym = /^20\d\d-(0[1-9]|1[0-2])$/.test(get('ym')) ? get('ym') : '';
  f.pts = pointsProblem(get('pts')) ? '' : numStr(get('pts'), POINTS_MAX);
  f.minChance = numStr(get('minChance'), 100);
  f.maxPtsNeeded = numStr(get('maxPtsNeeded'), POINTS_MAX);
  f.minHarvest = numStr(get('minHarvest'), 100);
  f.minPublic = numStr(get('minPublic'), 100);
  f.trophy = TROPHY_OPTIONS[get('trophy')] ? get('trophy') : '';
  for (const x of params.getAll('rep')) { // "hunters~10~200", either end may be empty
    const [k, a = '', b = ''] = x.split('~');
    const range = [a, b].map((n) => numStr(n, 1e7));
    if (Object.hasOwn(REPORTS, k) && range.some((n) => n !== '')) f.rep[k] = range;
  }
  f.cat = /^[a-z-]+\|.{1,120}$/.test(get('cat')) ? get('cat') : '';
  f.grade = /^[a-z-]+\|.{1,120}$/.test(get('grade')) ? get('grade') : '';
  f.land = LAND_OPTIONS[get('land')] ? get('land') : '';
  f.wait = WAIT_OPTIONS[get('wait')] ? get('wait') : '';
  f.minDays = numStr(get('minDays'), 366);
  f.sort = SORTS[get('sort')] || reportSort(get('sort')) ? get('sort') : (get('sort') === 'rate' ? 'chance' : 'code');
  f.dir = get('dir') === 'rev' ? 'rev' : '';
  return f;
}

/** The URL query for a filter set (only what differs from the defaults). */
export function filtersToParams(f) {
  const q = new URLSearchParams();
  const d = emptyFilters();
  for (const [k, v] of Object.entries(f)) {
    if (!(k in d)) continue;
    if (Array.isArray(v)) { if (v.length) q.set(k, v.join(',')); continue; }
    if (k === 'held') { for (const [key, n] of Object.entries(v || {})) if (n !== '' && n !== null) q.append('held', `${key}~${n}`); continue; }
    if (k === 'rep') { for (const [key, r] of Object.entries(v || {})) if (r.some((n) => n !== '')) q.append('rep', `${key}~${r[0]}~${r[1]}`); continue; }
    if (typeof d[k] === 'boolean') { if (v) q.set(k, '1'); continue; }
    if (k === 'sort' && v === 'code') continue;
    if (v !== '' && v !== null && v !== undefined) q.set(k, String(v));
  }
  return q;
}

/** "GMU 124" → "124", "061" → "61". */
export const bareUnit = (x) => String(x).trim().toLowerCase().replace(/^(gmu|unit|hd|zone|area)s?\s+/, '').replace(/^0+(?=\d)/, '');

const SKIP = (reason) => ({ skip: reason });

/**
 * The filter tests. Each returns true (keep), false (leave out), { skip: reason } (the agency doesn't publish the
 * figure), { locked: true } (a Pro figure this user's access doesn't load) or { pending: words } (kept, with a prompt).
 * ctx: { today, paid(F) → westernPaidView-shaped figures or null, entitled(slug) → bool }.
 */
export const FILTER_TESTS = [
  ['species', 'Species', (F, v) => F.group === v || String(F.species || '').toLowerCase() === v],
  ['weapons', 'Weapon', (F, v) => (F.weapons.length ? F.weapons.some((w) => v.includes(w)) : SKIP(`Weapon not printed (${F.weaponText ?? 'no weapon text'})`))],
  ['res', 'Residency', (F, v) => {
    if (v === 'resident') return F.open.R !== false;
    if (F.open.NR === null) return SKIP('The agency files do not say whether nonresidents may hunt it');
    return v === 'nonresident' ? F.open.NR === true : F.open.NR === false;
  }],
  // The hunter's home state says which side of each state's rules they are on (ctx.res), so a hunt closed to them goes.
  ['home', 'Open to you', (F, v, f, ctx) => {
    const r = ctx.res ? ctx.res(F) : null;
    if (!r) return true;
    return r === 'nonresident' ? (F.open.NR === null ? SKIP('The agency files do not say whether nonresidents may hunt it') : F.open.NR) : F.open.R !== false;
  }],
  ['bag', 'What you can take', (F, v) => (F.bag ? (v === 'male' ? F.bag !== 'female' : F.bag === v) : SKIP('The agency’s bag limit line does not say which sex'))],
  ['alone', 'No overlapping hunts', (F, v, f, ctx) => {
    const n = ctx.overlaps ? ctx.overlaps(F) : null;
    return n === null ? SKIP('No unit or season dates printed') : n === 0;
  }],
  ['apart', 'Clear of your saved hunts', (F, v, f, ctx) => (!ctx.savedClash ? true : F.ranges.length ? !ctx.savedClash(F) : SKIP('No season dates printed'))],
  ['unit', 'Unit', (F, v, f, ctx) => {
    const u = v.trim().toLowerCase();
    // A unit that exists is that unit; a part of a name ("wal") finds every unit that starts with it.
    if (ctx && ctx.isUnit && ctx.isUnit(bareUnit(u))) return F.units.some((x) => bareUnit(x) === bareUnit(u));
    // "124" also finds "GMU 124" and "Unit 124".
    return !u || F.units.some((x) => { const y = x.toLowerCase(); return y.startsWith(u) || bareUnit(y).startsWith(u); });
  }],
  ['months', 'Season months', (F, v) => (F.months.length ? F.months.some((m) => v.includes(m)) : SKIP('No season dates printed'))],
  ['ym', 'Open in the month', (F, v) => (F.ranges.length ? openInMonth(F.ranges, v) : SKIP('No season dates printed'))],
  ['kind', 'Kind of hunt', (F, v) => {
    const groups = (F.kinds && F.kinds.length ? F.kinds : [F.kind]).map(kindGroup).filter((g) => g !== null);
    return groups.length ? groups.includes(v) : SKIP('Kind of hunt not stated');
  }],
  ['minTags', 'Tags available', (F, v) => {
    if (F.tags.total !== null) return F.tags.total >= Number(v);
    const by = lineTags(F, 0);
    return by.length ? by.some((n) => n >= Number(v)) : SKIP('No tag number published');
  }],
  // A hunt with no tag number is already counted by minTags when both ends are set.
  ['maxTags', 'Tags available', (F, v, f) => {
    if (F.tags.total !== null) return F.tags.total <= Number(v);
    const by = lineTags(F, 0);
    if (!by.length) return f.minTags !== '' ? true : SKIP('No tag number published');
    return by.some((n) => n <= Number(v) && n >= Number(f.minTags || 0));
  }],
  ['minNRTags', 'Nonresident tags', (F, v) => {
    if (F.open.NR === false) return false;
    if (F.tags.NR !== null) return F.tags.NR >= Number(v);
    const by = lineTags(F, 2);
    return by.length ? by.some((n) => n >= Number(v)) : SKIP('No nonresident tag number published');
  }],
  ['youth', 'Youth', (F, v) => youthFits(F, v) ?? SKIP('The agency files do not say whether it is youth-only')],
  // Asked only beside a youth choice: the ages printed for youth hunts say nothing about the others.
  ['age', 'Hunter’s age', (F, v, f) => {
    if (!YOUTH_VIEWS.includes(f.youth)) return true;
    const [min, max] = f.youth === 'first' ? [12, 17] : F.ages || [null, null];
    if (min === null && max === null) return SKIP('No youth ages loaded for this hunt');
    return (min === null || Number(v) >= min) && (max === null || Number(v) <= max);
  }],
  ['deadline', 'Deadline', (F, v, f, ctx) => {
    const ds = deadlinesFor(F, ctx.res && f.home ? ctx.res(F) : f.res === 'resident' ? 'resident' : f.res ? 'nonresident' : '');
    if (!ds.length) return SKIP('No application deadline printed for this hunt');
    const until = addDays(ctx.today, v);
    return ds.some((d) => d.close >= ctx.today && d.close <= until);
  }],
  ['cat', 'Agency hunt type', (F, v) => (v.startsWith(`${F.slug}|`) ? (F.category ? v === `${F.slug}|${F.category}` : SKIP('No hunt type printed')) : false)],
  ['land', 'Private land', (F, v) => (F.privateOnly === null ? v === 'open' || SKIP('The data does not say whether it is private land only') : F.privateOnly === (v === 'private'))],
  ['wait', 'Waiting period', (F, v) => (F.wait === null ? SKIP('No waiting period loaded for this hunt') : F.wait <= Number(v))],
  ['minDays', 'Season length', (F, v) => { const n = seasonDays(F.ranges); return n === null ? SKIP('No season dates printed') : n >= Number(v); }],
  ['grade', 'Agency rating', (F, v, f, ctx) => (v.startsWith(`${F.slug}|`) ? paidTest(F, ctx, (P) => P.grades.some((g) => v === `${F.slug}|${g}`)) : false)],
  ['strategy', 'Draw strategy', (F, v, f, ctx) => (ctx.strategy ? paidTest(F, ctx, () => ctx.strategy(F, v)) : true)],
  // The bar a hunt stands in on /draw-odds/, worked out by that page's own code (ctx.drew).
  ['drew', 'Last draw result', (F, v, f, ctx) => paidTest(F, ctx, () => (ctx.drew ? ctx.drew(F) === v : SKIP('Draw results are not loaded')))],
  // Only a hunt with a printed or worked-out percent can pass; `nodraw` (from Search) also keeps the ones with no drawing.
  ['minChance', 'Draw chance at my points', (F, v, f, ctx) => paidTest(F, ctx, (P) => {
    if (ctx.fit) {
      const x = ctx.fit(F);
      if (x.group === 'general') return f.nodraw ? true : SKIP('No drawing, so there is no draw chance');
      if (x.group === 'ask') return SKIP('Enter your points to see your level');
      return isNum(x.pct) ? x.pct >= Number(v) : SKIP('No draw figure at your points');
    }
    const c = P.chance(f.res === 'nonresident' || f.res === 'closed-nr' ? 'nonresident' : 'resident', f.pts);
    if (c && c.status === 'points_not_entered') return SKIP('Enter your points to see your level');
    if (!c || c.pct === null || c.pct === undefined) return SKIP(c ? c.words : 'No draw figures');
    return c.pct >= Number(v);
  })],
  ['maxPtsNeeded', 'Points needed last year', (F, v, f, ctx) => paidTest(F, ctx, (P) => {
    const r = P.low(ctx.res ? ctx.res(F) : f.res === 'nonresident' ? 'nonresident' : 'resident');
    return r.skip ? r : r.value <= Number(v);
  })],
  ['minHarvest', 'Harvest success', (F, v, f, ctx) => paidTest(F, ctx, (P) => (P.harvest.skip ? P.harvest : P.harvest.value >= Number(v)))],
  ['minPublic', 'Public land', (F, v, f, ctx) => paidTest(F, ctx, (P) => (P.publicLand.skip ? P.publicLand : P.publicLand.value >= Number(v)))],
  ['trophy', 'Trophy indicators', (F, v, f, ctx) => paidTest(F, ctx, (P) => {
    if (P.trophy.skip) return P.trophy;
    return v === 'designation' ? (P.trophy.designation ? true : SKIP('The agency prints no quality or trophy designation here')) : true;
  })],
];

function paidTest(F, ctx, fn) {
  if (!ctx.entitled || !ctx.entitled(F.slug)) return { locked: true };
  const P = ctx.paid && ctx.paid(F);
  if (!P) return SKIP('Pro figures for this hunt are not loaded');
  return fn(P);
}

/** One reported figure against its range. A hunt with several (one for each unit or herd) fits when any of them does. */
const reportTest = (key) => (F, v, f, ctx) => paidTest(F, ctx, (P) => {
  const ok = reportFits(P.report(key, reportRes(F, f, ctx)), v);
  return ok === null ? SKIP(REPORTS[key].in.includes(F.slug) ? 'No figure for this hunt' : 'Not reported by this state, or not loaded in HuntPlan') : ok;
});
const reportRes = (F, f, ctx) => (ctx.res ? ctx.res(F) : f.res === 'nonresident' ? 'nonresident' : 'resident');

/** The reported figures a filter or the sort reads, in words, for the hunt's line in the results. */
export function activeReportWords(F, f, ctx) {
  const keys = [...new Set([...Object.keys(f.rep || {}), reportSort(f.sort)].filter(Boolean))];
  const P = keys.length && ctx.paid ? ctx.paid(F) : null;
  return P ? keys.map((k) => reportWords(k, P.report(k, reportRes(F, f, ctx)))).filter(Boolean) : [];
}

const active = (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).length > 0 : Array.isArray(v) ? v.length > 0 : v !== '' && v !== null && v !== undefined && v !== false);

/**
 * Run the filters (not the code search). Returns { rows, left, locked, pending }:
 *   rows    the hunts kept (with f.unpublished, also the hunts a filter skipped, marked in `notes`)
 *   left    [{ key, label, slug, reason, count }] hunts a filter could not read (figure not published)
 *   locked  { <slug>: count } hunts left out of a Pro filter because this user can't load that state's Pro figures
 *   pending number of hunts kept with a prompt (points not entered)
 * Each kept row is { F, notes: [{ key, label, reason }] }.
 */
export function applyFilters(all, f, ctx) {
  // A draw result is read for one residency in each state, and by the drawing's own rules on who may enter.
  const byDraw = f.drew ? ['res', 'home', 'youth'] : [];
  const tests = [...FILTER_TESTS.filter(([k]) => active(k, f[k]) && !byDraw.includes(k)).map(([k, label, test]) => [k, label, test, f[k]]),
    ...Object.entries(f.rep || {}).map(([k, range]) => [`rep.${k}`, REPORTS[k].label, reportTest(k), range])];
  const left = new Map();
  const locked = {};
  let pending = 0;
  const rows = [];
  for (const F of all) {
    let keep = true;
    const notes = [];
    let isPending = false;
    for (const [k, label, test, value] of tests) {
      const r = test(F, value, f, ctx);
      if (r === true) continue;
      if (r === false) { keep = false; break; }
      if (r.locked) { locked[F.slug] = (locked[F.slug] || 0) + 1; keep = false; break; }
      if (r.pending) { isPending = true; notes.push({ key: k, label, reason: r.pending }); continue; }
      if (r.skip) {
        const id = `${k}|${F.slug}|${r.skip}`;
        if (!left.has(id)) left.set(id, { key: k, label, slug: F.slug, reason: r.skip, count: 0 });
        left.get(id).count++;
        notes.push({ key: k, label, reason: r.skip, unpublished: true });
        if (!f.unpublished) { keep = false; break; }
      }
    }
    if (keep) {
      rows.push({ F, notes });
      if (isPending) pending++;
    }
  }
  return { rows, left: [...left.values()], locked, pending };
}

const FILLER = new Set(['a', 'and', 'for', 'hunt', 'hunts', 'in', 'only', 'tag', 'tags', 'the', 'unit', 'units', 'with']);
/** How a hunt matches the typed text: 0 exact code, 1 code starts with it, 2 name holds it, 3 its name, animal, weapon, state and units hold every word, -1 no match. */
function textRank(F, q, qText, words) {
  if (q && F.codes.includes(q)) return 0;
  if (q && F.codes.some((c) => c.startsWith(q))) return 1;
  if (qText.length < 3) return -1;
  if (F.nameLower.includes(qText)) return 2;
  if (!words.length) return -1;
  const hay = `${F.nameLower} ${F.species || ''} ${F.weaponText || ''} ${F.slug.replace('-', ' ')}`.toLowerCase();
  return words.every((w) => (/\d/.test(w) ? F.units.some((u) => bareUnit(u) === w) : hay.includes(w))) ? 3 : -1;
}

/** Code / name search over filtered rows: exact codes first, then codes starting with the text, then names, then hunts whose animal, weapon, state and units fit the words. No sorter: the matches as they come. */
export function searchRows(rows, text, sorter) {
  const q = normCode(text);
  const qText = String(text || '').trim().toLowerCase();
  const words = qText.split(/[\s,]+/).filter((w) => w && !FILLER.has(w));
  const groups = [[], [], [], []];
  if (!q && !qText) groups[0] = [...rows];
  else {
    for (const x of rows) {
      const n = textRank(x.F, q, qText, words);
      if (n >= 0) groups[n].push(x);
    }
  }
  return sorter ? groups.flatMap((g) => g.sort(sorter)) : groups.flat();
}

// One collator for every comparison: localeCompare with options builds a new one on each call (slow on 4,000 hunts).
const collator = new Intl.Collator('en', { numeric: true });
const byCode = (a, b) => collator.compare(a.F.code, b.F.code) || collator.compare(a.F.slug, b.F.slug);

/**
 * A sort function for rows. Missing figures sort last in both directions, never as zero. f.dir 'rev' turns the sort
 * around (fewest tags first, latest season first). ctx as in applyFilters.
 */
export function sorterFor(f, ctx) {
  const turn = f.dir === 'rev' ? -1 : 1;
  const by = (key, sign = 1) => {
    const memo = new Map();
    const get = (F) => {
      if (!memo.has(F.key)) memo.set(F.key, key(F) ?? null);
      return memo.get(F.key);
    };
    return (a, b) => {
      const x = get(a.F);
      const y = get(b.F);
      if (x === null || y === null) return (x === null) - (y === null) || byCode(a, b);
      return (typeof x === 'string' ? collator.compare(x, y) : x - y) * sign * turn || byCode(a, b);
    };
  };
  if (f.sort === 'name') return by((F) => F.name);
  if (f.sort === 'species') return by((F) => F.species);
  if (f.sort === 'state') return by((F) => F.slug);
  if (f.sort === 'season') return by((F) => F.seasonStart);
  if (f.sort === 'tags') return by((F) => F.tags.total, -1);
  if (f.sort === 'nrtags') return by((F) => (F.open.NR === false ? null : F.tags.NR), -1);
  if (f.sort === 'deadline') {
    const res = f.res === 'resident' ? 'resident' : f.res ? 'nonresident' : '';
    return by((F) => (nextDeadline(F, ctx.res && f.home ? ctx.res(F) : res, ctx.today) || {}).close);
  }
  const paid = (F) => (ctx.entitled && ctx.entitled(F.slug) && ctx.paid ? ctx.paid(F) : null);
  // A hunt placed by its point level, with no percent printed, sorts at the foot of its group.
  if (ctx.fit && f.sort === 'chance') return by((F) => { const x = paid(F) ? ctx.fit(F) : null; return x ? (x.group === 'general' ? 101 : isNum(x.pct) ? x.pct : { likely: 50, possible: 25, longshot: 0 }[x.group] ?? null) : null; }, -1);
  if (ctx.fit && f.sort === 'points') {
    const need = by((F) => { const x = paid(F) ? ctx.fit(F) : null; return x && x.group === 'likely' && isNum(x.need) ? x.need : null; }, -1);
    return need;
  }
  const rk = reportSort(f.sort);
  if (rk) {
    const low = !!REPORTS[rk].low; // of several figures, the one the order is about
    return by((F) => { const P = paid(F); const v = P ? figures(P.report(rk, reportRes(F, f, ctx))) : []; return v.length ? Math[low ? 'min' : 'max'](...v) : null; }, low ? 1 : -1);
  }
  if (f.sort === 'harvest') return by((F) => { const P = paid(F); return P && !P.harvest.skip ? P.harvest.value : null; }, -1);
  if (f.sort === 'public') return by((F) => { const P = paid(F); return P && !P.publicLand.skip ? P.publicLand.value : null; }, -1);
  if (f.sort === 'chance') {
    const res = f.res === 'nonresident' || f.res === 'closed-nr' ? 'nonresident' : 'resident';
    return by((F) => {
      const P = ctx.entitled && ctx.entitled(F.slug) && ctx.paid ? ctx.paid(F) : null;
      const c = P ? P.chance(res, f.pts) : null;
      return c && isNum(c.pct) ? c.pct : null;
    }, -1);
  }
  return (a, b) => byCode(a, b) * turn;
}

/* ------------------------------------------------- figures for charts -- */

/**
 * The hunts one chart counts: every filter and the typed text, except the chart's own filters `keys`, so the months
 * you didn't pick keep their counts beside the ones you did. `kept` is applyFilters' rows for the same filters.
 */
export function facetRows(all, f, ctx, keys, kept) {
  const none = emptyFilters();
  const off = Object.fromEntries(keys.map((k) => [k, none[k]]));
  const rows = keys.some((k) => active(k, f[k])) || !kept ? applyFilters(all, { ...f, ...off }, ctx).rows : kept;
  return searchRows(rows, f.code);
}

/** Hunts with a season day in each month (index 0 = January), and how many hunts print no season dates. */
export function monthTally(rows) {
  const counts = Array(12).fill(0);
  let missing = 0;
  for (const { F } of rows) {
    if (!F.months.length) missing++;
    for (const m of F.months) counts[m - 1]++;
  }
  return { counts, missing };
}

/** Rows counted by key(F), most first: [{ key, value }]. A null key is left out. */
export function tally(rows, key) {
  const m = new Map();
  for (const { F } of rows) {
    const k = key(F);
    if (k !== null && k !== undefined && k !== '') m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m].map(([k, value]) => ({ key: k, value })).sort((a, b) => b.value - a.value || collator.compare(a.key, b.key));
}

/** Published whole-hunt tag figures in order, and how many hunts have none (each hunt's own figure; never added up). */
export function tagFigures(rows) {
  const values = rows.map(({ F }) => F.tags.total).filter(isNum).sort((a, b) => a - b);
  return { values, missing: rows.length - values.length };
}

/** Days two hunts are both open, as day ranges. Only a comparison of the dates the agencies printed. */
export function sharedDays(a, b) {
  const out = [];
  for (const x of a) {
    for (const y of b) {
      const start = Math.max(x.start, y.start);
      const end = Math.min(x.end, y.end);
      if (start <= end && !out.some((r) => r.start === start && r.end === end)) out.push({ start, end });
    }
  }
  return out.sort((x, y) => x.start - y.start);
}

/** Species options across the loaded hunts: the planner's species groups first, then each state's own word. */
export function speciesOptions(all) {
  const seen = new Map();
  for (const F of all) if (F.group && !seen.has(F.group)) seen.set(F.group, 0);
  for (const F of all) if (F.group) seen.set(F.group, seen.get(F.group) + 1);
  const big = BIG_GAME_GROUPS.filter((g) => seen.has(g));
  const rest = [...seen.keys()].filter((g) => !BIG_GAME_GROUPS.includes(g)).sort();
  return [...big, ...rest].map((g) => ({ value: g, count: seen.get(g) }));
}

/** "From 2 hunters." when the success rate rests on fewer than five; what the agency's own counts say when they disagree with its percent. */
function fewHunters(paid) {
  const [n] = figures((paid.rp || {}).hunters);
  return isNum(n) && n > 0 && n < 5 ? `From ${n} ${n === 1 ? 'hunter' : 'hunters'}.` : '';
}
/** The figure the list is sorted by, on each row (the table has no column for these): "Harvest success 34% (2025)". '' when it isn't one. */
export function sortFigure(P, sort, res) {
  if (!P || !['harvest', 'public', 'points'].includes(sort)) return '';
  const x = sort === 'harvest' ? P.harvest : sort === 'public' ? P.publicLand : P.low(res);
  const label = { harvest: 'Harvest success', public: 'Public land', points: 'Lowest points drawn' }[sort];
  if (!x || x.skip) return `${label}: not published`;
  return `${label} ${x.printed || x.value}${sort === 'points' ? '' : '%'}${x.year ? ` (${x.year})` : ''}`;
}
