// Copied from jemmons25/ORHUNTPLAN planner/models/common.js at 8ebf5471cc8b8530035abd038475a12dc4792f7d by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// What every draw model shares: reading the agency's published drawing table at a hunter's point level.
// No model simulates a drawing. A chance is the agency's printed percent, or drawn / applicants at that
// level worked out by HuntPlan (labelled); otherwise the model says what is missing.
import { computedLabel, notAForecast, pct1, RESIDENCY_WORDS } from '../labels.js';
import { toNumber } from '../normalize.js';

export const SPLIT_WORDS = {
  points_rank: 'in order of points (most points first)',
  random: 'at random',
  random_no_points: 'at random (points are not used)',
  random_all: 'at random to all applicants, whatever their points',
  random_regardless_of_points: 'at random to all applicants, whatever their points',
  random_all_unsuccessful: 'at random to everyone not drawn yet, whatever their points',
  random_min_5_points: 'at random to applicants with 5 or more points',
  random_weighted: 'at random, with more entries for more points',
  weighted_random: 'at random, with a better chance for more points',
  bonus_random: 'at random, with more entries for more points',
  bonus_draw: 'at random, with more entries for more points',
  random_weighted_by_points: 'at random, with one entry plus one more for each point',
  random_weighted_by_squared_points: 'at random, with your points squared to give more entries',
  max_points: 'to the applicants with the most points',
  score_rank: 'to the highest scores on the application',
  everyone_who_applies: 'to everyone who applies',
  first_come_or_unlimited: 'to anyone who asks, or first come, first served where the number is limited',
  first_come_first_served: 'first come, first served',
  lottery_order: 'in an order set by a random lottery',
  over_the_counter: 'to anyone who asks (no drawing)',
  youth_first_then_not_stated: 'to youth hunters first',
  youth_reserved: 'set aside for youth hunters',
  next_applicant_in_line: 'to the next applicant in line',
  lifetime_license_holders_first: 'to lifetime license holders first',
};

const isShare = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
/** A split's words. A code this file doesn't know is left out, never shown as a code; words pass through. */
const byWords = (by, own) => own || SPLIT_WORDS[by] || (/^random draw number/i.test(String(by || '')) ? 'at random: every application gets draw numbers, and the lowest numbers are picked first' : null) || (/\s/.test(String(by || '')) ? String(by) : null);

export function splitWords(system) {
  const split = system && Array.isArray(system.how_tags_are_split) ? system.how_tags_are_split : null;
  if (!split || !split.length) return null;
  const parts = split.map((s) => {
    // California elk, pronghorn and sheep: the split is printed by the number of tags, not as a percent.
    if (isShare(s.quota) && isShare(s.by_points) && isShare(s.random)) {
      const how = [Number(s.by_points) > 0 ? `${s.by_points} in order of points` : null, Number(s.random) > 0 ? `${s.random} at random` : null].filter(Boolean).join(' and ');
      return `with ${s.quota} tag${Number(s.quota) === 1 ? '' : 's'}: ${how}`;
    }
    const words = byWords(s.by, s.by_words); // by_words: who the share goes to, where the agency narrows it (Montana)
    if (!words) return null;
    const when = s.when ? ` (${s.when})` : '';
    if (!isShare(s.share_pct)) return `${words}${when}`;
    const from = s.quota ? `with ${s.quota} tags: ` : '';
    const left = s.rest && typeof s.rest === 'string' ? `, the rest ${byWords(s.rest) || s.rest}` : '';
    return `${from}${s.share_is_maximum || s.share_qualifier === 'up to' ? 'up to ' : ''}${s.share_pct}% ${words}${left}${when}`;
  }).filter(Boolean);
  // Arizona: only "a maximum of 20%" is a printed share; the rest is stated in words (rest_of_tags).
  const rest = system.rest_of_tags;
  const restWords = rest && (rest.words ? rest.words.replace(/^the rest\s*/i, '') : byWords(rest.by));
  if (restWords) parts.push(`the rest ${isShare(rest.share_pct) ? `(${rest.share_pct}%) ` : ''}${restWords}`);
  return parts.length ? parts.join('; ') : null;
}

