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
  const kinds = [...ev.main_draws.map((d) => (bundle.drawsById.get(d.draw_id) || {}).kind), ...(ev.step_draws || []).map((d) => d.kind)].filter(Boolean);
  return kinds.length ? kinds.some((k) => k === 'draw' || k === 'second draw') : hunt.season_type === 'controlled';
};

function pickFor(bundle, hunt, residency, lines, byId, today) {
  const ev = evaluateHunt(bundle, hunt, { residency, today });
  const draws = [...new Set([...ev.main_draws, ...(ev.step_draws || [])].map((d) => d.draw_id))];
  const kind = isDraw(ev, hunt, bundle) ? 'draw' : 'general';
  if (ev.open.open === false) return { draws, kind, closed: true, ids: [], tag: false };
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
  const tag = noTag || tagCovered(all, hunt.species);
  return { draws, kind, ids: items.filter((c) => !choice.includes(c.cost_id)).map((c) => c.cost_id), ...(choice.length ? { choice } : {}), tag, ...(tag ? {} : { why: 'none', possible: possibleTags(lines, { species: hunt.species, residency }) }) };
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
  const sets = [];
  const at = new Map();
  const hunts = {};
  for (const h of bundle.hunts) {
    const code = meta.codes && meta.codes[h.record_id];
    if (!code || h.stub) continue;
    const R = pickFor(bundle, h, 'R', lines, byId, today);
    const NR = pickFor(bundle, h, 'NR', lines, byId, today);
    const youth = !!(h.youth && h.youth.youth_only === true);
    // A youth-only hunt that names a youth license names its other lines for youths too (California, Washington).
    if (youth) for (const p of [R, NR]) { const l = p.ids.map((id) => byId.get(id)); if (l.some((c) => c.ages === 'youth')) for (const c of l) if (!c.ages) c.youth_same = true; }
    const set = { species: h.species || null, ...(youth ? { youth: true } : {}), R, NR };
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
