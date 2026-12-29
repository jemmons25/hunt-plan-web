// Copied from jemmons25/ORHUNTPLAN planner/evaluate.js at 938148faaf73989f037bbd22b3590b833120e8b7 by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// One hunt, one hunter: everything the filters, suggestions and plans need, each with the records it came
// from. Rules come from the state's own files only (draws.json, planner.json); none is carried between states.
import { computedLabel, costLabel, money, RESIDENCY_WORDS } from './labels.js';
import { isNonresidentAlien, STATE_NAMES, stateHasNoPoints, residencyFor, residencyMatches, speciesGroup, speciesMatches, toNumber, WEAPON_WORDS } from './normalize.js';
import { drawSeries, drawsForResidency } from './load.js';
import { modelFor } from './models/index.js';

const RES_WORD = { R: 'resident', NR: 'nonresident' };

function seriesKey(drawId) {
  const m = String(drawId || '').match(/^(.*?)(\d{4})(.*)$/);
  return m ? `${m[1]}*${m[3]}` : String(drawId || '');
}

export function sameSeries(a, b) {
  return a === b || seriesKey(a) === seriesKey(b);
}

function stepAppliesTo(step, residency) {
  const r = String(step.residency || 'both').toLowerCase();
  if (r === 'both') return true;
  return residency === 'R' ? r === 'resident' || r === 'r' : r === 'nonresident' || r === 'nr';
}

/**
 * The hunt's own draws for this residency: without the draws that are only a step towards them (draws.json
 * requires), one per draw series (the same draw in other years), and split by what they are:
 * apply (a first drawing), later (second drawings, leftovers, first-come after a drawing), otc (sold over the
 * counter), other (raffles, auctions, landowner programs). Landowner-only draws are left out unless they are all there is.
 */
const SPECIAL_DRAW = /\b(DAV|disabled|veterans?|mobility|military|landowners?|tribal|wounded|junior|mentored|youth|apprentice)\b/i;
// A hunt the agency lets you name only as a later choice in a drawing (California's "Second or third choice only").
const LATER_CHOICE_ONLY = /\b(second or third|2nd or 3rd|second|third) choice only\b/i;

// A drawing that only sells points (Washington's Points Option) is not a way to hunt; a draw the hunt line says
// is "also valid" for it (Washington's multi-season tag for a general season) is another way, not the main one.
const POINTS_ONLY_KIND = /\bpoints? only\b|point saver/i;
const ALSO_VALID = /\balso valid\b/i;

const AFTER_STEP = /^\s*after\b/i;

export function huntDraws(bundle, hunt, residency) {
  const all = drawsForResidency(bundle, hunt, residency);
  const kindOfD = (d) => String((bundle.drawsById.get(d.draw_id) || {}).kind || '');
  const pointsOnly = all.filter((d) => POINTS_ONLY_KIND.test(kindOfD(d)));
  const alsoValid = all.filter((d) => !pointsOnly.includes(d) && ALSO_VALID.test(String(d.choice_note || '')));
  let ds = all.filter((d) => !pointsOnly.includes(d) && !alsoValid.includes(d));
  if (!ds.length) ds = all;
  const stepIds = new Set();
  const isDrawing = (id) => ds.some((d) => d.draw_id === id && kindOfD(d) === 'draw');
  for (const d of ds) {
    const rec = bundle.drawsById.get(d.draw_id);
    // A sale of what a drawing left over follows that drawing (California's premium deer): the hunt is still
    // applied for in the drawing.
    const sale = /leftover|first-come/.test(kindOfD(d));
    // A step "after the drawing" / "after that draw" names the drawing this sale follows (Alaska's undersubscribed
    // permits, Nevada's second draw, Arizona's first-come and reissue): that drawing is not a step to take first, so
    // a hunt entered in both is applied for in the drawing, with the later sale shown as a later chance.
    for (const s of (rec && rec.requires) || []) if (s && s.draw_id && stepAppliesTo(s, residency) && !AFTER_STEP.test(String(s.when || '')) && !(sale && isDrawing(s.draw_id))) stepIds.add(s.draw_id);
  }
  // A draw that another draw names as a step is a step, unless this hunt is entered in it as a later choice
  // (California A31: the First-Deer drawing is named in the first-come tag's steps and takes A31 as a 2nd/3rd choice).
  const laterChoiceNote = (d) => LATER_CHOICE_ONLY.test(String(d.choice_note || ''));
  let main = ds.filter((d) => !stepIds.has(d.draw_id) || laterChoiceNote(d));
  // Never leave a hunt that is drawn with only the sale of its leftovers (California's apprentice deer hunts, whose
  // second-deer drawing names the first-deer drawing as a step).
  const plain = (d) => kindOfD(d) === 'draw' && !laterChoiceNote(d) && !SPECIAL_DRAW.test(String((bundle.drawsById.get(d.draw_id) || {}).name || ''));
  if (!main.some(plain) && main.some((d) => /leftover|first-come/.test(kindOfD(d)))) main = [...ds.filter(plain), ...main];
  if (!main.length) main = ds;
  const bySeries = new Map();
  for (const d of main) {
    const k = seriesKey(d.draw_id);
    const rec = bundle.drawsById.get(d.draw_id) || null;
    if (!bySeries.has(k)) bySeries.set(k, []);
    bySeries.get(k).push({ d, rec, yr: rec ? Number(rec.season_year) : NaN });
  }
  for (const [k, arr] of bySeries) {
    const same = arr.find((x) => x.yr === Number(hunt.year));
    const dated = arr.filter((x) => Number.isFinite(x.yr)).sort((a, b) => a.yr - b.yr);
    bySeries.set(k, same || dated[0] || arr[0]);
  }
  let list = [...bySeries.values()];
  // Draws only some hunters may enter (landowners, disabled veterans, mobility-impaired, military): shown as
  // "if you qualify", not on the plan, unless they are the only draw for the hunt.
  const special = (x) => (x.rec && x.rec.landowners_only === true) || SPECIAL_DRAW.test(`${(x.rec && x.rec.name) || ''}`);
  const general = list.filter((x) => !special(x));
  const ifEligible = general.length ? list.filter(special) : [];
  if (general.length) list = general;
  const kindOf = (x) => String((x.rec && x.rec.kind) || '').toLowerCase();
  const laterChoice = (x) => laterChoiceNote(x.d);
  const apply = list.filter((x) => kindOf(x) === 'draw' && !laterChoice(x));
  const asLaterChoice = list.filter((x) => kindOf(x) === 'draw' && laterChoice(x));
  const later = list.filter((x) => /second draw|leftover|first-come|alternate/.test(kindOf(x)));
  const otc = list.filter((x) => /over the counter/.test(kindOf(x)) || (!apply.length && /first-come/.test(kindOf(x))));
  const other = list.filter((x) => !apply.includes(x) && !later.includes(x) && !otc.includes(x) && !asLaterChoice.includes(x));
  const pick = (arr) => arr.map((x) => x.d);
  return { apply: pick(apply), later: apply.length ? pick(later) : [], otc: pick(otc), other: pick(other), all: pick(list), if_eligible: pick(ifEligible), as_later_choice: pick(asLaterChoice),
    points_only: ds === all ? [] : pointsOnly, also_valid: ds === all ? [] : alsoValid };
}

