// The people a visitor plans for and their parties (public/js/people.js): who is shown, what a state keeps, and each
// state's own party rule in the draw figures. The rules are the built /data/w/party.json's source (src/points-data.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partyLimit, partyPoints } from '../engine/western/plan.js';
import { speciesMatches } from '../engine/western/normalize.js';
import * as P from '../public/js/people.js';
import { withChoices, choicesOf } from '../public/js/my-hunter.js';
import { createHunterStore, hunterFrom, withHunter } from '../public/js/finder-hunter.js';
import { pointsFor, withParty } from '../public/js/finder-fit.js';
import { collectHunts } from '../public/js/budget-core.js';
import { partyData } from '../src/points-data.mjs';
import { metaOf } from '../src/charts-planner.mjs';

const E = { partyPoints, partyLimit, speciesMatches };
const person = (id, home, points = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), home_state: home, weapons: ['rifle'], points });
const profile = (...hunters) => ({ format: 'WHP-PROFILE', version: 1, hunters, parties: [], preferences: {}, saved_hunts: [] });
const rules = partyData({ idaho: [{ t: 'Up to four.', q: 'x' }, { t: 'Not printed.', gap: true }] });
const planner = !!metaOf('idaho'); // the western records are not in the repository; without them only Oregon's rule is here
const ask = (st, members, a) => P.partyResult(rules.states[st], members, a, E);

test('the person shown: the one picked, else the first; a pick that is gone falls back', () => {
  const p = profile(person('ana', 'ID'), person('ben', 'OR'));
  assert.equal(P.activeHunter(p, 'ben').id, 'ben');
  assert.equal(P.activeHunter(p, null).id, 'ana');
  assert.equal(P.activeHunter(p, 'gone').id, 'ana');
  assert.equal(P.activeHunter(null, 'ben'), null);
});

test('what is typed belongs to the person shown, and nobody else changes', () => {
  globalThis.localStorage = { getItem: (k) => (k === P.PERSON ? 'ben' : null) };
  try {
    const p = profile(person('ana', 'ID', { OR: { 'OR-PREF': { elk: 9 } } }), person('ben', 'OR'));
    const next = withChoices(p, { home: 'WA', point: { st: 'OR', system: 'OR-PREF', species: 'elk', value: 3 } });
    assert.equal(next.hunters[1].home_state, 'WA');
    assert.equal(next.hunters[1].points.OR['OR-PREF'].elk, 3);
    assert.deepEqual(next.hunters[0], p.hunters[0]);
    assert.equal(choicesOf(next).home, 'WA');
    assert.equal(hunterFrom(next).home, 'WA');
    assert.equal(withHunter(next, { home: 'ID' }).hunters[0].home_state, 'ID');
    assert.equal(withHunter(next, { home: 'UT' }).hunters[1].home_state, 'UT');
    assert.equal(p.hunters[1].home_state, 'OR', 'the stored profile itself is never changed');
  } finally { delete globalThis.localStorage; }
});

test('adding and removing a person leaves the planner’s other entries right', () => {
  const blank = () => profile(person('new', null));
  const p = { ...profile(person('ana', 'ID'), person('ben', 'OR')), parties: [{ id: 'p1', name: 'Us', hunter_ids: ['ana', 'ben'] }], saved_hunts: [{ record_id: 'ID:1', hunter_ids: ['ben'] }, { record_id: 'ID:2', hunter_ids: [] }, { record_id: 'ID:3', hunter_ids: ['ana', 'ben'] }] };
  const more = withChoices(p, { add: { id: 'cal', name: 'Cal', home_state: 'NM' } }, blank);
  assert.deepEqual(more.hunters.map((h) => h.id), ['ana', 'ben', 'cal']);
  assert.deepEqual(more.hunters[2].weapons, ['rifle']);
  const less = withChoices(p, { remove: 'ben' }, blank);
  assert.deepEqual(less.hunters.map((h) => h.id), ['ana']);
  assert.deepEqual(less.parties, []);
  assert.deepEqual(less.saved_hunts.map((s) => [s.record_id, s.hunter_ids]), [['ID:2', []], ['ID:3', ['ana']]], 'a hunt for Ben alone does not turn into everyone’s');
  assert.equal(withChoices(less, { remove: 'ana' }, blank).hunters.length, 1, 'the last person stays');
});

