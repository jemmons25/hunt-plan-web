// /api/party-plan and /api/shared-plan (functions/api/, migrations/0007_party_plans.sql): only the account's own plan, no
// save over a newer one, and a link that shows only what docs/PARTY-PLAN.md says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as planApi from '../functions/api/party-plan.js';
import * as sharedApi from '../functions/api/shared-plan.js';
import * as accountDelete from '../functions/api/account/delete.js';
import { LIMITS, cleanPlan, planStart, sharedPlan, withResult } from '../public/js/party-plan-core.js';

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

async function call(env, mod, method, path, { body, cookie, rawBody, ip = '203.0.113.11' } = {}) {
  const h = new Headers({ origin: ORIGIN, 'cf-connecting-ip': ip });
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

const YEAR = new Date().getFullYear();
const hunt = (slug, x = {}) => ({ key: `${slug}:elk:1`, slug, group: 'Elk', code: '1', name: 'Bull elk', way: 'random', href: `/${slug}/hunts/1/`, animal: 'Bull', units: '1', weapon: 'Rifle', total: 812.5, ...x });
const member = (x = {}) => ({ on: true, together: true, hunt: null, locked: false, buy: [], cost: 812.5, ...x });
const makePlan = (x = {}) => ({
  version: 1, name: 'Elk camp', seed: 7,
  set: { every: 1, apart: 'own', states: ['idaho', 'wyoming'], species: ['Elk'], budget: 43210, bag: '' },
  people: [{ id: 'hunter-secret-a', name: 'Ana Example', home: 'oregon', begin: null }, { id: 'hunter-secret-b', name: 'Ben Example', home: 'utah', begin: null }],
  passed: ['passed:secret'],
  rows: [YEAR - 2, YEAR + 2].map((year) => ({ year, hunt: hunt('idaho'), locked: false, off: false, each: { 'hunter-secret-a': member(), 'hunter-secret-b': member({ together: false, hunt: hunt('wyoming'), buy: [{ slug: 'wyoming', group: 'Elk', label: 'Elk point' }] }) } })),
  log: [{ year: YEAR - 2, who: 'hunter-secret-a', key: 'log:secret', result: 'drew', harvested: true, at: `${YEAR - 2}-06-01` }],
  ...x,
});

async function setup(t) {
  t.after(quiet());
  const env = { DB: new FakeD1(), SITE_URL: ORIGIN, SESSION_SECRET: 'test-secret' };
  const user = async (email) => (await call(env, signup, 'POST', '/api/auth/signup', { body: { email, password: 'correct horse battery' } })).cookie;
  const on = (cookie) => ({
    cookie,
    get: () => call(env, planApi, 'GET', '/api/party-plan', { cookie }),
    put: (plan, rev) => call(env, planApi, 'PUT', '/api/party-plan', { cookie, body: { plan, rev } }),
    raw: (rawBody) => call(env, planApi, 'PUT', '/api/party-plan', { cookie, rawBody }),
    del: () => call(env, planApi, 'DELETE', '/api/party-plan', { cookie }),
    share: (share) => call(env, planApi, 'POST', '/api/party-plan', { cookie, body: { share } }),
  });
  const open = (token, ip) => call(env, sharedApi, 'POST', '/api/shared-plan', { body: { token }, ip });
  return { env, on, open, a: on(await user('a@example.com')), b: on(await user('b@example.com')) };
}

test('signed in only, and each account has its own plan', async (t) => {
  const { on, a, b } = await setup(t);
  const out = on(undefined);
  for (const r of [out.get(), out.put(makePlan(), 0), out.del(), out.share(true)]) assert.equal((await r).status, 401);
  assert.deepEqual((await a.get()).body, { plan: null, rev: 0, shared: false, mark: null });
  const saved = await a.put(makePlan(), 0);
  assert.equal(saved.status, 200);
  assert.deepEqual(Object.keys(saved.body), ['rev']);
  assert.deepEqual((await a.get()).body, { plan: cleanPlan(makePlan()), rev: saved.body.rev, shared: false, mark: null });
  assert.deepEqual((await b.get()).body, { plan: null, rev: 0, shared: false, mark: null });
  assert.equal((await b.put(makePlan({ name: 'B' }), saved.body.rev)).status, 409, 'another account’s rev is no use');
  assert.equal((await b.del()).status, 200);
  assert.equal((await b.share(true)).status, 404);
  assert.equal((await a.get()).body.plan.name, 'Elk camp');
});

test('an older copy never overwrites a newer one', async (t) => {
  const { a } = await setup(t);
  const { rev } = (await a.put(makePlan(), 0)).body;
  const second = (await a.put(makePlan({ name: 'Second' }), rev)).body.rev;
  assert.ok(second > rev);
  for (const old of [0, rev, second + 1]) {
    const r = await a.put(makePlan({ name: 'Old' }), old);
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'changed_elsewhere');
    assert.ok(r.body.error);
    assert.deepEqual([r.body.plan, r.body.rev], [cleanPlan(makePlan({ name: 'Second' })), second]);
  }
  const both = await Promise.all(['X', 'Y'].map((name) => a.put(makePlan({ name }), second)));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
});

