// The Western planner page's pure helpers (public/js/western-plan-lib.js) and the build step that writes the
// planner inputs (src/plan-emit.mjs): public parts never carry a paid field, paid parts only under dist/_data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as L from '../public/js/western-plan-lib.js';
import { partsBySize, emitPlanner } from '../src/plan-emit.mjs';
import { PLANNER_PAID_OR_UNUSED, PUBLIC_ODDS_KEYS } from '../engine/western/adapter.js';
import { PAID_PLANNER_KEYS, isPaidFeatureKey } from '../src/western-fields.mjs';
import { CROSS_STATE } from '../src/western-slugs.mjs';
import * as E from '../engine/western/index.js';

test('stateAccess: western states by Access.western, Idaho by its own state access', () => {
  assert.equal(L.stateAccess(null, 'nevada'), 'locked');
  assert.equal(L.stateAccess({ access: { western: { nevada: 'included' } } }, 'nevada'), 'included');
  assert.equal(L.stateAccess({ access: { western: { nevada: 'locked' } } }, 'nevada'), 'locked');
  assert.equal(L.stateAccess({ access: { western: { idaho: 'included' }, states: {} } }, 'idaho'), 'locked');
  assert.equal(L.stateAccess({ access: { states: { idaho: 'included' } } }, 'idaho'), 'included');
});

test('partUrls: public parts always, paid parts only when included', () => {
  const meta = { groups: { elk: { file: 'elk', pub: 2, paid: 3 }, 'bighorn sheep': { file: 'bighorn-sheep', pub: 1, paid: 1 } } };
  const locked = L.partUrls('nevada', meta, ['elk', 'moose'], 'locked');
  assert.deepEqual(locked, [{ group: 'elk', file: 'elk', pub: ['/data/w/nevada/planner/pub-elk-0.json', '/data/w/nevada/planner/pub-elk-1.json'], paid: [] }]);
  const open = L.partUrls('nevada', meta, ['bighorn sheep'], 'included');
  assert.deepEqual(open[0].paid, ['/api/w/planner?state=nevada&group=bighorn-sheep&part=0']);
});

test('mergeParts: paid is null unless every paid part arrived', () => {
  const pub = [{ hunts: [{ record_id: 'a' }] }, { hunts: [{ record_id: 'b' }] }];
  assert.equal(L.mergeParts('elk', pub, []).paid, null);
  assert.equal(L.mergeParts('elk', pub, [{ hunts: {} }, null]).paid, null);
  const m = L.mergeParts('elk', pub, [{ hunts: { a: 1 }, history: [{ _index: 2 }] }, { hunts: { b: 2 }, history: [{ _index: 1 }] }]);
  assert.deepEqual(m.pub.hunts.map((h) => h.record_id), ['a', 'b']);
  assert.deepEqual(m.paid.hunts, { a: 1, b: 2 });
  assert.equal(m.paid.history.length, 2);
});

test('reasonsShown: locked drops the chance words and lines built on figures, keeps the rest word for word', () => {
  const line = { chance: { words: 'Drawn 12% of the time.' }, reason: ['Drawn 12% of the time.', 'That is 3 points.', 'Opens in September.', 'Harvest success 40%.'] };
  assert.deepEqual(L.reasonsShown(line, false), line.reason);
  assert.deepEqual(L.reasonsShown(line, true), ['Opens in September.']);
  assert.deepEqual(L.reasonsShown({}, true), []);
});

test('splitLong: within 20 years, later, and no year', () => {
  const s = L.splitLong([{ year_reached: 2030 }, { year_reached: 2046 }, { year_reached: 2057 }, { year_reached: null }], 2027);
  assert.deepEqual(s.within.map((l) => l.year_reached), [2030, 2046]);
  assert.deepEqual(s.later.map((l) => l.year_reached), [2057]);
  assert.equal(s.noYear.length, 1);
});

