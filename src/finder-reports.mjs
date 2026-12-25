// The reported figures behind the Hunt Finder's "Reports" filters: each state's harvest report, antler and horn
// figures, herd counts and land. Moves figures out of the state files under one key per kind of report
// (public/js/finder-reports.js names the keys and says which states print them); nothing is filled in.
//   westernReports(paid)            → { <key>: number | [numbers] }  paid
//   westernGrades(paid, slug)       → ["Quality hunt", …]            paid: the agency's own rating words
//   westernFacts(pub, slug)         → { cat, prv, wait }             public
//   appReports(hunt, harvestDoc)    → the same as westernReports for an Oregon or Idaho hunt
// A list is one figure for each of the hunt's units or herds: never added up, a filter asks whether any of them fits.
// Worked-out figures are only: hunter days ÷ hunters, and a share of the antler classes the agency counted.

import { NOT_PUBLIC, plannerShape } from '../engine/western/planner_shapes.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const r1 = (n) => Math.round(n * 10) / 10;
const sum = (list) => list.reduce((a, n) => a + n, 0);
const uniq = (list) => [...new Set(list)];

/** One value, or the different values of a hunt's units, or nothing. */
function put(out, key, value) {
  const v = uniq([].concat(value).map(num).filter((x) => x !== null));
  if (v.length) out[key] = v.length === 1 ? v[0] : v.sort((a, b) => a - b);
}
const perHunter = (days, hunters) => (num(days) !== null && num(hunters) > 0 ? r1(days / hunters) : null);
/** Percent of the counted animals that are in the top classes; null when none was counted. */
function share(top, all) {
  const a = all.map(num);
  if (!a.length || a.some((x) => x === null) || sum(a) <= 0) return null;
  return r1((sum(top.map(num)) / sum(a)) * 100);
}

// An agency's antler, horn and age columns that carry one number for the hunt, by the name the agency prints.
const NAMED = {
  '%4+Pts': 'deer4', '%6+Pts': 'elk6', '%5+Pts': 'deer5', '%Spike': 'spike',
  'Avg. Horn Length (in.)': 'hornLength', 'Avg. Horn Circum. (in.)': 'hornBase', 'Avg. Antler Spread (in.)': 'spread',
  'Ave. Points': 'elkPoints', 'Mean Age': 'age', 'Mean Score': 'score',
  'Mule Deer % Buck': 'muleBuck', 'White-tailed Deer % Buck': 'whitetailBuck',
  'Buck/Doe ratio (per 100)': 'ratio', 'Bull/Cow ratio (per 100)': 'ratio',
};
// A length, score or point average printed as 0 means no animal was measured (an antlerless hunt), not a size.
const MEASURED = new Set(['hornLength', 'hornBase', 'spread', 'elkPoints', 'age', 'score']);
const MALES = ['Bucks', 'Bulls', 'Rams', 'Billies', 'Boars', 'Buck', 'Bull', 'Ram', 'Billy'];
const males = (classes) => { const k = MALES.filter((x) => num((classes || {})[x]) !== null); return k.length ? sum(k.map((x) => classes[x])) : null; };

/** Wyoming prints a line for each area and residency: the hunt's own lines added up (src/wyoming-harvest.mjs). */
function wyomingLine(f) {
  const t = f.harvest_total;
  return t ? { hunters_published: t.hunters, harvest_published: t.taken, hunter_days_published: t.days, antler_classes_published: t.classes } : null;
}

function wildernessShares(f) {
  for (const k of ['wilderness_pct_measured', 'wilderness_measured_pct']) if (num(f[k]) !== null) return f[k];
  const byUnit = f.wilderness_measured_by_unit;
  if (Array.isArray(byUnit)) {
    return byUnit.map((u) => (num(u.wilderness_pct_of_land_measured) !== null ? u.wilderness_pct_of_land_measured
      : Array.isArray(u.wilderness) ? r1(sum(u.wilderness.map((w) => num(w.pct_of_unit) || 0))) : null));
  }
  const w = f.wilderness_measured;
  if (!Array.isArray(w)) return null;
  if (w.some((x) => 'share_pct' in x || 'wilderness_total_pct_measured' in x)) return w.map((x) => x.share_pct ?? x.wilderness_total_pct_measured);
  const units = new Map(); // Colorado: one line for each wilderness in each unit
  for (const x of w) units.set(x.unit, (units.get(x.unit) || 0) + (num(x.pct_of_unit) || 0));
  return [...units.values()].map(r1);
}

