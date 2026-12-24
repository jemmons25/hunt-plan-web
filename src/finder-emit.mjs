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
//     hs: harvest_success_published | null, hsy: harvest_year, hsw: reason when null,
//     pl: public_land_pct_published | null, plm: public_land_pct_measured | null, plml: its label, plw: reason,
//     tq: trophy_or_quality (agency designation) | null, ti: [{ kind, year, value }] agency trophy figures, tw: reason }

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

/** planner/evaluate.js youthCheck → youth_only: true, false, or null when neither the hunt nor its features say. */
export function finderYouth(hunt) {
  const y = hunt.youth;
  const f = hunt.features;
  if ((y && y.youth_only === true) || (f && f.youth_only === true)) return true;
  return y || f ? false : null;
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
const reasonOf = (field, ...features) => {
  for (const f of features) {
    if (!f) continue;
    if (typeof f[`${field}_reason`] === 'string') return f[`${field}_reason`];
    if (f.null_reasons && typeof f.null_reasons[field] === 'string') return f.null_reasons[field];
  }
  return null;
};

/** One compact paid row (see the header). `pub` is the public hunt (its features hold some null reasons). */
export function finderPaidRow(paid, pub = {}) {
  const f = (paid && paid.features) || null;
  const pf = (pub && pub.features) || null;
  const o = ((paid && paid.odds) || []).map((r) => ({
    r: r.residency ?? null,
    p: r.pool ?? null,
    y: r.odds_year ?? null,
    a: num(r.applicants_first_choice),
    d: num(r.tags_drawn_first_choice),
    pub: num(r.odds_pct_published),
    low: pointLevel(r.lowest_point_level_drawn),
    ...(typeof r.lowest_point_level_drawn === 'string' && pointLevel(r.lowest_point_level_drawn) === null && r.lowest_point_level_drawn.trim()
      ? { lowp: r.lowest_point_level_drawn.trim() }
      : {}),
    why: r.no_odds_reason ?? null,
    lv: (r.by_point_level || []).map((x) => [
      num(x.point_level), num(x.point_level_min), num(x.point_level_max),
      x.point_level_printed || (x.extra && (x.extra.point_level_printed || x.extra.point_group_printed)) || null,
      num(x.applicants), num(x.drawn), num(x.odds_pct_published),
    ]),
  }));
  const row = { o };
  if (f) {
    row.hs = num(f.harvest_success_published);
    row.hsy = f.harvest_year ?? null;
    if (row.hs === null) row.hsw = reasonOf('harvest_success_published', f, pf);
    row.pl = num(f.public_land_pct_published);
    row.plm = num(f.public_land_pct_measured);
    if (row.plm !== null) row.plml = f.public_land_pct_measured_label || null;
    if (row.pl === null && row.plm === null) row.plw = reasonOf('public_land_pct_published', f, pf);
    row.tq = typeof f.trophy_or_quality === 'string' && f.trophy_or_quality ? f.trophy_or_quality : null;
    row.ti = (Array.isArray(f.trophy_indicators) ? f.trophy_indicators : [])
      .filter((t) => t && typeof t === 'object')
      .map((t) => ({ kind: t.kind || t.name || null, year: t.year ?? null, value: num(t.value) }));
    if (!row.tq && !row.ti.length) row.tw = reasonOf('trophy_or_quality', f, pf);
  }
  return row;
}
