// /dashboard/ and /points/: the saved profile (nothing lost, nothing invented) and what the cards show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP, balanceBoxes, boxesFor, choicesOf, createStore, hunterFromMyPoints, isSetUp, pointsHeld, readStored, readWholePoints, statesToFollow, withChoices } from '../public/js/my-hunter.js';
import { deadlineRows, lookRows, planLines, savedHunt } from '../public/js/dashboard-lib.js';
import { LOCAL_PROFILE } from '../public/js/western-plan-lib.js';
import { addHunter, createProfile, validateProfile } from '../engine/western/profile.js';
import { speciesMatches } from '../engine/western/normalize.js';
import { cleanWesternProfile } from '../functions/_lib/western-profile.js';
import { balancesOf, comingRules, lookApp, lookWestern, pointStates, RULES } from '../src/points-data.mjs';
import { dataChanges, pointCard } from '../src/dashboard-pages.mjs';
import { STATES } from '../src/states.mjs';
import { existsSync } from 'node:fs';

const blank = () => { const p = createProfile(); addHunter(p, { name: 'Me', home_state: null, weapons: ['rifle'] }); return p; };
const full = () => ({ format: 'WHP-PROFILE', version: 1,
  hunters: [{ id: 'a', name: 'Ann', home_state: 'OR', weapons: ['archery'], points: { NV: { 'NV-BG-BONUS': 3 }, UT: { 'UT-BONUS-LE-ELK': { elk: 4 } } }, past_draws: [] }, { id: 'b', name: 'Bo', home_state: 'ID', weapons: [], points: { AZ: { 'AZ-BONUS': { elk: 9 } } }, past_draws: [] }],
  parties: [{ id: 'p', name: 'Us', hunter_ids: ['a', 'b'], note: null }], preferences: { ...createProfile().preferences, species: ['elk', 'dove'], budget_per_year: 500 }, saved_hunts: [{ record_id: 'MT:410-21:elk', state: 'MT', hunter_ids: [], note: null, rank: null, saved_utc: null }] });

function fake(initial = {}, account = null) {
  const mem = { ...initial };
  return { mem, io: { get: (k) => mem[k] ?? null, set: (k, v) => { mem[k] = v; return true; }, blank, account } };
}

test('a change touches only its own field', () => {
  const before = full();
  const after = withChoices(before, { point: { st: 'NV', system: 'NV-BG-BONUS.TYPE', species: 'elk - antlered', value: 5 } }, blank);
  assert.deepEqual(before, full(), 'the stored object is not changed');
  assert.deepEqual(after.hunters[0].points.UT, full().hunters[0].points.UT);
  assert.equal(after.hunters[0].points.NV['NV-BG-BONUS'], 3);
  assert.deepEqual(after.hunters[1], full().hunters[1]);
  assert.deepEqual(after.parties, full().parties);
  assert.deepEqual(after.saved_hunts, full().saved_hunts);
  assert.equal(after.preferences.budget_per_year, 500);
  assert.deepEqual(validateProfile(after).problems, []);
  assert.doesNotThrow(() => cleanWesternProfile(after), 'the account accepts it');
});

test('picking animals keeps the ones this page does not offer; blank points are removed, never zero', () => {
  assert.deepEqual(withChoices(full(), { species: ['deer'] }, blank).preferences.species, ['deer', 'dove']);
  const cleared = withChoices(full(), { point: { st: 'NV', system: 'NV-BG-BONUS', species: null, value: null } }, blank);
  assert.equal('NV' in cleared.hunters[0].points, false);
  const zero = withChoices(full(), { point: { st: 'NV', system: 'NV-BG-BONUS', species: null, value: 0 } }, blank);
  assert.equal(zero.hunters[0].points.NV['NV-BG-BONUS'], 0, 'a typed zero is a zero');
});

