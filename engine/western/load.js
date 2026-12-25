// Copied from jemmons25/ORHUNTPLAN planner/load.js at e5042e0983062a9e9309e6dc553feb8d02398418 by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Reads each state's app files (state-data/<st>/app/*.json) and its planner.json, checks planner.json against
// _shared/PLANNER_FORMAT.md, and reports what is missing per state instead of failing.
import { fs, path, fileURLToPath, process } from './node-shim.js'; // website: was the three node imports (scripts/sync-western-planner.mjs)
import { stateHasNoPoints, huntWeapons, seasonRanges, monthsOf, speciesGroup, speciesMatches, toNumber, residencyMatches } from './normalize.js';
import { plannerShape, nullReasonFor } from './planner_shapes.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_APP_ROOTS = [path.join(HERE, '..', 'state-data', '{st}', 'app')];
// Where a state's draws files with `requires` live when its app folder has no draws.json yet
// (<ST>HUNTPLAN/data/<ST>_<year>_draws.json); every year's file found is read, and the report names them.
export const DEFAULT_DRAWS_FALLBACK_ROOTS = [path.join(HERE, '..', '..', 'huntplan-states', '{ST}HUNTPLAN', 'data')];
export const DEFAULT_PLANNER_ROOT = process.env.HUNTPLAN_PLANNER_ROOT || path.join(HERE, '..', '..', 'huntplan-states', '_planner');

export const POINT_KINDS = ['none', 'preference', 'bonus', 'bonus_squared', 'weighted', 'hybrid', 'loyalty', 'other'];
// PLANNER_FORMAT "History match words": the three original words plus "same code, description reworded" (the
// agency's code is unchanged and only a qualifier was added; both descriptions are kept on the record).
const HISTORY_MATCH = ['same code and description', 'same code, description reworded', "renumbered (agency's crosswalk)", 'not matched'];
const COST_ITEMS = ['license', 'application fee', 'point fee', 'tag', 'fee', 'permit', 'stamp', 'validation', 'other'];
// party_rule.method words the engine reads (plan.js partyPoints); a party_rule with kind "all_or_none" and no
// method (Idaho, New Mexico: no points, the party is drawn together) needs none.
// When a fee is charged (planner.json fee_timing[].charged); evaluate.js feeTimingFor reads the same words.
const FEE_CHARGED = ['with application', 'only if drawn', 'at purchase', 'not stated'];
const PARTY_METHODS = ['average', 'average_rounded', 'average_truncated', 'lowest', 'not allowed'];
const ENTRY_KEYS = ['square', 'per_point', 'plus', 'add_points_before', 'per_ticket'];
const LIMIT_KINDS = ['bars', 'if_then', 'one_of', 'one_of_classes', 'one_weapon_per_species', 'words_only', 'max_applications'];
// planner.json application_limits: a cap on how many applications a hunter may send (Alaska: six per species).
const APP_LIMIT_KINDS = ['max_applications', 'application_limits'];
// Words the state files use that are one of the above with a qualifier ("license (needed to apply)", "habitat stamp").
const COST_ITEM_RE = /^(license|licence|qualifying license|application fee|point fee|program fee|tag|fee|permit|stamp|habitat stamp|validation)\b/i;
export const FEATURE_FIELDS = ['species', 'weapon', 'season_months', 'bag', 'trophy_or_quality', 'public_land_pct_published',
  'harvest_success_published', 'wilderness', 'otc', 'youth_only', 'source'];

function fill(template, st) {
  return template.replace(/\{st\}/g, st.toLowerCase()).replace(/\{ST\}/g, st.toUpperCase());
}

function readJson(file) {
  if (!file || !fs.existsSync(file)) return { ok: false, missing: true, file };
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(file, 'utf8')), file };
  } catch (e) {
    return { ok: false, missing: false, file, error: `could not be read as JSON (${String(e.message).slice(0, 120)})` };
  }
}

function findFile(roots, st, name) {
  const tried = [];
  for (const root of roots) {
    const file = path.join(fill(root, st), name);
    tried.push(file);
    if (fs.existsSync(file)) return { file, tried };
  }
  return { file: null, tried };
}

function recordsOf(data) {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.records)) return data.records;
  return [];
}

/** The agency's name, from the agency's own labels in the files (never typed in here). */
function agencyFrom(planner, odds, draws, hunts = []) {
  if (planner && typeof planner.agency === 'string') return planner.agency;
  for (const o of odds) {
    const m = String(o.computed_label || '').match(/Not published by (.+?)\.?$/);
    if (m) return m[1];
  }
  if (draws && typeof draws.agency === 'string') return draws.agency;
  // The agency's full name as its own records write it (for example "California Department of Fish and Wildlife").
  const re = /\b((?:[A-Z][a-z]+ )+(?:Department|Division) of (?:Fish|Wildlife|Game)(?: (?:and|&) (?:Fish|Wildlife|Game))?(?:,? (?:Wildlife|Fish)? ?(?:and|&) Parks)?)\b/g;
  const counts = new Map();
  for (const text of [JSON.stringify(odds.slice(0, 400)), JSON.stringify(recordsOf(draws).slice(0, 100)), JSON.stringify(hunts.slice(0, 2000))]) {
    for (const m of text.matchAll(re)) counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

// ---------------------------------------------------------------------------------------------------------
// planner.json check

function walkComputed(node, where, problems) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((n, i) => walkComputed(n, `${where}[${i}]`, problems)); return; }
  const hasComputed = node.computed === true || Object.keys(node).some((k) => /_computed$/.test(k) && node[k] !== null && node[k] !== undefined);
  if (hasComputed && !node.computed_label) problems.push(`${where}: a worked-out figure has no computed_label`);
  for (const [k, v] of Object.entries(node)) if (v && typeof v === 'object') walkComputed(v, `${where}.${k}`, problems);
}

