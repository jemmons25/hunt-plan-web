// "Use my Pro on the website": app purchases linked to website accounts (functions/api/link-app.js,
// docs/APP-LINK.md). Same in-memory D1 + mocked RevenueCat harness as tests/api.test.mjs.
// Run: node --test tests/link.test.mjs
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as me from '../functions/api/me.js';
import * as entitlementsApi from '../functions/api/entitlements.js';
import * as webhook from '../functions/api/revenuecat/webhook.js';
import * as hunts from '../functions/api/hunts.js';
import * as accountDelete from '../functions/api/account/delete.js';
import * as linkApp from '../functions/api/link-app.js';
import { MAX_LINKS, normalizeState } from '../functions/api/link-app.js';
import { mergeEntitlements, appLinkRef } from '../functions/_lib/entitlements.js';
import { deleteSubscriber, isAppCustomerId, storePlatform } from '../functions/_lib/revenuecat.js';
import { _resetOfferingsCache } from '../functions/_lib/revenuecat.js';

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

function makeAssets(files) {
  return {
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (path in files) return new Response(JSON.stringify(files[path]), { headers: { 'content-type': 'application/json' } });
      return new Response('<!doctype html><title>404</title>', { status: 404, headers: { 'content-type': 'text/html' } });
    },
  };
}

