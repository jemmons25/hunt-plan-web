// Hunt Finder filter logic, shared by the browser (public/js/hunt-finder.js) and the tests (tests/finder.test.mjs).
// Pure functions, no DOM, no imports, so it runs unchanged under node.
//
// Every state's hunts become one record shape (fromAppHunt for Oregon and Idaho, fromWesternRow for the western
// states' /data/w/<slug>/index.json rows), and one set of filters runs over all of them. The filters follow the app
// repo's planner (planner/filters.js "Filters 2.0"): a filter reads only a figure the agency publishes; a hunt whose
// figure is missing is never read as zero. It is left out of that filter's results and counted, with the reason, in
// `left`, and the finder offers to show those hunts too, marked "Not published by <agency>".
// Word-for-word copies from the planner are named above each block (planner/normalize.js, planner/models/common.js).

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
  return t;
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

/* ------------------------------------------------------- the record -- */

export const KIND_WORDS = { draw: 'Drawn hunt', general: 'General season' };
/** The kind group a filter uses: "draw", "general" or "other" (registration, Tier II, …); null when not stated. */
export const kindGroup = (kind) => (!kind ? null : kind === 'draw' || kind === 'general' ? kind : 'other');

const tagKey = (d) => Object.keys(d || {}).filter((k) => /^tagsAuthorized\d{4}$/.test(k)).sort().pop();

/**
 * An Oregon or Idaho hunt (public row from /data/<state>/<year>.json, paid fields merged when entitled).
 * `state` = { slug, name, agency, hasPoints }.
 */
