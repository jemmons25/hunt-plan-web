// The Hunt Finder's reading of one western hunt for one hunter (called by src/western-emit.mjs huntFinderRow).
// The planner's engine (engine/western) is a byte copy of the app repo and answers most of it; the state rules below
// are the few places where its files name a drawing, a point system or a closed hunt in words the engine doesn't read.
// Every rule reads the agency's own words in the hunt's public record. Nothing here adds a figure.
//
//   finderHunter(hunt, { st, planner, drawsById }) → {
//     ps    [resident, nonresident] "<point system id>|<species or category>", null = no points in that drawing
//     how   [resident, nonresident] "draw" | "otc" | "special" | null: how that residency gets the tag. "special" is
//           not in the public drawing and not simply bought (raffle, auction, landowner voucher, scored application).
//     open  { R, NR }: true | false | null (not stated)
//     say   [resident, nonresident] the agency's reason when a hunt is closed to them or "special", else null
//     lim   who may use the tag beyond residency ("Private land only"), as printed: [text]
//     bag   "male" | "female" | "either" | null
//   }
//   finderSystems(planner, st) → { <system id>: { name, kind, perYear, cap, of, hunts } }

import { huntDraws, pointSystemFor } from '../engine/western/evaluate.js';
import { speciesGroup, speciesMatches } from '../engine/western/normalize.js';
import { bagClass } from '../public/js/finder-core.js';
import { finderOpen, finderStated, finderYouth } from './finder-emit.mjs';
import { isLicenseSystem, licenseTypeOf } from '../public/js/point-types.js';
import { cancelledOf, closedTo, obtainOf, obtainWay } from '../public/js/hunt-terms.js';

const RES = ['R', 'NR'];
const WITH_POINTS = /^(preference|bonus|bonus_squared|weighted|hybrid|loyalty)$/;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const uniq = (list) => [...new Set(list)];

/* ---------------------------------------------------- point systems -- */

// One planner system can hold several separate balances: the agency keeps points per licence type or per category.
// Each balance is a system id of its own here ("<planner id>.TYPE"), with `of` naming the planner's, so a number
// kept for the whole animal is still read, and one entered here never overwrites it.
// The states and their categories are in public/js/point-types.js.
// Colorado's turkey drawings use preference points (CPW's draw report prints them), but planner.json lists no system.
const CO_TURKEY = { id: 'CO-PREF-TURKEY', name: 'preference point (turkey)', kind: 'preference', perYear: 1, cap: null };
const CO_PREF = 'CO-PREF-DEER-ELK-PRONGHORN-BEAR';

/** Point systems with points, by id (public facts from planner.json). */
export function finderSystems(planner, st = '') {
  const out = {};
  const state = String(st || (planner && planner.state) || '').toUpperCase();
  for (const s of (planner && planner.point_systems) || []) {
    if (!s.system_id || !WITH_POINTS.test(String(s.kind))) continue;
    const facts = { name: s.agency_name || null, kind: s.kind, perYear: num(s.points_per_year_max), cap: num(s.points_max_held) ?? num(s.points_held_max) };
    const hunts = s.applies_to && s.applies_to.hunts;
    if (typeof hunts === 'string') facts.hunts = hunts;
    out[s.system_id] = facts;
    if (isLicenseSystem(state, s.system_id)) out[`${s.system_id}.TYPE`] = { ...facts, hunts: undefined, of: s.system_id };
  }
  if (state === 'CO') out[CO_TURKEY.id] = { name: CO_TURKEY.name, kind: CO_TURKEY.kind, perYear: CO_TURKEY.perYear, cap: null };
  return out;
}

const extraOf = (hunt) => ((hunt.lines || [])[0] || {}).extra || {};

