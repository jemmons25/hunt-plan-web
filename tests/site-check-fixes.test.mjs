// Behaviour fixed after the full check of every tab and button (December 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFilters, bareUnit, emptyFilters, speciesGroup, wordRanges } from '../public/js/finder-core.js';
import { whoQuery } from '../public/js/finder-fit.js';
import { matchesText, parseWeaponSpans } from '../public/js/huntlists-table.js';
import { matches, speciesKeys } from '../public/js/deadlines-core.js';
import { sameNames } from '../public/js/western-plan-lib.js';
import { safeNext } from '../public/js/lib.js';
import { seasonWeaponAttr, westernFacts } from '../src/charts-huntlists.mjs';
import { inWords } from '../src/western-hunt-render.mjs';
import { render } from '../public/js/western-hunt.js';

const iso = (r) => r.map((x) => [x.start, x.end].map((d) => new Date(d * 86400000).toISOString().slice(0, 10)).join('/'));

test('season words: a printed year belongs to the dates beside it', () => {
  assert.deepEqual(iso(wordRanges('Aug. 15 - Dec. 31, 2026 and Jan. 1 - Mar. 31, 2027', 2026)), ['2026-08-15/2026-12-31', '2027-01-01/2027-03-31']);
  assert.deepEqual(iso(wordRanges('Nov 07 2026 - Jan 31 2027', 2026)), ['2026-11-07/2027-01-31']);
  assert.deepEqual(iso(wordRanges('Aug 10 – Sept 20', 2026)), ['2026-08-10/2026-09-20']);
  assert.deepEqual(iso(wordRanges('Oct 1 - Jan 15, 2027', 2026)), ['2026-10-01/2027-01-15']);
});

test('units: "061" and "GMU 61" are the same unit; geese and goose the same species', () => {
  assert.equal(bareUnit('GMU 061'), '61');
  assert.equal(speciesGroup('Emperor geese'), speciesGroup('emperor goose'));
  const F = { slug: 'x', units: ['061'], months: [] };
  assert.equal(applyFilters([F], { ...emptyFilters(), unit: '61' }, { isUnit: (u) => u === '61' }).rows.length, 1);
});

test('hunt lists: a unit is a whole unit, and a weapon filter reads the weapon’s own season', () => {
  assert.ok(matchesText('dm061o1a deer', 'dm061o1a', 'unit 61', '061|62'));
  assert.ok(matchesText('elk', '1001', 'gmu 23', '23'));
  assert.ok(!matchesText('elk', '1001', 'unit 6', '61'));
  assert.ok(matchesText('saddle mountain rifle', '110', 'saddle', ''));
  const f = westernFacts({ weapon: 'archery / any legal weapon', season_dates: [{ open: '2026-09-05', close: '2026-10-18', weapon: 'archery' }, { open: '2026-10-24', close: '2026-11-29', weapon: 'any legal weapon' }] });
  const attr = /data-sw="([^"]+)"/.exec(seasonWeaponAttr(f))[1];
  assert.deepEqual(parseWeaponSpans(attr).map((x) => x[0]), ['0', '1']);
});

test('deadlines: the species filter reads the agencies’ different words', () => {
  const w = (...sp) => ({ s: 'x', rc: 'both', k: 'draw', sp: speciesKeys(sp) });
  assert.ok(matches(w('wild turkey'), { species: 'turkey' }));
  assert.ok(matches(w('Black bear'), { species: 'bear' }));
  assert.ok(matches(w('deer'), { species: 'mule deer' }) && matches(w('mule deer'), { species: 'deer' }));
  assert.ok(!matches(w('white-tailed deer'), { species: 'mule deer' }));
  assert.ok(matches(w('all'), { species: 'elk' }));
});

test('sign-in sends nobody to another site', (t) => {
  globalThis.location = { origin: 'https://site.example' };
  t.after(() => { delete globalThis.location; });
  for (const bad of ['//evil.example', '/\\evil.example', '/\t/evil.example', 'https://evil.example/']) assert.equal(safeNext(bad), '/account/', JSON.stringify(bad));
  assert.equal(safeNext('/pricing/?state=oregon'), '/pricing/?state=oregon');
});

test('compare link carries the hunter: home state or residency, and points', () => {
  assert.equal(whoQuery({ ...emptyFilters(), res: 'nonresident', pts: '4' }), '&res=nonresident&pts=4');
  assert.match(whoQuery({ ...emptyFilters(), home: 'OR', held: { 'CO~CO-PREF~elk': '5' } }), /^&home=OR&held=CO/);
  assert.equal(whoQuery(emptyFilters()), '');
});

test('point boxes with one name get what tells them apart', () => {
  const box = (id, residency) => ({ system: { system_id: id, agency_name: 'Bonus points', applies_to: { residency } }, species: 'elk' });
  assert.deepEqual(sameNames([box('A', 'resident'), box('B', 'nonresident')]).map((x) => x.sameName), ['residents', 'nonresidents']);
  assert.deepEqual(sameNames([box('A', 'both'), box('B', 'both')]).map((x) => x.sameName), ['A', 'B']);
  assert.equal(sameNames([box('A', 'both')])[0].sameName, undefined);
});

test('species names inside a sentence keep their capitals', () => {
  assert.equal(inWords('California bighorn sheep'), 'California bighorn sheep');
  assert.equal(inWords('Mule Deer'), 'mule deer');
});

test('Pro panel: "<1" is shown as printed, and reasons carry no notes to ourselves', () => {
  const el = { dataset: { agency: 'ADF&G' }, innerHTML: '' };
  render(el, { hunt: { odds: [{ residency: 'R', odds_year: 2026, applicants_first_choice: 900, tags_drawn_first_choice: 3, odds_pct_published: null, odds_pct_published_text: '<1' }], history: [], features: { harvest_success_published: 40, harvest_success_year: 2025 } } });
  assert.match(el.innerHTML, /&lt;1%/);
  assert.match(el.innerHTML, /as published, 2025/);
  render(el, { hunt: { odds: [{ residency: 'NR', odds_year: 2026, no_odds_reason: "Not open to nonresidents. ADF&G: ''." }], history: [] } });
  assert.match(el.innerHTML, /Not open to nonresidents\./);
  assert.doesNotMatch(el.innerHTML, /''|&#39;&#39;/);
});