/** The draws a hunter applies in (or buys through) for this hunt. */
export function mainDraws(bundle, hunt, residency) {
  const g = huntDraws(bundle, hunt, residency);
  if (g.apply.length) return g.apply;
  if (g.otc.length) return g.otc;
  return g.all;
}

/** Steps before the hunt can be applied for or hunted, from draws.json `requires` (the state's own words). */
export function stepsFor(bundle, hunt, residency) {
  const out = [];
  const notRecorded = [];
  for (const d of mainDraws(bundle, hunt, residency)) {
    const rec = bundle.drawsById.get(d.draw_id);
    if (!rec) { notRecorded.push(`${d.draw_id}: no record of this drawing in HuntPlan`); continue; }
    if (!Array.isArray(rec.requires)) {
      if (!rec.requires_none_reason) notRecorded.push(`${d.draw_id}: HuntPlan has no steps recorded for this drawing yet`);
      continue;
    }
    for (const s of rec.requires) {
      if (!stepAppliesTo(s, residency)) continue;
      out.push({
        for_draw: d.draw_id, step: s.step, kind: s.kind || null, what: s.what, short: s.short || null, draw_id: s.draw_id || null,
        license: s.license || null, when: s.when || null, if_not_met: s.if_not_met || null,
        points: s.points ? s.points.text || null : null, source: s.source || null,
        record_ids: [`${bundle.state}/draws.json:${d.draw_id}.requires[${s.step}]`],
      });
    }
  }
  const note = hunt.steps_note ? hunt.steps_note[residency === 'R' ? 'resident' : 'nonresident'] || null : null;
  return { steps: out, not_recorded: notRecorded, steps_note: note, steps_note_source: hunt.steps_note ? hunt.steps_note.source || null : null };
}

/** The first steps a suggestion must show: another drawing first, or a licence/guide/test the state names. */
export function keySteps(steps) {
  return steps.filter((s) => s.draw_id || /draw|guide|outfitter|qualif|combination|sponsor|course|test|exclusiv/i.test(`${s.kind || ''} ${s.what || ''}`));
}

/** The next time a draw opens or closes on or after `today` (the same draw id with a later year, where listed). */
export function nextDraw(bundle, drawId, today) {
  const series = drawSeries(bundle.drawsById, drawId);
  if (!series.length) return { draw_id: drawId, status: 'not in draws.json' };
  const dated = series.filter((d) => d.apply_close && d.apply_close.date);
  const upcoming = dated.filter((d) => d.apply_close.date >= today).sort((a, b) => a.apply_close.date.localeCompare(b.apply_close.date))[0];
  const pick = (d, status) => ({
    draw_id: d.draw_id, name: d.name, kind: d.kind, season_year: d.season_year ?? null, status,
    apply_open: d.apply_open ? d.apply_open.date || null : null, apply_close: d.apply_close ? d.apply_close.date || null : null,
    as_printed: d.apply_close ? d.apply_close.as_printed || null : null, record_ids: [`${bundle.state}/draws.json:${d.draw_id}`],
  });
  if (upcoming) return pick(upcoming, upcoming.apply_open && upcoming.apply_open.date && upcoming.apply_open.date > today ? 'opens later' : 'open now or soon');
  const lastDated = [...dated].sort((a, b) => a.apply_close.date.localeCompare(b.apply_close.date)).slice(-1)[0] || null;
  const lastYear = lastDated ? Number(lastDated.season_year) || 0 : -1;
  const undatedLater = series.filter((d) => !(d.apply_close && d.apply_close.date) && (Number(d.season_year) || 0) > lastYear);
  if (lastDated && undatedLater.length) {
    const out = pick(undatedLater[0], 'dates not out yet');
    out.last_published = { draw_id: lastDated.draw_id, apply_close: lastDated.apply_close.date, as_printed: lastDated.apply_close.as_printed || null };
    return out;
  }
  if (lastDated) return pick(lastDated, 'closed for this year; next year not listed');
  const d = series[series.length - 1];
  return pick(d, d.kind && /over the counter|first-come/.test(d.kind) ? 'no deadline printed (sold over the counter)' : 'no deadline printed');
}

// ---------------------------------------------------------------------------------------------------------

function systemApplies(ps, residency) {
  const r = ps.applies_to && ps.applies_to.residency;
  return r === 'both' || (residency === 'R' && r === 'resident') || (residency === 'NR' && r === 'nonresident');
}

/** The state's point system for this hunt (planner.json point_systems), or null with the reason. */
/** The system of a drawing as it is for a hunt the agency keeps points out of. */
function noPoints(system, features) {
  const source = features.points_used_source ? [].concat(features.points_used_source) : [];
  const quote = source[0] && source[0].quote;
  return { ...system, system_id: `${system.system_id}-NOT-USED`, kind: 'none', applies_to_note: null, how_tags_are_split: null, points_lost_when: null, waiting_periods: system.waiting_periods,
    buy_without_applying: { allowed: false, words: 'no points in this hunt' }, words: quote || 'Points are not used for this hunt.', source };
}

