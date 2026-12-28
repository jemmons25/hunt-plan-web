// Each state's fees and which of them every hunt needs → dist/data/w/<slug>/costs.json (docs/COSTS.md). Build only.
//
// The choice of lines is the app engine's (engine/western evaluateHunt → costFor), the same one the planner shows.
// Four things in it are put right here, each from the agency's own words on the fee line:
//   - the same application fee named for two years' drawings is one fee (Alaska);
//   - a price for "each further" tag is not added to the first one (Montana Antelope B);
//   - "either this or that license" is a choice even where no hunt names it (Arizona population management hunts);
//   - a hunt that names fees for the other residency only has none tied to it, so nothing is added up.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateHunt } from '../engine/western/index.js';
import { joinBundle } from '../engine/western/adapter.js';
import { readyBundle } from '../public/js/western-plan-lib.js';
import { COSTS_FORMAT, feeLines, pickCosts, possibleTags, tagCovered, validateFees } from '../public/js/costs.js';
import { CROSS_STATE, codeSlug } from './western-slugs.mjs';
import { agencyName } from './western-agency.mjs';
import { withholdPaidText } from './western-fields.mjs';
import { westernState } from './western-data.mjs';
import { cancelledOf, closedTo, hasArcheryWindow, obtainOf, rowOnly, seasonRows } from '../public/js/hunt-terms.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'western-planner');
const readJson = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);

/** The states with a fee file: Oregon, Idaho and the ten western states. */
export const COST_STATES = Object.freeze(['oregon', ...CROSS_STATE.map((s) => s.slug)]);

/** data/fees/<slug>.json, checked. A file with a problem stops the build. */
export function loadFees(slug, ids = {}) {
  const doc = readJson(join(ROOT, 'data', 'fees', `${slug}.json`));
  if (!doc) return { state: slug, checked: null, items: [] };
  const bad = validateFees(doc, { slug, ...ids });
  if (bad.length) throw new Error(`data/fees/${slug}.json: ${bad.slice(0, 5).join('; ')}`);
  return doc;
}

const sourceFiles = (slug) => (readJson(join(ROOT, 'data', 'western', 'sources', `${slug}.json`)) || {}).files || {};
/** A hunt goes through a drawing for this residency when one of its draws, or a step before it, is one. */
const isDraw = (ev, hunt, bundle) => {
  // Washington's general seasons need only the license sold over the counter; its special-permit drawing is a separate extra.
  if (bundle.state === 'WA' && hunt.season_type === 'general' && ev.main_draws.some((d) => (bundle.drawsById.get(d.draw_id) || {}).kind === 'over the counter')) return false;
  const kinds = [...ev.main_draws.map((d) => (bundle.drawsById.get(d.draw_id) || {}).kind), ...(ev.step_draws || []).map((d) => d.kind)].filter(Boolean);
  return kinds.length ? kinds.some((k) => k === 'draw' || k === 'second draw') : hunt.season_type === 'controlled';
};

// A yearly license that covers a whole group of animals (Montana's Upland Game Bird License, Washington's small game
// license) is the hunt's own license: nothing more is needed to hunt one of them. Cranes and swans need their own permit.
const UPLAND = /grouse|pheasant|partridge|chukar|quail|ptarmigan|upland/i;
const MIGRATORY = /duck|goose|geese|coot|dove|snipe|rail\b|rails\b|merganser|waterfowl|brant|pigeon|gallinule|moorhen|migratory/i;
const WATERFOWL = /duck|goose|geese|merganser|waterfowl|brant|scaup/i;
const SMALL_GAME = /rabbit|hare\b|squirrel|small game/i;
const COVERS = [[/upland/i, UPLAND], [/migratory/i, MIGRATORY], [/small game|game bird/i, new RegExp(`${UPLAND.source}|${MIGRATORY.source}|rabbit|hare|squirrel|small game`, 'i')]];
export function groupLicense(items, species) {
  const sp = String(species || '');
  if (!sp || /crane|swan|turkey/i.test(sp)) return false;
  return items.some((c) => c.item === 'license' && COVERS.some(([of, animals]) => of.test(`${c.species || ''} ${c.name}`) && animals.test(sp)));
}