beforeEach(() => {
  env = { DB: new FakeD1(), SITE_URL: ORIGIN, SESSION_SECRET: 'test-secret' };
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

const hex = (n) => n.toString(16).padStart(32, '0');
const APP_ID = `$RCAnonymousID:${'a1b2c3d4'.repeat(4)}`;
const APP_ID_2 = `$RCAnonymousID:${hex(2)}`;
const RC = 'https://api.revenuecat.com/v1/subscribers/';

/** RevenueCat mock: customers[appUserId] = { entitlements, subscriptions } (unknown → empty customer). */
let customers;
function rcMock() {
  fetchHandler = (url, init) => {
    assert.ok(url.startsWith(RC), url);
    assert.equal(init.headers.authorization, 'Bearer sk_test', 'secret key sent server-side');
    const id = decodeURIComponent(url.slice(RC.length));
    if ((init.method || 'GET') === 'DELETE') return new Response('{}', { status: 200 });
    if (customers === 'down') return new Response('err', { status: 500 });
    const c = customers[id] || {};
    return new Response(JSON.stringify({ subscriber: { entitlements: c.entitlements || {}, subscriptions: c.subscriptions || {} } }), {
      headers: { 'content-type': 'application/json' },
    });
  };
}
const appPro = (expires = FUTURE, store = 'app_store', product = 'orhuntplan_pro_yearly') => ({
  entitlements: { pro: { expires_date: expires, product_identifier: product } },
  subscriptions: { [product]: { store, expires_date: expires } },
});
const link = (cookie, appUserId = APP_ID, state = 'OR', extra = {}) =>
  call(linkApp, 'POST', '/api/link-app', { cookie, body: { appUserId, state }, ...extra });
const access = async (cookie) => (await call(entitlementsApi, 'GET', '/api/entitlements?refresh=1', { cookie })).body;
const rows = () => env.DB.db.prepare('SELECT * FROM app_links ORDER BY linked_at').all();

beforeEach(() => {
  customers = {};
  env.REVENUECAT_SECRET_KEY = 'sk_test';
  rcMock();
});

// ------------------------------------------------------------------ tests

test('ID format: only RevenueCat anonymous app customers; state from slug or postal code', () => {
  assert.ok(isAppCustomerId(APP_ID));
  for (const bad of ['', null, 42, '$RCAnonymousID:abc', `$RCAnonymousID:${'A'.repeat(32)}`, `$RCAnonymousID:${hex(1)} `,
    `$RCAnonymousID:${hex(1)}x`, '6f1c2a5e-1111-4222-8333-944445555666', `x$RCAnonymousID:${hex(1)}`]) {
    assert.equal(isAppCustomerId(bad), false, String(bad));
  }
  assert.equal(normalizeState('OR'), 'oregon');
  assert.equal(normalizeState('oregon'), 'oregon');
  assert.equal(normalizeState('ID'), 'idaho');
  assert.equal(normalizeState('narnia'), null);
  assert.equal(normalizeState(undefined), null);
  assert.equal(storePlatform(appPro(), 'orhuntplan_pro_yearly'), 'ios');
  assert.equal(storePlatform(appPro(FUTURE, 'play_store'), null), 'android');
  assert.equal(storePlatform({}, null), null);
});

test('migration 0002: app_links checks the ID shape, one account per ID, cascades on user delete', async () => {
  const { user } = await newUser();
  const ins = (id, uid = user.id) =>
    env.DB.db.prepare('INSERT INTO app_links (rc_app_user_id, user_id, linked_at, last_checked_at) VALUES (?, ?, 1, 1)').run(id, uid);
  ins(APP_ID);
  assert.throws(() => ins(APP_ID), /UNIQUE|PRIMARY/);
  assert.throws(() => ins(user.id), /CHECK/);
  assert.throws(() => ins('$RCAnonymousID:short'), /CHECK/);
  assert.throws(() => ins(APP_ID_2, 'no-such-user'), /FOREIGN KEY/);
  env.DB.db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  assert.equal(env.DB.count('app_links'), 0);
});

test('mergeEntitlements keeps the longest-lasting copy of each entitlement', () => {
  const m = mergeEntitlements([
    { pro: { expiresDate: PAST, graceExpiresDate: null, productId: 'old' }, state_idaho: { expiresDate: FUTURE, productId: 'id' } },
    { pro: { expiresDate: FUTURE, graceExpiresDate: null, productId: 'new' } },
    { pro: { expiresDate: PAST, graceExpiresDate: null, productId: 'older' } },
  ]);
  assert.equal(m.pro.productId, 'new');
  assert.equal(m.state_idaho.productId, 'id');
  assert.equal(mergeEntitlements([{ x: { expiresDate: FUTURE } }, { x: { expiresDate: null, productId: 'life' } }]).x.productId, 'life');
});

test('POST /api/link-app: session, CSRF, ID validation, configuration', async () => {
  const { cookie } = await newUser();
  let r = await link(null);
  assert.equal(r.status, 401);
  r = await link(cookie, APP_ID, 'OR', { origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'csrf');
  r = await call(linkApp, 'POST', '/api/link-app', { cookie, rawBody: 'appUserId=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(r.status, 415);

  // A website user's own App User ID (UUID) can never be linked: it would hand over their web subscription.
  const other = await newUser('other@example.com');
  customers[other.user.id] = { entitlements: { all_states: { expires_date: FUTURE } } };
  r = await link(cookie, other.user.id);
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'invalid_id');
  for (const bad of ['', '$RCAnonymousID:abc', `${APP_ID}/../x`]) {
    assert.equal((await link(cookie, bad)).status, 400, bad);
  }
  assert.equal(fetchCalls.length, 0, 'invalid IDs never reach RevenueCat');

  delete env.REVENUECAT_SECRET_KEY;
  r = await link(cookie);
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'unconfigured');
  env.REVENUECAT_SECRET_KEY = 'sk_test';
  customers = 'down';
  r = await link(cookie);
  assert.equal(r.status, 502);
  assert.equal(r.body.code, 'upstream');
  assert.equal(env.DB.count('app_links'), 0);
});

test('links only an active app subscription; then Oregon is unlocked everywhere', async () => {
  const { user, cookie } = await newUser();
  // Never subscribed / expired / entitlement that maps to no state → no link.
  let r = await link(cookie);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'not_active');
  customers[APP_ID] = appPro(PAST);
  assert.equal((await link(cookie)).body.code, 'not_active');
  customers[APP_ID] = { entitlements: { something_else: { expires_date: FUTURE } } };
  assert.equal((await link(cookie)).body.code, 'not_active');
  assert.equal(env.DB.count('app_links'), 0);

  customers[APP_ID] = appPro();
  r = await link(cookie);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.ok, true);
  assert.equal(r.body.moved, false);
  assert.equal(r.body.access.states.oregon, 'included');
  assert.equal(r.body.access.states.idaho, 'locked');
  assert.equal(r.body.link.state, 'oregon');
  assert.equal(r.body.link.appName, 'OR HuntPlan');
  assert.equal(r.body.link.platform, 'ios');
  assert.equal(r.body.link.store, 'App Store');
  assert.equal(r.body.link.active, true);
  assert.equal(r.body.link.plan, 'orhuntplan_pro_yearly');
  assert.equal(r.body.link.idEnding, 'b2c3d4');
  assert.match(r.body.link.ref, /^[0-9a-f]{16}$/);
  assert.ok(!JSON.stringify(r.body).includes(APP_ID), 'the full app ID is never sent back');
  const [row] = rows();
  assert.equal(row.user_id, user.id);
  assert.equal(row.active, 1);

  // Every entitlement check sees the union.
  assert.equal((await access(cookie)).states.oregon, 'included');
  const meR = await call(me, 'GET', '/api/me', { cookie });
  assert.equal(meR.body.access.states.oregon, 'included');
  assert.equal(meR.body.access.plan, 'orhuntplan_pro_yearly');
  assert.equal(meR.body.appLinks.length, 1);
  assert.equal(meR.body.appLinks[0].ref, r.body.link.ref);
  const list = await call(linkApp, 'GET', '/api/link-app', { cookie });
  assert.deepEqual(list.body.links.map((l) => l.ref), [r.body.link.ref]);
  assert.ok(!JSON.stringify(list.body).includes(APP_ID));

  const hunt = { id: 'oregon-2025-FIXTURE1', huntKey: 'oregon-FIXTURE1', state: 'oregon', year: 2025, huntCode: 'FIXTURE1', name: 'Fixture', tags: 10, applicants: { total: 5 } };
  env.ASSETS = makeAssets({ '/_data/oregon/2025/index.json': { state: 'oregon', year: 2025, status: 'verified', count: 1, hunts: [hunt] } });
  const h = await call(hunts, 'GET', '/api/hunts?state=oregon&year=2025', { cookie });
  assert.equal(h.body.paid, true);
  assert.deepEqual(h.body.hunts[0].applicants, { total: 5 });

  // Same account again → 200, kept, linked_at unchanged.
  r = await link(cookie);
  assert.equal(r.status, 200);
  assert.equal(r.body.alreadyLinked, true);
  assert.equal(rows()[0].linked_at, row.linked_at);
});

test('the link is kept when the app subscription lapses, so a renewal unlocks again', async () => {
  const { cookie } = await newUser();
  customers[APP_ID] = appPro();
  assert.equal((await link(cookie)).status, 201);
  customers[APP_ID] = appPro(PAST);
  let a = await access(cookie);
  assert.equal(a.states.oregon, 'locked');
  assert.equal(rows().length, 1, 'link kept');
  assert.equal(rows()[0].active, 0);
  let list = (await call(linkApp, 'GET', '/api/link-app', { cookie })).body.links;
  assert.equal(list[0].active, false);
  // Re-linking a lapsed ID says so and keeps the link.
  assert.equal((await link(cookie)).body.code, 'not_active');
  assert.equal(rows().length, 1);

  customers[APP_ID] = appPro(FUTURE, 'play_store', 'orhuntplan_pro_monthly');
  a = await access(cookie);
  assert.equal(a.states.oregon, 'included');
  assert.equal(a.plan, 'orhuntplan_pro_monthly');
  list = (await call(linkApp, 'GET', '/api/link-app', { cookie })).body.links;
  assert.equal(list[0].active, true);
  assert.equal(list[0].platform, 'android');

  // The account's own web subscription and the app purchase add up.
  const { user } = (await call(me, 'GET', '/api/me', { cookie })).body;
  customers[user.id] = { entitlements: { state_idaho: { expires_date: FUTURE, product_identifier: 'huntplan_idaho' } } };
  a = await access(cookie);
  assert.equal(a.states.oregon, 'included');
  assert.equal(a.states.idaho, 'included');

  // RevenueCat down → cached union is used, nothing is taken away.
  customers = 'down';
  a = await access(cookie);
  assert.equal(a.states.oregon, 'included');
});

test('linking the same app ID from another account moves it; the first account loses access at once', async () => {
  const first = await newUser('first@example.com');
  const second = await newUser('second@example.com');
  customers[APP_ID] = appPro();
  assert.equal((await link(first.cookie)).status, 201);
  assert.equal((await access(first.cookie)).states.oregon, 'included');
  // Warm the first account's cache (not fresh) so the move must clear it.
  await call(entitlementsApi, 'GET', '/api/entitlements', { cookie: first.cookie });

  const r = await link(second.cookie);
  assert.equal(r.status, 201);
  assert.equal(r.body.moved, true);
  assert.ok(!JSON.stringify(r.body).includes('first@example.com'), 'never names the other account');
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].user_id, second.user.id);
  const a1 = await call(entitlementsApi, 'GET', '/api/entitlements', { cookie: first.cookie });
  assert.equal(a1.body.states.oregon, 'locked', 'cache of the old account cleared');
  assert.equal((await call(linkApp, 'GET', '/api/link-app', { cookie: first.cookie })).body.links.length, 0);
  assert.equal((await access(second.cookie)).states.oregon, 'included');
});

