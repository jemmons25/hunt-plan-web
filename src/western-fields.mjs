// Public vs paid (Pro) fields for the western states (docs/WESTERN-PLAN.md "Rules", docs/WESTERN-DATA.md).
// Plain data, no imports: used by scripts/sync-western-data.mjs (the split), build.mjs (the shards) and the tests.
//
// Paid: draw odds, by-point-level tables, applicant / drawn counts, planner history, harvest success and the
// figures built on them (trophy indicators, measured land shares). Public: hunt identity, units, weapon, season
// dates, bag, tag counts, residency rules, draws and deadlines, regulations, glossary, fees.

/** Every odds.json record is paid (counts, odds, by_point_level). The public side keeps only these. */
export const PUBLIC_ODDS_FIELDS = Object.freeze(['_ref', 'residency', 'pool', 'year', 'odds_year', 'no_odds_reason']);

/** Fields of an odds.json record that must never appear anywhere on the public side (tags_available is a tag
 * count, public in hunt_features, and source_lines also names public regulation lines; both stay paid inside an
 * odds record, which is paid as a whole). */
export const PAID_ODDS_FIELDS = Object.freeze([
  'applicants_first_choice', 'tags_drawn_first_choice', 'odds_pct_published', 'drawn_pct_computed',
  'lowest_point_level_drawn', 'by_point_level', 'odds_by_unit',
]);

/**
 * hunts.json `extra` keys that carry applicant counts, success rates or draw results (moved to paid):
 * California "2025 Estimated Hunter Success (as printed)" and "Date Tag Quota Filled (as printed)",
 * Washington "2025 APPS/AVG POINTS" (and the other years' spellings) and apps_avg_points,
 * Nevada remaining_after_2026_main_draw, California digest_row_values / also_printed_in (the Digest's drawing
 * row: applicants, hunter success), and California drawing_statistics (applicants by choice, drawn) with its notes.
 */
export const PAID_EXTRA_RE = /hunter success|apps\b|apps_|quota filled|remaining_after|^digest_row_values$|^also_printed_in$|^drawing_statistics/i;

/** Keys of a hunts.json line's `quota` that are draw results (Colorado "<pool>_2026_draw": level and drawn). */
export const PAID_QUOTA_RE = /_draw$/;

/** planner.json hunt_features keys that are paid (harvest, trophy, land and wilderness measures, draw results). */
export const PAID_FEATURE_RE =
  /^(harvest|trophy|public_land|ownership|wilderness|road_access|block_management|access_to_public|difficult_public|points_needed|draw_20\d\d|hybrid_draw|nonresident_cap|measured_|hunt_planner_files|designations|land_note)/;

export const isPaidFeatureKey = (k) => PAID_FEATURE_RE.test(k);

/** planner.json top-level keys that are paid (history and per-hunt features; features are split per field). */
export const PAID_PLANNER_KEYS = Object.freeze([
  'history', 'history_not_matched', 'history_summary', 'history_years_published', 'drawing_totals_as_printed',
  'history_files', 'history_files_not_used', 'hunt_features',
]);

/** Hunt Finder fields left out of a row when there is nothing to say (src/finder-rules.mjs). */
export const HUNT_FINDER_OPTIONAL = Object.freeze(['no', 'say', 'lim', 'stext', 'cat', 'prv', 'wait', 'due', 'nd', 'ya', 'yd', 'spk']);
/** The only keys of a Hunt Finder row (dist/data/w/<slug>/index.json hunts[]), all public. `youthOnly` and `open`
 * ({ R, NR }: true | false | null) follow the planner's youthCheck / openTo rules (src/finder-emit.mjs). */
export const HUNT_FINDER_FIELDS = Object.freeze([
  'code', 'hunt_id', 'name', 'species', 'weapon', 'units', 'season', 'tags', 'residency', 'closedNR', 'kind', 'kinds',
  'season_type', 'year', 'current', 'youthOnly', 'open', 'draws', 'ps', 'how', 'bag',
  ...HUNT_FINDER_OPTIONAL,
]);


// ---------------------------------------------------------------------------
// Paid figures inside public text (docs/WESTERN-DATA.md §3a)
//
// The agencies' own lines often print a paid figure next to public ones: a draw report line (applicants, drawn,
// odds %) quoted as a hunt's source, a Digest row with the hunter success, a special-permit table whose last
// column is last year's applications, a rules section that is a statistics table, a biologist's note with a
// success rate. Those lines are paid; the public side keeps the file and page and says why the line is not
// quoted. Three kinds of rule, applied by withholdPaidText to every public record (hunts, draws, regulations,
// glossary, planner) before anything is written:
//   1. paid lines: every agency line held in the paid data (odds `source_lines`, history and harvest lines) that
//      prints at least two of its own record's paid figures (paidTextIndex). A public string that is, or holds,
//      such a line is withheld.
//   2. paid tuples: the paid figures a hunt's paid `extra` keeps together (Washington "70/12" applications /
//      average points, California's Digest row applicants / max-point applicants / success). A quoted line of
//      that hunt whose numbers run through the same tuple is withheld.
//   3. column and wording rules: PAID_TEXT_RE per state (known report formats), SUCCESS_TEXT_RE (a success rate
//      in the agency's prose about a hunt) and INTERNAL_NOTE_RE (working notes that are not for readers).