/**
 * Checks a planner.json object against PLANNER_FORMAT.md. Returns { problems, warnings }: problems break a
 * rule of the format; warnings are gaps the planner works around (it says "not published" instead).
 */
export function validatePlanner(planner, huntIds = null, opts = {}) {
  const problems = [];
  const warnings = [];
  const notes = [];
  if (!planner || typeof planner !== 'object') return { problems: ['planner.json is not an object'], warnings, notes };
  // A state with no points at all (Alaska, Idaho, New Mexico): years-until reads "No points in <state>", so a
  // missing points_per_year_max is not a gap there.
  const noPoints = stateHasNoPoints(planner);
  for (const key of ['state', 'point_systems', 'history', 'costs', 'hunt_features', 'gaps']) {
    if (!(key in planner)) problems.push(`planner.json has no "${key}"`);
  }
  for (const key of ['point_systems', 'history', 'costs', 'hunt_features', 'gaps']) {
    if (key in planner && !Array.isArray(planner[key])) problems.push(`planner.json "${key}" is not a list`);
  }
  (planner.point_systems || []).forEach((ps, i) => {
    const w = `point_systems[${i}] ${ps && ps.system_id ? ps.system_id : ''}`.trim();
    if (!ps || typeof ps !== 'object') { problems.push(`${w}: not an object`); return; }
    if (!ps.system_id || (opts.shaped && ps._assigned)) { if (!opts.shaped) problems.push(`${w}: no system_id`); }
    if (!POINT_KINDS.includes(ps.kind)) problems.push(`${w}: kind "${ps.kind}" is not one of ${POINT_KINDS.join(', ')}`);
    if (!ps.applies_to || typeof ps.applies_to !== 'object') problems.push(`${w}: no applies_to`);
    else if (!['resident', 'nonresident', 'both'].includes(ps.applies_to.residency)) problems.push(`${w}: applies_to.residency must be resident, nonresident or both`);
    if (!Array.isArray(ps.source) || !ps.source.length) problems.push(`${w}: no source (file, page, quote)`);
    else ps.source.forEach((s, j) => { if (!s || !s.file || !s.quote) problems.push(`${w}: source[${j}] needs file and quote`); });
    if (ps.how_tags_are_split !== undefined && ps.how_tags_are_split !== null) {
      if (!Array.isArray(ps.how_tags_are_split)) problems.push(`${w}: how_tags_are_split is not a list`);
      else {
        const shares = ps.how_tags_are_split.map((s) => toNumber(s && s.share_pct));
        const total = shares.reduce((a, n) => a + (n || 0), 0);
        // A share printed as a maximum ("a maximum of 20%", Arizona), or a remainder stated in words (rest_of_tags),
        // is not expected to add to 100%.
        const qualified = ps.how_tags_are_split.some((s) => s && (s.share_qualifier || s.share_is_maximum === true)) || !!(ps.rest_of_tags && (ps.rest_of_tags.words || ps.rest_of_tags.by));
        if (shares.length && shares.every((n) => n !== null) && !qualified && Math.abs(total - 100) > 0.01) warnings.push(`${w}: tag shares add to ${total}%, not 100%`);
        if (shares.some((n) => n === null)) warnings.push(`${w}: a tag share has no percent (the agency's words are shown instead)`);
      }
    } else if (['preference', 'hybrid', 'weighted'].includes(ps.kind)) warnings.push(`${w}: no how_tags_are_split (the split is shown as not recorded)`);
    if (ps.kind !== 'none' && !noPoints && (ps.points_per_year_max === undefined || ps.points_per_year_max === null)) warnings.push(`${w}: no points_per_year_max, so "years until your points reach it" cannot be counted`);
    const pr = ps.party_rule;
    if (pr && typeof pr === 'object' && pr.method !== undefined && !PARTY_METHODS.includes(pr.method)) warnings.push(`${w}: party_rule.method "${pr.method}" is not one of ${PARTY_METHODS.join(', ')} (points are shown per hunter)`);
    const ef = ps.entries_formula;
    if (ef && typeof ef === 'object') {
      if (!ENTRY_KEYS.some((k) => k in ef)) warnings.push(`${w}: entries_formula has none of ${ENTRY_KEYS.join(', ')}`);
      for (const k of ['per_point', 'plus', 'add_points_before', 'per_ticket']) if (k in ef && ef[k] !== null && !Number.isFinite(Number(ef[k]))) warnings.push(`${w}: entries_formula.${k} is not a number`);
      if ('square' in ef && typeof ef.square !== 'boolean') warnings.push(`${w}: entries_formula.square is not true or false`);
    }
    for (const k of ['first_choice_only', 'buy_without_applying', 'points_lost_when', 'waiting_period_years']) {
      if (!(k in ps)) warnings.push(`${w}: no ${k}`);
    }
  });
  // fee_timing (optional): when each cost is charged and whether it comes back, each claim with the agency's quote.
  if (planner.fee_timing !== undefined) {
    if (!Array.isArray(planner.fee_timing)) problems.push('planner.json "fee_timing" is not a list');
    else {
      const costIds = new Set((Array.isArray(planner.costs) ? planner.costs : []).map((c) => c && c.cost_id));
      planner.fee_timing.forEach((x, i) => {
        const w = `fee_timing[${i}]`;
        if (!x || typeof x !== 'object') { problems.push(`${w}: not an object`); return; }
        if (!FEE_CHARGED.includes(x.charged)) problems.push(`${w}: charged "${x.charged}" is not one of ${FEE_CHARGED.join(', ')}`);
        if (![true, false, null].includes(x.refundable_if_not_drawn)) problems.push(`${w}: refundable_if_not_drawn must be true, false or null`);
        if (!(x.cost_ids || []).length && !(x.draw_ids || []).length) problems.push(`${w}: names no cost_ids or draw_ids`);
        if (x.charged !== 'not stated' && !x.quote) warnings.push(`${w}: no quote from the agency`);
        for (const id of x.cost_ids || []) if (!costIds.has(id)) warnings.push(`${w}: no cost "${id}"`);
      });
    }
  }
  (planner.history || []).forEach((h, i) => {
    const w = `history[${i}] ${h && (h.hunt_id || h.draw_id) || ''}`.trim();
    if (h && !h.hunt_id && h.match === 'not matched' && !h.draw_id) return; // kept by the state job as a record; not shown
    if (!h || (!h.hunt_id && !h.draw_id)) problems.push(`${w}: needs hunt_id (or draw_id for a license drawing)`);
    if (h && !['resident', 'nonresident', 'combined'].includes(h.residency)) problems.push(`${w}: residency must be resident, nonresident or combined`);
    if (h && h.match && !HISTORY_MATCH.includes(h.match)) warnings.push(`${w}: match "${h.match}" is not one of the format's words`);
    if (h && h.match === "renumbered (agency's crosswalk)" && !h.crosswalk_source && !(h.crosswalk && (h.crosswalk.file || h.crosswalk.source))) warnings.push(`${w}: renumbered, but no crosswalk_source (or crosswalk.file) names the agency's crosswalk`);
    if (h && !Array.isArray(h.years)) problems.push(`${w}: years is not a list`);
    (h && h.years || []).forEach((y, j) => {
      if (!y || !Number.isFinite(Number(y.year))) problems.push(`${w}: years[${j}] has no year`);
      if (y && !y.source) problems.push(`${w}: years[${j}] has no source`);
    });
    if (huntIds && h && h.hunt_id && !huntIds.has(String(h.hunt_id))) problems.push(`${w}: hunt_id not in hunts.json`);
  });
  (planner.costs || []).forEach((c, i) => {
    const w = `costs[${i}] ${c && c.item || ''}`.trim();
    if (!c || !['resident', 'nonresident', 'both'].includes(c.residency)) problems.push(`${w}: residency must be resident, nonresident or both`);
    if (c && !COST_ITEMS.includes(c.item) && !COST_ITEM_RE.test(String(c.item || ''))) warnings.push(`${w}: item "${c.item}" is not one of ${COST_ITEMS.join(', ')}`);
    if (c && toNumber(c.amount) === null) (c.amount_null_reason ? warnings : problems).push(`${w}: amount is not a number${c.amount_null_reason ? ` (${c.amount_null_reason})` : ''}`);
    if (c && !c.source) problems.push(`${w}: no source`);
  });
  (planner.same_year_limits || []).forEach((l, i) => {
    const w = `same_year_limits[${i}] ${l && l.limit_id || ''}`.trim();
    if (!l || !LIMIT_KINDS.includes(l.kind)) warnings.push(`${w}: kind "${l && l.kind}" is not one of ${LIMIT_KINDS.join(', ')}; it is not applied`);
    else if (l.kind === 'one_weapon_per_species' && !(l.species || []).length) warnings.push(`${w}: one_weapon_per_species names no species; it is not applied`);
    else if (l.kind === 'one_of' && !(l.hunt_ids || []).length && !(l.draw_ids || []).length) warnings.push(`${w}: one_of names no hunt_ids or draw_ids; it blocks nothing`);
  });
  // application_limits: caps on how many applications may be sent (kind max_applications).
  (planner.application_limits || []).forEach((l, i) => {
    const w = `application_limits[${i}] ${l && l.limit_id || ''}`.trim();
    if (!l || !APP_LIMIT_KINDS.includes(l.kind)) { warnings.push(`${w}: kind "${l && l.kind}" is not one of ${APP_LIMIT_KINDS.join(', ')}; it is not applied`); return; }
    if (toNumber(l.max) === null) warnings.push(`${w}: max is not a number; the cap is shown as words only`);
    if (!l.agency_words && !(l.source && l.source.quote)) problems.push(`${w}: no agency_words or source quote`);
    const structured = ['hunt_ids', 'draw_ids', 'units'].some((k) => Array.isArray(l[k]) && l[k].length) || l.scope_complete === true;
    if (!structured) notes.push(`${w}: its hunts are named only in words (${typeof l.applies_to === 'string' ? l.applies_to : 'no applies_to'}); shown with the agency's quote, not applied (add hunt_ids, draw_ids or units to apply it)`);
  });
  const systemIds = new Set((planner.point_systems || []).map((ps) => ps && ps.system_id).filter(Boolean));
  (planner.hunt_features || []).forEach((f, i) => {
    const w = `hunt_features[${i}] ${f && f.hunt_id || ''}`.trim();
    if (!f || !f.hunt_id) { problems.push(`${w}: no hunt_id`); return; }
    const named = f.point_system_id && typeof f.point_system_id === 'object' ? Object.values(f.point_system_id) : [f.point_system_id];
    for (const id of named) if (id && !systemIds.has(id)) problems.push(`${w}: point_system_id ${id} is not in point_systems`);
    if (huntIds && !huntIds.has(String(f.hunt_id))) problems.push(`${w}: hunt_id not in hunts.json`);
    // A null field's reason may be in null_reasons { field }, <field>_null_reason / <field>_reason, or null_reason.
    for (const k of FEATURE_FIELDS) {
      if (!(k in f)) warnings.push(`${w}: no "${k}" field`);
      else if (f[k] === null && k !== 'source' && !nullReasonFor(f, k)) warnings.push(`${w}: "${k}" is null with no reason`);
    }
    if (!f.source) problems.push(`${w}: no source`);
  });
  walkComputed(planner, 'planner.json', problems);
  return { problems, warnings, notes };
}

