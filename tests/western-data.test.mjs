// Western states' data: the import (scripts/sync-western-data.mjs → .cache/western), the loader
// (src/western-data.mjs), the shards (src/western-emit.mjs) and GET /api/w/hunt.
// Run: node --test tests/western-data.test.mjs
//
// The data tests need the cache (node scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout>) and are
// skipped without it. With HUNTPLAN_APP_DIR (or APP_REPO_DIR) set to the same checkout, every odds record and
// every hunt line is also compared with the app's own file, field by field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as entitlementsApi from '../functions/api/entitlements.js';
import * as westernHunt from '../functions/api/w/hunt.js';
import { buildAccess, defaultEntitlementMap, entitlementMap, westernIncluded } from '../functions/_lib/entitlements.js';
import { normalizeWesternCode } from '../functions/_lib/western.js';
import { _resetWesternCache, textFilter, westernManifest, westernPaid, westernSlugs, westernState, WESTERN_CACHE_DIR } from '../src/western-data.mjs';
import { emitWestern, huntFinderRow } from '../src/western-emit.mjs';
import { HUNT_FINDER_FIELDS, HUNT_FINDER_OPTIONAL, PAID_EXTRA_RE, PAID_ODDS_FIELDS, PAID_QUOTA_RE, PUBLIC_ODDS_FIELDS, cleanTitle, isPaidFeatureKey, withholdPaidText } from '../src/western-fields.mjs';
import { CROSS_STATE, WESTERN_SLUGS, codeSlug } from '../src/western-slugs.mjs';
import { assignCodes, drawSystemsSection, kindOf, readCheck } from '../scripts/sync-western-data.mjs';
import { TEST_PAID_KEY, sealedAssets } from './helpers/sealed-assets.mjs';

const manifest = westernManifest();
const haveCache = !!manifest && Object.keys(manifest.states || {}).every((slug) => existsSync(join(WESTERN_CACHE_DIR(), slug, 'hunts.pub.json')));
const skipData = haveCache ? false : 'western cache missing (run scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout>)';
const APP_DIR = process.env.HUNTPLAN_APP_DIR || process.env.APP_REPO_DIR || null;
const haveApp = !!APP_DIR && existsSync(join(APP_DIR, 'state-data'));

const cachedJson = (slug, name) => JSON.parse(readFileSync(join(WESTERN_CACHE_DIR(), slug, name), 'utf8'));
const stripRef = ({ _ref, ...rest }) => rest;

