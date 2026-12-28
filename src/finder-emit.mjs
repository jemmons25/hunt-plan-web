// Hunt Finder data for the western states (called by src/western-emit.mjs for each state).
// Moves fields and applies the app repo's planner rules word for word; it never adds a figure.
//
//   finderOpen(hunt, drawsById)  → { R, NR }: true | false | null (the planner's openTo, planner/evaluate.js)
//   finderYouth(hunt)            → true | false | null (the planner's youthCheck youth_only, planner/evaluate.js)
//   finderDeadlines(draws)       → { <draw_id>: { name, kind, residency, seasonYear, open, close, closeTime } }
//                                  public: draws and deadlines are free (docs/WESTERN-PLAN.md "Rules")
//   finderPaidRow(paid, pub)     → the compact paid row the Pro filters read (served only by /api/w/finder)
//
// Paid rows (dist/_data/w/<slug>/paid/finder.json, blocked; GET /api/w/finder for entitled users):
//   { o: [ { r: "R"|"NR"|"combined", p: pool|null, y: odds_year, a: applicants_first_choice, d: tags_drawn_first_choice,
//            pub: odds_pct_published, low: lowest_point_level_drawn (a number; a whole number printed as text is read
//            as that number), lowp: the agency's printed text when it is not one number ("< 10"), why: no_odds_reason,
//            (y is null when the agency publishes no odds year: no drawing, no figures)
//            lv: [[point_level, point_level_min, point_level_max, printed, applicants, drawn, odds_pct_published]] } ],
//     hs: harvest_success_published (Wyoming: or harvest_success_worked_out) | null, hsn: note on it, hsy: harvest_year, hsw: reason when null,
//     pl: public_land_pct_published | null, plm: public_land_pct_measured | null, plml: its label, plw: reason,
//     tq: trophy_or_quality (agency designation) | null, ti: [{ kind, year, value }] agency trophy figures, tw: reason }

// Paid pools also hold: n (the drawing's printed name), sp (a higher-priced "special" licence), yo (the youth table),
// c2 ([applicants, drawn] at second choice, where the agency prints them), lt (the agency printed "<1" percent).
// rp: the reported figures ({ <key>: number | [numbers] }) and gr: the agency's rating words (src/finder-reports.mjs).
// Who may hunt it, how the tag is had and which points count: src/finder-rules.mjs.

import { measuredPublicShare, westernGrades, westernReports } from './finder-reports.mjs';
import { agencyName } from './western-agency.mjs';
import { groupWords, rowOnly, seasonRows } from '../public/js/hunt-terms.js';

const RES = { R: 'R', NR: 'NR' };


/** planner/normalize.js residencyMatches (copied unchanged). */
export function residencyMatches(drawResidency, residency) {
  const d = String(drawResidency || 'both').toLowerCase();
  if (d === 'both' || d === 'combined' || d === '' || d === 'null') return true;
  if (residency === 'R') return d === 'r' || d === 'resident';
  if (residency === 'NR') return d === 'nr' || d === 'nonresident';
  return true;
}

/** planner/load.js drawsForResidency (copied unchanged, with the draws map passed in). */
function drawsForResidency(drawsById, hunt, residency) {
  return (hunt.draws || []).filter((d) => {
    if (d.residency) return residencyMatches(d.residency, residency);
    const rec = drawsById.get(d.draw_id);
    return rec ? residencyMatches(rec.residency, residency) : true;
  });
}

/** planner/evaluate.js openTo, for both residencies: true, false or null (the agency files don't say). */
export function finderOpen(hunt, drawsById = new Map()) {
  const out = {};
  for (const residency of Object.keys(RES)) {
    const all = hunt.draws || [];
    const mine = drawsForResidency(drawsById, hunt, residency);
    if (residency === 'NR') {
      if (hunt.closed_to_nonresidents === true) out.NR = false;
      else if (all.length && !mine.length) out.NR = false;
      else if (hunt.closed_to_nonresidents === false) out.NR = true;
      else out.NR = mine.length ? true : null;
    } else {
      out.R = !(all.length && !mine.length);
    }
  }
  return out;
}