export function pointSystemFor(bundle, hunt, residency, drawIds = null, opts = {}) {
  const systems = (bundle.planner && bundle.planner.point_systems) || [];
  if (!bundle.planner) return { system: null, why: 'no_planner', reason: `HuntPlan has no point rules loaded for ${bundle.state}` };
  if (!systems.length) return { system: null, why: 'no_systems_loaded', reason: `HuntPlan has no point systems loaded for ${bundle.state}` };
  // hunt_features.point_system_id names the hunt's system where one drawing runs several (Utah's big game
  // drawing: limited-entry, once-in-a-lifetime, general buck deer, youth elk). It is used for the hunt's own
  // draw, not for a step that is a drawing of its own.
  const f = hunt.features || {};
  if (opts.huntOwn !== false && Object.prototype.hasOwnProperty.call(f, 'point_system_id')) {
    const named = f.point_system_id && typeof f.point_system_id === 'object' ? (f.point_system_id[RES_WORD[residency]] ?? null) : f.point_system_id;
    const basis = f.point_system_id_basis || null;
    if (named) {
      const sys = systems.find((ps) => ps.system_id === named);
      if (sys && systemApplies(sys, residency)) return { system: sys, matched_by: 'hunt_features.point_system_id', basis };
      if (sys) return { system: null, why: 'none_covers_hunt', reason: `${named} is for ${sys.applies_to.residency}s only`, basis };
      return { system: null, why: 'none_covers_hunt', reason: 'HuntPlan has no record of the point system this hunt uses', basis };
    }
    if (f.point_system_id === null && (f.point_system_id_null_reason || f.point_system_null_reason)) {
      return { system: null, why: 'none_covers_hunt', reason: f.point_system_id_null_reason || f.point_system_null_reason, basis };
    }
  }
  const ids = drawIds || mainDraws(bundle, hunt, residency).map((d) => d.draw_id);
  const fits = systems.filter((ps) => systemApplies(ps, residency));
  const byDraw = fits.filter((ps) => (ps.applies_to.draw_ids || []).some((id) => ids.some((x) => sameSeries(x, id))));
  const pick = (list) => list.find((ps) => !(ps.applies_to.species || []).length || (ps.applies_to.species || []).some((s) => speciesMatches(hunt.species, s))) || null;
  const s1 = pick(byDraw);
  // One drawing can hold hunts that neither use nor earn points (Nevada's depredation and management hunts).
  if (s1 && opts.huntOwn !== false && f.points_used === false && f.points_used_source && s1.kind !== 'none') return { system: noPoints(s1, f), matched_by: 'hunt_features.points_used' };
  if (s1) return { system: s1, matched_by: 'draw_id' };
  const bySpecies = fits.filter((ps) => !(ps.applies_to.draw_ids || []).length && (ps.applies_to.species || []).some((s) => speciesMatches(hunt.species, s)));
  if (bySpecies[0]) return { system: bySpecies[0], matched_by: 'species' };
  return { system: null, why: 'none_covers_hunt', reason: `none of the ${systems.length} point systems HuntPlan has for ${bundle.state} covers this hunt's drawing (${ids.join(', ') || 'no draw recorded'}, ${RES_WORD[residency]}s)` };
}

/** A hunter's points in one system for one species, or null if not entered. */
export function hunterPoints(hunter, state, system, species) {
  if (!hunter || !system) return null;
  if (system.kind === 'none') return 0;
  const st = (hunter.points || {})[String(state).toUpperCase()] || {};
  const v = st[system.system_id];
  if (v === undefined || v === null) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'object') {
    for (const k of [species, speciesGroup(species), '_all']) if (k && toNumber(v[k]) !== null) return toNumber(v[k]);
    const keys = Object.keys(v);
    const match = keys.find((k) => speciesMatches(species, k));
    if (match && toNumber(v[match]) !== null) return toNumber(v[match]);
  }
  return toNumber(v);
}

// A history entry may name units (planner.json history[].units) when the agency draws each unit group of one
// hunt number separately (Nevada); then it matches only the hunt line on exactly those units.
/**
 * A history line is this hunt's when its hunt_key names this line (Nevada's Early and Late hunts share units and
 * differ in key); a line without a resolving key is matched by units.
 */
function lineMatch(h, key) {
  if (h._key_resolves) return (key.keys || []).includes(String(h.hunt_key));
  return unitsMatch(h, key.units);
}

function unitsMatch(h, units) {
  if (!Array.isArray(h.units) || !h.units.length) return true;
  if (!units) return true;
  return [...h.units].map(String).sort().join('+') === [...units].map(String).sort().join('+');
}

function historyPools(bundle, key, residency) {
  const list = (bundle.planner && bundle.planner.history) || [];
  const resWord = residency === 'R' ? 'resident' : 'nonresident';
  const out = [];
  list.forEach((h, i) => {
    const matches = key.hunt_id ? String(h.hunt_id) === String(key.hunt_id) && lineMatch(h, key) && historySpeciesMatch(h, key.species) : (h.draw_id && sameSeries(h.draw_id, key.draw_id) && speciesWordsMatch(h.species, key.species));
    if (!matches || !(h.residency === resWord || h.residency === 'combined')) return;
    const years = [...(h.years || [])].sort((a, b) => b.year - a.year);
    if (!years.length) return;
    const y = years[0];
    out.push({
      residency: h.residency === 'combined' ? 'combined' : residency, odds_year: y.year, applicants_first_choice: y.applicants ?? null,
      tags_available: y.tags ?? null, tags_drawn_first_choice: y.drawn ?? null, odds_pct_published: y.odds_pct_published ?? null,
      lowest_point_level_drawn: y.lowest_point_level_drawn ?? null, by_point_level: y.by_point_level || [], pool: y.pool || h.pool || null,
      no_odds_reason: y.no_odds_reason || null, source_lines: y.source ? [y.source] : [], from: 'planner.history', ...descriptionsFor(h, y),
      // Joe's decision J-14: a year kept as the same hunt whose dates moved carries "Last year's season was ...".
      season_change_note: y.season_change_note || null,
      _ref: `${bundle.state}/planner.json#history[${h._index ?? i}].years(${y.year})`,
    });
  });
  // Pools only some applicants enter (landowner, outfitter) come after the general pool.
  return out.sort((a, b) => Number(SPECIAL_POOL.test(String(a.pool || ''))) - Number(SPECIAL_POOL.test(String(b.pool || ''))));
}

const huntKeys = (hunt) => [hunt.record_id, hunt.join_key, hunt.raw && hunt.raw.extra && hunt.raw.extra.hunt_key].filter(Boolean).map(String);

const SPECIAL_POOL = /landowner|outfitter|sponsor|priority/i;

/**
 * "same code, description reworded": shown as a same-code match, with both of the agency's descriptions (the one
 * printed that year and the current one) so the reader sees the wording change (MT '004-01' to '004-01 WT';
 * WY 'ANY SHEEP' to 'ANY BIGHORN SHEEP').
 */
function descriptionsFor(h, y) {
  if (h.match !== 'same code, description reworded') return {};
  const then = y.description_printed ?? (h.descriptions_printed_by_year && h.descriptions_printed_by_year[y.year]) ?? null;
  const now = h.description_printed ?? null;
  return {
    match_shown_as: 'same code',
    description_then: then, description_now: now, description_added_words: y.description_added_words || null,
    description_words: then !== null && now !== null && then !== now ? `Same hunt code; the agency printed "${then}" in ${y.year} and prints "${now}" now.` : null,
  };
}

// One hunt number can be several species' hunts (Wyoming 001-1 is elk, bighorn sheep, moose ...; Montana 100-00 is
// Deer B and Elk B), so a hunt's history line must name the hunt's species too (where both are recorded).
function historySpeciesMatch(h, species) {
  if (!h.species || !species) return true;
  return speciesMatches(species, h.species) || speciesMatches(h.species, species);
}

// A statewide license line names its species in words ("deer and elk"); an elk hunt reads only lines naming elk.
function speciesWordsMatch(words, species) {
  if (!words || !species) return true;
  const g = speciesGroup(species);
  return new RegExp(`\\b${(g || species).split(' ')[0]}`, 'i').test(String(words));
}

