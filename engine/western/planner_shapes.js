// Copied from jemmons25/ORHUNTPLAN planner/planner_shapes.js at b246335290f9444cbc4357bdd4eca1b1beee21bd by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// The per-state planner.json files are written by different jobs and name some fields differently
// (points_held_max / points_max_held, wilderness_reason / wilderness_null_reason, month names / numbers,
// ownership measured per unit). This reads them into one shape for the engine without changing any figure.
// Anything HuntPlan adds here is marked: `_assigned` for ids it had to give, `computed_label` for sums.
import { computedLabel, landLabel } from './labels.js';
import { toNumber, MONTH_LABELS } from './normalize.js';

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function monthNumber(m) {
  const n = toNumber(m);
  if (n !== null && n >= 1 && n <= 12) return n;
  const s = String(m || '').trim().toLowerCase();
  const i = MONTH_NAMES.findIndex((x) => x === s || x.slice(0, 3) === s.slice(0, 3));
  return i >= 0 ? i + 1 : null;
}

// Which reason field explains a null, under each name the state jobs use.
/**
 * Why a hunt_features field is null, in any of the three shapes the state files use: null_reasons { field },
 * <field>_null_reason / <field>_reason (and the aliases in REASON_NAMES), or null_reason (one string for the
 * line, or an object by field). Returns the reason, or null.
 */
export function nullReasonFor(f, field) {
  if (!f || typeof f !== 'object') return null;
  const str = (v) => (typeof v === 'string' && v.trim() ? v : null);
  if (f.null_reasons && typeof f.null_reasons === 'object' && str(f.null_reasons[field])) return f.null_reasons[field];
  for (const k of [`${field}_null_reason`, `${field}_reason`, ...(REASON_NAMES[field] || [])]) if (str(f[k])) return f[k];
  if (f.null_reason && typeof f.null_reason === 'object' && str(f.null_reason[field])) return f.null_reason[field];
  return str(f.null_reason);
}

const REASON_NAMES = {
  public_land_pct_published: ['public_land_pct_published_reason', 'public_land_null_reason', 'public_land_reason'],
  harvest_success_published: ['harvest_success_published_reason', 'harvest_null_reason', 'harvest_reason', 'harvest_success_reason'],
  wilderness: ['wilderness_reason', 'wilderness_null_reason'],
  trophy_or_quality: ['trophy_or_quality_reason', 'trophy_or_quality_null_reason'],
  youth_only: ['youth_only_reason'],
  weapon: ['weapon_null_reason', 'weapon_reason'],
  public_land_pct_measured: ['public_land_pct_measured_reason'],
};

// Land kinds NOT counted as public in HuntPlan's sum of a measured ownership map (the counted kinds are named in the
// label): private land, tribal and Bureau of Indian Affairs trust land, Alaska Native corporation land ("Alaska
// Native Lands Patented or Interim Conveyed") and Native allotments, water, and land of unknown or undetermined
// ownership ("Undetermined", "not assigned on the map", "unmapped").
export const NOT_PUBLIC = /\b(private|tribal|water|unmapped|not assigned|unknown|undetermined|indian|native)\b/i;

function measuredPublic(f) {
  const units = f.public_land_measured_by_unit || f.ownership_by_unit_measured || null;
  if (!Array.isArray(units) || !units.length) return null;
  let area = 0;
  let pub = 0;
  const publicKinds = new Set();
  for (const u of units) {
    const own = u.ownership_pct || u.ownership_pct_measured;
    const a = toNumber(u.area_sq_mi ?? u.area_sq_mi_measured);
    if (!own || a === null) return { value: null, reason: `the measured land map has no area for unit ${u.unit}, so HuntPlan does not add the units up` };
    let p = 0;
    for (const [k, v] of Object.entries(own)) if (!NOT_PUBLIC.test(k) && toNumber(v) !== null) { p += toNumber(v); publicKinds.add(k); }
    area += a;
    pub += (p / 100) * a;
  }
  if (!area) return null;
  return {
    value: Math.round((pub / area) * 1000) / 10,
    label: `Measured: HuntPlan's area-weighted sum over this hunt's units of ${[...publicKinds].sort().join(', ')} in the measured land map${f.public_land_measured_label || f.ownership_label ? ` (${f.public_land_measured_label || f.ownership_label})` : ''}. Not an agency figure.`,
  };
}

const AGENCY_SHORT = /^(cdfw|fwp|idfg|ndow|azgfd|wgfd|cpw|udwr|dwr|wdfw|adfg|nmdgf|nmdow|odfw)\b/i;
function labelOfKey(k) {
  return String(k).replace(/_/g, ' ').replace(/\b(19|20)\d\d\b/g, '').replace(/\s+/g, ' ').trim().replace(AGENCY_SHORT, (m) => m.toUpperCase());
}
function yearOfKey(k) {
  const m = String(k).match(/\b((?:19|20)\d\d)\b/) || String(k).match(/_((?:19|20)\d\d)(?:_|$)/);
  return m ? Number(m[1]) : null;
}
/**
 * The map source named in a hunt_features line: public_land_source.layers (California: "BLM California Surface
 * Management Agency and Land Status"), else the map files or layers named in its measured label ("BLM Surface
 * Management Agency, BLM and Forest Service wilderness"; Alaska: "BLM, FWS, USFS, NPS and Census"). Null if none.
 */