test('stored text of any age is read without throwing', () => {
  for (const [text, status] of [[null, 'empty'], ['', 'empty'], ['null', 'empty'], ['{oops', 'broken'], ['[]', 'broken'], ['{"format":"OTHER"}', 'broken'], ['{"hunters":5}', 'broken'], ['{"version":2,"hunters":[]}', 'newer'], ['{}', 'ok'], [JSON.stringify(full()), 'ok']]) assert.equal(readStored(text).status, status, String(text));
  for (const p of [null, {}, { hunters: [] }, { hunters: [null] }, { hunters: [{ home_state: 7, points: 'x' }], preferences: { species: 'elk' } }]) assert.deepEqual(choicesOf(p), { home: '', species: [], points: {}, nra: false });
  const made = withChoices({}, { home: 'CO', species: ['elk'] }, blank);
  assert.equal(made.hunters[0].home_state, 'CO');
  assert.ok(isSetUp(choicesOf(made)));
});

test('store: an unreadable profile is copied before it is replaced; a newer one is never written', () => {
  const a = fake({ [LOCAL_PROFILE]: '{oops' });
  createStore(a.io).change({ home: 'WY' });
  assert.equal(a.mem[BACKUP], '{oops');
  assert.equal(JSON.parse(a.mem[LOCAL_PROFILE]).hunters[0].home_state, 'WY');
  const newer = JSON.stringify({ format: 'WHP-PROFILE', version: 2, hunters: [] });
  const b = fake({ [LOCAL_PROFILE]: newer });
  const said = [];
  assert.equal(createStore(b.io).change({ home: 'WY' }, (r) => said.push(r)), false);
  assert.equal(b.mem[LOCAL_PROFILE], newer);
  assert.equal(said[0].ok, false);
});

test('store: another tab’s change is kept when signed out', () => {
  const { io, mem } = fake({ [LOCAL_PROFILE]: JSON.stringify(full()) });
  const s = createStore(io);
  mem[LOCAL_PROFILE] = JSON.stringify(withChoices(full(), { point: { st: 'WY', system: 'WY-PREF-MOOSE-SHEEP', species: 'moose', value: 7 } }, blank));
  s.change({ home: 'NV' });
  const p = JSON.parse(mem[LOCAL_PROFILE]);
  assert.equal(p.hunters[0].points.WY['WY-PREF-MOOSE-SHEEP'].moose, 7);
  assert.equal(p.hunters[0].home_state, 'NV');
});

test('store: the account’s profile wins, saves go to both, and a failed read never writes to the account', async () => {
  const sent = [];
  const good = fake({ [LOCAL_PROFILE]: JSON.stringify(blank()) }, { load: async () => ({ ok: true, western: full() }), save: async (p, leaving) => { sent.push([p, leaving]); return { ok: true }; } });
  const s = createStore(good.io);
  await s.connect();
  assert.equal(s.choices().home, 'OR');
  s.change({ home: 'UT' });
  s.change({ species: ['deer'] });
  await s.flush();
  assert.equal(sent.length, 1, 'quick changes are one save');
  assert.equal(sent[0][1], true);
  assert.equal(sent[0][0].hunters[0].home_state, 'UT');
  assert.equal(sent[0][0].hunters[1].name, 'Bo');
  const down = fake({}, { load: async () => ({ ok: false, error: 'down' }), save: async () => { throw new Error('must not save'); } });
  const d = createStore(down.io);
  assert.equal((await d.connect()).ok, false);
  d.change({ home: 'UT' });
  await d.flush();
  assert.equal(d.signedIn(), false);
});