test('two first saves at once: one is kept, the other gets it back', async (t) => {
  const { env, a } = await setup(t);
  const names = ['X', 'Y'];
  const both = await Promise.all(names.map((name) => a.put(makePlan({ name }), 0)));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const won = both.findIndex((r) => r.status === 200);
  assert.equal(both[1 - won].body.plan.name, names[won]);
  assert.equal(both[1 - won].body.rev, both[won].body.rev);
  assert.equal(env.DB.count('party_plans'), 1);
});

test('a page still holding a deleted plan can’t save over the next one', async (t) => {
  const { a } = await setup(t);
  const { rev } = (await a.put(makePlan(), 0)).body;
  assert.equal((await a.del()).status, 200);
  const gone = await a.put(makePlan(), rev);
  assert.deepEqual([gone.status, gone.body.plan, gone.body.rev], [409, null, 0]);
  await new Promise((r) => setTimeout(r, 5));
  await a.put(makePlan({ name: 'New' }), 0);
  assert.equal((await a.put(makePlan({ name: 'Old' }), rev)).status, 409);
  assert.equal((await a.get()).body.plan.name, 'New');
});

test('bad plans, bad revs and plans that are too large are refused and change nothing', async (t) => {
  const { a } = await setup(t);
  const { rev } = (await a.put(makePlan(), 0)).body;
  const row = makePlan().rows[1];
  const wrong = [undefined, null, 'x', [], makePlan({ version: 2 }), makePlan({ odds: 50 }), makePlan({ people: [] }), makePlan({ people: [null] }), makePlan({ rows: [row, row] }),
    makePlan({ rows: [{ ...row, each: { stranger: member() } }] }), makePlan({ rows: [{ ...row, hunt: hunt('texas') }] }), makePlan({ rows: [{ ...row, hunt: hunt('idaho', { href: 'https://example.com/' }) }] }), makePlan({ rows: [{ ...row, hunt: hunt('idaho', { href: '//example.com/' }) }] })];
  for (const w of wrong) {
    const r = await a.put(w, rev);
    assert.deepEqual([r.status, r.body.code], [400, 'invalid_plan'], JSON.stringify(w)?.slice(0, 80));
  }
  for (const r of [undefined, null, -1, 1.5, String(rev)]) assert.equal((await a.put(makePlan(), r)).status, 400);
  assert.equal((await a.raw('{')).status, 400);
  assert.equal((await a.raw(JSON.stringify({ plan: makePlan(), rev, pad: 'x'.repeat(LIMITS.bytes) }))).status, 413);
  // Under the cap as sent, over it once cleanPlan() has filled in what was left out.
  const people = Array.from({ length: LIMITS.people }, (_, i) => ({ id: `p${i}`, name: 'P' }));
  const sparse = { version: 1, name: '', seed: 0, set: { every: 1 }, people, rows: Array.from({ length: LIMITS.rows }, (_, i) => ({ year: 2030 + i, each: Object.fromEntries(people.map((p) => [p.id, { hunt: { key: 'k', slug: 'utah', group: 'Elk', way: 'open' } }])) })) };
  assert.ok(JSON.stringify({ plan: sparse, rev }).length < LIMITS.bytes && JSON.stringify(cleanPlan(sparse)).length > LIMITS.bytes);
  assert.equal((await a.put(sparse, rev)).status, 413);
  assert.deepEqual((await a.get()).body, { plan: cleanPlan(makePlan()), rev, shared: false, mark: null });
});