export function mapSourceOf(f) {
  const tidy = (t) => String(t || '').replace(/\s+(map files|map layers|layers?|maps?|files?)$/i, '').trim() || null;
  const src = f && f.public_land_source;
  const layers = src && typeof src === 'object' && !Array.isArray(src) ? src.layers : null;
  if (layers) { const m = String(layers).match(/\(([^)]+)\)/); return tidy(m ? m[1] : layers); }
  for (const k of ['public_land_map_source', 'map_source']) if (f && typeof f[k] === 'string' && f[k].trim()) return tidy(f[k]);
  // Per-unit map files (Montana: "gis_blm_sma_natl_*.geojson (BLM National Surface Management Agency)").
  const unitSrc = [...new Set(((f && (f.public_land_measured_by_unit || f.ownership_by_unit_measured)) || [])
    .map((u) => (u && typeof u.source === 'string' ? (u.source.match(/\(([^)]+)\)/) || [])[1] : null)).filter(Boolean))];
  if (unitSrc.length) return tidy(unitSrc.join(', '));
  for (const k of ['public_land_measured_label', 'public_land_pct_measured_label', 'ownership_label']) {
    const t = f && typeof f[k] === 'string' ? f[k] : '';
    const paren = t.match(/\bmap (?:files|layers) \(([^)]+)\)/i);
    if (paren && !/^see\b/i.test(paren[1].trim())) return tidy(paren[1]);
    const named = t.match(/\bfrom ([^().]+?) map (?:files|layers)\b/i);
    if (named && !/^(public|federal|the)$/i.test(named[1].trim())) return tidy(named[1]);
  }
  return null;
}

/** A printed value in words, whatever its shape: never "[object Object]". */
export function printedText(v) {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return v.map(printedText).filter(Boolean).join('; ');
  const head = v.zone_or_hunt || v.zone || v.hunt || v.unit || null;
  const counts = v.counts && typeof v.counts === 'object' ? Object.entries(v.counts).map(([k, n]) => `${k} ${n}`).join(', ') : null;
  if (counts) return `${head ? `${head}: ` : ''}${counts}`;
  return Object.entries(v).filter(([k, x]) => x !== null && x !== undefined && !/^(line|source|quote)$/.test(k))
    .map(([k, x]) => `${labelOfKey(k)}: ${printedText(x)}`).join(', ');
}

/** Agency figures that speak to trophy quality, one list, from the shapes the state jobs write. */
export function trophyFigures(f) {
  const out = [];
  if (!f) return out;
  const ti = f.trophy_indicators;
  const push = (x) => out.push({ computed_label: null, ...x });
  if (Array.isArray(ti)) {
    for (const t of ti) {
      if (!t || typeof t !== 'object') continue;
      const name = t.name || t.kind || t.meaning || t.species_line || 'indicator';
      if (toNumber(t.value) !== null) push({ name, meaning: t.meaning || null, value: toNumber(t.value), year: t.year ?? null, residency: t.residency || null, source: t.source || null });
      else if (typeof t.value === 'string') push({ name, meaning: t.meaning || null, value: null, value_printed: t.value, year: t.year ?? null, source: t.source || null });
      const classes = t.antler_classes_published || t.antler_classes || null;
      if (classes && typeof classes === 'object') {
        const total = Object.values(classes).reduce((a, v) => a + (toNumber(v) || 0), 0);
        for (const [k, v] of Object.entries(classes)) {
          if (!/or more|\+/i.test(k) || !total || toNumber(v) === null) continue;
          push({ name: `share ${k}`, meaning: `${k} of all antlered animals in the agency's harvest table`, value: Math.round((toNumber(v) / total) * 1000) / 10, year: t.year ?? null, residency: t.residency || null,
            source: t.source || null, computed: true, basis: `${v} of ${total}` });
        }
      }
    }
  } else if (ti && typeof ti === 'object') {
    if (toNumber(ti.mature_male_pct) !== null) push({ name: 'mature male share', value: toNumber(ti.mature_male_pct), basis: ti.mature_male_basis || null, computed: ti.computed === true, computed_label: ti.computed_label || null });
    if (toNumber(ti.male_per_100_female) !== null) push({ name: 'males per 100 females', value: toNumber(ti.male_per_100_female) });
  }
  const tq = f.trophy_or_quality;
  if (tq && typeof tq === 'object' && !Array.isArray(tq)) {
    // An object of printed values (California: cdfw_deer_tag_class "premium", reported bucks by antler class per
    // zone, and a note naming the table): each printed value with its own label, the note as its meaning.
    const note = Object.entries(tq).find(([k, v]) => /_note$/.test(k) && typeof v === 'string');
    for (const [k, v] of Object.entries(tq)) {
      if (/_note$/.test(k) || v === null || v === undefined) continue;
      const name = labelOfKey(k);
      const src = f.trophy_or_quality_source || null;
      if (Array.isArray(v)) {
        for (const row of v) push({ name, value: null, value_printed: printedText(row), meaning: note ? note[1] : null, designation: true, year: yearOfKey(k), source: src });
      } else push({ name, value: null, value_printed: printedText(v), meaning: note && typeof v !== 'string' ? note[1] : null, designation: true, source: src });
    }
  } else if (tq) push({ name: 'agency designation', value: null, value_printed: printedText(tq), designation: true });
  for (const d of Array.isArray(f.designations) ? f.designations : []) push({ name: 'agency designation', value: null, value_printed: printedText(d), designation: true });
  return out;
}