test('DELETE /api/link-app unlinks only your own link and relocks at once', async () => {
  const a = await newUser('a@example.com');
  const b = await newUser('b@example.com');
  customers[APP_ID] = appPro();
  const r = await link(a.cookie);
  const ref = r.body.link.ref;
  assert.equal(ref, await appLinkRef(APP_ID));

  let d = await call(linkApp, 'DELETE', '/api/link-app', { cookie: b.cookie, body: { ref } });
  assert.equal(d.status, 404, "another account's ref is not found");
  d = await call(linkApp, 'DELETE', '/api/link-app', { cookie: a.cookie, body: { ref: 'nope' } });
  assert.equal(d.status, 400);
  d = await call(linkApp, 'DELETE', `/api/link-app?ref=${ref}`, { cookie: a.cookie, origin: 'https://evil.example' });
  assert.equal(d.status, 403);
  d = await call(linkApp, 'DELETE', '/api/link-app', { cookie: null, body: { ref } });
  assert.equal(d.status, 401);
  assert.equal(rows().length, 1);

  customers = 'down'; // even with RevenueCat down the unlinked purchase must not stay unlocked
  d = await call(linkApp, 'DELETE', `/api/link-app?ref=${ref}`, { cookie: a.cookie });
  assert.equal(d.status, 200);
  assert.equal(d.body.access.states.oregon, 'locked');
  assert.equal(rows().length, 0);
  customers = {};
  assert.equal((await call(entitlementsApi, 'GET', '/api/entitlements', { cookie: a.cookie })).body.states.oregon, 'locked');
});

