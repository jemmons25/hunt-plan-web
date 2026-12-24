// The Western planner on the website (engine/western, copied from the app repo by scripts/sync-western-planner.mjs).
//
// 1. The app repo's own planner tests, run against the website's copy (tests/western-planner/, 88 tests).
// 2. The copy is the app's code: every engine file is the app file plus one header line (load.js: plus the
//    node-shim import), checked against engine/western/SOURCE.json, and the app checkout when HUNTPLAN_APP_DIR is set.
// 3. Parity of the website's split bundles (engine/western/adapter.js): for each state and species group, the
//    group's public part joined with its paid part gives the same buildPlan, suggestHunts and evaluateHunt
//    output as the whole bundle loadState makes. On the fixtures always; on every real state with HUNTPLAN_APP_DIR.
// 4. The public part (what free users' browsers get) has no paid field.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as E from '../engine/western/index.js';
import { splitBundle, joinBundle, groupOf, groupsForProfile, PUBLIC_ODDS_KEYS } from '../engine/western/adapter.js';
import { isPaidFeatureKey, PAID_ODDS_FIELDS } from '../src/western-fields.mjs';
import { patchLoad, patchTest } from '../scripts/sync-western-planner.mjs';

await import('./western-planner/index.js');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = JSON.parse(readFileSync(join(ROOT, 'engine', 'western', 'SOURCE.json'), 'utf8'));
const APP_DIR = process.env.HUNTPLAN_APP_DIR || process.env.APP_REPO_DIR || null;
const haveApp = !!(APP_DIR && existsSync(join(APP_DIR, 'planner', 'load.js')) && existsSync(join(APP_DIR, 'planner-data')));
const TODAY = '2026-12-24';
const sha = (b) => createHash('sha256').update(b).digest('hex');