export function fromAppHunt(h, state) {
  const d = h.details || {};
  const tk = tagKey(d);
  const total = isNum(h.tags) ? h.tags : tk ? toNum(d[tk]) : null;
  const iso = isoRanges([{ open: h.seasonStart || d.seasonStart, close: h.seasonEnd || d.seasonEnd }, ...(Array.isArray(d.seasonDates) ? d.seasonDates : [])]);
  const ranges = iso.length ? iso : textRanges(d.seasonDatesText || '', h.year);
  const closedNR = typeof d.closedToNonresidents === 'boolean' ? d.closedToNonresidents : null;
  const weapon = h.weapon || d.weaponType || null;
  const w = weaponClasses(weapon);
  const kind = d.isGeneral === true ? 'general' : d.isControlled === true ? 'draw' : null;
  return {
    key: `${state.slug}|${h.id}`,
    slug: state.slug,
    source: 'app',
    id: h.id,
    code: String(h.huntCode ?? ''),
    codes: [normCode(h.huntCode)],
    name: h.name || String(h.huntCode ?? ''),
    nameLower: String(h.name || '').toLowerCase(),
    species: h.species || null,
    group: speciesGroup(h.species),
    weaponText: weapon,
    weapons: w.classes.sort(),
    units: (h.units || []).map(String),
    ranges,
    months: monthsOf(ranges),
    seasonStart: ranges.length ? Math.min(...ranges.map((r) => r.start)) : null,
    kind,
    tags: { total, R: toNum(d.residentTags2026), NR: toNum(d.nonResidentTags2026) },
    closedNR,
    open: { R: h.residency !== 'nonresident', NR: h.residency === 'resident' || closedNR === true ? false : true },
    youth: typeof d.isYouth === 'boolean' ? d.isYouth : null,
    drawIds: [],
    deadlines: [],
    year: h.year ?? null,
    current: true,
    agency: state.agency || null,
    href: null,
    raw: h,
  };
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
export function fromWesternRow(row, index, state) {
  const ranges = isoRanges(row.season);
  const w = weaponClasses(row.weapon);
  const deadlines = (row.draws || []).map((id) => ({ id, ...((index && index.deadlines && index.deadlines[id]) || {}) }));
  const t = row.tags || {};
  const closedNR = typeof row.closedNR === 'boolean' ? row.closedNR : null;
  const open = row.open && typeof row.open === 'object' ? row.open : { R: true, NR: closedNR === true ? false : null };
  return {
    key: `${state.slug}|${row.code}`,
    slug: state.slug,
    source: 'western',
    id: westernSavedId(state.slug, row.code),
    code: String(row.hunt_id || row.code),
    urlCode: row.code,
    codes: [...new Set([normCode(row.hunt_id), normCode(row.code)].filter(Boolean))],
    name: row.name || String(row.hunt_id || row.code),
    nameLower: String(row.name || '').toLowerCase(),
    species: row.species || null,
    group: speciesGroup(row.species),
    weaponText: row.weapon ?? null,
    weapons: w.classes.sort(),
    units: (row.units || []).map(String),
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
    drawIds: row.draws || [],
    deadlines,
    year: row.year ?? null,
    current: row.current !== false,
    agency: (index && index.agency) || state.agency || null,
    href: `/${state.slug}/hunts/${encodeURIComponent(row.code)}/`,
    raw: row,
  };
}

/* --------------------------------------------------------- deadlines -- */

const RES_CODE = { resident: 'R', nonresident: 'NR' };

/** The hunt's application deadlines for a residency ('' = both), sorted, as { id, name, close, closeTime }. */
export function deadlinesFor(F, residency = '') {
  const r = RES_CODE[residency] || null;
  return (F.deadlines || [])
    .filter((d) => d.close && (!r || residencyMatches(d.residency, r)))
    .sort((a, b) => a.close.localeCompare(b.close));
}

/** The next deadline on or after `today` (YYYY-MM-DD), or null. */
export function nextDeadline(F, residency, today) {
  return deadlinesFor(F, residency).find((d) => d.close >= today) || null;
}

/** today (YYYY-MM-DD) + n days. */
export function addDays(today, n) {
  const t = isoDay(today);
  return t === null ? today : new Date((t + Number(n)) * 86400000).toISOString().slice(0, 10);
}

/* ------------------------------------------------------ draw figures -- */

// planner/models/common.js printedRange, levelOf, inRange, rowFor (copied, reading the compact paid row).
function pnum(t) {
  const x = String(t);
  return Number(x.startsWith('.') ? `0${x}` : x);
}
export function printedRange(text) {
  const t = String(text || '').replace(/\s*(PP|BP|points?|pts?)\s*$/i, '').trim();
  let m = t.match(/^<\s*(\.?\d+(?:\.\d+)?)$/);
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
function levelOf(row) {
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

/** planner/labels.js computedLabel (Joe's approved words). */
export const computedLabel = (agency) => `Worked out by HuntPlan from the agency's counts. Not published by ${agency || 'the agency'}.`;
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
    if (!row) return { status: 'no_line_at_your_points', pct: null, low, words: `${agency}'s ${year} table has no line at ${p} points. HuntPlan does not fill the gap.` };
    const [, , , , applicants, drawn, published] = row;
    if (applicants === 0) return { status: 'no_applicants_at_level', pct: null, low, words: `No applicants at this level in ${agency}'s ${year} drawing.` };
    const f = fig(applicants, drawn, published);
    const words = isNum(drawn) ? `${agency}'s ${year} drawing at ${p} points: ${drawn} of ${applicants} drew.` : `${agency}'s ${year} drawing at ${p} points: ${applicants ?? 'not printed'} applied.`;
    return { status: f.pct === null ? 'drawn_not_published' : 'by_point_level', ...f, low, applicants, drawn, words: withSignal(words, applicants, drawn, f.pct, agency, 'at this level') };
  }
  if (pool.a === 0) return { status: 'no_applicants', pct: null, low, words: `No applicants in ${agency}'s ${year} drawing.` };
  if (isNum(pool.a) || isNum(pool.pub)) {
    const f = fig(pool.a, pool.d, pool.pub);
    const words = isNum(pool.d) ? `${agency}'s ${year} drawing, first-choice applicants: ${pool.d} of ${pool.a} drew.` : `${agency}'s ${year} drawing, first-choice applicants: ${pool.a ?? 'not printed'}.`;
    return { status: f.pct === null ? 'drawn_not_published' : 'overall_only', ...f, low, applicants: pool.a, drawn: pool.d, words: withSignal(words, pool.a, pool.d, f.pct, agency, 'applied') };
  }
  return { status: 'not_published', pct: null, low, words: pool.why || `Draw figures for this hunt are not published by ${agency}.` };
}

// planner/models/common.js allDrewFields / fewFields wording: a figure every applicant drew in, or one resting on
// fewer than 5 applications, says so (a weak signal, not how hard the hunt is to draw).
export const FEW_APPLICANTS = 5;
function withSignal(words, applicants, drawn, pct, agency, where) {
  if (isNum(applicants) && applicants > 0 && isNum(drawn) && drawn >= applicants) {
    return `${words} Every applicant drew (${drawn.toLocaleString('en-US')} of ${applicants.toLocaleString('en-US')}), so ${agency}'s figure says how many applied, not how hard the hunt is to draw.`;
  }
  if (isNum(applicants) && applicants > 0 && applicants < FEW_APPLICANTS && isNum(pct)) {
    return `${words} Only ${applicants} applicant${applicants === 1 ? '' : 's'} ${where}, so ${agency}'s ${pct}% rests on ${applicants} application${applicants === 1 ? '' : 's'}.`;
  }
  return words;
}

/** planner/evaluate.js poolsFor (odds part): the residency's own pools, else the combined ones. */
export function poolsFor(paid, residency) {
  const all = (paid && paid.o) || [];
  const r = residency === 'nonresident' ? 'NR' : 'R';
  const mine = all.filter((x) => x.r === r);
  return mine.length ? mine : all.filter((x) => x.r === 'combined');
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
    harvest: isNum(paid.hs) ? { value: paid.hs, year: paid.hsy ?? null } : { skip: why(paid.hsw) },
    publicLand: isNum(paid.pl) ? { value: paid.pl } : isNum(paid.plm) ? { value: paid.plm, measured: true, label: paid.plml || null } : { skip: why(paid.plw) },
    trophy: paid.tq || (paid.ti && paid.ti.length) ? { designation: paid.tq || null, figures: paid.ti || [] } : { skip: why(paid.tw) },
  };
}

