// Facts for /points/ and /dashboard/, small enough for the browser to load in one file (dist/data/w/dash.json):
//   states  each state's point systems (public planner meta), its point system in one line and one rule line (the state
//           profile, src/states.mjs, every line traced to the agency there), and the agency's site
//   look    per state, animal and residency: the open drawings with the most tags printed (tag counts are free)
// Nothing paid is read or written, and nothing is worked out beyond sorting by the printed tag count.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATES } from './states.mjs';
import { CROSS_STATE } from './western-slugs.mjs';
import { metaOf } from './charts-planner.mjs';
import { sharedBalance } from '../public/js/point-types.js';
import { speciesGroup, BIG_GAME_GROUPS } from '../engine/western/normalize.js';

// Oregon has no planner record. Its points are kept under the planner engine's own Oregon id and animals
// (engine/western/profile.js importOregonPointsCode, the keys the Hunt Explorer uses too). Bighorn sheep and mountain
// goat are left out: Oregon draws them at random (the state profile says so).
const OREGON = { system_id: 'OR-PREF', agency_name: 'preference points', kind: 'preference', applies_to: { residency: 'both', species: ['buck deer', 'elk', 'pronghorn', 'antlerless deer', 'spring bear'] } };

// How each state's points work, in one or two plain sentences. Written from the state's own profile lines (src/states.mjs
// pointSystem and drawFacts, each traced to the agency there); tests/dashboard.test.mjs checks every figure against them.
export const RULES = {
  alaska: 'Every application gets a random number, and the lowest numbers get the permits.',
  arizona: 'Each point adds one random number to your application, and only your lowest number is used. Up to 20% of each hunt’s tags go to the most points first.',
  california: 'Some tags go to the most points and the rest are drawn at random. Points are kept separately for deer, elk, pronghorn and bighorn sheep.',
  colorado: 'For deer, elk, pronghorn and bear, the most points draw first. For moose, sheep and goat, points add weight in a random draw.',
  idaho: 'Every controlled hunt is a random drawing.',
  montana: 'Bonus points are squared in a random drawing, so each one counts for more. Nonresident combination licenses use preference points instead.',
  nevada: 'Your points squared, plus one, is how many draw numbers you get. Nevada keeps points for each hunt category.',
  'new-mexico': 'Each application gets one random number.',
  oregon: 'Most tags (75%) go to the most points, and 25% are drawn at random. Only your first choice uses points.',
  utah: 'For bonus-point hunts, 50% of permits go to the most points and the rest are random with extra numbers for points. General-season buck deer and most antlerless hunts use preference points.',
  washington: 'Points add weight to your application in the permit drawing. The agency does not print how much. You earn one per application, kept separately for each animal.',
  wyoming: 'In a point drawing, 75% go to the most points and 25% are random. Residents have points only for moose and bighorn sheep.',
};
export const ruleLine = (s) => RULES[s.slug] || s.pointSystem;

// Colorado's hybrid draw uses the primary draw's preference points: "it has no point of its own" (planner record).
const NOT_ITS_OWN = 'CO-HYBRID-DRAW';

// Montana's nonresident combination licenses share one balance, so they get one box (as in the Hunt Explorer,
// src/finder-rules.mjs), shown for the animals in `only`.
const ONE_BALANCE = 'MT-NR-COMBO-PREF';

// Short names where the agency's name for the system does not say which points it means.
const LABELS = {
  'NV-BG-BONUS': 'Big game', 'NV-TURKEY-BONUS': 'Turkey',
  'CA-PREF-DEER-PREMIUM': 'Premium deer hunts', 'CA-PREF-DEER-APPRENTICE': 'Apprentice hunts (juniors)',
  'UT-BONUS-LE-DEER': 'Limited-entry (bonus)', 'UT-BONUS-LE-ELK': 'Limited-entry (bonus)', 'UT-BONUS-LE-PRONGHORN': 'Limited-entry (bonus)',
  'UT-BONUS-OIAL': 'Once-in-a-lifetime (bonus)', 'UT-BONUS-ANTLERLESS-MOOSE-EWE-SHEEP': 'Antlerless moose, ewe sheep (bonus)',
  'UT-PREF-GENERAL-DEER': 'General season (preference)', 'UT-PREF-ANTLERLESS': 'Antlerless (preference)', 'UT-DEDICATED-HUNTER': 'Dedicated Hunter (preference)',
};