// ---------------------------------------------------------------------------------------------------------
// Joining hunts and odds

function oddsSignature(o) {
  return JSON.stringify([o.residency, o.pool, o.odds_year, o.applicants_first_choice, o.tags_available, o.tags_drawn_first_choice,
    o.odds_pct_published, o.lowest_point_level_drawn, (o.by_point_level || []).map((r) => [r.point_level, r.applicants, r.drawn, r.odds_pct_published]),
    o.no_odds_reason, o.extra && (o.extra.drawing || o.extra.pool_printed || null)]);
}

function dedupeOdds(list) {
  const seen = new Map();
  for (const item of list) {
    const sig = oddsSignature(item.record);
    if (seen.has(sig)) seen.get(sig).also.push(item.ref);
    else seen.set(sig, { ...item, also: [] });
  }
  return [...seen.values()];
}

function joinKeyOf(rec, joinKey) {
  if (joinKey && joinKey !== 'hunt_id' && rec.extra && rec.extra[joinKey] !== undefined && rec.extra[joinKey] !== null) return String(rec.extra[joinKey]);
  return String(rec.hunt_id);
}

function makeHunt(st, lines, oddsItems, recordId, note, opts = {}) {
  const first = lines[0].record;
  // Several hunt years under one key (Alaska keeps its 2026 and 2027 record of one hunt number): the newest year's
  // lines give the hunt's units, area and season; draws come from every year (a closed one is dropped when read).
  const current = opts.yearsUnderOneKey ? lines.filter((l) => l.record.year === first.year) : lines;
  const units = [...new Set(current.flatMap((l) => l.record.units || []))];
  const seasonDates = current.flatMap((l) => l.record.season_dates || []);
  const merged = { ...first, units, season_dates: seasonDates };
  const weapons = huntWeapons(merged);
  const ranges = seasonRanges(merged);
  const draws = [];
  const seenDraw = new Set();
  for (const l of lines) for (const d of l.record.draws || []) {
    const key = `${d.draw_id}|${d.residency || ''}|${d.application_code || ''}`;
    if (!seenDraw.has(key)) { seenDraw.add(key); draws.push(d); }
  }
  const odds = { R: [], NR: [], combined: [] };
  for (const item of dedupeOdds(oddsItems)) {
    const r = item.record.residency;
    const bucket = r === 'R' || r === 'NR' ? r : 'combined';
    odds[bucket].push({ ...item.record, _ref: item.ref, _also: item.also });
  }
  return {
    record_id: recordId,
    state: st,
    year: first.year,
    hunt_id: String(first.hunt_id),
    join_key: lines[0].key,
    species: first.species,
    species_group: speciesGroup(first.species),
    name: first.name,
    units,
    area_text: [...new Set(current.map((l) => l.record.area_text).filter(Boolean))].join('; ') || null,
    weapon_text: first.weapon ?? null,
    weapons: weapons.classes,
    weapons_unclear: weapons.unclear,
    weapon_texts: weapons.texts,
    season_dates: seasonDates,
    season_ranges: ranges,
    season_months: monthsOf(ranges),
    season_type: first.season_type,
    bag_limit: first.bag_limit,
    tags_total: toNumber(first.tags_total),
    tags_resident: toNumber(first.tags_resident),
    tags_nonresident: toNumber(first.tags_nonresident),
    closed_to_nonresidents: first.closed_to_nonresidents ?? null,
    closed_to_residents: first.closed_to_residents === true,
    youth: first.youth ?? (first.extra && first.extra.youth_only !== undefined ? { youth_only: !!first.extra.youth_only, from: 'extra.youth_only' } : null),
    draws,
    steps_note: first.steps_note || null,
    description: first.description || null,
    odds,
    features: null,
    history: [],
    lines: lines.length > 1 ? lines.map((l) => ({ ref: l.ref, year: l.record.year ?? null, units: l.record.units, area_text: l.record.area_text, season_dates: l.record.season_dates })) : null,
    years_in_records: opts.yearsUnderOneKey ? [...new Set(lines.map((l) => l.record.year))] : null,
    join_note: note || null,
    source: first.source || null,
    refs: { hunts: lines.map((l) => l.ref), odds: oddsItems.map((o) => o.ref) },
    raw: first,
  };
}

