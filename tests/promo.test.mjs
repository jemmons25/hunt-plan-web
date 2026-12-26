// Promo codes for testers (docs/PROMO-CODES.md): functions/api/promo.js, functions/api/promo-codes.js, getAccess.
// Same in-memory D1 + mocked RevenueCat harness as tests/api.test.mjs.
// Run: node --test tests/promo.test.mjs
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as me from '../functions/api/me.js';
import * as premiumHunts from '../functions/api/premium-hunts.js';
import * as promo from '../functions/api/promo.js';
import * as promoCodes from '../functions/api/promo-codes.js';
import * as accountDelete from '../functions/api/account/delete.js';
import { generateCode, normalizeCode } from '../functions/_lib/promo.js';
import { _resetOfferingsCache } from '../functions/_lib/revenuecat.js';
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

const DAY = 864e5;
async function newOwner() {
  const owner = await newUser('owner@example.com');
  env.OWNER_EMAILS = 'owner@example.com';
  return owner;
}
async function makeCode(owner, body = {}) {
  const r = await call(promoCodes, 'POST', '/api/promo-codes', { cookie: owner.cookie, body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.code;
}
const use = (u, code) => call(promo, 'POST', '/api/promo', { cookie: u.cookie, body: { code } });
const access = async (u) => (await call(me, 'GET', '/api/me', { cookie: u.cookie })).body.access;
const setActive = (owner, code, active) => call(promoCodes, 'PATCH', '/api/promo-codes', { cookie: owner.cookie, body: { code, active } });
const allOpen = (a) => Object.values(a.states).every((v) => v !== 'locked') && Object.values(a.western).every((v) => v === 'included');

// ------------------------------------------------------------------ tests

test('generated codes are readable and typed codes match however they are written', () => {
  for (let i = 0; i < 200; i++) assert.match(generateCode(), /^HUNT-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  assert.equal(normalizeCode(' hunt-7k3m 9qxt '), 'HUNT7K3M9QXT');
  assert.equal(normalizeCode(null), '');
});

test('only the owner can list, make or change codes', async () => {
  const other = await newUser('other@example.com');
  await newOwner();
  for (const [method, body] of [['GET'], ['POST', {}], ['PATCH', { code: 'ABCDEF', active: false }]]) {
    assert.equal((await call(promoCodes, method, '/api/promo-codes', { body })).status, 401);
    assert.equal((await call(promoCodes, method, '/api/promo-codes', { cookie: other.cookie, body })).status, 403);
  }
  assert.equal(env.DB.count('promo_codes'), 0);
});

test('a code opens every state, with no RevenueCat, for its number of days', async () => {
  const owner = await newOwner();
  const tester = await newUser('tester@example.com');
  assert.equal(allOpen(await access(tester)), false);
  const c = await makeCode(owner, { days: 30, maxUses: 5, note: 'Camp' });
  assert.deepEqual([c.days, c.maxUses, c.uses, c.active, c.note], [30, 5, 0, true, 'Camp']);

  env.ASSETS = sealedAssets({ '/_data/oregon/app/premium-hunts.json': { files: { premium: { premiumHunts: [{ officialCode: 'L1' }] } } } });
  const paid = async () => (await call(premiumHunts, 'GET', '/api/premium-hunts?state=oregon', { cookie: tester.cookie })).body.paid;
  assert.equal(await paid(), false);
  let r = await use(tester, c.code.toLowerCase().replace(/-/g, ' '));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.alreadyUsed, false);
  let a = await access(tester);
  assert.ok(allOpen(a));
  assert.equal(a.source, 'promo');
  assert.ok(Math.abs(Date.parse(a.promo.until) - (Date.now() + 30 * DAY)) < 60000);
  assert.equal(fetchCalls.length, 0);
  assert.equal(await paid(), true);

  // The same code again changes nothing.
  r = await use(tester, c.code);
  assert.equal(r.body.alreadyUsed, true);
  assert.equal(env.DB.count('promo_redemptions'), 1);

  // Its time is over: locked again, and the code can't restart it.
  env.DB.db.prepare('UPDATE promo_redemptions SET expires_at = ?').run(Date.now() - 1);
  a = await access(tester);
  assert.equal(allOpen(a), false);
  assert.equal(await paid(), false);
  assert.equal(a.promo, undefined);
  r = await use(tester, c.code);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'code_ended');
});

test('turning a code off ends its access and stops new uses; turning it on restores it', async () => {
  const owner = await newOwner();
  const a = await newUser('a@example.com');
  const b = await newUser('b@example.com');
  const c = await makeCode(owner, { code: 'Elk Camp-27' });
  assert.equal(c.code, 'ELK CAMP-27');
  assert.equal((await use(a, 'elkcamp27')).status, 200);
  assert.deepEqual((await access(a)).promo, { until: null });

  let r = await setActive(owner, c.code, false);
  assert.equal(r.body.code.active, false);
  assert.equal(r.body.code.uses, 1);
  assert.equal(allOpen(await access(a)), false);
  for (const u of [a, b]) {
    r = await use(u, c.code);
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'code_unavailable');
  }
  await setActive(owner, c.code, true);
  assert.ok(allOpen(await access(a)));
  assert.equal((await setActive(owner, 'NOSUCHCODE', true)).status, 404);
});