export function systemQuote(system) {
  const s = system && Array.isArray(system.source) ? system.source.find((x) => x && x.quote) : null;
  return s ? { quote: s.quote, file: s.file, page: s.page ?? null } : null;
}

function num(t) {
  const x = String(t);
  return Number(x.startsWith('.') ? `0${x}` : x);
}

/** A printed point group such as "< 12", "2.2 – 3 PP", ".2 - .75 PP" or "10+" (agency text), as a range. */
export function printedRange(text) {
  const t = String(text || '').replace(/\s*(PP|BP|points?|pts?)\s*$/i, '').trim();
  let m = t.match(/^<\s*(\.?\d+(?:\.\d+)?)$/);
  if (m) return { min: -Infinity, max: num(m[1]), max_exclusive: true, printed: text };
  m = t.match(/^(?:<=|≤)\s*(\.?\d+(?:\.\d+)?)$/); // Wyoming's "<= 1": that level and every one below it
  if (m) return { min: 0, max: num(m[1]), printed: text };
  m = t.match(/^(\.?\d+(?:\.\d+)?)\s*[–-]\s*(\.?\d+(?:\.\d+)?)$/);
  if (m) return { min: num(m[1]), max: num(m[2]), printed: text };
  m = t.match(/^(\.?\d+(?:\.\d+)?)\s*(\+|or more)$/);
  if (m) return { min: num(m[1]), max: Infinity, printed: text };
  m = t.match(/^(\.?\d+(?:\.\d+)?)$/);
  if (m) return { exact: num(m[1]), printed: text };
  return null;
}

function printedOf(row) {
  return row.point_level_printed || (row.extra && (row.extra.point_level_printed || row.extra.point_group_printed)) || null;
}

/**
 * Colorado's moose, sheep and goat tables print two columns, preference points and weighted points ("3 7"). A hunter
 * earns the 3 first and then one weighted point a year, so a hunter's level is the two together (10).
 */
const weightedPoints = (row) => (row && row.extra ? toNumber(row.extra.weighted_points) : null);
const hasWeighted = (rows) => (rows || []).some((r) => weightedPoints(r));

function levelOf(row) {
  const n = toNumber(row.point_level);
  if (n !== null) return { exact: n + (weightedPoints(row) || 0) };
  const a = toNumber(row.point_level_min);
  const b = toNumber(row.point_level_max);
  if (a !== null || b !== null) return { min: a ?? -Infinity, max: b ?? Infinity, printed: printedOf(row) };
  const pr = printedOf(row);
  return pr ? printedRange(pr) : null;
}

function inRange(l, p) {
  if ('exact' in l) return l.exact === p;
  return p >= l.min && (l.max_exclusive ? p < l.max : p <= l.max);
}

/** The agency's line for these points: an exact level first, otherwise the narrowest printed group holding them. */
function rowFor(rows, p) {
  const exact = rows.find((r) => { const l = levelOf(r); return l && 'exact' in l && l.exact === p; });
  if (exact) return exact;
  const ranges = rows.map((r) => ({ r, l: levelOf(r) })).filter((x) => x.l && !('exact' in x.l) && inRange(x.l, p));
  ranges.sort((x, y) => (x.l.max - x.l.min) - (y.l.max - y.l.min) || x.l.max - y.l.max);
  return ranges.length ? ranges[0].r : null;
}