/** Joins hunts.json and odds.json the way the export does (one key), keeping a hunt printed on several lines as one hunt. */
export function joinHunts(st, huntsFile, oddsFile) {
  const notes = [];
  const huntRecs = recordsOf(huntsFile);
  const oddsRecs = recordsOf(oddsFile);
  const hKey = huntsFile && huntsFile.join_key_used;
  const oKey = oddsFile && oddsFile.join_key_used;
  const groups = new Map();
  huntRecs.forEach((rec, i) => {
    const key = joinKeyOf(rec, hKey);
    const g = `${key}|${String(rec.species || '').toLowerCase()}`;
    if (!groups.has(g)) groups.set(g, { key, lines: [], odds: [] });
    groups.get(g).lines.push({ record: rec, ref: `${st}/hunts.json#${i}`, key });
  });
  const unmatched = [];
  const byKeyIndex = new Map();
  for (const [g, v] of groups) {
    if (!byKeyIndex.has(v.key)) byKeyIndex.set(v.key, []);
    byKeyIndex.get(v.key).push(v);
  }
  oddsRecs.forEach((rec, i) => {
    const key = joinKeyOf(rec, oKey);
    const g = `${key}|${String(rec.species || '').toLowerCase()}`;
    const item = { record: rec, ref: `${st}/odds.json#${i}` };
    if (groups.has(g)) groups.get(g).odds.push(item);
    else {
      // Species words may differ between the two files; fall back to the key alone when it names one group.
      const byKey = byKeyIndex.get(key) || [];
      if (byKey.length === 1) byKey[0].odds.push(item);
      else unmatched.push(item.ref);
    }
  });
  if (unmatched.length) notes.push(`${unmatched.length} odds records match no hunt (first: ${unmatched.slice(0, 3).join(', ')})`);

  const hunts = [];
  for (const { key, lines, odds } of groups.values()) {
    const species = String(lines[0].record.species || '');
    const baseId = `${st}:${key}:${species}`;
    // One printed code sold two ways (Montana's Deer B 395-01: drawn in HD 380, over the counter in HD 391; the
    // export notes these): when every odds record names its season_type, a drawing's figures join only the lines of
    // that season_type. Each line keeps its own record id (`#<units>`), as when lines are drawn separately.
    const lineTypes = [...new Set(lines.map((l) => String(l.record.season_type ?? '')))];
    const oddsType = (o) => (o.record.extra && o.record.extra.season_type != null ? String(o.record.extra.season_type) : null);
    const hasFigures = (o) => o.record.applicants_first_choice != null || o.record.tags_drawn_first_choice != null || (o.record.by_point_level || []).length > 0;
    if (lines.length > 1 && lineTypes.length > 1 && odds.length && odds.every((o) => oddsType(o) !== null)
        && odds.some((o) => hasFigures(o) && lineTypes.includes(oddsType(o)))) {
      const used = new Set();
      lines.forEach((line, i) => {
        const t = String(line.record.season_type ?? '');
        const own = odds.filter((o) => oddsType(o) === t);
        let unitsId = (line.record.units || []).join('+') || String(i + 1);
        if (used.has(unitsId)) unitsId = `${unitsId}~${i + 1}`;
        used.add(unitsId);
        hunts.push(makeHunt(st, [line], own, `${baseId}#${unitsId}`, `one of ${lines.length} lines printed under ${key}; this line is ${t || 'of no stated season type'}, and only odds records of that season type are joined to it`));
      });
      continue;
    }
    if (lines.length === 1) { hunts.push(makeHunt(st, lines, odds, baseId)); continue; }
    const years = [...new Set(lines.map((l) => toNumber(l.record.year)).filter((y) => y !== null))].sort((a, b) => b - a);
    if (years.length > 1) {
      // One hunt number's records for several hunt years: one hunt, the newest year's record first (it is current).
      const ordered = [...lines].sort((a, b) => (toNumber(b.record.year) || 0) - (toNumber(a.record.year) || 0));
      hunts.push(makeHunt(st, ordered, odds, baseId, `records for hunt years ${years.join(', ')} under ${key}; the ${years[0]} record is the current hunt`, { yearsUnderOneKey: true }));
      continue;
    }
    // Several lines under one key: odds in the same order as the lines (the export writes them that way).
    const per = odds.length % lines.length === 0 ? odds.length / lines.length : null;
    const perLine = per ? lines.map((_, i) => odds.slice(i * per, (i + 1) * per)) : null;
    const sigs = perLine ? perLine.map((items) => JSON.stringify(dedupeOdds(items).map((x) => oddsSignature(x.record)).sort())) : null;
    const allSame = sigs ? sigs.every((s) => s === sigs[0]) : true;
    if (!perLine || allSame) {
      hunts.push(makeHunt(st, lines, odds, baseId, perLine ? null : `odds joined by ${key} only: ${odds.length} odds records for ${lines.length} lines`));
      continue;
    }
    // Lines drawn separately (for example Nevada's unit groups): one hunt per line, the whole-hunt total line kept as a note.
    const used = new Set();
    lines.forEach((line, i) => {
      const ex = line.record.extra || {};
      if (ex.is_whole_hunt_total === true) return;
      let unitsId = (line.record.units || []).join('+') || String(i + 1);
      // Two lines on the same units (for example NDOW's "033 Early" and "033 Late"): the printed area tells them apart.
      if (used.has(unitsId) && line.record.area_text) unitsId = String(line.record.area_text).trim().replace(/\s+/g, '_');
      if (used.has(unitsId)) unitsId = `${unitsId}~${i + 1}`;
      used.add(unitsId);
      const h = makeHunt(st, [line], perLine[i], `${baseId}#${unitsId}`, `one of ${lines.length} lines printed under ${key}; drawn and reported separately by the agency`);
      hunts.push(h);
    });
  }
  return { hunts, notes };
}