const S = [
  { slug: 'montana', st: 'MT', name: 'Montana', hasPoints: true, systems: [{ system_id: 'MT-NR-COMBO-PREF', agency_name: 'preference point', label: 'Combination license', kind: 'preference', only: ['deer', 'elk'], applies_to: { residency: 'nonresident', species: [] } }, { system_id: 'MT-BONUS-SQUARED', agency_name: 'bonus point', kind: 'bonus_squared', applies_to: { residency: 'both', species: ['elk', 'moose'] } }], balances: [{ id: 'MT-BONUS-SQUARED.TYPE', of: 'MT-BONUS-SQUARED', name: 'elk permit', group: 'elk', res: '' }] },
  { slug: 'new-mexico', st: 'NM', name: 'New Mexico', hasPoints: false, systems: [] },
  { slug: 'oregon', st: 'OR', name: 'Oregon', hasPoints: true, systems: [{ system_id: 'OR-PREF', agency_name: 'preference points', kind: 'preference', applies_to: { residency: 'both', species: ['elk'] } }] },
];
const me = (home, species, points = {}) => ({ home, species, points, nra: false });

test('point boxes follow residency and animals, and read a balance the planner keeps per animal', () => {
  const ids = (c, w) => boxesFor(S[0], c, w, speciesMatches, '2026-12-25').map((b) => `${b.system.system_id}:${b.species}:${b.value}`);
  assert.deepEqual(ids(me('MT', []), ['elk']), ['MT-BONUS-SQUARED.TYPE:elk permit:null', 'MT-BONUS-SQUARED.TYPE:elk b license:null'], 'a resident has no combination license points');
  assert.deepEqual(ids(me('OR', []), ['moose']), ['MT-BONUS-SQUARED:moose:null']);
  assert.deepEqual(ids(me('OR', [], { MT: { 'MT-NR-COMBO-PREF': { deer: 2, elk: 2 } } }), ['elk']), ['MT-NR-COMBO-PREF:null:2', 'MT-BONUS-SQUARED.TYPE:elk permit:null', 'MT-BONUS-SQUARED.TYPE:elk b license:null']);
  assert.deepEqual(balanceBoxes(S[0], me('OR', []), ['elk'], speciesMatches), [], 'Montana’s licenses are boxes of their own, not a second list');
  const nv = { st: 'NV', balances: [{ id: 'NV-BG-BONUS.TYPE', of: 'NV-BG-BONUS', name: 'elk - antlered', group: 'elk', res: '' }] };
  assert.equal(balanceBoxes(nv, me('OR', [], { NV: { 'NV-BG-BONUS.TYPE': { 'elk - antlered': 3 } } }), ['elk'], speciesMatches)[0].value, 3);
  assert.deepEqual(pointsHeld(S, me('OR', [], { OR: { 'OR-PREF': { elk: 0 } } })), [{ slug: 'oregon', name: 'Oregon', items: [{ label: 'elk', value: 0 }] }]);
});

test('states to follow: picked, else home, planner and points, else all', () => {
  const all = ['montana', 'new-mexico', 'oregon'];
  assert.deepEqual(statesToFollow(me('TX', ['elk']), S, null, null), all);
  assert.deepEqual(statesToFollow(me('OR', [], { MT: { x: 1 } }), S, null, []), ['montana', 'oregon']);
  assert.deepEqual(statesToFollow(me('OR', []), S, ['new-mexico', 'gone'], ['montana']), ['new-mexico']);
});

test('deadlines: soonest first, one row for a drawing of both animals, no past date shown as coming', () => {
  const d = (o) => ({ id: 'MT-A-2027', n: 'Permits', k: 'draw', r: 'both', y: 2027, sp: ['deer', 'elk'], ...o });
  const dates = { states: { montana: { draws: [d({ c: '2027-04-01' }), d({ id: 'MT-B-2026', n: 'Old', c: '2026-06-01', y: 2026 }), d({ id: 'MT-L-2027', n: 'Landowner', c: '2027-02-01', x: 2 }), d({ id: 'MT-R-2027', n: 'Residents', c: '2027-01-15', r: 'R' })] }, oregon: { lines: [{ title: 'Apply by May 15', text: 'Due May 15.' }] } } };
  const r = deadlineRows(dates, S, me('OR', ['deer', 'elk']), ['montana', 'oregon'], '2026-12-25');
  assert.deepEqual(r.rows.map((x) => x.name), ['Permits', 'Apply by May 15']);
  assert.deepEqual(r.rows[0].species, ['deer', 'elk']);
  assert.equal(r.waiting, 1);
});

