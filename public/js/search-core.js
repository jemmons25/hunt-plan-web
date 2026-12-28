// Plain words → the Hunt Explorer's filters, for /search/ (public/js/search.js) and the tests (tests/search.test.mjs).
// Pure functions: no DOM, no network, no AI service. A list of rules reads the words; what no rule reads is looked up in
// the loaded hunts (hunt numbers, unit and hunt names) and what is still left is reported back, never guessed at.
//
// parseQuery() gives { f, x }: `f` is a finder-core.js filter set, run by the Explorer's own applyFilters(), so a search
// and the Explorer always agree. `x` holds what the Explorer has no filter for (exact dates, cost, kinds of deer, …),
// tested by EXTRA_TESTS under the same rule: a figure the agency doesn't publish is counted and offered, never dropped.

import {
  BIG_GAME_GROUPS, MONTH_LABELS, PAID_FILTERS, POINTS_MAX, WEAPONS, WEAPON_WORDS, addDays, applyFilters, bareUnit, deadlinesFor, emptyFilters, filtersToParams, normCode, notListed, searchRows,
} from './finder-core.js';
import { closedTo, noDrawing } from './finder-fit.js';
import { US_STATES } from './western-plan-lib.js';

export const MAX_QUERY = 300;
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const re = (src) => new RegExp(src, 'g');
const pad = (n) => String(n).padStart(2, '0');
const n0 = (n) => Number(n).toLocaleString('en-US');

/* ----------------------------------------------------------- the words -- */

/** The states HuntPlan covers: slug → [name, abbreviation]. */
export const COVERED = {
  alaska: ['Alaska', 'AK'], arizona: ['Arizona', 'AZ'], california: ['California', 'CA'], colorado: ['Colorado', 'CO'], idaho: ['Idaho', 'ID'], montana: ['Montana', 'MT'],
  nevada: ['Nevada', 'NV'], 'new-mexico': ['New Mexico', 'NM'], oregon: ['Oregon', 'OR'], utah: ['Utah', 'UT'], washington: ['Washington', 'WA'], wyoming: ['Wyoming', 'WY'],
};
const SLUG_OF = Object.fromEntries(Object.entries(COVERED).map(([slug, [, st]]) => [st, slug]));
const ABBR_OF_NAME = Object.fromEntries(US_STATES.map(([st, name]) => [name.toLowerCase(), st]));
const NAME_OF_ABBR = Object.fromEntries(US_STATES);
const STATE_NAMES = Object.keys(ABBR_OF_NAME).sort((a, b) => b.length - a.length).map((n) => n.replace(/ /g, '\\s*')).join('|');
const ABBRS = US_STATES.map(([st]) => st.toLowerCase()).join('|');
const stateOf = (word) => { const w = word.toLowerCase().replace(/\s+/g, ' ').trim(); return ABBR_OF_NAME[w] || US_STATES.find(([, n]) => n.toLowerCase().replace(/ /g, '') === w.replace(/ /g, ''))?.[0] || (NAME_OF_ABBR[w.toUpperCase()] ? w.toUpperCase() : null); };
// Short words that are also state abbreviations ("elk or deer", "in October", "show me", "hi", "ok", "id").
// Letters nobody means as a word: "elk tx" names a state HuntPlan doesn't cover.
const PLAIN_ST = new Set(['tx', 'fl', 'ny', 'nj', 'nh', 'nc', 'sc', 'nd', 'sd', 'ks', 'ky', 'tn', 'vt', 'wv', 'ct', 'mn']);
const PLACES = '(alberta|british\\s+columbia|saskatchewan|manitoba|ontario|quebec|yukon|newfoundland|nova\\s+scotia|new\\s+brunswick|canada|mexico|africa|new\\s+zealand|europe)';
const EVERYDAY = new Set(['or', 'in', 'me', 'hi', 'ok', 'id', 'co', 'la', 'de', 'oh', 'pa', 'al', 'ma', 'mo', 'ms', 'md', 'mi', 'ga', 'ar', 'va', 'ct', 'sc', 'nc', 'sd', 'nd', 'ne', 'nj', 'nh', 'ny', 'ri', 'tn', 'tx', 'vt', 'wi', 'wv', 'il', 'ia', 'ks', 'ky', 'fl', 'mn', 'dc']);

const NUM_WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, sixty: 60, ninety: 90 };
const NUM = `(\\d[\\d,]*(?:\\.\\d+)?|${Object.keys(NUM_WORDS).join('|')})`;
const num = (s) => (s in NUM_WORDS ? NUM_WORDS[s] : Number(String(s).replace(/,/g, '')));
const MIN = '(?:at\\s+least|(?:a\\s+)?min(?:imum)?(?:\\s+of)?|over|above|more\\s+than|greater\\s+than|better\\s+than|higher\\s+than|longer\\s+than|no\\s+less\\s+than|>=?)';
const MAX = '(?:under|below|less\\s+than|fewer\\s+than|at\\s+most|(?:a\\s+)?max(?:imum)?(?:\\s+of)?|up\\s+to|(?:no|not)\\s+more\\s+than|cheaper\\s+than|within|<=?)';
const strictMin = (w) => /over|above|more|greater|better|higher|longer|>(?!=)/.test(w || '') && !/no\s/.test(w || '');
const strictMax = (w) => /under|below|less|fewer|cheaper|<(?!=)/.test(w || '');

const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const M3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthOf = (w) => M3.indexOf(String(w).slice(0, 3)) + 1;
const LAST = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const TH = '(?:st|nd|rd|th)?';
// One date as people type it. Five shapes, each with its own groups; readDate() turns the match into { m, d, y }.
const DATE = `(?:${MON}\\s*(\\d{1,2})(?!\\d)${TH}(?:,?\\s*(20\\d\\d))?|(\\d{1,2})${TH}\\s+(?:of\\s+)?${MON}(?:,?\\s*(20\\d\\d))?|(\\d{1,2})/(\\d{1,2})(?:/(20\\d\\d|\\d\\d))?|(20\\d\\d)-(\\d{1,2})-(\\d{1,2})|${MON}(?:\\s+(20\\d\\d))?)`;
const DATE_GROUPS = 14;
function readDate(m, at = 1) {
  const g = m.slice(at, at + DATE_GROUPS);
  let r = null;
  if (g[0]) r = { m: monthOf(g[0]), d: Number(g[1]), y: g[2] };
  else if (g[4]) r = { m: monthOf(g[4]), d: Number(g[3]), y: g[5] };
  else if (g[6]) r = { m: Number(g[6]), d: Number(g[7]), y: g[8] };
  else if (g[9]) r = { m: Number(g[10]), d: Number(g[11]), y: g[9] };
  else if (g[12]) r = { m: monthOf(g[12]), d: null, y: g[13] };
  if (!r || r.m < 1 || r.m > 12 || (r.d !== null && (r.d < 1 || r.d > LAST[r.m - 1]))) return null;
  r.y = r.y ? Number(r.y) + (Number(r.y) < 100 ? 2000 : 0) : null;
  return r;
}
const dayWords = ([m, d]) => `${MONTH_LABELS[m - 1]} ${d}`;
const dayBefore = ([m, d]) => (d > 1 ? [m, d - 1] : [m === 1 ? 12 : m - 1, LAST[(m + 10) % 12] === 29 ? 28 : LAST[(m + 10) % 12]]);
const isoWords = (iso) => `${dayWords([Number(iso.slice(5, 7)), Number(iso.slice(8, 10))])}, ${iso.slice(0, 4)}`;

// Animals: [words, group, what the chip says, kind]. The group is finder-core.js speciesGroup's.
const S = '[\\s-]*';
const SPECIES = [
  [`(?:mule${S}deers?|muleys?|mulies?)`, 'deer', 'Mule deer', 'mule'],
  [`coues(?:${S}(?:white${S}tail(?:ed)?|deer))*`, 'deer', 'Coues (white-tailed) deer', 'whitetail'],
  [`white${S}tail(?:s|ed)?(?:${S}deers?)?`, 'deer', 'White-tailed deer', 'whitetail'],
  [`(?:columbian\\s+|sitka\\s+)?black${S}tail(?:s|ed)?(?:${S}deers?)?`, 'deer', 'Black-tailed deer', 'blacktail'],
  ['deers?', 'deer', 'Deer'],
  ['(?:elks?|wapiti)', 'elk', 'Elk'],
  [`(?:pronghorns?(?:\\s+antelopes?)?|antelopes?|(?:speed|prairie)${S}goats?)`, 'pronghorn', 'Pronghorn (antelope)'],
  ['(?:moose|mooses)', 'moose', 'Moose'],
  [`(?:barbary(?:${S}sheep)?|aoudads?)`, 'barbary sheep', 'Barbary sheep'],
  [`desert${S}(?:big${S}horns?(?:${S}sheep)?|sheep)`, 'bighorn sheep', 'Desert bighorn sheep', 'desert'],
  [`california${S}big${S}horns?(?:${S}sheep)?`, 'bighorn sheep', 'California bighorn sheep', 'california'],
  [`rock(?:y|ies)(?:${S}(?:mountain|mtn))?${S}(?:big${S}horns?(?:${S}sheep)?|sheep)`, 'bighorn sheep', 'Rocky Mountain bighorn sheep', 'rocky'],
  [`dall'?s?${S}(?:sheep|rams?)`, 'bighorn sheep', 'Dall sheep', 'dall'],
  [`big${S}horns?(?:${S}sheep)?`, 'bighorn sheep', 'Bighorn sheep', 'bighorn'],
  ['sheep', 'bighorn sheep', 'Wild sheep'],
  [`(?:(?:mountain|mtn|rocky mountain)${S})?goats?`, 'mountain goat', 'Mountain goat'],
  ['(?:bisons?|buffalo(?:e?s)?)', 'bison', 'Bison'],
  [`black${S}bears?`, 'bear', 'Black bear', 'black'],
  [`(?:brown${S}bears?|grizzl(?:y|ies)(?:${S}bears?)?|kodiak${S}bears?)`, 'bear', 'Brown (grizzly) bear', 'brown'],
  ['bears?', 'bear', 'Bear'],
  [`(?:(?:mountain|mtn)${S}lions?|cougars?|pumas?|lions?)`, 'mountain lion', 'Mountain lion (cougar)'],
  [`(?:wild${S})?(?:turkeys?|gobblers?)`, 'turkey', 'Turkey'],
  ['(?:gr[ae]y\\s+)?wol(?:f|ves)', 'wolf', 'Wolf'],
  ['(?:javelinas?|peccar(?:y|ies))', 'javelina', 'Javelina'],
  ['(?:oryx(?:es)?|gemsbok)', 'oryx', 'Oryx'],
  ['ibex(?:es)?', 'ibex', 'Ibex'],
  ['(?:caribous?|reindeer)', 'caribou', 'Caribou'],
  [`musk${S}ox(?:en)?`, 'muskox', 'Muskox'],
  [`(?:(?:wild|feral)${S})?(?:pigs?|hogs?|boars?)`, 'wild pig', 'Wild pig'],
];
// Birds and small game: no single group, so the word is looked for in the agency's own animal: [words, label, in the data].
const ANIMALS = [
  ['waterfowl', 'Waterfowl (ducks, geese, brant, coots)', 'waterfowl|duck|goose|geese|brant|coot|scaup'], ['ducks?', 'Ducks', 'duck|scaup'], ['(?:goose|geese)', 'Geese', 'goose|geese|brant'],
  [`(?:sandhill${S})?cranes?`, 'Sandhill crane', 'crane'], ['swans?', 'Swan', 'swan'], ['quails?', 'Quail', 'quail'], ['pheasants?', 'Pheasant', 'pheasant'], [`(?:sage${S}|dusky${S}|ruffed${S})?(?:grouse|sage${S}hens?)`, 'Grouse', 'grouse'],
  ['chukars?', 'Chukar', 'chukar'], ['partridges?', 'Partridge', 'partridge'], ['doves?', 'Dove', 'dove'], ['pigeons?', 'Pigeon', 'pigeon'], ['ptarmigans?', 'Ptarmigan', 'ptarmigan'],
  ['(?:rabbits?|cottontails?|jackrabbits?|bunn(?:y|ies))', 'Rabbit', 'rabbit|cottontail'], ['hares?', 'Hare', '\\bhares?\\b|snowshoe'], ['squirrels?', 'Squirrel', 'squirrel'], ['coyotes?', 'Coyote', 'coyote'], ['bobcats?', 'Bobcat', 'bobcat'],
  ['fox(?:es)?', 'Fox', '\\bfox'], ['beavers?', 'Beaver', 'beaver'], ['raccoons?', 'Raccoon', 'raccoon'], ['lynx', 'Lynx', 'lynx'], ['wolverines?', 'Wolverine', 'wolverine'], ['snipes?', 'Snipe', 'snipe'], ['crows?', 'Crow', 'crow'],
  [`small${S}game`, 'Small game', 'small game|rabbit|hare|squirrel'], [`(?:upland(?:${S}(?:game|birds?))*|game${S}birds?)`, 'Upland game birds', 'upland|quail|grouse|pheasant|chukar|partridge|ptarmigan|dove|pigeon'], ['fur\\s*bearers?', 'Furbearers', 'fur'],
];
const KIND_RE = {
  mule: /\bmule[- ]?deer|\bmuley/, whitetail: /white-?\s?tail|\bcoues/, blacktail: /black-?\s?tail/, black: /black bear/, brown: /brown bear|grizzly/,
  desert: /desert|nelson/, california: /california/, rocky: /rocky/, dall: /\bdall/, bighorn: /bighorn/,
};
const KIND_SETS = { deer: ['mule', 'whitetail', 'blacktail'], bear: ['black', 'brown'], 'bighorn sheep': ['desert', 'california', 'rocky', 'dall'] };