/** Earlier published years beside the latest, from planner.json history (never a trend line). */
export function earlierYears(bundle, hunt, residency, key = null) {
  const list = (bundle.planner && bundle.planner.history) || [];
  const resWord = residency === 'R' ? 'resident' : 'nonresident';
  const out = [];
  list.forEach((h, i) => {
    const matches = key && key.draw_id ? (h.draw_id && sameSeries(h.draw_id, key.draw_id) && speciesWordsMatch(h.species, hunt.species)) : (String(h.hunt_id) === String(hunt.join_key) || String(h.hunt_id) === String(hunt.hunt_id)) && lineMatch(h, { units: hunt.units, keys: huntKeys(hunt) }) && historySpeciesMatch(h, hunt.species);
    if (!matches || !(h.residency === resWord || h.residency === 'combined')) return;
    for (const y of h.years || []) out.push({ year: y.year, ...descriptionsFor(h, y), hunt_number_printed: (h.hunt_number_by_year && h.hunt_number_by_year[y.year]) || null, renumbered_by: h.match === "renumbered (agency's crosswalk)" ? (h.crosswalk_source || (h.crosswalk && (h.crosswalk.file || h.crosswalk.source)) || null) : null, pool: y.pool || y.drawing || h.pool || null, season_change_note: y.season_change_note || null, lowest_point_level_drawn: y.lowest_point_level_drawn ?? null, applicants: y.applicants ?? null, drawn: y.drawn ?? null, match: h.match || null, source: y.source || null, record_id: `${bundle.state}/planner.json#history[${h._index ?? i}].years(${y.year})` });
  });
  return out.sort((a, b) => b.year - a.year || String(a.pool || "").localeCompare(String(b.pool || "")));
}

function poolsFor(bundle, hunt, residency, drawIds) {
  let pools = residency === 'R' ? hunt.odds.R : hunt.odds.NR;
  if (!pools.length && hunt.odds.combined.length) pools = hunt.odds.combined;
  const hasFigures = pools.some((p) => p.applicants_first_choice !== null && p.applicants_first_choice !== undefined || (p.by_point_level || []).length || p.odds_pct_published !== null && p.odds_pct_published !== undefined);
  const hist = historyPools(bundle, { hunt_id: hunt.join_key, units: hunt.units, species: hunt.species, keys: huntKeys(hunt) }, residency);
  if (!hasFigures) {
    for (const id of drawIds) hist.push(...historyPools(bundle, { draw_id: id, species: hunt.species }, residency));
  }
  return hasFigures ? [...pools, ...hist.filter((h) => !pools.some((p) => p.odds_year === h.odds_year))] : [...hist, ...pools];
}

const NONRESIDENT_ONLY = /^non-?residents?(?: only)?$/i;

export function openTo(bundle, hunt, residency) {
  const all = hunt.draws || [];
  const mine = drawsForResidency(bundle, hunt, residency);
  if (residency === 'NR') {
    if (hunt.closed_to_nonresidents === true) return { open: false, reason: 'closed to nonresidents (agency)' };
    if (all.length && !mine.length) return { open: false, reason: 'no nonresident draw or sale listed for this hunt' };
    if (hunt.closed_to_nonresidents === false) return { open: true };
    return { open: mine.length ? true : null, reason: mine.length ? null : 'the agency files do not say whether nonresidents may hunt it' };
  }
  if (hunt.closed_to_residents === true || NONRESIDENT_ONLY.test(String((hunt.features && hunt.features.residency) || ''))) return { open: false, reason: 'a nonresident license (agency)' };
  if (all.length && !mine.length) return { open: false, reason: 'no resident draw or sale listed for this hunt' };
  return { open: true };
}

export function otcFor(bundle, hunt, residency) {
  const g = huntDraws(bundle, hunt, residency);
  const kindsOf = (arr) => [...new Set(arr.map((d) => (bundle.drawsById.get(d.draw_id) || {}).kind).filter(Boolean))].join(', ');
  // The hunt-wide mark can be true for one residency only: Wyoming sells general tags to residents and draws them for
  // nonresidents. A drawing this hunter must enter, with no sale beside it, comes first.
  if (hunt.features && hunt.features.otc === true && g.apply.length && !g.otc.length) return { otc: false, basis: `the agency lists it as: ${kindsOf(g.apply)}` };
  if (hunt.features && typeof hunt.features.otc === 'boolean') return { otc: hunt.features.otc, basis: 'from the agency\'s hunt lists' };
  if (g.apply.length) return { otc: false, basis: `the agency lists it as: ${kindsOf(g.apply)}` };
  if (g.otc.length) return { otc: true, basis: `the agency lists it as: ${kindsOf(g.otc)}` };
  const kinds = g.all.map((d) => (bundle.drawsById.get(d.draw_id) || {}).kind).filter(Boolean);
  if (kinds.some((k) => /raffle|auction|landowner|draw/.test(k))) return { otc: false, basis: `the agency lists it as: ${[...new Set(kinds)].join(', ')}` };
  if (String(hunt.season_type).toLowerCase() === 'otc') return { otc: true, basis: 'the agency sells it over the counter' };
  return { otc: null, basis: kinds.length ? `the agency lists it as: ${kinds.join(', ')}` : 'HuntPlan has no record of how this hunt is sold or drawn' };
}

export function weaponCheck(hunt, hunterWeapons) {
  const mine = new Set(hunterWeapons || []);
  const classes = [...hunt.weapons];
  const text = hunt.weapon_text ?? null;
  if (!hunt.weapons.length) return { match: null, flag: null, classes, text, words: `weapon not printed (${hunt.weapon_text ?? 'no weapon text'})` };
  const yours = hunt.weapons.filter((w) => mine.has(w));
  if (yours.length) return { match: true, yours, flag: null, classes, text, words: `Your weapons here: ${yours.map((w) => WEAPON_WORDS[w] || w).join(', ')}` };
  const theirs = hunt.weapons.map((w) => WEAPON_WORDS[w] || w).join(' or ');
  return { match: false, yours: [], flag: `Not one of your weapons: ${theirs}`, classes, text, words: `The agency's weapon: ${hunt.weapon_text}` };
}

export function youthCheck(hunt, hunter) {
  const y = hunt.youth;
  const youthOnly = (y && y.youth_only === true) || (hunt.features && hunt.features.youth_only === true);
  if (!youthOnly) return { youth_only: y || hunt.features ? false : null, eligible: true };
  const age = toNumber(hunter && hunter.age);
  const min = y ? toNumber(y.min_age) : null;
  const max = y ? toNumber(y.max_age) : null;
  if (age !== null && (min !== null || max !== null)) return { youth_only: true, eligible: (min === null || age >= min) && (max === null || age <= max), who: y && y.who || null };
  return { youth_only: true, eligible: !!(hunter && hunter.youth), who: y && y.who || null };
}

