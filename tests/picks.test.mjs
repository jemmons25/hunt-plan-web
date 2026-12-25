// "Pick your states" plans: any 3 states for one price (functions/api/picks.js, entitlements.js pick plans).
// Same in-memory D1 + mocked RevenueCat harness as tests/api.test.mjs.
// Run: node --test tests/picks.test.mjs
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as me from '../functions/api/me.js';
import * as picksApi from '../functions/api/picks.js';
import * as accountDelete from '../functions/api/account/delete.js';
import {
  buildAccess, defaultEntitlementMap, entitlementMap, pickWindow, pickableSlugs, PICK_COUNT, PICK_ENTITLEMENT,
} from '../functions/_lib/entitlements.js';
import { _resetOfferingsCache, parseOfferingsJson, plansFromV2 } from '../functions/_lib/revenuecat.js';
import { WESTERN_SLUGS } from '../functions/_lib/states.js';
import { TEST_PAID_KEY } from './helpers/sealed-assets.mjs';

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

// ------------------------------------------------------------------ helpers

const withRc = () => {
  env.REVENUECAT_SECRET_KEY = 'sk_test_not_real';
};
const pickEnt = (purchaseDate = new Date().toISOString(), expires = FUTURE) => ({
  [PICK_ENTITLEMENT]: { expires_date: expires, purchase_date: purchaseDate, product_identifier: 'huntplan_three_states_annual' },
});
/** RevenueCat answers every subscriber lookup with `ents()`. */
const serve = (ents) => {
  fetchHandler = (url) => {
    if (url.includes('/v1/subscribers/')) return rcSubscriber(ents());
    throw new Error(`unexpected fetch ${url}`);
  };
};

// ------------------------------------------------------------------ unit

test('three_states is a pick plan for 3 states; every state can be picked', () => {
  const map = defaultEntitlementMap();
  assert.deepEqual(map[PICK_ENTITLEMENT], { pick: PICK_COUNT });
  assert.equal(PICK_COUNT, 3);
  const ok = pickableSlugs();
  for (const s of ['oregon', 'idaho', ...WESTERN_SLUGS]) assert.ok(ok.includes(s), s);
  assert.equal(new Set(ok).size, ok.length);
  // A western state's own plan unlocks it (Access.western), never Access.states.
  assert.deepEqual(map.state_alaska, ['alaska']);
  const a = buildAccess(['state_alaska'], { map });
  assert.equal(a.western.alaska, 'included');
  assert.equal(a.western.utah, 'locked');
  assert.equal(a.states.oregon, 'locked');
  // Env map may add another pick plan.
  assert.deepEqual(entitlementMap({ REVENUECAT_ENTITLEMENT_MAP: '{"five":{"pick":5},"bad":{"pick":"x"}}' }).five, { pick: 5 });
  assert.equal(entitlementMap({ REVENUECAT_ENTITLEMENT_MAP: '{"bad":{"pick":"x"}}' }).bad, undefined);
});

test('buildAccess opens exactly the chosen states, at most 3, only with an active pick plan', () => {
  const map = defaultEntitlementMap();
  let a = buildAccess([PICK_ENTITLEMENT], { map, picks: ['oregon', 'alaska', 'utah'] });
  assert.equal(a.states.oregon, 'included');
  assert.equal(a.states.idaho, 'locked');
  assert.equal(a.western.alaska, 'included');
  assert.equal(a.western.utah, 'included');
  assert.equal(a.western.wyoming, 'locked');
  assert.deepEqual(a.picks, { allowed: 3, chosen: ['oregon', 'alaska', 'utah'] });

  // More than 3 stored (never written by the API, but defend anyway): only the first 3 count. Unknown slugs ignored.
  a = buildAccess([PICK_ENTITLEMENT], { map, picks: ['nowhere', 'idaho', 'alaska', 'utah', 'wyoming'] });
  assert.deepEqual(a.picks.chosen, ['idaho', 'alaska', 'utah']);
  assert.equal(a.western.wyoming, 'locked');

  // Picks without the plan open nothing, and Access has no picks.
  a = buildAccess([], { map, picks: ['oregon'] });
  assert.equal(a.states.oregon, 'locked');
  assert.equal(a.picks, undefined);

  // All states still opens everything; pick plan + a single state add up.
  a = buildAccess(['all_states', PICK_ENTITLEMENT], { map, picks: [] });
  assert.equal(a.western.wyoming, 'included');
  a = buildAccess(['state_idaho', PICK_ENTITLEMENT], { map, picks: ['oregon'] });
  assert.equal(a.states.idaho, 'included');
  assert.equal(a.states.oregon, 'included');
});

