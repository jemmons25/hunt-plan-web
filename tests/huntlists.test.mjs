// The hunt lists' sort keys, filters and charts (src/charts-huntlists.mjs, public/js/huntlists-table.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appFacts, dateOnlyRanges, listTools, seasonAttr, speciesCharts, speciesIndex, tagAttr, weaponMonths, weaponOptions, westernFacts, westernTagKey } from '../src/charts-huntlists.mjs';
import { compareRows, matchesText, monthSpan, parseSpans, seasonKey, stripGradient, tagKey } from '../public/js/huntlists-table.js';
import { huntPages } from '../src/hunt-pages.mjs';
import { nameOrArea, pages as westernLists } from '../src/western-hunt-pages.mjs';
import { westernSlugs, westernState } from '../src/western-data.mjs';
import { tagsSummary } from '../src/western-hunt-render.mjs';

const order = (keys, dir) => keys.map((key, i) => ({ key, i })).sort((a, b) => compareRows(a, b, dir)).map((x) => x.key);

test('sort: a missing figure is last both ways and never zero, unlimited is above every number, ties keep their order', () => {
  const keys = [['', '12'], ['', 'Not published'], ['u', 'Unlimited'], ['', '0'], ['', '1,250'], ['', 'GEN']].map(([d, t]) => tagKey(d, t));
  assert.deepEqual(keys, [12, null, Infinity, 0, 1250, null]);
  assert.deepEqual(order(keys, 1), [0, 12, 1250, Infinity, null, null]);
  assert.deepEqual(order(keys, -1), [Infinity, 1250, 12, 0, null, null]);
  const same = [{ key: 5, i: 0 }, { key: 5, i: 1 }, { key: null, i: 2 }, { key: null, i: 3 }];
  assert.deepEqual([...same].reverse().sort((a, b) => compareRows(a, b, -1)).map((x) => x.i), [0, 1, 2, 3]);
  assert.deepEqual(order(['Unit 10', 'Unit 9', null, 'alder'], 1), ['alder', 'Unit 9', 'Unit 10', null]);
});

test('tag keys: separate figures rank by the largest one and are never added', () => {
  assert.equal(westernTagKey({ tags_total: 40, tags_resident: 30, tags_nonresident: 10 }), 40);
  assert.equal(westernTagKey({ tags_resident: 30, tags_nonresident: 10 }), 30);
  assert.equal(westernTagKey({ tags_resident: null, tags_nonresident: 10 }), 10);
  assert.equal(westernTagKey({ tags_as_printed: 'UNL' }), 'u');
  assert.equal(westernTagKey({ tags_basis: 'by_line', lines: [{ tags_total: 3 }, { tags_total: 28 }, { tags_total: 31, extra: { is_whole_hunt_total: true } }] }), 28);
  assert.equal(westernTagKey({}), null);
  assert.equal(tagAttr({ tagKey: 1250 }, '1,250'), '', 'no attribute when the text is the key');
  assert.equal(tagAttr({ tagKey: 28 }, '3 / 28 (differs by line)'), ' data-t="28"');
  assert.equal(tagAttr({ tagKey: null }, 'Not published'), '');
});