const MALE = '(?:bulls?|bucks?|rams?|bill(?:y|ies)|antlered|males?|stags?)';
const FEMALE = '(?:cows?|does?|ewes?|nann(?:y|ies)|antler\\s*less|females?|cal(?:f|ves))';
const IMPLIES = [[/^(bull|cow|cal|stag)/, 'elk'], [/^(buck|doe)/, 'deer'], [/^(ram|ewe)/, 'bighorn sheep'], [/^(bill|nann)/, 'mountain goat']];

const WEAPON_RE = [
  ['crossbow', `cross${S}bows?`], ['muzzleloader', `(?:muzz?le?${S}load(?:er|ers|ing)?|muzz(?:y|ies)|smoke${S}poles?|black${S}powder|muzzleloader|flint${S}locks?)`],
  ['archery', `(?:archery|archers?|bow${S}hunt(?:s|er|ers|ing)?|(?:compound|recurve|long|trad(?:itional)?)?${S}bows?|stick\\s+and\\s+string)`],
  ['shotgun', `shot${S}guns?`], ['handgun', `(?:hand${S}guns?|pistols?|revolvers?)`], ['falconry', 'falcon(?:ry|ers?|s)?'],
  ['rifle', `(?:rifles?|any${S}(?:legal${S})?weapons?|(?:modern${S}|center${S}fire${S})?(?:firearms?|guns?)|center${S}fires?)`],
];

const NOT = `(?:(?:but\\s+)?not|no|except(?:\\s+for)?|excluding|without|minus|other\\s+than|exclude|besides)\\s+(?:in\\s+|any\\s+|the\\s+)?`;
const CHANCE = '(?:draw(?:ing)?\\s+)?(?:odds|chances?|probability|likelihood)(?:\\s+(?:of|to|for|at)\\s+(?:draw(?:ing)?|get(?:ting)?)(?:\\s+(?:a|the|it))?(?:\\s+tag)?)?';
const HARVEST = '(?:(?:harvest|hunter|hunt|kill|fill)(?:\\s+(?:success|rates?))+|success(?:\\s+rates?)?|harvest|successful)';

// Words that carry no filter: skipped without a remark.
const STOP = new Set(`a an the and or of for to in on at by with within from me my mine i im i'm i'd i'll id we our us you your it its it's is are am be been was were do does did can could would should will may might want wants need needs like
show find list search give get gets see look looking looks help tell which what whats what's where when who how there here any all every each some these those this that them they their then than so if as also just only please thanks hey hi
available availability opportunity opportunities option options hunt hunts hunting hunter hunters tag tags permit permits license licenses licence licences season seasons date dates range open opens opening close closes year years
state states west western across around near about anywhere everywhere somewhere everything unit units zone area region gmu number numbers code between during through until before after up out not no have has had having got i've ive
draw draws drawing drawn drawings apply applying application applications go going take taking use using possible currently today now species animal animals game big real really very most more less much many kind type types place places trip next new
good best great top lots plenty without per plus vs versus one both either same different under over least than cost costs price prices priced total selected chosen picked good'n us usa u.s america legal eligible allowed offered offering`.split(/\s+/));

const VOCAB = `archery muzzleloader rifle shotgun crossbow handgun falconry antelope pronghorn bighorn javelina caribou turkey buffalo bison cougar whitetail blacktail muley antlerless antlered
january february march april august september october november december nonresident resident residents nonresidents youth junior general leftover deadline guaranteed controlled registration private public points preference
alaska arizona california colorado idaho montana nevada oregon utah washington wyoming moose waterfowl pheasant quail grouse trophy unlimited`.split(/\s+/);

/* --------------------------------------------- what the hunts are called -- */

/**
 * The words the loaded hunts add: hunt numbers, unit names, hunt names, agency hunt types. `complete` = every state the
 * search reads is in, so a word nothing knows can be called unknown.
 */
export function buildLex(records, { complete = true } = {}) {
  const codes = new Map(); // normCode → Set of slugs
  const units = new Map(); // bareUnit → Set of slugs
  const printed = new Set(); // unit numbers with their zeros in front as the agency prints them ("061")
  const cats = new Map();
  const phrases = new Set();
  const put = (m, k, v) => { if (k) (m.get(k) || m.set(k, new Set()).get(k)).add(v); };
  const named = new Set(); // hunt numbers with no digit, as printed ("Salmon A", "KWA-D"): "upland pheasant" is words, "UPLAND-PHEASANT" is a hunt
  for (const F of records) {
    if (!/\d/.test(F.code)) named.add(F.code.toLowerCase());
    for (const c of F.codes) put(codes, c, F.slug);
    for (const u of F.units) {
      put(units, bareUnit(u), F.slug);
      printed.add(u.toLowerCase().replace(/^(gmu|unit|hd|zone|area)s?\s+/, ''));
      if (/[a-z]{3}/i.test(u) && /\s/.test(u)) phrases.add(u.toLowerCase());
    }
    if (F.category) put(cats, words(F.category), `${F.slug}|${F.category}`);
    if (F.nameLower.length < 40) phrases.add(F.nameLower);
  }
  // Names a rule would misread: "Antelope Island", "Bear Valley", "Elk Area 1015". A name made only of plain words
  // ("Either-sex White-tailed Deer", "Fall Turkey") or of one word ("Buffalo") is left to the rules.
  const trap = /\b(?:elk|deer|antelope|bear|moose|sheep|goat|wolf|lion|buffalo|bison|turkey|beaver|coyote|crow|swan|goose|duck|bull|buck|ram|bow|rifle|gun|fort|may|june|summer|winter|spring|fall|washington|nevada|colorado|california|oregon|utah|idaho)\b/;
  const plain = /^(?:elk|deer|mule|white|tailed|black|antelope|pronghorn|bear|moose|sheep|goat|wolf|lion|bison|turkey|wild|mountain|bighorn|desert|rocky|california|either|sex|any|antlered|antlerless|bull|buck|ram|ewe|cow|doe|fall|spring|general|season|seasons|statewide|hunt|controlled|youth|junior|only|archery|muzzleloader|rifle|early|late|and|or|the|hunters|resident|nonresident|geese|goose|ducks|swan|grouse|legal|weapon|area|region|unit|zone|deer|\d+)$/;
  const traps = [...phrases].filter((p) => / /.test(p) && trap.test(p) && p.split(/[^a-z0-9]+/).some((w) => w && !plain.test(w)) && !/[:;(]/.test(p)).sort((a, b) => b.length - a.length);
  for (const p of phrases) if (/^(?:elk|deer|goat|sheep) area \d+$/.test(p)) traps.unshift(p);
  return { codes, named, units, printed, cats, traps, records, complete };
}
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const SPELLINGS = [[/\b(mountains|mountain|mtns|mtn|mts|mt)\b/g, ['mountains', 'mountain', 'mtns', 'mtn', 'mt']], [/\bmount\b/g, ['mt', 'mount']], [/\b(creek|cr)\b/g, ['creek', 'cr']], [/\b(saint|st)\b/g, ['st', 'saint']], [/\b(fort|ft)\b/g, ['fort', 'ft']]];
/** A place as typed, and as the agencies shorten it ("henry mountains" → "henry mtns"). */
function spellings(text) {
  let out = [text];
  for (const [r, list] of SPELLINGS) if (text.match(r)) out = [...new Set(out.flatMap((t) => [t, ...list.map((x) => t.replace(r, x))]))];
  return out;
}
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** { code } or { unit } for a place name in these hunts, whichever spelling finds the most, or null. */
function placeIn(text, recs, units) {
  let best = null;
  for (const t of spellings(text)) {
    const at = new RegExp(`(?:^|[^a-z0-9])${escRe(t)}`);
    let byName = 0;
    let byUnit = 0;
    for (const F of recs) {
      if (at.test(F.nameLower)) byName++;
      // The Explorer's unit rule: a unit that exists is that unit, a part of a name is every unit starting with it.
      if (F.units.some((u) => { const y = u.toLowerCase(); return units.has(bareUnit(t)) ? bareUnit(y) === bareUnit(t) : y.startsWith(t) || bareUnit(y).startsWith(t); })) byUnit++;
    }
    const n = Math.max(byName, byUnit);
    if (n > (best ? best.n : 0)) best = byUnit > byName ? { unit: t, n } : { code: t, n };
  }
  return best;
}
/** The place among the states and animals already read, else anywhere (so the page can say which part finds nothing). */
function placeOf(text, lex, slugs, groups = []) {
  const near = lex.records.filter((F) => (!slugs.length || slugs.includes(F.slug)) && (!groups.length || groups.includes(F.group)));
  return placeIn(text, near, lex.units) || (near.length < lex.records.length ? placeIn(text, lex.records, lex.units) : null);
}

/** One letter wrong, missing, extra or two swapped; two for a long word. */
function near(a, b) {
  const max = Math.min(a.length, b.length) >= 8 ? 2 : 1;
  if (a[0] !== b[0] || Math.abs(a.length - b.length) > max) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length] <= max;
}

/* ------------------------------------------------------------ the parser -- */

export const emptyExtras = () => ({ groups: [], animal: null, kind: '', dates: null, year: null, dl: null, cost: null, noPoints: false, noDraw: false, units: [], notWeapons: [], notGroups: [], exact: false, needDates: false, who: null, unlimited: false, guaranteed: false, age: null });