test('the record: junk is dropped, empty states are not kept, and an empty "who" means everyone', () => {
  assert.deepEqual(P.readParty('{broken'), P.emptyParty());
  assert.deepEqual(P.readParty({ states: { idaho: 'x', 'BAD STATE': {} }, hunts: { a: [] } }), P.emptyParty());
  let d = P.withUnit(P.emptyParty(), 'idaho', { layer: 'units', unit: '39' });
  d = P.withUnit(d, 'idaho', { layer: 'units', unit: '39' });
  assert.equal(d.states.idaho.units.length, 1, 'the same unit once');
  assert.ok(P.isFor(d.states.idaho.units[0].who, 'anyone'));
  d = P.withUnitWho(d, 'idaho', { layer: 'units', unit: '39' }, ['ana']);
  assert.equal(P.isFor(d.states.idaho.units[0].who, 'ben'), false);
  assert.deepEqual(P.readParty(JSON.stringify(d)), d);
  assert.deepEqual(P.withUnit(d, 'idaho', { layer: 'units', unit: '39' }, false), P.emptyParty());
  for (let i = 0; i < P.MAX_UNITS + 5; i += 1) d = P.withUnit(d, 'utah', { layer: 'deer', unit: String(i) });
  assert.equal(d.states.utah.units.length, P.MAX_UNITS);
});

test('"who is it for": the last name can’t be taken off, and all names is the same as everyone', () => {
  assert.deepEqual(P.toggleWho([], 'ana', ['ana', 'ben']), ['ben']);
  assert.deepEqual(P.toggleWho(['ben'], 'ben', ['ana', 'ben']), ['ben']);
  assert.deepEqual(P.toggleWho(['ben'], 'ana', ['ana', 'ben']), []);
  assert.deepEqual(P.toggleWho(['gone', 'ben'], 'cal', ['ana', 'ben', 'cal']), ['ben', 'cal']);
});

test('a removed person leaves every party, and a party of one has no rules on', () => {
  let d = P.withState(P.emptyParty(), 'idaho', { members: ['ana', 'ben'], on: true, units: [{ layer: 'units', unit: '1', who: ['ben'] }] });
  d = P.withHuntWho(d, 'w:utah:db1', ['ben']);
  d = P.withoutPerson(d, 'ben');
  assert.deepEqual(d, { version: 1, states: { idaho: { members: ['ana'], on: false, units: [{ layer: 'units', unit: '1', who: [] }] } }, hunts: {} });
});

test('signing in: the account’s own choices stay and this browser’s are added', () => {
  const there = P.withState(P.emptyParty(), 'idaho', { members: ['a', 'b'], on: true });
  const here = P.withUnit(P.withState(P.withState(P.emptyParty(), 'idaho', { members: ['x', 'y'] }), 'utah', { members: ['x', 'y'], on: true }), 'idaho', { layer: 'units', unit: '39' });
  const m = P.mergeParty(there, here);
  assert.deepEqual(m.states.idaho.members, ['a', 'b']);
  assert.equal(m.states.idaho.units.length, 1);
  assert.equal(m.states.utah.on, true);
});

test('Oregon: the average, .51 up and .50 down', () => {
  const m = (a, b) => [person('ana', 'OR', { OR: { 'OR-PREF': { elk: a } } }), person('ben', 'OR', { OR: { 'OR-PREF': { elk: b } } })];
  const a = { system: 'OR-PREF', species: 'elk', refs: [['OR-PREF', 'elk']] };
  assert.equal(ask('oregon', m(4, 3), a).points, 3);
  assert.equal(ask('oregon', m(4, 6), a).points, 5);
  const three = [...m(4, 4), person('cal', 'OR', { OR: { 'OR-PREF': { elk: 3 } } })];
  assert.equal(ask('oregon', three, a).points, 4);
  const missing = ask('oregon', [m(4, 3)[0], person('ben', 'OR')], a);
  assert.equal(missing.ok, null);
  assert.match(missing.reason, /Enter points for Ben/);
});