/** Costs for this residency from planner.json costs (agency figures); the total is worked out and labelled. */
/**
 * Whether a cost item is bought once for the year (and so counted once across lines) or once per line.
 * A license, validation or stamp is once a year; an application fee, point fee or tag is per line (Idaho:
 * "$18.00 ea.", per person per species). Any other fee or permit is once a year where the record says so
 * (period "annual", or "first annual license" in required_for). The record's own once_per_year wins.
 */
function oncePerYear(c) {
  if (typeof c.once_per_year === 'boolean') return c.once_per_year;
  const item = String(c.item || '').toLowerCase();
  if (/^(licen[cs]e|validation|stamp|habitat stamp)\b/.test(item)) return true;
  if (/^(application fee|point fee|tag)\b/.test(item)) return false;
  return c.period === 'annual' || /\b(first annual|once a year|per year)\b/i.test((c.required_for || []).join(' '));
}

// ---- When a fee is charged, and whether it comes back (planner.json fee_timing) ----
// fee_timing: [{ cost_ids?, draw_ids?, charged, refundable_if_not_drawn (true | false | null), quote, source_url, page?, note? }],
// the same items as the website's data/fees/<slug>.json. Without the list, costs are split by item as before.
export const FEE_CHARGED = ['with application', 'only if drawn', 'at purchase', 'not stated'];
const TIMING_NOT_STATED = Object.freeze({ charged: 'not stated', refundable: null, source: null });

/**
 * When one cost is charged for these draws. An entry naming the cost wins; an entry naming only draws speaks of that
 * drawing's own charges, never of a yearly hunting license or stamp. (The website's costs.js feeTiming reads it the same way.)
 */
export function feeTimingFor(list, cost, drawIds = []) {
  const items = Array.isArray(list) ? list.filter((x) => x && typeof x === 'object') : [];
  const has = (x, k) => Array.isArray(x[k]) && x[k].length > 0;
  const inDraw = (x) => !has(x, 'draw_ids') || x.draw_ids.some((d) => drawIds.includes(d));
  const named = items.filter((x) => (x.cost_ids || []).includes(cost.key));
  const own = !(cost.once_per_year && !cost.species);
  const hit = named.find((x) => has(x, 'draw_ids') && inDraw(x)) || named.find((x) => !has(x, 'draw_ids'))
    || (own ? items.find((x) => !has(x, 'cost_ids') && has(x, 'draw_ids') && inDraw(x)) : null);
  if (!hit || !FEE_CHARGED.includes(hit.charged)) return TIMING_NOT_STATED;
  return { charged: hit.charged, refundable: typeof hit.refundable_if_not_drawn === 'boolean' ? hit.refundable_if_not_drawn : null,
    source: hit.quote || hit.source_url ? { quote: hit.quote || null, url: hit.source_url || null, page: hit.page ?? null } : null };
}

const cents = (n) => Math.round(n * 100) / 100;

// An application fee the agency prints inside the tag price (Arizona's $13 / $15, New Mexico's $7 / $13).
const isInsideFee = (c) => c.item === 'application fee' && (c.included_in_license_fee === true || /\balready inside\b|\bincluded in every draw license fee\b/i.test([c.name, c.agency_name, c.label].filter(Boolean).join(' ')));
const tagIncludesFee = (c) => /nonrefundable application fee/i.test(String(c.includes || ''));

/** The application fee inside this tag's printed price, or null. A state that marks its tags (includes) is read by the marks. */
function insideFeeFor(costs, tag, resWord, drawIds) {
  const marked = costs.some((c) => c.item === 'tag' && tagIncludesFee(c));
  if (marked && !tag.fee_inside) return null;
  return costs.find((c) => isInsideFee(c) && (c.residency === 'both' || c.residency === resWord) && toNumber(c.amount) !== null
    && (!c.species || !tag.species || String(c.species).split(/[;,]/).some((sp) => speciesMatches(tag.species, sp.trim())))
    // Where the fee names its draws, only a tag from one of those draws has it inside (not Arizona's hunter pool).
    && (marked || [...(c.draw_ids || []), ...(c.required_for || [])].some((d) => drawIds.some((x) => sameSeries(x, d))))) || null;
}

/** "each further one": a price for a second license or tag, never part of the first one's cost (Montana Antelope B). */
const isEachFurther = (c) => (c.required_for || []).some((r) => /\beach (further|additional)\b/i.test(String(r)));
/** The record says one of several licenses is enough (Arizona: General Hunting or Combination). */
const isEitherOr = (c) => /either this or|\(one of them\)|one license is needed/i.test(`${c.note || ''} ${c.required_for_words || ''}`);

/** The ages a price is printed for: "(14–17)", "(65+)", "(13 and under)", "(12 to 17)", "under 16", "at least 11 and under 18". */
function pricedAges(c) {
  const t = `${c.name || c.agency_name || (c.required_for || [])[0] || ''} | ${c.note || ''}`;
  let m = t.match(/\bat least (\d+) and under (\d+)\b/i);
  if (m) return [Number(m[1]), Number(m[2]) - 1];
  m = t.match(/\((?:ages? )?(\d+)\s*(?:[–-]|to)\s*(\d+)(?: yrs?)?\)/i);
  if (m) return [Number(m[1]), Number(m[2])];
  m = t.match(/\((\d+)\+\)/);
  if (m) return [Number(m[1]), Infinity];
  m = t.match(/\((\d+) and under\)/i);
  if (m) return [0, Number(m[1])];
  m = t.match(/\((?:youth )?under (\d+)(?: price)?\)/i);
  return m ? [0, Number(m[1]) - 1] : null;
}

/**
 * The same license or tag at the price the agency prints for this hunter's age, or null to keep the line as it is.
 * Only a price whose own words give its ages is used; with no age entered nothing changes.
 */