// ---------------------------------------------------------------------------------------------------------

function draftIdsWithYear(drawId) {
  const m = String(drawId).match(/^(.*?)(\d{4})(.*)$/);
  return m ? { head: m[1], year: Number(m[2]), tail: m[3] } : null;
}

/** All draws of a state that are the same draw in other years (same id with the year changed). */
export function drawSeries(drawsById, drawId) {
  const p = draftIdsWithYear(drawId);
  if (!p) return drawsById.has(drawId) ? [drawsById.get(drawId)] : [];
  const out = [];
  for (const [id, d] of drawsById) {
    const q = draftIdsWithYear(id);
    if (q && q.head === p.head && q.tail === p.tail) out.push(d);
  }
  return out.sort((a, b) => (Number(a.season_year) || 0) - (Number(b.season_year) || 0));
}

/**
 * Loads one state. Options:
 *   appRoots: folder templates with {st} or {ST} (default state-data/{st}/app), searched in order per file;
 *   plannerRoot: folder holding <ST>/planner.json; plannerFile: one file; planner: the object itself;
 *   drawsFile: a draws file to read in place of app/draws.json (its path is reported);
 *   drawsFallbackRoots: folders searched for <ST>_<year>_draws.json when the app folder has no draws.json
 *     (default DEFAULT_DRAWS_FALLBACK_ROOTS; [] to turn off).
 */