test('one animal’s points are never used for another', () => {
  const m = [person('ana', 'OR', { OR: { 'OR-PREF': { elk: 6 } } }), person('ben', 'OR', { OR: { 'OR-PREF': { elk: 3 } } })];
  const r = ask('oregon', m, { system: 'OR-PREF', species: 'buck deer', refs: [['OR-PREF', 'buck deer'], ['OR-PREF', null]] });
  assert.equal(r.ok, null);
  assert.deepEqual(r.missing, ['Ana', 'Ben']);
  assert.equal(P.memberPoints({ points: { MT: { X: 2 } } }, 'MT', [['X', 'elk'], ['X', null]], speciesMatches), 2, 'one number for the whole system counts');
  assert.equal(P.memberPoints({ points: { MT: { X: { deer: 2, elk: 2 } } } }, 'MT', [['X', null]], speciesMatches), 2, 'one balance written once per animal');
});

test('Montana: a party uses the points of the hunt’s own license', () => {
  const T = 'MT-BONUS-SQUARED.TYPE';
  const m = (points) => ({ points: { MT: points } });
  const at = (h, ...refs) => P.memberPoints(h, 'MT', refs, speciesMatches);
  const split = m({ [T]: { 'elk permit': 5, 'elk b license': 1 } });
  assert.equal(at(split, [T, 'elk permit'], ['MT-BONUS-SQUARED', 'elk']), 5);
  assert.equal(at(split, [T, 'elk b license'], ['MT-BONUS-SQUARED', 'elk']), 1);
  assert.equal(at(split, ['MT-BONUS-SQUARED', 'elk']), null, 'two different balances are never guessed between');
  assert.equal(at(m({ [T]: { 'elk permit': 5 } }), [T, 'elk b license'], ['MT-BONUS-SQUARED', 'elk']), null, 'one license’s points are never another’s');
  assert.equal(at(m({ 'MT-BONUS-SQUARED': { elk: 5 } }), [T, 'elk b license']), 5, 'a number saved for the animal stood for all its licenses');
  assert.equal(at(m({ 'MT-BONUS-SQUARED': { moose: 3 } }), ['MT-BONUS-SQUARED', 'moose']), 3);
});

test('Nevada and Washington: a party uses the points of the hunt’s own category', () => {
  const at = (st, points, ...refs) => P.memberPoints({ points: { [st]: points } }, st, refs, speciesMatches);
  const NV = { 'NV-BG-BONUS.TYPE': { 'elk - antlerless': 2, 'elk - antlered': 7 } };
  assert.equal(at('NV', NV, ['NV-BG-BONUS.TYPE', 'elk - antlerless'], ['NV-BG-BONUS', null]), 2);
  assert.equal(at('NV', NV, ['NV-BG-BONUS', 'elk'], ['NV-BG-BONUS', null]), null);
  assert.equal(at('NV', { 'NV-BG-BONUS': 5 }, ['NV-BG-BONUS.TYPE', 'mule deer - antlered']), 5, 'one number for all big game stood for every category');
  const WA = { 'WA-SPECIAL-PERMIT-ELK.TYPE': { 'quality elk': 9 } };
  assert.equal(at('WA', WA, ['WA-SPECIAL-PERMIT-ELK.TYPE', 'bull elk'], ['WA-SPECIAL-PERMIT-ELK', 'elk'], ['WA-SPECIAL-PERMIT-ELK', null]), null);
});