test('the share link: on, current plan, replaced, off', async (t) => {
  const { env, a, open } = await setup(t);
  assert.deepEqual([(await a.share(true)).status, (await a.share('yes')).status], [404, 400]);
  const { rev } = (await a.put(makePlan(), 0)).body;
  const { token } = (await a.share(true)).body;
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  const row = env.DB.db.prepare('SELECT * FROM party_plans').get();
  assert.equal(row.share_hash, createHash('sha256').update(token).digest('hex'));
  assert.ok(!JSON.stringify(row).includes(token), 'the token itself is not stored');
  assert.equal((await a.get()).body.shared, true);

  const seen = await open(token);
  assert.equal(seen.status, 200);
  assert.equal(seen.headers.get('cache-control'), 'no-store');
  assert.deepEqual(seen.body, { plan: sharedPlan(cleanPlan(makePlan()), YEAR) });
  assert.deepEqual(seen.body.plan.rows.map((r) => r.year), [YEAR + 2], 'years gone by are not shown');
  assert.deepEqual(seen.body.plan.people, [{ id: 'p1', name: 'Ana' }, { id: 'p2', name: 'Ben' }]);
  assert.doesNotMatch(JSON.stringify(seen.body), /secret|43210|oregon|utah|Example|budget|home|"log"|"passed"|"set"/);

  assert.equal((await a.put(makePlan({ name: 'Changed' }), rev)).status, 200);
  assert.equal((await open(token)).body.plan.name, 'Changed', 'the plan as saved now, on the same link');

  const next = (await a.share(true)).body.token;
  assert.notEqual(next, token);
  assert.equal((await open(token)).status, 404);
  assert.equal((await open(next)).status, 200);
  assert.deepEqual((await a.share(false)).body, { shared: false });
  assert.equal((await open(next)).status, 404);
  assert.equal((await a.get()).body.shared, false);
  for (const bad of [undefined, null, '', 5, 'x', 'A'.repeat(43), row.share_hash]) assert.equal((await open(bad)).status, 404);

  const last = (await a.share(true)).body.token;
  await a.del();
  assert.equal((await open(last)).status, 404);
});

test('opening links is limited per address', async (t) => {
  const { open } = await setup(t);
  let last;
  for (let i = 0; i < 125 && last !== 429; i++) last = (await open('A'.repeat(43), '192.0.2.1')).status;
  assert.equal(last, 429);
  assert.equal((await open('A'.repeat(43), '192.0.2.2')).status, 404);
});

test('deleting the account deletes its plan and link, and nobody else’s', async (t) => {
  const { env, a, b, open } = await setup(t);
  await a.put(makePlan(), 0);
  await b.put(makePlan({ name: 'B' }), 0);
  const { token } = (await a.share(true)).body;
  assert.ok(accountDelete.deleteUserStatements(env.DB, 'x', 'x').some((s) => /DELETE FROM party_plans/.test(s.sql)));
  assert.equal((await call(env, accountDelete, 'POST', '/api/account/delete', { cookie: a.cookie, body: { confirm: 'DELETE' } })).status, 200);
  assert.equal(env.DB.count('party_plans'), 1);
  assert.equal((await open(token)).status, 404);
  assert.equal((await b.get()).body.plan.name, 'B');
});

test('a delete that names an older copy is refused; the page is told whether its link still works', async (t) => {
  const { env, a } = await setup(t);
  const del = (rev) => call(env, planApi, 'DELETE', '/api/party-plan', { cookie: a.cookie, body: { rev } });
  const one = (await a.put(makePlan(), 0)).body.rev;
  const two = (await a.put(makePlan({ name: 'Newer' }), one)).body.rev;
  const { token } = (await a.share(true)).body;
  const { mark } = (await a.get()).body;
  assert.equal(mark, createHash('sha256').update(token).digest('hex').slice(0, 16));
  const no = await del(one);
  assert.equal(no.status, 409);
  assert.equal(no.body.code, 'changed_elsewhere');
  assert.equal((await a.get()).body.plan.name, 'Newer');
  assert.equal((await del(two)).status, 200);
  assert.equal((await a.get()).body.plan, null);
});

test('a plan starts at the next year once everyone hunting that year has a result', () => {
  let p = cleanPlan(makePlan());
  const r = p.rows.find((x) => p.people.some((q) => x.each[q.id] && x.each[q.id].on));
  const on = p.people.filter((q) => r.each[q.id] && r.each[q.id].on);
  p = { ...p, log: [] };
  for (const q of on) { assert.equal(planStart(p, r.year), r.year); p = withResult(p, { year: r.year, who: q.id, key: '', result: 'not', at: `${r.year}-06-01` }); }
  assert.equal(planStart(p, r.year), r.year + 1);
  assert.equal(planStart(null, 2027), 2027);
});