export function loadState(stIn, opts = {}) {
  const st = String(stIn).toUpperCase();
  const appRoots = opts.appRoots || DEFAULT_APP_ROOTS;
  const report = { state: st, files: {}, missing: [], problems: [], warnings: [], notes: [] };
  const read = (name, required) => {
    const found = findFile(appRoots, st, name);
    if (!found.file) {
      report.files[name] = { status: 'missing', tried: found.tried };
      if (required) report.missing.push(`${name}: not in ${found.tried.join(' or ')}`);
      return null;
    }
    const r = readJson(found.file);
    if (!r.ok) {
      report.files[name] = { status: 'unreadable', file: found.file, error: r.error };
      report.problems.push(`${name} ${r.error} (${found.file})`);
      return null;
    }
    report.files[name] = { status: 'ok', file: found.file, records: recordsOf(r.data).length };
    return r.data;
  };
  const huntsFile = read('hunts.json', true);
  const oddsFile = read('odds.json', true);
  let drawsFile = null;
  if (opts.drawsFile) {
    // A newer draws file (for example the state's data/<ST>_<year>_draws.json with `requires`), used in place of app/draws.json.
    const r = readJson(opts.drawsFile);
    if (r.ok) { drawsFile = r.data; report.files['draws.json'] = { status: 'ok', file: opts.drawsFile, records: recordsOf(r.data).length, note: 'read from drawsFile, in place of the app folder' }; }
    else report.problems.push(`drawsFile ${opts.drawsFile}: ${r.error || 'not found'}`);
  }
  if (!drawsFile) drawsFile = read('draws.json', false);
  if (!drawsFile && report.files['draws.json'] && report.files['draws.json'].status === 'missing') {
    const roots = opts.drawsFallbackRoots || DEFAULT_DRAWS_FALLBACK_ROOTS;
    const found = [];
    for (const t of roots) {
      const dir = t.replace(/\{st\}/g, st.toLowerCase()).replace(/\{ST\}/g, st);
      let names = [];
      try { names = fs.readdirSync(dir).filter((n) => new RegExp(`^${st}_\\d{4}_draws\\.json$`).test(n)).sort(); } catch (e) { names = []; }
      for (const n of names) { const r = readJson(path.join(dir, n)); if (r.ok) found.push({ file: path.join(dir, n), data: r.data }); }
      if (found.length) break;
    }
    if (found.length) {
      const byId = new Map();
      for (const f of found) for (const d of recordsOf(f.data)) if (d && d.draw_id) byId.set(d.draw_id, d);
      drawsFile = { ...found[found.length - 1].data, records: [...byId.values()] };
      report.files['draws.json'] = { status: 'ok', files: found.map((f) => f.file), records: byId.size, note: 'not in the app folder; read from the state\'s data files' };
      report.notes.push(`draws.json is not in the app folder; read ${found.map((f) => path.basename(f.file)).join(', ')} instead`);
    }
  }
  if (!drawsFile) report.missing.push('draws.json: no draws, deadlines or steps (deadlines, costs from fees and prerequisite steps are shown as not recorded)');

  let planner = null;
  if (opts.planner) planner = opts.planner;
  else {
    // The state folder may be upper case (huntplan-states/_planner/ID) or lower case (planner-data/id).
    const root = opts.plannerRoot || DEFAULT_PLANNER_ROOT;
    const tried = opts.plannerFile ? [opts.plannerFile] : [...new Set([path.join(root, st, 'planner.json'), path.join(root, st.toLowerCase(), 'planner.json')])];
    let file = tried[0];
    let r = readJson(file);
    for (const t of tried.slice(1)) { if (!r.missing) break; file = t; r = readJson(t); }
    if (r.ok) { planner = r.data; report.files['planner.json'] = { status: 'ok', file }; }
    else if (r.missing) { file = tried.join(' or '); report.files['planner.json'] = { status: 'missing', tried }; report.missing.push(`planner.json: not at ${file} (no point systems, history, costs or hunt features: chances read the app odds only, years-until and costs are not counted, the land, success and trophy filters skip every hunt)`); }
    else { report.files['planner.json'] = { status: 'unreadable', file, error: r.error }; report.problems.push(`planner.json ${r.error}`); }
  }

  const { hunts, notes } = huntsFile ? joinHunts(st, huntsFile, oddsFile) : { hunts: [], notes: [] };
  report.notes.push(...notes);
  const drawsById = new Map();
  for (const d of recordsOf(drawsFile)) if (d && d.draw_id) drawsById.set(d.draw_id, d);
  const agency = agencyFrom(planner, recordsOf(oddsFile), drawsFile, recordsOf(huntsFile));
  if (!agency) report.warnings.push('agency name not found in the files; shown as "the agency"');

  if (planner) {
    const ids = new Set(hunts.flatMap((h) => [h.hunt_id, h.join_key]));
    // Read the state's field names into one shape first (reasons, month names, ids), then check the format.
    const shaped = plannerShape(st, planner, agency || 'the agency');
    planner = shaped.planner;
    for (const n of shaped.notes) (/no system_id/.test(n) ? report.problems : report.notes).push(`planner.json: ${n}`);
    const v = validatePlanner(planner, ids, { shaped: true });
    report.problems.push(...v.problems.map((p) => `planner.json: ${p}`));
    report.warnings.push(...v.warnings.map((p) => `planner.json: ${p}`));
    report.notes.push(...(v.notes || []).map((p) => `planner.json: ${p}`));
    // hunt_key (Nevada: "NV:2251:pronghorn#033_Late") names one hunt line exactly; it is used first where it
    // resolves to a line, then hunt_id with species, units and name.
    const keyOf = (h) => [h.record_id, h.join_key, h.raw && h.raw.extra && h.raw.extra.hunt_key].filter(Boolean).map(String);
    const knownKeys = new Set(hunts.flatMap(keyOf));
    const featByKey = new Map();
    for (const f of planner.hunt_features || []) if (f && f.hunt_key && knownKeys.has(String(f.hunt_key)) && !featByKey.has(String(f.hunt_key))) featByKey.set(String(f.hunt_key), f);
    for (const h of planner.history || []) if (h && h.hunt_key) h._key_resolves = knownKeys.has(String(h.hunt_key));
    const featById = new Map();
    for (const f of planner.hunt_features || []) {
      if (!f || !f.hunt_id) continue;
      const k = String(f.hunt_id);
      if (!featById.has(k)) featById.set(k, []);
      featById.get(k).push(f);
    }
    // A hunt_id printed for several hunts (Montana, New Mexico): the feature line with the same species and units.
    let drawsFromFeatures = 0;
    const featureFor = (h) => {
      for (const k of keyOf(h)) if (featByKey.has(k)) return featByKey.get(k);
      // A feature line keyed to another line (hunt_key resolves elsewhere) is never borrowed.
      const list = (featById.get(String(h.join_key)) || featById.get(String(h.hunt_id)) || []).filter((f) => !(f.hunt_key && knownKeys.has(String(f.hunt_key))));
      if (list.length <= 1) return list[0] || null;
      const sameSp = list.filter((f) => !f.species || speciesMatches(h.species, f.species) || String(f.species) === String(h.species));
      const units = (h.units || []).map(String).sort().join('+');
      const sameUnits = sameSp.filter((f) => Array.isArray(f.units) && f.units.map(String).sort().join('+') === units);
      const sameName = (sameUnits.length ? sameUnits : sameSp).filter((f) => !f.name || f.name === h.name);
      return sameName[0] || sameUnits[0] || sameSp[0] || null;
    };
    const histById = new Map();
    for (const h of planner.history || []) {
      const k = h.hunt_id ? `hunt:${h.hunt_id}` : `draw:${h.draw_id}`;
      if (!histById.has(k)) histById.set(k, []);
      histById.get(k).push(h);
    }
    for (const h of hunts) {
      h.features = featureFor(h);
      // Which year's hunts to plan for (New Mexico keeps its 2026-27 codes for their draw history and plans the
      // 2027-28 codes): hunt_features.plan_for and year, as the planner-data job wrote them.
      h.plan_for = h.features && typeof h.features.plan_for === 'boolean' ? h.features.plan_for : null;
      h.plan_season = h.features ? (h.features.season_year ?? h.features.year ?? null) : null;
      // Hunts whose app line names no draws (state-data/mt is older than the state's app files): the draws the
      // planner-data job recorded for the hunt (hunt_features.draw_ids), marked as taken from there.
      if (!(h.draws || []).length && h.features && Array.isArray(h.features.draw_ids) && h.features.draw_ids.length) {
        h.draws = h.features.draw_ids.map((id) => ({ draw_id: id, from: 'planner.json hunt_features.draw_ids' }));
        drawsFromFeatures += 1;
      }
      // The same hunt number can be several species' hunts (Wyoming 001-1, Montana 100-00): keep this species'.
      h.history = (histById.get(`hunt:${h.join_key}`) || histById.get(`hunt:${h.hunt_id}`) || [])
        .filter((x) => !x.species || !h.species || speciesMatches(h.species, x.species) || speciesMatches(x.species, h.species))
        .filter((x) => !x._key_resolves || keyOf(h).includes(String(x.hunt_key)));
    }
    if (drawsFromFeatures) report.notes.push(`${drawsFromFeatures} hunts name no draws in hunts.json; their draws are read from planner.json hunt_features.draw_ids`);
    const older = hunts.filter((h) => h.plan_for === false).length;
    if (older) report.notes.push(`${older} hunts are an earlier year's hunts (hunt_features.plan_for false): kept for their history, left out of plans and suggestions${planner.season_year ? `; the plan is for ${planner.season_year}` : ''}`);
    const withoutFeatures = hunts.filter((h) => !h.features).length;
    if (withoutFeatures) report.missing.push(`hunt_features: ${withoutFeatures} of ${hunts.length} hunts have none (public land, wilderness, harvest success and trophy filters skip them)`);
    if (!(planner.point_systems || []).length) report.missing.push('point_systems: none recorded');
    if (!(planner.history || []).length) report.missing.push("history: none (earlier years are not shown beside the latest year)");
    if (!(planner.costs || []).length) report.missing.push('costs: none (costs are not added up)');
    for (const gap of planner.gaps || []) report.notes.push(`agency gap: ${gap}`);
  }
  if (drawsFile) {
    const noReq = [...drawsById.values()].filter((d) => !Array.isArray(d.requires) && !d.requires_none_reason).length;
    if (noReq) report.missing.push(`draws.json: ${noReq} of ${drawsById.size} draws have no "requires" steps (prerequisite steps are not shown for them)`);
    const missingDraw = new Set();
    for (const h of hunts) for (const d of h.draws) if (d.draw_id && !drawsById.has(d.draw_id)) missingDraw.add(d.draw_id);
    if (missingDraw.size) report.problems.push(`hunts name ${missingDraw.size} draw_ids not in draws.json: ${[...missingDraw].slice(0, 5).join(', ')}`);
  }
  const huntsById = new Map(hunts.map((h) => [h.record_id, h]));
  if (huntsById.size !== hunts.length) report.problems.push(`${hunts.length - huntsById.size} hunts share a record id with another hunt; only the last of each is reachable by id`);
  report.counts = { hunts: hunts.length, hunt_records: recordsOf(huntsFile).length, odds_records: recordsOf(oddsFile).length, draws: drawsById.size };
  return { state: st, agency: agency || 'the agency', hunts, huntsById, drawsById, planner, report };
}