test('each state’s own rule', { skip: !planner && 'no western planner records here' }, () => {
  const two = (home, st, sys, sp, a, b) => [person('ana', home[0], { [st]: { [sys]: { [sp]: a } } }), person('ben', home[1], { [st]: { [sys]: { [sp]: b } } })];
  const run = (slug, st, home, sys, sp, a, b, more = {}) => ask(slug, two(home, st, sys, sp, a, b), { system: sys, species: sp, words: sp, refs: [[sys, sp], [sys, null]], ...more });
  assert.equal(run('colorado', 'CO', ['CO', 'OR'], 'CO-PREF-DEER-ELK-PRONGHORN-BEAR', 'elk', 8, 2).points, 2, 'the lowest');
  assert.equal(run('utah', 'UT', ['UT', 'UT'], 'UT-BONUS-LE-ELK', 'elk', 4, 7).points, 5, 'the average, rounded down');
  assert.equal(run('arizona', 'AZ', ['AZ', 'AZ'], 'AZ-BONUS', 'elk', 4, 7).points, 6, 'a half goes up');
  assert.equal(run('california', 'CA', ['CA', 'CA'], 'CA-PREF-DEER-PREMIUM', 'deer', 4, 7).points, 5.5, 'not rounded');
  const half = run('montana', 'MT', ['MT', 'MT'], 'MT-BONUS-SQUARED', 'elk', 4, 7);
  assert.equal(half.points, 5);
  assert.match(half.note, /doesn’t print which way a half rounds/);
  assert.equal(run('wyoming', 'WY', ['CO', 'CO'], 'WY-PREF-MOOSE-SHEEP', 'moose', 4, 7).ok, false);
  assert.match(run('california', 'CA', ['CA', 'OR'], 'CA-PREF-ELK', 'elk', 4, 7).reason, /only residents/i);
  assert.match(run('nevada', 'NV', ['NV', 'NV'], 'NV-BG-BONUS', 'elk', 1, 1, { words: 'antlered elk' }).reason, /only for/);
  assert.equal(run('nevada', 'NV', ['NV', 'NV'], 'NV-BG-BONUS', 'elk', 2, 4, { words: 'antlerless elk' }).points, 3);
  assert.equal(run('washington', 'WA', ['WA', 'WA'], 'WA-SPECIAL-PERMIT-ELK', 'elk', 2, 4, { tags: 1 }).ok, false, 'never more hunters than permits');
});

test('states with no points: only the party’s size, and the tags in the hunt', { skip: !planner && 'no western planner records here' }, () => {
  const n = (k, home = 'ID') => Array.from({ length: k }, (_, i) => person(`h${i}`, home));
  const a = (species, tags = null) => ({ system: null, species, tags, refs: [] });
  assert.equal(ask('idaho', n(4), a('elk')).ok, true);
  assert.match(ask('idaho', n(5), a('elk')).reason, /at most 4/);
  assert.match(ask('idaho', n(3), a('moose')).reason, /at most 2/);
  assert.match(ask('idaho', n(3), a('elk', 2)).reason, /2 tags/);
  assert.equal(ask('idaho', n(2), a('turkey')).ok, true);
  assert.match(ask('idaho', n(3), a('turkey')).reason, /at most 2/, 'IDFG’s booklet: two for turkey');
  assert.match(ask('new-mexico', n(2, 'NM'), a('bighorn sheep')).reason, /one hunter/);
  assert.equal(ask('alaska', n(2, 'AK'), a('moose')).ok, true);
  assert.equal(ask('alaska', n(3, 'AK'), a('moose')).ok, false);
});

test('the draw figures follow the party only for someone in it, with the rules on', () => {
  const p = profile(person('ana', 'OR', { OR: { 'OR-PREF': { elk: 6 } } }), person('ben', 'OR', { OR: { 'OR-PREF': { elk: 2 } } }), person('cal', 'OR', { OR: { 'OR-PREF': { elk: 9 } } }));
  const doc = P.withState(P.emptyParty(), 'oregon', { members: ['ana', 'ben'], on: true });
  assert.equal(P.partyContext(p, P.withState(doc, 'oregon', { on: false }), rules, E, 'ana'), null);
  assert.equal(P.partyContext(p, doc, rules, E, 'cal'), null);
  const party = P.partyContext(p, doc, rules, E, 'ana');
  const F = { source: 'app', slug: 'oregon', state: 'OR', species: 'elk', group: 'elk', name: 'Test', tags: { total: 5 }, open: {}, points: { R: { id: 'OR-PREF', key: 'OR~OR-PREF~elk', species: 'elk', name: 'preference points' } } };
  const f = { held: { 'OR~OR-PREF~elk': '6' }, pts: '', party };
  assert.equal(pointsFor(F, { ...f, party: null }, 'resident'), 6);
  assert.equal(pointsFor(F, f, 'resident'), 4);
  const fit = { group: 'likely', pct: 80, words: 'x' };
  assert.equal(withParty(fit, F, { ...f, party: null }, 'resident'), fit);
});