test('engine/western is the app repo planner plus a header line (load.js: plus the node-shim import)', () => {
  const files = Object.keys(SOURCE.engine);
  assert.ok(files.length >= 20, 'every engine file is recorded');
  assert.match(SOURCE.commit, /^[0-9a-f]{40}$/);
  for (const src of files) {
    const rel = src.replace(/^planner\//, '');
    const text = readFileSync(join(ROOT, 'engine', 'western', rel), 'utf8');
    const first = text.slice(0, text.indexOf('\n') + 1);
    assert.equal(first, `// Copied from ${SOURCE.repo} ${src} at ${SOURCE.commit} by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.\n`, rel);
    if (haveApp) {
      const orig = readFileSync(join(APP_DIR, src), 'utf8');
      assert.equal(text.slice(first.length), rel === 'load.js' ? patchLoad(orig) : orig, `${rel} equals the app file`);
      assert.equal(sha(Buffer.from(orig)), SOURCE.engine[src].sha256, `${rel} checksum`);
    }
  }
  const load = readFileSync(join(ROOT, 'engine', 'western', 'load.js'), 'utf8');
  assert.ok(!/from 'node:/.test(load), 'load.js reads node modules only through node-shim.js');
  for (const src of Object.keys(SOURCE.tests)) {
    if (!/\.js$/.test(src) || !haveApp) continue;
    const rel = src.replace(/^planner\/test\//, '');
    assert.equal(readFileSync(join(ROOT, 'tests', 'western-planner', rel), 'utf8'), patchTest(readFileSync(join(APP_DIR, src), 'utf8')), rel);
  }
});

test('patchTest only repoints the engine imports', () => {
  assert.equal(patchTest("import { a } from '../index.js';\nconst m = await import('../index.js');\nimport { b } from './helpers.js';"),
    "import { a } from '../../engine/western/index.js';\nconst m = await import('../../engine/western/index.js');\nimport { b } from './helpers.js';");
});

const strip = (plan) => { const c = JSON.parse(JSON.stringify(plan)); delete c.built_utc; return c; };
const roundTrip = (x) => JSON.parse(JSON.stringify(x));

/** Joined parts for these groups of a split state (as the browser gets them: JSON). */
function joined(split, groups, { paid = true } = {}) {
  const meta = roundTrip(split.meta);
  const parts = groups.map((g) => {
    const G = split.groups[g];
    return roundTrip({ pub: { group: g, hunts: G.pub }, paid: paid ? { group: g, hunts: G.paid, history: G.history } : null });
  });
  return joinBundle(meta, parts);
}

function profileFor(bundle, species, { party = false } = {}) {
  const p = E.createProfile();
  const a = E.addHunter(p, { name: 'Nonresident', home_state: 'OR', weapons: ['rifle', 'archery'] });
  const b = E.addHunter(p, { name: 'Resident', home_state: bundle.state, weapons: ['muzzleloader'] });
  for (const [i, s] of ((bundle.planner && bundle.planner.point_systems) || []).filter((x) => x.kind !== 'none').slice(0, 4).entries()) {
    E.setPoints(p, a.id, bundle.state, s.system_id, 2 + i);
    E.setPoints(p, b.id, bundle.state, s.system_id, 7);
  }
  E.setPreferences(p, { species, budget_per_year: 2500, months: [9, 10], style: 'trophy' });
  if (party) E.addParty(p, { name: 'Camp', hunter_ids: [a.id, b.id] });
  return p;
}

function assertParity(full, split, groups, label) {
  const j = joined(split, groups);
  assert.equal(j.paid, true);
  const profile = profileFor(full, groups, { party: true });
  assert.deepStrictEqual(strip(E.buildPlan({ [full.state]: j }, profile, { today: TODAY })), strip(E.buildPlan({ [full.state]: full }, profile, { today: TODAY })), `${label}: buildPlan`);
  for (const h of profile.hunters) {
    assert.deepStrictEqual(roundTrip(E.suggestHunts({ [full.state]: j }, profile, { hunterId: h.id, today: TODAY })), roundTrip(E.suggestHunts({ [full.state]: full }, profile, { hunterId: h.id, today: TODAY })), `${label}: suggestHunts`);
  }
  const hunter = profile.hunters[0];
  for (const hunt of full.hunts.filter((h) => groups.includes(groupOf(h.species))).slice(0, 40)) {
    assert.deepStrictEqual(roundTrip(E.evaluateHunt(j, j.huntsById.get(hunt.record_id), { hunter, today: TODAY })), roundTrip(E.evaluateHunt(full, hunt, { hunter, today: TODAY })), `${label}: evaluateHunt ${hunt.record_id}`);
  }
}

function assertPublicClean(split, label) {
  const pub = JSON.stringify(split.meta);
  assert.ok(!/"history"\s*:\s*\[\s*\{/.test(pub), `${label}: no history in meta`);
  for (const [g, G] of Object.entries(split.groups)) {
    for (const h of G.pub) {
      for (const list of Object.values(h.odds)) for (const o of list) assert.deepEqual(Object.keys(o).filter((k) => !PUBLIC_ODDS_KEYS.includes(k)), [], `${label} ${g} ${h.record_id}: public odds keys`);
      if (h.features) for (const k of Object.keys(h.features)) assert.ok(!isPaidFeatureKey(k), `${label} ${h.record_id}: paid feature ${k} on the public side`);
      if (h.features && h.features.null_reasons) for (const k of Object.keys(h.features.null_reasons)) assert.ok(!isPaidFeatureKey(k), `${label}: paid null reason ${k}`);
      assert.deepEqual(h.history, undefined);
      assert.deepEqual(Object.keys(h.raw.extra || {}).filter((k) => !['hunt_key', 'null_reason'].includes(k)), []);
    }
    const text = JSON.stringify(G.pub);
    for (const f of PAID_ODDS_FIELDS) assert.ok(!text.includes(`"${f}"`), `${label} ${g}: ${f} in the public part`);
  }
}

test('split and join: fixtures give the same plan, suggestions and evaluations as the whole bundle', async () => {
  const H = await import('./western-planner/helpers.js');
  const { bundles } = H.fixtures(['MT', 'ID', 'WY', 'UT', 'NV', 'NM', 'WA']);
  let checked = 0;
  for (const full of Object.values(bundles)) {
    const split = splitBundle(full, { isPaidFeatureKey, commit: 'fixture' });
    assertPublicClean(split, full.state);
    const groups = Object.keys(split.groups);
    for (const g of groups) assertParity(full, split, [g], `${full.state} ${g}`);
    if (groups.length > 1) assertParity(full, split, groups, `${full.state} all groups`);
    checked += groups.length;
  }
  assert.ok(checked >= 7);
});

test('free (no paid part): the engine sees no odds and no history', async () => {
  const H = await import('./western-planner/helpers.js');
  const full = H.fixtures(['MT']).bundles.MT;
  const split = splitBundle(full, { isPaidFeatureKey });
  const free = joined(split, Object.keys(split.groups), { paid: false });
  assert.equal(free.paid, false);
  assert.deepEqual(free.planner.history, []);
  for (const h of free.hunts) for (const list of Object.values(h.odds || {})) for (const o of list) assert.equal(o.by_point_level, undefined);
  const plan = E.buildPlan({ MT: free }, profileFor(full, ['elk']), { today: TODAY });
  assert.equal(plan.format, 'WHP-PLAN');
  assert.ok(Array.isArray(plan.hunters[0].short_term.deadlines));
});

test('groupsForProfile: species groups plus the groups of saved hunts, only groups the state has', async () => {
  const H = await import('./western-planner/helpers.js');
  const full = H.fixtures(['MT']).bundles.MT;
  const { meta } = splitBundle(full, { isPaidFeatureKey });
  const p = E.createProfile();
  E.addHunter(p, { name: 'A', home_state: 'OR' });
  E.setPreferences(p, { species: ['elk', 'moose'] });
  assert.deepEqual(groupsForProfile(p, meta), Object.keys(meta.groups).filter((g) => g === 'elk'));
});

test('real data: every state, split parts give the whole bundle\'s plan', { skip: haveApp ? false : 'set HUNTPLAN_APP_DIR to an ORHUNTPLAN checkout', timeout: 600_000 }, async () => {
  const { CROSS_STATE } = await import('../src/western-slugs.mjs');
  for (const { st } of CROSS_STATE) {
    const full = E.loadState(st, { appRoots: [join(APP_DIR, 'state-data', '{st}', 'app')], plannerFile: join(APP_DIR, 'planner-data', st, 'planner.json'), drawsFallbackRoots: [] });
    const split = splitBundle(full, { isPaidFeatureKey });
    assertPublicClean(split, full.state);
    const total = Object.values(split.groups).reduce((n, G) => n + G.pub.length, 0);
    assert.equal(total, full.hunts.length, `${st}: every hunt is in one group`);
    const top = Object.entries(split.groups).sort((a, b) => b[1].pub.length - a[1].pub.length).map(([g]) => g);
    for (const g of top.slice(0, 2)) assertParity(full, split, [g], `${st} ${g}`);
    assertParity(full, split, top.slice(0, 3), `${st} ${top.slice(0, 3).join('+')}`);
  }
});