/** Loads several states; never throws for a missing or broken state. */
export function loadStates(states, opts = {}) {
  const bundles = {};
  const report = {};
  for (const st of states) {
    try {
      const b = loadState(st, opts);
      bundles[b.state] = b;
      report[b.state] = b.report;
    } catch (e) {
      report[String(st).toUpperCase()] = { state: String(st).toUpperCase(), problems: [`could not load: ${e.message}`], missing: [], warnings: [], notes: [] };
    }
  }
  return { bundles, report };
}

/**
 * The same as loadStates, but each state is read only when first used (bundles.MT reads Montana's files then
 * keeps them). Loading all eleven western states at once takes about 13 seconds and 1 GB, most of it parsing the
 * large planner.json files (Colorado, Arizona, New Mexico), so an app that shows one state at a time should use
 * this. Object.keys(bundles) lists the states without reading them; isLoaded(st) says which are read.
 */
export function lazyStates(states, opts = {}) {
  const bundles = {};
  const report = {};
  const loaded = new Set();
  for (const raw of states) {
    const st = String(raw).toUpperCase();
    const load = () => {
      let b;
      try { b = loadState(st, opts); } catch (e) { b = null; Object.defineProperty(report, st, { value: { state: st, problems: [`could not load: ${e.message}`], missing: [], warnings: [], notes: [] }, enumerable: true, configurable: true }); }
      loaded.add(st);
      Object.defineProperty(bundles, st, { value: b, enumerable: true, configurable: true, writable: false });
      if (b) Object.defineProperty(report, st, { value: b.report, enumerable: true, configurable: true });
      return b;
    };
    Object.defineProperty(bundles, st, { get: load, enumerable: true, configurable: true });
    Object.defineProperty(report, st, { get: () => { if (!loaded.has(st)) load(); return Object.getOwnPropertyDescriptor(report, st).value; }, enumerable: true, configurable: true });
  }
  return { bundles, report, isLoaded: (st) => loaded.has(String(st).toUpperCase()) };
}