/**
 * Returns { planner, notes }: the planner in the engine's shape. `st` and `agency` are for labels.
 */
export function plannerShape(st, planner, agency) {
  const notes = [];
  if (!planner || typeof planner !== 'object') return { planner, notes };
  const label = computedLabel(agency);
  const p = { ...planner };
  p.point_systems = (Array.isArray(planner.point_systems) ? planner.point_systems : []).map((ps, i) => {
    const s = { ...ps, applies_to: { ...(ps.applies_to || {}) } };
    if (!s.system_id) {
      s.system_id = `${st}-${s.kind || 'system'}-${i + 1}`;
      s._assigned = 'system_id given by HuntPlan: planner.json has none';
      notes.push(`point_systems[${i}] has no system_id; HuntPlan calls it ${s.system_id} (hunters' points cannot be saved against it reliably until it has one)`);
    }
    if (s.points_max_held === undefined && s.points_held_max !== undefined) s.points_max_held = s.points_held_max;
    if (!Array.isArray(s.applies_to.draw_ids)) s.applies_to.draw_ids = [];
    if (!Array.isArray(s.applies_to.species)) s.applies_to.species = [];
    if (!s.applies_to.residency) s.applies_to.residency = 'both';
    return s;
  });
  // Kept: lines matched to a current hunt, and statewide license drawings keyed by draw_id (Montana's
  // nonresident combination). A hunt line marked "not matched" names no current hunt, so it is not shown.
  const keep = (h) => h && ((h.draw_id && !h.hunt_id) || (h.hunt_id && h.match !== 'not matched'));
  const all = Array.isArray(planner.history) ? planner.history : [];
  const dropped = all.filter((h) => !keep(h)).length;
  if (dropped) notes.push(`history: ${dropped} lines are marked "not matched" to a current hunt and are not shown`);
  p.history = all.map((h, i) => (h && typeof h === 'object' ? { ...h, _index: i } : h)).filter(keep); // _index: the line in the file
  p.costs = Array.isArray(planner.costs) ? planner.costs : [];
  p.hunt_features = (Array.isArray(planner.hunt_features) ? planner.hunt_features : []).map((f) => {
    if (!f || typeof f !== 'object') return f;
    const g = { ...f, null_reasons: { ...(f.null_reasons && typeof f.null_reasons === 'object' ? f.null_reasons : {}) } };
    const fields = new Set([...Object.keys(REASON_NAMES), ...Object.keys(f).filter((k) => f[k] === null)]);
    for (const field of fields) {
      if (g.null_reasons[field]) continue;
      const why = nullReasonFor(f, field);
      if (why) g.null_reasons[field] = why;
    }
    if (Array.isArray(f.season_months) && f.season_months.some((m) => toNumber(m) === null)) {
      g.season_months_printed = f.season_months;
      g.season_months = [...new Set(f.season_months.map(monthNumber).filter(Boolean))].sort((a, b) => a - b);
    }
    if (toNumber(g.public_land_pct_measured) === null) {
      const m = measuredPublic(f);
      if (m && m.value !== null) { g.public_land_pct_measured = m.value; g.public_land_pct_measured_label = m.label; }
      else if (m && m.reason) g.null_reasons.public_land_pct_measured = m.reason;
    }
    // A measured share is a map measurement, not a count: its label names the map source given in the data.
    if (toNumber(g.public_land_pct_measured) !== null) {
      g.public_land_map_source = mapSourceOf(f);
      g.public_land_pct_measured_computed_label = landLabel(g.public_land_map_source, agency);
    }
    if (g.private_land_only === undefined && g.landowner_only !== undefined) g.private_land_only = g.landowner_only;
    g.trophy_figures = trophyFigures(f).map((t) => (t.computed && !t.computed_label ? { ...t, computed_label: label } : t));
    return g;
  });
  return { planner: p, notes };
}

export const MONTHS = MONTH_LABELS;