/** "October" as typed → text of the same length in lower case, so every match points back at the typed words. */
function flatten(q) {
  return [...q].map((c) => {
    if (/[\u2018\u2019\u02bc]/.test(c)) return "'";
    if (/[\u2010-\u2015\u2212]/.test(c)) return '-';
    if (/\s/.test(c)) return ' ';
    if (/[\u201c\u201d"]/.test(c)) return ' ';
    const l = c.toLowerCase();
    return l.length === c.length ? l : c;
  }).join('');
}

/**
 * Read a search. opts: { today: 'YYYY-MM-DD', lex: buildLex() or null, dates: { from, to } from the page's date boxes }.
 * → { q, f, x, chips: [{ id, label, spans, pro }], unknown: [words], notes: [text or { text, href, link }], sort, fixed: corrected text | null,
 *     nothing: true when no word narrows the hunts, outside: [places HuntPlan doesn't cover, when no covered state is named], inside: the text without them }
 */
export function parseQuery(text, { today = '2026-01-01', lex = null, dates = null } = {}) {
  const whole = String(text ?? '').normalize('NFC').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ');
  const q = [...whole].length > MAX_QUERY ? [...whole].slice(0, MAX_QUERY).join('') : whole;
  const f = emptyFilters();
  const x = emptyExtras();
  const chips = [];
  const notes = [];
  if (q.length < whole.length) notes.push(`Only the first ${MAX_QUERY} characters were read.`);
  let sort = '';
  let w = flatten(q);
  const allCaps = /[A-Z]/.test(q) && !/[a-z]/.test(q);
  const hide = (a, b) => { w = w.slice(0, a) + '\u0000'.repeat(b - a) + w.slice(b); };
  const chip = (id, label, span, more = {}) => {
    const had = chips.find((c) => c.id === id);
    if (had) { had.label = label; if (span) had.spans.push(span); Object.assign(had, more); } else chips.push({ id, label, spans: span ? [span] : [], ...more });
  };
  /** Every match of `src` still unread. fn(match, span) returns false to leave the words for another rule. */
  const take = (src, fn, { bound = true } = {}) => {
    const r = re(bound ? `(?<![a-z0-9])(?:${src})(?![a-z0-9])` : src);
    let m;
    while ((m = r.exec(w)) !== null) {
      if (!m[0]) { r.lastIndex++; continue; }
      const span = [m.index, m.index + m[0].length];
      if (fn(m, span) !== false) hide(...span);
    }
  };
  const done = () => ({ nothing: false, outside: [], inside: q, q, f, x, chips: chips.filter((c) => c.label), unknown, notes: [...new Set(notes)], sort, fixed: null });
  const unknown = [];
  const outside = new Set(); // places named that HuntPlan doesn't cover
  const outsideAt = [];
  /** "0100" where every agency prints "100": not the same number, so it is offered, never swapped in. */
  const padded = (t) => /^0\d/.test(t) && lex && !lex.printed.has(t.toLowerCase()) && lex.units.has(bareUnit(t));

  /* Page code pasted into the box says nothing about hunts: none of it is read, least of all its numbers. */
  for (const m of q.matchAll(/<script\b[\s\S]*?(?:<\/script\s*>|$)|<\/?[a-z!][^>]*>?|\b(?!units?\b|gmu\b)[a-z_.]+\((?:[\d'"`][^)]*)?\)/gi)) {
    hide(m.index, m.index + m[0].length);
    unknown.push({ t: m[0].slice(0, 40), at: [m.index, m.index + m[0].length] });
  }

  /* A hunt number by itself. */
  const setCode = (code, span) => {
    f.code = code.trim();
    const n = normCode(code);
    const hit = lex && lex.codes.has(n);
    x.exact = !!hit;
    chip('code', hit || !lex ? `Hunt number ${f.code.toUpperCase()}` : `Hunt numbers starting with ${f.code.toUpperCase()}`, span);
    if (!lex || !lex.complete) return;
    const zeros = (c) => c.replace(/^0+/, '');
    // "3-00" and "003-00" are different hunts, so the other one is offered, never swapped in.
    const close = [...new Set(lex.records.filter((F) => F.codes.some((c) => c !== n && zeros(c) === zeros(n))).map((F) => F.code))].slice(0, 4);
    if (!hit && ![...lex.codes.keys()].some((c) => c.startsWith(n))) notes.push(`No hunt number ${f.code.toUpperCase()} in the hunts searched.${close.length ? '' : ' Check the number in the agency’s regulations.'}`);
    if (close.length) notes.push(`Different hunt, same number apart from zeros in front: ${close.join(', ')}.`);
    if (padded(f.code)) notes.push(`No agency prints a unit ${f.code}. Did you mean unit ${bareUnit(f.code)}? Search “unit ${bareUnit(f.code)}”.`);
    else if (/^\d+[a-z]?$/i.test(f.code) && lex.units.has(bareUnit(f.code))) notes.push(`${f.code.toUpperCase()} is also a unit. For the unit, search “unit ${f.code.toUpperCase()}”.`);
  };
  const all = normCode(q);
  if (lex && lex.codes.has(all) && (/\d/.test(all) || lex.named.has(q.trim().toLowerCase())) && !(all.length === 2 && NAME_OF_ABBR[all])) { setCode(q.trim(), [0, q.length]); return done(); }

  // Names with an animal, month or state in them come before the rules that read those words.
  if (lex) {
    for (const p of lex.traps) {
      const i = w.search(new RegExp(`(?<![a-z0-9])${escRe(p)}(?![a-z0-9])`));
      if (i < 0) continue;
      const at = placeOf(p, lex, []);
      if (!at) continue;
      if (at.unit) { f.unit = at.unit; chip('unit', `Unit: ${cap(q.slice(i, i + p.length))}`, [i, i + p.length]); } else { f.code = at.code; chip('name', `Name has “${q.slice(i, i + p.length)}”`, [i, i + p.length]); }
      hide(i, i + p.length);
      break;
    }
  }
  take(`(?:hunt|tag|permit)\\s*(?:numbers?|no\\.?|num|codes?|ids?|#)\\s*:?\\s*([a-z0-9][a-z0-9-]*)|#\\s*([a-z0-9][a-z0-9-]*)`, (m, s) => ((m[1] || m[2]).match(/\d|^[a-z]{1,2}$/) || (lex && lex.named.has(m[1] || m[2])) ? setCode(m[1] || m[2], s) : false), { bound: false });
  take('hunt\\s+([a-z0-9-]*\\d[a-z0-9-]*)(?!\\s*(?:-|days?|weeks?|months?|points?|pts?|%|percent|tags?|years?|states?|/))', (m, s) => (f.code || /^(19|20)\d\d$/.test(m[1]) ? false : setCode(m[1], s)));

  /* ---- "not in October", "not unit 61": left out where the search can do that, said where it can't ---- */
  // Weapons, animals, states, private land and youth hunts have their own "not" rules below.
  const LEAVE = `(?:(?:but\\s+)?not|except(?:\\s+for)?|excluding|without|minus|other\\s+than|exclude|besides|no)\\s+(?:(?:in|on|during|for|a|an|any|the|open(?:\\s+in)?)\\s+)*`;
  const UNIT_WORD = '(?:game\\s+management\\s+units?|districts?|areas?|units?|zones?|regions?|gmus?|wmus?|hds?)';
  const cannot = (m, s) => { chip('cannot', '', s); notes.push(`Search can’t leave out “${q.slice(...s).trim()}”, so that part was not used.`); };
  take(`${LEAVE}${DATE}(?:\\s*(?:to|-|through|or|and|,)\\s*${DATE})*`, (m, s) => (readDate(m, 1) ? cannot(m, s) : false));
  take(`${LEAVE}(?:spring|summer|fall|autumn|winter)`, cannot);
  take(`${LEAVE}${UNIT_WORD}\\s*#?\\s*[a-z]{0,2}\\d+[a-z]{0,2}(?:\\s*(?:,|and|or|&)\\s*[a-z]?\\d+[a-z]{0,2})*`, cannot);
  take(`${LEAVE}(?:general(?:${S}seasons?)?|controlled|limited${S}(?:entry|quota)|registration|lottery)(?:\\s+(?:hunts?|tags?|permits?))?`, cannot);
  take(`${LEAVE}(?:${MALE}|${FEMALE}|(?:either|any)[\\s-]*sex)`, cannot);
  take(`${LEAVE}(?:non${S}residents?|residents?)`, cannot);

  /* ---- a unit before a month: "unit 10 october" is unit 10, not October 10 ---- */
  take(`(?:in\\s+)?${UNIT_WORD}\\s*#?\\s*([a-z]?\\d+[a-z]{0,2})(?=\\s+(?:in\\s+|during\\s+)?${MON}\\b(?!\\s*(?:to|-|through)))`, (m, s) => { f.unit = m[1]; chip('unit', `Unit ${m[1].toUpperCase()}`, s); });
  // Wyoming's "type 6" is a license type, not a unit.
  take('types?\\s+(\\d)(?:\\s+(?:licenses?|tags?))?', (m, s) => { chip('cannot', '', s); notes.push(`License types are not searched, so “${m[0]}” was not used. The type is the last number of a Wyoming hunt number.`); });

  /* ---- money ---- */
  const setCost = (min, max, span, strict = {}) => {
    x.cost = { min, max, ...strict };
    chip('cost', min !== null && max !== null ? `Cost $${n0(min)} to $${n0(max)}` : max !== null ? `Cost ${strict.under ? 'under' : 'up to'} $${n0(max)}` : `Cost ${strict.over ? 'over' : 'at least'} $${n0(min)}`, span);
  };
  const MONEY = '(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k)?';
  const usd = (n, k) => num(n) * (k ? 1000 : 1);
  const LEAD = '(?:(?:that|which|and)\\s+)?(?:(?:for|total|all[\\s-]*in|my|a|with|costs?|costing|price[ds]?(?:\\s+at)?|budget(?:\\s+(?:of|is))?|spend(?:ing)?)\\s+)*';
  take(`${LEAD}(?:between\\s+|from\\s+)?\\$\\s*${MONEY}\\s*(?:-|to|and)\\s*\\$?\\s*${MONEY}(?:\\s*(?:dollars|bucks))?`, (m, s) => setCost(Math.min(usd(m[1], m[2]), usd(m[3], m[4])), Math.max(usd(m[1], m[2]), usd(m[3], m[4])), s));
  take(`${LEAD}(${MAX})\\s*(?:\\$\\s*${MONEY}(?:\\s*(?:dollars|bucks|usd|total))?|${MONEY}\\s*(?:dollars|bucks|usd))`, (m, s) => setCost(null, usd(m[2] || m[4], m[3] || m[5]), s, { under: strictMax(m[1]) }));
  take(`${LEAD}(${MIN})\\s*(?:\\$\\s*${MONEY}(?:\\s*(?:dollars|bucks|usd|total))?|${MONEY}\\s*(?:dollars|bucks|usd))`, (m, s) => setCost(usd(m[2] || m[4], m[3] || m[5]), null, s, { over: strictMin(m[1]) }));
  take(`${LEAD}(?:\\$\\s*${MONEY}|${MONEY}\\s*(?:dollars|bucks|usd))(?:\\s*(?:or\\s+(?:less|under|below|cheaper)|max(?:imum)?|budget|total|tops))*`, (m, s) => setCost(null, usd(m[1] || m[3], m[2] || m[4]), s));
  take(`(?:(?:costs?|costing|price[ds]?|budget|spend(?:ing)?)(?:\\s+(?:is|of|at))?)\\s+(?:${MAX}\\s+)?${MONEY}(?!\\s*(?:%|points?|pts?|tags?|days?))`, (m, s) => setCost(null, usd(m[1], m[2]), s));
  take('(?:the\\s+)?(?:cheap(?:est|er)?|least\\s+expensive|inexpensive|affordable|low(?:est)?[\\s-]*(?:cost|price))(?:\\s+first)?', (m, s) => { sort = sort || 'cost'; chip('sort', 'Lowest cost first', s); });

  /* ---- deadlines (before the season dates, which use the same words) ---- */
  const DL = '(?:(?:with\\s+(?:a|an)\\s+|that\\s+(?:have|has)\\s+(?:a|an)\\s+|(?:whose|the)\\s+)?(?:application\\s+)?(?:deadlines?|due(?:\\s+dates?)?|clos(?:e|es|ing)(?:\\s+dates?)?|appl(?:y|ications?)(?:\\s+(?:due|clos(?:e|es|ing)|deadlines?))?)(?:\\s+(?:is|are|that|falls?|comes?|date|up))*)';
  const setDl = (from, to, span, label) => { x.dl = { from, to }; chip('dl', label, span); };
  const nextIso = (d, after = today) => { let y = d.y || Number(after.slice(0, 4)); let iso = `${y}-${pad(d.m)}-${pad(d.d || 1)}`; if (!d.y && iso < after) { y++; iso = `${y}-${pad(d.m)}-${pad(d.d || 1)}`; } return iso; };
  const endOf = (iso, d) => (d.d ? iso : addDays(`${d.m === 12 ? Number(iso.slice(0, 4)) + 1 : iso.slice(0, 4)}-${pad((d.m % 12) + 1)}-01`, -1));
  const days = (n, unit) => n * (/^w/.test(unit) ? 7 : /^m/.test(unit) ? 30 : 1);
  take(`${DL}\\s+(?:in|within|over)?\\s*(?:the\\s+)?(?:next|coming)?\\s*${NUM}\\s*(days?|weeks?|months?)`, (m, s) => {
    const n = days(num(m[1]), m[2]);
    if (n > 730) return false;
    if ([30, 60, 90].includes(n)) { f.deadline = String(n); chip('dl', `Deadline in the next ${n} days`, s); } else setDl(today, addDays(today, n), s, `Deadline in the next ${n} days`);
    return true;
  });
  take(`${DL}\\s+(?:between|from)\\s+${DATE}\\s*(?:and|to|-|through)\\s*${DATE}`, (m, s) => { const a = readDate(m, 1); const b = readDate(m, 1 + DATE_GROUPS); if (!a || !b) return false; const from = nextIso(a); const to = endOf(nextIso(b, from), b); return setDl(from, to, s, `Deadline ${isoWords(from)} to ${isoWords(to)}`); });
  take(`${DL}\\s+(before|by|until|no\\s+later\\s+than|on\\s+or\\s+before|after|on|in|during|this|next)?\\s*(?:the\\s+(?:end|start|beginning)\\s+of\\s+)?${DATE}`, (m, s) => {
    const d = readDate(m, 2);
    if (!d) return false;
    const how = (m[1] || 'in').replace(/\s+/g, ' ');
    const iso = nextIso(d);
    // "in December" said in December means the rest of this month, not next year's.
    const start = !d.d && !d.y && d.m === Number(today.slice(5, 7)) ? today : iso;
    if (how === 'before') { const to = addDays(iso, -1); return setDl(today, to, s, `Deadline before ${isoWords(iso)}`); }
    if (/by|until|no later|on or before/.test(how)) { const to = endOf(start, d); return setDl(today, to, s, `Deadline by ${isoWords(to)}`); }
    if (how === 'after') { const from = addDays(endOf(start, d), 1); return setDl(from, null, s, `Deadline after ${isoWords(endOf(start, d))}`); }
    return setDl(start, endOf(start, d), s, d.d ? `Deadline ${isoWords(iso)}` : `Deadline in ${MONTH_LABELS[d.m - 1]} ${start.slice(0, 4)}`);
  });
  take(`${DL}\\s+(this|next)\\s+(month|year|week)`, (m, s) => {
    const first = m[2] === 'month' ? `${today.slice(0, 7)}-01` : m[2] === 'year' ? `${today.slice(0, 4)}-01-01` : today;
    const after = m[2] === 'month' ? addDays(addDays(first, 32).slice(0, 8) + '01', 0) : m[2] === 'year' ? `${Number(today.slice(0, 4)) + 1}-01-01` : addDays(today, 7);
    const from = m[1] === 'this' ? today : after;
    const to = m[1] === 'this' ? addDays(after, -1) : m[2] === 'month' ? addDays(addDays(after, 32).slice(0, 8) + '01', -1) : m[2] === 'year' ? `${after.slice(0, 4)}-12-31` : addDays(after, 6);
    return setDl(from, to, s, `Deadline ${isoWords(from)} to ${isoWords(to)}`);
  });
  take(`${DL}\\s+(?:coming\\s+up\\s+)?soon|clos(?:es|ing)\\s+soon|(?:up\\s*coming|approaching)\\s+deadlines?`, (m, s) => { f.deadline = '30'; chip('dl', 'Deadline in the next 30 days', s); });
  take('(?:(?:the\\s+)?(?:next|soonest|earliest|closest)\\s+deadlines?(?:\\s+first)?|deadlines?\\s+first|(?:sort(?:ed)?\\s+)?by\\s+deadline)', (m, s) => { sort = 'deadline'; chip('sort', 'Next deadline first', s); });
  take("(?:(?:that\\s+(?:is|are)\\s+|which\\s+are\\s+)?still\\s+open(?:\\s+(?:to\\s+apply|for\\s+applications?))?|(?:i\\s+)?can\\s+still\\s+apply(?:\\s+for)?|still\\s+(?:taking|accepting)\\s+applications?|(?:draws?|drawings?)\\s+(?:(?:that\\s+)?(?:is|are)\\s+)?(?:still\\s+)?open(?:\\s+(?:right\\s+)?now)?|open\\s+(?:to\\s+apply|for\\s+applications?|applications?)|applications?\\s+(?:(?:is|are)\\s+)?(?:still\\s+)?open(?:\\s+(?:right\\s+)?now)?|apply\\s+(?:for\\s+)?(?:right\\s+)?now|not\\s+(?:yet\\s+)?closed|(?:deadline\\s+)?(?:has\\s*n'?t|not)\\s+passed)", (m, s) => { setDl(today, null, s, 'Applications still open'); notes.push('This list is about applying. For hunts in season today, search “open now”.'); });

  /* ---- percents ---- */
  const setPct = (key, n, span) => {
    if (n > 100) return false;
    f[key] = String(n);
    chip(key, key === 'minChance' ? `Draw chance ${n}% or better` : key === 'minHarvest' ? `Harvest success ${n}% or better` : `Public land ${n}% or more`, span, { pro: true });
    return true;
  };
  const PCT = '(\\d{1,3})\\s*(?:%|percent|pct)';
  const PCT_END = '(?:\\s*(?:or|and)\\s+(?:better|more|higher|greater|above|up|over))?';
  const WITH = '(?:with\\s+)?(?:an?\\s+)?';
  const lowOnly = (what, span) => { chip(`max-${what}`, '', span); notes.push(`HuntPlan can look for ${what} at or above a number, not below one, so that part was left out.`); };
  for (const [key, noun, what] of [['minPublic', '(?:public(?:\\s+(?:land|ground|access))?)', 'public land'], ['minHarvest', HARVEST, 'harvest success'], ['minChance', CHANCE, 'draw chance']]) {
    take(`${WITH}(?:${noun}\\s+)?(${MAX})\\s*${PCT}(?:\\s+(?:in\\s+)?${noun})?`, (m, s) => (new RegExp(noun).test(m[0].replace(/\d+\s*(%|percent|pct)/, '')) ? lowOnly(what, s) : false), { bound: false });
    take(`${WITH}(?:${MIN}\\s*)?${PCT}${PCT_END}\\s+(?:of\\s+|in\\s+)?${noun}${PCT_END}`, (m, s) => setPct(key, Number(m[1]), s));
    take(`${WITH}${noun}\\s*(?:is\\s+|are\\s+|of\\s+|at\\s+|:\\s*|that\\s+(?:is|are)\\s+)*(?:${MIN}\\s*)?${PCT}${PCT_END}`, (m, s) => setPct(key, Number(m[1]), s), { bound: false });
  }
  take(`(?:${MIN}\\s*)?100\\s*(?:%|percent)(?:\\s+(?:draw|odds|chance|sure))*`, (m, s) => { x.guaranteed = true; f.nodraw = true; return setPct('minChance', 100, s); }, { bound: false });
  take(`(?:${MIN}\\s*)?${PCT}${PCT_END}(?:\\s+(?:or\\s+)?draw)?`, (m, s) => setPct('minChance', Number(m[1]), s), { bound: false });
  take("(?:a\\s+)?(?:guaranteed?|for\\s+sure|sure\\s+(?:thing|bet)s?|for\\s+certain|can'?t\\s+(?:miss|lose|fail)|certain\\s+to\\s+draw|100\\s+percent)(?:\\s+(?:to\\s+)?(?:draw|get|tags?))*", (m, s) => { x.guaranteed = true; f.nodraw = true; f.minChance = '100'; chip('minChance', 'No drawing, or everyone drew last year', s, { pro: true }); });

  /* ---- points ---- */
  take('\\b\\d{1,2}\\s*-?\\s*(?:points?|pts?)\\s+(?:or\\s+better|(?=bulls?|bucks?))|\\b\\d\\s*(?:x|by)\\s*\\d\\b', (m, s) => { chip('antlers', '', s); notes.push('Antler points are not searched here. The Hunt Explorer has sliders for the antler figures some states publish.'); }, { bound: false });
  const tooMany = (m, s) => { chip('badpts', '', s); notes.push(`${m[1] || m[2] || m[3]} is more points than any state gives, so it was not used. Points go from 0 to ${POINTS_MAX}.`); };
  const PTS = '(?:(?:preference|bonus|loyalty|draw|pref)\\s*)?(?:points?|pts?)';
  take(`(?:(?:i\\s+have|with|at)\\s+)?(?<![\\d\\w-])(-\\d+)\\s*${PTS}`, (m, s) => { chip('badpts', '', s); notes.push(`Points can’t be below 0, so ${m[1]} was not used. Points go from 0 to ${POINTS_MAX}.`); }, { bound: false });
  take(`(?:i\\s+(?:have|hold|got)|i'?ve\\s+got|with|having)\\s+(?:no|zero|0)\\s+${PTS}(?!\\s+(?:needed|required|necessary))`, (m, s) => { f.pts = '0'; chip('pts', 'You hold 0 points', s); });
  take(`(?:(?:that|which)\\s+)?(?:(?:do|does)\\s*(?:n'?o?t)\\s+|don'?t\\s+|doesn'?t\\s+|not\\s+|without\\s+|no\\s+|zero\\s+|0\\s+|never\\s+)(?:(?:need(?:ing)?|requir(?:e|es|ing)|us(?:e|es|ing)|tak(?:e|es|ing)|hav(?:e|ing)|any|a|to|build(?:ing)?|cost)\\s+)*(?:${PTS})(?:\\s+(?:needed|required|necessary|to\\s+draw|systems?))*`, (m, s) => {
    x.noPoints = true;
    chip('noPoints', 'No points used', s);
    notes.push('“No points used” means general season and over-the-counter tags, and drawings that never look at points. In a bonus-point drawing a hunter with 0 points can still be drawn, but those are not in this list.');
  });
  const need = `(?:\\s+(?:needed|required|necessary|to\\s+draw|last\\s+year))`;
  const setNeed = (n, span) => { f.maxPtsNeeded = String(Math.max(0, n)); chip('maxPtsNeeded', `Took ${Math.max(0, n)} points or fewer last year`, span, { pro: true }); };
  take(`(?:(?:that\\s+)?(?:need|needs|needing|take|takes|taking|requir(?:e|es|ing))\\s+)?(${MAX})\\s*${NUM}\\s*${PTS}${need}*`, (m, s) => (num(m[2]) > POINTS_MAX ? tooMany([0, m[2]], s) : setNeed(num(m[2]) - (strictMax(m[1]) ? 1 : 0), s)));
  take(`(?:that\\s+)?(?:need|needs|needing|take|takes|taking|requir(?:e|es|ing))\\s+${NUM}\\s*(?:${PTS})?\\s*(?:${PTS}|or\\s+(?:less|fewer))(?:\\s+or\\s+(?:less|fewer))?|${NUM}\\s*${PTS}(?:\\s+or\\s+(?:less|fewer))${need}*|${NUM}\\s*${PTS}${need}`, (m, s) => { const n = num(m[1] || m[2] || m[3]); return n > POINTS_MAX ? tooMany(m, s) : setNeed(n, s); });
  // "at least 5 points": what a hunter holds.
  take(`(?:(?:if\\s+)?(?:i|we)(?:\\s+(?:have|hold|got|am\\s+at)|'ve(?:\\s+got)?|'m\\s+at)\\s+|(?:with|at|using|my|having)\\s+(?:my\\s+)?|at\\s+least\\s+|min(?:imum)?\\s+(?:of\\s+)?)*${NUM}\\s*-?\\s*${PTS}(?!\\s*(?:or\\s+better|bulls?|bucks?|min|antler))`, (m, s) => {
    const n = num(m[1]);
    if (n > POINTS_MAX) return tooMany(m, s);
    f.pts = String(n);
    chip('pts', `You hold ${n} ${n === 1 ? 'point' : 'points'}`, s);
    return true;
  });
  const now = (m, s) => { f.strategy = 'now'; chip('strategy', 'Good chance at your points, or no drawing', s, { pro: true }); };
  take("(?:(?:that|where|which|if|and|what|when)\\s+)?(?:(?:do\\s+)?i\\s+)?(?:have\\s+|with\\s+|got\\s+)?enough\\s+(?:preference\\s+|bonus\\s+)?points?(?:\\s+(?:to|for)\\s+(?:be\\s+)?(?:competitive|draw(?:ing)?|get(?:\\s+a\\s+tag)?|have\\s+a\\s+(?:good\\s+)?chance|it|this|them|that)(?:\\s+(?:a\\s+)?tags?)?)?", now);
  take("(?:(?:that|which|where|what)\\s+)?(?:i\\s+(?:can|could|might|should|would)|can\\s+i|could\\s+i|i'?d|i'?ll)\\s+(?:be\\s+)?(?:actually\\s+|probably\\s+|likely\\s+|realistically\\s+)?(?:draw|competitive|get\\s+drawn)(?:\\s+(?:this\\s+year|now|with|at|using)(?:\\s+my\\s+points?)?)*", now);
  take(`(?:with\\s+)?(?:a\\s+)?(?:good|decent|great|high|realistic|solid|strong|fair)\\s+${CHANCE}|(?:be\\s+)?competitive|(?:likely|easy|easier|realistic)\\s+(?:to\\s+)?draws?|draw(?:able)?\\s+this\\s+year|drawable|(?:with|at|using|for)\\s+my\\s+(?:preference\\s+|bonus\\s+)?points?|my\\s+points?`, now);
  take(`(?:with\\s+)?(?:the\\s+)?(?:best|highest|top)\\s+${CHANCE}(?:\\s+first)?|draw(?:ing)?\\s+(?:odds|chances?)`, (m, s) => { sort = 'chance'; chip('sort', 'Best draw chance first', s, { pro: true }); });
  take(`(?:with\\s+)?(?:the\\s+)?(?:best|highest|top|good|high|great)\\s+${HARVEST}(?:\\s+first)?`, (m, s) => { sort = 'harvest'; chip('sort', 'Highest harvest success first', s, { pro: true }); });
  take('(?:with\\s+)?(?:the\\s+)?most\\s+public(?:\\s+(?:land|ground))?(?:\\s+first)?', (m, s) => { sort = 'public'; chip('sort', 'Most public land first', s, { pro: true }); });

  /* ---- who may hunt it, in the agency's own words ---- */
  for (const [src, find, label] of [['(?:for\\s+)?(?:hunters?\\s+)?(?:65\\s*(?:\\+|and\\s+(?:over|older|up)|or\\s+older)|seniors?(?:\\s+(?:hunters?|citizens?))?)', '65 and over|senior', 'For hunters 65 and over'],
    [`(?:for\\s+)?(?:disabled|mobility${S}impaired|handicapped|wheelchair|disability)(?:\\s+hunters?)?`, 'disabled|mobility impaired|pthfv', 'For hunters with a disability'],
    ['(?:for\\s+)?(?:military|veterans?)(?:\\s+(?:only|hunters?))?', 'military|veteran', 'For military or veterans'], ['master\\s+hunters?', 'master hunter', 'For master hunters']]) {
    take(src, (m, s) => { x.who = x.who ? `${x.who}|${find}` : find; chip('who', label, s); });
  }

  /* ---- age ---- */
  const youth = (span, label = 'Youth hunts only') => { if (f.youth !== 'exclude') { f.youth = 'only'; chip('youth', label, span); } };
  take(`(?:for\\s+)?(?:(?:my|a|an|our|the)\\s+)?${NUM}[\\s-]*(?:years?|yrs?|yo|y\\/o)[\\s-]*(?:olds?)?(?:\\s+(?:sons?|daughters?|kids?|boys?|girls?|child(?:ren)?|grand(?:son|daughter)s?|neph[e]?ws?|nieces?|hunters?|youth))?|(?:aged?|turns?|turning)\\s+(\\d{1,2})`, (m, s) => {
    if (!/old|yo|y\/o|age|turn|son|daughter|kid|boy|girl|child|neph|niece/.test(m[0])) return false;
    const n = num(m[1] || m[2]);
    if (n < 18) { x.age = n; youth(s, `Youth hunts only (age ${n})`); notes.push('Youth ages differ by state and hunt. Check the age words on the hunt page before you apply. Many youths may also hunt regular seasons, which this list leaves out.'); return true; }
    chip('age', '', s);
    notes.push(`Hunts are not sorted by age ${n}. ${n >= 60 ? 'Washington has hunts for hunters 65 and over: search “65 and over”.' : 'Most hunts are open to every adult.'}`);
    return true;
  });
  take(`${NOT}(?:youths?|juniors?|kids?)(?:[\\s-]*only)?|adults?(?:\\s+only)?`, (m, s) => { f.youth = 'exclude'; chip('youth', 'Leave out youth-only hunts', s); });
  take("(?:for\\s+)?(?:(?:my|a|our|the)\\s+)?(?:youths?(?:[\\s-]*only)?|juniors?|jr\\.?|kids?(?:'s?)?|child(?:ren)?(?:'s)?|sons?|daughters?|grand(?:sons?|daughters?|kids?)|neph[e]?ws?|nieces?|teens?|teenagers?|minors?)", (m, s) => youth(s));

  /* ---- where the hunter lives, and residency ---- */
  const ANY_STATE = `(${STATE_NAMES}|${ABBRS})`;
  const home = (word, span) => { const st = stateOf(word); if (!st) return false; f.home = st; chip('home', `You live in ${NAME_OF_ABBR[st]}`, span); return true; };
  take(`(?:(?:and|but|because|since)\\s+)?(?:(?:i|we)\\s+(?:live|reside)|living|(?:i\\s*'?\\s*a?m|we\\s*'?\\s*a?re)(?:\\s+(?:from|based|living|residing|a\\s+resident\\s+(?:of|in)))|my\\s+home(?:\\s+state)?\\s+is|(?:as\\s+)?(?:a\\s+)?residents?\\s+of)\\s+(?:in\\s+|from\\s+|of\\s+)?${ANY_STATE}`, (m, s) => home(m[1], s));
  take(`(?:i\\s*'?\\s*a?m|we\\s*'?\\s*a?re|as)\\s+(?:an?\\s+)?${ANY_STATE}\\s+(?:residents?|hunters?|natives?)`, (m, s) => home(m[1], s));
  const NR = `(?:non${S}residen(?:t|ts|cy)|non${S}res|nr|out${S}of${S}staters?|out${S}of${S}state(?:\\s+hunters?)?)`;
  take(`(${MIN}|${MAX})?\\s*${NUM}\\s*${NR}\\s+(?:tags?|permits?|licenses?)(?:\\s+or\\s+more)?`, (m, s) => { const n = num(m[2]) + (strictMin(m[1]) ? 1 : 0); f.minNRTags = String(n); chip('minNRTags', `${n0(n)} or more nonresident tags`, s); });
  take(`(?:closed|not\\s+open)\\s+to\\s+${NR}|(?:for\\s+)?residents?[\\s-]*only|only\\s+(?:for\\s+)?residents?`, (m, s) => { f.res = 'closed-nr'; chip('res', 'Closed to nonresidents', s); });
  take(`(?:open\\s+to\\s+|for\\s+|as\\s+an?\\s+|i\\s*'?\\s*a?m\\s+an?\\s+)?${NR}`, (m, s) => { f.res = 'nonresident'; chip('res', 'Nonresident', s); });
  take(`(?:open\\s+to\\s+|for\\s+|as\\s+an?\\s+|i\\s*'?\\s*a?m\\s+an?\\s+)?(?:residents?|in${S}state)`, (m, s) => { if (f.res === 'nonresident') return; f.res = 'resident'; chip('res', 'Resident', s); });

  /* ---- tags ---- */
  take(`(${MIN}|${MAX})?\\s*${NUM}\\s*(?:tags?|permits?)(\\s+or\\s+(?:more|less|fewer))?`, (m, s) => {
    const n = num(m[2]);
    if (new RegExp(`^${MAX}$`).test(m[1] || '') || /less|fewer/.test(m[3] || '')) { f.maxTags = String(Math.max(0, n - (strictMax(m[1]) ? 1 : 0))); chip('maxTags', `${n0(f.maxTags)} tags or fewer`, s); } else { f.minTags = String(n + (strictMin(m[1]) ? 1 : 0)); chip('minTags', `${n0(f.minTags)} tags or more`, s); }
  });
  take('(?:with\\s+)?(?:the\\s+)?(?:most|lots\\s+of|plenty\\s+of|many)\\s+(?:tags?|permits?)(?:\\s+first)?', (m, s) => { sort = 'tags'; chip('sort', 'Most tags first', s); });

  /* ---- season length ---- */
  take(`(?:(?:a\\s+)?seasons?\\s+(?:of\\s+|that\\s+(?:is|are)\\s+|lasting\\s+|open\\s+)?)?(${MIN}\\s+)${NUM}\\s*-?\\s*(days?|weeks?|months?)(?:\\s+(?:long|seasons?))*|(?:a\\s+)?${NUM}\\s*-?\\s*(days?|weeks?|months?)(?:\\s+(?:or\\s+(?:more|longer)|long|seasons?|hunts?))+|seasons?\\s+(?:of\\s+|lasting\\s+)${NUM}\\s*-?\\s*(days?|weeks?|months?)`, (m, s) => {
    const n = days(num(m[2] || m[4] || m[6]), m[3] || m[5] || m[7]) + (strictMin(m[1]) ? 1 : 0);
    if (n > 366) return false;
    f.minDays = String(n);
    chip('minDays', `Season of ${n} days or more`, s);
    return true;
  });

  /* ---- season dates ---- */
  // (a bare "2 weeks" is read after the dates, below)
  const setDates = (from, to, mode, span, y = null) => {
    x.dates = { from, to, mode, y };
    chip('dates', `${mode === 'opens' ? 'Opens' : 'Open'} ${from.join() === to.join() ? dayWords(from) : `${dayWords(from)} to ${dayWords(to)}`}${y ? `, ${y}` : ''}`, span);
    return true;
  };
  const setMonths = (list, span) => {
    f.months = [...new Set([...f.months, ...list])].sort((a, b) => a - b);
    chip('months', `Open in ${f.months.length === 12 ? 'any month' : f.months.map((m) => MONTH_LABELS[m - 1]).join(', ')}`, span);
    return true;
  };
  const first = (d) => [d.m, d.d || 1];
  const last = (d) => [d.m, d.d || LAST[d.m - 1]];
  // "opens", "opening", "starts", "that open": the first day. "open on" and "open between": a day of the season.
  const first1 = (t) => /opens|opening|opener|start|begin|\b(?:that|which)\s+open$/.test(t || '');
  let openSaid = false;
  const modeOf = (t) => { if (t && !first1(t)) openSaid = true; return first1(t) ? 'opens' : 'overlap'; };
  const OPENS = '(?:(?:that|which|with|a|season|seasons)\\s+)*(?:open(?:s|ing|er)?|start(?:s|ing)?|begin(?:s|ning)?)(?:\\s+(?:dates?|day))?';
  const IN = '(?:in|on|during|for|from|between|over|around)';
  // "may" is a month only where a month makes sense.
  const isMay = (m, s, g) => m[g] !== 'may' || q.slice(...s).includes('May') || /\b(?:in|on|during|of|before|after|early|late|mid|to|through|and|until|by|from)\s+may\b|may\s*\d/.test(m[0]) || /[-,]\s*$/.test(w.slice(0, s[0])) || !w.slice(s[1]).trim();
  const PART = '(?:the\\s+)?(first|second|third|fourth|last|1st|2nd|3rd|4th|final)\\s+(week|half|weekend|two\\s+weeks|10\\s+days)|(?:the\\s+)?(early|mid|middle|late|beginning|start|end)';
  take(`(?:(${OPENS})\\s+)?(?:${IN}\\s+)?(?:${PART})\\s*-?\\s*(?:of\\s+|in\\s+)?${MON}(?:\\s+(20\\d\\d))?`, (m, s) => {
    const mo = monthOf(m[5]);
    const L = mo === 2 ? 28 : LAST[mo - 1];
    const n = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: 0, final: 0 }[m[2]];
    let r;
    if (m[2]) {
      const size = /half/.test(m[3]) ? 15 : /two/.test(m[3]) ? 14 : /10/.test(m[3]) ? 10 : 7;
      r = n === 0 ? [L - size + 1, L] : [(n - 1) * size + 1, Math.min(n * size, L)];
    } else r = /early|beginning|start/.test(m[4]) ? [1, 10] : /mid/.test(m[4]) ? [11, 20] : [21, L];
    return setDates([mo, r[0]], [mo, r[1]], modeOf(m[1]), s, m[6] ? Number(m[6]) : null);
  });
  take(`(?:(${OPENS})\\s+)?(?:${IN}\\s+)?${DATE}\\s*(?:to|-|through|thru|until|till|and)\\s*(?:${DATE}|(\\d{1,2})${TH}(?![\\d/%]))`, (m, s) => {
    const a = readDate(m, 2);
    let b = readDate(m, 2 + DATE_GROUPS);
    const dayOnly = m[2 + DATE_GROUPS * 2];
    if (dayOnly) b = a && a.d && Number(dayOnly) >= 1 && Number(dayOnly) <= LAST[a.m - 1] ? { m: a.m, d: Number(dayOnly), y: a.y } : null;
    if (!a || !b) return false;
    if (!first1(m[1]) && !a.d && !b.d && !a.y && !b.y) {
      if (/\s(?:and)\s/.test(m[0]) && !/between/.test(m[0])) return setMonths([a.m, b.m], s);
      const list = [];
      for (let k = a.m; list.length < 12; k = (k % 12) + 1) { list.push(k); if (k === b.m) break; }
      return setMonths(list, s);
    }
    return setDates(first(a), last(b), modeOf(m[1]), s, a.y || (b.y ? b.y - (b.m < a.m ? 1 : 0) : null));
  });
  take(`(?:(${OPENS})\\s+)?(before|until|by|after|since|starting|no\\s+later\\s+than)\\s+(?:the\\s+end\\s+of\\s+)?${DATE}`, (m, s) => {
    const d = readDate(m, 3);
    if (!d || !isMay(m, s, 3 + 12)) return false;
    const early = /before|until|by|no/.test(m[2]);
    // One hunting year runs July to June, so "after November 1" goes on into winter.
    if (early) return setDates(d.m > 6 ? [7, 1] : [1, 1], /before/.test(m[2]) && !/end of/.test(m[0]) ? dayBefore(first(d)) : last(d), modeOf(m[1]), s, d.y);
    return setDates(d.d ? first(d) : /start|since/.test(m[2]) ? [d.m, 1] : [(d.m % 12) + 1, 1], d.m > 6 || (d.m === 6 && !d.d) ? [6, 30] : [6, 30], modeOf(m[1]), s, d.y);
  });
  take(`(${OPENS})\\s+(?:${IN}\\s+)?${DATE}`, (m, s) => {
    const d = readDate(m, 2);
    if (!d) return false;
    if (!first1(m[1]) && !d.d && !d.y) return setMonths([d.m], s);
    return setDates(first(d), last(d), modeOf(m[1]), s, d.y);
  });
  take(`(?:${IN}\\s+)?${DATE}`, (m, s) => {
    const d = readDate(m, 1);
    if (!d || !isMay(m, s, 13)) return false;
    if (d.d || d.y) return setDates(first(d), last(d), 'overlap', s, d.y);
    return setMonths([d.m], s);
  });
  take(`(?:${IN}\\s+|this\\s+|next\\s+|late\\s+|early\\s+)*(?:the\\s+)?(spring|summer|fall|autumn|winter)(?:\\s*time)?`, (m, s) => {
    const list = { spring: [3, 4, 5], summer: [6, 7, 8], fall: [9, 10, 11], autumn: [9, 10, 11], winter: [12, 1, 2] }[m[1]];
    if (/late|early/.test(m[0])) return setDates([list[/late/.test(m[0]) ? 2 : 0], 1], [list[/late/.test(m[0]) ? 2 : 0], LAST[list[/late/.test(m[0]) ? 2 : 0] - 1]], 'overlap', s);
    return setMonths(list, s);
  });
  let nowSaid = false;
  const md = (iso) => [Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
  take(`(?:${IN}\\s+)?(?:(this|next)\\s+(month|week|weekend)|(today|tomorrow|right\\s+now)|(?:in|open)\\s+season(?:\\s+(?:(?:right\\s+)?now|today))?|(?:(?:that|which)\\s+)?(?:(?:is|are)\\s+)?(?:(?:currently|now)\\s+open|open\\s+(?:(?:right\\s+)?now|today|currently))|seasons?\\s+(?:is\\s+|are\\s+)?open\\s+(?:right\\s+)?now)`, (m, s) => {
    if (/\bnow\b|open|season|today|current/.test(m[0]) && !m[2]) nowSaid = true;
    if (m[2] === 'month') return setMonths([((Number(today.slice(5, 7)) - 1 + (m[1] === 'next' ? 1 : 0)) % 12) + 1], s);
    const wd = new Date(`${today}T00:00:00Z`).getUTCDay();
    const a = m[2] ? (m[2] === 'weekend' ? addDays(today, (6 - wd + 7) % 7 + (m[1] === 'next' ? 7 : 0)) : addDays(today, m[1] === 'next' ? 7 : 0)) : addDays(today, m[3] === 'tomorrow' ? 1 : 0);
    return setDates(md(a), md(m[2] ? addDays(a, m[2] === 'weekend' ? 1 : 6) : a), 'overlap', s, Number(a.slice(0, 4)));
  });
  if (nowSaid) notes.push('These hunts are in season today. For drawings you can still enter, search “open to apply”.');
  else if (openSaid && x.dates) notes.push('These hunts are open on at least one of those days. For hunts whose season starts then, search “opens” with the same dates.');
  take("(?:within|in|during|on|for|inside)?\\s*(?:my|the|these|those|our)\\s+(?:(?:selected|chosen|picked)\\s+)?(?:dates?(?:\\s+range)?|vacation|trip|time\\s+off|days\\s+off|range)(?:\\s+(?:i\\s+)?(?:selected|picked|chose|set))?|(?:selected|chosen)\\s+date(?:s|\\s+range)", (m, s) => { x.needDates = true; chip('dates', 'Your dates', s); }, { bound: true });
  if (dates && dates.from && dates.to && !x.dates && !f.months.length) {
    const spans = (chips.find((c) => c.id === 'dates') || { spans: [] }).spans;
    x.needDates = false;
    x.dates = { from: md(dates.from), to: md(dates.to), mode: 'overlap', y: Number(dates.from.slice(0, 4)), y2: Number(dates.to.slice(0, 4)) };
    chip('dates', `Open ${isoWords(dates.from)} to ${isoWords(dates.to)}`, spans[0] || null, { boxes: true });
  }

  take(`${NUM}\\s*-?\\s*(days?|weeks?)`, (m, s) => { const n = days(num(m[1]), m[2]); if (n > 366 || !n || f.minDays) return false; f.minDays = String(n); chip('minDays', `Season of ${n} days or more`, s); return true; });

  /* ---- units ---- */
  take(`(?:in\\s+)?(?:game\\s+management\\s+units?|(?:hunt(?:ing)?\\s+)?(?:districts?|areas?|units?|zones?|regions?)|gmus?|wmus?|hds?)\\s*#?\\s*((?:[a-z]{0,2}\\d+[a-z]{0,2})(?:\\s*(?:,|and|or|&|\\+|,\\s*and|,\\s*or)\\s*(?:[a-z]?\\d+[a-z]{0,2})(?!\\s*(?:%|points?|pts|tags?|days?)))*)|(?:zones?|regions?)\\s+([a-f])`, (m, s) => {
    const list = m[2] ? [m[2]] : m[1].split(/\s*(?:,|\band\b|\bor\b|&|\+)\s*/).filter(Boolean);
    if (list.length === 1) f.unit = list[0]; else x.units = list;
    chip('unit', `Unit${list.length > 1 ? 's' : ''} ${list.map((u) => u.toUpperCase()).join(', ')}`, s);
    for (const u of list) if (padded(u)) notes.push(`No agency prints a unit ${u}, so it is read as unit ${bareUnit(u)}.`);
  });

  /* ---- kind of hunt and land ---- */
  const setKind = (k, label, span) => { f.kind = k; chip('kind', label, span); };
  take(`(?:otc|over${S}the${S}counter|(?:that\\s+)?(?:do(?:es)?\\s*n'?o?t\\s+|don'?t\\s+)(?:need|require|have)\\s+(?:a\\s+|to\\s+(?:enter\\s+)?)?(?:a\\s+)?draw(?:ing)?|(?:no|without\\s+a|without|non)${S}draw(?:ing)?(?:\\s+(?:needed|required))?)(?:\\s+tags?)?`, (m, s) => { x.noDraw = true; setKind('general', 'No drawing: general or over the counter', s); });
  take(`general(?:${S}seasons?)?`, (m, s) => (f.kind ? undefined : setKind('general', 'General season / over the counter', s)));
  take(`(?:registration|tier${S}(?:ii|i|2|1))(?:\\s+(?:permits?|hunts?))?`, (m, s) => setKind('other', 'Other permits (registration, Tier II, …)', s));
  take('unlimited', (m, s) => { x.unlimited = true; chip('unlimited', 'Unlimited tags', s); });
  take('left\\s*-?\\s*overs?(?:\\s+(?:tags?|hunts?|permits?|licenses?))?|(?:second|2nd)\\s+(?:draw(?:ing)?|chance)s?|returned\\s+tags?|reissued?\\s+tags?', (m, s) => { chip('leftover', '', s); notes.push('HuntPlan does not have a list of leftover or returned tags. Each agency sells them after its drawing. See Deadlines for the dates the agencies have posted.'); });
  take(`(?:controlled|limited${S}(?:entry|draw|quota)|draw(?:n|ing)?${S}only|by\\s+draw(?:ing)?|lottery|(?:in\\s+a\\s+|special\\s+)?draw(?:n|ing)?)(?=\\s+(?:hunts?|tags?|permits?|units?))|controlled|limited${S}(?:entry|draw|quota)|draw(?:n|ing)?${S}only|lottery`, (m, s) => { if (x.noDraw) return false; setKind('draw', 'Drawn hunts', s); return true; });
  take(`(?:on\\s+)?(?:${NOT})?private(?:[\\s-]*(?:land|ground|property))?(?:[\\s-]*only)?|landowners?`, (m, s) => { const no = /^(?:on )?(?:not|no|except|excluding|without|exclude)/.test(m[0]); f.land = no ? 'open' : 'private'; chip('land', no ? 'Leave out private-land-only hunts' : 'Private-land-only hunts', s); });
  take('(?:on\\s+)?(?:mostly|majority|mainly)\\s+public(?:\\s+(?:land|ground))?', (m, s) => setPct('minPublic', 50, s));
  take(`(?:on\\s+|with\\s+)?public(?:${S}(?:land|ground|access))?`, (m, s) => { f.land = 'open'; chip('land', 'Not private-land-only', s); });
  take('(?:trophy|trophies|giant|big\\s+antlers?|record[\\s-]*book)(?:\\s+(?:quality|potential|class))?', (m, s) => { f.trophy = 'any'; chip('trophy', 'Has agency trophy or quality figures', s, { pro: true }); });

  /* ---- animals ---- */
  const groups = [];
  let kind = '';
  let animalSpans = [];
  let animalLabel = '';
  for (const [src, group, label, sub] of SPECIES) {
    take(`${NOT}${src}`, (m, s) => { x.notGroups.push(group); chip('notGroups', `Not ${x.notGroups.join(' or ')}`, s); });
    take(src, (m, s) => {
      if (sub === 'california' && !/horn/.test(m[0])) return false;
      if (!groups.includes(group)) groups.push(group);
      kind = groups.length === 1 ? kind || sub || '' : '';
      animalLabel = animalLabel ? (animalLabel.split(' or ').includes(label) ? animalLabel : `${animalLabel} or ${label.toLowerCase()}`) : label;
      animalSpans.push(s);
      return true;
    });
  }
  if (!groups.length) {
    for (const [src, label, find] of ANIMALS) {
      take(src, (m, s) => {
        // "upland quail" is quail: the wide word only counts on its own.
        if (x.animal && /^(?:Small game|Upland|Furb)/.test(label)) { chip('species', x.animal.label, s); return; }
        x.animal = x.animal ? { label: `${x.animal.label} or ${label.toLowerCase()}`, find: `${x.animal.find}|${find}` } : { label, find };
        chip('species', x.animal.label, s);
      });
    }
    take('big\\s*-?\\s*game', (m, s) => { x.groups = [...BIG_GAME_GROUPS]; chip('species', 'Big game', s); });
  }

  /* ---- what you may take ---- */
  const bagSpans = [];
  const bags = new Set();
  let implied = null;
  take('(?:either|any)[\\s-]*sex(?:es)?', (m, s) => { bags.add('either'); bagSpans.push(s); });
  for (const [src, v] of [[FEMALE, 'female'], [MALE, 'male']]) {
    take(src, (m, s) => {
      if (/^does?$/.test(m[0]) && m[0] === 'does' && !/deer|buck|doe|antelope|pronghorn/.test(w.slice(s[1])) && !groups.some((g) => g === 'deer' || g === 'pronghorn')) return false;
      const hit = IMPLIES.find(([r]) => r.test(m[0]));
      if (hit) implied = implied || hit[1];
      bags.add(v);
      bagSpans.push(s);
      return true;
    });
  }
  if (bags.size) {
    f.bag = bags.size === 1 ? [...bags][0] : '';
    if (f.bag) {
      if (!groups.length && !x.animal && !x.groups.length && implied) { groups.push(implied); animalLabel = cap(implied); }
      const g = groups.length === 1 ? groups[0] : '';
      const male = { elk: 'Bull', moose: 'Bull', bison: 'Bull', caribou: 'Bull', deer: 'Buck', pronghorn: 'Buck', 'bighorn sheep': 'Ram', 'mountain goat': 'Billy' }[g] || 'Male';
      const label = { male: `${male} (or either sex)`, female: 'Antlerless or female', either: 'Either sex' }[f.bag];
      if (f.bag === 'female') notes.push('Hunts for either sex are not in this list. To see those, search “either sex”.');
      for (const s of bagSpans) chip('bag', label, s);
    } else notes.push('Both male and female were named, so hunts for either are shown.');
  }
  if (groups.length === 1) { f.species = groups[0]; x.kind = kind; } else if (groups.length > 1) x.groups = groups;
  if (groups.length) {
    if (!animalSpans.length) animalSpans = [...bagSpans];
    for (const s of animalSpans) chip('species', animalLabel, s);
    const c = chips.find((k) => k.id === 'species');
    c.also = bagSpans; // "cow" alone means elk again, so the two go together
  }

  /* ---- weapons ---- */
  const guns = new Set();
  for (const [key, src] of WEAPON_RE) take(`${NOT}${src}(?:${S}only)?`, (m, s) => { x.notWeapons.push(key); chip('notWeapons', `Not ${x.notWeapons.map((k) => WEAPON_WORDS[k]).join(' or ')}`, s); });
  for (const [key, src] of WEAPON_RE) {
    take(`(?:with\\s+(?:a\\s+|my\\s+)?)?${src}(?:${S}only)?`, (m, s) => { guns.add(key); chip('weapons', '', s); });
  }
  if (guns.size) {
    f.weapons = WEAPONS.filter((k) => guns.has(k));
    chip('weapons', f.weapons.map((k) => cap(WEAPON_WORDS[k])).join(' or '), null);
  }

  /* ---- states ---- */
  const states = new Set();
  const not = new Set();
  const pick = (word, neg, span) => {
    const st = stateOf(word);
    if (!st) return false;
    const slug = SLUG_OF[st];
    if (!slug) { outside.add(NAME_OF_ABBR[st]); outsideAt.push(span); hide(...span); return true; }
    (neg ? not : states).add(slug);
    chip(neg ? 'notStates' : 'states', '', span);
    hide(...span);
    return true;
  };
  take(`(?:across|in|from|for|of|over)?\\s*(?:all|every|each|any|the|other)\\s+(?:of\\s+)?(?:the\\s+)?(?:12\\s+|twelve\\s+|western\\s+)*(?:states?|west)`, () => true);
  take(`${NOT}(?:${STATE_NAMES})(?:\\s*(?:,\\s*)?(?:or|nor|and)\\s+(?:in\\s+)?(?:${STATE_NAMES}))+`, (m, s) => { for (const n of m[0].matchAll(re(STATE_NAMES))) pick(n[0], true, s); });
  take(`(${NOT})?(?:(?:only\\s+)?(?:in|from|to|for|near|around|across|within)\\s+)?(?:the\\s+state\\s+of\\s+)?(${STATE_NAMES})(?:'s)?`, (m, s) => pick(m[2], !!m[1], s));
  const word = re('[a-z]+');
  const toks = [];
  for (let m; (m = word.exec(w)) !== null;) toks.push({ t: m[0], a: m.index, b: m.index + m[0].length });
  const stateWord = (t) => !!t && t.t !== 'id' && ((t.t.length === 2 && SLUG_OF[t.t.toUpperCase()] && !['or', 'co', 'id'].includes(t.t)));
  const joined = (i, step) => { const t = toks[i + step]; return t && /^(?:or|and)$/.test(t.t) ? toks[i + 2 * step] : t; };
  const besideState = (i) => stateWord(joined(i, -1)) || stateWord(joined(i, 1)) || (/\u0000\s*(?:or|and|,|\/)\s*$/.test(w.slice(0, toks[i].a)) && states.size > 0);
  toks.forEach((k, i) => {
    if (!NAME_OF_ABBR[k.t.toUpperCase()] || k.t.length !== 2 || /[a-z0-9'\u0000]/.test(w[k.b] || ' ') && w[k.b] !== '\u0000') return;
    if (w[k.a - 1] === "'" || w[k.b] === "'") return;
    const upper = q.slice(k.a, k.b) === k.t.toUpperCase();
    const before = w.slice(0, k.a).replace(/\s+$/, '');
    const after = w.slice(k.b).replace(/^\s+/, '');
    const prev = i && /^\s+$/.test(w.slice(toks[i - 1].b, k.a)) ? toks[i - 1] : null;
    const neg = /(?:^|\s)(?:not|except|excluding|without|minus|exclude)$/.test(before);
    const isPrep = prev && /^(?:in|from|for|near|only|across)$/.test(prev.t);
    const listed = /[,/&]$/.test(before) && (!after || /^[,/&.!?]/.test(after)); // "UT, or" / "id/mt/wy"
    const everyday = EVERYDAY.has(k.t);
    const ends = !after || /^[.!?,/&]/.test(after);
    let ok;
    if (!everyday) ok = true;
    // OR between two words the rules read is the word "or", in any case: "elk OR deer".
    else if (k.t === 'or' && !(isPrep && ends) && !(!before && upper && !allCaps) && before && after && /[\u0000]$/.test(before) && /^[\u0000]/.test(after)) ok = false;
    else if (upper && !allCaps) ok = true;
    // "ut or id", "id or mt": beside another state's letters or name, id is Idaho.
    else if (k.t === 'id' && besideState(i)) ok = true;
    else ok = ((isPrep || neg) && ends && !(k.t === 'me' || k.t === 'in')) || (listed && ends && k.t !== 'me' && k.t !== 'in') || (k.t === 'co' && (isPrep || !before))
      // "elk co", "elk or": a covered state's letters at the very end, after something else was read.
      || (/^[,/&]\s*[a-z]{2}(?![a-z])/.test(after) && SLUG_OF[k.t.toUpperCase()] && NAME_OF_ABBR[(toks[i + 1] || { t: '' }).t.toUpperCase()] && k.t !== 'or')
      || (!after && (SLUG_OF[k.t.toUpperCase()] || PLAIN_ST.has(k.t)) && /\u0000$/.test(before));
    if (ok) pick(k.t, neg, [isPrep ? prev.a : k.a, k.b]);
  });
  take(`(?:in|from|near|for|around)\\s+${PLACES}`, (m, s) => { outside.add(cap(m[1].replace(/\s+/g, ' ').replace(/ [a-z]/g, (c) => c.toUpperCase()))); outsideAt.push(s); });
  if (states.size) { f.states = [...states]; chip('states', f.states.map((s) => COVERED[s][0]).join(' or '), null); }
  if (not.size) {
    f.states = (states.size ? [...states] : Object.keys(COVERED)).filter((s) => !not.has(s));
    chip('notStates', `Not ${[...not].map((s) => COVERED[s][0]).join(' or ')}`, null);
    for (const m of w.matchAll(/(?:not|except|excluding|without|minus|exclude)\s+(?=\u0000)/g)) hide(m.index, m.index + m[0].length);
  }
  if (outside.size) notes.push(`HuntPlan covers 12 western states. It doesn’t cover ${[...outside].join(' or ')}${states.size ? ', so only the other places you named are searched' : ''}.`);
  for (const n of notListed(groups, f.states)) notes.push(n);
  if (x.noDraw && f.states.includes('idaho') && f.states.length === 1 && f.res === 'nonresident') notes.push('Idaho draws its nonresident general deer and elk tags, so those are not listed here.');

  /* ---- hunt numbers, a data year, and names in the data ---- */
  // Under $1,000 typed without the dollar sign: "under 1000".
  if (!x.cost) take(`(${MAX})\\s*(\\d[\\d,]*)`, (m, s) => (num(m[2]) >= 100 ? setCost(null, num(m[2]), s, { under: strictMax(m[1]) }) : false));
  take('(20\\d\\d)', (m, s) => { if (chips.length === 0 || x.dates || x.year) return false; x.year = Number(m[1]); chip('year', `${m[1]} hunts`, s); return true; });
  take('[a-z0-9]+(?:-[a-z0-9]+)*', (m, s) => {
    const t = m[0];
    if (!/\d/.test(t) || /^\d+(?:st|nd|rd|th)$/.test(t) || f.code) return false;
    const n = normCode(t);
    const shaped = /[a-z]/.test(t) || (/-/.test(t) && !/^\d{1,2}-\d{1,2}$/.test(t));
    if (!lex) { if (shaped || n.length >= 3) { setCode(q.slice(...s), s); return true; } return false; }
    const isCode = lex.codes.has(n);
    const isUnit = lex.units.has(bareUnit(t));
    if (isCode && (n.length >= 3 || !isUnit)) {
      setCode(q.slice(...s), s);
      return true;
    }
    if (padded(t)) {
      notes.push(`No agency prints a hunt or a unit ${t}. Did you mean unit ${bareUnit(t)}? Search “unit ${bareUnit(t)}”.`);
      unknown.push({ t: q.slice(...s), at: s });
      return true;
    }
    if (isUnit && !f.unit) { f.unit = t; chip('unit', `Unit ${t.toUpperCase()}`, s); return true; }
    if (shaped || n.length >= 4) { setCode(q.slice(...s), s); return true; }
    return false;
  });

  const left = [];
  for (const m of w.matchAll(/[a-z0-9][a-z0-9'’&.-]*/g)) {
    const t = m[0].replace(/['’.-]+$/, '');
    const at = [m.index, m.index + t.length];
    const lastOne = left[left.length - 1];
    const stop = STOP.has(t);
    if (lastOne && /^[\s,/]*$/.test(w.slice(lastOne.at(-1).at[1], at[0]))) lastOne.push({ t, at, stop }); else left.push([{ t, at, stop }]);
  }
  for (const run of left) {
    while (run.length && run[0].stop) run.shift();
    while (run.length && run.at(-1).stop) run.pop();
    if (!run.length) continue;
    const lost = [];
    for (let i = 0; i < run.length;) {
      let hit = 0;
      if (lex) {
        for (let j = run.length; j > i && !hit; j--) {
          const part = run.slice(i, j);
          if (part[0].stop || part.at(-1).stop || (part.length === 1 && part[0].t.length < 3)) continue;
          const span = [part[0].at[0], part.at(-1).at[1]];
          const said = w.slice(...span).replace(/\s+/g, ' ');
          const cat = [...(lex.cats.get(words(said)) || [])].filter((c) => !f.states.length || f.states.includes(c.split('|')[0]));
          if (cat.length === 1 && !f.cat) { f.cat = cat[0]; chip('cat', `${COVERED[cat[0].split('|')[0]][0]}: ${cat[0].split('|')[1]}`, span); hit = j; break; }
          const at = placeOf(said, lex, f.states, f.species ? [f.species] : x.groups);
          if (at && at.unit && !f.unit && !x.units.length) { f.unit = at.unit; chip('unit', `Unit: ${cap(said)}`, span); hit = j; } else if (at && at.code && !f.code) { f.code = at.code; chip('name', `Name has “${said}”`, span); hit = j; }
        }
      }
      if (hit) i = hit; else { if (!run[i].stop) lost.push(run[i]); i++; }
    }
    for (const k of lost) unknown.push({ t: q.slice(...k.at), at: k.at });
  }
  // A likely misspelling is read as the word it is one letter away from, and the page says so.
  if (unknown.length && (!lex || lex.complete)) {
    let fixed = q;
    for (const u of [...unknown].sort((a, b) => b.at[0] - a.at[0])) {
      const t = u.t.toLowerCase();
      const hit = t.length >= 5 && /^[a-z]+$/.test(t) && VOCAB.find((v) => near(t, v));
      if (hit) fixed = fixed.slice(0, u.at[0]) + hit + fixed.slice(u.at[1]);
    }
    if (fixed !== q) {
      const again = parseQuery(fixed, { today, lex, dates });
      if (again.unknown.length < unknown.length) return { ...again, fixed: again.fixed || fixed };
    }
  }
  if (x.guaranteed) notes.unshift('No drawn tag is ever guaranteed. This shows hunts with no drawing, and (with Pro) hunts where every applicant like you drew last year. More people may apply this year.');
  const out = done();
  out.unknown = unknown.map((u) => u.t);
  // Nothing here narrows the hunts: listing every one of them would look like an answer.
  out.nothing = !out.chips.length && (unknown.length > 0 || chips.length > 0 || outside.size > 0);
  // Only a place HuntPlan doesn't cover was named: no list, and the same words without it are offered.
  out.outside = states.size || not.size ? [] : [...outside];
  out.inside = outsideAt.length ? without(q, outsideAt) : q;
  return out;
}

/** The search text with one chip's words taken out. */
export function withoutChip(p, id) {
  const c = p.chips.find((k) => k.id === id);
  if (!c) return p.q;
  const t = p.fixed || p.q;
  return without(t, [...c.spans, ...(c.also || [])]);
}
/** The text with some spans cut out. */
function without(text, spans) {
  let t = text;
  for (const [a, b] of [...spans].sort((m, n) => n[0] - m[0])) t = `${t.slice(0, a)} ${t.slice(b)}`;
  return t.replace(/\s+/g, ' ').replace(/\s+([,.?!])/g, '$1').replace(/^[\s,]+|[\s,]+$/g, '');
}

/**
 * Add what this browser knows about the hunter (home state and points from the Explorer and My Points). Typed words win:
 * "nonresident" reads every state as a nonresident, "with 4 points" is 4 in every state.
 */
export function withWho(p, who) {
  const f = { ...p.f };
  if (!f.home && !f.res && who.home) f.home = who.home;
  if (f.pts === '') { f.pts = who.pts || ''; f.held = { ...(who.held || {}) }; }
  return { ...p, f };
}

/* ------------------------------------------------- what the Explorer lacks -- */

const DAY = 86400000;
const utc = (y, [m, d]) => Date.UTC(y, m - 1, Math.min(d, m === 2 && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1 ? 28 : 31)) / DAY;
/** Does a season have a day in (or open in) these calendar days? Without a year, any year's season counts. */
export function inDates(ranges, v) {
  const wrap = v.to[0] < v.from[0] || (v.to[0] === v.from[0] && v.to[1] < v.from[1]);
  return ranges.some((r) => {
    const ys = v.y ? [v.y] : [];
    if (!v.y) for (let y = new Date(r.start * DAY).getUTCFullYear() - 1; y <= new Date(r.end * DAY).getUTCFullYear(); y++) ys.push(y);
    return ys.some((y) => {
      const a = utc(y, v.from);
      const b = utc(v.y2 || y + (wrap ? 1 : 0), v.to);
      return v.mode === 'opens' ? r.start >= a && r.start <= b : r.start <= b && r.end >= a;
    });
  });
}

/** The kinds of deer, bear or sheep the agency's own animal, hunt name and bag limit name. */
export function kindsNamed(F) {
  const t = `${F.species} ${F.name} ${(F.raw && F.raw.bagLimit) || ''}`.toLowerCase();
  return (KIND_SETS[F.group] || []).filter((k) => KIND_RE[k].test(t));
}

const sideOf = (F, ctx) => (ctx.res(F) === 'nonresident' ? 'nonresident' : 'resident');
/** True when this hunter gets the tag without a drawing. Idaho draws nonresident general deer and elk tags (src/draw-systems/idaho.mjs). */
export function skipsDrawing(F, residency) {
  if (F.slug === 'idaho' && residency === 'nonresident' && (F.group === 'deer' || F.group === 'elk')) return false;
  return !closedTo(F, residency) && noDrawing(F, residency);
}

/** Same contract as finder-core.js FILTER_TESTS: true, false, { skip: reason } or { pending: words }. */
export const EXTRA_TESTS = [
  ['groups', 'Animal', (F, v) => v.includes(F.group)],
  ['notGroups', 'Animal', (F, v) => !v.includes(F.group)],
  ['animal', 'Animal', (F, v) => new RegExp(v.find).test(`${F.species} ${F.group}`.toLowerCase()) && !BIG_GAME_GROUPS.includes(F.group)],
  ['kind', 'Kind of animal', (F, v, x) => {
    if (v === 'bighorn') return !kindsNamed(F).includes('dall');
    const named = kindsNamed(F);
    if (named.length) return named.includes(v);
    const reason = `The agency lists this as ${String(F.species || '').toLowerCase()}, not which kind`;
    return x.strictKind ? { skip: reason } : { pending: reason };
  }],
  ['notWeapons', 'Weapon', (F, v) => (F.weapons.length ? F.weapons.some((k) => !v.includes(k)) : { skip: 'Weapon not printed' })],
  ['who', 'Who may hunt', (F, v) => new RegExp(v).test(`${F.category || ''} ${(F.limits || []).join(' ')} ${F.name}`.toLowerCase())],
  ['unlimited', 'Tags', (F) => (/^unl/i.test(F.tags.printed || '') ? true : F.tags.total !== null || F.tags.printed ? false : { skip: 'No tag number published' })],
  ['units', 'Unit', (F, v) => F.units.some((u) => v.some((t) => bareUnit(u) === bareUnit(t)))],
  ['year', 'Hunt year', (F, v) => (F.year ? Number(F.year) === v : { skip: 'No hunt year printed' })],
  ['dates', 'Season dates', (F, v) => (F.ranges.length ? inDates(F.ranges, v) : { skip: 'No season dates printed' })],
  ['dl', 'Deadline', (F, v, x, f, ctx) => {
    const ds = deadlinesFor(F, f.home || f.res ? sideOf(F, ctx) : '');
    if (!ds.length) return { skip: F.source === 'app' ? 'This list has no deadline for each hunt. See the state’s Deadlines page' : 'No application deadline printed for this hunt' };
    return ds.some((d) => (!v.from || d.close >= v.from) && (!v.to || d.close <= v.to));
  }],
  ['noPoints', 'Points', (F, v, x, f, ctx) => {
    const res = sideOf(F, ctx);
    if (closedTo(F, res)) return false;
    if (skipsDrawing(F, res)) return true;
    if (F.how && F.how[res === 'nonresident' ? 'NR' : 'R'] === 'special') return { skip: 'Not in the public drawing (auction, raffle, landowner or by application)' };
    if (!F.pointsKnown) return { skip: 'The data does not say whether points are used' };
    return !(F.points && F.points[res === 'nonresident' ? 'NR' : 'R']);
  }],
  ['noDraw', 'No drawing', (F, v, x, f, ctx) => (f.home || f.res ? skipsDrawing(F, sideOf(F, ctx)) : skipsDrawing(F, 'resident') || skipsDrawing(F, 'nonresident'))],
  ['cost', 'Cost', (F, v, x, f, ctx) => {
    const c = ctx.cost ? ctx.cost(F) : null;
    if (!c) return { skip: 'Fees could not be loaded' };
    const over = (n) => v.max !== null && (v.under ? n >= v.max : n > v.max);
    if (c.total === null) return typeof c.listed === 'number' && over(c.listed) ? false : { skip: c.why || 'The agency’s fees for this hunt are not complete' };
    return !over(c.total) && (v.min === null || (v.over ? c.total > v.min : c.total >= v.min));
  }],
];
const isOn = (v) => (Array.isArray(v) ? v.length > 0 : v !== null && v !== '' && v !== false && v !== undefined);

/** Without Pro anywhere the Pro parts are set aside, as in the Explorer: { p, locked: [chip labels] }. */
export function setAsidePro(p, anyPro) {
  if (anyPro) return { p, locked: [] };
  const none = emptyFilters();
  const on = PAID_FILTERS.filter((k) => (k === 'rep' ? Object.keys(p.f.rep).length : p.f[k] !== ''));
  const pro = p.chips.filter((c) => c.pro);
  if (!on.length && !pro.length) return { p, locked: [] };
  const f = { ...p.f, nodraw: false };
  for (const k of on) f[k] = none[k];
  const x = { ...p.x };
  if (x.guaranteed) { f.kind = f.kind || 'general'; x.noDraw = true; }
  return { p: { ...p, f, x, sort: ['chance', 'points', 'harvest', 'public'].includes(p.sort) ? '' : p.sort }, locked: pro.map((c) => c.label) };
}

/** The filters as the Explorer applies them: youth-only hunts stay hidden until asked for or a number is typed. */
const applied = (f) => ({ ...f, youth: f.youth || (f.code.trim() ? '' : 'quiet') });

/**
 * Run a parsed search over the loaded hunts. ctx is the Explorer's filter context, with cost(F) → { total, listed, why }.
 * → { rows: [{ F, notes }], left, locked, hiddenYouth } (`left` as in applyFilters: hunts a filter could not read).
 */
export function runSearch(all, p, ctx) {
  const f = p.f.states.length ? p.f : { ...p.f, states: [] };
  const pool = f.states.length ? all.filter((F) => f.states.includes(F.slug)) : all;
  const base = applyFilters(pool, applied(f), ctx);
  const tests = EXTRA_TESTS.filter(([k]) => isOn(p.x[k]));
  const left = new Map(base.left.map((l) => [`${l.key}|${l.slug}|${l.reason}`, l]));
  const rows = [];
  for (const row of base.rows) {
    const notes = [...row.notes];
    let keep = true;
    for (const [k, label, test] of tests) {
      const r = test(row.F, p.x[k], p.x, f, ctx);
      if (r === true) continue;
      if (r === false) { keep = false; break; }
      if (r.pending) { notes.push({ key: k, label, reason: r.pending }); continue; }
      const id = `${k}|${row.F.slug}|${r.skip}`;
      if (!left.has(id)) left.set(id, { key: k, label, slug: row.F.slug, reason: r.skip, count: 0 });
      left.get(id).count++;
      notes.push({ key: k, label, reason: r.skip, unpublished: true });
      if (!f.unpublished) { keep = false; break; }
    }
    if (keep) rows.push({ F: row.F, notes });
  }
  let out = searchRows(rows, f.code);
  if (p.x.exact) { const n = normCode(f.code); out = out.filter(({ F }) => F.codes.includes(n)); }
  return { rows: out, left: [...left.values()], locked: base.locked };
}

/**
 * For a search nothing matches: each part taken out on its own, with the hunts that would then show, most first. When
 * no single part is enough, each two parts: [{ chips, count }].
 */
export function relaxations(all, p, ctx, parse) {
  const loose = (from) => from.chips.filter((c) => c.id !== 'sort' && (c.spans.length || c.boxes));
  const less = (from, c) => { const text = withoutChip(from, c.id); return text || c.boxes ? parse(text, c) : null; };
  const n = (q) => (q ? runSearch(all, q, ctx).rows.length : 0);
  const best = (list) => list.filter((r) => r.count > 0).sort((a, b) => b.count - a.count);
  const words = loose(p);
  const one = best(words.map((c) => ({ chips: [c], count: n(less(p, c)) })));
  if (one.length || words.length < 3) return one;
  const two = [];
  words.forEach((a, i) => {
    const rest = a.boxes ? null : less(p, a);
    if (rest) for (const b of words.slice(i + 1)) { const c = !b.boxes && loose(rest).find((x) => x.id === b.id); if (c) two.push({ chips: [a, c], count: n(less(rest, c)) }); }
  });
  return best(two);
}

const X_WORDS = { groups: 'more than one animal', animal: 'the animal', kind: 'the kind of animal', notGroups: 'animals to leave out', notWeapons: 'weapons to leave out', units: 'more than one unit', who: 'who may hunt it', unlimited: 'unlimited tags', year: 'the hunt year', dates: 'exact dates', dl: 'the exact deadline', cost: 'cost', noPoints: '“no points used”', noDraw: '“no drawing” for your residency' };
/** The same search in the Hunt Explorer: { href, missing: [what it has no filter for] }. */
export function explorerLink(p) {
  const q = filtersToParams({ ...p.f, sort: ['deadline', 'season', 'tags', 'state', 'chance', 'points', 'harvest', 'public'].includes(p.sort) ? p.sort : 'code' });
  const s = String(q);
  return { href: `/hunts/${s ? `?${s}` : ''}`, missing: Object.keys(X_WORDS).filter((k) => isOn(p.x[k]) && !(k === 'kind' && p.x.kind === 'bighorn')).map((k) => X_WORDS[k]) };
}

export const EXAMPLES = [
  'Show me nonresident elk hunts in October under $1,000',
  'Find archery elk opportunities where I have enough points to be competitive',
  'Show me youth mule deer hunts across all states',
  'Find hunts that don’t require preference points',
  'Show me every available hunt within my selected date range',
];