test('saved hunt ids of every kind lead to a page; anything else is dropped', () => {
  assert.equal(savedHunt('w:montana:410-21', S).href, '/montana/hunts/410-21/');
  assert.equal(savedHunt('oregon-2026-245b2', S).href, '/oregon/hunts/245b2/');
  assert.equal(savedHunt('MT:410-21:elk', S).href, '/hunts/?states=montana&code=410-21');
  for (const bad of ['', null, 'w:mars:1', 'x', '<b>']) assert.equal(savedHunt(bad, S), null);
});

test('most tags: only open, current, unrestricted drawings with a printed count, no odds', () => {
  const h = (o) => ({ code: 'a', hunt_id: 'A', species: 'elk', how: ['draw', 'draw'], open: { R: true, NR: true }, current: true, tags: { total: 10 }, year: 2026, season: [], ...o });
  const out = lookWestern({ hunts: [h({}), h({ code: 'b', tags: { total: 50 } }), h({ code: 'c', tags: { total: null } }), h({ code: 'd', tags: { total: 99 }, youthOnly: true }), h({ code: 'e', tags: { total: 99 }, lim: ['Private land only'] }), h({ code: 'f', tags: { total: 99 }, current: false }), h({ code: 'g', tags: { total: 99 }, how: ['otc', null] }), h({ code: 'i', tags: { total: 80 }, open: { R: true, NR: false } })] });
  assert.deepEqual(out.elk.NR.map((x) => x.code), ['b', 'a']);
  assert.deepEqual(out.elk.R.map((x) => x.code), ['i', 'b', 'a']);
  const app = lookApp({ hunts: [{ huntCode: '1', species: 'Elk', tags: 5, residency: 'both', year: 2026, name: 'X', details: { isControlled: true } }, { huntCode: '2', species: 'Elk', tags: 9, residency: 'both', name: 'Y Private', details: { isControlled: true } }] }, (x) => x);
  assert.deepEqual(app.elk.R.map((x) => x.id), ['1']);
  const rows = lookRows({ montana: out, oregon: app }, S, me('OR', ['elk']), ['montana', 'oregon']);
  assert.deepEqual(rows.map((x) => [x.slug, x.res]), [['oregon', 'R'], ['montana', 'NR']]);
  assert.deepEqual(lookRows({ montana: out }, S, me('', ['elk']), ['montana']), [], 'no home state, no list');
});

test('saved Five-Year plans: the next planned year, once per hunter', () => {
  const plan = { name: 'P', result: { hunters: [{ hunterId: 'h', name: 'Ann', years: [{ year: 2025, applications: [{ huntId: 'x' }] }, { year: 2027, applications: [{ huntId: 'oregon-2026-1', huntCode: '1' }, {}] }] }] } };
  assert.deepEqual(planLines([{ plan }, { plan }, { plan: {} }, null], 2026), [{ plan: 'P', hunter: 'Ann', year: 2027, apps: [{ id: 'oregon-2026-1', code: '1', name: null }] }]);
});