test('change window: 7 days after the first choice and 7 days after each renewal', () => {
  const map = defaultEntitlementMap();
  const day = 864e5;
  const t0 = Date.parse('2027-01-10T00:00:00Z');
  const ents = (purchase) => ({ [PICK_ENTITLEMENT]: { expiresDate: '2028-01-10T00:00:00Z', purchaseDate: purchase, productId: null } });
  const ids = [PICK_ENTITLEMENT];
  assert.equal(pickWindow(ents(new Date(t0).toISOString()), ids, map, null, t0).canChange, true);
  const picked = { firstPickedAt: t0 + day };
  assert.equal(pickWindow(ents(new Date(t0).toISOString()), ids, map, picked, t0 + 7 * day).canChange, true);
  assert.equal(pickWindow(ents(new Date(t0).toISOString()), ids, map, picked, t0 + 8 * day + 1).canChange, false);
  // Renewed a year later: open again for 7 days from the renewal.
  const renewed = new Date(t0 + 365 * day).toISOString();
  assert.equal(pickWindow(ents(renewed), ids, map, picked, t0 + 366 * day).canChange, true);
  assert.equal(pickWindow(ents(renewed), ids, map, picked, t0 + 373 * day).canChange, false);
});

test('plan lists label a pick plan as "pick 3"', () => {
  const map = defaultEntitlementMap();
  const plans = plansFromV2(
    { items: [{ is_current: true, packages: { items: [{ lookup_key: 'three_states', display_name: 'Any 3 states', products: { items: [{ product: { id: 'p3', store_identifier: 'huntplan_three_states_annual', subscription: { duration: 'P1Y' } } }] } }] } }] },
    { items: [{ lookup_key: PICK_ENTITLEMENT, products: { items: [{ id: 'p3' }] } }] },
    map,
  );
  assert.equal(plans.length, 1);
  assert.deepEqual(plans[0].states, { pick: 3 });
  assert.equal(plans[0].period, 'year');
  const fromJson = parseOfferingsJson(JSON.stringify([{ id: 'three', title: 'Any 3 states', states: { pick: 3 } }]));
  assert.deepEqual(fromJson[0].states, { pick: 3 });
});

// ------------------------------------------------------------------ API