// What the agency's own "why there are no odds" line (public text) says about a residency when every record of that
// residency gives one: a hunt number that is not for them, or a licence that is bought and never drawn for.
const NOT_FOR = {
  R: /^(?:not (?:offered|open) to residents\b|nonresident license: residents hunt this season on\b|cancelled for this hunt year)/i,
  NR: /^(?:not (?:offered|open) to nonresidents\b|resident permits only\b|only utah residents may apply\b|cancelled for this hunt year)/i,
};
const NOT_DRAWN = /^(?:not drawn:|over the counter:|no drawing: general license|resident general license, no drawing\b)/i;
const NOT_IN_DRAW = { R: null, NR: /^nonresidents may not apply for .* in the drawing/i };

/** The hunt's odds records of its newest hunt year (Alaska's records keep two years), else all of them. */
export function newestOdds(records, year) {
  const now = (records || []).filter((o) => o.year === year);
  return now.length ? now : records || [];
}

/** { R, NR }: { is: 'closed' | 'otc' | 'special' | null, why }, from the hunt's no_odds_reason lines. */
export function finderStated(hunt) {
  const out = { R: { is: null, why: null }, NR: { is: null, why: null } };
  const odds = newestOdds(hunt.odds, hunt.year);
  for (const residency of Object.keys(out)) {
    const why = odds.filter((o) => residencyMatches(o.residency, residency)).map((o) => o.no_odds_reason);
    if (!why.length || !why.every((w) => typeof w === 'string' && w)) continue;
    const is = why.every((w) => NOT_FOR[residency].test(w)) ? 'closed'
      : why.every((w) => NOT_DRAWN.test(w)) ? 'otc'
        : NOT_IN_DRAW[residency] && why.every((w) => NOT_IN_DRAW[residency].test(w)) ? 'special' : null;
    if (is) out[residency] = { is, why: why[0] };
  }
  return out;
}

/** planner/evaluate.js youthCheck → youth_only: true, false, or null when neither the hunt nor its features say. */
export function finderYouth(hunt) {
  const y = hunt.youth;
  const f = hunt.features;
  if ((y && y.youth_only === true) || (f && f.youth_only === true)) return true;
  return y || f ? false : null;
}

/**
 * Is it a wider hunt that sets days or dates aside for youth: a season row the agency labels youth, or days it keeps for
 * "youth, veterans and active military", or a party that must have a junior in it (California)? Reads the agency's own words. False for a youth-only hunt, which has its own mark.
 */
export function finderYouthDays(hunt) {
  if (finderYouth(hunt) === true) return false;
  // Wyoming's pheasant areas only point to the youth hunt ("Refer to Section 7"), which is a record of its own.
  const youthRow = (r) => rowOnly(r) === 'youth' && !/refer to section/i.test(JSON.stringify(r));
  return seasonRows(hunt).some(youthRow) || /youth/i.test(groupWords(hunt) || '') || /\byouths?\b|\bjunior req/i.test(String(hunt.name || ''));
}
/** [youngest, oldest] age the agency prints for a youth hunt (null where it prints none), or null. */
export function finderYouthAges(hunt) {
  const { min_age: a, max_age: b } = hunt.youth || {};
  const n = (v) => (Number.isFinite(v) ? v : null);
  return finderYouth(hunt) === true && (n(a) !== null || n(b) !== null) ? [n(a), n(b)] : null;
}

const dateOf = (x) => (x && typeof x === 'object' && typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : null);

/** Public deadlines per draw id (agency dates as printed in draws.json; null where the agency prints none). */
export function finderDeadlines(draws) {
  const out = {};
  for (const d of draws || []) {
    if (!d || !d.draw_id) continue;
    const close = d.apply_close || null;
    out[d.draw_id] = {
      name: d.name ?? null,
      kind: d.kind ?? null,
      residency: d.residency ?? null,
      seasonYear: d.season_year ?? null,
      open: dateOf(d.apply_open),
      close: dateOf(close),
      ...(d.draw_order ? { draw_order: d.draw_order } : {}),
      closeTime: close && (close.time || close.time_zone) ? [close.time, close.time_zone].filter(Boolean).join(' ') : null,
    };
  }
  return out;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * A lowest point level as a number: a number, or the agency's printed text when it is a whole number ("7" → 7;
 * Wyoming stores the printed column). Printed text that is not one number ("< 10") stays text (`lowp`), never a
 * number: its meaning is the agency's, not HuntPlan's.
 */