test('every state has a plain point rule, and every figure in it is in that state’s own profile', () => {
  const states = pointStates(() => null);
  assert.equal(states.length, 12);
  for (const s of states) {
    const p = STATES.find((x) => x.slug === s.slug);
    const facts = `${p.pointSystem} ${p.summary} ${(p.drawFacts || []).flat().join(' ')}`;
    for (const n of RULES[s.slug].match(/\d+%/g) || []) assert.ok(facts.includes(n), `${s.slug}: ${n}`);
    const html = pointCard(s);
    assert.ok(/^https:\/\//.test(s.url) && html.includes(s.url), s.slug);
    assert.equal(html.includes('No points'), !p.hasPoints, s.slug);
  }
});

test('real point systems: no 2028 rule before 2028, no second Colorado balance', { skip: !existsSync('.cache/western-planner') }, () => {
  const states = pointStates();
  const co = states.find((s) => s.slug === 'colorado');
  assert.ok(!co.systems.some((p) => p.system_id === 'CO-HYBRID-DRAW'));
  assert.ok(boxesFor(co, me('CO', []), [], speciesMatches, '2026-12-25').every((b) => !/2028/.test(b.system.system_id)));
  assert.ok(comingRules(states, '2026-12-25').length >= 1);
  assert.equal(comingRules(states, '2028-01-02').length, 0);
  for (const s of states) if (s.hasPoints) assert.ok(boxesFor(s, me('', []), [], speciesMatches, '2026-12-25').length, s.slug);
});

test('balances and changes', () => {
  const b = balancesOf({ systems: { 'X.TYPE': { of: 'X' }, X: {} }, hunts: [{ species: 'elk', ps: ['X.TYPE|elk - bull', 'X.TYPE|elk - bull'] }, { species: 'moose', ps: ['X.TYPE|moose a', null] }, { species: 'elk', ps: ['X|elk', null] }] });
  assert.deepEqual(b.map((x) => [x.name, x.res]), [['elk - bull', ''], ['moose a', 'R']]);
  const c = dataChanges([{ date: '2026-12-25', state: 'idaho', year: 2026, summary: 'Synced: 850 hunts, app commit abc' }, { date: '2026-12-23', state: 'idaho', year: 2026, summary: 'x' }], [['utah', { generated: '2026-12-24T00:00:00Z' }]]);
  assert.deepEqual(c.map((x) => [x.slug, x.text]), [['idaho', '2026 hunt data updated: 850 hunts'], ['utah', 'Hunts, draws and rules updated']]);
});

test('points kept for Colorado’s two draws are shown once', () => {
  const states = [{ st: 'CO', slug: 'colorado', name: 'Colorado', systems: [{ system_id: 'CO-PREF-DEER-ELK-PRONGHORN-BEAR', agency_name: 'preference point', applies_to: { species: ['elk'] } }, { system_id: 'CO-HYBRID-DRAW', agency_name: 'hybrid draw', applies_to: { species: ['elk'] } }] }];
  const c = { points: { CO: { 'CO-PREF-DEER-ELK-PRONGHORN-BEAR': { elk: 7 }, 'CO-HYBRID-DRAW': { elk: 7 } } } };
  assert.deepEqual(pointsHeld(states, c)[0].items.map((x) => x.value), [7]);
});

test('hunterFromMyPoints: the Five-Year Plan and the account page start from what My Points holds', () => {
  const states = [{ slug: 'oregon', name: 'Oregon', hasPoints: true, species: ['Buck Deer', 'Elk'] }, { slug: 'idaho', name: 'Idaho', hasPoints: false, species: ['Elk'] }];
  const p = (h) => ({ format: 'WHP-PROFILE', version: 1, hunters: [h] });
  assert.deepEqual(hunterFromMyPoints(p({ name: 'Me', home_state: 'OR', points: { OR: { 'OR-PREF': { elk: 19 } } } }), states), { name: 'Me', homeState: 'oregon', residency: 'resident', points: { oregon: { Elk: 19 } } });
  assert.equal(hunterFromMyPoints(p({ home_state: 'WY', points: {} }), states).homeState, 'other');
  assert.equal(hunterFromMyPoints(null, states), null);
  assert.equal(hunterFromMyPoints(p({ home_state: null, points: { CO: { X: { elk: 3 } } } }), states), null);
});

test('readWholePoints: -4 and 100 give a message; 99 stays 99', () => {
  assert.deepEqual(readWholePoints('99'), { ok: true, value: 99 });
  assert.deepEqual(readWholePoints(''), { ok: true, value: null });
  for (const t of ['-4', '100', '2.5']) assert.equal(readWholePoints(t).ok, false, t);
  assert.equal(readWholePoints('', true).ok, false);
});