test('GET/PUT /api/picks: choose, change within 7 days, access follows, limits enforced', async () => {
  withRc();
  const { cookie } = await newUser();
  serve(() => pickEnt());

  let r = await call(picksApi, 'GET', '/api/picks', { cookie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.allowed, 3);
  assert.deepEqual(r.body.chosen, []);
  assert.equal(r.body.canChange, true);
  assert.ok(r.body.pickable.some((s) => s.slug === 'alaska' && s.name === 'Alaska'));

  r = await call(picksApi, 'PUT', '/api/picks', { cookie, body: { states: ['oregon', 'alaska', 'colorado', 'utah'] } });
  assert.equal(r.status, 400);
  r = await call(picksApi, 'PUT', '/api/picks', { cookie, body: { states: ['oregon', 'atlantis'] } });
  assert.equal(r.status, 400);
  r = await call(picksApi, 'PUT', '/api/picks', { cookie, body: { states: [] } });
  assert.equal(r.status, 400);

  r = await call(picksApi, 'PUT', '/api/picks', { cookie, body: { states: ['oregon', 'alaska', 'alaska', 'colorado'] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.chosen, ['oregon', 'alaska', 'colorado']);
  assert.ok(r.body.changeUntil);
  assert.equal(r.body.access.states.oregon, 'included');
  assert.equal(r.body.access.western.alaska, 'included');
  assert.equal(r.body.access.western.utah, 'locked');

  // /api/me reports the same access.
  r = await call(me, 'GET', '/api/me?refresh=1', { cookie });
  assert.equal(r.body.access.western.colorado, 'included');
  assert.deepEqual(r.body.access.picks, { allowed: 3, chosen: ['oregon', 'alaska', 'colorado'] });

  // Change within the window.
  r = await call(picksApi, 'PUT', '/api/picks', { cookie, body: { states: ['idaho', 'alaska', 'utah'] } });
  assert.equal(r.status, 200);
  assert.equal(r.body.access.states.oregon, 'locked');
  assert.equal(r.body.access.western.utah, 'included');

  // Window closed: bought 30 days ago, first picked 30 days ago.
  env.DB.db.prepare('UPDATE state_picks SET first_picked_at = ?').run(Date.now() - 30 * 864e5);
  serve(() => pickEnt(new Date(Date.now() - 30 * 864e5).toISOString()));
  r = await call(picksApi, 'GET', '/api/picks', { cookie });
  assert.equal(r.body.canChange, false);
  r = await call(picksApi, 'PUT', '/api/picks', { cookie, body: { states: ['wyoming'] } });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'picks_locked');

  // Renewal yesterday: open again.
  serve(() => pickEnt(new Date(Date.now() - 864e5).toISOString()));
  r = await call(picksApi, 'PUT', '/api/picks', { cookie, body: { states: ['wyoming'] } });
  assert.equal(r.status, 200);
  assert.equal(r.body.access.western.wyoming, 'included');
  assert.equal(r.body.access.western.alaska, 'locked');
});

test('/api/picks refuses without a pick plan, without a session, and picks go with the account', async () => {
  withRc();
  const { cookie, password } = await newUser();
  serve(() => ({ state_oregon: { expires_date: FUTURE, purchase_date: PAST, product_identifier: 'x' } }));
  let r = await call(picksApi, 'GET', '/api/picks', { cookie });
  assert.equal(r.body.allowed, 0);
  assert.equal(r.body.canChange, false);
  r = await call(picksApi, 'PUT', '/api/picks', { cookie, body: { states: ['alaska'] } });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'no_pick_plan');

  r = await call(picksApi, 'GET', '/api/picks', {});
  assert.equal(r.status, 401);

  // Expired pick plan: the stored choice opens nothing.
  serve(() => pickEnt());
  r = await call(picksApi, 'PUT', '/api/picks', { cookie, body: { states: ['alaska'] } });
  assert.equal(r.status, 200);
  serve(() => pickEnt(PAST, PAST));
  r = await call(me, 'GET', '/api/me?refresh=1', { cookie });
  assert.equal(r.body.access.western.alaska, 'locked');
  assert.equal(r.body.access.picks, undefined);

  // Delete the account: its picks go too.
  assert.equal(env.DB.count('state_picks'), 1);
  fetchHandler = (url, init) => {
    if (url.includes('/v1/subscribers/') && init.method === 'DELETE') return new Response('{}', { headers: { 'content-type': 'application/json' } });
    if (url.includes('/v1/subscribers/')) return rcSubscriber({});
    throw new Error(`unexpected fetch ${url}`);
  };
  r = await call(accountDelete, 'POST', '/api/account/delete', { cookie, body: { password, confirm: 'DELETE' } });
  assert.ok(r.status === 200 || r.status === 204, JSON.stringify(r.body));
  assert.equal(env.DB.count('state_picks'), 0);
});
