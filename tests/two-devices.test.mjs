// Two devices (or tabs) on one account: the version check of PUT /api/profile { western } and PUT /api/party, and the three
// browser stores that use it (my-hunter.js, finder-hunter.js, people-ui.js openParty) against the real endpoints.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as profileApi from '../functions/api/profile.js';
import * as partyApi from '../functions/api/party.js';
import * as meApi from '../functions/api/me.js';
import { createStore } from '../public/js/my-hunter.js';
import { createHunterStore } from '../public/js/finder-hunter.js';
import { openParty } from '../public/js/people-ui.js';
import { withHuntWho, withState, withUnit, withoutPerson } from '../public/js/people.js';
import { UNSENT_PROFILE, merge3, mergeProfile } from '../public/js/two-devices.js';
import { clearMe } from '../public/js/lib.js';
import { addHunter, createProfile } from '../engine/western/profile.js';

class Stmt {
  constructor(db, sql, args = []) { Object.assign(this, { db, sql, args }); }
  bind(...args) { assert.ok(!args.includes(undefined), 'D1 takes no undefined'); return new Stmt(this.db, this.sql, args); }
  _run() {
    const s = this.db.prepare(this.sql);
    if (/\breturning\b/i.test(this.sql) || /^\s*select/i.test(this.sql)) { const rows = s.all(...this.args).map((r) => ({ ...r })); return { results: rows, meta: { changes: rows.length } }; }
    return { results: [], meta: { changes: Number(s.run(...this.args).changes) } };
  }
  async first() { return this._run().results[0] ?? null; }
  async all() { return this._run(); }
  async run() { return this._run(); }
}
class D1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys = ON;');
    for (const f of readdirSync(new URL('../migrations/', import.meta.url)).filter((n) => n.endsWith('.sql')).sort()) this.db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  }
  prepare(sql) { return new Stmt(this.db, sql); }
  async batch(list) { this.db.exec('BEGIN'); try { const out = list.map((s) => s._run()); this.db.exec('COMMIT'); return out; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
}
const ORIGIN = 'https://hunt-plan.pages.dev';
const MODS = { '/api/profile': profileApi, '/api/party': partyApi, '/api/me': meApi, '/api/auth/signup': signup };

/** One account; `request` is its server. `before.put` runs just before a PUT is handled (another device getting in first). */
async function account() {
  const env = { DB: new D1(), SITE_URL: ORIGIN, SESSION_SECRET: 'test-secret' };
  const before = { put: null };
  const puts = [];
  let cookie = null;
  async function request(path, init = {}) {
    const method = init.method || 'GET';
    if (method === 'PUT') { puts.push({ body: JSON.parse(init.body), keepalive: !!init.keepalive }); if (before.put) await before.put(); }
    const headers = new Headers({ origin: ORIGIN, 'cf-connecting-ip': '203.0.113.11', 'content-type': 'application/json' });
    if (cookie) headers.set('cookie', cookie);
    const context = { request: new Request(ORIGIN + path, { method, headers, body: init.body }), env, params: {}, data: {}, waitUntil() {}, next: () => MODS[path].onRequest(context) };
    return middleware.onRequest(context);
  }
  const res = await request('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: 'a@example.com', password: 'correct horse battery' }) });
  cookie = res.headers.get('set-cookie').split(';')[0];
  const json = async (path, method = 'GET', body) => { const r = await request(path, { method, body: body && JSON.stringify(body) }); return { ok: r.ok, status: r.status, data: await r.json() }; };
  return { env, request, json, before, puts, western: async () => (await json('/api/profile')).data.western, party: async () => (await json('/api/party')).data.party };
}

const person = (id, name, points = {}) => ({ id, name, home_state: 'OR', weapons: ['rifle'], points });
const blank = () => { const p = createProfile(); addHunter(p, { name: 'Me', home_state: null, weapons: ['rifle'] }); return p; };
const two = () => ({ ...createProfile(), hunters: [person('ana', 'Ana', { AZ: { 'AZ-BONUS': { elk: 1 } } }), person('ben', 'Ben', { UT: { 'UT-BONUS-LE-ELK': { elk: 4 } } })] });
const storage = (init = {}) => { const m = { ...init }; return { m, getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; };
const point = (st, system, species, value) => ({ point: { st, system, species, value } });

/** Runs `fn` as a page whose browser storage is `ls`. */
async function as(ls, fn) { const was = globalThis.localStorage; globalThis.localStorage = ls; try { return await fn(); } finally { globalThis.localStorage = was; } }
async function myPoints(a, ls = storage()) {
  const store = createStore({ get: ls.getItem, set: (k, v) => { ls.setItem(k, v); return true; }, blank, account: {
    load: async () => { const r = await a.json('/api/profile'); return { ok: r.ok, western: r.data.western, version: r.data.westernUpdatedAt }; },
    save: (western, leaving, baseVersion) => a.json('/api/profile', 'PUT', { western, baseVersion }),
  } });
  const r = await store.connect();
  return { ls, r, store, change: (c, who = 'ana') => as(storage({ hp_person: who }), async () => store.change(c)), send: () => as(ls, () => store.flush()) };
}
const quiet = async (fn) => { const saved = [console.log, console.error, console.warn]; console.log = console.error = console.warn = () => {}; try { await fn(); } finally { [console.log, console.error, console.warn] = saved; } };
const check = (name, fn) => test(name, () => quiet(fn));

check('the server: an old version changes nothing and gets the newer record; versions only go forward; old clients still work', async () => {
  const a = await account();
  const realNow = Date.now;
  for (const [path, key, ver, rec] of [['/api/profile', 'western', 'westernUpdatedAt', (n) => ({ ...two(), preferences: { ...createProfile().preferences, budget_per_year: n } })], ['/api/party', 'party', 'updatedAt', (n) => ({ version: 1, states: {}, hunts: { [`h${n}`]: ['ana'] } })]]) {
    const put = (n, more = {}) => a.json(path, 'PUT', { [key]: rec(n), ...more });
    assert.equal((await a.json(path)).data[ver], null);
    const t = realNow();
    Date.now = () => t; // every save in one millisecond
    try {
      const v1 = (await put(1, { baseVersion: null })).data[ver];
      assert.ok(v1);
      assert.equal((await put(9, { baseVersion: null })).status, 409, 'another device made one first');
      const v2 = (await put(2, { baseVersion: v1 })).data[ver];
      const v3 = (await put(3)).data[ver];
      assert.ok(v1 < v2 && v2 < v3, `${v1} ${v2} ${v3}`);
      const old = await put(4, { baseVersion: v2 });
      assert.equal(old.status, 409);
      assert.equal(old.data.code, 'changed_elsewhere');
      assert.ok(old.data.error);
      const now = (await a.json(path)).data;
      assert.deepEqual([old.data[key], old.data[ver]], [now[key], now[ver]]);
      assert.equal(now[ver], v3);
      assert.match(JSON.stringify(now[key]), /"h3"|"budget_per_year":3/);
      const both = await Promise.all([put(5, { baseVersion: v3 }), put(6, { baseVersion: v3 })]);
      assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], 'of two at once exactly one is taken');
      for (const bad of ['x', 5, '2026-01-01', {}]) assert.equal((await put(7, { baseVersion: bad })).status, 400);
    } finally { Date.now = realNow; }
  }
  const v = (await a.json('/api/profile')).data.westernUpdatedAt;
  assert.equal((await a.json('/api/profile', 'PUT', { western: two(), baseVersion: v, profiles: [] })).status, 400);
  assert.equal((await a.json('/api/profile', 'PUT', { western: null, baseVersion: '2020-01-01T00:00:00.000Z' })).status, 409);
  assert.equal((await a.json('/api/profile', 'PUT', { western: null, baseVersion: v })).data.western, null);
  assert.equal(await a.western(), null);
});

check('My Points: two devices, different people, different states and the same box', async () => {
  const a = await account();
  await a.json('/api/profile', 'PUT', { western: two() });
  const [one, other] = [await myPoints(a), await myPoints(a)];
  await one.change(point('AZ', 'AZ-BONUS', 'elk', 7));
  await one.send();
  await other.change(point('CA', 'CA-PREF', 'elk', 3));
  await other.change(point('UT', 'UT-BONUS-LE-ELK', 'elk', 5), 'ben');
  assert.equal((await other.send()).ok, true);
  let p = await a.western();
  assert.equal(p.hunters[0].points.AZ['AZ-BONUS'].elk, 7);
  assert.equal(p.hunters[0].points.CA['CA-PREF'].elk, 3);
  assert.equal(p.hunters[1].points.UT['UT-BONUS-LE-ELK'].elk, 5);
  assert.deepEqual(JSON.parse(other.ls.m.hp_western_profile).hunters[0].points, p.hunters[0].points, 'this browser has both too');
  // The same box: the one typed last. The first device is now the one behind.
  await one.change(point('CA', 'CA-PREF', 'elk', 9));
  await one.send();
  p = await a.western();
  assert.equal(p.hunters[0].points.CA['CA-PREF'].elk, 9);
  assert.equal(p.hunters[1].points.UT['UT-BONUS-LE-ELK'].elk, 5);
  // My Points sends the home state with the animals: one that was not changed must not undo the other device's.
  await other.change({ home: 'ID' });
  await other.send();
  await one.change({ home: 'OR', species: ['elk'] });
  await one.send();
  p = await a.western();
  assert.equal(p.hunters[0].home_state, 'ID');
  assert.deepEqual(p.preferences.species, ['elk']);
});

check('a person removed on one device while the other types their points', async () => {
  const a = await account();
  await a.json('/api/profile', 'PUT', { western: two() });
  const [one, other] = [await myPoints(a), await myPoints(a)];
  await one.change({ remove: 'ben' });
  await one.send();
  await other.change(point('UT', 'UT-BONUS-LE-ELK', 'elk', 5), 'ben');
  await other.send();
  let p = await a.western();
  assert.deepEqual(p.hunters.map((h) => h.id), ['ana', 'ben'], 'put back, so the count typed is not lost');
  assert.equal(p.hunters[1].points.UT['UT-BONUS-LE-ELK'].elk, 5);
  assert.equal('UT' in p.hunters[0].points, false, 'never written to someone else');
  // Typed and then removed on the same device: nothing of theirs lands on the person left.
  await one.change(point('AZ', 'AZ-BONUS', 'elk', 2));
  await one.send();
  await other.change(point('NV', 'NV-BG-BONUS', null, 8), 'ben');
  await other.change({ remove: 'ben' }, 'ben');
  await other.send();
  p = await a.western();
  assert.deepEqual(p.hunters.map((h) => [h.id, h.points]), [['ana', { AZ: { 'AZ-BONUS': { elk: 2 } } }]]);
});

check('beaten twice in a row: told, nothing lost, sent with the next save or on the next page', async () => {
  const a = await account();
  await a.json('/api/profile', 'PUT', { western: two() });
  const one = await myPoints(a);
  let n = 0;
  const beat = (times) => { n = 0; a.before.put = async () => { if (n >= times) return; n += 1; const hook = a.before.put; a.before.put = null; const p = await a.western(); p.hunters[1].points.WY = { 'WY-PREF-ELK': { elk: n } }; await a.json('/api/profile', 'PUT', { western: p }); a.before.put = hook; }; };
  beat(2);
  await one.change(point('AZ', 'AZ-BONUS', 'elk', 7));
  const r = await one.send();
  assert.equal(r.ok, false);
  assert.match(r.error || r.data.error, /another device/);
  assert.equal((await a.western()).hunters[0].points.AZ['AZ-BONUS'].elk, 1);
  assert.equal(one.store.choices().points.AZ['AZ-BONUS'].elk, 7);
  a.before.put = null;
  // A new page in the same browser, without the old one ever sending again.
  const page = await myPoints(a, one.ls);
  assert.equal(page.store.choices().points.AZ['AZ-BONUS'].elk, 7);
  await page.send();
  await new Promise((ok) => { setTimeout(ok, 20); });
  const p = await a.western();
  assert.equal(p.hunters[0].points.AZ['AZ-BONUS'].elk, 7);
  assert.equal(p.hunters[1].points.WY['WY-PREF-ELK'].elk, 2);
  assert.equal(page.ls.m[UNSENT_PROFILE], '', 'nothing left waiting');
  // Beaten once is sent again without a word.
  beat(1);
  await page.change(point('AZ', 'AZ-BONUS', 'elk', 8));
  assert.equal((await page.send()).ok, true);
  assert.equal((await a.western()).hunters[0].points.AZ['AZ-BONUS'].elk, 8);
});

check('two devices that both start an account’s first profile: the second one’s people are offered', async () => {
  const a = await account();
  const local = (id, name) => storage({ hp_western_profile: JSON.stringify({ ...createProfile(), hunters: [person(id, name)] }) });
  a.before.put = async () => { a.before.put = null; await myPoints(a, local('ana', 'Ana')); };
  const late = await myPoints(a, local('cy', 'Cy'));
  assert.deepEqual(late.r.others.map((h) => h.name), ['Cy']);
  assert.match(late.ls.m.hp_western_profile_backup, /Cy/);
  assert.deepEqual((await a.western()).hunters.map((h) => h.name), ['Ana']);
});

/** A page in node: fetch goes to the account, window and document only hear events. */
async function browser(a, fn) {
  const saved = ['fetch', 'window', 'document', 'addEventListener'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const heard = {};
  const on = (k, f) => { (heard[k] ||= []).push(f); };
  globalThis.fetch = (path, init) => a.request(path, init);
  globalThis.window = { addEventListener: on };
  globalThis.document = { addEventListener: on, visibilityState: 'visible' };
  globalThis.addEventListener = on;
  clearMe();
  const leave = async () => { for (const f of (heard.pagehide || []).splice(0)) f(); await new Promise((ok) => { setTimeout(ok, 60); }); };
  try { await fn(leave); } finally { for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } clearMe(); }
}

check('the Hunt Finder’s store: leaving the page sends the version, and another device’s points stay', async () => {
  const a = await account();
  await a.json('/api/profile', 'PUT', { western: two() });
  await browser(a, async (leave) => {
    await as(storage({ hp_person: 'ben' }), async () => {
      const store = createHunterStore();
      await store.account();
      const elsewhere = await myPoints(a);
      await elsewhere.store.change({ remove: 'ben' });
      await elsewhere.store.change(point('AZ', 'AZ-BONUS', 'elk', 7));
      await elsewhere.send();
      a.puts.length = 0;
      await store.save({ held: { 'UT~UT-BONUS-LE-ELK~elk': '6' } });
      await leave();
      assert.equal(a.puts.length, 2);
      assert.ok(a.puts.every((x) => x.keepalive && x.body.baseVersion));
      const p = await a.western();
      assert.equal(p.hunters[0].points.AZ['AZ-BONUS'].elk, 7);
      assert.equal('UT' in p.hunters[0].points, false);
      assert.equal(p.hunters.find((h) => h.id === 'ben').points.UT['UT-BONUS-LE-ELK'].elk, 6);
    });
  });
});

check('the party record: two devices, different states, the same hunt, and a person taken out', async () => {
  const a = await account();
  await browser(a, async (leave) => {
    const [l1, l2] = [storage(), storage()];
    const one = await as(l1, () => openParty({ ask: true }));
    const other = await as(l2, () => openParty({ ask: true }));
    await as(l1, async () => {
      one.change((d) => withState(d, 'idaho', { members: ['ana', 'ben'], on: true }));
      one.change((d) => withHuntWho(d, 'w:utah:db1', ['ana']));
      await leave();
    });
    // `leave` told both pages; the second had nothing to send. It is told again after its own changes.
    let heard;
    await as(l2, async () => {
      const said = new Promise((ok) => { heard = ok; });
      other.change((d) => withUnit(d, 'utah', { layer: 'units', unit: '9' }));
      other.change((d) => withHuntWho(d, 'w:utah:db1', ['ben']), (r) => { if (r.where === 'account') heard(r); });
      assert.equal((await said).ok, true);
    });
    let p = await a.party();
    assert.deepEqual(p.states.idaho, { members: ['ana', 'ben'], on: true, units: [] });
    assert.deepEqual(p.states.utah.units, [{ layer: 'units', unit: '9', who: [] }]);
    assert.deepEqual(p.hunts, { 'w:utah:db1': ['ben'] });
    await as(l1, async () => {
      const said = new Promise((ok) => { heard = ok; });
      one.change((d) => withoutPerson(d, 'ben'), (r) => { if (r.where === 'account') heard(r); });
      await said;
      assert.equal(JSON.parse(l1.m.hp_party).account, true);
    });
    p = await a.party();
    assert.deepEqual([p.states.idaho.members, p.hunts, p.states.utah.units.length], [['ana'], {}, 1]);
  });
});

test('merging whole profiles (the planner): per person and per point box', () => {
  const base = two();
  const edit = (fn) => { const p = structuredClone(base); fn(p); return p; };
  const mine = edit((p) => { p.hunters[0].points.AZ['AZ-BONUS'] = { elk: 1, deer: 2 }; p.hunters[1].points = {}; p.hunters.push(person('cy', 'Cy')); p.preferences.species = ['elk']; });
  const theirs = edit((p) => { p.hunters[0].points.AZ['AZ-BONUS'].elk = 3; p.hunters[1].points.UT['UT-BONUS-LE-ELK'].deer = 6; p.hunters.push(person('di', 'Di')); p.preferences.budget_per_year = 700; });
  const out = mergeProfile(base, mine, theirs);
  assert.deepEqual(out.hunters[0].points.AZ['AZ-BONUS'], { elk: 3, deer: 2 });
  assert.deepEqual(out.hunters[1].points, { UT: { 'UT-BONUS-LE-ELK': { deer: 6 } } }, 'clearing one box never clears one filled in elsewhere');
  assert.deepEqual(out.hunters.map((h) => h.id), ['ana', 'ben', 'di', 'cy']);
  assert.deepEqual([out.preferences.species, out.preferences.budget_per_year], [['elk'], 700]);
  // Removed here, in a party there: no party or hunt names someone who is gone.
  const party = edit((p) => { p.parties = [{ id: 'p', name: 'Us', hunter_ids: ['ana', 'ben'], note: null }]; p.saved_hunts = [{ record_id: 'MT:1:elk', hunter_ids: ['ben'] }, { record_id: 'MT:2:elk', hunter_ids: [] }]; });
  const gone = mergeProfile(base, edit((p) => { p.hunters.pop(); }), party);
  assert.deepEqual([gone.hunters.length, gone.parties, gone.saved_hunts.map((s) => s.record_id)], [1, [], ['MT:2:elk']]);
  // Removed there, typed here: kept with the points.
  const back = mergeProfile(base, edit((p) => { p.hunters[1].points.UT['UT-BONUS-LE-ELK'].elk = 5; }), edit((p) => { p.hunters.pop(); }));
  assert.equal(back.hunters[1].points.UT['UT-BONUS-LE-ELK'].elk, 5);
  // One number for all of Nevada's big game against one category's own.
  const nv = (v) => edit((p) => { p.hunters[0].points.NV = v; });
  const both = mergeProfile(nv({ 'NV-BG-BONUS': 3 }), nv({ 'NV-BG-BONUS.TYPE': { 'elk - antlered': 5 } }), nv({ 'NV-BG-BONUS': 4 })).hunters[0].points.NV;
  assert.equal(both['NV-BG-BONUS.TYPE']['elk - antlered'], 5);
  assert.deepEqual([merge3(3, 5, 4), merge3(3, 5, 4, false), merge3(3, 3, 4), merge3(3, 5, 3)], [5, 4, 4, 5]);
});