/** Every key name anywhere in a value. */
function keysDeep(value, out = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => keysDeep(v, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { out.add(k); keysDeep(v, out); }
  return out;
}

// ------------------------------------------------------------------ pure helpers

test('hunt codes: URL-safe, species and unit-group suffixes, long codes hashed, clashes numbered', () => {
  const h = (key, species, suffix = '') => ({ join_key: key, raw: { species }, record_id: `NV:${key}:${species}${suffix}` });
  const codes = assignCodes([
    h('100-00', 'deer'), h('100-00', 'elk'), h('2151', 'pronghorn', '#011'), h('2151', 'pronghorn', '#012+013+014'),
    h('AB 1', 'elk'), h('ab-1', 'elk'), h('X', 'elk', `#${'very long printed area '.repeat(6)}`),
  ], 'nv');
  assert.deepEqual(codes.slice(0, 6), ['100-00-deer', '100-00-elk', '2151-011', '2151-012-013-014', 'ab-1', 'ab-1-2']);
  assert.ok(codes[6].length <= 60 && /-[0-9a-f]{8}$/.test(codes[6]), codes[6]);
  for (const c of codes) assert.match(c, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(codeSlug('  SMS03O1A '), 'sms03o1a');
  assert.equal(normalizeWesternCode('SMS03O1A'), 'sms03o1a');
  assert.equal(normalizeWesternCode('../../x'), 'x');
  assert.equal(normalizeWesternCode('***'), null);
  assert.equal(kindOf('general'), 'general');
  assert.equal(kindOf('otc'), 'general');
  assert.equal(kindOf('controlled'), 'draw');
  assert.equal(kindOf('registration'), 'registration');
  const text = '# x\n## AK — Alaska\nline a\n\n## AZ — Arizona\nline b\n';
  assert.equal(drawSystemsSection(text, 'ak'), '## AK — Alaska\nline a\n');
  assert.equal(drawSystemsSection(text, 'co'), null);
});

test('Hunt Finder rows carry only HUNT_FINDER_FIELDS', () => {
  const row = huntFinderRow({ code: 'a', hunt_id: 'A', name: 'n', species: 's', weapon: 'w', units: ['1'], season_dates: [{ open: '2026-09-01', close: '2026-09-30', text: 't' }], tags_total: 5, tags_resident: null, tags_nonresident: 1, residency: { R: true, NR: true, combined: false }, closed_to_nonresidents: false, kind: 'draw', season_type: 'controlled', year: 2026, current: true, youth: null, draws: [{ draw_id: 'D1' }, { draw_id: 'D1' }], lines: [{ secret: 1 }] });
  assert.deepEqual(Object.keys(row).filter((k) => !HUNT_FINDER_OPTIONAL.includes(k)).sort(), HUNT_FINDER_FIELDS.filter((k) => !HUNT_FINDER_OPTIONAL.includes(k)).sort());
  assert.deepEqual(row.draws, ['D1']);
  assert.deepEqual(row.season, [{ open: '2026-09-01', close: '2026-09-30' }]);
});

// ------------------------------------------------------------------ entitlements

test('western states are included through all_states, western, or their own state plan; Oregon and Idaho unchanged', () => {
  const map = defaultEntitlementMap();
  assert.equal(map.western, 'western');
  assert.equal(map.all_states, 'all');
  for (const ids of [['state_oregon'], ['pro'], ['state_idaho'], []]) {
    const a = buildAccess(ids);
    for (const slug of WESTERN_SLUGS) assert.equal(a.western[slug], 'locked', `${ids} must not unlock ${slug}`);
  }
  // A western state's own plan opens that state only.
  for (const own of ['wyoming', 'new-mexico'].filter((s) => WESTERN_SLUGS.includes(s))) {
    const a = buildAccess([`state_${own.replace(/-/g, '_')}`]);
    for (const slug of WESTERN_SLUGS) assert.equal(a.western[slug], slug === own ? 'included' : 'locked', `${own} → ${slug}`);
  }
  for (const ids of [['all_states'], ['western']]) {
    const a = buildAccess(ids);
    for (const slug of WESTERN_SLUGS) assert.equal(a.western[slug], 'included');
  }
  // Access.states keeps its meaning: western never touches Oregon or Idaho.
  assert.equal(buildAccess(['western']).states.oregon, 'locked');
  assert.equal(buildAccess(['western']).states.idaho, 'locked');
  assert.equal(buildAccess(['pro']).states.oregon, 'included');
  assert.equal(buildAccess(['all_states']).states.idaho, 'included');
  assert.equal(buildAccess(['western']).states.wyoming, 'coming-soon');
  // A product bought under another entitlement id still counts when the map names the product.
  const m2 = entitlementMap({ REVENUECAT_ENTITLEMENT_MAP: JSON.stringify({ huntplan_western_annual: 'western' }) });
  assert.equal(westernIncluded(['x'], m2, { x: { productId: 'huntplan_western_annual' } }), true);
  assert.equal(westernIncluded(['x'], m2, { x: { productId: 'other' } }), false);
});

// ------------------------------------------------------------------ the imported data

test('manifest: app commit, checksums and check lines for every state', { skip: !manifest && 'no manifest' }, () => {
  assert.match(manifest.app.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(manifest.states).sort(), CROSS_STATE.map((s) => s.slug).sort());
  for (const [slug, s] of Object.entries(manifest.states)) {
    assert.match(s.check, /problems: 0\s*$/, slug);
    for (const [file, f] of Object.entries(s.files)) assert.match(f.sha256, /^[0-9a-f]{64}$/, `${slug} ${file}`);
    assert.equal(s.huntPages, slug !== 'idaho');
  }
});

/**
 * The state's odds records, each once. One drawing printed on two lines (Montana 411-20) is on both of its hunts
 * (shareTwinOdds, scripts/sync-western-data.mjs); a record on hunts of different numbers or species is an error.
 */
function oddsOnce(slug, pub, paid) {
  const on = new Map();
  for (const h of pub.hunts) for (const o of paid.hunts[h.code].odds) on.set(o._ref, [...(on.get(o._ref) || []), `${h.hunt_id}|${h.species}`]);
  for (const [ref, keys] of on) assert.equal(new Set(keys).size, 1, `${slug} ${ref} is on hunts of different numbers`);
  if (slug !== 'montana') assert.ok([...on.values()].every((k) => k.length === 1), `${slug} odds record on two hunts`);
  const all = [...Object.values(paid.hunts).flatMap((h) => h.odds), ...paid.state_paid.odds_unattached];
  return [...new Map(all.map((o) => [o._ref, o])).values()];
}

test('record counts match the manifest', { skip: skipData }, () => {
  for (const [slug, m] of Object.entries(manifest.states)) {
    const c = m.counts;
    const pub = cachedJson(slug, 'hunts.pub.json');
    const paid = cachedJson(slug, 'hunts.paid.json');
    assert.equal(pub.hunts.length, c.hunts, `${slug} hunts`);
    assert.equal(Object.keys(paid.hunts).length, c.hunts, `${slug} paid hunts`);
    // Every hunts.json line is on exactly one hunt (current or other years) or listed as unattached.
    const lineRefs = [...pub.hunts.flatMap((h) => [...h.lines, ...h.otherYears.flatMap((y) => y.lines)]), ...pub.unattachedLines].map((l) => l._ref);
    assert.equal(lineRefs.length, c.hunt_records, `${slug} hunt lines`);
    assert.equal(new Set(lineRefs).size, c.hunt_records, `${slug} no line twice`);
    assert.equal(m.files[`state-data/${m.st.toLowerCase()}/app/hunts.json`].records, c.hunt_records);
    // Every odds.json record is on its hunt (both lines of a hunt printed twice) or listed as unattached.
    assert.equal(oddsOnce(slug, pub, paid).length, c.odds_records, `${slug} odds`);
    assert.equal(m.files[`state-data/${m.st.toLowerCase()}/app/odds.json`].records, c.odds_records);
    for (const name of ['draws', 'regulations', 'glossary']) {
      assert.equal(cachedJson(slug, `${name}.json`).records.length, c[name], `${slug} ${name}`);
      assert.equal(m.files[`state-data/${m.st.toLowerCase()}/app/${name}.json`].records, c[name]);
    }
    // Planner history and hunt_features: attached + unattached = all lines.
    const histRefs = new Set([...Object.values(paid.hunts).flatMap((h) => h.history.map((x) => x._ref)), ...paid.state_paid.history_unattached.map((x) => x._ref)]);
    assert.equal(histRefs.size, c.planner_history, `${slug} history`);
    const featRefs = new Set([...pub.hunts.map((h) => h.features && h.features._ref).filter(Boolean), ...paid.state_paid.features_unattached.map((x) => x._ref)]);
    assert.equal(featRefs.size, c.planner_hunt_features, `${slug} hunt_features`);
    const loaded = westernState(slug);
    assert.equal(loaded.manifest.app.commit, manifest.app.commit);
    assert.equal(loaded.hunts.length, slug === 'idaho' ? 0 : c.hunts, 'Idaho hunt pages stay on the app pack');
    assert.ok(loaded.drawSystemsText && loaded.drawSystemsText.startsWith(`## ${m.st} `), `${slug} DRAW_SYSTEMS section`);
    assert.ok(Array.isArray(loaded.plannerPublic.point_systems) && Array.isArray(loaded.plannerPublic.costs) && Array.isArray(loaded.plannerPublic.gaps));
    assert.equal(loaded.plannerPublic.history, undefined);
    assert.equal(loaded.plannerPublic.hunt_features, undefined);
  }
  _resetWesternCache();
});

test('every hunt has a unique, URL-safe code', { skip: skipData }, () => {
  for (const slug of Object.keys(manifest.states)) {
    const codes = cachedJson(slug, 'hunts.pub.json').hunts.map((h) => h.code);
    assert.equal(new Set(codes).size, codes.length, `${slug}: duplicate codes`);
    for (const c of codes) {
      assert.match(c, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${slug} ${c}`);
      assert.ok(c.length <= 60, `${slug} ${c}`);
    }
  }
});

test('no paid field in the public hunt records', { skip: skipData }, () => {
  const banned = new Set(PAID_ODDS_FIELDS);
  for (const slug of Object.keys(manifest.states)) {
    const pub = cachedJson(slug, 'hunts.pub.json');
    for (const h of pub.hunts) {
      for (const o of h.odds) assert.deepEqual(Object.keys(o).filter((k) => !PUBLIC_ODDS_FIELDS.includes(k)), [], `${slug} ${h.code} odds summary`);
      const keys = keysDeep(h);
      for (const k of banned) assert.ok(!keys.has(k), `${slug} ${h.code}: public record has ${k}`);
      for (const l of [...h.lines, ...h.otherYears.flatMap((y) => y.lines)]) {
        for (const k of Object.keys(l.extra || {})) assert.ok(!PAID_EXTRA_RE.test(k), `${slug} ${h.code}: extra.${k}`);
        for (const k of Object.keys((l.quota && typeof l.quota === 'object' && l.quota) || {})) assert.ok(!PAID_QUOTA_RE.test(k), `${slug} ${h.code}: quota.${k}`);
      }
      // Draw-result words never appear as a key anywhere in a public record.
      for (const k of keys) assert.ok(!/applicant|hunter success|^drawn(_\d{4})?$/i.test(k), `${slug} ${h.code}: public key "${k}"`);
      for (const k of Object.keys(h.features || {})) assert.ok(!isPaidFeatureKey(k), `${slug} ${h.code}: features.${k}`);
      for (const k of Object.keys((h.features && h.features.null_reasons) || {})) assert.ok(!isPaidFeatureKey(k), `${slug} ${h.code}: features.null_reasons.${k}`);
    }
    for (const l of pub.unattachedLines) for (const k of Object.keys(l.extra || {})) assert.ok(!PAID_EXTRA_RE.test(k));
  }
});

test('residency: combined stays combined, never split; counts match the agency file', { skip: skipData }, () => {
  for (const [slug, m] of Object.entries(manifest.states)) {
    const pub = cachedJson(slug, 'hunts.pub.json');
    const paid = cachedJson(slug, 'hunts.paid.json');
    const counts = {};
    for (const o of oddsOnce(slug, pub, paid)) counts[o.residency] = (counts[o.residency] || 0) + 1;
    assert.deepEqual(counts, m.counts.odds_by_residency, `${slug} odds by residency`);
    for (const h of pub.hunts) {
      const p = paid.hunts[h.code];
      assert.deepEqual(h.odds.map((o) => [o._ref, o.residency]), p.odds.map((o) => [o._ref, o.residency]), `${slug} ${h.code}`);
      const want = { R: false, NR: false, combined: false };
      for (const o of p.odds) want[o.residency === 'R' || o.residency === 'NR' ? o.residency : 'combined'] = true;
      assert.deepEqual(h.residency, want);
    }
    // A state whose agency publishes residents and nonresidents only together (California) has no R/NR at all.
    const kinds = Object.keys(m.counts.odds_by_residency);
    if (kinds.length === 1 && kinds[0] === 'combined') assert.ok(pub.hunts.every((h) => !h.residency.R && !h.residency.NR), slug);
  }
  assert.deepEqual(Object.keys(manifest.states.california.counts.odds_by_residency), ['combined']);
});

test('computed_label and no_odds_reason are kept on every odds record', { skip: skipData }, () => {
  for (const [slug, m] of Object.entries(manifest.states)) {
    const paid = cachedJson(slug, 'hunts.paid.json');
    const all = oddsOnce(slug, cachedJson(slug, 'hunts.pub.json'), paid);
    assert.equal(all.filter((o) => o.computed_label != null).length, m.counts.odds_with_computed_label, `${slug} computed_label`);
    assert.equal(all.filter((o) => o.no_odds_reason != null).length, m.counts.odds_with_no_odds_reason, `${slug} no_odds_reason`);
    for (const o of all) if (o.drawn_pct_computed != null) assert.match(String(o.computed_label), /Worked out by HuntPlan/, `${slug} ${o._ref}`);
    // The public odds summary repeats the agency's reason word for word.
    const pub = cachedJson(slug, 'hunts.pub.json');
    for (const h of pub.hunts) h.odds.forEach((o, i) => assert.equal(o.no_odds_reason, paid.hunts[h.code].odds[i].no_odds_reason ?? null));
  }
});

test('fields are moved, never changed: cache equals the app files', { skip: !haveCache ? skipData : !haveApp && 'set HUNTPLAN_APP_DIR to compare with the app files' }, () => {
  for (const [slug, m] of Object.entries(manifest.states)) {
    const st = m.st.toLowerCase();
    const H = JSON.parse(readFileSync(join(APP_DIR, 'state-data', st, 'app', 'hunts.json'), 'utf8')).records;
    const O = JSON.parse(readFileSync(join(APP_DIR, 'state-data', st, 'app', 'odds.json'), 'utf8')).records;
    const P = JSON.parse(readFileSync(join(APP_DIR, 'planner-data', st, 'planner.json'), 'utf8'));
    const pub = cachedJson(slug, 'hunts.pub.json');
    const paid = cachedJson(slug, 'hunts.paid.json');
    const idx = (ref) => Number(ref.match(/(\d+)\]?$/)[1]);
    for (const o of [...Object.values(paid.hunts).flatMap((h) => h.odds), ...paid.state_paid.odds_unattached]) assert.deepEqual(stripRef(o), O[idx(o._ref)], `${slug} ${o._ref}`);
    const paidParts = new Map([...Object.values(paid.hunts).flatMap((h) => h.linesExtra), ...paid.state_paid.lines_extra_unattached].map((x) => [x._ref, x]));
    for (const l of [...pub.hunts.flatMap((h) => [...h.lines, ...h.otherYears.flatMap((y) => y.lines)]), ...pub.unattachedLines]) {
      const src = H[idx(l._ref)];
      const part = paidParts.get(l._ref) || {};
      const merged = { ...stripRef(l), extra: { ...l.extra, ...(part.extra || {}) } };
      if (part.quota) merged.quota = { ...l.quota, ...part.quota };
      if (src.quota && typeof src.quota === 'object') assert.deepEqual(Object.keys(merged.quota).sort(), Object.keys(src.quota).sort(), `${slug} ${l._ref} quota keys`);
      if (merged.quota && src.quota) merged.quota = Object.fromEntries(Object.keys(src.quota).map((k) => [k, merged.quota[k]]));
      assert.deepEqual(Object.keys(merged.extra).sort(), Object.keys(src.extra || {}).sort(), `${slug} ${l._ref} extra keys`);
      assert.deepEqual({ ...merged, extra: Object.fromEntries(Object.keys(src.extra || {}).map((k) => [k, merged.extra[k]])) }, src, `${slug} ${l._ref}`);
    }
    for (const h of Object.values(paid.hunts)) for (const x of h.history) assert.deepEqual(stripRef(x), P.history[idx(x._ref)]);
    for (const h of pub.hunts) {
      if (!h.features) continue;
      const src = P.hunt_features[idx(h.features._ref)];
      const p = paid.hunts[h.code].features || {};
      const merged = { ...stripRef(p), ...stripRef(h.features) };
      if (h.features.null_reasons || p.null_reasons) merged.null_reasons = { ...(h.features.null_reasons || {}), ...(p.null_reasons || {}) };
      assert.deepEqual(Object.keys(merged).sort(), Object.keys(src).sort(), `${slug} ${h.code} feature keys`);
      for (const k of Object.keys(src)) {
        if (k === 'null_reasons') assert.deepEqual(Object.keys(merged[k]).sort(), Object.keys(src[k]).sort());
        else assert.deepEqual(merged[k], src[k], `${slug} ${h.code} features.${k}`);
      }
    }
  }
});

test('shards: every hunt once, public shards and Hunt Finder lists carry no paid field', { skip: skipData }, () => {
  const out = mkdtempSync(join(tmpdir(), 'western-emit-'));
  const slugs = ['california', 'nevada', 'alaska'];
  try {
    const index = emitWestern(out, { slugs, require: true });
    assert.deepEqual(Object.keys(index.states), slugs);
    const banned = new Set(PAID_ODDS_FIELDS);
    for (const slug of slugs) {
      const c = manifest.states[slug].counts;
      const idx = JSON.parse(readFileSync(join(out, '_data', 'w', slug, 'pub', 'index.json'), 'utf8'));
      assert.equal(Object.keys(idx.codes).length, c.hunts);
      assert.equal(idx.count, c.hunts);
      const pubFiles = readdirSync(join(out, '_data', 'w', slug, 'pub')).filter((n) => /^\d{3}\.json$/.test(n));
      const paidFiles = readdirSync(join(out, '_data', 'w', slug, 'paid')).filter((n) => /^\d{3}\.json$/.test(n));
      assert.equal(pubFiles.length, idx.shards);
      assert.deepEqual(paidFiles, pubFiles);
      let seen = 0;
      for (const f of pubFiles) {
        const doc = JSON.parse(readFileSync(join(out, '_data', 'w', slug, 'pub', f), 'utf8'));
        const paidDoc = JSON.parse(readFileSync(join(out, '_data', 'w', slug, 'paid', f), 'utf8'));
        assert.ok(Object.keys(doc.hunts).length <= 100);
        assert.deepEqual(Object.keys(paidDoc.hunts), Object.keys(doc.hunts));
        for (const [code, h] of Object.entries(doc.hunts)) {
          seen++;
          assert.equal(idx.codes[code], f.slice(0, 3));
          for (const k of keysDeep(h)) assert.ok(!banned.has(k), `${slug} ${code}: ${k} in a public shard`);
        }
      }
      assert.equal(seen, c.hunts);
      const finder = JSON.parse(readFileSync(join(out, 'data', 'w', slug, 'index.json'), 'utf8'));
      assert.equal(finder.hunts.length, c.hunts);
      for (const row of finder.hunts) assert.deepEqual(Object.keys(row).filter((k) => !HUNT_FINDER_FIELDS.includes(k)), []);
      for (const k of keysDeep(finder)) assert.ok(!banned.has(k), `${slug}: ${k} in the Hunt Finder list`);
      const state = JSON.parse(readFileSync(join(out, '_data', 'w', slug, 'paid', 'state.json'), 'utf8'));
      assert.equal(state.parts.history_unattached.count, c.planner_history_unattached);
    }
    // When dist/ was built, check its public western files too.
    if (existsSync(join('dist', 'data', 'w'))) {
      for (const slug of readdirSync(join('dist', 'data', 'w')).filter((n) => !n.endsWith('.json'))) {
        // index.json (Hunt Finder) for the hunt-page states; rules-index.json (src/rules-pages.mjs) for every
        // cross-state slug, Idaho included.
        for (const name of ['index.json', 'rules-index.json']) {
          const file = join('dist', 'data', 'w', slug, name);
          if (!existsSync(file)) continue;
          for (const k of keysDeep(JSON.parse(readFileSync(file, 'utf8')))) assert.ok(!banned.has(k), `dist ${slug}/${name}: ${k}`);
        }
      }
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    _resetWesternCache();
  }
});

test('loader returns null (and does not throw) when the cache is missing', () => {
  const prev = process.env.HUNTPLAN_WESTERN_CACHE;
  const warn = console.warn;
  const warnings = [];
  console.warn = (m) => warnings.push(m);
  process.env.HUNTPLAN_WESTERN_CACHE = join(tmpdir(), 'no-such-western-cache');
  _resetWesternCache();
  try {
    assert.equal(westernState('colorado'), null);
    assert.equal(westernPaid('colorado'), null);
    assert.equal(westernState('utah'), null);
    assert.equal(warnings.length, 1, 'warns once');
    assert.equal(westernState('oregon'), null, 'not a western state');
    assert.deepEqual(westernSlugs(), WESTERN_SLUGS);
    const out = mkdtempSync(join(tmpdir(), 'western-emit-'));
    try {
      assert.deepEqual(emitWestern(out, { require: false }).states, {});
      assert.throws(() => emitWestern(out, { require: true }), /western data missing/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  } finally {
    console.warn = warn;
    if (prev === undefined) delete process.env.HUNTPLAN_WESTERN_CACHE;
    else process.env.HUNTPLAN_WESTERN_CACHE = prev;
    _resetWesternCache();
  }
});

// ------------------------------------------------------------------ GET /api/w/hunt (fixture data, like tests/api.test.mjs)

class FakeStatement {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new FakeStatement(this.db, this.sql, args); }
  _run() {
    const s = this.db.prepare(this.sql);
    if (/\breturning\b/i.test(this.sql) || /^\s*select/i.test(this.sql)) {
      const rows = s.all(...this.args);
      return { results: rows.map((r) => ({ ...r })), success: true, meta: { changes: rows.length } };
    }
    const info = s.run(...this.args);
    return { results: [], success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  }
  async first(col) { const row = this._run().results[0] ?? null; return col ? (row ? row[col] ?? null : null) : row; }
  async all() { return this._run(); }
  async run() { return this._run(); }
}
class FakeD1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys = ON;');
    for (const f of readdirSync(new URL('../migrations/', import.meta.url)).filter((n) => n.endsWith('.sql')).sort()) {
      this.db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
    }
  }
  prepare(sql) { return new FakeStatement(this.db, sql); }
  async batch(statements) {
    this.db.exec('BEGIN');
    try { const out = statements.map((s) => s._run()); this.db.exec('COMMIT'); return out; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
}

const ORIGIN = 'https://hunt-plan.pages.dev';
const FUTURE = new Date(Date.now() + 30 * 864e5).toISOString();

// Fixtures on sealed /_data paths are encrypted with TEST_PAID_KEY, as the build does (tests/helpers/sealed-assets.mjs).
const makeAssets = (files) => sealedAssets(files);

async function call(env, mod, method, path, { body, cookie } = {}) {
  const h = new Headers({ origin: ORIGIN, 'cf-connecting-ip': '203.0.113.9' });
  if (cookie) h.set('cookie', cookie);
  let payload;
  if (body !== undefined) { payload = JSON.stringify(body); h.set('content-type', 'application/json'); }
  const request = new Request(ORIGIN + path, { method, headers: h, body: payload });
  const context = { request, env, params: {}, data: {}, waitUntil: () => {}, next: () => mod.onRequest(context) };
  const res = await middleware.onRequest(context);
  const text = await res.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch { /* text */ }
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, body: parsed, headers: res.headers, cookie: setCookie ? setCookie.split(';')[0] : null };
}

test('GET /api/w/hunt: 403 subscription_required unless all_states or western; 200 with paid fields', async () => {
  const realFetch = globalThis.fetch;
  const realLog = console.log;
  const realError = console.error;
  const realWarn = console.warn;
  console.log = () => {};
  console.error = () => {};
  console.warn = () => {};
  // Fixture data (not agency data): one Nevada hunt in shard 000.
  const paidHunt = { code: 'fx-1', odds: [{ _ref: 'odds.json#0', residency: 'R', applicants_first_choice: 10, drawn_pct_computed: 50, computed_label: 'Worked out by HuntPlan (fixture)' }], history: [], features: null, linesExtra: [] };
  const env = {
    DB: new FakeD1(),
    SITE_URL: ORIGIN,
    SESSION_SECRET: 'test-secret',
    PAID_DATA_KEY: TEST_PAID_KEY,
    ASSETS: makeAssets({
      '/_data/w/nevada/pub/index.json': { slug: 'nevada', commit: 'abc', count: 1, shardSize: 100, shards: 1, codes: { 'fx-1': '000' } },
      '/_data/w/nevada/pub/000.json': { slug: 'nevada', shard: '000', hunts: { 'fx-1': { code: 'fx-1', name: 'Fixture' } } },
      '/_data/w/nevada/paid/000.json': { slug: 'nevada', shard: '000', hunts: { 'fx-1': paidHunt } },
    }),
  };
  let entitlements = {};
  globalThis.fetch = async (url) => {
    if (String(url).includes('revenuecat')) return new Response(JSON.stringify({ subscriber: { entitlements } }), { headers: { 'content-type': 'application/json' } });
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    let r = await call(env, westernHunt, 'GET', '/api/w/hunt?state=nevada&code=FX-1');
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'subscription_required');
    assert.equal(r.body.hunt, undefined);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');

    const s = await call(env, signup, 'POST', '/api/auth/signup', { body: { email: 'w@example.com', password: 'correct horse battery' } });
    assert.equal(s.status, 201);
    const cookie = s.cookie;
    env.REVENUECAT_SECRET_KEY = 'sk_test';
    for (const ids of [['pro'], ['state_utah'], ['state_oregon', 'state_idaho']]) {
      entitlements = Object.fromEntries(ids.map((id) => [id, { expires_date: FUTURE, product_identifier: `p_${id}` }]));
      // Access is cached for 5 minutes per user; force a fresh read for each case.
      env.DB.db.exec('DELETE FROM entitlement_cache');
      r = await call(env, westernHunt, 'GET', '/api/w/hunt?state=nevada&code=fx-1', { cookie });
      assert.equal(r.status, 403, `${ids} must not unlock nevada`);
      assert.equal(r.body.code, 'subscription_required');
    }
    for (const id of ['all_states', 'western', 'state_nevada']) {
      entitlements = { [id]: { expires_date: FUTURE, product_identifier: `p_${id}` } };
      env.DB.db.exec('DELETE FROM entitlement_cache');
      r = await call(env, westernHunt, 'GET', '/api/w/hunt?state=nevada&code=fx-1', { cookie });
      assert.equal(r.status, 200, id);
      assert.equal(r.body.access, 'included');
      assert.equal(r.body.paid, true);
      assert.deepEqual(r.body.hunt, paidHunt);
      assert.equal(r.body.commit, 'abc');
      const e = await call(env, entitlementsApi, 'GET', '/api/entitlements', { cookie });
      assert.equal(e.body.western.nevada, 'included');
      assert.equal(e.body.states.oregon, id === 'all_states' ? 'included' : 'locked');
    }
    r = await call(env, westernHunt, 'GET', '/api/w/hunt?state=nevada&code=nope', { cookie });
    assert.equal(r.status, 404);
    assert.equal(r.body.code, 'not-found');
    r = await call(env, westernHunt, 'GET', '/api/w/hunt?state=utah&code=fx-1', { cookie });
    assert.equal(r.status, 404);
    assert.equal(r.body.code, 'no-data');
    r = await call(env, westernHunt, 'GET', '/api/w/hunt?state=oregon&code=fx-1', { cookie });
    assert.equal(r.status, 400);
    r = await call(env, westernHunt, 'GET', '/api/w/hunt?state=nevada', { cookie });
    assert.equal(r.status, 400);
    assert.equal((await call(env, westernHunt, 'POST', '/api/w/hunt?state=nevada&code=fx-1', { body: {}, cookie })).status, 405);
    // The shards themselves are never served to a browser.
    for (const p of ['/_data/w/nevada/paid/000.json', '/_data/w/nevada/pub/000.json', '/_DATA/w/nevada/paid/000.json', '/%5Fdata/w/nevada/paid/000.json']) {
      r = await call(env, { onRequest: () => new Response('served') }, 'GET', p);
      assert.equal(r.status, 404, p);
    }
  } finally {
    globalThis.fetch = realFetch;
    console.log = realLog;
    console.error = realError;
    console.warn = realWarn;
  }
});

test('public records: the checkers’ paid figures and working notes are gone, file and page kept', { skip: skipData }, () => {
  const text = (v) => JSON.stringify(v);
  const hunt = (slug, code) => westernState(slug).hunts.find((h) => h.code === code);
  // California Digest row without a % sign (applicants 839, max-point applicants 4, success 69.6).
  const ca = hunt('california', '300');
  assert.doesNotMatch(text(ca), /839 4 69\.6/);
  assert.match(text(ca), /"paid_line_withheld":true/);
  assert.doesNotMatch(text(westernState('california').glossary), /14% 950/);
  // Washington's 2025 APPS/AVG POINTS column and the internal no-odds note.
  const wa = hunt('washington', '1000');
  assert.doesNotMatch(text(wa), /70\/12|Joe|by hand/);
  assert.equal(wa.odds[0].no_odds_reason, 'WDFW draw results not yet saved.');
  // Wyoming draw-report lines, on the hunt and in the glossary.
  assert.doesNotMatch(text(hunt('wyoming', '068-1')), /ANY ANTELOPE\s+193\s+822|100\.00%/);
  assert.doesNotMatch(text(westernState('wyoming').glossary), /ANY ELK\s+6\s+2\s+18\s+2|0\s+<\s*18\s+0\s+100\.00%/);
  // Alaska's Tier II statistics table: heading and source stay, the rows go.
  const ak = westernState('alaska').regulations.find((r) => r.id === 'AK-REG-S001-08');
  assert.equal(ak.section, '2026 Tier II Permit Statistics');
  assert.equal(ak.source.file, '2027-2028-subsistence-supplement.pdf');
  assert.equal(ak.paid_text_withheld, true);
  assert.doesNotMatch(ak.text, /TC505|282 600/);
  // Utah's success rates in biologist notes, and its internal note on closed hunts.
  const ut = westernState('utah').hunts;
  assert.doesNotMatch(text(ut), /averages around \d+% success|closed_to_nonresidents; extra/);
  // Montana glossary reasons and Colorado's stale draws note.
  assert.doesNotMatch(text(westernState('montana').glossary), /work session|host is refused/);
  assert.doesNotMatch(text(hunt('colorado', westernState('colorado').hunts[0].code)), /has no app\/draws\.json/);
});

test('withheld agency text: every line, sentence and field taken out of public records is in the paid shards', { skip: skipData }, () => {
  const out = mkdtempSync(join(tmpdir(), 'western-withheld-'));
  const slugs = ['utah', 'wyoming', 'california', 'washington', 'alaska'];
  const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
  const stringsOf = (v, acc = []) => {
    if (typeof v === 'string') acc.push(norm(v));
    else if (typeof v === 'number') acc.push(String(v));
    else if (Array.isArray(v)) v.forEach((x) => stringsOf(x, acc));
    else if (v && typeof v === 'object') Object.values(v).forEach((x) => stringsOf(x, acc));
    return acc;
  };
  try {
    emitWestern(out, { slugs, require: true });
    for (const slug of slugs) {
      const base = join(out, '_data', 'w', slug, 'paid');
      const paidHunts = {};
      for (const f of readdirSync(base).filter((n) => /^\d{3}\.json$/.test(n))) Object.assign(paidHunts, JSON.parse(readFileSync(join(base, f), 'utf8')).hunts);
      const state = JSON.parse(readFileSync(join(base, 'state.json'), 'utf8'));
      const stateItems = state.parts.withheld.files.flatMap((f) => JSON.parse(readFileSync(join(base, f), 'utf8')).records);
      const stateText = new Set(stringsOf(stateItems));
      // Withhold again from the cache, independently of the build's collector, and look for each item.
      const filter = textFilter(slug);
      const raw = cachedJson(slug, 'hunts.pub.json').hunts;
      let checked = 0;
      for (const h of raw) {
        const taken = [];
        withholdPaidText(slug, h, { index: filter.index, tuplesFor: filter.tuplesFor, success: true, onWithhold: (kind, v) => { if (kind !== 'notes') taken.push(v); } });
        if (!taken.length) continue;
        const paidText = new Set(stringsOf(paidHunts[h.code]));
        const shownWithheld = (paidHunts[h.code].withheld || []).filter((w) => w.kind !== 'field').map((w) => norm(w.text));
        for (const v of taken) {
          for (const t of stringsOf(v)) {
            checked++;
            // (a sentence inside a longer withheld text is shown once, in the longer one)
            assert.ok(paidText.has(t) || shownWithheld.some((x) => x.includes(t)), `${slug} ${h.code}: withheld text not in its paid record: ${t.slice(0, 120)}`);
          }
        }
        assert.ok((paidHunts[h.code].withheld || []).every((w) => w.source === null || typeof w.source === 'object'));
      }
      for (const name of ['regulations.json', 'glossary.json', 'draws.json']) {
        const recs = cachedJson(slug, name).records || [];
        withholdPaidText(slug, recs, { index: filter.index, tuplesFor: filter.tuplesFor, onWithhold: (kind, v) => {
          if (kind === 'notes') return;
          for (const t of stringsOf(v)) { checked++; assert.ok(stateText.has(t), `${slug} ${name}: withheld text not in paid state.withheld: ${t.slice(0, 120)}`); }
        } });
      }
      if (slug === 'utah') {
        const withSentence = Object.values(paidHunts).filter((p) => (p.withheld || []).some((w) => w.kind === 'sentence' && /success/i.test(w.text)));
        assert.equal(withSentence.length, 6, 'Utah: the six success sentences are in Pro');
      }
      if (['utah', 'wyoming'].includes(slug)) assert.ok(checked > 0, `${slug}: some text is withheld`);
    }
    // Rules and glossary notes say "part of Pro" only when a hunt's Pro section shows the text.
    const tier2 = westernState('alaska').regulations.find((r) => r.id === 'AK-REG-S001-08');
    assert.equal(tier2.paid_text_withheld, true);
    assert.equal(tier2.paid_not_in_pro, undefined, 'Alaska Tier II rows: Pro shows them on the hunts');
    const wyGloss = westernState('wyoming').glossary.find((g) => /leftover quota/i.test(g.term));
    assert.ok(wyGloss && !/"paid_not_in_pro":true/.test(JSON.stringify(wyGloss)), 'Wyoming "Leftover quota" example: Pro holds the line');
  } finally {
    rmSync(out, { recursive: true, force: true });
    _resetWesternCache();
  }
});

test('check.txt: a note after the result line is not a problem; a problem still is', () => {
  const ok = readCheck('MT: hunts 2; problems: 0\n\nnote: 1 join ids have more than one season_type\n');
  assert.equal(ok.line, 'MT: hunts 2; problems: 0');
  assert.deepEqual(ok.notes, ['note: 1 join ids have more than one season_type']);
  assert.equal(readCheck('MT: hunts 2; problems: 3\nnote: x').line, 'MT: hunts 2; problems: 3');
  assert.equal(readCheck('note: problems: 0').line, '');
  assert.equal(readCheck('').line, '');
});

test('public text: the project’s decision notes are left out, agency words stay', () => {
  assert.equal(cleanTitle("License Fee List (WGFD web page), read again 2026-12-24 for Joe's decision J-13 (fee page price is the price)"), 'License Fee List (WGFD web page)');
  assert.equal(cleanTitle('2026 Big Game Regulations, Part 1'), '2026 Big Game Regulations, Part 1');
  const out = withholdPaidText('washington', { extra: { joe_decision_j11: { shown: 29 }, audit_item: 'WA-02', master_hunters: true } });
  assert.deepEqual(out, { extra: { master_hunters: true } });
  assert.ok(PAID_EXTRA_RE.test('drawing_statistics') && !PAID_EXTRA_RE.test('statistics_title'));
});
