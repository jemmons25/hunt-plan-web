// GET/PUT /api/party (functions/api/party.js, migrations/0006_party_prefs.sql): only for the signed-in account, strictly
// checked, and gone when the account is deleted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as partyApi from '../functions/api/party.js';
import * as accountDelete from '../functions/api/account/delete.js';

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

const PARTY = { version: 1, states: { idaho: { members: ['h-1', 'h-2'], on: true, units: [{ layer: 'units', unit: '39', who: ['h-1'] }] } }, hunts: { 'w:utah:db1': ['h-2'], 'idaho-2026-1001': [] } };
const newUser = (env, email) => call(env, signup, 'POST', '/api/auth/signup', { body: { email, password: 'correct horse battery' } });

test('the party record: signed in only, per account, checked, and deleted with the account', async () => {
  const restore = quiet();
  const env = { DB: new FakeD1(), SITE_URL: ORIGIN, SESSION_SECRET: 'test-secret' };
  const put = (cookie, party) => call(env, partyApi, 'PUT', '/api/party', { cookie, body: { party } });
  try {
    assert.equal((await call(env, partyApi, 'GET', '/api/party')).status, 401);
    assert.equal((await put(undefined, PARTY)).status, 401);
    const a = await newUser(env, 'a@example.com');
    const b = await newUser(env, 'b@example.com');
    assert.equal((await call(env, partyApi, 'GET', '/api/party', { cookie: a.cookie })).body.party, null);
    const saved = await put(a.cookie, PARTY);
    assert.equal(saved.status, 200);
    assert.deepEqual((await call(env, partyApi, 'GET', '/api/party', { cookie: a.cookie })).body.party, PARTY);
    assert.equal((await call(env, partyApi, 'GET', '/api/party', { cookie: b.cookie })).body.party, null);

    const st = (x) => ({ ...PARTY, states: { idaho: { ...PARTY.states.idaho, ...x } } });
    const wrong = [null, 'x', { ...PARTY, version: 2 }, { ...PARTY, more: 1 }, { ...PARTY, states: { texas: PARTY.states.idaho } }, st({ on: 'yes' }), st({ members: ['<b>'] }), st({ members: Array.from({ length: 13 }, (_, i) => `h${i}`) }),
      st({ units: [{ layer: '../x', unit: '1', who: [] }] }), st({ units: [{ layer: 'units', unit: 'a\nb', who: [] }] }), st({ units: Array.from({ length: 61 }, (_, i) => ({ layer: 'units', unit: String(i), who: [] })) }), { ...PARTY, hunts: { 'a b': [] } }];
    for (const w of wrong) assert.equal((await put(a.cookie, w)).status, 400, JSON.stringify(w).slice(0, 80));
    assert.deepEqual((await call(env, partyApi, 'GET', '/api/party', { cookie: a.cookie })).body.party, PARTY, 'a refused record changes nothing');

    assert.equal((await call(env, accountDelete, 'POST', '/api/account/delete', { cookie: a.cookie, body: { confirm: 'DELETE' } })).status, 200);
    assert.equal(env.DB.count('party_prefs'), 0);
  } finally { restore(); }
});