export function westernReports(paid, slug, species = '') {
  const f = (paid && paid.features) || {};
  const out = {};
  const ti = (Array.isArray(f.trophy_indicators) ? f.trophy_indicators : []).filter((t) => t && typeof t === 'object');
  const elk = /elk/i.test(species);
  // The harvest report's own line for the hunt.
  const wy = slug === 'wyoming' ? wyomingLine(f) : null;
  const h = f.harvest || f.harvest_2025 || {};
  const ak = slug === 'alaska' && num(f.harvest_success_published) !== null ? f.harvest_success_source || {} : {};
  const hunters = h.hunters ?? h.hunters_afield ?? f.harvest_hunters ?? ak.hunters ?? (wy ? wy.hunters_published : null);
  put(out, 'hunters', hunters);
  put(out, 'taken', h.harvest ?? h.successful_hunters ?? f.harvest_animals ?? ak.harvest ?? (wy ? wy.harvest_published : null));
  const x = f.harvest_extra || {};
  put(out, 'days', h.average_days ?? x.days_hunted ?? perHunter(h.hunter_days ?? (wy ? wy.hunter_days_published : null), hunters));
  put(out, 'happy', h.average_satisfaction ?? x.satisfaction_rating);
  put(out, 'sold', f.harvest_licenses_sold);
  put(out, 'males', males(h.by_sex_or_age) ?? (wy ? males(wy.antler_classes_published) : null)
    ?? x.estimated_harvest_bucks ?? x.estimated_harvest_bulls ?? x.estimated_harvest_males ?? x.harvest_rams);
  if (slug === 'washington' && f.harvest) {
    const by = h.by_sex_or_age || {};
    put(out, 'males', by.Antlered ?? by.Male);
    const p = f.harvest_antler_points || {}; // bucks "1 Point" to "5+ Point", bulls to "6+ Point"
    if (/deer/i.test(species)) put(out, 'deer4', share([p['4 Point'], p['5+ Point']], Object.values(p)));
  }
  // Antlers, horns, age and herd ratios.
  const named = {};
  for (const t of ti) {
    const key = NAMED[t.kind || t.name];
    if (key && num(t.value) !== null) (named[key] ||= []).push(t.value);
    if (slug === 'nevada' && t.name === 'Points or Greater') (named[elk ? 'elk6' : 'deer4'] ||= []).push(t.value);
    if (slug === 'nevada' && t.name === 'Length or Greater') (named[elk ? 'beam50' : 'horn15'] ||= []).push(t.value);
    if (t.name === 'bull:cow:calf ratio') {
      const m = /^\s*(\d+):100\b/.exec(String(t.value));
      if (m) (named.ratio ||= []).push(Number(m[1]));
      const p = String(t.population_estimate_text || '').split(/\s*[-–]\s*/).map((n) => (/^[\d,]+$/.test(n) ? Number(n.replace(/,/g, '')) : null));
      if (p.length && p.every((n) => n !== null)) (named.herd ||= []).push(...p);
    }
  }
  for (const [k, v] of Object.entries(named)) put(out, k, MEASURED.has(k) ? v.filter((n) => n > 0) : v);
  if (slug === 'montana') montanaDistricts(out, ti);
  const zones = f.trophy_or_quality && f.trophy_or_quality.antler_class_reported_bucks_2025; // California, by deer zone
  if (Array.isArray(zones)) put(out, 'deer4', zones.map((z) => share([z.counts['4-Point Bucks'], z.counts['5-Point or > Bucks']], Object.values(z.counts))));
  put(out, 'wild', wildernessShares(f));
  put(out, 'roads', (f.road_access_measured_by_unit || []).map((u) => u.census_highway_miles_measured));
  put(out, 'bma', (f.block_management_measured || []).map((u) => u.acres));
  return out;
}