test('seasons: July first, New Year in one piece, words that are not dates are left unread', () => {
  const f = (season_dates, weapon = 'archery') => westernFacts({ season_dates, weapon, year: 2026 });
  assert.equal(seasonAttr(f([{ open: '2026-12-15', close: '2027-01-15' }, { open: '2026-07-01', close: '2026-07-31' }])), ' data-s="0-30,167-198"');
  assert.equal(seasonAttr(f([{ open: '2026-04-15', close: '2026-05-31' }])), ' data-s="288-334"');
  assert.equal(seasonAttr(f([{ open: '2026-01-01', close: '2026-12-31' }])), ' data-s="0-364"');
  assert.equal(seasonAttr(f([{ text: 'may be announced' }])), '');
  const cal = f([{ open: '2026-08-15', close: '2026-09-06' }, { close: '2026-12-27', text: 'opens with the general deer season and extends through December 27' }]);
  assert.equal(cal.partial, true);
  assert.equal(seasonAttr(cal), ' data-s="45-67~"');
  for (const t of ['Aug 10 – Sept 20', 'Mar. 28 - May 25, 2026', 'no closed season', 'One bear : Sept 1 – Nov 30 OR: Mar 1 – June 15']) assert.ok(dateOnlyRanges(t, 2026), t);
  for (const t of ['See ODFW regulations', 'Residents only: Aug 10 – Sept 20', 'Aug 15-Sept 4 (closed to archery)', '']) assert.equal(dateOnlyRanges(t, 2026), null, t);
  assert.deepEqual(parseSpans('45-67,100-110~'), { spans: [[45, 67], [100, 110]], partial: true });
  assert.equal(seasonKey([]), null);
  assert.ok(seasonKey([[350, 10]]) > seasonKey([[63, 91]]), 'a season over July 1 starts in June');
  assert.deepEqual([...Array(12).keys()].filter((i) => monthSpan([350, 10], i)), [0, 11]);
  assert.deepEqual([...Array(12).keys()].filter((i) => monthSpan([62, 91], i)), [2], 'September only');
  assert.match(stripGradient([[63, 91]]), /#c07a24 17\.3% 25\.2%/);
});

test('search: every word, and hunt numbers with or without dashes', () => {
  const hay = 'e-e-001-o1-a unit 1 cold springs archery';
  assert.ok(matchesText(hay, 'ee001o1a', 'cold ARCH') && matchesText(hay, 'ee001o1a', 'EE001') && matchesText(hay, 'ee001o1a', ''));
  assert.ok(!matchesText(hay, 'ee001o1a', 'cold rifle'));
});

test('weapons: a season row’s own weapon counts, agency words with no class keep their words', () => {
  const rec = westernFacts({ weapon: 'archery / any legal weapon', season_dates: [{ open: '2026-09-05', close: '2026-10-18', weapon: 'archery' }, { open: '2026-10-24', close: '2026-11-29', weapon: 'any legal weapon' }] });
  const rows = weaponMonths([rec]);
  assert.deepEqual(rows.map((r) => [r.label, r.values.slice(0, 6)]), [['Rifle / any legal weapon', [0, 0, 0, 1, 1, 0]], ['Archery', [0, 0, 1, 1, 0, 0]]]);
  assert.deepEqual(weaponOptions(['archery', 'archery / muzzleloader', 'season choice', null]).map((o) => o.label), ['Archery', 'Muzzleloader', 'Season choice', 'Weapon not published']);
  const o = appFacts({ id: 'x', year: 2026, details: { seasonDatesText: 'Aug. 29 - Sep. 27' } }, { slug: 'oregon' }, { weapon: 'Archery', tagText: 'GEN' });
  assert.equal(seasonAttr(o), ' data-s="59-88"');
  assert.equal(o.tagKey, null);
});

test('charts: escaped, blank below the minimum, a species with no dates says so', () => {
  const none = westernFacts({ season_dates: [{ text: 'See regulations' }] });
  assert.equal(speciesCharts({ recs: [none], label: 'elk' }), '');
  const html = speciesIndex([{ label: '<b>Elk', href: '#elk', count: 1, recs: [none] }], { state: 'Oregon' });
  assert.ok(html.includes('&lt;b&gt;Elk') && !html.includes('<b>'));
  assert.match(html, /No plain calendar dates/);
  assert.equal(listTools([none]), '', 'no filter bar on a very short list');
});

test('every list row: season and tag cells carry a key or print none', () => {
  const lists = [...huntPages().filter((p) => /^[a-z]+\/hunts\/$/.test(p.path)), ...westernLists()];
  for (const p of lists) {
    const body = p.body;
    assert.equal((body.match(/id="hl-tools"/g) || []).length <= 1, true, p.path);
    const ids = [...body.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${p.path}: ids are unique`);
    for (const m of body.matchAll(/data-for="([^"]+)"/g)) assert.ok(ids.includes(m[1]), `${p.path}: table heading ${m[1]}`);
    const table = body.split('<table class="table').slice(1).join('');
    for (const m of table.matchAll(/<td data-s="([^"]*)"/g)) assert.match(m[1], /^\d+-\d+(,\d+-\d+)*~?$/, p.path);
    // A weapon choice must match the printed cells exactly.
    const cells = new Set([...table.matchAll(/<tr><td>(.*?)<\/tr>/g)].map((m) => m[1].split('</td><td')[2].replace(/^>/, '').replace('</td>', '')));
    const opts = new Set([...body.matchAll(/data-w="([^"]*)"/g)].flatMap((m) => m[1].split('|')));
    if (opts.size) assert.deepEqual([...cells].sort(), [...opts].sort(), `${p.path}: weapon choices`);
  }
});

test('western tags: a hunt that prints a number has a key, one that prints none has none', { skip: !westernSlugs().some(westernState) && 'no western data' }, () => {
  for (const slug of westernSlugs()) for (const h of (westernState(slug) || { hunts: [] }).hunts) assert.equal(westernTagKey(h) === null, tagsSummary(h) === 'Not published', `${slug} ${h.code}: ${tagsSummary(h)}`);
});

test('a hunt the agency gives no name shows its units, never an empty cell', { skip: !westernState('colorado') && 'no western data' }, () => {
  const c = westernState('colorado').hunts;
  assert.match(nameOrArea('colorado', c.find((h) => h.code === 'dm080o3r')), /^\w+s 80, 81(?:, [a-z ]+)?$/);
  for (const h of c) assert.ok(nameOrArea('colorado', h).trim(), h.code);
});