function pointsRef(st, hunt, residency, bundle) {
  const ids = (hunt.draws || []).map((d) => d.draw_id);
  if (st === 'CO') {
    if (/turkey/.test(hunt.species || '')) return ids.some((x) => /^CO-TURKEY-(SPRING|FALL)-/.test(x)) ? `${CO_TURKEY.id}|turkey` : null;
    if (/desert bighorn/.test(hunt.species || '')) return null; // CPW: random draw, no points
  }
  // The planner reads California's deer drawing as a step before the leftover sale; the drawing uses deer points.
  if (st === 'CA' && hunt.species === 'deer' && ids.includes('CA-BGD-DEER-2026') && !ids.some((x) => /^CA-DEER-(UN)?RESTRICTED/.test(x))) return 'CA-PREF-DEER-PREMIUM|deer';
  if (st === 'NV' && hunt.features && hunt.features.points_used === false) return null; // depredation and management hunts
  if (st === 'MT' && speciesGroup(hunt.species) === 'bison') return null; // FWP states no bonus points for bison
  let { system } = pointSystemFor(bundle, hunt, residency);
  // A Utah general-season deer hunt is drawn first and sold only if permits are left: its points are the drawing's.
  if (st === 'UT' && system && system.system_id === 'UT-REMAINING-PERMITS' && ids.includes('UT-BIGGAME-2026') && hunt.species.includes('deer')) {
    system = bundle.planner.point_systems.find((s) => s.system_id === 'UT-PREF-GENERAL-DEER') || system;
  }
  if (!system || !WITH_POINTS.test(String(system.kind))) return null;
  // The hybrid draw ranks the same preference points as Colorado's primary draw.
  const id = system.system_id === 'CO-HYBRID-DRAW' ? CO_PREF : system.system_id;
  const own = isLicenseSystem(st, id) ? licenseTypeOf(st, hunt) : null;
  if (own) return `${id}.TYPE|${own}`;
  if (id === 'MT-NR-COMBO-PREF') return `${id}|`; // one balance for the combination licences
  const listed = ((system.applies_to && system.applies_to.species) || []).map((s) => String(s).toLowerCase());
  const word = String(hunt.species || '').toLowerCase();
  const species = listed.length ? listed.find((s) => s === word) || listed.find((s) => speciesMatches(word, s)) || speciesGroup(word) : '';
  return `${id}|${species || ''}`;
}

/* ------------------------------------------------------ how it is had -- */

const SPECIAL_KIND = /raffle|auction/i;
const SPECIAL_ID = /CWMU-PRIVATE|LANDOWNER-GS|CONSERVATION|EXPO|BISON-ROSTER|TIER2|COMPANION/;

/** The words for a tag that is neither in the public drawing nor simply bought. */
function specialWords(draws, recs) {
  const names = uniq(recs.map((r) => r && r.name).filter(Boolean));
  if (draws.some((d) => /TIER2/.test(d.draw_id))) return `${names[0] || 'Tier II'}: applications are scored, not drawn at random.`;
  return `Not in the public drawing${names.length ? `: ${names.join('; ')}` : ''}.`;
}

function howFor(st, hunt, residency, bundle) {
  const d = huntDraws(bundle, hunt, residency);
  const ids = (hunt.draws || []).map((x) => x.draw_id);
  if (st === 'CA' && hunt.species === 'deer' && ids.includes('CA-BGD-DEER-2026') && !ids.some((x) => /^CA-DEER-(UN)?RESTRICTED/.test(x))) return { how: 'draw', say: null };
  // A licence-only season that also lists a drawn permit for one kind of duck (Washington's harlequin ducks).
  if (st === 'WA' && ids.some((x) => /^WA-LICENSE-/.test(x))) return { how: 'otc', say: null };
  // Alaska's first-come sale of what the Kodiak drawing leaves names the drawing as a step; the drawing comes first.
  if (st === 'AK' && ids.includes(`AK-${hunt.year}-DRAWING`)) return { how: 'draw', say: null };
  // Wyoming's general turkey license is sold over the counter, whatever limited drawings the same line names.
  if (st === 'WY' && ids.some((x) => /^WY-OTC-TURKEY-GENERAL/.test(x))) return { how: 'otc', say: null };
  const recs = d.all.map((x) => bundle.drawsById.get(x.draw_id));
  if (d.all.length && d.all.every((x, i) => SPECIAL_ID.test(x.draw_id) || (recs[i] && SPECIAL_KIND.test(String(recs[i].kind))))) return { how: 'special', say: specialWords(d.all, recs) };
  if (d.apply.length) return { how: 'draw', say: null };
  if (d.otc.length) return { how: 'otc', say: null };
  const why = extraOf(hunt).no_draw_reason;
  if (!d.all.length && why && !/^no drawing/i.test(why)) return { how: 'special', say: why };
  return { how: null, say: null };
}