/** Montana reports by district, every license together: the newest year's line for residents and nonresidents combined. */
function montanaDistricts(out, ti) {
  const all = ti.filter((t) => t.residency === 'combined');
  const newest = Math.max(...all.map((t) => t.year));
  const lines = new Map(all.filter((t) => t.year === newest).map((t) => [`${t.district}|${t.species_line}`, t]));
  const deer = [];
  const elk = [];
  for (const t of lines.values()) {
    const c = t.antler_classes_published || {};
    if ('4 or More Points' in c) deer.push(share([c['4 or More Points']], [c['Less than 4 Points'], c['4 or More Points']]));
    if ('6 or More Points' in c) elk.push(share([c['6 or More Points']], [c['Spike Bull Elk'] ?? 0, c['Less than 6 Points'], c['6 or More Points']]));
  }
  put(out, 'district', [...lines.values()].map((t) => t.harvest_published));
  put(out, 'deer4', deer);
  put(out, 'elk6', elk);
}

/** The measured public share the app's planner works out from a hunt's ownership map (engine/western, unchanged). */
export function measuredPublicShare(f, agency) {
  if (!f || num(f.public_land_pct_published) !== null || num(f.public_land_pct_measured) !== null) return null;
  if (!f.public_land_measured_by_unit && !f.ownership_by_unit_measured) return null;
  const [g] = plannerShape('', { hunt_features: [f] }, agency).planner.hunt_features;
  return num(g.public_land_pct_measured) === null ? null : { value: g.public_land_pct_measured, label: g.public_land_pct_measured_computed_label || g.public_land_pct_measured_label };
}

export function westernGrades(paid, slug) {
  const f = (paid && paid.features) || {};
  const out = [];
  if (slug === 'new-mexico' && typeof f.trophy_or_quality === 'string') out.push(...(/^Q\/HD/.test(f.trophy_or_quality) ? ['Quality hunt', 'High-demand hunt'] : [/^Q:/.test(f.trophy_or_quality) ? 'Quality hunt' : 'High-demand hunt']));
  if (slug === 'california' && f.trophy_or_quality && f.trophy_or_quality.cdfw_deer_tag_class) out.push(`${f.trophy_or_quality.cdfw_deer_tag_class.replace(/^./, (c) => c.toUpperCase())} deer tag`);
  if (slug === 'wyoming') {
    if (f.access_to_public_land_published) out.push(`${f.access_to_public_land_published} access to public land`);
    if (f.difficult_public_access_published === false) out.push('Not marked as difficult public access');
    if (f.wilderness === 'None') out.push('No wilderness named');
  }
  return out;
}