test(`at most ${MAX_LINKS} app purchases per account; rate-limited`, async () => {
  const { user, cookie } = await newUser();
  for (let i = 0; i < MAX_LINKS; i++) {
    env.DB.db.prepare('INSERT INTO app_links (rc_app_user_id, user_id, linked_at, last_checked_at) VALUES (?, ?, ?, ?)').run(`$RCAnonymousID:${hex(100 + i)}`, user.id, i, i);
  }
  const extra = `$RCAnonymousID:${hex(999)}`;
  customers[extra] = appPro();
  const r = await link(cookie, extra);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'too_many');
  // Re-checking one that is already linked is still allowed.
  customers[`$RCAnonymousID:${hex(100)}`] = appPro();
  assert.equal((await link(cookie, `$RCAnonymousID:${hex(100)}`)).status, 200);

  // Per-account limit: 10 an hour (2 used above), across IPs.
  let r2;
  for (let i = 0; i < 9; i++) r2 = await link(cookie, extra, 'OR', { ip: `198.51.100.${i}` });
  assert.equal(r2.status, 429);
  assert.equal(r2.body.code, 'rate_limited');
  assert.ok(Number(r2.headers.get('retry-after')) > 0);

  // Per-IP limit: 30 an hour across accounts.
  let last;
  for (let i = 0; i < 31; i++) {
    const u = await call(signup, 'POST', '/api/auth/signup', { body: { email: `ip${i}@example.com`, password: 'correct horse battery' }, ip: `192.0.2.${i}` });
    last = await link(u.cookie, `$RCAnonymousID:${hex(5000 + i)}`, 'OR', { ip: '203.0.113.99' });
  }
  assert.equal(last.status, 429);
});