/**
 * What a small game or bird hunt still lacks, or '' when its named fees are complete: a hunting license, every stamp the
 * state sells for that kind of bird, and for ducks and geese the federal duck stamp (from age 16). null: not such a hunt,
 * or the agency sells a tag or permit for the animal (sage-grouse, crane, swan, turkey).
 */
export function birdHuntLacks(items, lines, species, residency) {
  const sp = String(species || '');
  if (!(UPLAND.test(sp) || MIGRATORY.test(sp) || SMALL_GAME.test(sp)) || /crane|swan|turkey|sage.?grouse|sharp-tailed grouse|other birds/i.test(sp)) return null;
  if (possibleTags(lines, { species: sp, residency }).some((id) => lines.find((c) => c.cost_id === id).item === 'tag')) return null;
  const licenses = items.filter((c) => c.item === 'license' && !/stamp|validation/i.test(c.name));
  if (!licenses.length) return 'license';
  const has = (re) => items.some((c) => re.test(c.name));
  const under16 = licenses.some((c) => /\bunder 16\b/i.test(c.name));
  if (WATERFOWL.test(sp) && !under16 && !has(/federal (?:duck|waterfowl|migratory)/i)) return 'stamp';
  const sold = lines.filter((c) => c.residency !== (residency === 'R' ? 'NR' : 'R') && c.amount > 0 && /stamp|validation|migratory bird/i.test(c.name) && !/federal/i.test(c.name));
  const needs = (c) => (/migratory/i.test(c.name) && MIGRATORY.test(sp)) || (/duck|waterfowl/i.test(c.name) && WATERFOWL.test(sp)) || (/upland/i.test(c.name) && UPLAND.test(sp));
  return sold.some((c) => needs(c) && !items.some((x) => x.name === c.name)) && !under16 && !licenses.some((c) => c.ages === 'youth') ? 'stamp' : '';
}

/** An archery license the agency asks for in archery seasons, by residency: shown beside the total, never in it. */
function archeryExtras(lines, hunt, page, residency, ids) {
  if (!page || !(hasArcheryWindow(page) || seasonRows(page).some((r) => rowOnly(r) === 'archery'))) return [];
  if (/-9(?:-|$)/.test(String(hunt.hunt_id)) && hunt.state === 'WY') return []; // "not needed with a Type 9 license"
  return lines.filter((c) => c.residency !== (residency === 'R' ? 'NR' : 'R') && c.item === 'license' && !c.species && c.amount !== null && !ids.includes(c.cost_id)
    && c.extra_for).map((c) => c.cost_id);
}

/** The hunt's cost record for one residency, with what the hunt page knows: closed, cancelled, had without a drawing. */
function pickFor(bundle, hunt, residency, lines, byId, today, page = null) {
  const own = page && obtainOf(page, residency);
  const p = pickLines(bundle, hunt, residency, lines, byId, today, !!own);
  if (page && cancelledOf(page)) return { draws: p.draws, kind: p.kind, closed: true, why: 'cancelled', ids: [], tag: false };
  const obtain = own;
  if (p.closed || (page && page.kind === 'closed') || (page && !obtain && closedTo(page)[residency])) return { draws: p.draws, kind: p.kind, closed: true, ids: [], tag: false };
  const said = p.extras || [];
  const extras = [...said, ...archeryExtras(lines, hunt, page, residency, [...p.ids, ...(p.choice || []), ...said.map((x) => x[0])])];
  const out = { ...p, ...(extras.length ? { extras } : {}) };
  // A permit from a landowner, an operator or a sale: there is no application to pay for.
  return obtain ? { ...out, kind: 'general', obtain: true, ids: p.ids.filter((id) => byId.get(id).item !== 'application fee') } : out;
}