const CATEGORY = {
  alaska: (f) => f.hunt_kind_agency_label && f.hunt_kind_agency_label.replace(/^general season \(no permit\)$/, 'General season (no permit)'),
  colorado: (f) => f.list_letter && `List ${f.list_letter}`,
  montana: (f) => f.license_type,
  'new-mexico': (f) => f.licence_type && f.licence_type.split(/ \(|: |;/)[0].replace(/^./, (c) => c.toUpperCase()).replace(/licence/g, 'license'),
  utah: (f) => f.hunt_type_printed,
  washington: (f) => f.application_category,
};
const LIFETIME = 999; // Utah stores a once-in-a-lifetime hunt as 999 years

export function westernFacts(hunt, slug, limits = []) {
  const f = (hunt && hunt.features) || {};
  const out = {};
  const cat = CATEGORY[slug] && CATEGORY[slug](f);
  if (cat) out.cat = cat;
  const flags = [f.private_land_only, f.landowner_only, f.landowner_or_private_land_only];
  if (flags.includes(true) || limits.some((t) => /private land|landowners only/i.test(t))) out.prv = true;
  else if (flags.includes(false)) out.prv = false;
  if (num(f.waiting_period_years) !== null) out.wait = f.waiting_period_years;
  const w = f.waiting_period && f.waiting_period.if_harvested; // Nevada, after a hunter takes an animal
  if (w) {
    const m = /next (\d+) open seasons/.exec(w);
    if (m) out.wait = Number(m[1]);
    else if (/may apply the next open season/.test(w)) out.wait = 0;
    else if (/lifetime/.test(w)) out.wait = LIFETIME;
  }
  return out;
}

/** A leading count in the app's words: "20:100 cows (2025; …)" → 20, "7,000 elk (2025; …)" → 7000. */
const leading = (text, re) => { const m = re.exec(String(text ?? '')); return m ? Number(m[1].replace(/,/g, '')) : null; };

/**
 * An Oregon or Idaho hunt. Harvest figures come only from the line the app itself joined to the hunt (hunt numbers
 * are reused between years): Idaho's printed line must be the same one, Oregon's success percent must agree.
 */
export function appReports(hunt, harvest = {}, wildernessByUnit = {}) {
  const d = hunt.details || {};
  const out = {};
  const line = harvest[hunt.huntCode];
  const rows = Array.isArray(d.successRateRows) ? d.successRateRows : [];
  const mine = line && num(hunt.harvestSuccess) !== null && (line.idfgLines ? rows.some((r) => line.idfgLines.includes(r.idfgLine)) : Math.round(hunt.harvestSuccess * 100) === line.successPct);
  if (mine) {
    put(out, 'hunters', line.hunters);
    put(out, 'taken', line.harvest);
    put(out, 'days', perHunter(line.days, line.hunters));
    const printed = { ...line.antlerClassesPrinted, ...line.otherColumnsPrinted };
    if (line.idfgLines) {
      for (const [name, key] of Object.entries(NAMED)) put(out, key, MEASURED.has(key) && !(printed[name] > 0) ? null : printed[name]);
      put(out, 'males', ['Antlered', 'Boars', 'Males', 'Horned', 'Billies'].map((k) => num(printed[k])).find((n) => n !== null) ?? null);
    } else {
      put(out, 'males', (line.bulls || 0) + (line.bucks || 0));
      const classes = [line.spike, line.p2, line.p3, line.p4, line.p5, line.p6];
      if (hunt.species === 'Elk') put(out, 'elk6', share([line.p6], classes));
      if (/deer/i.test(hunt.species)) put(out, 'deer4', share([line.p4, line.p5, line.p6], classes));
      put(out, 'spike', hunt.species === 'Elk' ? share([line.spike], classes) : null);
    }
  }
  if (d.agencyHarvest) { // ODFW's own report lines (src/agency-updates.mjs)
    put(out, 'hunters', d.agencyHarvest.hunters);
    put(out, 'taken', d.agencyHarvest.taken);
    put(out, 'days', perHunter(d.agencyHarvest.days, d.agencyHarvest.hunters));
    put(out, 'males', d.agencyHarvest.males);
  }
  put(out, 'ratio', leading(/elk/i.test(hunt.species) ? d.bullCowRatio : d.buckDoeRatio, /^\s*(\d+)(?::100| bucks?:100)/));
  put(out, 'herd', /elk/i.test(hunt.species) ? leading(d.estimatedElkPopulation, /^\s*([\d,]+) elk/) : null);
  // Idaho prints "27,097 acres (7.38% of hunt area)" for each wilderness; Oregon's units were measured from maps.
  const printedWild = (Array.isArray(d.wildernessDetails) ? d.wildernessDetails : []).map((w) => /\((\d+(?:\.\d+)?)% of hunt area\)/.exec(w.note || ''));
  if (printedWild.length && printedWild.every(Boolean)) put(out, 'wild', r1(sum(printedWild.map((m) => Number(m[1])))));
  else if (hunt.state === 'oregon' && d.unitNumber !== null && d.unitNumber !== undefined) put(out, 'wild', wildernessByUnit[String(Number(d.unitNumber))]);
  return out;
}

/** { "14": percent } of each Oregon wildlife unit that is designated wilderness (data/app/oregon/land-ownership.json). */
export const wildernessByUnit = (land) => Object.fromEntries(((land && land.units) || [])
  .filter((u) => u.unit_type === 'OR_WMU' && /^\d+$/.test(u.unit_id_display) && Number.isFinite(parseFloat(u.wilderness_overlay_pct)))
  .map((u) => [String(Number(u.unit_id_display)), r1(parseFloat(u.wilderness_overlay_pct))]));

/** Idaho Fish and Game prints each area's land by managing agency: the public managers added up. */
export function idahoPublicShare(d) {
  const land = d && d.idfgLandByManager;
  if (!land || land.usable !== true || !Array.isArray(land.managers)) return null;
  const pub = land.managers.filter((m) => !NOT_PUBLIC.test(m.manager) && m.manager !== 'Other' && num(m.pct) !== null);
  return { value: r1(sum(pub.map((m) => m.pct))), label: 'Added up by HuntPlan from Idaho Fish and Game’s land by managing agency.' };
}