test('pointInputs: one input per point system with points, per species, by residency', () => {
  const meta = { st: 'XX', planner: { point_systems: [
    { system_id: 'XX-NONE', kind: 'none', applies_to: { residency: 'both' } },
    { system_id: 'XX-PREF', kind: 'preference', applies_to: { residency: 'both', species: ['Elk', 'Deer'] } },
    { system_id: 'XX-NR', kind: 'bonus', applies_to: { residency: 'nonresident' } },
  ] } };
  const hunter = { points: { XX: { 'XX-PREF': { elk: 4 }, 'XX-NR': 2 } } };
  const nr = L.pointInputs(meta, hunter, 'NR', [], E.speciesMatches);
  assert.deepEqual(nr.map((i) => [i.system.system_id, i.species, i.value]), [['XX-PREF', 'elk', 4], ['XX-PREF', 'deer', null], ['XX-NR', null, 2]]);
  const r = L.pointInputs(meta, hunter, 'R', ['elk'], E.speciesMatches);
  assert.deepEqual(r.map((i) => [i.system.system_id, i.species]), [['XX-PREF', 'elk']]);
});

test('withPoint and readPointValue: blank is never 0; only 0-99 with up to 3 decimals', () => {
  let p = L.withPoint({}, 'MT', 'MT-B', 'elk', 3);
  assert.deepEqual(p, { MT: { 'MT-B': { elk: 3 } } });
  p = L.withPoint(p, 'MT', 'MT-B', 'elk', '');
  assert.deepEqual(p, {});
  assert.deepEqual(L.withPoint({}, 'WY', 'WY-P', null, 0), { WY: { 'WY-P': 0 } });
  assert.deepEqual(L.readPointValue(''), { ok: true, value: null });
  assert.deepEqual(L.readPointValue('0'), { ok: true, value: 0 });
  assert.deepEqual(L.readPointValue('4.5'), { ok: true, value: 4.5 });
  for (const t of ['100', '-1', 'abc', '1.2345', '1e2']) assert.equal(L.readPointValue(t).ok, false, t);
});

test('huntHref: hunt pages by the website code; none when the hunt has no code', () => {
  const meta = { codes: { 'NV:1:elk': 'E1' } };
  assert.equal(L.huntHref('nevada', meta, 'NV:1:elk'), '/nevada/hunts/E1/');
  assert.equal(L.huntHref('nevada', meta, 'NV:2:elk'), null);
  assert.equal(L.huntHref('idaho', { ...meta, huntPages: false }, 'NV:1:elk'), '/idaho/hunts/');
});

test('adapter keeps every paid planner key out of the public meta', () => {
  for (const k of PAID_PLANNER_KEYS) assert.ok(PLANNER_PAID_OR_UNUSED.includes(k), k);
});

test('partsBySize: consecutive parts under the limit, at least one item each, one empty part for none', () => {
  const items = Array.from({ length: 50 }, (_, i) => ({ i, s: 'x'.repeat(i * 10) }));
  const parts = partsBySize(items, 2000);
  assert.deepEqual(parts.flat(), items);
  for (const p of parts) assert.ok(p.length === 1 || JSON.stringify(p).length <= 2000 + p.length);
  assert.deepEqual(partsBySize([], 10), [[]]);
  assert.deepEqual(partsBySize([{ big: 'x'.repeat(100) }], 10).length, 1);
});