/**
 * Per state: agency text formats that print a paid figure. California's Big Game Hunting Digest row prints the
 * 2025 estimated hunter success (a percent) and the quota-filled mark (♦) or date beside the tag count
 * ("C 31% 8,150 ♦", "A31 Los Angeles Archery Either-sex 16% 1,000 7/30/2025 …"); HuntPlan's plain words repeat the
 * quota-filled date. Washington's special-permit tables end each row with the "2025 APPS/AVG POINTS" cell
 * ("… | GMU 105 | 5 | 70/12"). Wyoming's draw reports print applicants, drawn and odds on every hunt line.
 */
export const PAID_TEXT_RE = Object.freeze({
  california: /\d\s?%\s+(?:[\d,]+|N\/A)|\d\s*♦|\(♦\)|quota filled\b[^.]*?\d{1,2}\/\d{1,2}\/\d{4}|\b(?:ran|sold) out on \d/i,
  washington: /\|\s*\d[\d,]*\s*\/\s*\d+(?:\.\d+)?\s*$/,
  // WGFD's draw reports, one hunt per line: hunt area (or GEN / a region letter), type, description, then only
  // counts and percents (quota, applicants by choice; or point level, applicants, drawn, odds %), and the
  // reports' point-level continuation lines (counts only). The hunt listing rows are "|"-separated and stay.
  wyoming: /^\s*(?:\d{3}|GEN|[A-Z])\s+\w{0,3}\s+[A-Z][A-Z0-9 .,'&()\/-]*?\s{2,}(?:[<=]*\s*[\d,.]+%?\s+)*[<=]*\s*[\d,.]+%?\s*$|^\s{8,}[\d<=\s.,%]*\d[\d<=\s.,%]*$/,
});

/** A success rate in prose ("usually averages around 20% success", "Hunt success is usually around 50%"). */
export const SUCCESS_TEXT_RE =
  /\b\d{1,3}(?:\.\d+)?\s?(?:%|percent)\s+(?:hunter\s+|harvest\s+)?success|\bsuccess(?:\s+rates?)?\b[^.;%]{0,30}?\b\d{1,3}(?:\.\d+)?\s?(?:%|percent)/i;

/** A "why no odds" note that is itself a drawing result: how many applied (none, or a number). The number is Pro. */
const APPLICANT_NOTE_RE = /\bno (?:first[- ]choice applicants|(?:non)?residents? applied)\b|\b\d[\d,]* (?:first|second|third)[- ]choice applicants\b/i;
/** A draw note that quotes applicant figures from a draw report. */
const COUNT_NOTE_RE = /\b(?:first|second|third)[- ]choice applicants\b[^.]*\d|\d[^.]*\b(?:first|second|third)[- ]choice applicants\b/i;
export const APPLICANT_NOTE = 'The agency prints no draw percent for this group. What its report does print is part of HuntPlan Pro.';
/** The free copy of a hunt's odds records: Pro keeps the note as the agency's report gives it. */
export function freeOddsNotes(h) {
  const free = (list) => list.map((o) => (o && APPLICANT_NOTE_RE.test(String(o.no_odds_reason || '')) ? { ...o, no_odds_reason: APPLICANT_NOTE } : o));
  const out = { ...h };
  if (Array.isArray(h.odds)) out.odds = free(h.odds);
  if (h.wholeHunt && Array.isArray(h.wholeHunt.odds)) out.wholeHunt = { ...h.wholeHunt, odds: free(h.wholeHunt.odds) };
  return out;
}

const DRAW_RESULT_RE = /^drawing_statistics/i;
/** Draw records without their results (Idaho Super Hunt `drawing_statistics`: entries and tags drawn), and those results. */
export function splitDrawResults(draws) {
  const results = {};
  // A note that only points at the withheld field tells a reader nothing.
  const pointer = (n) => typeof n === 'string' && (/\(drawing_statistics\)/.test(n) || COUNT_NOTE_RE.test(n));
  const free = (draws || []).map((x) => {
    if (!x || typeof x !== 'object') return x;
    const d = Array.isArray(x.notes) && x.notes.some(pointer) ? { ...x, notes: x.notes.filter((n) => !pointer(n)) } : x;
    const keep = Object.entries(d).filter(([k]) => !DRAW_RESULT_RE.test(k));
    if (keep.length === Object.keys(d).length) return d;
    results[d.draw_id] = Object.fromEntries(Object.entries(d).filter(([k]) => DRAW_RESULT_RE.test(k)));
    return Object.fromEntries(keep);
  });
  return { draws: free, results };
}

/** Working notes for the people building the data (never for readers): who has to decide or download what,
 * the work session, refused hosts, scripts and internal files. */
export const INTERNAL_NOTE_RE = new RegExp(
  [
    String.raw`\bJoe(?:'s|’s)?\s+(?:to|should|would|saves?|decides?|must|needs?|will|can|has)\b`,
    String.raw`\bJoe(?:'s|’s)\s+(?:decision|note|call|choice)\b`,
    String.raw`\bJoe:`,
    String.raw`\b(?:for|until|ask|by)\s+Joe\b`,
    String.raw`\bin this work session\b|\bthis (?:work )?session\b`,
    String.raw`\b(?:host|site|server)\s+(?:is|was)\s+refused\b|\bautomated requests\b`,
    String.raw`\b(?:save|saved|saving|download|downloaded|downloading)\b[^.;]{0,40}\bby hand\b`,
    String.raw`\bTODO\b|\bFIXME\b`,
    String.raw`[\w/-]+\.py\b|\bscripts/`,
    String.raw`\b(?:STATUS|DRAW_SYSTEMS|APP_FORMAT|PLANNER_FORMAT|RULES_SHEET)\.md\b`,
    String.raw`\bapp/[a-z_]+\.json\b`,
  ].join('|'),
);

/** Keys that hold only the project's own record of a decision or an audit, never the agency's data. */
const INTERNAL_KEY_RE = /^(?:joe_decision\w*|audit_item|decision_file|decided_by|review_flags|price_basis|\w*_differ_decision)$/;
/** The agency's words for a tag count that isn't one number: "Unlimited", "UNL", "up to 25". Other quota text (Montana's lion harvest limits) isn't a tag count. */
export const TAGS_IN_WORDS = /^\s*(?:unlimited|unl|up to \d[\d,]*)\.?\s*$/i;
/** Our own decision marks inside a sentence that stays: "…, as Joe decided (J-13)", "(Joe J-11, 2026-12-24)". */
const DECISION_MARKS = [[/,? as Joe decided(?: \(J-\d+\))?/g, ''], [/\s*\((?:J-\d+ \()?Joe(?:'s|’s)?(?: rule)? ?J?-?\d*[^()]*\)?\)/g, ''], [/,? read live (\d{4}-\d{2}-\d{2}) for decision J-\d+ \([^()]*\)/g, ', read $1'], [/\s*\bfor decision J-\d+(?: \([^()]*\))?/g, '']];
export const dropDecisions = (s) => (/\bJoe\b|decision J-\d/.test(s) ? DECISION_MARKS.reduce((t, [re, to]) => t.replace(re, to), s) : s);

/** A source title without a working note in its last clause ("License Fee List (WGFD web page), read again … for
 * Joe's decision …" → "License Fee List (WGFD web page)"). */
export const cleanTitle = (raw) => {
  const t = typeof raw === 'string' ? dropDecisions(raw) : raw;
  return typeof t === 'string' && INTERNAL_NOTE_RE.test(t) ? splitTop(t, /^[,;]\s+/).filter((_, i) => i % 2 === 0).filter((c) => !INTERNAL_NOTE_RE.test(c)).join(', ') || null : t;
};

/** Data field names in reader-facing text ("see point_systems", "(closed_to_nonresidents; extra.null_reason …)"):
 * the parenthesis or "see …" clause that names one is taken out; a sentence that needs it to make sense stays. */
export const FIELD_NAME_RE =
  /\b(?:closed_to_nonresidents|null_reason|no_odds_reason|point_systems|tags_null_reason|draw_ids)\b|\bextra\.[a-z_]+|`[a-z_][a-z0-9_.]*`|(?<![\w/])data\/[\w.-]+\.json\b/;

/** A sentence that only points the reader at a data field ("see extra.otc …", "Prices are in extra.otc.prices"). */
const POINTER_RE = new RegExp(String.raw`^\W*see\b|\bsee\s+(?:the\s+\w+[’']?\s+)?(?:${FIELD_NAME_RE.source})|\b(?:is|are|kept|listed|given)\s+in\s+(?:${FIELD_NAME_RE.source})`, 'i');

const NOTE_OR_FIELD_RE = new RegExp(`${INTERNAL_NOTE_RE.source}|${FIELD_NAME_RE.source}`);

/** Keys whose values are references, ids, file names or formats (never prose): left as they are. */
const PLUMBING_KEY_RE =
  /^(?:_.*|file|files|data_file|from|url|urls|href|id|ids|code|codes|recordId|record_id|joinKey|join_key|.*_ids?|.*_refs?|ref|refs|from_files|generated_by|format|slug|st|state|species|units|anchor)$/;

/** Keys that hold one quoted agency line: withheld whole (the parent gets `paid_line_withheld: true`). */
const LINE_KEY_RE = /^(?:line|quote|lines|quotes|.*_line|.*_lines|.*_row|.*_rows)$/;

// Paid record fields that are figures (applicants, drawn, odds, success, harvest …), not tag counts, quotas,
// years or page numbers.
const FIGURE_KEY_RE = /applic|apps|drawn|drew|odds|success|harvest|hunters|awarded|issued|satisfaction|days|average_points|^(?:first|second|third|fourth|1st|2nd|3rd|4th)$|choice|random|preference_point_drawing|pass$/i;
const NOT_FIGURE_KEY_RE = /year|page|quota|available|authorized|(?:^|_| )tags?(?:_| |$)(?!(?:drawn|issued|awarded))|permits(?!_issued)|^point_level|row$|area|measured|pct_of_unit|records|blocks_read|tables_read|ticket|_reason|label|note/i;

const NUM_RE = /(?<![\p{L}\d.,])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|(?<![\p{L}\d.,])\d+(?:\.\d+)?(?![\p{L}\d])/gu;

/** The number tokens of a text as printed ("1,515", "100.00", "70", "12" in "70/12"; "TC505" and "1st" are not). */
export const numberTokens = (s) => String(s).match(NUM_RE) || [];
const tokenValue = (t) => Number(t.replace(/,/g, ''));
/** Whitespace-normalised text, the form lines are compared in. */
export const normText = (s) => String(s).replace(/\s+/g, ' ').trim();

const isFigureKey = (k) => typeof k === 'string' && FIGURE_KEY_RE.test(k) && !NOT_FIGURE_KEY_RE.test(k);

/** The paid figures of one paid record (numbers under figure keys, at any depth). */
function figureValues(record) {
  const out = new Set();
  const walk = (v, key, fig) => {
    if (typeof v === 'number') { if (fig) out.add(v); return; }
    if (typeof v === 'string') { if (fig) for (const t of numberTokens(v)) out.add(tokenValue(t)); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, key, fig); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k, isFigureKey(k) || (fig && /^\d+$/.test(k)));
  };
  walk(record, null, false);
  return out;
}

/** Quoted lines inside one paid record (`line` / `quote` / source_lines strings). */
function recordLines(record, add) {
  const walk = (v, key) => {
    if (typeof v === 'string') { if (key === 'line' || key === 'quote') add(v); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, key); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(record, null);
}

/** The ordered paid figures of one paid `extra` value ("70/12" → [70, 12]; a Digest row → its figure cells). */
function extraTuple(key, v) {
  if (typeof v === 'string' || typeof v === 'number') return isFigureKey(key) ? numberTokens(v).map(tokenValue) : [];
  const out = [];
  const walk = (x, k, fig) => {
    if (typeof x === 'number' || typeof x === 'string') { if (fig) out.push(...numberTokens(x).map(tokenValue)); return; }
    if (Array.isArray(x)) { for (const y of x) walk(y, k, fig); return; }
    if (x && typeof x === 'object') for (const [kk, y] of Object.entries(x)) if (!/as_printed|heading/i.test(kk)) walk(y, kk, isFigureKey(kk));
  };
  walk(v, key, isFigureKey(key));
  return out;
}

/**
 * Search set for one state's paid figures in public text, from its paid data (PaidHunt records keyed by code,
 * and the state's paid lists): { lines: Set<normText>, byPair: Map<"tok tok", line[]>, tuplesByRef:
 * Map<hunts.json _ref, number[][]>, size }. A paid line is a quoted line of a paid record that prints at least two
 * of that record's paid figures (an odds record's hunt listing line, which prints none, stays public).
 * `publicRows`: the hunts' own listing rows (public hunt lines' `source.line`, see huntListingRows); a paid record
 * that cites one does not make it paid (paid columns in listing rows are found by tuples and PAID_TEXT_RE).
 */
export function paidTextIndex(paidHunts = {}, statePaid = {}, { publicRows = null } = {}) {
  const lines = new Set();
  const byPair = new Map();
  const tuplesByRef = new Map();
  const addLine = (s) => {
    const n = normText(s);
    if (n.length < 6 || lines.has(n) || (publicRows && publicRows.has(n))) return;
    const t = numberTokens(n);
    if (t.length < 2) return;
    lines.add(n);
    const k = `${t[0]} ${t[1]}`;
    if (!byPair.has(k)) byPair.set(k, []);
    byPair.get(k).push(n);
  };
  const addRecord = (rec) => {
    if (!rec || typeof rec !== 'object') return;
    const figs = figureValues(rec);
    if (!figs.size) return;
    recordLines(rec, (s) => {
      let hits = 0;
      for (const t of numberTokens(s)) if (figs.has(tokenValue(t)) && ++hits >= 2) break;
      if (hits >= 2) addLine(s);
    });
  };
  for (const h of Object.values(paidHunts || {})) {
    if (!h) continue;
    for (const o of h.odds || []) addRecord(o);
    for (const y of h.history || []) addRecord(y);
    if (h.features) addRecord(h.features);
    for (const le of h.linesExtra || []) {
      if (!le || !le.extra) continue;
      addRecord(le.extra);
      const tuples = [];
      for (const [k, v] of Object.entries(le.extra)) {
        const t = extraTuple(k, v);
        if (t.length >= 2 && !tuples.some((x) => x.join() === t.join())) tuples.push(t);
      }
      if (tuples.length && le._ref) tuplesByRef.set(le._ref, [...(tuplesByRef.get(le._ref) || []), ...tuples]);
    }
  }
  for (const v of Object.values(statePaid || {})) if (Array.isArray(v)) for (const rec of v) addRecord(rec);
  return { lines, byPair, tuplesByRef, size: lines.size };
}

/** True when the normalised text is, or holds, one of the index's paid lines. */
export function holdsPaidLine(index, text) {
  if (!index || !index.size) return false;
  const n = normText(text);
  if (index.lines.has(n)) return true;
  const t = numberTokens(n);
  for (let i = 0; i + 1 < t.length; i++) {
    const c = index.byPair.get(`${t[i]} ${t[i + 1]}`);
    if (c) for (const l of c) if (n.includes(l)) return true;
  }
  return false;
}

// Dates and times are not counts ("Nov. 3-24" is no "3, 24"): taken out before numbers meet a tuple.
const DATES_RE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*\d{1,2}(?:\s*,?\s*\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{1,2}\/\d{1,2}\s*[-–]\s*\d{1,2}\/\d{1,2}|\d{1,2}:\d{2}/gi;

/** True when the text's numbers (dates left out) run through one of the tuples, in order and next to each other
 * (only spaces, "|", "/", ",", "<", "=" or "%" between them, as in a table row). */
export function holdsTuple(tuples, text) {
  if (!tuples || !tuples.length) return false;
  const t = String(text).replace(DATES_RE, ' ');
  const m = [...t.matchAll(NUM_RE)];
  const v = m.map((x) => tokenValue(x[0]));
  const joined = (i) => /^[\s|\/,;:<=%*-]*$/.test(t.slice(m[i].index + m[i][0].length, m[i + 1].index));
  for (const tu of tuples) {
    for (let i = 0; i + tu.length <= v.length; i++) {
      let ok = true;
      for (let j = 0; j < tu.length && ok; j++) ok = v[i + j] === tu[j] && (j === 0 || joined(i + j - 1));
      if (ok) return true;
    }
  }
  return false;
}

/** The agency listing rows of public hunt records (each hunt line's own `source.line`), normalised. */
export function huntListingRows(hunts) {
  const out = new Set();
  const add = (l) => { if (l && l.source && typeof l.source.line === 'string') out.add(normText(l.source.line)); };
  for (const h of hunts || []) {
    for (const l of h.lines || []) add(l);
    for (const y of h.otherYears || []) for (const l of y.lines || []) add(l);
  }
  return out;
}

/** The hunts.json `_ref`s of one public hunt record (website hunt lines, or a planner hunt's refs.hunts). */
export function huntRefs(h) {
  const out = new Set();
  for (const l of (h && h.lines) || []) if (l && l._ref) out.add(l._ref);
  for (const y of (h && h.otherYears) || []) for (const l of y.lines || []) if (l && l._ref) out.add(l._ref);
  for (const r of (h && h.refs && h.refs.hunts) || []) out.add(String(r).replace(/^[A-Z]{2}\//, ''));
  return [...out];
}

/** Keys of a public hunt record dropped whole when the state has a PAID_TEXT_RE (the quota-filled figures). */
const PAID_TEXT_KEY_RE = /quota_filled/i;
const PAID_TEXT_OBJECT_KEYS = new Set(['mark_source', 'agency_texts_disagree']);

const SEGMENT_SPLIT = /((?<=[.!?])\s+|\s*<br\s*\/?>\s*|\n+)/i;
const capitalise = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Split text at a separator regex, only outside brackets ((), []): → [piece, sep, piece, sep, …, piece]. */
function splitTop(text, sepRe) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') depth++;
    else if ((c === ')' || c === ']') && depth > 0) depth--;
    else if (depth === 0) {
      const m = sepRe.exec(text.slice(i));
      if (m && m.index === 0 && m[0].length) {
        out.push(text.slice(start, i), m[0]);
        i += m[0].length - 1;
        start = i + 1;
      }
    }
  }
  out.push(text.slice(start));
  return out;
}

/** The top-level bracket groups of a text: [{ start, end }] (end exclusive), nesting kept whole. */
function bracketGroups(text) {
  const out = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') { if (depth++ === 0) start = i; }
    else if (text[i] === ')' && depth > 0 && --depth === 0) out.push({ start, end: i + 1 });
  }
  return out;
}

const balanced = (t) => {
  let d = 0;
  for (const c of t) { if (c === '(') d++; else if (c === ')' && --d < 0) return false; }
  return d === 0;
};

/** A working note taken out of one sentence: the parts of its parentheses that name a field or hold a note (a
 * group with nothing else in it goes whole), then its clauses; null when nothing is left. Brackets are never cut
 * open: groups go whole or keep their own brackets, and clauses are split only outside brackets. A sentence whose
 * only problem is a field name it cannot do without is kept as it is. */
function dropInternal(seg) {
  let s = seg;
  for (const g of bracketGroups(seg).reverse()) {
    const inner = seg.slice(g.start + 1, g.end - 1);
    if (!NOTE_OR_FIELD_RE.test(inner)) continue;
    const parts = splitTop(inner, /^\s*;\s*/);
    const kept = parts.filter((x, i) => i % 2 === 0 && x.trim() && !NOTE_OR_FIELD_RE.test(x));
    let from = g.start;
    while (from > 0 && /\s/.test(s[from - 1])) from--;
    s = kept.length ? `${s.slice(0, g.start)}(${kept.join('; ')})${s.slice(g.end)}` : `${s.slice(0, from)}${s.slice(g.end)}`;
  }
  // "… in data/<file>.json" names HuntPlan's own data file: the phrase goes (not after "is" / "are").
  s = s.replace(/(\b(?!(?:is|are|was|were)\b)\w+)\s+(?:in|from)\s+data\/[\w.-]+\.json\b/g, '$1');
  // "… words in `who` and `age_rule`", "each quote in `sources` is …": the phrase that names the fields goes (not
  // after "is" / "are", where the sentence needs it: "the quotes are in the draw record's `requires`").
  s = s.replace(/(\b(?!(?:is|are|was|were)\b)\w+)\s+in\s+`[^`]+`(?:\s*(?:,|and|or)\s*`[^`]+`)*/g, '$1');
  if (!NOTE_OR_FIELD_RE.test(s)) return s;
  const t = s.trim();
  const end = /[.!?]$/.test(t) ? t.slice(-1) : '';
  // Clauses: "; " and ", so " split; a ", see <field>" tail goes with the few words it points from
  // ("…; bighorn sheep, see point_systems" is dropped whole); the sentence's first clause or a longer statement
  // before it stays ("Over the counter, see extra.otc" → "Over the counter.").
  const clauses = splitTop(t.replace(/[.!?]$/, ''), /^(?:\s*;\s*|,\s+so\s+)/).filter((_, i) => i % 2 === 0).flatMap((c, n) => {
    const p = splitTop(c, /^[,:]\s+(?=see\b)/);
    if (p.length < 3) return [c];
    const head = p[0];
    const rest = p.filter((_, i) => i % 2 === 0).slice(1);
    if (!rest.some((x) => NOTE_OR_FIELD_RE.test(x))) return [c];
    const words = head.trim().split(/\s+/).length;
    // (after a colon the head must be a statement of its own: "Category list as printed: see …" goes whole)
    return /^:/.test(p[1]) ? (words >= 8 ? [head, ...rest] : [c]) : n === 0 || words >= 4 ? [head, ...rest] : [c];
  }).map((c) => {
    // A clause whose field name sits in its last comma phrases (", each with this draw_id in `draws`") keeps
    // the statement before them.
    if (!NOTE_OR_FIELD_RE.test(c)) return c;
    const p = splitTop(c, /^,\s+/).filter((_, i) => i % 2 === 0);
    while (p.length > 1 && NOTE_OR_FIELD_RE.test(p[p.length - 1]) && /^(?:each|which|see|where|listed|kept|with)\b/i.test(p[p.length - 1].trim())) p.pop();
    const head = p.join(', ');
    return !NOTE_OR_FIELD_RE.test(head) && head.trim().split(/\s+/).length >= 4 ? head : c;
  });
  const kept = clauses.filter((c) => !NOTE_OR_FIELD_RE.test(c));
  // A working note that introduces a list ("Pages Joe would have to save by hand: …; …") goes whole.
  if (INTERNAL_NOTE_RE.test(clauses[0]) && /:\s/.test(clauses[0])) return null;
  // A clause that leans on a dropped one ("…; they are not repeated here") goes with it.
  if (kept.length && kept[0] !== clauses[0] && /^\s*(?:they|it)\b/i.test(kept[0])) return null;
  if (!kept.length) return INTERNAL_NOTE_RE.test(s) || POINTER_RE.test(seg) ? null : s;
  const out = kept.join('; ') + (end || '.');
  if (!balanced(out) && balanced(seg)) return seg;
  return NOTE_OR_FIELD_RE.test(clauses[0]) ? capitalise(out) : out;
}

/**
 * A copy of a public value (a hunt record, a list of hunts, draws, regulations, glossary terms, planner notes)
 * with the paid figures and working notes taken out:
 *   - a quoted line (`line`, `quote`, `…_line`, `…_row`) that prints a paid figure is dropped and its object gets
 *     `paid_line_withheld: true` (pages then say why the line is not quoted; file and page stay);
 *   - other text loses the sentences that print one, and its object gets `paid_text_withheld: true`;
 *   - working notes lose the clause or sentence that holds the note (no marker);
 *   - with a state PAID_TEXT_RE, quota-filled keys and their mark / disagreement notes are dropped.
 * opts: { index (paidTextIndex), tuples (number[][]; or tuplesFor(record) → number[][] per hunt record),
 *   success (true: hunt prose, where SUCCESS_TEXT_RE applies), stats ({ lines, texts, notes } counters),
 *   onWithhold(kind, text) (called for each line, sentence or note taken out) }.
 */
export function withholdPaidText(slug, value, opts = {}) {
  const re = PAID_TEXT_RE[slug] || null;
  const { index = null, success = false, stats = null } = opts;
  // onWithhold(kind, text, at): at = { path, ref (nearest `_ref`), source (nearest file / page / url) }.
  const count = (k, text, at) => {
    if (stats) stats[k] = (stats[k] || 0) + 1;
    if (opts.onWithhold) opts.onWithhold(k, text, at);
  };
  let tuples = opts.tuples || null;
  const lineIsPaid = (s) => (re && re.test(s)) || holdsPaidLine(index, s) || holdsTuple(tuples, s);
  const segIsPaid = (s) => (re && re.test(s)) || holdsPaidLine(index, s) || (success && SUCCESS_TEXT_RE.test(s));
  // → { text, paid } (text null when nothing is left)
  const cleanText = (raw, at, sink = null) => {
    const s = dropDecisions(raw);
    if (!((re && re.test(s)) || SUCCESS_TEXT_RE.test(s) || NOTE_OR_FIELD_RE.test(s) || (index && index.size && numberTokens(s).length >= 2))) return { text: s, paid: false };
    const parts = s.split(SEGMENT_SPLIT);
    let paid = false;
    let changed = false;
    const kept = [];
    for (let i = 0; i < parts.length; i += 2) {
      let seg = parts[i];
      const sep = parts[i + 1] || '';
      if (seg.trim() && segIsPaid(seg)) { paid = true; changed = true; count('texts', seg.trim(), at()); if (sink) sink.push(seg.trim()); continue; }
      if (seg.trim() && NOTE_OR_FIELD_RE.test(seg)) {
        const d = dropInternal(seg);
        if (d !== seg) {
          changed = true;
          count('notes', seg, at());
          if (d === null) continue;
          seg = d;
        }
      }
      kept.push(seg, sep);
    }
    if (!changed) return { text: s, paid: false };
    const text = kept.join('').replace(/\s*<br\s*\/?>\s*$/i, '').trim();
    return { text: text || null, paid };
  };
  // Where a withheld value sat: its path, the nearest record `_ref` and the nearest source (file, page, url).
  const where = (path, anc) => () => {
    let ref = null;
    let source = null;
    for (let i = anc.length - 1; i >= 0 && (!ref || !source); i--) {
      const o = anc[i];
      if (!ref && typeof o._ref === 'string') ref = o._ref;
      // (a regulation, glossary term or draw names itself by its id, term or draw_id)
      if (!ref) for (const k of ['id', 'draw_id', 'term']) if (typeof o[k] === 'string' && !anc.slice(0, i).some((x) => x && typeof x === 'object' && !Array.isArray(x) && (x.code || x.record_id))) { ref = `${k}:${o[k]}`; break; }
      if (!source) {
        const c = typeof o.file === 'string' || typeof o.url === 'string' ? o : o.source && typeof o.source === 'object' && (o.source.file || o.source.url) ? o.source : null;
        if (c) source = Object.fromEntries(['file', 'page', 'url', 'sheet', 'table', 'section'].filter((k) => c[k] != null && typeof c[k] !== 'object').map((k) => [k, c[k]]));
      }
    }
    return { path, ref, source };
  };
  const walk = (v, key, path, anc) => {
    if (Array.isArray(v)) {
      const out = [];
      v.forEach((x, i) => {
        const p = `${path}[${i}]`;
        if (typeof x === 'string') {
          if (PLUMBING_KEY_RE.test(key || '')) { out.push(x); return; }
          if (LINE_KEY_RE.test(key || '') && lineIsPaid(x)) { count('lines', x, where(p, anc)()); return; }
          const r = cleanText(x, where(p, anc));
          if (r.text !== null) out.push(r.text);
          return;
        }
        out.push(walk(x, key, p, anc));
      });
      return out;
    }
    if (!v || typeof v !== 'object') return v;
    // A hunt record (website or planner) brings its own paid tuples.
    const swap = !!(opts.tuplesFor && (v.code || v.record_id) && (v.lines || v.refs));
    const saved = tuples;
    if (swap) tuples = opts.tuplesFor(v);
    const out = {};
    const a = [...anc, v];
    const mine = []; // the texts withheld from this object's own string keys
    for (const [k, x] of Object.entries(v)) {
      const p = path ? `${path}.${k}` : k;
      if (INTERNAL_KEY_RE.test(k) || (k === 'decision' && /^Joe\b/.test(String(x)))) { count('notes', JSON.stringify(x), where(p, a)()); continue; }
      if (re && PAID_TEXT_KEY_RE.test(k)) { count('fields', x, where(p, a)()); continue; }
      if (re && PAID_TEXT_OBJECT_KEYS.has(k) && x && typeof x === 'object' && (re.test(JSON.stringify(x)) || /♦/.test(JSON.stringify(x)))) { count('fields', x, where(p, [...a, x])()); continue; }
      if (typeof x === 'string') {
        if (PLUMBING_KEY_RE.test(k)) { out[k] = x; continue; }
        if (LINE_KEY_RE.test(k) && lineIsPaid(x)) { out.paid_line_withheld = true; count('lines', x, where(p, a)()); mine.push(x); continue; }
        const r = cleanText(x, where(p, a), mine);
        if (r.paid && !/reason$/.test(k)) out.paid_text_withheld = true; // (a reason just loses the sentence)
        if (r.text !== null) out[k] = r.text;
        continue;
      }
      out[k] = walk(x, k, p, a);
    }
    // notInPro(texts): true when Pro does not show these withheld texts (pages then say so instead of "part of Pro").
    if (opts.notInPro && mine.length && (out.paid_line_withheld || out.paid_text_withheld) && opts.notInPro(mine)) out.paid_not_in_pro = true;
    if (swap) tuples = saved;
    return out;
  };
  return walk(value, null, '', []);
}

/** One public line's paid status where only the state is known (the Function's last check before quoting). */
export const lineHasPaidText = (slug, text) => !!(PAID_TEXT_RE[slug] && PAID_TEXT_RE[slug].test(String(text)));

// ---------------------------------------------------------------------------
// Withheld text kept for Pro
//
// Every line, sentence or field withholdPaidText takes out of a public record (working notes aside) is kept,
// verbatim and with where it came from, in the paid data: a hunt's items on its PaidHunt `withheld` list (shown
// in the Pro section of the hunt page by public/js/western-hunt.js), other records' items (regulations, glossary,
// draws, planner notes) on the state's paid `withheld` list. Items Pro already shows (an odds record's agency
// lines, the harvest source line) are not repeated.

/** The agency texts the Pro section of a hunt page shows from one PaidHunt (odds source lines, harvest source),
 * normalised. */
export function proShownTexts(paidHunt, out = new Set()) {
  const add = (s) => { if (s && typeof s === 'object') for (const k of ['line', 'total_line', 'quote']) if (typeof s[k] === 'string') out.add(normText(s[k])); };
  for (const o of (paidHunt && paidHunt.odds) || []) for (const s of o.source_lines || []) add(s);
  const f = paidHunt && paidHunt.features;
  if (f && f.harvest && typeof f.harvest === 'object') add(f.harvest.source);
  for (const w of (paidHunt && paidHunt.withheld) || []) for (const t of withheldTexts(w)) out.add(t);
  return out;
}

/** The normalised texts of one withheld item (its text, or every string of a withheld field's value). */
export function withheldTexts(item) {
  const out = [];
  const walk = (v) => {
    if (typeof v === 'string') { if (v.trim()) out.push(normText(v)); }
    else if (typeof v === 'number') out.push(String(v));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk(item && 'text' in item ? item.text : item && item.value);
  return out;
}

const WITHHELD_KIND = { lines: 'line', texts: 'sentence', fields: 'field' };

/** A collector for withholdPaidText's onWithhold: → { onWithhold, items }. Items with the same kind and text are
 * kept once, with every path they were taken from. Working notes are not kept (they are not agency text). */
export function withheldCollector(extra = {}) {
  const items = [];
  const seen = new Map();
  const onWithhold = (kind, value, at = {}) => {
    const k = WITHHELD_KIND[kind];
    if (!k) return;
    const key = `${k}\u0000${typeof value === 'string' ? normText(value) : JSON.stringify(value)}`;
    const prev = seen.get(key);
    if (prev) { if (at.path && !prev.paths.includes(at.path)) prev.paths.push(at.path); return; }
    const item = { kind: k, ...extra, paths: at.path ? [at.path] : [], ref: at.ref ?? null, source: at.source ?? null, ...(k === 'field' ? { value } : { text: value }) };
    seen.set(key, item);
    items.push(item);
  };
  return { onWithhold, items };
}

/** The withheld items of one hunt that its paid record does not already show in Pro. */
export function withheldForPro(items, paidHunt) {
  const shown = proShownTexts({ ...paidHunt, withheld: [] });
  const list = (items || []).filter((w) => w.kind === 'field' || !shown.has(normText(w.text)));
  // A text held whole inside a longer withheld text of the same hunt ("This hunt usually has 100% success …" in
  // "Biologist Notes: This hunt usually has 100% success …") is shown once, in the longer one, with both paths.
  const copy = list.map((w) => ({ ...w, paths: [...w.paths] }));
  return copy.filter((w) => {
    if (w.kind === 'field') return true;
    const n = normText(w.text);
    const outer = copy.find((o) => o !== w && o.kind !== 'field' && normText(o.text) !== n && normText(o.text).includes(n));
    if (outer) { for (const p of w.paths) if (!outer.paths.includes(p)) outer.paths.push(p); return false; }
    return true;
  });
}

/** Addresses the records print beside the file name, for pages kept outside the source record: { file: { url, read } }. */
export function citedUrls(value, out = {}) {
  if (!value || typeof value !== 'object') return out;
  if (!Array.isArray(value) && typeof value.file === 'string' && /^https?:\/\/\S+$/.test(String(value.url || ''))) out[value.file] ||= { url: value.url, read: value.date_read || null };
  for (const v of Object.values(value)) citedUrls(v, out);
  return out;
}
