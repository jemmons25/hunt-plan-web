// The Western planner's server side: migrations/0003_western_profiles.sql, PUT/GET /api/profile { western }
// (strict validation: functions/_lib/western-profile.js), account deletion, and GET /api/w/planner gating
// (functions/_lib/western.js plannerAccess). Fixture data only (not agency data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as profileApi from '../functions/api/profile.js';
import * as accountDelete from '../functions/api/account/delete.js';
import * as plannerApi from '../functions/api/w/planner.js';
import { cleanWesternProfile, WESTERN_LIMITS } from '../functions/_lib/western-profile.js';
import { plannerAccess } from '../functions/_lib/western.js';
import { buildAccess, defaultEntitlementMap } from '../functions/_lib/entitlements.js';
import * as E from '../engine/western/index.js';
import { TEST_PAID_KEY, sealedAssets } from './helpers/sealed-assets.mjs';

class FakeStatement {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) {
    for (const a of args) if (a === undefined) throw new Error('D1_TYPE_ERROR: undefined is not a supported bind value');
    return new FakeStatement(this.db, this.sql, args);
  }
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
  count(table, where = '1=1', ...args) { return Number(this.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get(...args).n); }
}

const ORIGIN = 'https://hunt-plan.pages.dev';
const FUTURE = new Date(Date.now() + 30 * 864e5).toISOString();

async function call(env, mod, method, path, { body, cookie, rawBody } = {}) {
  const h = new Headers({ origin: ORIGIN, 'cf-connecting-ip': '203.0.113.11' });
  if (cookie) h.set('cookie', cookie);
  let payload;
  if (rawBody !== undefined) { payload = rawBody; h.set('content-type', 'application/json'); }
  else if (body !== undefined) { payload = JSON.stringify(body); h.set('content-type', 'application/json'); }
  const request = new Request(ORIGIN + path, { method, headers: h, body: payload });
  const context = { request, env, params: {}, data: {}, waitUntil: () => {}, next: () => mod.onRequest(context) };
  const res = await middleware.onRequest(context);
  const text = await res.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch { /* text */ }
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, body: parsed, headers: res.headers, cookie: setCookie ? setCookie.split(';')[0] : null };
}

function quiet() {
  const saved = [console.log, console.error, console.warn, globalThis.fetch];
  console.log = () => {};
  console.error = () => {};
  console.warn = () => {};
  return () => { [console.log, console.error, console.warn, globalThis.fetch] = saved; };
}

async function newUser(env, email) {
  const s = await call(env, signup, 'POST', '/api/auth/signup', { body: { email, password: 'correct horse battery' } });
  assert.equal(s.status, 201);
  return { cookie: s.cookie, id: s.body.user.id };
}

/** A real WHP-PROFILE made by the engine (fixture people, not agency data). */
function sampleProfile() {
  const p = E.createProfile();
  const a = E.addHunter(p, { name: 'Sam', home_state: 'OR', weapons: ['rifle', 'archery'], age: 40 });
  const b = E.addHunter(p, { name: 'Alex', home_state: 'WY', weapons: ['muzzleloader'] });
  E.setPoints(p, a.id, 'MT', 'MT-BONUS-SQUARED', 3, 'elk');
  E.setPoints(p, a.id, 'WY', 'WY-PREF-NR-ELK-DEER-ANTELOPE', 4.5);
  E.setPoints(p, b.id, 'CO', 'CO-PREF-DEER-ELK-PRONGHORN-BEAR', 2, 'deer');
  E.addParty(p, { name: 'Camp', hunter_ids: [a.id, b.id] });
  E.setPreferences(p, { species: ['elk', 'deer'], months: [9, 10], style: 'trophy', certainty: 'Aggressive 40%+', budget_per_year: 1500, strategy: 'Trophy Hunt' });
  E.saveHunt(p, { record_id: 'MT:410-21:elk', hunter_ids: [a.id], note: 'scouted' });
  return JSON.parse(JSON.stringify(p));
}