/** The agency's own words for why a hunt is not for residents ("A nonresident license. Residents hunt …"), or ''. */
const closedWhy = (hunt, r) => { const n = r === 'R' && ((hunt.lines || []).map((l) => l.closed_to_residents_note).find(Boolean) || (hunt.features || {}).closed_to_residents_note); return (n && (n.text || n)) || ''; };

/** Closed to everyone for the hunt's newest year: cancelled, not held, or printed "no open season". */
function closedWords(hunt) {
  const off = cancelledOf(hunt);
  if (off) return off.text || 'Cancelled by the agency.';
  const now = (hunt.draws || []).filter((d) => !/^AK-/.test(d.draw_id || '') || String(d.draw_id).includes(`-${hunt.year}-`));
  if (now.length && now.every((d) => d.open_for_applications === false)) return now.map((d) => d.why_not).find(Boolean) || 'Not open for applications.';
  const seasons = (hunt.season_dates || []).map((s) => String(s.text || '').trim());
  if (seasons.length && seasons.every((t) => /^no open season\.?$/i.test(t))) return 'No open season.';
  if ((hunt.lines || []).length && hunt.lines.every((l) => /^closed\.?$/i.test(String(l.description || '').trim()))) return 'Closed.';
  return null;
}

/* ------------------------------------------------ who may use the tag -- */

function limitsOf(st, hunt) {
  const x = extraOf(hunt);
  const line = (hunt.lines || [])[0] || {};
  const out = [];
  const sentences = String(line.description || '').split(/(?<=\.)\s*/);
  if (st === 'MT') for (const s of sentences) if (/^only (youth|valid on private)/i.test(s)) out.push(s.replace(/\.$/, ''));
  if (st === 'WA') {
    const type = (hunt.draws || []).map((d) => d.application_type).find((t) => /65 and Over|Disabled|Master|Youth/.test(t || ''));
    if (type) out.push(type);
    else if ((hunt.lines || []).length && hunt.lines.every((l) => /^master hunters only\b/i.test(String(l.area_text || '').trim()))) out.push('Master Hunters only');
  }
  if (st === 'NM') {
    for (const t of [].concat(x.restrictions_printed || [])) if (/mobility|military|resident|youth/i.test(t)) out.push(t);
    if (/^private-land/.test(x.licence_type || '')) out.push('Private land only');
  }
  if (st === 'UT') {
    if (/private lands? only/i.test(x.hunt_type || '')) out.push('Private land only');
    if ((hunt.season_dates || []).some((s) => /your qualifying permit/i.test(s.text || ''))) out.push('Only with a qualifying permit');
    if (/tribal/i.test(x.hunt_type || '')) out.push('Tribal hunt');
    if (hunt.draws.length && hunt.draws.every((d) => /LANDOWNER/.test(d.draw_id))) out.push('Landowners only');
  }
  if (st === 'AZ') {
    const why = (hunt.draws || []).map((d) => d.application_code_reason || '').join(' ');
    if (/Hopi/.test(why)) out.push('Hopi hunt: hunt numbers come from the Hopi Tribe');
    if (/Camp Navajo/.test(why)) out.push('Camp Navajo: access rules apply');
    if (/Fort Huachuca/.test(why)) out.push('Fort Huachuca: special rules apply');
    if (/companion-tag/.test(why)) out.push('Only with the matching youth-only javelina tag');
  }
  // CPW's 2026 big game brochure, p. 78: "A CPW license does not guarantee or authorize access to Fort Carson or Piñon Canyon."
  if (st === 'CO' && (hunt.units || []).length && hunt.units.every((u) => u === '591' || u === '142')) out.push(`${hunt.units.includes('591') ? 'Fort Carson' : 'Piñon Canyon'}: military access rules apply`);
  if (st === 'NV' && x.restricted_nonresident_guided_hunt) out.push('Guided nonresidents only');
  if (st === 'NV' && x.junior_hunt === true) out.push('Junior hunters only');
  if (st === 'WY' || st === 'CO') {
    const each = st === 'WY' ? uniq((hunt.season_dates || []).map((s) => s.limitations || '')) : [];
    if (each.length && each.every((t) => /valid (on|within) private land/i.test(t) && !/;|entire area/i.test(t))) out.push('Private land only');
    if (/private land only/i.test(x.season_meaning || '')) out.push('Private land only');
  }
  // Youth-only hunts carry their own mark.
  return uniq(finderYouth(hunt) === true ? out.filter((t) => !/^youth only$/i.test(t)) : out).slice(0, 4);
}