/** The lowest level drawn: the record's own, or with weighted points the lowest line that drew (the record's counts only the first 3). */
export function lowestDrawnLevel(pool) {
  const rows = (pool && pool.by_point_level) || [];
  if (!hasWeighted(rows)) return toNumber(pool.lowest_point_level_drawn);
  const drew = rows.filter((r) => toNumber(r.drawn) > 0).map(levelOf).filter((l) => l && 'exact' in l).map((l) => l.exact);
  return drew.length ? Math.min(...drew) : null;
}

/** The lowest point level at which, in this table and every higher printed level, every applicant drew. */
export function allDrewLevel(rows) {
  const lv = (rows || []).map((r) => ({ l: toNumber(r.point_level) === null ? null : levelOf(r).exact, a: toNumber(r.applicants), d: toNumber(r.drawn) }))
    .filter((r) => r.l !== null && r.a !== null && r.a > 0 && r.d !== null)
    .sort((x, y) => y.l - x.l);
  let level = null;
  for (const r of lv) {
    if (r.d >= r.a) level = r.l;
    else break;
  }
  return level;
}

/**
 * The chance fields. A percent the agency printed is used as printed and carries no worked-out label; a percent
 * HuntPlan worked out from the counts carries computed_label. drawn_pct_computed keeps its own label either way.
 */
function pctFields(published, computedPct, label) {
  const source = published !== null ? 'published' : (computedPct !== null ? 'computed' : null);
  return {
    drawn_pct_computed: computedPct, drawn_pct_computed_label: computedPct !== null ? label : null,
    chance_pct: published ?? computedPct, chance_source: source,
    computed_label: source === 'computed' ? label : null,
  };
}

/**
 * When every applicant drew (1 of 1, or California's C zones 5,965 of 5,965), the 100% says how many applied, not
 * how hard the hunt is to draw: the counts are shown and the figure is marked as a weak signal for ranking.
 */
/** Fewer applicants than this behind a figure (printed or worked out) marks it as a weak signal, with the count. */
export const FEW_APPLICANTS = 5;

function fewFields(applicants, chancePct, agency, where) {
  if (applicants === null || !(applicants > 0) || applicants >= FEW_APPLICANTS || chancePct === null || chancePct === undefined) return {};
  const n = applicants;
  return { few_applicants: true, signal: 'weak',
    signal_words: `Only ${n} applicant${n === 1 ? '' : 's'} ${where}, so ${agency}'s ${chancePct}% rests on ${n} application${n === 1 ? '' : 's'}.` };
}

function allDrewFields(applicants, drawn, agency) {
  if (applicants === null || drawn === null || !(applicants > 0) || drawn < applicants) return { all_applicants_drew: false };
  return {
    all_applicants_drew: true, signal: 'weak',
    signal_words: `Every applicant drew (${drawn.toLocaleString('en-US')} of ${applicants.toLocaleString('en-US')}), so ${agency}'s figure says how many applied, not how hard the hunt is to draw.`,
  };
}

/**
 * Reads one published pool (an odds.json record, or a planner.json history year in the same shape) at the
 * hunter's points. Returns a plain object; `chance_pct` is the figure used to sort (the published percent
 * where printed, otherwise the worked-out one), and `chance_source` says which.
 */
/** Joe's decision J-15: WGFD's leftover drawing and CPW's secondary drawing are second-chance pools. */
export function isSecondChance(pool) {
  const draw = pool && pool.extra && pool.extra.draw;
  return draw === 'leftover' || draw === 'secondary' || /\b(leftover|secondary)\b/i.test(String((pool && pool.pool) || ''));
}