export function priceForAge(costs, c, resWord, age) {
  if (age === null || age === undefined || !['license', 'tag'].includes(c.item)) return null;
  const inside = (r) => r && age >= r[0] && age <= r[1];
  if (inside(pricedAges(c))) return null;
  const words = (x) => String(x.name || x.agency_name || (x.required_for || [])[0] || '').toLowerCase().replace(/\((?!regular|special)[^)]*\)/g, ' ')
    .replace(/\b(youth|junior|adult|resident|nonresident)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  // One yearly license to hunt, whatever it is bundled with (Arizona and Nevada print youth prices for the combination only).
  const general = (x) => words(x).replace(/\b(general|combination|hunt|hunting|and|fish|fishing)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const twins = costs.filter((x) => x !== c && x.item === c.item && (x.species || null) === (c.species || null) && toNumber(x.amount) !== null
    && (x.residency === 'both' || x.residency === resWord) && (x.price_option || null) === (c.price_option || null) && inside(pricedAges(x)));
  return twins.find((x) => words(x) === words(c)) || (c.item === 'license' && !c.species && /hunt/i.test(String(c.name || c.agency_name || '')) ? twins.find((x) => general(x) === general(c)) : null) || null;
}

export function costFor(bundle, hunt, residency, drawIds, stepDrawIds, opts = {}) {
  const costs = (bundle.planner && bundle.planner.costs) || [];
  const resWord = residency === 'R' ? 'resident' : 'nonresident';
  // A nonresident alien (not a U.S. citizen) is a nonresident, except that costs marked nonresident_alien_only are
  // theirs alone and take the place of the plain nonresident item of the same kind and species (Alaska).
  const alien = !!opts.alien && residency !== 'R';
  const ids = [...drawIds, ...stepDrawIds, hunt.hunt_id, hunt.join_key];
  const allDrawIds = [...new Set([...drawIds, ...stepDrawIds])];
  let items = [];
  const eachFurther = [];
  const conditional = [];
  const feesAsPrinted = allDrawIds.map((id) => bundle.drawsById.get(id)).filter(Boolean).map((d) => ({ draw_id: d.draw_id, fees: d.fees ?? null }));
  // A hunt_features line may name its costs (cost_ids / cost_keys, per residency); those are used as named.
  const f = hunt.features || {};
  const named = f.cost_ids || f.cost_keys || null;
  const listOf = (k) => (named && !Array.isArray(named) && Array.isArray(named[k]) && named[k].length ? named[k] : null);
  const namedIds = named ? (Array.isArray(named) ? named : ((alien && listOf('nonresident_alien')) || listOf(resWord) || listOf(residency) || [])) : null;
  if (namedIds && !namedIds.length) {
    // The state job looked at this hunt and tied no fee to it for this residency. That is an answer: nothing is
    // matched and added up in its place (Alaska's two years of application fees were).
    const other = listOf(residency === 'R' ? 'nonresident' : 'resident') || listOf(residency === 'R' ? 'NR' : 'R');
    const who = residency === 'R' ? 'nonresidents' : 'residents';
    return { known: false, not_applicable: !!other, fees_as_printed: feesAsPrinted,
      reason: other ? `the fees recorded for this hunt are for ${who} only` : `no ${resWord} fees are recorded for this hunt${f.cost_ids_note ? ` (${f.cost_ids_note})` : ''}` };
  }
  costs.forEach((printed, at) => {
    let c = printed;
    let i = at;
    if (!(c.residency === 'both' || c.residency === resWord)) return;
    if (c.nonresident_alien_only === true && !alien) return;
    if (namedIds) {
      if (!namedIds.includes(c.cost_id) && !namedIds.includes(c.cost_key)) return;
    } else {
      const req = c.required_for || [];
      if (!req.some((r) => ids.some((x) => x === r || sameSeries(x, r)))) return;
      if (c.species && !speciesMatches(hunt.species, c.species)) return;
    }
    // Named for this hunt but needed only in one case (Wyoming's archery license): listed apart, never added in.
    if (c.optional === true && namedIds && c.conditional) {
      conditional.push({ key: c.cost_id || null, item: c.item, name: c.name || c.agency_name || (c.required_for || [])[0] || c.item, amount: toNumber(c.amount), words: c.conditional, source: c.source || null });
      return;
    }
    const forAge = c.optional === true ? null : priceForAge(costs, c, resWord, opts.age);
    if (forAge) {
      c = forAge;
      i = costs.indexOf(c);
      if (items.some((x) => x.record_id === `${bundle.state}/planner.json#costs[${i}]`)) return; // two adult choices, one youth license
    }
    if (c.optional === true) return; // an optional point fee is shown with the point purchases, not added here
    const row = { nonresident_alien_only: c.nonresident_alien_only === true, item: c.item, name: c.name || c.agency_name || c.label || (c.required_for || []).find((r) => /\s/.test(String(r)) && /[a-z]/.test(String(r))) || (c.item ? `${c.item}${c.species ? ` (${c.species})` : ''}` : null) || c.note || (c.required_for || [])[0], note: c.note || null, required_for: c.required_for || [], species: c.species || null, amount: toNumber(c.amount), once_per_year: oncePerYear(c), key: c.cost_id || `${bundle.state}:${c.name || c.item}:${c.species || ''}:${resWord}`, source: c.source || null, record_id: `${bundle.state}/planner.json#costs[${i}]` };
    // Read here, kept off the row's own fields: how the record describes itself.
    Object.defineProperty(row, 'fee_inside', { value: tagIncludesFee(c) });
    Object.defineProperty(row, 'either_or', { value: isEitherOr(c) });
    Object.defineProperty(row, 'exact_draw', { value: (c.required_for || []).some((r) => ids.includes(r)) });
    if (isEachFurther(c)) eachFurther.push(row); else items.push(row);
  });
  // Lines the hunt's record names for one case only (New Mexico's habitat stamp on federal land, Wyoming's pheasant permit).
  const only = f.conditional_cost_ids;
  for (const id of (only && (only[resWord] || only[residency])) || []) {
    const c = costs.find((x) => x.cost_id === id);
    if (c && !conditional.some((x) => x.key === id)) conditional.push({ key: id, item: c.item, name: c.name || c.agency_name || c.item, amount: toNumber(c.amount), words: [`Needed only ${only.when}.`, only.note].filter(Boolean).join(' '), source: c.source || null });
  }
  if (!namedIds) {
    // The same application fee recorded for two years of one drawing is one fee: this hunt's own year is kept.
    const plain = (x) => `${x.species || ''}|${String(x.name || '').replace(/\b\d{4}\b/g, '')}`;
    items = items.filter((x) => x.item !== 'application fee' || x.exact_draw || !items.some((y) => y !== x && y.item === x.item && y.exact_draw && plain(y) === plain(x)));
  }
  if (alien) {
    const alienKinds = new Set(items.filter((x) => x.nonresident_alien_only).map((x) => `${x.item}|${x.species || ''}`));
    items = items.filter((x) => x.nonresident_alien_only || !alienKinds.has(`${x.item}|${x.species || ''}`));
  }
  if (!items.length) return { known: false, reason: bundle.planner ? `HuntPlan has no ${resWord} fees recorded for this hunt's drawing` : 'HuntPlan has no fees recorded for this state', fees_as_printed: feesAsPrinted };
  // Several licenses named for one hunt are choices, not all needed (Montana: Big Game Combination or Elk
  // Combination). The lowest is counted and the others are listed as "or". Where no hunt names its licenses, only
  // those whose record says "either this or" are choices (Arizona's General or Combination license).
  const isPrereq = (x) => /prerequisite|conservation|base hunting|every hunting license/i.test(`${x.name} ${x.note || ''} ${(x.required_for || []).join(' ')}`);
  // Only items the agency calls a license can be alternatives; fees, permits, stamps and validations are all added.
  const choiceLicenses = items.filter((x) => /^licen[cs]e$/i.test(String(x.item || '')) && x.amount !== null && !isPrereq(x) && (namedIds || x.either_or));
  const alternatives = choiceLicenses.length > 1 ? [...choiceLicenses].sort((a, b) => a.amount - b.amount).slice(1) : [];
  const counted = items.filter((x) => !alternatives.includes(x));
  const total = (list) => { const n = cents(list.reduce((a, x) => a + (x.amount || 0), 0)); return { total: n, words: money(n), items: list }; };
  const base = {
    known: true, items: counted, or_instead: alternatives.length ? alternatives.map((x) => ({ ...x, words: `or ${x.name} (${money(x.amount)})` })) : [], fees_as_printed: feesAsPrinted,
    ...(eachFurther.length ? { each_further: eachFurther } : {}), ...(conditional.length ? { conditional } : {}), computed_label: costLabel(bundle.agency),
  };
  const timing = bundle.planner.fee_timing;
  const kinds = allDrawIds.map((id) => String((bundle.drawsById.get(id) || {}).kind || '').toLowerCase()).filter(Boolean);
  const drawn = kinds.length ? kinds.some((k) => k === 'draw' || k === 'second draw') : String(hunt.season_type || '').toLowerCase() === 'controlled';
  if (!Array.isArray(timing) || !timing.length || !drawn) {
    return { ...base, to_apply: total(counted.filter((x) => x.item !== 'tag')), if_drawn: total(counted.filter((x) => x.item === 'tag')) };
  }
  // With the agency's own timing: each fee goes where the agency charges it. A tag price with the application fee
  // inside it is two charges, the fee and the rest.
  const part = (x, of, over = {}) => {
    const t = feeTimingFor(timing, of, allDrawIds);
    // "At purchase" doesn't say before or after the drawing, so, like "not stated", the fee stays where its item puts
    // it: a license is bought to apply, a tag once drawn (New Mexico's bear and turkey licenses, California's pig tags).
    const byItem = x.item === 'tag' ? 'if_drawn' : 'to_apply';
    const paid = t.charged === 'with application' ? 'to_apply' : t.charged === 'only if drawn' ? 'if_drawn' : byItem;
    return { ...x, charged: t.charged, refundable: t.refundable, timing_source: t.source, paid, ...over };
  };
  const parts = counted.flatMap((x) => {
    const fee = x.item === 'tag' ? insideFeeFor(costs, x, resWord, allDrawIds) : null;
    const amount = fee ? toNumber(fee.amount) : null;
    if (!fee || x.amount === null || x.amount <= amount) return [part(x, x)];
    const feeRow = { key: fee.cost_id, species: fee.species || null, once_per_year: false };
    const said = `${bundle.agency} prints ${money(x.amount)} with the ${money(amount)} application fee in it.`;
    return [
      part({ ...x, item: 'application fee', name: `Application fee (inside the price of ${x.name})`, amount, key: `${x.key}#application-fee`, note: said, source: fee.source || x.source, once_per_year: false }, feeRow, { inside: x.key }),
      part({ ...x, amount: cents(x.amount - amount), note: said }, x, { less_application_fee: amount }),
    ];
  });
  const upfront = parts.filter((x) => x.paid === 'to_apply');
  const notStated = parts.filter((x) => x.charged === 'not stated').map((x) => x.name);
  return {
    ...base, fee_timing_used: true,
    to_apply: {
      ...total(upfront),
      // What comes back if you don't draw, what doesn't, and what the agency doesn't say. The three add up to the total.
      refunded_if_not_drawn: total(upfront.filter((x) => x.refundable === true)),
      kept_if_not_drawn: total(upfront.filter((x) => x.refundable === false)),
      refund_not_stated: total(upfront.filter((x) => x.refundable === null)),
    },
    if_drawn: total(parts.filter((x) => x.paid === 'if_drawn')),
    timing_not_stated: notStated,
  };
}

/** "$577 of that can be refunded if you don't draw", or null when nothing is refunded or the agency's timing isn't loaded. */
export function refundWords(cost) {
  const r = cost && cost.known && cost.to_apply.refunded_if_not_drawn;
  return r && r.total > 0 ? `${r.words} of that can be refunded if you don't draw` : null;
}

/**
 * Everything about one hunt for one hunter. `ctx`: { hunter, residency?, today, pointsOverride? }.
 * Every part names the records it came from (record_ids).
 */
export function evaluateHunt(bundle, hunt, ctx = {}) {
  const hunter = ctx.hunter || null;
  const alien = isNonresidentAlien(hunter, ctx.residency);
  const residency = alien ? 'NR' : (ctx.residency || residencyFor(hunter, bundle.state) || 'NR');
  const today = ctx.today || new Date().toISOString().slice(0, 10);
  const agency = bundle.agency;
  const main = mainDraws(bundle, hunt, residency);
  const drawIds = main.map((d) => d.draw_id);
  const steps = stepsFor(bundle, hunt, residency);
  const stepDrawIds = [...new Set(steps.steps.filter((s) => s.draw_id).map((s) => s.draw_id))];
  const ps = pointSystemFor(bundle, hunt, residency, drawIds);
  const model = modelFor(ps.system);
  const points = ctx.pointsOverride !== undefined ? ctx.pointsOverride : hunterPoints(hunter, bundle.state, ps.system, hunt.species);
  const pools = poolsFor(bundle, hunt, residency, drawIds);
  const chance = model.chance(pools, points, agency);
  if (!ps.system) {
    // No point system recorded: the table is shown as printed, but no line is matched to the hunter's points.
    chance.pools.forEach((r, i) => {
      if (r.status !== 'points_not_entered') return;
      r.status = 'no_point_system_recorded';
      const why = ps.why === 'none_covers_hunt' ? `no point system covers this hunt (reason: ${ps.reason})` : (ps.reason || 'no point system is recorded');
      r.no_point_system = { why: ps.why || null, reason: ps.reason || null };
      r.words = `${agency} prints this drawing by point level${r.printed_levels ? ` (${r.printed_levels.from} to ${r.printed_levels.to})` : ''}, but ${why}, so HuntPlan does not match your points to a line.${pools[i] && pools[i].no_odds_reason ? ` ${pools[i].no_odds_reason}` : ''}`;
    });
  }
  // A general season or first-come tag that goes through a drawing (California's C zones) is marked as such: its
  // figure is how many applicants got a tag, not a draw chance.
  const kinds = main.map((d) => String((bundle.drawsById.get(d.draw_id) || {}).kind || '').toLowerCase());
  const general = String(hunt.season_type || '').toLowerCase() === 'general' || /\bgeneral seasons?\b/i.test(String(hunt.name || ''))
    || kinds.some((k) => /first-come/.test(k));
  // A general-season license drawn with points (Montana's nonresident combination) is a real draw chance; it is
  // marked only where every applicant drew, or where the sale is first come.
  const firstCome = kinds.some((k) => /first-come/.test(k));
  for (const r of chance.pools) {
    if (!general || !['by_point_level', 'overall_only'].includes(r.status)) continue;
    if (!firstCome && !r.all_applicants_drew) continue;
    r.season_kind = firstCome ? 'first come' : 'general season';
    r.not_a_draw_chance = true;
    r.words = `${r.season_kind === 'first come' ? 'First-come tag' : 'General season tag'}: ${r.words} This is not a draw chance.`;
  }
  const prim = chance.primary;
  const lowestPool = prim && prim.lowest_point_level_drawn !== null && prim.lowest_point_level_drawn !== undefined ? prim : chance.pools.find((p) => p.lowest_point_level_drawn !== null && p.lowest_point_level_drawn !== undefined);
  const years = model.yearsUntil(ps.system, points, lowestPool ? lowestPool.lowest_point_level_drawn : null, agency, lowestPool ? lowestPool.odds_year : null, { noSystemReason: ps.system ? null : (ps.why === 'none_covers_hunt' ? `no point system covers this hunt (reason: ${ps.reason})` : ps.reason),
    noPointsState: stateHasNoPoints(bundle.planner) ? (STATE_NAMES[bundle.state] || bundle.state) : null });
  // Earlier years only: the year the chance above is read from is not repeated.
  const earlier = earlierYears(bundle, hunt, residency).filter((y) => !prim || y.year !== prim.odds_year);

  // Steps that are a drawing of their own (Montana's nonresident combination first): its own chance and system.
  const stepDraws = stepDrawIds.map((id) => {
    const rec = bundle.drawsById.get(id) || null;
    const sps = pointSystemFor(bundle, hunt, residency, [id], { huntOwn: false });
    const sm = modelFor(sps.system);
    const spoints = hunterPoints(hunter, bundle.state, sps.system, hunt.species);
    const spools = historyPools(bundle, { draw_id: id, species: hunt.species }, residency);
    const sc = sm.chance(spools, spoints, agency);
    const kind = rec ? rec.kind || null : null;
    if (kind && /over the counter|first-come/.test(kind)) {
      sc.primary = { status: 'no_drawing', chance_pct: null, words: `${agency} sells this ${kind === 'first-come' ? 'first come' : 'over the counter'}; there is no drawing.` };
      sc.pools = [];
    }
    return {
      draw_id: id, kind, name: rec ? rec.name : null, system_id: sps.system ? sps.system.system_id : null, system_reason: sps.reason || null,
      points: spoints, chance: sc.primary, pools: sc.pools, deadline: nextDraw(bundle, id, today),
      not_combined: 'HuntPlan does not multiply this chance with the hunt\'s own: the agency prints them separately.',
      earlier_years: earlierYears(bundle, hunt, residency, { draw_id: id }).filter((y) => !sc.primary || y.year !== sc.primary.odds_year),
    };
  });

  const deadlines = [...new Set([...drawIds, ...stepDrawIds])].map((id) => nextDraw(bundle, id, today));
  const cost = costFor(bundle, hunt, residency, drawIds, stepDrawIds, { alien, age: toNumber(hunter && hunter.age) });
  const open = openTo(bundle, hunt, residency);
  const otc = otcFor(bundle, hunt, residency);
  const weapon = weaponCheck(hunt, hunter ? hunter.weapons : []);
  const youth = youthCheck(hunt, hunter);
  const recordIds = {
    hunts: hunt.refs.hunts,
    odds: chance.pools.map((p) => p.pool_ref).filter(Boolean),
    draws: [...new Set([...drawIds, ...stepDrawIds])].map((id) => `${bundle.state}/draws.json:${id}`),
    planner: [ps.system ? `${bundle.state}/planner.json:point_systems:${ps.system.system_id}` : null, hunt.features ? `${bundle.state}/planner.json:hunt_features:${hunt.join_key}` : null,
      ...(cost.items || []).map((c) => c.record_id), ...earlier.map((e) => e.record_id)].filter(Boolean),
  };
  return {
    record_id: hunt.record_id, state: bundle.state, agency, hunt_id: hunt.hunt_id, species: hunt.species, species_group: hunt.species_group,
    name: hunt.name, area_text: hunt.area_text, residency, residency_words: alien ? 'nonresident (nonresident alien: not a U.S. citizen)' : RESIDENCY_WORDS[residency],
    residency_detail: alien ? 'nonresident_alien' : null, open, otc, weapon, youth,
    main_draws: main.map((d) => ({ draw_id: d.draw_id, application_code: d.application_code ?? null, choice_note: d.choice_note ?? null })),
    if_you_qualify: huntDraws(bundle, hunt, residency).if_eligible.map((d) => ({ draw_id: d.draw_id, name: (bundle.drawsById.get(d.draw_id) || {}).name || null, who_can_apply: (bundle.drawsById.get(d.draw_id) || {}).who_can_apply || null, record_id: `${bundle.state}/draws.json:${d.draw_id}` })),
    also_as_a_later_choice: huntDraws(bundle, hunt, residency).as_later_choice.map((d) => ({ draw_id: d.draw_id, choice_note: d.choice_note || null, record_id: `${bundle.state}/draws.json:${d.draw_id}` })),
    also_valid_by: huntDraws(bundle, hunt, residency).also_valid.map((d) => ({ draw_id: d.draw_id, choice_note: d.choice_note || null, record_id: `${bundle.state}/draws.json:${d.draw_id}` })),
    points_only_draws: huntDraws(bundle, hunt, residency).points_only.map((d) => ({ draw_id: d.draw_id, choice_note: d.choice_note || null, record_id: `${bundle.state}/draws.json:${d.draw_id}` })),
    if_not_drawn: huntDraws(bundle, hunt, residency).later.map((d) => ({ draw_id: d.draw_id, name: (bundle.drawsById.get(d.draw_id) || {}).name || null, deadline: nextDraw(bundle, d.draw_id, today) })),
    point_system: ps.system ? { system_id: ps.system.system_id, kind: ps.system.kind, agency_name: ps.system.agency_name || null, describe: model.describe(ps.system, agency), entries: model.entries(ps.system, points), split: ps.system.how_tags_are_split || null, first_choice_only: ps.system.first_choice_only ?? null, waiting_period_years: ps.system.waiting_period_years ?? null, buy_without_applying: ps.system.buy_without_applying || null, source: ps.system.source || null } : null,
    point_system_reason: ps.reason || null,
    point_system_why: ps.why || null,
    points, chance: prim, pools: chance.pools, years_until: years, earlier_years: earlier,
    steps: steps.steps, key_steps: keySteps(steps.steps), steps_not_recorded: steps.not_recorded, steps_note: steps.steps_note, step_draws: stepDraws,
    deadlines, cost, season_months: hunt.season_months, season_text: hunt.season_dates.map((s) => s.text || `${s.open} - ${s.close}`).filter(Boolean),
    features: hunt.features, hunt_year: hunt.year, record_ids: recordIds,
  };
}