export function pointLevel(v) {
  if (num(v) !== null) return v;
  if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) return Number(v.trim());
  return null;
}
/**
 * A reason written for hunters. The app files' reasons sometimes carry a note to the people who load the data
 * ("; Joe to download by hand"), a file name or a field name; those say nothing to a hunter.
 */
export function siteWords(text) {
  if (typeof text !== 'string') return null;
  if (/draw results not yet saved/i.test(text)) return 'WDFW’s draw results are not loaded in HuntPlan yet.';
  return text.replace(/;?\s*\(?Joe (?:to|can)\b[^.;)]*\)?/g, '').replace(/\s*\((?:[\w.-]+\.(?:pdf|html|json)[^)]*|[^()]*\bextra\.[^)]*)\)/g, '')
    .replace(/\s+(?:kept )?in extra(?:\.\w+)?\b/g, '').replace(/\s+([.;,])/g, '$1').trim() || null;
}
const reasonOf = (field, ...features) => {
  for (const f of features) {
    if (!f) continue;
    if (typeof f[`${field}_reason`] === 'string') return f[`${field}_reason`];
    if (f.null_reasons && typeof f.null_reasons[field] === 'string') return f.null_reasons[field];
  }
  return null;
};

/**
 * Colorado's moose, sheep and goat tables print preference points and weighted points ("3 15" = 3 preference points
 * and 15 weighted). A hunter earns the 3 first, then one weighted point a year, so the level is the two together;
 * read by the first number alone, a dozen different lines would all say "3 points".
 */
function levelWithWeight(x) {
  const w = x.extra && num(x.extra.weighted_points);
  return num(x.point_level) !== null && w ? x.point_level + w : num(x.point_level);
}

/**
 * Utah prints an adult and a youth table in one record: two pools, adults first, each with its own lowest level.
 * Colorado prints youth beside adults: for a youth-only hunt the youth columns are the hunt's drawing.
 */
function byApplicantGroup(r, youthOnly) {
  const own = r.extra && r.extra.by_group;
  if (youthOnly && own) {
    const y = own[r.residency === 'NR' ? 'youth_nonres' : 'youth_res'] || own[`youth_${r.residency === 'NR' ? 'nr' : 'r'}`];
    if (y && num(y.applicants_first_choice) !== null && y.applicants_first_choice > (r.applicants_first_choice || 0)) {
      return [{ ...r, applicants_first_choice: y.applicants_first_choice, tags_drawn_first_choice: num(y.tags_drawn_first_choice), odds_pct_published: null,
        lowest_point_level_drawn: y.lowest_point_level_drawn ?? null, by_point_level: y.by_point_level || [], extra: { ...r.extra, by_choice: y.by_choice, drawing: 'youth applicants' } }];
    }
  }
  const groups = new Set((r.by_point_level || []).map((x) => (x.extra && x.extra.pool) || ''));
  if (!groups.has('youth') || groups.size < 2) return [r];
  const only = (youth) => r.by_point_level.filter((x) => ((x.extra && x.extra.pool) === 'youth') === youth);
  const lows = (r.extra && r.extra.lowest_point_level_drawn_by_pool) || {};
  return [{ ...r, by_point_level: only(false), lowest_point_level_drawn: lows.adult ?? null },
    { ...r, by_point_level: only(true), applicants_first_choice: null, tags_drawn_first_choice: null, odds_pct_published: null, lowest_point_level_drawn: lows.youth ?? null, _youth: true }];
}

/** Second-choice applicants and how many of them drew, where the agency prints both. */
function secondChoice(e) {
  const bonus = e['bonus point pass columns'];
  const next = e['1-2 pass columns'];
  if (bonus && next) { // Arizona: second choices are drawn in the bonus pass and in the 1-2 pass
    const a = num(bonus['Second Choice Applicants']);
    const d = [bonus, next].map((c) => num(c['Second Choice Drawn']));
    return a && d.every((x) => x !== null) ? [a, d[0] + d[1]] : null;
  }
  const two = Array.isArray(e.by_choice) ? e.by_choice.find((c) => c.choice === 2) : e.second_choice || (e.total_row_by_choice && e.total_row_by_choice['2']);
  return two && num(two.applicants) > 0 && num(two.drawn) !== null ? [two.applicants, two.drawn] : null;
}

