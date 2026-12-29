// The Pro draw charts' figures (docs/ODDS-METHODS.md): turns what GET /api/w/hunt and GET /api/hunt return into one
// shape for every state. No DOM, no network: the tests read it in node (tests/odds-model.test.mjs).
//
// It moves the agency's figures and works out one thing only, drawn ÷ applicants, and only where the agency prints both
// counts and no percent of its own. It never adds pools or residencies together, never fills a missing count, and never
// joins a year the data has not matched to this hunt.
//
//   { groups: [Group], species, st }
//   Group { id, res: 'R'|'NR'|'both', pool, years: [Year newest first], reason, left: [{ year, reason }], match, bonus,
//           countWord ('applicants' | 'applications') }
//   Year  { year, applicants, tags, tagsFor, drawn, pct, source: 'agency'|'computed'|null, printed, low, lowPrinted,
//           lowAgency, levels: [Level], levelsBasis, projected, lines: [{ file, page, line, url }], notes: [text] }
//   Level { label, order, at | min, max, maxOut, applicants, drawn, pct, source, sub, first (drawn in the points round),
//           rest, few, projection }

import { FEW_APPLICANTS, printedRange } from './finder-core.js';
import { activeHunter } from './people.js';
import { licensePoints, splitLicensePoints } from './point-types.js';
import { levelLabel, levelOrder } from './huntpage-charts.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && !v.trim());
const r1 = (n) => Math.round(n * 10) / 10;
export const RES_LABEL = { R: 'Residents', NR: 'Nonresidents', both: 'Everyone together' };
const RES_OF = { R: 'R', NR: 'NR', combined: 'both', resident: 'R', nonresident: 'NR' };
const fileName = (f) => String(f).split('/').pop();
/** The agency's words without the notes the data loaders left for themselves. */
export function hunterWords(t) {
  if (blank(t)) return '';
  if (/draw results not yet saved/i.test(t)) return 'WDFW’s draw results are not loaded in HuntPlan yet.';
  return String(t).replace(/\s*\(Joe['’]s rule [^()]*\)/g, '').replace(/; the figures it does print are kept in extra\b/g, '').replace(/;\s*\(?Joe (?:to|can)\b[^.;)]*\)?/g, '').replace(/\s*\([^()]*\b(?:extra|data)[./][^()]*\)/g, '').replace(/^(over the counter): \1/i, '$1').replace(/\s*ADF&G: ''\./, '').trim();
}

/**
 * The result of one group: { pct, source }. The agency's own percent first, else drawn ÷ applicants. Nobody applied, a
 * missing count, or more drawn than first-choice applicants (some won on a later choice) give no percent.
 */
export function resultOf(applicants, drawn, published) {
  if (applicants === 0) return { pct: null, source: null };
  if (isNum(published)) return { pct: published, source: 'agency' };
  if (isNum(applicants) && applicants > 0 && isNum(drawn) && drawn <= applicants) return { pct: r1((drawn / applicants) * 100), source: 'computed' };
  return { pct: null, source: null };
}
export const isFew = (applicants) => isNum(applicants) && applicants > 0 && applicants < FEW_APPLICANTS;

/** One line of a by-point-level table. `raw` has the fields every state's records use. */
function level(raw) {
  const x = raw.extra || {};
  const w = x.weighted_points ?? raw.weighted_points; // the draw record and the history keep it in different places
  const printed = raw.point_level_printed ?? x.point_level_printed ?? x.point_group_printed;
  const r = { ...raw, extra: { ...x, point_level_printed: printed } };
  let point = raw.point_level;
  if (typeof point === 'string') { // California's history keeps the printed text: "7.5", "8>7"
    const p = printedRange(point);
    if (p && 'exact' in p) point = p.exact;
    else { r.extra.point_level_printed = point; point = null; }
  }
  r.point_level = point;
  const out = { label: isNum(w) ? `${point}+${w}` : levelLabel(r).replace(/\s*PP$/i, ''), order: levelOrder(r) };
  if (isNum(point)) { if (isNum(w) && w > 0) out.weighted = true; else out.at = point; } // "3+5" is not a number of points a hunter types
  else {
    const p = isNum(raw.point_level_min) || isNum(raw.point_level_max) ? { min: raw.point_level_min ?? -Infinity, max: raw.point_level_max ?? Infinity } : printedRange(printed);
    if (p && 'exact' in p) out.at = p.exact;
    else if (p) Object.assign(out, { min: p.min, max: p.max, maxOut: !!p.max_exclusive });
  }
  const applicants = isNum(raw.applicants) ? raw.applicants : null;
  const drawn = isNum(raw.drawn) ? raw.drawn : null;
  Object.assign(out, { applicants, drawn, ...resultOf(applicants, drawn, raw.odds_pct_published), few: isFew(applicants), sub: x.pool || raw.pool || null });
  const first = [x.bonus_round_permits, x.permits_issued_bonus_pass, raw.bonus_permits, raw.drawn_bonus_pass].find(isNum);
  if (x.lifetime_drawn > 0) out.lifetime = x.lifetime_drawn; // Utah: who drew here on a lifetime license, filled first
  if (isNum(first) && isNum(drawn) && first <= drawn) { out.first = first; out.rest = drawn - first; }
  return out;
}
const levels = (list) => (Array.isArray(list) ? list : []).map(level).sort((a, b) => a.order - b.order);

/** The line a hunter with these points is on: the exact level, else the narrowest printed range that holds it; or -1. */
export function levelAt(list, points) {
  if (!isNum(points)) return -1;
  const exact = list.findIndex((l) => l.at === points);
  if (exact >= 0) return exact;
  let best = -1;
  list.forEach((l, i) => {
    if ('at' in l || !('min' in l) || points < l.min || (l.maxOut ? points >= l.max : points > l.max)) return;
    if (best < 0 || l.max - l.min < list[best].max - list[best].min || (l.max - l.min === list[best].max - list[best].min && l.max < list[best].max)) best = i;
  });
  return best;
}

/* ------------------------------------------------------ western states -- */

/** The draw a record is, without the residency it is already filed under ("Nonresident Special Random" → "Special random"). */
export function poolName(o) {
  const x = o.extra || {};
  if (x.draw === 'leftover') return 'Leftover draw'; // Wyoming's leftover report names some lines only "Random"
  if (/^youth_/.test(x.applicant_group || '')) return o.pool ? `Youth, ${o.pool}` : 'Youth'; // Colorado hunts only youth can apply for
  const raw = String((!blank(o.pool) && o.pool) || (typeof o.drawing === 'string' && o.drawing) || (o.state === 'WY' && o.extra && o.extra.drawing) || '');
  const s = raw.split(' / ').pop().replace(/^AZGFD Draw Odds: first choice, .*$/i, '').replace(/, first choice$/i, '').replace(/^(?:non-?)?residents?\b\s*/i, '').trim().toLowerCase();
  return s.replace(/^./, (c) => c.toUpperCase());
}
const lineOf = (s, file = {}) => {
  if (!s) return null;
  if (typeof s === 'string') return { file: file.file ? fileName(file.file) : null, page: file.page ?? null, line: s };
  const line = s.line || s.total_line || s.totals_line || s.quote || s.hunt_line || null;
  return s.file || line ? { file: s.file ? fileName(s.file) : null, page: s.page ?? s.total_line_page ?? s.first_page ?? null, line, url: /^https:\/\//.test(s.url || '') ? s.url : null } : null;
};
const linesOf = (src) => (!src ? [] : [...(Array.isArray(src.files) ? src.files.map((s) => lineOf(s)) : []), lineOf(src)]).filter((l) => l && (l.line || l.url));

const COUNT_NOTES = {
  AK: 'ADF&G counts applications, not hunters. One person may send up to six for one species.',
  AZ: 'At each point level AZGFD counts first and second choices together, so the levels add up to more than the first-choice total.',
  WA: 'WDFW prints applications and does not define the count. It does not print who drew.',
};

function fromOdds(o, st) {
  const x = o.extra || {};
  const a = isNum(o.applicants_first_choice) ? o.applicants_first_choice : null;
  const d = isNum(o.tags_drawn_first_choice) ? o.tags_drawn_first_choice : null;
  const quota = !isNum(o.tags_available) && isNum(x.total_quota) ? x.total_quota : !isNum(o.tags_available) && isNum(x.hunt_licenses_total) ? x.hunt_licenses_total : null;
  const y = {
    year: o.odds_year, applicants: a, drawn: d, ...resultOf(a, d, o.odds_pct_published),
    printed: /^\s*<\s*\d/.test(String(x.odds_pct_published_text ?? '')) ? `${x.odds_pct_published_text}`.trim().replace(/(\d)$/, '$1%') : null,
    tags: isNum(o.tags_available) ? o.tags_available : quota,
    tagsFor: isNum(o.tags_available) ? (st === 'ID' ? 'residents and nonresidents together' : null) : quota !== null ? 'the whole hunt' : null,
    low: null, lowPrinted: null,
    lowAgency: isNum(o.lowest_point_level_drawn) ? String(o.lowest_point_level_drawn) : blank(o.lowest_point_level_drawn) ? null : String(o.lowest_point_level_drawn).trim(),
    lowWords: x.cpw_printed && x.cpw_printed.drawn_out_at ? `CPW’s “Drawn Out At” cell: ${x.cpw_printed.drawn_out_at}` : null,
    levels: levels(o.by_point_level), lines: (o.source_lines || []).map((s) => lineOf(s, x.source)).filter(Boolean), notes: [],
  };
  if (isNum(o.lowest_point_level_drawn)) y.low = o.lowest_point_level_drawn;
  else if (/^\d+$/.test(y.lowAgency || '')) y.low = Number(y.lowAgency);
  if (st === 'WY') wyomingNote(y);
  if (x.latest_applicants && isNum(x.latest_applicants.year)) y.notes.push(`${x.latest_applicants.year} applicants are printed too, but not who drew. Pick ${x.latest_applicants.year} to see them.`);
  return y;
}

/** WGFD's percent is the licenses left at a line ÷ applicants, so a party that went over the quota is not in it. */
function wyomingNote(y) {
  const off = y.levels.filter((l) => l.source === 'agency' && isNum(l.drawn) && l.applicants > 0 && Math.abs(l.pct - (l.drawn / l.applicants) * 100) > 0.51);
  if (off.length) y.notes.push(`At ${off.map((l) => `“${l.label}”`).join(', ')} WGFD issued more licenses than it had left on that line, so its printed percent is lower than issued ÷ applicants. HuntPlan shows WGFD’s percent.`);
}

function fromHistory(h, y, st) {
  const a = isNum(y.applicants) ? y.applicants : null;
  const d = isNum(y.drawn) ? y.drawn : null;
  const scope = [y.tags_scope, y.tags_meaning].find((t) => typeof t === 'string') || '';
  const out = {
    year: Number(y.year), applicants: a, drawn: d, ...resultOf(a, d, y.odds_pct_published),
    printed: /^\s*<\s*\d/.test(String(y.odds_pct_published_text ?? '')) ? `${y.odds_pct_published_text}`.trim().replace(/(\d)$/, '$1%') : null,
    tags: isNum(y.tags) ? y.tags : null,
    tagsFor: /whole hunt|whole license|all applicant groups/i.test(scope) ? 'the whole hunt' : /residents and nonresidents together/i.test(scope) ? 'residents and nonresidents together' : null,
    low: isNum(y.lowest_point_level_drawn) ? y.lowest_point_level_drawn : null,
    lowPrinted: isNum(y.lowest_point_level_drawn) || blank(y.lowest_point_level_drawn_printed) ? null : String(y.lowest_point_level_drawn_printed),
    lowAgency: null, lowWords: null, levels: levels(y.by_point_level), lines: linesOf(y.source), notes: [],
  };
  if (st === 'WY') wyomingNote(out);
  if (isNum(d) && isNum(a) && d > a) out.notes.push(`The agency prints ${d} drawn and ${a} first-choice applicants, so no percent is worked out.`);
  if (isNum(y.average_points)) out.notes.push(`WDFW prints ${y.average_points} as the average points. It does not say of whom.`);
  for (const k of ['season_change_note', 'renumbered_note']) if (!blank(y[k])) out.notes.push(y[k]);
  if (y.quota_documents_differ && y.quota_documents_differ.note) out.notes.push(hunterWords(y.quota_documents_differ.note.replace(/\s*\([^()]*\)/g, '')));
  if (y.hunt_number_that_year && String(y.hunt_number_that_year) !== String(h.hunt_id)) out.notes.push(`This hunt was number ${y.hunt_number_that_year} in ${y.year} (the agency’s own crosswalk).`);
  return out;
}

/** Year records for one group: the newest drawing's own record first, with what the history adds to it. */
function joinYears(rec, hist) {
  const by = new Map(hist.map((y) => [y.year, y]));
  if (rec) {
    const h = by.get(rec.year);
    by.set(rec.year, h ? { ...rec, low: h.low ?? rec.low, lowPrinted: h.lowPrinted, tags: rec.tags ?? h.tags, tagsFor: isNum(rec.tags) ? rec.tagsFor : h.tagsFor, levels: rec.levels.length ? rec.levels : h.levels, notes: [...rec.notes, ...h.notes.filter((n) => !rec.notes.includes(n))] } : rec);
  }
  return [...by.values()].filter((y) => isNum(y.year)).sort((a, b) => b.year - a.year);
}

const BONUS = { MT: true, NV: true, AZ: true };
const isBonus = (st, o) => {
  const t = String((o && o.extra && (o.extra.point_type || o.extra.point_kind)) || '');
  return /^bonus/i.test(t) ? true : /^preference/i.test(t) ? false : !!BONUS[st];
};

/** Years the data has but could not match to this hunt. */
function leftOut(h) {
  return [
    ...(h.not_matched_years || []), ...(h.years_not_joined || []),
    ...[].concat(h.no_figure_for_year || []).map((x) => ({ year: x.year, reason: x.why })),
    ...[].concat(h.figures_year_unclear || []).map((x) => ({ year: null, reason: x.why })),
  ].filter((x) => x && !blank(x.reason)).map((x) => ({ year: x.year ?? null, reason: hunterWords(x.reason) }));
}

/** A western hunt from GET /api/w/hunt (`hunt` = PaidHunt). */
export function westernModel(hunt, { code = '' } = {}) {
  const odds = Array.isArray(hunt && hunt.odds) ? hunt.odds : [];
  const history = Array.isArray(hunt && hunt.history) ? hunt.history : [];
  const st = (odds[0] && odds[0].state) || '';
  const word = st === 'AK' || st === 'WA' ? 'applications' : 'applicants';
  const groups = [];
  const used = new Set();
  const add = (g) => {
    const id = `${g.res}~${g.pool.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    let k = id;
    for (let n = 2; groups.some((x) => x.id === k); n++) k = `${id}-${n}`;
    groups.push({ reason: '', left: [], match: '', bonus: false, countWord: word, countNote: COUNT_NOTES[st] || '', code, st, ...g, id: k });
  };
  const holds = (o) => isNum(o.odds_year) && ([o.applicants_first_choice, o.tags_drawn_first_choice, o.odds_pct_published].some(isNum) || (o.by_point_level || []).length > 0 || /^\s*<\s*\d/.test(String((o.extra || {}).odds_pct_published_text ?? '')));
  // One group per residency and drawing; the same record under two hunt years (Alaska) counts once.
  const byGroup = new Map();
  for (const o of odds) {
    const res = RES_OF[o.residency] || 'both';
    const k = `${res}|${poolName(o)}`;
    if (!byGroup.has(k)) byGroup.set(k, { res, pool: poolName(o), recs: [], why: [] });
    const g = byGroup.get(k);
    if (holds(o)) g.recs.push(o);
    if (!blank(o.no_odds_reason)) g.why.push(hunterWords(o.no_odds_reason));
  }
  const list = [...byGroup.values()];
  // A nameless reason (a year with no drawing) belongs to the group of that residency that has figures.
  for (const g of list) if (!g.recs.length && !g.pool) { const to = list.find((x) => x !== g && x.res === g.res && x.recs.length); if (to) { to.why.push(...g.why); g.gone = true; } }
  const histFor = (g) => {
    const same = history.filter((h) => !used.has(h) && RES_OF[h.residency] === g.res);
    const name = g.pool.toLowerCase();
    const hit = same.find((h) => poolName({ ...h, state: st }).toLowerCase() === name)
      || (st === 'WY' && !name ? same.find((h) => h.drawing === 'random') : null)
      || (same.length === 1 && !/secondary|leftover/.test(name) && list.filter((x) => !x.gone && x.res === g.res && !/secondary|leftover/i.test(x.pool)).length === 1 ? same[0] : null);
    if (hit) used.add(hit);
    return hit || null;
  };
  for (const g of list.filter((x) => !x.gone)) {
    const h = histFor(g);
    const recs = new Map(g.recs.map((o) => [o.odds_year, o]));
    const newest = [...recs.keys()].sort((a, b) => b - a);
    const hist = h ? (h.years || []).map((y) => fromHistory(h, y, st)) : [];
    const rec = newest.length ? fromOdds(recs.get(newest[0]), st) : null;
    const other = rec && hist.find((y) => y.year === rec.year && y.applicants !== null && rec.applicants !== null && y.applicants !== rec.applicants);
    // The same drawing must print the same count in both files. If not, they count different people: not joined.
    let years = joinYears(rec, other ? [] : hist);
    for (const y of newest.slice(1)) if (!years.some((z) => z.year === y)) years.push(fromOdds(recs.get(y), st));
    years = years.sort((a, b) => b.year - a.year);
    const o = g.recs[0];
    add({ res: g.res, pool: g.pool || (h ? poolName({ ...h, state: st }) : ''), years, reason: [...new Set(g.why)].filter(Boolean).join(' '), left: [...(h ? leftOut(h) : []), ...(other ? [{ year: null, reason: 'Earlier years are not shown: the agency’s history lines count a different group of hunters.' }] : [])], match: (h && h.match) || '', bonus: isBonus(st, o) });
    if (o) for (const e of extraGroups(o, st)) if (!groups.some((x) => x.res === e.res && x.pool === e.pool)) add({ ...e, bonus: isBonus(st, o) });
  }
  for (const h of history) if (!used.has(h)) {
    const years = (h.years || []).map((y) => fromHistory(h, y, st)).sort((a, b) => b.year - a.year);
    if (years.length) add({ res: RES_OF[h.residency] || 'both', pool: poolName({ ...h, state: st }), years, left: leftOut(h), match: h.match || '', bonus: isBonus(st, null) });
  }
  return { st, species: (odds[0] && odds[0].species) || null, groups: order(groups) };
}

/** Pools an agency prints beside the main one: Colorado's youth and landowner columns, Montana's landowner share. */
function extraGroups(o, st) {
  const out = [];
  const x = o.extra || {};
  const main = fromOdds(o, st);
  const NAMES = { youth_res: ['R', 'Youth'], youth_nonres: ['NR', 'Youth'], lpp_unrestricted: ['both', 'Landowners (unrestricted)'], lpp_restricted: ['both', 'Landowners (restricted)'] };
  const year = (r, extra = {}) => {
    const a = isNum(r.applicants) ? r.applicants : null;
    const d = isNum(r.drawn) ? r.drawn : null;
    return { year: main.year, applicants: a, drawn: d, ...resultOf(a, d, null), printed: null, tags: null, tagsFor: null, low: null, lowPrinted: null, lowAgency: null, lowWords: null, levels: [], lines: main.lines, notes: [], ...extra };
  };
  for (const [k, g] of Object.entries(x.by_group || {})) {
    if (!NAMES[k] || !(g.applicants_first_choice > 0)) continue;
    const [res, pool] = NAMES[k];
    out.push({ res, pool, years: [year({ applicants: g.applicants_first_choice, drawn: g.tags_drawn_first_choice }, {
      tags: isNum(g.quota_printed) ? g.quota_printed : null, levels: levels(g.by_point_level),
      lowAgency: isNum(g.lowest_point_level_drawn) ? String(g.lowest_point_level_drawn) : null, lowWords: g.cpw_printed && g.cpw_printed.drawn_out_at ? `CPW’s “Drawn Out At” cell: ${g.cpw_printed.drawn_out_at}` : null,
    })] });
  }
  const l = x.landowner_first_choice;
  if (l && l.applicants > 0) out.push({ res: RES_OF[o.residency] || 'both', pool: 'Landowners', years: [year(l, { tags: isNum(l.quota) ? l.quota : null, levels: levels(x.landowner_by_point_level), notes: [hunterWords(l.note)].filter(Boolean) })] });
  return out;
}

const RES_ORDER = ['R', 'NR', 'both'];
const order = (groups) => groups.map((g, i) => ({ g, i })).sort((a, b) => RES_ORDER.indexOf(a.g.res) - RES_ORDER.indexOf(b.g.res) || (b.g.years.length > 0) - (a.g.years.length > 0) || a.i - b.i).map((x) => x.g);

/* ---------------------------------------------------- Oregon and Idaho -- */

/** An Oregon or Idaho hunt from GET /api/hunt (`d` = the record's details, first-choice fields already in place). */
export function appModel(d, { st, year = null, source = null, countNote = '' } = {}) {
  const groups = [];
  const p = d.projected2027ByResidency || {};
  const trend = Array.isArray(d.historicDrawTrend) ? d.historicDrawTrend : [];
  const first = [...new Set(Object.keys(d).map((k) => (/^(?:resident|nonResident)?[Ff]irstChoiceDrawn(\d{4})$/.exec(k) || [])[1]).filter(Boolean).map(Number))];
  for (const [res, key, prefix, t] of [['R', 'Resident', 'residentFirstChoice', 'resident'], ['NR', 'Nonresident', 'nonResidentFirstChoice', 'nonresident'], ['both', 'All', 'firstChoice', 'total']]) {
    const by = new Map();
    const at = (y) => { if (!by.has(y)) by.set(y, { year: y, applicants: null, drawn: null, pct: null, source: null, printed: null, tags: null, tagsFor: null, low: null, lowPrinted: null, lowAgency: null, lowWords: null, target: null, levels: [], lines: [], notes: [] }); return by.get(y); };
    for (const r of trend) {
      if (!isNum(r[`${t}Apps`])) continue;
      const y = at(Number(r.year));
      Object.assign(y, { applicants: r[`${t}Apps`], drawn: isNum(r[`${t}Drawn`]) ? r[`${t}Drawn`] : null, tags: isNum(r.tags) ? r.tags : null, tagsFor: isNum(r.tags) ? 'the whole hunt' : null });
      if (res === 'R' && isNum(r.targetPoints)) y.target = r.targetPoints;
    }
    for (const n of first) {
      if (!isNum(d[`${prefix}Applicants${n}`])) continue;
      const y = at(n);
      y.applicants = d[`${prefix}Applicants${n}`];
      y.drawn = isNum(d[`${prefix}Drawn${n}`]) ? d[`${prefix}Drawn${n}`] : null;
      y.agencyPct = n === 2026 && d.drawOddsPrintedPct2026 && isNum(d.drawOddsPrintedPct2026[key]) ? d.drawOddsPrintedPct2026[key] : null;
      if (!isNum(y.tags) && isNum(d[`tagsAuthorized${n}`])) { y.tags = d[`tagsAuthorized${n}`]; y.tagsFor = 'the whole hunt'; }
    }
    const rows = p[key] && p[key].pointBased && Array.isArray(p[key].oddsByPoint2026) ? p[key].oddsByPoint2026 : [];
    if (rows.length) {
      const y = at(2026);
      const target = p[key].targetPointLevel;
      y.levels = rows.map((r) => {
        const l = level({ point_level: r.points, applicants: r.applicants, drawn: r.drawn });
        if (l.pct === null && isNum(r.oddsPct) && l.applicants > 0) Object.assign(l, { pct: r.oddsPct, source: 'computed', worked: true }); // ODFW prints the winners only as a total
        l.projection = (r.projected2027Range && r.projected2027Range.label) || null;
        l.target = !!target && target.actual2026OddsPct >= 85 && target.points === r.points;
        return l;
      }).sort((a, b) => a.order - b.order);
      const drew = y.levels.filter((l) => l.drawn > 0);
      if (drew.length && !y.levels.some((l) => l.order < drew[0].order && l.worked && l.pct > 0)) y.low = drew[0].at;
      const worked = rows.find((r) => typeof r.workedOut === 'string');
      if (worked) y.notes.push(worked.workedOut);
      if (y.applicants === null) { // the level rows are the drawing: their sums are its totals
        y.applicants = y.levels.reduce((n, l) => n + (l.applicants || 0), 0);
        y.drawn = y.levels.every((l) => isNum(l.drawn)) ? y.levels.reduce((n, l) => n + l.drawn, 0) : null;
        y.notes.push('The totals are the point levels added up by HuntPlan.');
      }
    }
    const years = [...by.values()].sort((a, b) => b.year - a.year);
    for (const y of years) {
      Object.assign(y, resultOf(y.applicants, y.drawn, y.agencyPct));
      if (source && y.year === (source.year ?? year)) y.lines = [source];
    }
    if (years.length) groups.push({ id: `${res}~`, res, pool: '', years, reason: '', left: [], match: '', bonus: false, countWord: 'applicants', countNote, code: '', st });
  }
  return { st, species: d.pointKey || d.species || null, groups };
}

/* ----------------------------------------------------- shared readings -- */

/** The group to open first: this residency's, else everyone's, else any with a figure. */
export function firstGroup(model, res) {
  const has = (g) => g.years.length > 0;
  return model.groups.find((g) => g.res === res && has(g)) || model.groups.find((g) => g.res === 'both' && has(g)) || model.groups.find(has) || model.groups[0] || null;
}

/**
 * The series of one group's year charts: { years (oldest first), applicants, tags, drawn, pct, low, target }, each a list
 * of { year, value }. A year without the figure has none, so a line breaks there.
 */
export function yearSeries(group) {
  const years = [...group.years].sort((a, b) => a.year - b.year);
  const pick = (k) => years.map((y) => ({ year: y.year, value: isNum(y[k]) ? y[k] : null }));
  // Tags printed for different groups of hunters in different years are not one line.
  const scopes = new Set(years.filter((y) => isNum(y.tags)).map((y) => y.tagsFor || ''));
  return { years: years.map((y) => y.year), applicants: pick('applicants'), tags: scopes.size > 1 ? [] : pick('tags'), drawn: pick('drawn'), pct: pick('pct'), low: pick('low'), target: pick('target') };
}
/** True when at least two years have a figure: the least a line needs. */
export const hasLine = (points) => points.filter((p) => isNum(p.value)).length > 1;

/**
 * The points a planner profile holds for a state and animal: a number only when it is the one possible answer. Where the
 * agency keeps points per license or category (point-types.js), only those of the hunt's own `license` answer.
 */
export function heldPoints(profile, st, matches, license = null) {
  const mine = ((activeHunter(profile) || {}).points || {})[st];
  const found = new Set();
  if (license) return licensePoints(st, mine, license);
  for (const [id, v] of Object.entries(splitLicensePoints(st, mine) || {})) {
    if (/\.TYPE$/.test(id)) continue; // some other category's
    if (isNum(v)) found.add(v);
    else for (const [sp, n] of Object.entries(v || {})) if (isNum(n) && matches(sp)) found.add(n);
  }
  return found.size === 1 ? [...found][0] : null;
}

/** One year of harvest: { year, rows: [{ label, hunters, taken, pct }] } from any state's features, or null. */
export function harvestRows(f) {
  if (!f || typeof f !== 'object') return null;
  const year = f.harvest_success_year ?? f.harvest_year ?? null;
  const row = (label, hunters, taken, pct) => ({ label, hunters: isNum(hunters) ? hunters : null, taken: isNum(taken) ? taken : null, pct: isNum(pct) && hunters !== 0 ? pct : null });
  if (Array.isArray(f.harvest_lines) && f.harvest_lines.length > 1) {
    const RES = { R: 'residents', NR: 'nonresidents' };
    return { year, rows: f.harvest_lines.map((l) => row([l.area, l.kind, RES[l.residency]].filter(Boolean).join(', '), l.hunters, l.taken, l.success_pct)) };
  }
  const h = f.harvest && !Array.isArray(f.harvest) ? f.harvest : null;
  if (h) return { year: h.year ?? year, rows: [row('This hunt', h.hunters, h.harvest, h.success_pct)] };
  const pct = f.harvest_success_published;
  const h25 = f.harvest_2025;
  if (h25) return { year: 2025, rows: [row('This hunt', h25.hunters ?? h25.hunters_afield, h25.harvest ?? h25.successful_hunters, pct ?? h25.success_pct)], word: isNum(h25.successful_hunters) ? 'Successful hunters' : null };
  const s = f.harvest_success_source;
  if (s && isNum(s.hunters)) return { year: s.year ?? year, rows: [row('This hunt', s.hunters, s.harvest, pct)] };
  if (Array.isArray(f.harvest_lines) && f.harvest_lines.length === 1) { const l = f.harvest_lines[0]; return { year, rows: [row('This hunt', l.hunters, l.taken, l.success_pct)] }; }
  return isNum(pct) ? { year, rows: [row('This hunt', null, null, pct)] } : null;
}