test('migration 0003: western_profiles keyed by user, cascades on user delete, size capped', () => {
  const d = new FakeD1();
  const cols = d.db.prepare("PRAGMA table_info('western_profiles')").all().map((c) => c.name);
  assert.deepEqual(cols, ['user_id', 'data', 'updated_at']);
  d.db.prepare("INSERT INTO users (id, email, password_hash, created_at, updated_at) VALUES ('u1', 'a@b.co', 'x', 1, 1)").run();
  d.db.prepare("INSERT INTO western_profiles (user_id, data, updated_at) VALUES ('u1', '{}', 1)").run();
  assert.throws(() => d.db.prepare("INSERT INTO western_profiles (user_id, data, updated_at) VALUES ('u1', '{}', 2)").run(), /UNIQUE|PRIMARY/);
  assert.throws(() => d.db.prepare("INSERT INTO western_profiles (user_id, data, updated_at) VALUES ('nobody', '{}', 1)").run(), /FOREIGN KEY/);
  assert.throws(() => d.db.prepare('UPDATE western_profiles SET data = ? WHERE user_id = ?').run('x'.repeat(65537), 'u1'), /CHECK/);
  d.db.prepare("DELETE FROM users WHERE id = 'u1'").run();
  assert.equal(d.count('western_profiles'), 0);
});

test('cleanWesternProfile: accepts an engine profile, returns the engine\'s cleaned copy', () => {
  const p = sampleProfile();
  const clean = cleanWesternProfile(p);
  assert.equal(clean.format, 'WHP-PROFILE');
  assert.equal(clean.hunters.length, 2);
  assert.deepEqual(clean.hunters[0].points, { MT: { 'MT-BONUS-SQUARED': { elk: 3 } }, WY: { 'WY-PREF-NR-ELK-DEER-ANTELOPE': 4.5 } });
  assert.equal(clean.parties[0].hunter_ids.length, 2);
  assert.equal(clean.preferences.budget_per_year, 1500);
  // The round trip through the engine's text code gives the same profile.
  assert.deepEqual(E.importProfileCode(E.exportProfileCode(clean)).hunters, clean.hunters);
});

test('cleanWesternProfile: rejects anything outside the format, with a 400', () => {
  const bad = (mutate, re) => {
    const p = sampleProfile();
    mutate(p);
    assert.throws(() => cleanWesternProfile(p), (e) => e.status === 400 && e.code === 'invalid_western_profile' && (!re || re.test(e.message)), String(re));
  };
  assert.throws(() => cleanWesternProfile(null), (e) => e.status === 400);
  assert.throws(() => cleanWesternProfile([]), (e) => e.status === 400);
  bad((p) => { p.extra = 1; }, /unknown field/);
  bad((p) => { p.format = 'ORHP'; }, /format/);
  bad((p) => { p.version = 2; }, /version/);
  bad((p) => { p.hunters[0].isAdmin = true; }, /unknown field/);
  bad((p) => { p.hunters[0].weapons = ['bazooka']; }, /weapons/);
  bad((p) => { p.hunters[0].weapons = 'rifle'; }, /must be a list/);
  bad((p) => { p.hunters[0].home_state = 'Oregon'; }, /home_state/);
  bad((p) => { p.hunters[0].name = 'x'.repeat(61); }, /at most 60/);
  bad((p) => { p.hunters[0].name = 'a\u0000b'; }, /invalid characters/);
  bad((p) => { p.hunters[0].age = 300; }, /age/);
  bad((p) => { p.hunters[0].points = { MT: { 'MT-BONUS-SQUARED': 100 } }; }, /0 to 99/);
  bad((p) => { p.hunters[0].points = { MT: { 'MT-BONUS-SQUARED': -1 } }; }, /0 to 99/);
  bad((p) => { p.hunters[0].points = { MT: { 'MT-BONUS-SQUARED': '3' } }; }, /0 to 99/);
  bad((p) => { p.hunters[0].points = { TX: { X: 1 } }; }, /not a planner state/);
  bad((p) => { p.hunters[0].points = { MT: { 'bad id!': 1 } }; }, /not valid/);
  bad((p) => { p.hunters[0].points = JSON.parse('{"MT":{"__proto__":{"elk":1}}}'); }, /not valid/);
  bad((p) => { p.hunters[0].points = JSON.parse('{"MT":{"S":{"__proto__":1}}}'); }, /not valid/);
  bad((p) => { p.hunters[0].points = { MT: { constructor: 1 } }; }, /not valid/);
  bad((p) => { p.hunters[0].points = { MT: { S: { elk: 1.23456 } } }; }, /western/);
  bad((p) => { p.hunters = Array.from({ length: WESTERN_LIMITS.hunters + 1 }, (_, i) => ({ name: `H${i}` })); p.parties = []; }, /more than/);
  bad((p) => { p.parties[0].hunter_ids = [p.hunters[0].id, 'someone-else']; }, /not in this profile/);
  bad((p) => { p.parties[0].hunter_ids = [p.hunters[0].id]; }, /at least two/);
  bad((p) => { p.parties[0].note = 'x'.repeat(501); }, /at most 500/);
  bad((p) => { p.preferences.species = 'elk'; }, /must be a list/);
  bad((p) => { p.preferences.months = [13]; }, /months/);
  bad((p) => { p.preferences.style = 'lazy'; }, /style/);
  bad((p) => { p.preferences.certainty = '100%'; }, /certainty/);
  bad((p) => { p.preferences.strategy = 'Win'; }, /strategy/);
  bad((p) => { p.preferences.budget_per_year = -5; }, /budget/);
  bad((p) => { p.preferences.budget_per_year = 'lots'; }, /budget/);
  bad((p) => { p.preferences.travel = { states: ['TX'] }; }, /does not cover/);
  bad((p) => { p.saved_hunts[0].record_id = 'nope'; }, /record_id/);
  bad((p) => { p.saved_hunts[0].note = 'x'.repeat(501); }, /at most 500/);
  bad((p) => { p.saved_hunts = Array.from({ length: WESTERN_LIMITS.saved + 1 }, () => ({ record_id: 'MT:1:elk' })); }, /more than/);
});

