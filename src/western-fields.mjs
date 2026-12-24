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
 * row: applicants, hunter success).
 */
export const PAID_EXTRA_RE = /hunter success|apps\b|apps_|quota filled|remaining_after|^digest_row_values$|^also_printed_in$/i;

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

/** The only keys of a Hunt Finder row (dist/data/w/<slug>/index.json hunts[]), all public. `youthOnly` and `open`
 * ({ R, NR }: true | false | null) follow the planner's youthCheck / openTo rules (src/finder-emit.mjs). */
export const HUNT_FINDER_FIELDS = Object.freeze([
  'code', 'hunt_id', 'name', 'species', 'weapon', 'units', 'season', 'tags', 'residency', 'closedNR', 'kind', 'kinds',
  'season_type', 'year', 'current', 'youthOnly', 'open', 'draws',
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

/** Data field names in reader-facing text ("see point_systems", "(closed_to_nonresidents; extra.null_reason …)"):
 * the parenthesis or "see …" clause that names one is taken out; a sentence that needs it to make sense stays. */
export const FIELD_NAME_RE =
  /\b(?:closed_to_nonresidents|null_reason|no_odds_reason|point_systems|tags_null_reason|draw_ids)\b|\bextra\.[a-z_]+/;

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

/** A working note taken out of one sentence: its parentheses, then its clauses; null when nothing is left. A
 * sentence whose only problem is a field name it cannot do without is kept as it is. */
function dropInternal(seg) {
  const s = seg.replace(/\s*\([^()]*\)/g, (m) => (NOTE_OR_FIELD_RE.test(m) ? '' : m));
  if (!NOTE_OR_FIELD_RE.test(s)) return s;
  const t = s.trim();
  const end = /[.!?]$/.test(t) ? t.slice(-1) : '';
  const clauses = t.replace(/[.!?]$/, '').split(/\s*;\s*|,\s+so\s+|,\s+(?=see\b)/);
  const kept = clauses.filter((c) => !NOTE_OR_FIELD_RE.test(c));
  if (!kept.length) return INTERNAL_NOTE_RE.test(s) ? null : seg;
  const out = kept.join('; ') + (end || '.');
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
  const count = (k, text) => {
    if (stats) stats[k] = (stats[k] || 0) + 1;
    if (opts.onWithhold) opts.onWithhold(k, text);
  };
  let tuples = opts.tuples || null;
  const lineIsPaid = (s) => (re && re.test(s)) || holdsPaidLine(index, s) || holdsTuple(tuples, s);
  const segIsPaid = (s) => (re && re.test(s)) || holdsPaidLine(index, s) || (success && SUCCESS_TEXT_RE.test(s));
  // → { text, paid } (text null when nothing is left)
  const cleanText = (s) => {
    if (!((re && re.test(s)) || SUCCESS_TEXT_RE.test(s) || NOTE_OR_FIELD_RE.test(s) || (index && index.size && numberTokens(s).length >= 2))) return { text: s, paid: false };
    const parts = s.split(SEGMENT_SPLIT);
    let paid = false;
    let changed = false;
    const kept = [];
    for (let i = 0; i < parts.length; i += 2) {
      let seg = parts[i];
      const sep = parts[i + 1] || '';
      if (seg.trim() && segIsPaid(seg)) { paid = true; changed = true; count('texts', seg); continue; }
      if (seg.trim() && NOTE_OR_FIELD_RE.test(seg)) {
        const d = dropInternal(seg);
        if (d !== seg) {
          changed = true;
          count('notes', seg);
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
  const walk = (v, key) => {
    if (Array.isArray(v)) {
      const out = [];
      for (const x of v) {
        if (typeof x === 'string') {
          if (PLUMBING_KEY_RE.test(key || '')) { out.push(x); continue; }
          if (LINE_KEY_RE.test(key || '') && lineIsPaid(x)) { count('lines', x); continue; }
          const r = cleanText(x);
          if (r.text !== null) out.push(r.text);
          continue;
        }
        out.push(walk(x, key));
      }
      return out;
    }
    if (!v || typeof v !== 'object') return v;
    // A hunt record (website or planner) brings its own paid tuples.
    const swap = !!(opts.tuplesFor && (v.code || v.record_id) && (v.lines || v.refs));
    const saved = tuples;
    if (swap) tuples = opts.tuplesFor(v);
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (re && PAID_TEXT_KEY_RE.test(k)) continue;
      if (re && PAID_TEXT_OBJECT_KEYS.has(k) && x && typeof x === 'object' && (re.test(JSON.stringify(x)) || /♦/.test(JSON.stringify(x)))) continue;
      if (typeof x === 'string') {
        if (PLUMBING_KEY_RE.test(k)) { out[k] = x; continue; }
        if (LINE_KEY_RE.test(k) && lineIsPaid(x)) { out.paid_line_withheld = true; count('lines', x); continue; }
        const r = cleanText(x);
        if (r.paid && !/reason$/.test(k)) out.paid_text_withheld = true; // (a reason just loses the sentence)
        if (r.text !== null) out[k] = r.text;
        continue;
      }
      out[k] = walk(x, k);
    }
    if (swap) tuples = saved;
    return out;
  };
  return walk(value, null);
}

/** One public line's paid status where only the state is known (the Function's last check before quoting). */
export const lineHasPaidText = (slug, text) => !!(PAID_TEXT_RE[slug] && PAID_TEXT_RE[slug].test(String(text)));