/** obtained: this residency gets the hunt without the drawing (a Utah CWMU permit), so a drawing closed to it closes nothing. */
function pickLines(bundle, hunt, residency, lines, byId, today, obtained = false) {
  const ev = evaluateHunt(bundle, hunt, { residency, today });
  const draws = [...new Set([...ev.main_draws, ...(ev.step_draws || [])].map((d) => d.draw_id))];
  const kind = isDraw(ev, hunt, bundle) ? 'draw' : 'general';
  if (ev.open.open === false && !obtained) return { draws, kind, closed: true, ids: [], tag: false };
  const f = hunt.features || {};
  const named = f.cost_ids && !Array.isArray(f.cost_ids) ? f.cost_ids : null;
  const word = residency === 'R' ? 'resident' : 'nonresident';
  const other = residency === 'R' ? 'nonresident' : 'resident';
  const none = () => ({ draws, kind, ids: [], tag: false, why: named && named[other] && named[other].length ? 'other' : 'none', possible: possibleTags(lines, { species: hunt.species, residency }) });
  if (!ev.cost.known || (named && !(named[word] && named[word].length))) return none();
  let items = ev.cost.items.map((x) => byId.get(x.key)).filter(Boolean);
  if (items.length !== ev.cost.items.length) throw new Error(`costs: ${bundle.state} ${hunt.hunt_id}: a fee has no cost_id`);
  const raw = new Map(ev.cost.items.map((x) => [x.key, x]));
  items = items.filter((c) => !(raw.get(c.cost_id).required_for || []).some((r) => /each further/i.test(r)));
  items = items.filter((c, i) => !items.slice(i + 1).some((d) => d.item === c.item && c.item === 'application fee' && d.name === c.name && d.amount === c.amount && d.species === c.species));
  let choice = [];
  const alts = (ev.cost.or_instead || []).map((x) => x.key);
  if (alts.length) {
    // The engine counts the lowest-priced license and lists the rest as "or": the counted one is the choice's first.
    const first = items.filter((c) => c.item === 'license' && !/conservation|base hunting|every hunting license|prerequisite/i.test(`${c.name} ${(raw.get(c.cost_id).required_for || []).join(' ')} ${raw.get(c.cost_id).note || ''}`)).sort((a, b) => a.amount - b.amount)[0];
    if (first) choice = [first.cost_id, ...alts];
  } else {
    const either = items.filter((c) => c.one_of && c.item === 'license');
    if (either.length > 1) choice = either.sort((a, b) => a.amount - b.amount).map((c) => c.cost_id);
  }
  const all = [...items, ...choice.map((id) => byId.get(id))];
  // ADF&G's fee table has a resident locking tag for some animals only; the others need none.
  const noTag = bundle.state === 'AK' && residency === 'R' && !possibleTags(lines, { species: hunt.species, residency }).length && items.some((c) => c.item === 'license');
  const lacks = named ? birdHuntLacks(all, lines, hunt.species, residency) : null;
  const tag = lacks ? false : noTag || tagCovered(all, hunt.species) || groupLicense(all, hunt.species) || lacks === '';
  // Named for this hunt but needed only in one case (Wyoming's archery license, New Mexico's habitat stamp).
  const some = (ev.cost.conditional || []).filter((x) => byId.has(x.key)).map((x) => [x.key, x.words]);
  return { draws, kind, ids: items.filter((c) => !choice.includes(c.cost_id)).map((c) => c.cost_id), ...(some.length ? { extras: some } : {}), ...(choice.length ? { choice } : {}), tag, ...(tag ? {} : { why: lacks || 'none', possible: possibleTags(lines, { species: hunt.species, residency }) }) };
}

