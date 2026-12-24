// Copied from jemmons25/ORHUNTPLAN planner/filters.js at 528d8fb413689aabc5cc7043b67678b130a52b9b by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Filters 2.0: Oregon's Find Hunts filters and more, across every state at once. Each filter reads only a
// figure the agency publishes (or a measured share, labelled). A hunt whose field is null is not treated as
// zero: it is skipped by that filter and counted, with the reason, in `skipped`.
import { evaluateHunt } from './evaluate.js';
import { rangesOverlap, speciesMatches, toNumber, residencyFor, MONTH_LABELS } from './normalize.js';
import { nullReasonFor } from './planner_shapes.js';

export const ENTER_POINTS = 'Enter your points to see your level.';

function featureValue(hunt, field, label) {
  const f = hunt.features;
  if (!f) return { skip: `planner.json has no hunt_features for this hunt (${label})` };
  const v = f[field];
  if (v === null || v === undefined) {
    const why = nullReasonFor(f, field) || `${label} not published by the agency`;
    return { skip: why };
  }
  return { value: v };
}


// Each filter: key, label, needs ('hunt' fields only, or the 'eval' of the hunt for this hunter), and a test
// returning true (keep), false (filter out) or { skip: reason } (no data).
export const FILTERS = [
  { key: 'states', label: 'State', needs: 'hunt', test: (h, ev, v) => v.map((s) => String(s).toUpperCase()).includes(h.state) },
  { key: 'species', label: 'Species', needs: 'hunt', test: (h, ev, v) => v.some((s) => speciesMatches(h.species, s)) },
  { key: 'weapons', label: 'Weapon', needs: 'hunt', test: (h, ev, v, ctx) => {
    const list = v === 'mine' ? (ctx.hunter && ctx.hunter.weapons) || [] : v;
    if (!h.weapons.length) return { skip: `weapon not printed (${h.weapon_text ?? 'no weapon text'})` };
    return h.weapons.some((w) => list.includes(w));
  } },
  { key: 'query', label: 'Search', needs: 'hunt', test: (h, ev, v) => {
    const q = String(v || '').trim().toLowerCase();
    if (!q) return true;
    return [h.hunt_id, h.name, h.area_text, h.species, (h.units || []).join(' ')].join(' ').toLowerCase().includes(q);
  } },
  { key: 'months', label: 'Season months', needs: 'hunt', test: (h, ev, v) => {
    if (!h.season_months.length) return { skip: 'no season dates printed' };
    return h.season_months.some((m) => v.includes(m));
  } },
  { key: 'avoidOverlapWith', label: 'Avoid overlapping seasons', needs: 'hunt', test: (h, ev, v, ctx) => {
    const others = v.map((id) => ctx.lookup(id)).filter((x) => x && x.record_id !== h.record_id);
    if (!h.season_ranges.length) return { skip: 'no season dates printed' };
    const usable = others.filter((o) => o.season_ranges.length);
    if (!usable.length) return true;
    return !usable.some((o) => rangesOverlap(h.season_ranges, o.season_ranges));
  } },
  { key: 'residency', label: 'Residency', needs: 'eval', test: (h, ev) => ev.open.open === null ? { skip: ev.open.reason } : ev.open.open },
  { key: 'minChancePct', label: 'Draw chance at my points', needs: 'eval', test: (h, ev, v) => {
    const c = ev.chance;
    if (ev.otc.otc === true) return true;
    // Points left blank are "not entered" (until Joe decides otherwise): a by-point-level hunt is kept, with a
    // prompt to enter points, rather than skipped or read as zero.
    if (c && c.status === 'points_not_entered') return { pending: ENTER_POINTS };
    if (!c || c.chance_pct === null || c.chance_pct === undefined) return { skip: c ? `${c.status}: ${c.words}` : 'no draw figures' };
    return c.chance_pct >= v;
  } },
  { key: 'maxPointsNeeded', label: 'Points needed last year', needs: 'eval', test: (h, ev, v) => {
    if (ev.point_system && ev.point_system.kind === 'none') return { skip: 'no points in this drawing' };
    const lp = ev.chance ? toNumber(ev.chance.lowest_point_level_drawn) : null;
    if (lp === null) return { skip: 'the agency prints no lowest point level drawn for this hunt' };
    return lp <= v;
  } },
  { key: 'minTags', label: 'Tags available', needs: 'hunt', test: (h, ev, v) => {
    if (h.tags_total === null) return { skip: (h.raw.extra && h.raw.extra.null_reason && h.raw.extra.null_reason.tags_total) || 'no tag number printed' };
    return h.tags_total >= v;
  } },
  { key: 'minNonresidentTags', label: 'Nonresident tags', needs: 'hunt', test: (h, ev, v) => {
    if (h.closed_to_nonresidents === true) return false;
    if (h.tags_nonresident === null) return { skip: (h.raw.extra && h.raw.extra.null_reason && h.raw.extra.null_reason.tags_nonresident) || 'no nonresident tag number printed' };
    return h.tags_nonresident >= v;
  } },
  { key: 'otc', label: 'Over the counter', needs: 'eval', test: (h, ev, v) => ev.otc.otc === null ? { skip: `not known: ${ev.otc.basis}` } : ev.otc.otc === v },
  { key: 'minPublicLandPct', label: 'Public land', needs: 'hunt', test: (h, ev, v) => {
    const f = h.features;
    if (f && (f.public_land_pct_published === null || f.public_land_pct_published === undefined) && toNumber(f.public_land_pct_measured) !== null) return toNumber(f.public_land_pct_measured) >= v;
    const r = featureValue(h, 'public_land_pct_published', 'public land percent');
    return r.skip ? r : toNumber(r.value) >= v;
  } },
  { key: 'wilderness', label: 'Wilderness or roadless', needs: 'hunt', test: (h, ev, v) => {
    const r = featureValue(h, 'wilderness', 'wilderness');
    if (r.skip) return r;
    const has = r.value !== false && !/^(none|no)\b/i.test(String(r.value));
    return v ? has : !has;
  } },
  { key: 'minHarvestSuccessPct', label: 'Harvest success', needs: 'hunt', test: (h, ev, v) => {
    const r = featureValue(h, 'harvest_success_published', 'harvest success');
    return r.skip ? r : toNumber(r.value) >= v;
  } },
  { key: 'trophy', label: 'Trophy indicators (agency figures)', needs: 'hunt', test: (h, ev, v) => {
    // Only the agency's own figures (planner.json trophy_indicators, trophy_or_quality, designations); a share
    // HuntPlan works out from them (for example 6-point bulls of all bulls) carries computed_label.
    const f = h.features;
    if (!f) return { skip: 'planner.json has no hunt_features for this hunt (trophy)' };
    const figs = f.trophy_figures || [];
    if (!figs.length) return { skip: (f.null_reasons && f.null_reasons.trophy_or_quality) || 'no trophy or quality figure published by the agency' };
    if (v === true) return true;
    const want = typeof v === 'string' ? { designation: v } : v;
    if (want.min_mature_male_pct !== undefined) { want.figure = want.figure || 'mature|or more points|\\+ ?pts'; want.min = want.min_mature_male_pct; }
    if (want.min_male_per_100_female !== undefined) { want.figure = want.figure || 'bull|buck|ram|male|ratio|per 100'; want.min = want.min_male_per_100_female; }
    if (want.designation) {
      const re = new RegExp(want.designation, 'i');
      const d = figs.filter((x) => x.designation);
      if (!d.length && !want.figure) return { skip: 'the agency prints no quality or trophy designation here' };
      if (d.some((x) => re.test(x.value_printed || ''))) return true;
      if (!want.figure) return false;
    }
    if (want.figure) {
      const re = new RegExp(want.figure, 'i');
      const res = want.residency ? String(want.residency) : null;
      const hits = figs.filter((x) => re.test(`${x.name} ${x.meaning || ''}`) && x.value !== null && (!res || !x.residency || x.residency === res));
      if (!hits.length) return { skip: `the agency publishes no "${want.figure}" figure here` };
      const latest = Math.max(...hits.map((x) => Number(String(x.year).slice(0, 4)) || 0));
      return hits.filter((x) => (Number(String(x.year).slice(0, 4)) || 0) === latest).some((x) => x.value >= Number(want.min ?? 0));
    }
    return true;
  } },
  { key: 'youth', label: 'Youth', needs: 'eval', test: (h, ev, v) => {
    if (ev.youth.youth_only === null) return { skip: 'the agency files do not say whether it is youth-only' };
    if (v === 'only') return ev.youth.youth_only;
    if (v === 'exclude') return !ev.youth.youth_only;
    if (v === 'eligible') return ev.youth.eligible;
    return true;
  } },
  { key: 'privateLand', label: 'Landowner or private-land-only', needs: 'eval', test: (h, ev, v, ctx) => {
    const f = h.features;
    let only = f && typeof f.private_land_only === 'boolean' ? f.private_land_only : null;
    if (only === null) {
      const recs = ev.main_draws.map((d) => ctx.bundle.drawsById.get(d.draw_id)).filter(Boolean);
      if (recs.length && recs.every((r) => r.landowners_only === true)) only = true;
      else if (recs.length && recs.every((r) => r.landowners_only === false) && f) only = false;
    }
    if (only === null) return { skip: 'not known whether only landowners or private land' };
    return v === 'only' ? only : !only;
  } },
  { key: 'maxCost', label: 'Cost for my residency', needs: 'eval', test: (h, ev, v) => {
    if (!ev.cost.known) return { skip: ev.cost.reason };
    return ev.cost.to_apply.total + ev.cost.if_drawn.total <= v;
  } },
  { key: 'deadlineFrom', label: 'Deadline on or after', needs: 'eval', test: (h, ev, v) => {
    const ds = ev.deadlines.map((d) => d.apply_close).filter(Boolean);
    if (!ds.length) return { skip: 'no deadline printed in draws.json' };
    return ds.some((d) => d >= v);
  } },
  { key: 'deadlineTo', label: 'Deadline on or before', needs: 'eval', test: (h, ev, v) => {
    const ds = ev.deadlines.map((d) => d.apply_close).filter(Boolean);
    if (!ds.length) return { skip: 'no deadline printed in draws.json' };
    return ds.some((d) => d <= v);
  } },
];
export const FILTER_KEYS = FILTERS.map((f) => f.key);