test('a limited code stops at its limit, also after an account that used it is deleted', async () => {
  const owner = await newOwner();
  const c = await makeCode(owner, { maxUses: 1 });
  const a = await newUser('a@example.com');
  const b = await newUser('b@example.com');
  const results = await Promise.all([use(a, c.code), use(b, c.code)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const winner = results[0].status === 200 ? a : b;
  const loser = winner === a ? b : a;
  assert.equal((await use(winner, c.code)).body.alreadyUsed, true, 'a full code still answers the account that has it');

  const r = await call(accountDelete, 'POST', '/api/account/delete', { cookie: winner.cookie, body: { confirm: 'DELETE' } });
  assert.equal(r.status, 200);
  assert.equal(env.DB.count('promo_redemptions', 'user_id IS NULL'), 1);
  assert.equal((await use(loser, c.code)).status, 409);
});

test('wrong codes are refused, and guessing is stopped', async () => {
  const u = await newUser();
  assert.equal((await call(promo, 'POST', '/api/promo', { body: { code: 'ABCDEF' } })).status, 401);
  assert.equal((await use(u, '')).status, 400);
  for (let i = 0; i < 9; i++) assert.equal((await use(u, `WRONG${i}`)).body.code, 'invalid_code');
  assert.equal((await use(u, 'WRONG9')).status, 429);
});

test('making a code: bad values are refused', async () => {
  const owner = await newOwner();
  const make = (body) => call(promoCodes, 'POST', '/api/promo-codes', { cookie: owner.cookie, body });
  for (const body of [{ code: 'abc' }, { code: 'A-B-C-D-E' }, { code: 'ELK<CAMP>' }, { days: 0 }, { days: 1.5 }, { maxUses: -1 }, { maxUses: 'lots' }]) {
    assert.equal((await make(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await make({ code: 'ELKCAMP' })).status, 201);
  assert.equal((await make({ code: 'elk-camp' })).status, 409);
});

test('a promo code adds to a paid plan and never hides it; a promo fault never removes it', async () => {
  env.REVENUECAT_SECRET_KEY = 'sk_test_not_real';
  fetchHandler = () => rcSubscriber({ state_idaho: { expires_date: FUTURE, purchase_date: PAST, product_identifier: 'idaho_yearly' } });
  const owner = await newOwner();
  const u = await newUser('paid@example.com');
  const c = await makeCode(owner);
  await use(u, c.code);
  let a = await access(u);
  assert.ok(allOpen(a));
  assert.equal(a.plan, 'idaho_yearly');
  assert.equal(a.source, 'revenuecat');
  await setActive(owner, c.code, false);
  a = await access(u);
  assert.equal(a.states.idaho, 'included');
  assert.equal(a.states.oregon, 'locked');
  env.DB.db.exec('DROP TABLE promo_redemptions');
  assert.equal((await access(u)).states.idaho, 'included');
});