test('emitPlanner: public meta and parts under /data, paid parts and index only under /_data', () => {
  const root = mkdtempSync(join(tmpdir(), 'wp-emit-'));
  try {
    const cache = join(root, 'cache');
    const out = join(root, 'dist');
    const slug = CROSS_STATE[0].slug;
    mkdirSync(join(cache, slug), { recursive: true });
    const meta = { format: 'whp-planner-input/1', commit: 'abc', st: 'XX', agency: 'Fixture', planner: { point_systems: [] }, order: [['XX:1:elk', 'elk', 2026, 2027]], groups: { elk: { file: 'elk', hunts: 1 } } };
    writeFileSync(join(cache, slug, 'meta.json'), JSON.stringify(meta));
    writeFileSync(join(cache, slug, 'pub-elk.json'), JSON.stringify({ format: meta.format, hunts: [{ record_id: 'XX:1:elk' }] }));
    writeFileSync(join(cache, slug, 'paid-elk.json'), JSON.stringify({ format: meta.format, hunts: { 'XX:1:elk': { odds: { R: [{ applicants: 5 }] } } }, history: [{ _index: 0 }] }));
    const saved = console.warn;
    console.warn = () => {};
    let res;
    try { res = emitPlanner(out, { cache, require: false }); } finally { console.warn = saved; }
    assert.ok(res.states[slug]);
    const pubMeta = JSON.parse(readFileSync(join(out, 'data', 'w', slug, 'planner', 'meta.json'), 'utf8'));
    assert.deepEqual(pubMeta.groups.elk, { file: 'elk', hunts: 1, pub: 1, paid: 1 });
    assert.ok(!JSON.stringify(readdirSync(join(out, 'data', 'w', slug, 'planner'))).includes('paid'));
    const paid = JSON.parse(readFileSync(join(out, '_data', 'w', slug, 'planner', 'paid-elk-0.json'), 'utf8'));
    assert.equal(paid.hunts['XX:1:elk'].odds.R[0].applicants, 5);
    assert.deepEqual(JSON.parse(readFileSync(join(out, '_data', 'w', slug, 'planner', 'index.json'), 'utf8')).groups, { elk: { group: 'elk', paid: 1 } });
    assert.throws(() => emitPlanner(join(root, 'dist2'), { cache: join(root, 'none'), require: true }), /missing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// When a build is present, scan every public planner file it wrote.
const built = join(process.cwd(), 'dist', 'data', 'w');
const builtPlannerStates = existsSync(join(built, 'planner.json')) ? JSON.parse(readFileSync(join(built, 'planner.json'), 'utf8')) : null;
const hasBuiltPlanner = builtPlannerStates && Object.keys(builtPlannerStates.states || builtPlannerStates).length > 0;
test('built public planner files carry no paid field', { skip: !hasBuiltPlanner && 'no build with planner data' }, () => {
  let scanned = 0;
  for (const { slug } of CROSS_STATE) {
    const dir = join(built, slug, 'planner');
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      assert.ok(!f.startsWith('paid'), `${slug}/${f}`);
      const doc = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      scanned += 1;
      if (f === 'meta.json') {
        for (const k of PLANNER_PAID_OR_UNUSED) assert.ok(!(k in (doc.planner || {})), `${slug} meta planner.${k}`);
        continue;
      }
      for (const h of doc.hunts) {
        assert.equal(h.history, undefined, h.record_id);
        for (const side of Object.values(h.odds || {})) for (const row of side || []) for (const k of Object.keys(row)) assert.ok(PUBLIC_ODDS_KEYS.includes(k), `${h.record_id} odds.${k}`);
        for (const k of Object.keys(h.features || {})) assert.ok(!isPaidFeatureKey(k), `${h.record_id} features.${k}`);
      }
    }
  }
  assert.ok(scanned > 0);
});

/* ---- the free form: nothing chosen for the hunter, plain party rules, messages instead of silent changes ---- */

const planner = (systems) => ({ st: 'CO', planner: { point_systems: systems } });
const sys = (system_id, party_rule, species = ['deer', 'elk']) => ({ system_id, kind: 'preference', agency_name: system_id, applies_to: { species, residency: 'both' }, party_rule });

test('startStates: only home states and states with points are ticked, never the first three', () => {
  const ready = [{ st: 'AK', slug: 'alaska' }, { st: 'AZ', slug: 'arizona' }, { st: 'CO', slug: 'colorado' }, { st: 'WY', slug: 'wyoming' }];
  assert.deepEqual(L.startStates(ready, []), []);
  assert.deepEqual(L.startStates(ready, [{ home_state: null, points: {} }]), []);
  assert.deepEqual(L.startStates(ready, [{ home_state: 'WY', points: { CO: { X: { elk: 0 } }, OR: { 'OR-PREF': { elk: 3 } } } }]), ['colorado', 'wyoming']);
});

test('readAge: a message for what can’t be an age, never a silent change', () => {
  assert.deepEqual(L.readAge(''), { ok: true, value: null });
  assert.deepEqual(L.readAge('40'), { ok: true, value: 40 });
  for (const t of ['-5', '400', '12.5', 'x']) assert.equal(L.readAge(t).ok, false, t);
  assert.equal(L.readAge('', true).ok, false, 'a number box that holds letters reads as empty');
});

test('Colorado: the hybrid draw uses the preference points, so they are asked once and kept for both', () => {
  const meta = planner([sys('CO-PREF-DEER-ELK-PRONGHORN-BEAR'), { ...sys('CO-HYBRID-DRAW'), kind: 'hybrid' }]);
  const boxes = L.pointInputs(meta, { points: { CO: { 'CO-HYBRID-DRAW': { elk: 6 } } } }, 'NR', ['elk'], E.speciesMatches);
  assert.deepEqual(boxes.map((x) => [x.system.system_id, x.species, x.value]), [['CO-PREF-DEER-ELK-PRONGHORN-BEAR', 'elk', 6]], 'an older entry kept under the hybrid draw still shows');
  const p = L.withPoint({}, 'CO', 'CO-PREF-DEER-ELK-PRONGHORN-BEAR', 'elk', 7);
  assert.deepEqual(p, { CO: { 'CO-PREF-DEER-ELK-PRONGHORN-BEAR': { elk: 7 }, 'CO-HYBRID-DRAW': { elk: 7 } } });
  assert.deepEqual(L.withPoint(p, 'CO', 'CO-PREF-DEER-ELK-PRONGHORN-BEAR', 'elk', ''), {});
  assert.deepEqual(L.withPoint({}, 'WY', 'WY-X', null, 2), { WY: { 'WY-X': 2 } });
});

test('party rules in plain words, never the record’s code word', () => {
  for (const method of ['average', 'average_rounded', 'average_truncated', 'lowest', 'not allowed']) {
    const w = L.partyRuleWords({ method, decimals: 0 });
    assert.ok(w.length > 20 && !/_/.test(w), w);
  }
  assert.equal(L.partyRuleWords({ words: 'up to four people' }), 'Up to four people.');
  assert.equal(L.partyRuleWords({}), '');
  assert.equal(L.partyRuleWords({ method: 'something_new' }), '');
});

test('party sizes: the largest any drawing takes, a warning when the party is bigger, no limit invented', () => {
  const meta = planner([sys('A', { method: 'average_rounded', max_party_size: 4 }), sys('B', { method: 'not allowed' }), sys('C', { method: 'not allowed' }, ['bighorn sheep']), sys('D', { method: 'lowest' }, ['bear']), sys('E', {}, ['turkey'])]);
  const rows = L.partySizes(meta, ['elk', 'bighorn sheep', 'bear', 'turkey'], 5, E);
  assert.deepEqual(rows.map((r) => [r.species, r.max, r.over]), [['elk', 4, true], ['bighorn sheep', 1, true], ['bear', null, false]]);
  assert.equal(L.partySizes(meta, ['elk'], 4, E)[0].over, false);
  assert.equal(L.partySizeWords(rows), 'up to 4 hunters for elk; no party applications for bighorn sheep; parties allowed (our records give no largest size) for bear');
});

test('upcomingFirst: a passed date never leads', () => {
  const d = [{ name: 'past', apply_close: '2026-05-01' }, { name: 'none' }, { name: 'last', last_published: { apply_close: '2026-04-01' } }, { name: 'later', apply_close: '2027-06-01' }, { name: 'soon', apply_open: '2026-12-01', apply_close: '2027-01-05' }, { name: 'older', apply_close: '2025-05-01' }];
  assert.deepEqual(L.upcomingFirst(d, '2026-12-25').map((x) => x.name), ['soon', 'later', 'last', 'none', 'past', 'older']);
});