function poolExtras(r) {
  const e = r.extra || {};
  const out = {};
  const name = e.drawing || (e.draw_report_license_type && `${e.draw_report_license_type} drawing`);
  if (typeof name === 'string') out.n = name;
  if (e.license_price === 'special') out.sp = 1;
  if (r._youth) out.yo = 1;
  if (/^\s*<\s*1\s*$/.test(String(e.odds_pct_published_text ?? '')) && num(r.odds_pct_published) === null) out.lt = 1;
  const c2 = secondChoice(e);
  if (c2) out.c2 = c2;
  return out;
}

/**
 * Colorado's lowest level counts the first 3 points only; with the weighted ones it is the lowest level that drew.
 * Where every level drew (EE041O1A: 172 of 172 at 0 points) CPW prints no lowest level: it is the lowest line that drew.
 */
function lowestLevel(r) {
  const weighted = (r.by_point_level || []).some((x) => x.extra && num(x.extra.weighted_points));
  const blank = r.state === 'CO' && r.residency !== 'combined' && (r.lowest_point_level_drawn ?? '') === '';
  if (!weighted && !blank) return pointLevel(r.lowest_point_level_drawn);
  const drew = r.by_point_level.filter((x) => num(x.drawn) > 0).map(levelWithWeight).filter((x) => x !== null);
  return drew.length ? Math.min(...drew) : null;
}

/** One compact paid row (see the header). `pub` is the public hunt (its features hold some null reasons). */
export function finderPaidRow(paid, pub = {}, slug = '') {
  const f = (paid && paid.features) || null;
  const pf = (pub && pub.features) || null;
  const youthOnly = finderYouth(pub) === true;
  const o = newestOdds(paid && paid.odds, pub.year).flatMap((r) => byApplicantGroup(r, youthOnly)).map((r) => ({
    r: r.residency ?? null,
    ...poolExtras(r),
    p: r.pool ?? null,
    y: r.odds_year ?? null,
    a: num(r.applicants_first_choice),
    d: num(r.tags_drawn_first_choice),
    pub: num(r.odds_pct_published),
    low: lowestLevel(r),
    ...(typeof r.lowest_point_level_drawn === 'string' && pointLevel(r.lowest_point_level_drawn) === null && r.lowest_point_level_drawn.trim()
      ? { lowp: r.lowest_point_level_drawn.trim() }
      : {}),
    why: siteWords(r.no_odds_reason),
    lv: (r.by_point_level || []).map((x) => [
      levelWithWeight(x), num(x.point_level_min), num(x.point_level_max),
      x.point_level_printed || (x.extra && (x.extra.point_level_printed || x.extra.point_group_printed)) || null,
      num(x.applicants), num(x.drawn), num(x.odds_pct_published),
    ]),
  }));
  const row = { o };
  if (f) {
    row.hs = num(f.harvest_success_published) ?? num(f.harvest_success_worked_out);
    if (row.hs !== null && f.harvest_success_note) row.hsn = f.harvest_success_note;
    row.hsy = f.harvest_year ?? f.harvest_success_year ?? null;
    if (row.hs === null) row.hsw = siteWords(reasonOf('harvest_success_published', f, pf));
    row.pl = num(f.public_land_pct_published);
    row.plm = num(f.public_land_pct_measured);
    if (row.plm !== null) row.plml = f.public_land_pct_measured_label || null;
    else if (row.pl === null) { // most states: the planner's own sum over the units' ownership map
      const m = measuredPublicShare(f, agencyName(slug));
      if (m) { row.plm = m.value; row.plml = m.label; }
    }
    if (row.pl === null && row.plm === null) row.plw = siteWords(reasonOf('public_land_pct_published', f, pf));
    row.tq = typeof f.trophy_or_quality === 'string' && f.trophy_or_quality ? f.trophy_or_quality : null;
    row.ti = (Array.isArray(f.trophy_indicators) ? f.trophy_indicators : [])
      .filter((t) => t && typeof t === 'object')
      .map((t) => ({ kind: t.kind || t.name || null, year: t.year ?? null, value: num(t.value) }));
    if (!row.tq && !row.ti.length) row.tw = siteWords(reasonOf('trophy_or_quality', f, pf));
    const rp = westernReports(paid, slug, pub.species);
    if (Object.keys(rp).length) row.rp = rp;
    const gr = westernGrades(paid, slug);
    if (gr.length) row.gr = gr;
  }
  return row;
}