/** An elk tag good for a spike bull and nothing else, by the agency's own words for it. */
export function spikeOnly(hunt) {
  const x = extraOf(hunt);
  const said = [((hunt.lines || [])[0] || {}).legal_animal, hunt.legal_animal, x.legal_animal, x.class, x.hunt_type, hunt.bag_limit, hunt.name].filter((t) => typeof t === 'string');
  return hunt.species === 'elk' && said.some((t) => /\bspike\b/i.test(t)) && !said.some((t) => /antlerless|either|any (?:one )?elk|branch-antlered|not legal|excluded|includes/i.test(t));
}

function bagOf(hunt) {
  const x = extraOf(hunt);
  const limits = uniq((hunt.season_dates || []).map((s) => s.limitations).filter(Boolean)).join(' ; ');
  const legal = ((hunt.lines || [])[0] || {}).legal_animal;
  for (const text of [legal, x.legal_animal, x.class, hunt.bag_limit, limits, x.legal_wildlife, x.sex_meaning, hunt.name]) {
    const c = bagClass(text);
    if (c) return c;
  }
  return null;
}

/* ------------------------------------------------------------- together -- */

export function finderHunter(hunt, { st, planner, drawsById = new Map() } = {}) {
  const state = String(st || hunt.st || '').toUpperCase();
  const bundle = { state, planner: planner || null, drawsById };
  const open = finderOpen(hunt, drawsById);
  const stated = finderStated(hunt);
  const shut = closedWords(hunt);
  const own = obtainWay(obtainOf(hunt));
  const notFor = closedTo(hunt);
  const ps = [];
  const how = [];
  const say = [];
  for (const r of RES) {
    let { how: h, say: s } = howFor(state, hunt, r, bundle);
    let ref = pointsRef(state, hunt, r, bundle);
    // The agency's own words win over the draw list: "Not offered to residents", "over the counter".
    const t = stated[r];
    const note = String((((hunt.lines || [])[0] || {}).steps_note || {})[r === 'R' ? 'resident' : 'nonresident'] || '');
    const obtain = obtainOf(hunt, r);
    const way = obtainWay(obtain);
    if (shut || (!way && (notFor[r] || t.is === 'closed')) || /^(non)?residents do not apply for this code/i.test(note)) {
      open[r] = false;
      s = shut || t.why || closedWhy(hunt, r) || note;
      h = null;
      ref = null;
    } else if (t.is === 'otc' && h !== 'special') h = 'otc';
    else if (t.is === 'special') { h = 'special'; s = t.why; }
    // The data says the tag is had another way than the draw it names (landowner permit, first come, a CWMU operator).
    if (way && !shut) { if (obtain.applies_to) open[r] = true; if (open[r] !== false) { h = way.how; s = obtain.text || s; } }
    if (h === 'special' || h === 'otc') ref = null;
    ps.push(ref);
    how.push(h);
    say.push(s || null);
  }
  return { ps, how, open, say, lim: uniq([...(cancelledOf(hunt) ? ['Cancelled by the agency'] : []), ...(own ? [own.pill] : []), ...limitsOf(state, hunt)]), bag: bagOf(hunt) };
}
