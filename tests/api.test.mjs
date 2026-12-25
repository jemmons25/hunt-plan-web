// API tests: call Pages Functions handlers directly with node:test, backed by an
// in-memory SQLite (node:sqlite) wrapped in a small D1-compatible fake that runs
// the real migration SQL. Run: node --test tests/api.test.mjs
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as login from '../functions/api/auth/login.js';
import * as logout from '../functions/api/auth/logout.js';
import * as resetRequest from '../functions/api/auth/reset-request.js';
import * as reset from '../functions/api/auth/reset.js';
import * as me from '../functions/api/me.js';
import * as entitlementsApi from '../functions/api/entitlements.js';
import * as offerings from '../functions/api/offerings.js';
import * as webhook from '../functions/api/revenuecat/webhook.js';
import * as hunts from '../functions/api/hunts.js';
import * as huntOne from '../functions/api/hunt.js';
import * as premiumHunts from '../functions/api/premium-hunts.js';
import * as apiPublic from '../functions/_lib/public-fields.js';
import * as dataLib from '../src/data.mjs';
import * as savedHunts from '../functions/api/saved-hunts.js';
import * as plans from '../functions/api/plans.js';
import * as profile from '../functions/api/profile.js';
import * as reportData from '../functions/api/report-data.js';
import * as accountDelete from '../functions/api/account/delete.js';
import * as notFound from '../functions/api/[[path]].js';
import {
  activeEntitlementIds, buildAccess, defaultEntitlementMap, entitlementMap, normalizeEntitlements, APP_ENTITLEMENTS,
} from '../functions/_lib/entitlements.js';
import { hashPassword, verifyPassword, ITERATIONS } from '../functions/_lib/password.js';
import { timingSafeEqual } from '../functions/_lib/crypto.js';
import { _resetOfferingsCache, parseOfferingsJson, plansFromV2 } from '../functions/_lib/revenuecat.js';
import { STATES } from '../functions/_lib/states.js'; // the API registry (western states: coming-soon there)
import { TEST_PAID_KEY, sealedAssets } from './helpers/sealed-assets.mjs';

// ------------------------------------------------------------------ fake D1

class FakeStatement {
  constructor(db, sql, args = []) {
    this.db = db;
    this.sql = sql;
    this.args = args;
  }
  bind(...args) {
    for (const a of args) {
      if (a === undefined) throw new Error('D1_TYPE_ERROR: undefined is not a supported bind value');
      if (typeof a === 'boolean') throw new Error('test fake: bind booleans as 0/1');
    }
    return new FakeStatement(this.db, this.sql, args);
  }
  _stmt() {
    return this.db.prepare(this.sql);
  }
  _runSync() {
    const s = this._stmt();
    if (/\breturning\b/i.test(this.sql) || /^\s*select/i.test(this.sql)) {
      const rows = s.all(...this.args);
      return { results: rows.map((r) => ({ ...r })), success: true, meta: { changes: rows.length } };
    }
    const info = s.run(...this.args);
    return { results: [], success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  }
  async first(col) {
    const rows = this._runSync().results;
    const row = rows[0] ?? null;
    if (col) return row ? row[col] ?? null : null;
    return row;
  }
  async all() {
    return this._runSync();
  }
  async run() {
    return this._runSync();
  }
}

class FakeD1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys = ON;'); // D1 enforces foreign keys
    for (const f of readdirSync(new URL('../migrations/', import.meta.url)).filter((n) => n.endsWith('.sql')).sort()) {
      this.db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
    }
  }
  prepare(sql) {
    return new FakeStatement(this.db, sql);
  }
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const out = statements.map((s) => s._runSync());
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
  count(table, where = '1=1', ...args) {
    return Number(this.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get(...args).n);
  }
}

// ------------------------------------------------------------------ harness

const ORIGIN = 'https://hunt-plan.pages.dev';
let env;
let emails;
let fetchCalls;
let fetchHandler;
const realFetch = globalThis.fetch;
const realLog = console.log;
const realError = console.error;
const realWarn = console.warn;

// Fixtures on sealed /_data paths are encrypted with TEST_PAID_KEY, as the build does (tests/helpers/sealed-assets.mjs).
const makeAssets = (files) => sealedAssets(files);

beforeEach(() => {
  env = { DB: new FakeD1(), SITE_URL: ORIGIN, SESSION_SECRET: 'test-secret', PAID_DATA_KEY: TEST_PAID_KEY };
  emails = [];
  fetchCalls = [];
  fetchHandler = null;
  _resetOfferingsCache();
  globalThis.fetch = async (url, init = {}) => {
    fetchCalls.push({ url: String(url), init });
    if (fetchHandler) return fetchHandler(String(url), init);
    throw new Error(`unexpected fetch ${url}`);
  };
  console.log = (...a) => emails.push(a.join(' '));
  console.error = () => {};
  console.warn = () => {};
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.log = realLog;
  console.error = realError;
  console.warn = realWarn;
});

/** Call a route module through the real middleware. Returns { status, body, headers, cookie }. */
async function call(mod, method, path, { body, cookie, origin = ORIGIN, headers = {}, ip = '203.0.113.7', rawBody } = {}) {
  const h = new Headers(headers);
  if (origin) h.set('origin', origin);
  if (cookie) h.set('cookie', cookie);
  h.set('cf-connecting-ip', ip);
  let payload;
  if (rawBody !== undefined) payload = rawBody;
  else if (body !== undefined) {
    payload = JSON.stringify(body);
    if (!h.has('content-type')) h.set('content-type', 'application/json');
  }
  const request = new Request(ORIGIN + path, { method, headers: h, body: payload });
  const context = {
    request,
    env,
    params: {},
    data: {},
    waitUntil: () => {},
    next: () => mod.onRequest(context),
  };
  const res = await middleware.onRequest(context);
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, body: parsed, headers: res.headers, setCookie, cookie: setCookie ? setCookie.split(';')[0] : null };
}

