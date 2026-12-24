// Website-owned (not copied from the app repo): the small adapter between the app repo's planner engine
// (engine/western/*.js, copied by scripts/sync-western-planner.mjs) and the website.
//
// The engine works on bundles made by load.js loadState: { state, agency, hunts, huntsById, drawsById, planner,
// report }. A whole state is far too big for a browser (Colorado's bundle is ~175 MB of JSON), and most of it is
// paid (odds, history, harvest). So the sync splits each loaded bundle (splitBundle, Node only) into:
//   meta                 public: state, agency, draws, report, planner.json without history / hunt_features
//   per species group g  pub:  the hunts, with odds records cut to their public fields, hunt_features without
//                              paid fields, and only the two raw `extra` keys the engine reads
//                        paid: per hunt the odds records and paid hunt_features fields; the planner history lines
//                              any of the group's hunts can read (every line with a draw_id, and every line whose
//                              hunt_id is one of the group's hunt numbers), in file order with their _index
// and the browser joins them back (joinBundle). Joined with its paid part, a group gives the engine exactly what
// the whole bundle gives it for that group's hunts (tests/western-planner-parity.test.mjs checks buildPlan,
// suggestHunts and evaluateHunt against the whole bundle). Joined without it, the engine sees no odds and no
// history: the page then shows the plan's structure and locks every chance (public/js/western-plan.js).
//
// Nothing here computes a figure; it only moves fields.
import { speciesGroup } from './normalize.js';

export const INPUT_FORMAT = 'whp-planner-input/1';
/** The fields of an odds record kept on the public side (the same list as src/western-fields.mjs PUBLIC_ODDS_FIELDS). */
export const PUBLIC_ODDS_KEYS = Object.freeze(['_ref', 'residency', 'pool', 'year', 'odds_year', 'no_odds_reason']);
/** planner.json keys that are never on the public side (paid, or only used to build the bundle). */
export const PLANNER_PAID_OR_UNUSED = Object.freeze(['history', 'hunt_features', 'history_not_matched', 'history_summary',
  'history_years_published', 'drawing_totals_as_printed', 'history_files', 'history_files_not_used']);
// The engine reads raw only for these two extra keys (evaluate.js huntKeys, filters.js null tag reasons).
const RAW_EXTRA_KEYS = ['hunt_key', 'null_reason'];

/** The species group a hunt is filed under: the engine's own speciesGroup (plan.js matches groups this way). */
export const groupOf = (species) => speciesGroup(species) || 'other';
/** A file-name-safe form of a group ("bighorn sheep" → "bighorn-sheep"). */
export const groupFile = (g) => String(g).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'other';

function splitFeatures(f, isPaid) {
  if (!f || typeof f !== 'object') return [f ?? null, null];
  const pub = {};
  const paid = {};
  for (const [k, v] of Object.entries(f)) {
    if (k === '__hf') continue;
    if (k === 'null_reasons' && v && typeof v === 'object' && !Array.isArray(v)) {
      const a = {};
      const b = {};
      for (const [field, why] of Object.entries(v)) (isPaid(field) ? b : a)[field] = why;
      pub.null_reasons = a;
      if (Object.keys(b).length) paid.null_reasons = b;
      continue;
    }
    if (k === 'computed_label' || k === 'computed_fields') { pub[k] = v; paid[k] = v; continue; }
    (isPaid(k) ? paid : pub)[k] = v;
  }
  return [pub, Object.keys(paid).length ? paid : null];
}

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

// A line keyed by draw_id is read for a hunt only through evaluate.js historyPools / earlierYears with a draw key,
// which also needs speciesWordsMatch(line.species, hunt.species): no species words on the line, no species on the
// hunt, or the first word of the hunt's species group in the line's words. Every hunt in a group shares that group,
// so the test is the same for the whole group (the same expression as evaluate.js speciesWordsMatch).
function drawLineTest(g, anyBlankSpecies) {
  if (anyBlankSpecies) return () => true;
  let re;
  try { re = new RegExp(`\\b${String(g).split(' ')[0]}`, 'i'); } catch { return () => true; }
  return (x) => !x.species || re.test(String(x.species));
}

/**
 * Node side (scripts/sync-western-planner.mjs). bundle: from loadState. opts.isPaidFeatureKey: the website's
 * paid hunt_features test (src/western-fields.mjs). Returns { meta, groups: { <group>: { file, pub, paid, history } } }.
 */
