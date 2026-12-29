// The parts every page has (public/js/site-tools.js): search suggestions, recent hunts, the scroll line, password boxes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RECENT_MAX, addRecent, isHuntPath, readRecent, readShare, suggest } from '../public/js/site-search-core.js';
import { passwordField } from '../public/js/password-field.js';
import { siteSearchRows } from '../src/site-search.mjs';
import { headerNav } from '../src/nav.mjs';
import { layout } from '../src/layout.mjs';

const ROWS = siteSearchRows([
  { path: '', title: 'Home' }, { path: 'idaho/', title: 'Idaho Hunt Planning' }, { path: 'deadlines/', title: 'Draw deadlines' },
  { path: 'idaho/units/1/', title: 'Idaho Unit 1: hunts, land and access' }, { path: 'idaho/units/10/', title: 'Idaho Unit 10: hunts, land and access' }, { path: 'idaho/units/10a/', title: 'Idaho Unit 10A: hunts, land and access' },
  { path: 'budget/', title: 'Your yearly bill' }, { path: 'oregon/hunts/fx102/', title: 'FX102' }, { path: 'oregon/hunts/', title: 'Oregon hunts 2027' },
  { path: 'utah/rules/licenses/2/', title: 'Utah Rules: licenses (page 2)' }, { path: 'account/reset/', title: 'Reset Password', noindex: true }, { path: 'account/', title: 'Account', noindex: true },
]);
const hrefs = (q) => suggest(ROWS, q).map((x) => x.href);

test('the suggestion list holds pages, not hunts, second pages or private pages', () => {
  const all = ROWS.map((r) => r[0]);
  for (const no of ['/', '/oregon/hunts/fx102/', '/utah/rules/licenses/2/', '/account/reset/']) assert.ok(!all.includes(no), no);
  for (const yes of ['/oregon/hunts/', '/account/', '/idaho/units/1/']) assert.ok(all.includes(yes), yes);
  assert.equal(ROWS.find((r) => r[0] === '/idaho/units/1/')[1], 'Idaho Unit 1');
});

test('suggestions: every typed word counts, a unit number is matched whole, menu words work', () => {
  assert.equal(hrefs('ida')[0], '/idaho/');
  assert.equal(hrefs('unit 1 idaho')[0], '/idaho/units/1/');
  assert.ok(!hrefs('idaho unit 1').includes('/idaho/units/10/'));
  assert.deepEqual(hrefs('idaho unit 10'), ['/idaho/units/10/', '/idaho/units/10a/']);
  assert.deepEqual(hrefs('budget'), ['/budget/'], 'found by its name in the menu');
  assert.deepEqual(hrefs('idaho zebra'), []);
  assert.deepEqual(hrefs('  '), []);
});

test('recent hunts: newest first, no repeats, and only this site’s hunt pages', () => {
  let l = [];
  for (let i = 0; i < 9; i += 1) l = addRecent(l, { href: `/utah/hunts/${i}/`, title: `H${i}` });
  l = addRecent(l, { href: '/utah/hunts/5/', title: 'H5' });
  assert.equal(l.length, RECENT_MAX);
  assert.deepEqual(l.slice(0, 2).map((x) => x.title), ['H5', 'H8']);
  assert.deepEqual(readRecent(JSON.stringify([{ href: 'https://bad.example/', title: 'x' }, { href: 'javascript:alert(1)', title: 'x' }, { href: '/utah/hunts/1/', title: 'ok' }, null, 4])), [{ href: '/utah/hunts/1/', title: 'ok' }]);
  for (const bad of [null, '', '{', '{}', '3']) assert.deepEqual(readRecent(bad), []);
  assert.ok(isHuntPath('/new-mexico/hunts/ELK-1-100/') && !isHuntPath('/youth/hunts/') && !isHuntPath('/hunts/'));
});

test('the scroll line: none on a short page, full at the end', () => {
  assert.equal(readShare(0, 1000, 900), null);
  assert.equal(readShare(0, 5000, 1000), 0);
  assert.equal(readShare(2000, 5000, 1000), 0.5);
  assert.equal(readShare(4100, 5000, 1000), 1);
});

test('a password box: labelled, hidden to start, with a button that cannot send the form', () => {
  const h = passwordField('New password', 'password', 'autocomplete="new-password"');
  const id = /<input id="([^"]+)" type="password"/.exec(h)[1];
  assert.ok(h.includes(`<label for="${id}">`) && h.includes(`aria-controls="${id}"`));
  assert.ok(/<button type="button"[^>]*aria-label="Show new password" aria-pressed="false"/.test(h));
  const account = readFileSync('public/js/account.js', 'utf8');
  assert.ok(!account.includes('type="password"'), 'every password box has the button');
});

test('the cookie notice stays true: one cookie, for signing in, and nothing that tracks', () => {
  assert.ok(readFileSync('functions/_lib/session.js', 'utf8').includes("COOKIE_NAME = 'hp_session'"));
  const html = layout({ path: 'hunts/', title: 'T', body: '' });
  for (const m of html.matchAll(/<script[^>]*src="([^"]+)"/g)) assert.ok(m[1].startsWith('/js/'), `${m[1]}: a script from elsewhere needs a real yes or no first`);
});

test('the header has a hidden search box only when the build has /search/', () => {
  assert.ok(headerNav('/', () => true).searchPanel.includes('id="head-search" hidden'));
  assert.equal(headerNav('/', (h) => h !== '/search/').searchPanel, '');
});