async function newUser(email = 'hunter@example.com', password = 'correct horse battery') {
  const r = await call(signup, 'POST', '/api/auth/signup', { body: { email, password } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { user: r.body.user, cookie: r.cookie, password };
}

function rcSubscriber(entitlements) {
  return new Response(JSON.stringify({ subscriber: { entitlements } }), { headers: { 'content-type': 'application/json' } });
}

const FUTURE = new Date(Date.now() + 30 * 864e5).toISOString();
const PAST = new Date(Date.now() - 864e5).toISOString();

// ------------------------------------------------------------------ tests

test('password hashing: PBKDF2 100k, salted, verifies, rejects wrong', async () => {
  assert.equal(ITERATIONS, 100_000);
  const a = await hashPassword('s3cret-password');
  const b = await hashPassword('s3cret-password');
  assert.match(a, /^pbkdf2-sha256\$100000\$/);
  assert.notEqual(a, b, 'per-user salt');
  assert.equal(await verifyPassword('s3cret-password', a), true);
  assert.equal(await verifyPassword('wrong-password', a), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
  assert.equal(timingSafeEqual('abc', 'abc'), true);
  assert.equal(timingSafeEqual('abc', 'abd'), false);
  assert.equal(timingSafeEqual('abc', 'abcd'), false);
});

test('signup creates user, sets secure session cookie, stores only token hash', async () => {
  const r = await call(signup, 'POST', '/api/auth/signup', { body: { email: '  Hunter@Example.COM ', password: 'longenough1' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.email, 'hunter@example.com');
  assert.match(r.body.user.id, /^[0-9a-f-]{36}$/);
  assert.ok(r.body.user.createdAt);
  assert.equal(r.body.user.password_hash, undefined);
  assert.match(r.setCookie, /^hp_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$/);
  const token = r.cookie.split('=')[1];
  const row = env.DB.db.prepare('SELECT id FROM sessions').get();
  assert.notEqual(row.id, token);
  assert.match(row.id, /^[0-9a-f]{64}$/);
  const u = env.DB.db.prepare('SELECT password_hash FROM users').get();
  assert.match(u.password_hash, /^pbkdf2-sha256\$/);
  // security headers from middleware
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('signup validation and duplicate email', async () => {
  let r = await call(signup, 'POST', '/api/auth/signup', { body: { email: 'not-an-email', password: 'longenough1' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.field, 'email');
  r = await call(signup, 'POST', '/api/auth/signup', { body: { email: 'a@example.com', password: 'short' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.field, 'password');
  await newUser('a@example.com');
  r = await call(signup, 'POST', '/api/auth/signup', { body: { email: 'A@example.com', password: 'longenough1' } });
  assert.equal(r.status, 409);
  r = await call(signup, 'POST', '/api/auth/signup', { rawBody: 'email=a', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(r.status, 415);
  r = await call(signup, 'GET', '/api/auth/signup');
  assert.equal(r.status, 405);
});

test('login, /api/me, logout', async () => {
  const { user, password } = await newUser();
  let r = await call(login, 'POST', '/api/auth/login', { body: { email: 'HUNTER@example.com', password: 'wrong password' } });
  assert.equal(r.status, 401);
  r = await call(login, 'POST', '/api/auth/login', { body: { email: 'nobody@example.com', password } });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'Incorrect email or password');

  r = await call(login, 'POST', '/api/auth/login', { body: { email: 'hunter@example.com', password } });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.id, user.id);
  const cookie = r.cookie;

  r = await call(me, 'GET', '/api/me', { cookie });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body.user).sort(), ['createdAt', 'email', 'id']);
  assert.equal(r.body.access.source, 'none');
  assert.equal(r.body.access.plan, null);

  r = await call(logout, 'POST', '/api/auth/logout', { cookie });
  assert.equal(r.status, 200);
  assert.match(r.setCookie, /Max-Age=0/);
  r = await call(me, 'GET', '/api/me', { cookie });
  assert.equal(r.status, 401);
});

test('sessions: missing, malformed and expired cookies are unauthenticated', async () => {
  const { cookie } = await newUser();
  assert.equal((await call(me, 'GET', '/api/me')).status, 401);
  assert.equal((await call(me, 'GET', '/api/me', { cookie: 'hp_session=abc' })).status, 401);
  assert.equal((await call(me, 'GET', '/api/me', { cookie: 'hp_session=' + 'A'.repeat(43) })).status, 401);
  env.DB.db.prepare('UPDATE sessions SET expires_at = ?').run(Date.now() - 1);
  assert.equal((await call(me, 'GET', '/api/me', { cookie })).status, 401);
});

test('no DB binding → 503, not a crash', async () => {
  delete env.DB;
  const r = await call(signup, 'POST', '/api/auth/signup', { body: { email: 'a@example.com', password: 'longenough1' } });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'db_unconfigured');
});

test('password reset flow: request → email link → reset → old sessions revoked, token single-use', async () => {
  const { cookie } = await newUser('reset@example.com', 'original-password');
  let r = await call(resetRequest, 'POST', '/api/auth/reset-request', { body: { email: 'nobody@example.com' } });
  assert.deepEqual(r.body, { ok: true });
  r = await call(resetRequest, 'POST', '/api/auth/reset-request', { body: { email: 'reset@example.com' } });
  assert.deepEqual(r.body, { ok: true });
  assert.equal(env.DB.count('password_resets'), 1);
  // No EMAIL_API_KEY and non-local SITE_URL: logged without the link.
  assert.ok(emails.some((l) => l.includes('not sent')));
  assert.ok(!emails.some((l) => l.includes('token=')));

  // With an email provider configured the link is sent.
  env.EMAIL_API_KEY = 'test-key';
  env.EMAIL_FROM = 'HuntPlan <no-reply@example.com>';
  fetchHandler = () => new Response('{}', { status: 200 });
  r = await call(resetRequest, 'POST', '/api/auth/reset-request', { body: { email: 'reset@example.com' }, ip: '198.51.100.1' });
  assert.equal(r.status, 200);
  const sent = fetchCalls.find((c) => c.url === 'https://api.resend.com/emails');
  assert.ok(sent);
  const payload = JSON.parse(sent.init.body);
  assert.deepEqual(payload.to, ['reset@example.com']);
  const token = payload.text.match(/\/account\/reset\/\?token=([A-Za-z0-9_-]{43})/)[1];
  assert.ok(payload.text.startsWith('Someone'));
  assert.match(payload.text, new RegExp(`^.*${ORIGIN.replace(/\./g, '\\.')}/account/reset/`, 'm'));

  r = await call(reset, 'POST', '/api/auth/reset', { body: { token: 'x'.repeat(43), password: 'brand-new-password' } });
  assert.equal(r.status, 400);
  r = await call(reset, 'POST', '/api/auth/reset', { body: { token, password: 'short' } });
  assert.equal(r.status, 400);
  r = await call(reset, 'POST', '/api/auth/reset', { body: { token, password: 'brand-new-password' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call(me, 'GET', '/api/me', { cookie })).status, 401, 'existing sessions revoked');
  r = await call(reset, 'POST', '/api/auth/reset', { body: { token, password: 'another-password' } });
  assert.equal(r.status, 400, 'token is single-use');
  assert.equal((await call(login, 'POST', '/api/auth/login', { body: { email: 'reset@example.com', password: 'original-password' } })).status, 401);
  assert.equal((await call(login, 'POST', '/api/auth/login', { body: { email: 'reset@example.com', password: 'brand-new-password' } })).status, 200);
});

test('expired reset token is rejected', async () => {
  await newUser('exp@example.com');
  env.EMAIL_API_KEY = 'k';
  env.EMAIL_FROM = 'x@example.com';
  fetchHandler = () => new Response('{}');
  await call(resetRequest, 'POST', '/api/auth/reset-request', { body: { email: 'exp@example.com' } });
  const token = JSON.parse(fetchCalls[0].init.body).text.match(/token=([A-Za-z0-9_-]{43})/)[1];
  env.DB.db.prepare('UPDATE password_resets SET expires_at = ?').run(Date.now() - 1);
  const r = await call(reset, 'POST', '/api/auth/reset', { body: { token, password: 'brand-new-password' } });
  assert.equal(r.status, 400);
});

test('CSRF: state-changing requests need a same-origin Origin', async () => {
  let r = await call(signup, 'POST', '/api/auth/signup', { body: { email: 'c@example.com', password: 'longenough1' }, origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'csrf');
  r = await call(signup, 'POST', '/api/auth/signup', { body: { email: 'c@example.com', password: 'longenough1' }, origin: null });
  assert.equal(r.status, 403, 'missing Origin without Sec-Fetch-Site is rejected');
  r = await call(signup, 'POST', '/api/auth/signup', { body: { email: 'c@example.com', password: 'longenough1' }, origin: 'null' });
  assert.equal(r.status, 403);
  r = await call(signup, 'POST', '/api/auth/signup', { body: { email: 'c@example.com', password: 'longenough1' }, origin: null, headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal(r.status, 201);
  // Cross-site delete with a valid cookie is blocked.
  const { cookie } = r;
  r = await call(accountDelete, 'POST', '/api/account/delete', { body: { confirm: 'DELETE' }, cookie, origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.equal(env.DB.count('users'), 1);
  // GET is not subject to the Origin check.
  r = await call(me, 'GET', '/api/me', { cookie, origin: 'https://evil.example' });
  assert.equal(r.status, 200);
});

test('rate limiting on login and report-data', async () => {
  await newUser('rl@example.com');
  let last;
  for (let i = 0; i < 11; i++) {
    last = await call(login, 'POST', '/api/auth/login', { body: { email: 'rl@example.com', password: 'wrong-password' }, ip: `192.0.2.${i}` });
  }
  assert.equal(last.status, 429, 'per-email limit (10 / 15 min)');
  assert.ok(Number(last.headers.get('retry-after')) > 0);

  const report = { state: 'oregon', huntCode: '100M1', year: 2025, issue: 'Wrong tag count', explanation: 'Regs list a different number.' };
  for (let i = 0; i < 10; i++) {
    assert.equal((await call(reportData, 'POST', '/api/report-data', { body: report, ip: '198.51.100.9' })).status, 201);
  }
  last = await call(reportData, 'POST', '/api/report-data', { body: report, ip: '198.51.100.9' });
  assert.equal(last.status, 429);
  assert.equal((await call(reportData, 'POST', '/api/report-data', { body: report, ip: '198.51.100.10' })).status, 201);
  // Raw IPs are not stored.
  const keys = env.DB.db.prepare('SELECT key FROM rate_limits').all().map((r) => r.key);
  assert.ok(keys.every((k) => !k.includes('198.51.100')));
});

test('report-data stores the report and validates input', async () => {
  let r = await call(reportData, 'POST', '/api/report-data', {
    body: { state: 'idaho', huntCode: '1001', year: 2025, issue: 'Season dates', explanation: 'Dates changed.\nSee regs.', source: 'https://idfg.idaho.gov/', email: 'Me@Example.com' },
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.ok, true);
  const row = env.DB.db.prepare('SELECT * FROM data_reports WHERE id = ?').get(r.body.id);
  assert.equal(row.state, 'idaho');
  assert.equal(row.email, 'me@example.com');
  assert.equal(row.user_id, null);
  r = await call(reportData, 'POST', '/api/report-data', { body: { state: 'atlantis', issue: 'x', explanation: 'y' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.field, 'state');
  r = await call(reportData, 'POST', '/api/report-data', { body: { state: 'oregon', issue: 'x', explanation: 'y', source: 'javascript:alert(1)' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.field, 'source');
  r = await call(reportData, 'POST', '/api/report-data', { body: { state: 'oregon', issue: 'x' } });
  assert.equal(r.status, 400);
});

test('entitlement mapping is config generated from the state registry', () => {
  const map = defaultEntitlementMap();
  assert.deepEqual(map.state_oregon, ['oregon']);
  assert.deepEqual(map.state_idaho, ['idaho']);
  assert.deepEqual(map.state_new_mexico, ['new-mexico']);
  assert.equal(map.all_states, 'all');
  assert.deepEqual(map.state_wyoming, ['wyoming'], 'future states get an id automatically');

  const live = STATES.filter((s) => s.status === 'available').map((s) => s.slug);
  const soon = STATES.filter((s) => s.status !== 'available').map((s) => s.slug);

  let a = buildAccess(['state_oregon'], { plan: 'huntplan_oregon_annual', source: 'revenuecat' });
  assert.equal(a.states.oregon, 'included');
  assert.equal(a.states.idaho, 'locked');
  // The western states (New Mexico among them) are served by Access.western; Access.states keeps them coming-soon.
  assert.equal(a.states['new-mexico'], 'coming-soon');
  for (const s of soon) assert.equal(a.states[s], 'coming-soon');
  assert.equal(a.plan, 'huntplan_oregon_annual');
  assert.equal(a.source, 'revenuecat');

  a = buildAccess(['all_states']);
  for (const s of live) assert.equal(a.states[s], 'included');
  for (const s of soon) assert.equal(a.states[s], 'coming-soon');

  a = buildAccess(['state_oregon', 'state_idaho']);
  assert.equal(a.states.oregon, 'included');
  assert.equal(a.states.idaho, 'included');
  assert.equal(a.states['new-mexico'], 'coming-soon');

  a = buildAccess([]);
  assert.equal(a.plan, null);
  assert.equal(a.source, 'none');
  for (const s of live) assert.equal(a.states[s], 'locked');

  // Override for existing production ids
  const m2 = entitlementMap({ REVENUECAT_ENTITLEMENT_MAP: '{"pro":"all","or_legacy":["oregon","nowhere"]}' });
  assert.equal(m2.pro, 'all');
  assert.deepEqual(m2.or_legacy, ['oregon']);
  assert.deepEqual(entitlementMap({ REVENUECAT_ENTITLEMENT_MAP: 'not json' }).state_oregon, ['oregon']);

  // Expiry / grace / lifetime
  const ents = normalizeEntitlements({
    state_oregon: { expires_date: FUTURE, product_identifier: 'p1' },
    state_idaho: { expires_date: PAST, product_identifier: 'p2' },
    state_new_mexico: { expires_date: PAST, grace_period_expires_date: FUTURE, product_identifier: 'p3' },
    all_states: { expires_date: null, product_identifier: 'promo' },
  });
  assert.deepEqual(activeEntitlementIds(ents), ['all_states', 'state_new_mexico', 'state_oregon']);
});

test('entitlements from RevenueCat: single state, expired, cache, fallback', async () => {
  const { user, cookie } = await newUser();
  env.REVENUECAT_SECRET_KEY = 'sk_test';
  let entitlements = { state_oregon: { expires_date: FUTURE, product_identifier: 'huntplan_oregon_annual' }, state_idaho: { expires_date: PAST } };
  fetchHandler = (url, init) => {
    assert.equal(url, `https://api.revenuecat.com/v1/subscribers/${user.id}`);
    assert.equal(init.headers.authorization, 'Bearer sk_test');
    return rcSubscriber(entitlements);
  };
  let r = await call(entitlementsApi, 'GET', '/api/entitlements', { cookie });
  assert.equal(r.status, 200);
  assert.equal(r.body.states.oregon, 'included');
  assert.equal(r.body.states.idaho, 'locked');
  assert.equal(r.body.plan, 'huntplan_oregon_annual');
  assert.equal(r.body.source, 'revenuecat');
  assert.equal(fetchCalls.length, 1);

  // Cached for 5 minutes
  r = await call(entitlementsApi, 'GET', '/api/entitlements', { cookie });
  assert.equal(fetchCalls.length, 1);

  // Upgrade + forced refresh
  entitlements = { all_states: { expires_date: FUTURE, product_identifier: 'huntplan_all_states_annual' } };
  r = await call(entitlementsApi, 'GET', '/api/entitlements?refresh=1', { cookie });
  assert.equal(r.body.states.idaho, 'included');
  assert.equal(r.body.plan, 'huntplan_all_states_annual');

  // RevenueCat down → stale cache used
  fetchHandler = () => new Response('err', { status: 500 });
  r = await call(entitlementsApi, 'GET', '/api/entitlements?refresh=1', { cookie });
  assert.equal(r.status, 200);
  assert.equal(r.body.states.idaho, 'included');

  // No key → everything locked
  delete env.REVENUECAT_SECRET_KEY;
  r = await call(me, 'GET', '/api/me', { cookie });
  assert.equal(r.body.access.states.oregon, 'locked');
  assert.equal(r.body.access.source, 'none');
  assert.equal((await call(entitlementsApi, 'GET', '/api/entitlements')).status, 401);
});

test('OWNER_EMAILS gives only the listed accounts every state, with no RevenueCat', async () => {
  const owner = await newUser('owner@example.com');
  const other = await newUser('other@example.com');
  env.OWNER_EMAILS = ' Owner@Example.com , second@example.com';
  let r = await call(me, 'GET', '/api/me', { cookie: owner.cookie });
  assert.equal(r.body.access.states.oregon, 'included');
  assert.equal(r.body.access.states.idaho, 'included');
  assert.equal(r.body.access.source, 'owner');
  assert.equal(fetchCalls.length, 0, 'RevenueCat is not asked');
  r = await call(me, 'GET', '/api/me', { cookie: other.cookie });
  assert.equal(r.body.access.states.oregon, 'locked');
  env.OWNER_EMAILS = '';
  r = await call(me, 'GET', '/api/me', { cookie: owner.cookie });
  assert.equal(r.body.access.states.oregon, 'locked');
});

test('webhook: auth required, refreshes cache from the API', async () => {
  const { user } = await newUser();
  let r = await call(webhook, 'POST', '/api/revenuecat/webhook', { body: { event: { app_user_id: user.id } }, origin: null });
  assert.equal(r.status, 503, 'unconfigured');
  env.REVENUECAT_WEBHOOK_AUTH = 'Bearer whsec';
  env.REVENUECAT_SECRET_KEY = 'sk_test';
  r = await call(webhook, 'POST', '/api/revenuecat/webhook', { body: { event: { app_user_id: user.id } }, origin: null, headers: { authorization: 'Bearer nope' } });
  assert.equal(r.status, 401);

  fetchHandler = () => rcSubscriber({ state_idaho: { expires_date: FUTURE, product_identifier: 'idaho' } });
  r = await call(webhook, 'POST', '/api/revenuecat/webhook', {
    body: { event: { type: 'INITIAL_PURCHASE', app_user_id: '$RCAnonymousID:abc', aliases: [user.id], entitlement_ids: ['all_states'] } },
    origin: null,
    headers: { authorization: 'Bearer whsec' },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.updated, 1);
  const row = env.DB.db.prepare('SELECT entitlements FROM entitlement_cache WHERE user_id = ?').get(user.id);
  const cached = JSON.parse(row.entitlements);
  assert.ok(cached.state_idaho, 'payload entitlement ids are not trusted; API result is cached');
  assert.equal(cached.all_states, undefined);

  r = await call(webhook, 'POST', '/api/revenuecat/webhook', { body: { event: { app_user_id: 'unknown-user' } }, origin: null, headers: { authorization: 'Bearer whsec' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.updated, 0);
});

test('offerings: unconfigured → configured:false, no plans', async () => {
  let r = await call(offerings, 'GET', '/api/offerings');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { configured: false, plans: [] });
  // A secret key alone (no project id / plan JSON) still means no public plan list — never invented.
  env.REVENUECAT_SECRET_KEY = 'sk_test';
  r = await call(offerings, 'GET', '/api/offerings');
  assert.deepEqual(r.body, { configured: false, plans: [] });
  assert.equal(fetchCalls.length, 0);
});

test('offerings: REVENUECAT_OFFERINGS_JSON and v2 mapping', async () => {
  env.REVENUECAT_OFFERINGS_JSON = JSON.stringify([
    { id: 'oregon', title: 'Oregon', price: '$1.00', period: 'year', states: ['oregon'], storeProductId: 'p_or' },
    { id: 'bad', title: 'Bad', states: ['atlantis'] },
  ]);
  let r = await call(offerings, 'GET', '/api/offerings');
  assert.equal(r.body.configured, true);
  assert.equal(r.body.plans.length, 1);
  assert.deepEqual(r.body.plans[0], { id: 'oregon', title: 'Oregon', price: '$1.00', period: 'year', states: ['oregon'], storeProductId: 'p_or' });
  assert.deepEqual(parseOfferingsJson('nope'), []);

  const plansV2 = plansFromV2(
    { items: [{ is_current: true, packages: { items: [
      { id: 'pkg1', lookup_key: 'all_states', display_name: 'All states', products: { items: [{ product: { id: 'prod1', store_identifier: 'all_annual', subscription: { duration: 'P1Y' } } }] } },
      { id: 'pkg2', lookup_key: 'junk', products: { items: [{ product: { id: 'prod9' } }] } },
    ] } }] },
    { items: [{ lookup_key: 'all_states', products: { items: [{ id: 'prod1' }] } }] },
    defaultEntitlementMap(),
  );
  assert.deepEqual(plansV2, [{ id: 'all_states', title: 'All states', price: null, period: 'year', states: 'all', storeProductId: 'all_annual' }]);

  delete env.REVENUECAT_OFFERINGS_JSON;
  env.REVENUECAT_PROJECT_ID = 'proj1';
  env.REVENUECAT_SECRET_KEY = 'sk';
  fetchHandler = () => new Response('nope', { status: 403 });
  r = await call(offerings, 'GET', '/api/offerings');
  assert.equal(r.body.configured, false);
  assert.deepEqual(r.body.plans, []);
});

test('hunts: public fields for everyone, paid fields only when entitled; /_data blocked', async () => {
  const fixtureHunt = {
    id: 'oregon-2025-FIXTURE1', huntKey: 'oregon-FIXTURE1', state: 'oregon', year: 2025, huntCode: 'FIXTURE1', name: 'Fixture hunt',
    species: 'Elk', weapon: 'Rifle', residency: 'both', units: ['Fixture'], seasonStart: null, seasonEnd: null, bagLimit: 'fixture',
    sourceIds: ['fixture'], tags: 10, applicants: { resident: 100, nonresident: 5, total: 105 }, drawType: 'preference-point',
  };
  env.ASSETS = makeAssets({
    '/_data/index.json': { states: { oregon: [2024, 2025] } },
    '/_data/oregon/2025/index.json': { state: 'oregon', year: 2025, status: 'verified', verifiedAt: '2025-01-01', count: 1, hunts: [fixtureHunt] },
    '/_data/oregon/2025/tools.json': { state: 'oregon', year: 2025, status: 'verified', count: 1, hunts: [{ id: fixtureHunt.id, huntCode: 'FIXTURE1', details: { pointDrawRows: [{ points: 0 }] } }] },
  });

  // Direct request to /_data is blocked by middleware.
  for (const p of ['/_data/oregon/2025/index.json', '/_data/oregon/2025/hunts/fixture1.json', '/_DATA/states/oregon/2025.json', '/%5Fdata/states/oregon/2025.json', '//_data/x']) {
    const ctx = { request: new Request(ORIGIN + p), env, data: {}, next: () => new Response('LEAK') };
    const res = await middleware.onRequest(ctx);
    assert.equal(res.status, 404, p);
    assert.notEqual(await res.text(), 'LEAK');
  }

  let r = await call(hunts, 'GET', '/api/hunts?state=oregon');
  assert.equal(r.status, 200);
  assert.equal(r.body.year, 2025, 'latest year from index');
  assert.equal(r.body.paid, false);
  assert.equal(r.body.access, 'locked');
  assert.equal(r.body.hunts[0].huntCode, 'FIXTURE1');
  assert.equal(r.body.hunts[0].tags, 10, 'tag counts are free');
  assert.equal(r.body.hunts[0].applicants, undefined);
  assert.equal(r.body.hunts[0].drawType, undefined);
  r = await call(hunts, 'GET', '/api/hunts?state=oregon&view=tools');
  assert.equal(r.status, 403, 'tool records are for subscribers only');
  assert.equal(r.body.hunts, undefined);

  const { cookie } = await newUser();
  env.REVENUECAT_SECRET_KEY = 'sk';
  fetchHandler = () => rcSubscriber({ state_idaho: { expires_date: FUTURE } });
  r = await call(hunts, 'GET', '/api/hunts?state=oregon&year=2025', { cookie });
  assert.equal(r.body.paid, false, 'idaho entitlement does not unlock oregon');
  assert.equal(r.body.hunts[0].tags, 10);
  assert.equal(r.body.hunts[0].applicants, undefined);

  fetchHandler = () => rcSubscriber({ state_oregon: { expires_date: FUTURE } });
  env.DB.db.prepare('DELETE FROM entitlement_cache').run();
  r = await call(hunts, 'GET', '/api/hunts?state=oregon&year=2025&huntCode=fixture1', { cookie });
  assert.equal(r.body.paid, true);
  assert.equal(r.body.access, 'included');
  assert.equal(r.body.hunts[0].tags, 10);
  assert.deepEqual(r.body.hunts[0].applicants, fixtureHunt.applicants);
  r = await call(hunts, 'GET', '/api/hunts?state=oregon&year=2025&view=tools', { cookie });
  assert.equal(r.status, 200);
  assert.equal(r.body.paid, true);
  assert.deepEqual(r.body.hunts[0].details.pointDrawRows, [{ points: 0 }]);

  r = await call(hunts, 'GET', '/api/hunts?state=oregon&year=2023');
  assert.equal(r.body.status, 'no-data');
  assert.deepEqual(r.body.hunts, []);
  r = await call(hunts, 'GET', '/api/hunts?state=wyoming');
  assert.equal(r.body.status, 'coming-soon');
  r = await call(hunts, 'GET', '/api/hunts?state=idaho');
  assert.equal(r.body.status, 'no-data');
  r = await call(hunts, 'GET', '/api/hunts?state=nowhere');
  assert.equal(r.status, 400);
});

test('API public-field lists are an exact copy of src/data.mjs', () => {
  assert.deepEqual(apiPublic.PUBLIC_FIELDS, dataLib.PUBLIC_FIELDS);
  assert.deepEqual([...apiPublic.PUBLIC_DETAIL_FIELDS].sort(), [...dataLib.PUBLIC_DETAIL_FIELDS].sort());
  assert.ok(apiPublic.PUBLIC_FIELDS.includes('tags'), 'tag counts are free');
  for (const k of ['tagsAuthorized2026', 'tagsAuthorized2031', 'tagsIssued2026', 'residentTags2026', 'nonResidentTags2026', 'zoneTagLimits2026', 'nonResidentTagLimitsByUnit', 'modeledPreferenceTags', 'secondDrawing2026', 'historicDrawTrend', 'pointDrawRows', 'projected2027ByResidency', 'successRate', 'drawOddsFiles']) {
    assert.equal(apiPublic.isPublicDetail(k), dataLib.isPublicDetail(k), k);
  }
  const sample = { id: 'x', huntCode: 'A 1', tags: 3, details: { huntNumber: 'A 1', seasonDatesText: 'Oct 1', pointDrawRows: [1], tagsAuthorized2026: 3 } };
  assert.deepEqual(apiPublic.publicFields(sample), dataLib.publicFields(sample));
  for (const c of ['ELK 1-100', '228T', 'L10.A', ' x_y ']) {
    assert.equal(apiPublic.slugify(c), dataLib.slugify(c));
    assert.equal(apiPublic.normalizeHuntCode(c), dataLib.normalizeHuntCode(c));
  }
});

test('app subscribers: RevenueCat entitlement "pro" (and its alias/products) unlocks Oregon only', () => {
  const map = defaultEntitlementMap();
  assert.deepEqual(map.pro, ['oregon']);
  assert.deepEqual(map['OR Hunt Plan Pro'], ['oregon']);
  assert.deepEqual(Object.keys(APP_ENTITLEMENTS).sort(), ['OR Hunt Plan Pro', 'orhuntplan_pro_monthly', 'orhuntplan_pro_yearly', 'pro']);
  let a = buildAccess(['pro']);
  assert.equal(a.states.oregon, 'included');
  assert.equal(a.states.idaho, 'locked');
  // An entitlement with another id bought with the app's product still maps through the product id.
  const ents = normalizeEntitlements({ premium: { expires_date: FUTURE, product_identifier: 'orhuntplan_pro_yearly' } });
  a = buildAccess(activeEntitlementIds(ents), { entitlements: ents });
  assert.equal(a.states.oregon, 'included');
  // Config can change or switch off the app mapping.
  assert.deepEqual(entitlementMap({ REVENUECAT_ENTITLEMENT_MAP: '{"pro":[]}' }).pro, []);
  a = buildAccess(['pro'], { map: entitlementMap({ REVENUECAT_ENTITLEMENT_MAP: '{"pro":[]}' }) });
  assert.equal(a.states.oregon, 'locked');
  assert.equal(entitlementMap({ REVENUECAT_ENTITLEMENT_MAP: '{"pro":"all"}' }).pro, 'all');
  // state_<slug> and all_states still work.
  assert.equal(buildAccess(['state_idaho']).states.idaho, 'included');
  assert.equal(buildAccess(['all_states']).states.idaho, 'included');
});

test('GET /api/premium-hunts: the list only for a subscriber of that state', async () => {
  env.ASSETS = makeAssets({ '/_data/oregon/app/premium-hunts.json': { files: { premium: { premiumHunts: [{ officialCode: 'L1', odds2026Percent: 1.5 }] } } } });
  let r = await call(premiumHunts, 'GET', '/api/premium-hunts?state=oregon');
  assert.deepEqual([r.status, r.body.paid, r.body.premiumHunts], [200, false, undefined]);
  const { cookie } = await newUser();
  env.REVENUECAT_SECRET_KEY = 'sk';
  fetchHandler = () => rcSubscriber({ pro: { expires_date: FUTURE, product_identifier: 'orhuntplan_pro_monthly' } });
  r = await call(premiumHunts, 'GET', '/api/premium-hunts?state=oregon', { cookie });
  assert.equal(r.body.paid, true);
  assert.equal(r.body.premiumHunts[0].officialCode, 'L1');
  r = await call(premiumHunts, 'GET', '/api/premium-hunts?state=idaho', { cookie });
  assert.deepEqual([r.body.paid, r.body.premiumHunts], [false, undefined]);
});

test('GET /api/hunt: public fields when locked, whole record when entitled (app "pro")', async () => {
  const record = {
    id: 'oregon-2025-fixture-2', huntKey: 'oregon-fixture-2', state: 'oregon', year: 2025, huntCode: 'FIXTURE 2', name: 'Fixture hunt two',
    species: 'Elk', weapon: 'Rifle', residency: 'both', units: ['Fixture'], seasonStart: null, seasonEnd: null, bagLimit: 'fixture',
    sourceIds: ['fixture-src'], tags: 7, drawType: 'preference-point', applicants: { resident: 70, nonresident: 2, total: 72 },
    details: { huntNumber: 'FIXTURE 2', seasonDatesText: 'Fixture season text', tagsAuthorized2025: 7, pointKey: 'elk', pointDrawRows: [{ points: 0 }], projected2027ByResidency: { Resident: {} } },
    appOdds: { maxPoints: 20, Resident: ['1%'], Nonresident: ['0%'] },
  };
  const assets = {
    '/_data/index.json': { states: { oregon: [2025] } },
    '/_data/oregon/2025/meta.json': { state: 'oregon', year: 2025, status: 'verified', verifiedAt: '2025-02-02', count: 1 },
    '/_data/oregon/2025/hunts/fixture-2.json': record,
    '/_data/oregon/sources.json': [{ id: 'fixture-src', title: 'Fixture source', url: 'https://example.org/f' }, { id: 'other', title: 'Unused' }],
  };
  env.ASSETS = makeAssets(assets);

  let r = await call(huntOne, 'GET', '/api/hunt?state=oregon&code=fixture-2');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.access, 'locked');
  assert.equal(r.body.paid, false);
  assert.equal(r.body.year, 2025);
  assert.equal(r.body.verifiedAt, '2025-02-02');
  assert.equal(r.body.hunt.huntCode, 'FIXTURE 2');
  assert.equal(r.body.hunt.tags, 7, 'tag counts are free');
  assert.equal(r.body.hunt.applicants, undefined);
  assert.equal(r.body.hunt.drawType, undefined);
  assert.equal(r.body.hunt.appOdds, undefined);
  assert.equal(r.body.hunt.details.seasonDatesText, 'Fixture season text');
  assert.equal(r.body.hunt.details.tagsAuthorized2025, 7);
  assert.equal(r.body.hunt.details.pointDrawRows, undefined);
  assert.equal(r.body.hunt.details.projected2027ByResidency, undefined);
  assert.deepEqual(r.body.sources.map((s) => s.id), ['fixture-src']);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');

  // Same hunt by id and by a differently spaced code.
  r = await call(huntOne, 'GET', '/api/hunt?state=oregon&id=oregon-2025-fixture-2');
  assert.equal(r.body.hunt.huntCode, 'FIXTURE 2');
  r = await call(huntOne, 'GET', '/api/hunt?state=oregon&code=FIXTURE%202&year=2025');
  assert.equal(r.body.hunt.huntCode, 'FIXTURE 2');

  // Signed in with the app's "pro" entitlement → everything.
  const { cookie } = await newUser();
  env.REVENUECAT_SECRET_KEY = 'sk';
  fetchHandler = () => rcSubscriber({ pro: { expires_date: FUTURE, product_identifier: 'orhuntplan_pro_monthly' } });
  r = await call(huntOne, 'GET', '/api/hunt?state=oregon&code=fixture-2', { cookie });
  assert.equal(r.body.access, 'included');
  assert.equal(r.body.paid, true);
  assert.equal(r.body.hunt.tags, 7);
  assert.deepEqual(r.body.hunt.details.pointDrawRows, [{ points: 0 }]);
  assert.deepEqual(r.body.hunt.appOdds, record.appOdds);

  // "pro" does not unlock Idaho.
  env.ASSETS = makeAssets({
    ...assets,
    '/_data/index.json': { states: { oregon: [2025], idaho: [2025] } },
    '/_data/idaho/2025/hunts/fixture-2.json': { ...record, id: 'idaho-2025-fixture-2', state: 'idaho' },
  });
  r = await call(huntOne, 'GET', '/api/hunt?state=idaho&code=fixture-2', { cookie });
  assert.equal(r.body.access, 'locked');
  assert.equal(r.body.hunt.tags, 7);
  assert.equal(r.body.hunt.applicants, undefined);
  assert.equal(r.body.hunt.appOdds, undefined);

  r = await call(huntOne, 'GET', '/api/hunt?state=oregon&code=nope');
  assert.equal(r.status, 404);
  assert.equal(r.body.code, 'not-found');
  r = await call(huntOne, 'GET', '/api/hunt?state=oregon');
  assert.equal(r.status, 400);
  r = await call(huntOne, 'GET', '/api/hunt?state=oregon&id=idaho-2025-x');
  assert.equal(r.status, 400);
  r = await call(huntOne, 'GET', '/api/hunt?state=wyoming&code=x');
  assert.equal(r.status, 404);
  assert.equal(r.body.code, 'coming-soon');
  r = await call(huntOne, 'GET', '/api/hunt?state=new-mexico&code=x');
  assert.equal(r.status, 404);
  assert.equal(r.body.code, 'coming-soon', 'a western state has no app pack: its hunts are served by /api/w/hunt');
  assert.equal((await call(huntOne, 'POST', '/api/hunt?state=oregon&code=x', { body: {} })).status, 405);
});

test('GET /api/hunts reads the per-state index; app odds only when entitled', async () => {
  const row = {
    id: 'oregon-2025-fixture-3', huntKey: 'oregon-fixture-3', state: 'oregon', year: 2025, huntCode: 'FIXTURE-3', name: 'Fixture three',
    species: 'Elk', weapon: 'Rifle', residency: 'both', units: [], seasonStart: null, seasonEnd: null, bagLimit: null, sourceIds: [],
    tags: 3, drawType: 'preference-point', pointKey: 'elk', appOdds: { maxPoints: 20, Resident: ['5%'], Nonresident: ['NO APPS'] },
  };
  const requested = [];
  const base = makeAssets({
    '/_data/index.json': { states: { oregon: [2025] } },
    '/_data/oregon/2025/index.json': { state: 'oregon', year: 2025, status: 'verified', verifiedAt: '2025-03-03', count: 1, hunts: [row] },
    '/_data/oregon/sources.json': [{ id: 's1', title: 'S1' }],
  });
  env.ASSETS = { fetch: (req) => { requested.push(new URL(req.url).pathname); return base.fetch(req); } };
  let r = await call(hunts, 'GET', '/api/hunts?state=oregon');
  assert.equal(r.body.paid, false);
  assert.equal(r.body.hunts[0].appOdds, undefined);
  assert.equal(r.body.hunts[0].pointKey, undefined);
  assert.equal(r.body.hunts[0].drawType, undefined);
  assert.equal(r.body.hunts[0].tags, 3, 'tag counts are free');
  assert.deepEqual(r.body.sources, [{ id: 's1', title: 'S1' }]);
  r = await call(hunts, 'GET', '/api/hunts?state=oregon&huntCode=fixture%203');
  assert.equal(r.body.hunts.length, 1, 'codes match ignoring case, spaces and dashes');
  assert.ok(!requested.some((p) => p.startsWith('/_data/states/')), 'never reads the full state file');
  const before = requested.length;
  await call(hunts, 'GET', '/api/hunts?state=oregon');
  assert.equal(requested.length - before, 0, 'parsed files are kept per isolate');

  const { cookie } = await newUser('pro@example.com');
  env.REVENUECAT_SECRET_KEY = 'sk';
  fetchHandler = () => rcSubscriber({ 'OR Hunt Plan Pro': { expires_date: FUTURE } });
  r = await call(hunts, 'GET', '/api/hunts?state=oregon', { cookie });
  assert.equal(r.body.paid, true);
  assert.deepEqual(r.body.hunts[0].appOdds, row.appOdds);
  assert.equal(r.body.hunts[0].tags, 3);
});

test('saved hunts CRUD and isolation between users', async () => {
  const a = await newUser('a@example.com');
  const b = await newUser('b@example.com');
  assert.equal((await call(savedHunts, 'GET', '/api/saved-hunts')).status, 401);
  let r = await call(savedHunts, 'POST', '/api/saved-hunts', { cookie: a.cookie, body: { huntId: 'oregon-2025-100M1', note: 'first' } });
  assert.equal(r.status, 201);
  r = await call(savedHunts, 'POST', '/api/saved-hunts', { cookie: a.cookie, body: { huntId: 'oregon-2025-100M1', note: 'updated' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.savedHunt.note, 'updated');
  r = await call(savedHunts, 'POST', '/api/saved-hunts', { cookie: a.cookie, body: { huntId: '<script>' } });
  assert.equal(r.status, 400);
  r = await call(savedHunts, 'GET', '/api/saved-hunts', { cookie: b.cookie });
  assert.deepEqual(r.body.savedHunts, []);
  r = await call(savedHunts, 'GET', '/api/saved-hunts', { cookie: a.cookie });
  assert.equal(r.body.savedHunts.length, 1);
  r = await call(savedHunts, 'DELETE', '/api/saved-hunts?huntId=oregon-2025-100M1', { cookie: b.cookie });
  assert.equal(env.DB.count('saved_hunts'), 1, "b can't delete a's hunt");
  r = await call(savedHunts, 'DELETE', '/api/saved-hunts', { cookie: a.cookie, body: { huntId: 'oregon-2025-100M1' } });
  assert.equal(r.status, 200);
  assert.equal(env.DB.count('saved_hunts'), 0);
});

test('profiles and plans', async () => {
  const a = await newUser('a@example.com');
  const b = await newUser('b@example.com');
  let r = await call(profile, 'PUT', '/api/profile', {
    cookie: a.cookie,
    body: { profiles: [
      { id: 'client-generated-id', name: 'Me', relationship: 'self', residency: 'resident', homeState: 'oregon', points: { oregon: { Elk: 3, Deer: 1 } }, statesApplied: ['oregon', 'idaho'], annualHunt: true },
      { name: 'Kid', relationship: 'child', residency: 'nonresident', age: 14 },
    ] },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.profiles.length, 2);
  const [mine, kid] = r.body.profiles;
  assert.equal(mine.homeState, 'oregon');
  assert.notEqual(mine.id, 'client-generated-id', 'server assigns ids');
  assert.deepEqual(mine.points, { oregon: { Elk: 3, Deer: 1 } });
  assert.equal(mine.annualHunt, true);
  r = await call(profile, 'PUT', '/api/profile', { cookie: a.cookie, body: { profiles: [{ name: 'Flat', points: { elk: 2 } }, { name: 'Deep', points: { oregon: { elk: { x: 1 } } } }] } });
  assert.equal(r.status, 400, 'points nest at most one level');
  r = await call(profile, 'GET', '/api/profile', { cookie: a.cookie });
  assert.equal(r.body.profiles.length, 2, 'failed PUT changed nothing');
  assert.equal(kid.age, 14);

  r = await call(profile, 'PUT', '/api/profile', { cookie: a.cookie, body: { profiles: [{ name: 'X', points: { elk: -1 } }] } });
  assert.equal(r.status, 400);
  r = await call(profile, 'PUT', '/api/profile', { cookie: a.cookie, body: { profiles: [{ name: 'X', statesApplied: ['atlantis'] }] } });
  assert.equal(r.status, 400);

  r = await call(plans, 'PUT', '/api/plans', { cookie: a.cookie, body: { profileId: kid.id, plan: { years: [{ year: 2026, action: 'build' }] } } });
  assert.equal(r.status, 200);
  r = await call(plans, 'PUT', '/api/plans', { cookie: b.cookie, body: { profileId: kid.id, plan: {} } });
  assert.equal(r.status, 404, "b can't write a plan on a's profile");
  r = await call(plans, 'GET', `/api/plans?profileId=${kid.id}`, { cookie: a.cookie });
  assert.deepEqual(r.body.plans[0].plan, { years: [{ year: 2026, action: 'build' }] });

  // b can't hijack a's profile id
  r = await call(profile, 'PUT', '/api/profile', { cookie: b.cookie, body: { profiles: [{ id: mine.id, name: 'Hijack' }] } });
  assert.notEqual(r.body.profiles[0].id, mine.id);

  // Updating keeps ids (and plans); removing a profile removes its plan
  r = await call(profile, 'PUT', '/api/profile', { cookie: a.cookie, body: { profiles: [{ ...kid, name: 'Kid renamed' }] } });
  assert.equal(r.body.profiles.length, 1);
  assert.equal(r.body.profiles[0].id, kid.id);
  assert.equal(env.DB.count('plans', 'profile_id = ?', kid.id), 1);
  r = await call(profile, 'PUT', '/api/profile', { cookie: a.cookie, body: { profiles: [] } });
  assert.equal(env.DB.count('plans', 'user_id = ?', a.user.id), 0);
  assert.equal(env.DB.count('hunter_profiles', 'user_id = ?', a.user.id), 0);
});

test('account deletion removes every row for the user and the RevenueCat customer', async () => {
  const keep = await newUser('keep@example.com');
  const { user, cookie } = await newUser('gone@example.com');
  env.REVENUECAT_SECRET_KEY = 'sk_test';
  fetchHandler = (url, init) => {
    if ((init.method || 'GET') === 'DELETE') return new Response('{}', { status: 200 });
    return rcSubscriber({ state_oregon: { expires_date: FUTURE } });
  };
  // Populate every user-owned table.
  await call(entitlementsApi, 'GET', '/api/entitlements', { cookie });
  await call(savedHunts, 'POST', '/api/saved-hunts', { cookie, body: { huntId: 'oregon-2025-100M1' } });
  const p = await call(profile, 'PUT', '/api/profile', { cookie, body: { profiles: [{ name: 'Me' }] } });
  await call(plans, 'PUT', '/api/plans', { cookie, body: { profileId: p.body.profiles[0].id, plan: { a: 1 } } });
  await call(reportData, 'POST', '/api/report-data', { cookie, body: { state: 'oregon', issue: 'x', explanation: 'y' } });
  await call(reportData, 'POST', '/api/report-data', { body: { state: 'oregon', issue: 'x', explanation: 'y', email: 'gone@example.com' }, ip: '192.0.2.200' });
  await call(resetRequest, 'POST', '/api/auth/reset-request', { body: { email: 'gone@example.com' } });
  await call(savedHunts, 'POST', '/api/saved-hunts', { cookie: keep.cookie, body: { huntId: 'idaho-2025-1001' } });

  const tables = ['sessions', 'password_resets', 'hunter_profiles', 'saved_hunts', 'plans', 'entitlement_cache', 'data_reports'];
  for (const t of tables) assert.ok(env.DB.count(t, 'user_id = ?', user.id) > 0, `${t} populated`);

  let r = await call(accountDelete, 'POST', '/api/account/delete', { cookie, body: { confirm: 'yes' } });
  assert.equal(r.status, 400);
  assert.equal(env.DB.count('users', 'id = ?', user.id), 1);

  r = await call(accountDelete, 'POST', '/api/account/delete', { cookie, body: { confirm: 'DELETE' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, revenuecat: 'deleted' });
  assert.match(r.setCookie, /hp_session=;.*Max-Age=0/);
  const del = fetchCalls.find((c) => c.init.method === 'DELETE');
  assert.equal(del.url, `https://api.revenuecat.com/v1/subscribers/${user.id}`);

  assert.equal(env.DB.count('users', 'id = ?', user.id), 0);
  for (const t of tables) assert.equal(env.DB.count(t, 'user_id = ?', user.id), 0, `${t} emptied`);
  assert.equal(env.DB.count('data_reports', 'email = ?', 'gone@example.com'), 0, 'anonymous reports with their email removed');
  // Other users untouched
  assert.equal(env.DB.count('users', 'id = ?', keep.user.id), 1);
  assert.equal(env.DB.count('saved_hunts', 'user_id = ?', keep.user.id), 1);
  assert.equal((await call(me, 'GET', '/api/me', { cookie })).status, 401);
});

test('account deletion still deletes locally when RevenueCat fails', async () => {
  const { user, cookie } = await newUser();
  env.REVENUECAT_SECRET_KEY = 'sk_test';
  fetchHandler = () => new Response('boom', { status: 500 });
  const r = await call(accountDelete, 'POST', '/api/account/delete', { cookie, body: { confirm: 'DELETE' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.revenuecat, 'failed');
  assert.equal(env.DB.count('users', 'id = ?', user.id), 0);
});

test('middleware: unhandled errors become JSON 500 without stack; unknown API route → JSON 404', async () => {
  const boom = { onRequest: () => { throw new Error('secret internals at /path/file.js:1'); } };
  const r = await call(boom, 'GET', '/api/whatever');
  assert.equal(r.status, 500);
  assert.equal(r.body.code, 'internal');
  assert.ok(!JSON.stringify(r.body).includes('internals'));
  const nf = await call(notFound, 'GET', '/api/nope');
  assert.equal(nf.status, 404);
  assert.equal(nf.body.code, 'not_found');
  // Non-API, non-_data requests pass straight through.
  const ctx = { request: new Request(ORIGIN + '/oregon/'), env, data: {}, next: () => new Response('page') };
  assert.equal(await (await middleware.onRequest(ctx)).text(), 'page');
});