function westernDoc(slug) {
  const dir = join(CACHE, slug);
  const meta = readJson(join(dir, 'meta.json'));
  if (!meta || !meta.planner || !(meta.planner.costs || []).length) return null;
  const raw = withholdPaidText(slug, meta.planner.costs);
  const lines = feeLines(raw, { st: meta.st, files: sourceFiles(slug) });
  const byId = new Map(lines.map((c) => [c.cost_id, c]));
  const fees = loadFees(slug, { costIds: new Set(byId.keys()), drawIds: new Set(meta.draws.map((d) => d.draw_id)) });
  const parts = Object.values(meta.groups).map((g) => ({ pub: readJson(join(dir, `pub-${g.file}.json`)), paid: null }));
  const bundle = readyBundle(joinBundle(meta, parts));
  const today = String(meta.planner.built_utc || '2026-12-24').slice(0, 10);
  for (const c of lines) if (/archery season/i.test(c.name)) { c.extra_for = 'the archery season'; c.name = 'Archery license'; }
  for (const c of lines) if (/^bow and arrow license$/i.test(c.name)) c.extra_for = 'the archery-only season';
  const pages = new Map(((westernState(slug) || {}).hunts || []).map((h) => [h.code, h]));
  const sets = [];
  const at = new Map();
  const hunts = {};
  for (const h of bundle.hunts) {
    const code = meta.codes && meta.codes[h.record_id];
    if (!code || h.stub) continue;
    const R = pickFor(bundle, h, 'R', lines, byId, today, pages.get(code));
    const NR = pickFor(bundle, h, 'NR', lines, byId, today, pages.get(code));
    const youth = !!(h.youth && h.youth.youth_only === true);
    // A youth-only hunt that names a youth license names its other lines for youths too (California, Washington).
    if (youth) for (const p of [R, NR]) { const l = p.ids.map((id) => byId.get(id)); if (l.some((c) => c.ages === 'youth')) for (const c of l) if (!c.ages) c.youth_same = true; }
    const ages = youth && (h.youth.min_age != null || h.youth.max_age != null) ? [h.youth.min_age ?? null, h.youth.max_age ?? null] : null;
    const set = { species: h.species || null, ...(youth ? { youth: true, ...(ages ? { ages } : {}) } : {}), R, NR };
    const k = JSON.stringify(set);
    if (!at.has(k)) { at.set(k, sets.length); sets.push(set); }
    hunts[code] = [at.get(k), h.record_id];
  }
  return { format: COSTS_FORMAT, slug, st: meta.st, agency: agencyName(slug, meta.agency), fees, costs: lines, sets, hunts };
}

/** Oregon: data/fees/oregon.json carries its own `costs`. entries: [{ code, species, general, youth }]. */
export function listDoc({ slug, st, agency, fees, entries }) {
  const lines = feeLines(fees.costs || [], { st, files: {} });
  const sets = [];
  const at = new Map();
  const hunts = {};
  const { costs, ...timing } = fees;
  for (const e of entries) {
    const kind = e.general ? 'general' : 'draw';
    const one = (residency) => ({ draws: e.draws || [], kind, ...pickCosts(lines, { species: e.species, residency, kind, drawIds: e.draws || [] }), ...(residency === 'NR' && e.closedNR ? { closed: true } : {}) });
    const set = { species: e.species, ...(e.youth ? { youth: true } : {}), R: one('R'), NR: one('NR') };
    const k = JSON.stringify(set);
    if (!at.has(k)) { at.set(k, sets.length); sets.push(set); }
    hunts[e.code] = [at.get(k), null];
  }
  return { format: COSTS_FORMAT, slug, st, agency, fees: timing, costs: lines, sets, hunts };
}

const memo = new Map();
/** A state's costs.json document, or null when there is no fee list for it. */
export function costsDoc(slug) {
  if (!memo.has(slug)) memo.set(slug, slug === 'oregon' ? null : westernDoc(slug));
  return memo.get(slug);
}
/** src/hunt-pages.mjs gives Oregon's hunts once it has read them. */
export function setOregonHunts(entries, { agency }) {
  const fees = loadFees('oregon');
  memo.set('oregon', (fees.costs || []).length ? listDoc({ slug: 'oregon', st: 'OR', agency, fees, entries }) : null);
  return memo.get('oregon');
}

/** The key of a hunt in costs.json (`hunts`). */
export const costCode = (code) => codeSlug(code);

/** Write every state's costs.json (build.mjs). */
export function emitCosts(out) {
  const done = {};
  for (const slug of COST_STATES) {
    const doc = costsDoc(slug);
    if (!doc) { if (process.env.HUNTPLAN_REQUIRE_WESTERN === '1' && slug !== 'oregon') throw new Error(`emitCosts: no fee list for ${slug}`); continue; }
    const file = join(out, 'data', 'w', slug, 'costs.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(doc));
    done[slug] = Object.keys(doc.hunts).length;
  }
  return done;
}