test('PUT/GET /api/profile { western }: stored per account, strict, leaves hunter profiles alone; account deletion removes it', async () => {
  const restore = quiet();
  const env = { DB: new FakeD1(), SITE_URL: ORIGIN, SESSION_SECRET: 'test-secret' };
  try {
    assert.equal((await call(env, profileApi, 'GET', '/api/profile')).status, 401);
    assert.equal((await call(env, profileApi, 'PUT', '/api/profile', { body: { western: sampleProfile() } })).status, 401);
    const a = await newUser(env, 'a@example.com');
    const b = await newUser(env, 'b@example.com');
    let r = await call(env, profileApi, 'GET', '/api/profile', { cookie: a.cookie });
    assert.equal(r.status, 200);
    assert.equal(r.body.western, null);
    assert.deepEqual(r.body.profiles, []);

    r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { profiles: [{ name: 'Oregon me', residency: 'resident', homeState: 'oregon', points: { oregon: { Elk: 3 } } }] } });
    assert.equal(r.status, 200);
    const sample = sampleProfile();
    r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { western: sample } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.profiles.length, 1, 'hunter profiles untouched');
    assert.equal(r.body.western.hunters[1].home_state, 'WY');
    assert.ok(r.body.westernUpdatedAt);
    r = await call(env, profileApi, 'GET', '/api/profile', { cookie: a.cookie });
    assert.deepEqual(r.body.western, cleanWesternProfile(sample));
    assert.equal((await call(env, profileApi, 'GET', '/api/profile', { cookie: b.cookie })).body.western, null, 'another account sees nothing');

    // Invalid input is a 400 and changes nothing.
    const before = env.DB.db.prepare('SELECT data FROM western_profiles WHERE user_id = ?').get(a.id).data;
    for (const western of [{ ...sample, hunters: [{ ...sample.hunters[0], weapons: ['laser'] }] }, 'text', 5, [], { ...sample, injected: '<script>' }]) {
      r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { western } });
      assert.equal(r.status, 400, JSON.stringify(western).slice(0, 80));
      assert.equal(r.body.code, 'invalid_western_profile');
    }
    r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { western: sample, profiles: 'x' } });
    assert.equal(r.status, 400);
    r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, rawBody: JSON.stringify({ western: { ...sample, pad: 'x'.repeat(200 * 1024) } }) });
    assert.equal(r.status, 413);
    assert.equal(env.DB.db.prepare('SELECT data FROM western_profiles WHERE user_id = ?').get(a.id).data, before);
    // A good western profile with a bad hunter profile is refused whole: neither is written.
    const changed = { ...sample, preferences: { ...sample.preferences, budget_per_year: 1234 } };
    r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { western: changed, profiles: [{ name: '', residency: 'resident' }] } });
    assert.equal(r.status, 400);
    assert.equal(env.DB.db.prepare('SELECT data FROM western_profiles WHERE user_id = ?').get(a.id).data, before, 'western profile not written');
    // Old callers that send only { profiles } still work and keep the western profile.
    r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { profiles: [] } });
    assert.equal(r.status, 200);
    assert.ok(r.body.western);
    assert.equal((await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: {} })).status, 400);
    // western: null deletes it.
    r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { western: null } });
    assert.equal(r.status, 200);
    assert.equal(r.body.western, null);
    assert.equal(env.DB.count('western_profiles', 'user_id = ?', a.id), 0);

    await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { western: sample } });
    await call(env, profileApi, 'PUT', '/api/profile', { cookie: b.cookie, body: { western: sample } });
    assert.equal(env.DB.count('western_profiles'), 2);
    r = await call(env, accountDelete, 'POST', '/api/account/delete', { cookie: a.cookie, body: { confirm: 'DELETE' } });
    assert.equal(r.status, 200);
    assert.equal(env.DB.count('western_profiles', 'user_id = ?', a.id), 0, 'deleted with the account');
    assert.equal(env.DB.count('western_profiles', 'user_id = ?', b.id), 1, 'other accounts untouched');
  } finally {
    restore();
  }
});