test('a page’s own address is one of our people, a friend’s link is not', () => {
  const p = profile(person('ana', 'OR', { OR: { 'OR-PREF': { elk: 6 } } }), person('ben', 'TX'));
  globalThis.localStorage = { getItem: (k) => (k === 'hp_western_profile' ? JSON.stringify(p) : null) };
  try {
    const store = createHunterStore();
    assert.ok(store.isOurs({ home: 'OR', pts: '', held: { 'OR~OR-PREF~elk': '6' } }), 'Ana, while anyone is shown');
    assert.ok(store.isOurs({ home: 'TX', pts: '', held: {} }));
    assert.ok(store.isOurs({ home: '', res: 'nonresident', pts: '', held: {} }, ['OR', 'ID']), 'Ben, on a page that names western homes only');
    assert.equal(store.isOurs({ home: 'OR', pts: '', held: { 'OR~OR-PREF~elk': '7' } }), false);
    assert.equal(store.isOurs({ home: 'ID', pts: '', held: {} }), false);
  } finally { delete globalThis.localStorage; }
});

test('the public rules file holds rules, never a rule nobody printed', () => {
  assert.equal(Object.keys(rules.states).length, 12);
  assert.deepEqual(rules.states.idaho.lines, [{ t: 'Up to four.' }, { t: 'Not printed.', gap: true }]);
  for (const s of Object.values(rules.states)) for (const x of s.systems) assert.ok(x.rule === null || Object.keys(x.rule).length > 0, `${s.st} ${x.system_id}`);
});

test('budget: a saved hunt is priced for the people it is for', () => {
  const hunters = [{ id: 'ana', name: 'Ana' }, { id: 'ben', name: 'Ben' }];
  const of = (who) => collectHunts({ saved: ['w:utah:db1'], who, hunters })[0].hunters;
  assert.deepEqual(of({}), ['ana', 'ben'], 'nobody named means everyone');
  assert.deepEqual(of({ 'w:utah:db1': ['ben'] }), ['ben']);
  assert.deepEqual(of({ 'w:utah:db1': ['gone'] }), ['ana', 'ben']);
});

test('a link’s own hunter leaves the address when another person is picked', () => {
  assert.equal(P.withoutHunter('https://x.test/hunts/?states=idaho&home=OR&pts=4&held=a&res=nonresident#h'), 'https://x.test/hunts/?states=idaho#h');
});

test('a party keeps out of a hunt closed to one member, and of one with too few tags for a residency', () => {
  const [a, b, c] = [person('ana', 'OR'), person('ben', 'WA'), person('cy', 'WA')];
  const base = { system: 'OR-PREF', species: 'elk', refs: [['OR-PREF', 'elk']], words: 'elk' };
  const shut = ask('oregon', [a, b], { ...base, open: { R: true, NR: false } });
  assert.equal(shut.ok, false);
  assert.match(shut.reason, /not open to nonresidents, so ben/i);
  const few = ask('oregon', [a, b, c], { ...base, tags: 20, tagsR: 19, tagsNR: 1 });
  assert.equal(few.ok, false);
  assert.match(few.reason, /1 nonresident tag, and 2 in your party/);
  assert.notEqual((ask('oregon', [a, b, c], { ...base, tags: 20, tagsR: 18, tagsNR: 2 })).ok, false);
});