export function splitBundle(bundle, { isPaidFeatureKey, commit = null } = {}) {
  if (typeof isPaidFeatureKey !== 'function') throw new Error('splitBundle needs isPaidFeatureKey');
  const planner = bundle.planner || null;
  const plannerPub = planner ? Object.fromEntries(Object.entries(planner).filter(([k]) => !PLANNER_PAID_OR_UNUSED.includes(k))) : null;
  const groups = {};
  for (const h of bundle.hunts) {
    const g = groupOf(h.species);
    if (!groups[g]) groups[g] = { file: groupFile(g), pub: [], paid: {}, history: [], keys: new Set() };
    const G = groups[g];
    const [fPub, fPaid] = splitFeatures(h.features, isPaidFeatureKey);
    const { raw, history, odds, features, ...rest } = h;
    const extra = raw && raw.extra ? pick(raw.extra, RAW_EXTRA_KEYS) : null;
    G.pub.push({
      ...rest,
      raw: extra && Object.keys(extra).length ? { extra } : {},
      odds: Object.fromEntries(Object.entries(odds || {}).map(([r, list]) => [r, (list || []).map((o) => pick(o, PUBLIC_ODDS_KEYS))])),
      features: fPub,
    });
    G.paid[h.record_id] = { odds: odds || { R: [], NR: [], combined: [] }, features: fPaid };
    G.keys.add(String(h.join_key));
    G.keys.add(String(h.hunt_id));
    if (!h.species) G.anyBlankSpecies = true;
  }
  const history = (planner && planner.history) || [];
  for (const [g, G] of Object.entries(groups)) {
    const drawLine = drawLineTest(g, G.anyBlankSpecies);
    G.history = history.filter((x) => x && ((x.hunt_id !== undefined && x.hunt_id !== null && G.keys.has(String(x.hunt_id))) || (x.draw_id && drawLine(x))));
    delete G.keys;
    delete G.anyBlankSpecies;
  }
  const counts = Object.fromEntries(Object.entries(groups).map(([g, G]) => [g, G.pub.length]));
  return {
    meta: {
      format: INPUT_FORMAT,
      commit,
      st: bundle.state,
      agency: bundle.agency,
      draws: [...bundle.drawsById.values()],
      planner: plannerPub,
      has_planner: !!planner,
      history_lines: history.length,
      // Every hunt of the state in file order, [record_id, species, year, plan_for]: joinBundle keeps this order and
      // stands in a stub for each hunt of a group that is not loaded, so the engine's state-wide counts and notes
      // (left_out.earlier_year, hunts_year_notes, suggestions' left_out.species) read the same as for the whole state.
      order: bundle.hunts.map((h) => [h.record_id, h.species ?? null, h.year ?? null, h.plan_for ?? null]),
      report: { missing: bundle.report.missing, problems: bundle.report.problems, notes: bundle.report.notes, counts: bundle.report.counts },
      groups: Object.fromEntries(Object.entries(groups).map(([g, G]) => [g, { file: G.file, hunts: counts[g] }])),
    },
    groups,
  };
}

/**
 * Browser side (and the parity tests). meta: the state's meta.json; parts: [{ pub, paid }] for the groups to plan,
 * where pub is a pub-<group>.json document and paid is the matching paid-<group>.json document or null (locked).
 * Returns a bundle the engine reads like loadState's, with `paid` telling whether chances are in it.
 */
export function joinBundle(meta, parts) {
  const byId = new Map();
  const history = [];
  const seen = new Set();
  let paidAll = parts.length > 0;
  for (const { pub, paid } of parts) {
    if (!paid) paidAll = false;
    for (const h0 of pub.hunts || []) {
      const p = paid && paid.hunts ? paid.hunts[h0.record_id] : null;
      const h = { ...h0, history: [] };
      if (p) {
        h.odds = p.odds;
        if (p.features) {
          const nr = { ...((h0.features && h0.features.null_reasons) || {}), ...(p.features.null_reasons || {}) };
          h.features = { ...(h0.features || {}), ...p.features };
          if (h0.features && 'null_reasons' in h0.features) h.features.null_reasons = nr;
        }
      }
      byId.set(h.record_id, h);
    }
    for (const line of (paid && paid.history) || []) {
      const k = line && Number.isInteger(line._index) ? line._index : JSON.stringify(line);
      if (!seen.has(k)) { seen.add(k); history.push(line); }
    }
  }
  history.sort((a, b) => (a._index ?? 0) - (b._index ?? 0));
  // The state's hunts in file order; a hunt whose group is not loaded is a stub the engine only counts (its species
  // is in no group asked for, so plan.js and suggest.js never evaluate it).
  const order = Array.isArray(meta.order) ? meta.order : [...byId.keys()].map((id) => [id]);
  const hunts = order.map(([id, species, year, planFor]) => byId.get(id) || { record_id: id, state: meta.st, species, year, plan_for: planFor, stub: true });
  const inOrder = new Set(order.map((o) => o[0]));
  for (const h of byId.values()) if (!inOrder.has(h.record_id)) hunts.push(h);
  const planner = meta.planner ? { ...meta.planner, history, hunt_features: [] } : null;
  const drawsById = new Map();
  for (const d of meta.draws || []) if (d && d.draw_id) drawsById.set(d.draw_id, d);
  return {
    state: meta.st,
    agency: meta.agency,
    hunts,
    huntsById: new Map(hunts.map((h) => [h.record_id, h])),
    drawsById,
    planner,
    report: { state: meta.st, missing: meta.report.missing || [], problems: meta.report.problems || [], warnings: [], notes: meta.report.notes || [], counts: meta.report.counts || null },
    paid: paidAll,
    groups: parts.map((p) => p.pub.group).filter(Boolean),
  };
}

/**
 * The groups of one state (meta) a profile's plan reads: its species' groups (plan.js wantedGroups), plus the group
 * of each of its saved hunts in this state (looked up by record_id in meta.order). Only groups the state has.
 */
export function groupsForProfile(profile, meta) {
  const prefs = (profile && profile.preferences) || {};
  const have = (meta && meta.groups) || {};
  const out = new Set((prefs.species || []).map((s) => groupOf(s)));
  const species = new Map(((meta && meta.order) || []).map((o) => [o[0], o[1]]));
  for (const s of (profile && profile.saved_hunts) || []) if (species.has(s.record_id)) out.add(groupOf(species.get(s.record_id)));
  return [...out].filter((g) => Object.prototype.hasOwnProperty.call(have, g));
}