test('PUT /api/profile: writes are rate limited per account (429)', async () => {
  const restore = quiet();
  const env = { DB: new FakeD1(), SITE_URL: ORIGIN, SESSION_SECRET: 'test-secret' };
  try {
    const a = await newUser(env, 'rl@example.com');
    const b = await newUser(env, 'rl2@example.com');
    const { LIMITS } = await import('../functions/_lib/ratelimit.js');
    const n = LIMITS['profile-write'].limit;
    let r;
    for (let i = 0; i < n; i++) r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { profiles: [] } });
    assert.equal(r.status, 200);
    r = await call(env, profileApi, 'PUT', '/api/profile', { cookie: a.cookie, body: { profiles: [] } });
    assert.equal(r.status, 429);
    assert.equal((await call(env, profileApi, 'GET', '/api/profile', { cookie: a.cookie })).status, 200, 'reads are not limited');
    assert.equal((await call(env, profileApi, 'PUT', '/api/profile', { cookie: b.cookie, body: { profiles: [] } })).status, 200, 'per account');
  } finally {
    restore();
  }
});

test('deleteUserStatements deletes western_profiles explicitly', () => {
  const sql = accountDelete.deleteUserStatements({ prepare: (s) => ({ bind: () => s }) }, 'u', 'e');
  assert.ok(sql.includes('DELETE FROM western_profiles WHERE user_id = ?'));
});

test('plannerAccess: western states through all_states / western / their own plan; Idaho through its own subscription', () => {
  const map = defaultEntitlementMap();
  const acc = (ids) => buildAccess(ids, { map });
  assert.equal(plannerAccess(null, 'nevada'), 'locked');
  assert.equal(plannerAccess(acc([]), 'nevada'), 'locked');
  assert.equal(plannerAccess(acc(['state_nevada']), 'nevada'), 'included');
  assert.equal(plannerAccess(acc(['state_utah']), 'nevada'), 'locked');
  assert.equal(plannerAccess(acc(['pro']), 'nevada'), 'locked');
  assert.equal(plannerAccess(acc(['western']), 'nevada'), 'included');
  assert.equal(plannerAccess(acc(['all_states']), 'nevada'), 'included');
  assert.equal(plannerAccess(acc(['western']), 'idaho'), 'locked');
  assert.equal(plannerAccess(acc(['state_idaho']), 'idaho'), 'included');
  assert.equal(plannerAccess(acc(['all_states']), 'idaho'), 'included');
  assert.equal(plannerAccess(acc(['all_states']), 'oregon'), 'locked', 'Oregon is not in the Western planner');
});