const slim = (p) => ({
  system_id: p.system_id, agency_name: p.agency_name, kind: p.kind,
  applies_to: { residency: (p.applies_to && p.applies_to.residency) || 'both', species: p.system_id === ONE_BALANCE ? [] : (p.applies_to && p.applies_to.species) || [] },
  ...(p.system_id === ONE_BALANCE ? { only: p.applies_to.species } : {}),
  ...(LABELS[p.system_id] ? { label: LABELS[p.system_id] } : {}),
  ...(sharedBalance(p.system_id) || {}),
  ...(p.effective_from ? { effective_from: p.effective_from } : {}),
});

export function pointStates(metas = metaOf) {
  return STATES.map((s) => {
    const cross = CROSS_STATE.find((c) => c.slug === s.slug);
    const meta = cross ? metas(s.slug) : null;
    const systems = s.slug === 'oregon' ? [OREGON] : ((meta && meta.planner && meta.planner.point_systems) || []).filter((p) => !['none', 'other'].includes(p.kind) && p.system_id !== NOT_ITS_OWN).map(slim);
    return { slug: s.slug, st: s.abbr, name: s.name, agency: s.agencyShort || s.agency, url: s.agencyUrl, hasPoints: s.hasPoints, system: s.pointSystem, rule: ruleLine(s), systems };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

// ODFW: "the average of the party's preference points", .51 rounds up and .50 down (engine/draw-rules/oregon.js).
const OREGON_PARTY = { method: 'average_rounded', decimals: 0, half_rule: 'down' };
const FOR_SITE = ['agency_words', 'source', 'words', 'how', 'also', 'note', 'rounding', 'points', 'last_permit_words'];

/**
 * How each state takes a party, for the browser (dist/data/w/party.json, js/people.js): the planner record's own party
 * rule for each kind of points and each drawing without points, and the plain lines of /draw-systems/<state>/.
 * topics = { slug: [{ t, gap? }] }. A rule the agency doesn't print stays null: nothing is worked out for it.
 */
export function partyData(topics, metas = metaOf) {
  const states = {};
  for (const s of STATES) {
    const cross = CROSS_STATE.find((c) => c.slug === s.slug);
    const meta = cross ? metas(s.slug) : null;
    const slimRule = (r) => (r && Object.keys(r).length ? Object.fromEntries(Object.entries(r).filter(([k]) => !FOR_SITE.includes(k) && !/_reason$/.test(k))) : null);
    const systems = s.slug === 'oregon'
      ? [{ system_id: OREGON.system_id, kind: OREGON.kind, species: OREGON.applies_to.species, res: 'both', rule: OREGON_PARTY }]
      : ((meta && meta.planner && meta.planner.point_systems) || []).filter((p) => !p.effective_from || p.effective_from <= new Date().toISOString().slice(0, 10)).map((p) => ({ system_id: p.system_id, kind: p.kind, species: (p.applies_to && p.applies_to.species) || [], res: (p.applies_to && p.applies_to.residency) || 'both', rule: slimRule(p.party_rule) }));
    states[s.slug] = { slug: s.slug, st: s.abbr, name: s.name, agency: s.agencyShort || s.agency, systems, lines: (topics[s.slug] || []).map((l) => ({ t: l.t, ...(l.gap ? { gap: true } : {}) })) };
  }
  return { states };
}

/** Point rules that an agency has announced but that are not in force yet (Colorado's 2028 draws). */
export function comingRules(states, today) {
  return states.flatMap((s) => s.systems.filter((p) => p.effective_from && p.effective_from > today).map((p) => ({ slug: s.slug, name: s.name, from: p.effective_from, text: p.agency_name, species: p.applies_to.species })));
}

/**
 * The separate balances a state keeps inside one system (Nevada's hunt categories, Washington's and Montana's application
 * types): the Hunt Explorer's own ids and words (its rows' `ps`), [{ id, of, name, group, res: 'R' | 'NR' | '' }].
 */
export function balancesOf(index) {
  const out = new Map();
  for (const h of index.hunts || []) {
    if (h.current === false) continue;
    (h.ps || []).forEach((ref, i) => {
      const [id, name] = String(ref || '').split('|');
      const sys = (index.systems || {})[id];
      if (!sys || !sys.of || !name) return;
      const res = i === 0 ? 'R' : 'NR';
      const cur = out.get(`${id}|${name}`);
      if (!cur) out.set(`${id}|${name}`, { id, of: sys.of, name, group: speciesGroup(h.species), res });
      else if (cur.res && cur.res !== res) cur.res = '';
    });
  }
  return [...out.values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
}

const TOP = 3;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);


function add(out, group, res, h) {
  const list = ((out[group] ||= {})[res] ||= []);
  list.push(h);
}
const rank = (out) => {
  for (const g of Object.values(out)) for (const r of Object.keys(g)) g[r] = g[r].sort((a, b) => b.tags - a.tags || a.code.localeCompare(b.code)).slice(0, TOP);
  return out;
};

/** One western state's list (dist/data/w/<slug>/index.json) → { <group>: { R: [...], NR: [...] } }. */
export function lookWestern(index) {
  const out = {};
  for (const h of index.hunts || []) {
    const group = speciesGroup(h.species);
    const tags = num(h.tags && h.tags.total);
    if (!tags || !BIG_GAME_GROUPS.includes(group) || h.current === false || h.youthOnly || (h.lim && h.lim.length)) continue;
    (h.how || []).forEach((how, i) => {
      const res = i === 0 ? 'R' : 'NR';
      if (how !== 'draw' || !h.open || h.open[res] === false || (res === 'NR' && h.closedNR)) return;
      const s = (h.season || [])[0];
      add(out, group, res, { code: h.code, id: h.hunt_id, name: h.name || null, species: h.species, weapon: h.weapon || null, tags, year: h.year, ...((h.units || []).length ? { units: h.units } : {}), ...(s && s.open ? { open: s.open, close: s.close } : {}) });
    });
  }
  return rank(out);
}

/** The same from an app pack's public list (dist/data/<state>/<year>.json: Oregon, Idaho). */
export function lookApp(doc, slugify) {
  const out = {};
  for (const h of doc.hunts || []) {
    const d = h.details || {};
    const group = speciesGroup(h.species);
    const tags = num(h.tags);
    if (!tags || !BIG_GAME_GROUPS.includes(group) || d.isYouth || d.isGeneral || !d.isControlled || d.isOutfitterAllocated || /only\)|private/i.test(`${d.seasonDatesText || ''} ${h.name}`)) continue;
    for (const res of ['R', 'NR']) {
      if ((res === 'R' && h.residency === 'nonresident') || (res === 'NR' && h.residency === 'resident')) continue;
      add(out, group, res, { code: slugify(h.huntCode), id: h.huntCode, name: h.name || null, species: h.species, weapon: h.weapon || null, tags, year: h.year, ...(d.seasonDatesText ? { when: d.seasonDatesText } : {}) });
    }
  }
  return rank(out);
}

/** The whole file, from the public data already written to `out`. */
export function dashData(out, slugify) {
  const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
  const states = pointStates();
  const look = {};
  const years = (read(join(out, 'data', 'index.json')) || { states: {} }).states;
  for (const s of states) {
    const western = read(join(out, 'data', 'w', s.slug, 'index.json'));
    const app = !western && years[s.slug] ? read(join(out, 'data', s.slug, `${Math.max(...years[s.slug])}.json`)) : null;
    if (western) {
      look[s.slug] = lookWestern(western);
      const balances = balancesOf(western);
      if (balances.length) s.balances = balances;
    }
    else if (app) look[s.slug] = lookApp(app, slugify);
  }
  return { format: 'huntplan-dash/1', states, look };
}