/** One line per state: what's there and what is missing, in plain words. */
export function describeReport(report, { maxPerKind = 3 } = {}) {
  // The same problem on many lines (history[22], history[23], ...) is shown once with a count.
  const grouped = (list) => {
    const g = new Map();
    for (const m of list || []) {
      const k = String(m).replace(/\[\d+\]/g, '[n]').replace(/(\[n\]) [^:]+:/, '$1:');
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(m);
    }
    return [...g.values()].map((ms) => (ms.length > 1 ? `${ms[0]} (and ${ms.length - 1} more like it)` : ms[0]));
  };
  const out = [];
  for (const r of Object.values(report)) {
    out.push(`${r.state}: ${r.counts ? `${r.counts.hunts} hunts, ${r.counts.draws} draws` : 'not loaded'}`);
    for (const m of r.missing || []) out.push(`  missing: ${m}`);
    for (const p of grouped(r.problems)) out.push(`  problem: ${p}`);
    const w = grouped(r.warnings);
    for (const x of w.slice(0, maxPerKind)) out.push(`  warning: ${x}`);
    if (w.length > maxPerKind) out.push(`  warning: ... ${w.length - maxPerKind} more kinds of warning (report.warnings)`);
  }
  return out.join('\n');
}

// Helpers used by the other modules --------------------------------------------------------------------

export function drawsForResidency(bundle, hunt, residency) {
  return (hunt.draws || []).filter((d) => {
    if (d.residency) return residencyMatches(d.residency, residency);
    const rec = bundle.drawsById.get(d.draw_id);
    return rec ? residencyMatches(rec.residency, residency) : true;
  });
}