test('GET /api/w/planner: 403 unless the state is included; streams the paid part; strict input', async () => {
  const restore = quiet();
  const paidPart = { format: 'whp-planner-input/1', st: 'NV', group: 'elk', part: 0, parts: 1, hunts: { 'NV:1:elk': { odds: { R: [{ applicants_first_choice: 10 }], NR: [], combined: [] }, features: null } }, history: [] };
  const files = {
    '/_data/w/nevada/planner/index.json': { slug: 'nevada', st: 'NV', groups: { elk: { group: 'elk', paid: 1 }, 'bighorn-sheep': { group: 'bighorn sheep', paid: 2 } } },
    '/_data/w/nevada/planner/paid-elk-0.json': paidPart,
    '/_data/w/idaho/planner/index.json': { slug: 'idaho', st: 'ID', groups: { elk: { group: 'elk', paid: 1 } } },
    '/_data/w/idaho/planner/paid-elk-0.json': { ...paidPart, st: 'ID' },
  };
  const env = {
    DB: new FakeD1(),
    SITE_URL: ORIGIN,
    SESSION_SECRET: 'test-secret',
    PAID_DATA_KEY: TEST_PAID_KEY,
    ASSETS: sealedAssets(files), // sealed /_data paths encrypted with TEST_PAID_KEY, as the build does
  };
  let entitlements = {};
  globalThis.fetch = async (url) => {
    if (String(url).includes('revenuecat')) return new Response(JSON.stringify({ subscriber: { entitlements } }), { headers: { 'content-type': 'application/json' } });
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const q = '/api/w/planner?state=nevada&group=elk&part=0';
    let r = await call(env, plannerApi, 'GET', q);
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'subscription_required');
    assert.equal(r.body.hunts, undefined);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    const { cookie } = await newUser(env, 'p@example.com');
    env.REVENUECAT_SECRET_KEY = 'sk_test';
    for (const ids of [[], ['pro'], ['state_utah'], ['state_idaho', 'state_oregon']]) {
      entitlements = Object.fromEntries(ids.map((id) => [id, { expires_date: FUTURE, product_identifier: `p_${id}` }]));
      env.DB.db.exec('DELETE FROM entitlement_cache');
      r = await call(env, plannerApi, 'GET', q, { cookie });
      assert.equal(r.status, 403, `${ids.join('+') || 'nothing'} must not unlock nevada`);
    }
    for (const id of ['western', 'all_states', 'state_nevada']) {
      entitlements = { [id]: { expires_date: FUTURE, product_identifier: `p_${id}` } };
      env.DB.db.exec('DELETE FROM entitlement_cache');
      r = await call(env, plannerApi, 'GET', q, { cookie });
      assert.equal(r.status, 200, id);
      assert.deepEqual(r.body, paidPart);
      assert.equal(r.headers.get('cache-control'), 'private, no-store');
      assert.match(r.headers.get('content-type'), /application\/json/);
    }
    // Idaho: its own subscription (western alone does not unlock it).
    entitlements = { western: { expires_date: FUTURE } };
    env.DB.db.exec('DELETE FROM entitlement_cache');
    assert.equal((await call(env, plannerApi, 'GET', '/api/w/planner?state=idaho&group=elk&part=0', { cookie })).status, 403);
    entitlements = { state_idaho: { expires_date: FUTURE } };
    env.DB.db.exec('DELETE FROM entitlement_cache');
    assert.equal((await call(env, plannerApi, 'GET', '/api/w/planner?state=idaho&group=elk&part=0', { cookie })).status, 200);
    entitlements = { all_states: { expires_date: FUTURE } };
    env.DB.db.exec('DELETE FROM entitlement_cache');
    // Not found: unknown group, part past the end, a part the index names but the store lacks; no data for a state.
    r = await call(env, plannerApi, 'GET', '/api/w/planner?state=nevada&group=moose&part=0', { cookie });
    assert.equal(r.status, 404);
    assert.equal(r.body.code, 'not-found');
    assert.equal((await call(env, plannerApi, 'GET', '/api/w/planner?state=nevada&group=elk&part=1', { cookie })).status, 404);
    assert.equal((await call(env, plannerApi, 'GET', '/api/w/planner?state=nevada&group=bighorn-sheep&part=1', { cookie })).status, 404);
    r = await call(env, plannerApi, 'GET', '/api/w/planner?state=utah&group=elk&part=0', { cookie });
    assert.equal(r.status, 404);
    assert.equal(r.body.code, 'no-data');
    // Bad input.
    for (const qs of ['state=oregon&group=elk', 'state=nevada', 'state=nevada&group=../paid', 'state=nevada&group=ELK', 'state=nevada&group=elk&part=-1', 'state=nevada&group=elk&part=1e3', 'state=nevada&group=elk&part=0001', 'group=elk']) {
      r = await call(env, plannerApi, 'GET', `/api/w/planner?${qs}`, { cookie });
      assert.equal(r.status, 400, qs);
    }
    assert.equal((await call(env, plannerApi, 'POST', q, { cookie, body: {} })).status, 405);
    // The parts themselves are never served to a browser.
    r = await call(env, { onRequest: () => new Response('served') }, 'GET', '/_data/w/nevada/planner/paid-elk-0.json');
    assert.equal(r.status, 404);
  } finally {
    restore();
  }
});