/* ------------------------------------------------------------ filters -- */

export const RES_OPTIONS = { resident: 'Resident', nonresident: 'Open to nonresidents', 'closed-nr': 'Closed to nonresidents' };
export const KIND_OPTIONS = { draw: 'Drawn hunts', general: 'General season / over the counter', other: 'Other permits (registration, Tier II, …)' };
export const YOUTH_OPTIONS = { only: 'Youth hunts only', exclude: 'Leave out youth-only hunts' };
export const DEADLINE_OPTIONS = { 30: 'Deadline in the next 30 days', 60: 'Deadline in the next 60 days', 90: 'Deadline in the next 90 days' };
export const TROPHY_OPTIONS = { any: 'Any agency trophy or quality figure', designation: 'Agency quality or trophy designation' };
export const SORTS = { code: 'Hunt code', name: 'Hunt name', season: 'Season start', tags: 'Most tags', nrtags: 'Most nonresident tags', species: 'Species', state: 'State', deadline: 'Next deadline', chance: 'Best draw chance' };

/** Filters that read Pro (paid) figures. */
export const PAID_FILTERS = ['minChance', 'maxPtsNeeded', 'minHarvest', 'minPublic', 'trophy'];

/** Defaults; list filters are arrays. */
export function emptyFilters() {
  return { code: '', states: [], species: '', weapons: [], res: '', unit: '', months: [], kind: '', minTags: '', maxTags: '', minNRTags: '', youth: '', deadline: '', unpublished: false,
    pts: '', minChance: '', maxPtsNeeded: '', minHarvest: '', minPublic: '', trophy: '', sort: 'code', dir: '' };
}

const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
const numStr = (v, max = 100000) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n >= 0 && n <= max ? String(n) : '';
};

/**
 * Filters from the URL (shareable). `states` = every slug the finder knows. Old links keep working: ?state=oregon,
 * ?weapon=Archery (an agency word, read through weaponClasses) and ?species=Deer (read as its species group).
 */