function isSet(v) {
  if (v === undefined || v === null || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/**
 * Runs the filters over every loaded state. `bundles`: { ST: bundle } from load.js. `filters`: { key: value }.
 * `ctx`: { hunter, residency (override for all states), today, sort: 'chance'|'deadline'|'points'|null }.
 * Returns { hunts: [evaluation], total, kept, applied, per_filter: { key: { kept, excluded, skipped, reasons } } }.
 */
const chanceOf = (ev) => (ev.chance && ev.chance.chance_pct != null ? ev.chance.chance_pct : -1);
export function chanceTier(ev) {
  const c = ev.chance;
  if (!c || c.chance_pct === null || c.chance_pct === undefined) return 2;
  if (c.signal === 'weak' || c.not_a_draw_chance || c.all_applicants_drew) return 1;
  return 0;
}

export function filterHunts(bundles, filters = {}, ctx = {}) {
  const unknown = Object.keys(filters).filter((k) => !FILTER_KEYS.includes(k));
  if (unknown.length) throw new Error(`Unknown filters: ${unknown.join(', ')} (known: ${FILTER_KEYS.join(', ')})`);
  const active = FILTERS.filter((f) => isSet(filters[f.key]));
  const perFilter = Object.fromEntries(active.map((f) => [f.key, { label: f.label, kept: 0, excluded: 0, skipped: 0, pending: 0, reasons: {} }]));
  // States outside the states filter are not read (a lazyStates bundle stays unloaded); their hunts are counted
  // as excluded only when already loaded.
  const wanted = (st) => !isSet(filters.states) || filters.states.map((x) => String(x).toUpperCase()).includes(st);
  const loadedNow = (st) => { const d = Object.getOwnPropertyDescriptor(bundles, st); return !!(d && !d.get); };
  let index = null;
  const lookup = (id) => {
    if (!index) { index = new Map(); for (const st of Object.keys(bundles).filter(wanted)) for (const h of (bundles[st] || { hunts: [] }).hunts) index.set(h.record_id, h); }
    return index.get(id) || null;
  };
  const out = [];
  let total = 0;
  // Hunts planner.json marks plan_for: false (New Mexico's 2026-27 codes, kept for their history) are left out, as
  // in the plan and suggestions; ctx.include_other_seasons keeps them, marked not_planned_season.
  const otherSeasons = { left_out: 0, kept_marked: 0, by_state: {} };
  for (const st of Object.keys(bundles)) {
    if (!wanted(st)) {
      if (loadedNow(st) && bundles[st]) { perFilter.states.excluded += bundles[st].hunts.length; total += bundles[st].hunts.length; }
      continue;
    }
    const bundle = bundles[st];
    if (!bundle) continue;
    const residency = filters.residency === 'R' || filters.residency === 'NR' ? filters.residency : (ctx.residency || residencyFor(ctx.hunter, bundle.state) || 'NR');
    const c = { ...ctx, bundle, lookup, residency };
    for (const hunt of bundle.hunts) {
      total += 1;
      const notPlanned = hunt.plan_for === false;
      if (notPlanned && !ctx.include_other_seasons) { otherSeasons.left_out += 1; otherSeasons.by_state[st] = (otherSeasons.by_state[st] || 0) + 1; continue; }
      let ev = null;
      let keep = true;
      const pendingNotes = [];
      for (const f of active) {
        if (f.needs === 'eval' && !ev) ev = evaluateHunt(bundle, hunt, { hunter: ctx.hunter, residency, today: ctx.today });
        const r = f.test(hunt, ev, filters[f.key], c);
        const pf = perFilter[f.key];
        if (r && typeof r === 'object' && r.pending) { pf.pending += 1; pendingNotes.push({ filter: f.key, words: r.pending }); continue; }
        if (r && typeof r === 'object' && r.skip) {
          pf.skipped += 1;
          pf.reasons[r.skip] = (pf.reasons[r.skip] || 0) + 1;
          keep = false;
          break;
        }
        if (!r) { pf.excluded += 1; keep = false; break; }
        pf.kept += 1;
      }
      if (!keep) continue;
      const row = ev || evaluateHunt(bundle, hunt, { hunter: ctx.hunter, residency, today: ctx.today });
      const marked = notPlanned ? { ...row, not_planned_season: true, not_planned_words: `${hunt.plan_season ? `${hunt.plan_season} season` : 'An earlier season'}: not the one planned (${st}/planner.json hunt_features plan_for: false).` } : row;
      if (notPlanned) otherSeasons.kept_marked += 1;
      out.push(pendingNotes.length ? { ...marked, filter_pending: pendingNotes } : marked);
    }
  }
  const sort = ctx.sort === undefined ? 'chance' : ctx.sort;
  // Real draw chances first, by percent; then weak signals (every applicant drew, fewer than FEW_APPLICANTS
  // applicants, a general-season or first-come tag), by percent; then hunts with no chance figure.
  if (sort === 'chance') out.sort((a, b) => chanceTier(a) - chanceTier(b) || chanceOf(b) - chanceOf(a) || a.record_id.localeCompare(b.record_id));
  if (sort === 'deadline') out.sort((a, b) => String((a.deadlines.find((d) => d.apply_close) || {}).apply_close || '9999').localeCompare(String((b.deadlines.find((d) => d.apply_close) || {}).apply_close || '9999')));
  if (sort === 'points') out.sort((a, b) => (toNumber(a.chance && a.chance.lowest_point_level_drawn) ?? 99) - (toNumber(b.chance && b.chance.lowest_point_level_drawn) ?? 99));
  const skippedTotal = Object.values(perFilter).reduce((a, f) => a + f.skipped, 0);
  return {
    hunts: out, total, kept: out.length, applied: active.map((f) => f.key), per_filter: perFilter, other_seasons: otherSeasons,
    other_seasons_note: otherSeasons.left_out ? `${otherSeasons.left_out} hunts from a season not being planned were left out (planner.json plan_for: false); set include_other_seasons to see them, marked.` : null,
    pending_note: Object.values(perFilter).some((f) => f.pending) ? `${Object.values(perFilter).reduce((a, f) => a + f.pending, 0)} hunts are kept without a draw chance because your points there are not entered: ${ENTER_POINTS}` : null,
    skipped_note: skippedTotal ? `${skippedTotal} hunts were left out because the agency publishes no figure for a filter you set (see per_filter reasons); they are not counted as zero.` : null,
    sort_label: sort === 'chance' ? "Sorted by each agency's printed draw percent where printed, otherwise drawn / applicants worked out by HuntPlan from the agency's counts (labelled on each hunt). Weak figures (every applicant drew, or fewer than 5 applicants) come after real draw chances; hunts with no figure come last." : null,
    months_words: isSet(filters.months) ? filters.months.map((m) => MONTH_LABELS[m - 1]).join(', ') : null,
  };
}

/** Saved hunts in one list, with deadlines, points, odds and cost (Oregon's target hunts, across states). */
export function savedHuntsView(bundles, profile, { hunterId = null, today } = {}) {
  const hunters = profile.hunters;
  const rows = [];
  for (const s of profile.saved_hunts) {
    const b = bundles[s.state];
    const hunt = b && b.huntsById.get(s.record_id);
    const forIds = s.hunter_ids.length ? s.hunter_ids : hunters.map((h) => h.id);
    for (const id of forIds) {
      if (hunterId && id !== hunterId) continue;
      const hunter = hunters.find((h) => h.id === id);
      if (!hunt) { rows.push({ saved: s, hunter_id: id, missing: b ? 'this hunt is no longer in the state files (renumbered or dropped)' : `${s.state} is not loaded` }); continue; }
      rows.push({ saved: s, hunter_id: id, hunter_name: hunter ? hunter.name : null, ...evaluateHunt(b, hunt, { hunter, today }) });
    }
  }
  rows.sort((a, b) => String((a.deadlines || []).map((d) => d.apply_close).filter(Boolean).sort()[0] || '9999').localeCompare(String((b.deadlines || []).map((d) => d.apply_close).filter(Boolean).sort()[0] || '9999')));
  return rows;
}