export function readPool(pool, points, agency, opts = {}) {
  const label = computedLabel(agency);
  const res = pool.residency;
  const resWord = RESIDENCY_WORDS[res] || res || '';
  const year = pool.odds_year ?? pool.year ?? null;
  const base = {
    pool_ref: pool._ref || null,
    also_refs: pool._also || [],
    from: pool.from || 'odds.json',
    residency: res,
    odds_year: year,
    pool: pool.pool ?? (pool.extra && (pool.extra.drawing || pool.extra.pool_printed)) ?? null,
    source_lines: pool.source_lines || (pool.source ? [pool.source] : []),
    combined_note: res === 'combined' ? `${agency} publishes residents and nonresidents together; HuntPlan does not split them.` : null,
    // Joe's decision J-14: the season the figures are from, when the agency moved only the dates (planner history
    // years carry season_change_note; state odds records carry it in extra, as season_change_note or last_years_season).
    season_change_note: pool.season_change_note || (pool.extra && (pool.extra.season_change_note || pool.extra.last_years_season)) || null,
    // Joe's decision J-15: a leftover (WY) or secondary (CO) drawing is its own pool, shown on its own, never the
    // main chance and never added to the main drawing or to the other residency's leftover pool.
    // Joe's decision J-05 (AZ): a '----' hunt's odds come from AZGFD's unprinted report number, matched by HuntPlan;
    // the label saying so travels with the figures.
    report_number_label: (pool.extra && pool.extra.report_number_match && pool.extra.report_number_match.label) || null,
    second_chance: isSecondChance(pool),
    // The whole hunt's counts, whatever the hunter's points.
    hunt_applicants: toNumber(pool.applicants_first_choice), hunt_drawn: toNumber(pool.tags_drawn_first_choice),
    ...(isSecondChance(pool) ? { second_chance_note: `${agency} holds this drawing after the main drawing, for licenses left over; HuntPlan shows its figures on their own and does not add them to the main drawing's or to the other residency's.` } : {}),
    ...(pool.match_shown_as ? { match_shown_as: pool.match_shown_as, description_then: pool.description_then, description_now: pool.description_now, description_words: pool.description_words } : {}),
  };
  const lowest = lowestDrawnLevel(pool);
  const rows = (pool.by_point_level || []).filter((r) => levelOf(r));
  const usesPoints = opts.usesPoints !== false;
  const p = points === null || points === undefined ? null : Number(points);

  if (rows.length && usesPoints) {
    const printed = rows.map((r) => levelOf(r)).map((l) => ('exact' in l ? l.exact : l.min)).filter(Number.isFinite);
    const range = printed.length ? { from: Math.min(...printed), to: Math.max(...printed) } : null;
    const allDrew = allDrewLevel(rows);
    if (p === null) {
      return { ...base, status: 'points_not_entered', chance_pct: null, lowest_point_level_drawn: lowest, all_drew_level: allDrew,
        words: `${agency} prints this drawing by point level. Enter your points to see your level.`, points_prompt: 'Enter your points to see your level.', printed_levels: range };
    }
    const row = rowFor(rows, p);
    if (!row) {
      return { ...base, status: 'no_line_at_your_points', chance_pct: null, lowest_point_level_drawn: lowest, all_drew_level: allDrew, printed_levels: range,
        words: `${agency}'s ${year ?? ''} table has no line at ${p} points (it prints ${range ? `${range.from} to ${range.to}` : 'other levels'}). HuntPlan does not fill the gap.`.replace('  ', ' ') };
    }
    const applicants = toNumber(row.applicants);
    const drawn = toNumber(row.drawn);
    const published = toNumber(row.odds_pct_published);
    const computedPct = applicants !== null && applicants > 0 && drawn !== null ? pct1((drawn / applicants) * 100) : null;
    const pr = printedOf(row);
    const levelText = pr && !/^\d+(\.\d+)?$/.test(String(pr).trim()) ? `${pr} (your ${p} points)` : `${p} points`;
    if (applicants === 0) {
      // Nobody applied at this level (Wyoming 016-4 at 5 points: "0 of 0"): no chance figure is shown, whatever the
      // table prints on that line; the printed percent is kept for the record only.
      return { ...base, status: 'no_applicants_at_level', point_level: p, point_level_printed: pr, applicants: 0, drawn,
        odds_pct_published: null, odds_pct_printed_for_no_applicants: published, chance_pct: null, chance_source: null, computed_label: null,
        drawn_pct_computed: null, drawn_pct_computed_label: null, no_applicants: true, signal: 'none', all_applicants_drew: false,
        lowest_point_level_drawn: lowest, all_drew_level: allDrew, all_drew_level_label: allDrew !== null ? label : null, row_source: (row.extra && row.extra.source) || null,
        words: `No applicants at this level: ${agency}'s ${year} drawing, ${resWord} applicants at ${levelText}: 0 applied.` };
    }
    let words;
    if (drawn === null && published !== null) words = `${agency}'s ${year} drawing, ${resWord} applicants at ${levelText}: ${applicants ?? 'not printed'} applied; ${agency} prints ${published}% drawn.`;
    else if (drawn === null) words = `${agency}'s ${year} drawing, ${resWord} applicants at ${levelText}: ${applicants ?? 'not printed'} applied; ${agency} does not print how many drew.`;
    else words = `${agency}'s ${year} drawing, ${resWord} applicants at ${levelText}: ${drawn} of ${applicants} drew.`;
    const out = {
      ...base, status: drawn === null && published === null ? 'drawn_not_published' : 'by_point_level',
      point_level: p, point_level_printed: pr, applicants, drawn, odds_pct_published: published,
      ...pctFields(published, computedPct, label),
      lowest_point_level_drawn: lowest, all_drew_level: allDrew, all_drew_level_label: allDrew !== null ? label : null,
      words, row_source: (row.extra && row.extra.source) || null,
      ...allDrewFields(applicants, drawn, agency),
    };
    if (!out.all_applicants_drew) Object.assign(out, fewFields(applicants, out.chance_pct, agency, 'at this level'));
    if (out.signal_words) out.words += ` ${out.signal_words}`;
    return out;
  }

  const applicants = toNumber(pool.applicants_first_choice);
  const drawn = toNumber(pool.tags_drawn_first_choice);
  const published = toNumber(pool.odds_pct_published);
  if (applicants === 0) {
    return { ...base, status: 'no_applicants', not_by_point_level: usesPoints, applicants: 0, drawn, tags_available: toNumber(pool.tags_available),
      odds_pct_published: null, odds_pct_printed_for_no_applicants: published, chance_pct: null, chance_source: null, computed_label: null,
      drawn_pct_computed: null, drawn_pct_computed_label: null, no_applicants: true, signal: 'none', all_applicants_drew: false, lowest_point_level_drawn: lowest,
      words: `No applicants: ${agency}'s ${year} drawing, ${resWord} first-choice applicants: 0.` };
  }
  if (applicants !== null || published !== null) {
    const computedPct = applicants !== null && applicants > 0 && drawn !== null ? pct1((drawn / applicants) * 100) : null;
    const notByLevel = usesPoints ? ` ${agency} prints this for the whole hunt, not by point level.` : '';
    const words = drawn !== null
      ? `${agency}'s ${year} drawing, ${resWord} first-choice applicants: ${drawn} of ${applicants} drew.${notByLevel}`
      : `${agency}'s ${year} drawing, ${resWord} first-choice applicants: ${applicants ?? 'not printed'}; ${published !== null ? `${agency} prints ${published}%` : `${agency} does not print how many drew`}.${notByLevel}`;
    const all = allDrewFields(applicants, drawn, agency);
    if (!all.all_applicants_drew) Object.assign(all, fewFields(applicants, published ?? computedPct, agency, 'applied'));
    return {
      ...base, status: drawn === null && published === null ? 'drawn_not_published' : 'overall_only', not_by_point_level: usesPoints,
      applicants, drawn, tags_available: toNumber(pool.tags_available), odds_pct_published: published,
      ...pctFields(published, computedPct, label),
      lowest_point_level_drawn: lowest, words: `${words.trim()}${all.signal_words ? ` ${all.signal_words}` : ''}`, ...all,
    };
  }
  return { ...base, status: 'not_published', chance_pct: null, lowest_point_level_drawn: lowest,
    words: pool.no_odds_reason || `Draw figures for this hunt are not published by ${agency}.` };
}