test('webhook: events for a linked app customer refresh the account it is linked to', async () => {
  env.REVENUECAT_WEBHOOK_AUTH = 'Bearer whsec';
  const { user, cookie } = await newUser();
  customers[APP_ID] = appPro();
  await link(cookie);
  await call(entitlementsApi, 'GET', '/api/entitlements', { cookie }); // cache: included

  customers[APP_ID] = appPro(PAST); // EXPIRATION
  const hook = (event) => call(webhook, 'POST', '/api/revenuecat/webhook', { body: { event }, origin: null, headers: { authorization: 'Bearer whsec' } });
  let r = await hook({ type: 'EXPIRATION', app_user_id: APP_ID, original_app_user_id: APP_ID, entitlement_ids: ['pro'] });
  assert.equal(r.status, 200);
  assert.equal(r.body.updated, 1);
  const cached = JSON.parse(env.DB.db.prepare('SELECT entitlements FROM entitlement_cache WHERE user_id = ?').get(user.id).entitlements);
  assert.equal(cached.pro.expiresDate, PAST, 'payload not trusted; RevenueCat re-read');
  assert.equal((await call(entitlementsApi, 'GET', '/api/entitlements', { cookie })).body.states.oregon, 'locked');

  customers[APP_ID] = appPro(); // RENEWAL
  r = await hook({ type: 'RENEWAL', app_user_id: APP_ID });
  assert.equal(r.body.updated, 1);
  assert.equal((await call(entitlementsApi, 'GET', '/api/entitlements', { cookie })).body.states.oregon, 'included');

  // An app customer nobody linked → nothing to update, and RevenueCat isn't asked.
  const before = fetchCalls.length;
  r = await hook({ type: 'RENEWAL', app_user_id: APP_ID_2 });
  assert.equal(r.body.updated, 0);
  assert.equal(fetchCalls.length, before);

  // RevenueCat down during a webhook → cache dropped, 502 so RevenueCat retries.
  customers = 'down';
  r = await hook({ type: 'RENEWAL', app_user_id: APP_ID });
  assert.equal(r.status, 502);
  assert.equal(env.DB.count('entitlement_cache', 'user_id = ?', user.id), 0);
});

test('webhook TRANSFER (Restore Purchases after a reinstall) moves the website unlock to the new app ID', async () => {
  env.REVENUECAT_WEBHOOK_AUTH = 'Bearer whsec';
  const { user, cookie } = await newUser();
  const other = await newUser('other@example.com');
  customers[APP_ID] = appPro();
  await link(cookie);
  const OTHERS = `$RCAnonymousID:${hex(77)}`;
  customers[OTHERS] = appPro();
  await link(other.cookie, OTHERS);

  // The purchase moves from APP_ID to the new install's ID.
  customers[APP_ID] = {};
  customers[APP_ID_2] = appPro();
  const r = await call(webhook, 'POST', '/api/revenuecat/webhook', {
    body: { event: { type: 'TRANSFER', transferred_from: [APP_ID], transferred_to: [APP_ID_2, OTHERS, user.id] } },
    origin: null,
    headers: { authorization: 'Bearer whsec' },
  });
  assert.equal(r.status, 200);
  const mine = env.DB.db.prepare('SELECT rc_app_user_id, active, state FROM app_links WHERE user_id = ? ORDER BY rc_app_user_id').all(user.id);
  assert.deepEqual(mine.map((x) => x.rc_app_user_id).sort(), [APP_ID, APP_ID_2].sort(), 'only anonymous IDs no one has linked are added');
  assert.equal(mine.find((x) => x.rc_app_user_id === APP_ID_2).active, 1);
  assert.equal(mine.find((x) => x.rc_app_user_id === APP_ID_2).state, 'oregon');
  assert.equal(mine.find((x) => x.rc_app_user_id === APP_ID).active, 0);
  assert.equal(env.DB.db.prepare('SELECT user_id FROM app_links WHERE rc_app_user_id = ?').get(OTHERS).user_id, other.user.id, 'another account keeps its link');
  assert.equal((await call(entitlementsApi, 'GET', '/api/entitlements', { cookie })).body.states.oregon, 'included');
});

test("account deletion removes links and never deletes the app's RevenueCat customer", async () => {
  const { user, cookie } = await newUser();
  customers[APP_ID] = appPro();
  await link(cookie);
  assert.equal(env.DB.count('app_links', 'user_id = ?', user.id), 1);
  const r = await call(accountDelete, 'POST', '/api/account/delete', { cookie, body: { confirm: 'DELETE' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.revenuecat, 'deleted');
  assert.equal(env.DB.count('app_links'), 0);
  const deletes = fetchCalls.filter((c) => c.init.method === 'DELETE');
  assert.deepEqual(deletes.map((c) => c.url), [`${RC}${user.id}`], 'only the website customer is deleted');
  assert.equal(await deleteSubscriber(env, APP_ID), 'skipped');
  assert.equal(fetchCalls.filter((c) => c.init.method === 'DELETE').length, 1);

  // The app ID is free to link to a new account afterwards.
  const again = await newUser('new@example.com');
  assert.equal((await link(again.cookie)).status, 201);
});