export function parseFilters(params, states = []) {
  const known = new Set(states);
  const f = emptyFilters();
  const get = (k) => (params.get(k) ?? '');
  f.code = get('code');
  f.states = [...new Set([...list(get('states')), ...list(get('state'))])].filter((s) => known.has(s));
  f.species = get('species') ? speciesGroup(get('species')) : '';
  const ws = new Set(list(get('weapons')).filter((w) => WEAPONS.includes(w)));
  if (get('weapon')) for (const w of weaponClasses(get('weapon')).classes) ws.add(w);
  f.weapons = WEAPONS.filter((w) => ws.has(w));
  f.res = RES_OPTIONS[get('res')] ? get('res') : '';
  f.unit = get('unit');
  f.months = [...new Set(list(get('months')).map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b);
  f.kind = KIND_OPTIONS[get('kind')] ? get('kind') : '';
  f.minTags = numStr(get('minTags'));
  f.maxTags = numStr(get('maxTags'));
  f.minNRTags = numStr(get('minNRTags'));
  f.youth = YOUTH_OPTIONS[get('youth')] ? get('youth') : '';
  f.deadline = DEADLINE_OPTIONS[get('deadline')] ? get('deadline') : '';
  f.unpublished = get('unpublished') === '1';
  f.pts = numStr(get('pts'), 40);
  f.minChance = numStr(get('minChance'), 100);
  f.maxPtsNeeded = numStr(get('maxPtsNeeded'), 40);
  f.minHarvest = numStr(get('minHarvest'), 100);
  f.minPublic = numStr(get('minPublic'), 100);
  f.trophy = TROPHY_OPTIONS[get('trophy')] ? get('trophy') : '';
  f.sort = SORTS[get('sort')] ? get('sort') : (get('sort') === 'rate' ? 'chance' : 'code');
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
    if (k === 'unpublished') { if (v) q.set(k, '1'); continue; }
    if (k === 'sort' && v === 'code') continue;
    if (v !== '' && v !== null && v !== undefined) q.set(k, String(v));
  }
  return q;
}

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
  ['unit', 'Unit', (F, v) => {
    const u = v.trim().toLowerCase();
    return !u || F.units.some((x) => x.toLowerCase() === u || x.toLowerCase().startsWith(u));
  }],
  ['months', 'Season months', (F, v) => (F.months.length ? F.months.some((m) => v.includes(m)) : SKIP('No season dates printed'))],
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
  ['youth', 'Youth', (F, v) => (F.youth === null ? SKIP('The agency files do not say whether it is youth-only') : v === 'only' ? F.youth : !F.youth)],
  ['deadline', 'Deadline', (F, v, f, ctx) => {
    const ds = deadlinesFor(F, f.res === 'resident' ? 'resident' : f.res ? 'nonresident' : '');
    if (!ds.length) return SKIP('No application deadline printed for this hunt');
    const until = addDays(ctx.today, v);
    return ds.some((d) => d.close >= ctx.today && d.close <= until);
  }],
  ['minChance', 'Draw chance at my points', (F, v, f, ctx) => paidTest(F, ctx, (P) => {
    const c = P.chance(f.res === 'nonresident' || f.res === 'closed-nr' ? 'nonresident' : 'resident', f.pts);
    if (c && c.status === 'points_not_entered') return { pending: 'Enter your points to see your level.' };
    if (!c || c.pct === null || c.pct === undefined) return SKIP(c ? c.words : 'No draw figures');
    return c.pct >= Number(v);
  })],
  ['maxPtsNeeded', 'Points needed last year', (F, v, f, ctx) => paidTest(F, ctx, (P) => {
    const r = P.low(f.res === 'nonresident' ? 'nonresident' : 'resident');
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

const active = (k, v) => (Array.isArray(v) ? v.length > 0 : v !== '' && v !== null && v !== undefined && v !== false);

/**
 * Run the filters (not the code search). Returns { rows, left, locked, pending }:
 *   rows    the hunts kept (with f.unpublished, also the hunts a filter skipped, marked in `notes`)
 *   left    [{ key, label, slug, reason, count }] hunts a filter could not read (figure not published)
 *   locked  { <slug>: count } hunts left out of a Pro filter because this user can't load that state's Pro figures
 *   pending number of hunts kept with a prompt (points not entered)
 * Each kept row is { F, notes: [{ key, label, reason }] }.
 */
export function applyFilters(all, f, ctx) {
  const tests = FILTER_TESTS.filter(([k]) => active(k, f[k]));
  const left = new Map();
  const locked = {};
  let pending = 0;
  const rows = [];
  for (const F of all) {
    let keep = true;
    const notes = [];
    let isPending = false;
    for (const [k, label, test] of tests) {
      const r = test(F, f[k], f, ctx);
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

/** How a hunt matches the typed code or name: 0 exact code, 1 code starts with it, 2 name holds it, -1 no match. */
function textRank(F, q, qText) {
  if (q && F.codes.includes(q)) return 0;
  if (q && F.codes.some((c) => c.startsWith(q))) return 1;
  return qText.length >= 3 && F.nameLower.includes(qText) ? 2 : -1;
}

/** Code / name search over filtered rows: exact codes first, then codes starting with the text, then names. No sorter: the matches as they come. */
export function searchRows(rows, text, sorter) {
  const q = normCode(text);
  const qText = String(text || '').trim().toLowerCase();
  const groups = [[], [], []];
  if (!q && !qText) groups[0] = [...rows];
  else {
    for (const x of rows) {
      const n = textRank(x.F, q, qText);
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
    return by((F) => (nextDeadline(F, res, ctx.today) || {}).close);
  }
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