/** "Years until your points reach it", counted from the lowest level drawn in the latest published year. */
/**
 * In a state with no points (opts.noPointsState is its name), years-until is never left missing: it says so.
 * A drawing kind of "other" with no saved points (Alaska's Tier II score) starts fresh each year too, in its own words.
 */
export function noPointsWords(system, stateName) {
  if (!stateName) return null;
  const kind = system ? String(system.kind || '').toLowerCase() : 'none';
  if (kind === 'none') return { years: null, no_points: true, reason: `No points in ${stateName}: every year is a fresh random draw.` };
  const why = system.points_per_year_max_reason || system.points_lost_when_reason || null;
  return { years: null, no_points: true, reason: `No points in ${stateName}: every year starts fresh${system.agency_name ? ` (${system.agency_name}${why ? `: ${why}` : ''})` : ''}.` };
}

export function yearsUntil(system, points, lowest, agency, year, opts = {}) {
  const label = computedLabel(agency);
  const noPts = noPointsWords(system, opts.noPointsState);
  if (noPts) return noPts;
  if (system && system.kind === 'none') return { years: null, reason: `No points in this drawing (${agency}).` };
  if (!system) return { years: null, reason: `${opts.noSystemReason ? `${opts.noSystemReason[0].toUpperCase()}${opts.noSystemReason.slice(1)}` : 'No point system is recorded for this drawing'}, so years are not counted.` };
  if (lowest === null || lowest === undefined) return { years: null, reason: `${agency} prints no lowest point level drawn for this hunt.` };
  if (points === null || points === undefined) return { years: null, reason: 'Your points in this system are not entered.' };
  const gain = toNumber(system.points_per_year_max);
  if (!gain) return { years: null, reason: 'HuntPlan has no record of how many points a year can be earned, so years are not counted.' };
  const cap = toNumber(system.points_max_held);
  if (cap !== null && lowest > cap) return { years: null, reason: `${agency}: no one may hold more than ${cap} points; the lowest level drawn was ${lowest}.` };
  const years = Math.max(0, Math.ceil((Number(lowest) - Number(points)) / gain));
  return {
    years, points_now: Number(points), points_per_year: gain,
    counted_from: { year, lowest_point_level_drawn: Number(lowest) },
    computed_label: label, not_a_forecast: notAForecast(agency, year), note: opts.note || null,
  };
}

/** A model built from the shared reader; each kind adds its own wording and entry rule. */
export function makeModel(kind, { describe, entries, yearsNote, usesPoints = true }) {
  return {
    kind,
    usesPoints,
    describe: (system, agency) => describe(system || {}, agency || 'the agency'),
    entries: entries || (() => ({ entries: null, basis: 'not a per-entry drawing' })),
    chance(pools, points, agency) {
      const read = (pools || []).map((p) => readPool(p, points, agency, { usesPoints }));
      const pick = (arr) => arr.find((r) => r.status === 'by_point_level') || arr.find((r) => r.status === 'overall_only')
        || arr.find((r) => r.status === 'drawn_not_published') || arr[0] || null;
      // J-15: the main chance comes from the main drawing; a leftover or secondary pool is used only when it is all there is.
      const primary = pick(read.filter((r) => !r.second_chance)) || pick(read);
      return { primary, pools: read };
    },
    yearsUntil(system, points, lowest, agency, year, extra = {}) {
      if (!usesPoints) return noPointsWords(system, extra.noPointsState) || { years: null, reason: `No points in this drawing (${agency}).` };
      return yearsUntil(system, points, lowest, agency, year, { ...extra, note: yearsNote ? yearsNote(system, agency) : null });
    },
  };
}
