// The deadlines and full prices shown for the animal a hunter picks: the plan's first table and the Hunt Finder's strip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compactDraw, nextDates, seriesOf, sortDay, whenHTML } from '../public/js/species-dates.js';
import { antlerlessOnly, hasTagPrice, insteadOf, mixSuggestions, pricesByDraw, readyBundle } from '../public/js/western-plan-lib.js';
import { evaluateHunt } from '../engine/western/index.js';
import { speciesGroup, speciesMatches } from '../engine/western/normalize.js';

const today = '2026-12-25';
const draw = (id, y, x = {}) => compactDraw({ draw_id: id, name: x.name || 'Elk drawing', kind: x.kind || 'draw', residency: x.res || 'both', season_year: y, species: x.species || ['elk'],
  apply_open: { date: x.open || null }, apply_close: { date: x.close || null, as_printed: x.printed || null }, landowners_only: x.landowners || false }, speciesGroup);

test('a published date ahead wins, and is marked open only inside its dates', () => {
  const rows = nextDates([draw('A-2026', 2026, { close: '2026-04-01' }), draw('A-2027', 2027, { open: '2027-02-05', close: '2027-02-15' }), draw('B-2026', 2026, { open: '2026-07-01', close: '2026-12-31' })], { species: 'elk', res: 'NR', today });
  assert.deepEqual(rows.map((r) => [r.key, r.status, r.close]), [['B', 'open', '2026-12-31'], ['A', 'ahead', '2027-02-15']]);
  assert.match(whenHTML(rows[0], today), /Open now, 6 days left/);
});

test('a date that is not out is never moved to next year', () => {
  const [printed] = nextDates([draw('A-2026', 2026, { close: '2026-04-01' }), draw('A-2027', 2027, { printed: 'April 1' })], { species: 'elk', today });
  assert.equal(printed.status, 'printed');
  assert.match(whenHTML(printed, today), /<strong>April 1<\/strong>.*isn’t posted yet.*Apr 1, 2026/);
  const [last] = nextDates([draw('A-2026', 2026, { close: '2026-04-07' })], { species: 'elk', today });
  assert.equal(last.status, 'last');
  assert.doesNotMatch(whenHTML(last, today), /2027/);
});

test('only the picked animal and residency; special drawings are marked; application periods stay apart', () => {
  const rows = nextDates([draw('E-2026', 2026, { close: '2027-01-02' }), draw('D-2026', 2026, { species: ['mule deer'], close: '2027-01-02' }), draw('R-2026', 2026, { res: 'R', close: '2027-01-02' }), draw('L-2026', 2026, { landowners: true, close: '2027-01-02' })], { species: 'elk', res: 'NR', today });
  assert.deepEqual(rows.map((r) => [r.key, r.special]), [['E', 0], ['L', 2]]);
  assert.notEqual(seriesOf('ID-NR-GENERAL-2027-1'), seriesOf('ID-NR-GENERAL-2027-2'));
  assert.equal(seriesOf('MT-ELK-B-2026'), seriesOf('MT-ELK-B-2027'));
  assert.equal(sortDay('Apply by May 15', today), '2027-05-15');
});

test('antlerless-only is read from the hunt’s own words', () => {
  assert.equal(antlerlessOnly({ name: 'Antlerless Elk' }), true);
  assert.equal(antlerlessOnly({ name: 'Shamrock Hills', season_dates: [{ limitations: 'Antlerless elk' }, { limitations: 'Cow or calf valid in the entire area' }] }), true, 'Wyoming');
  assert.equal(antlerlessOnly({ name: 'Green Mountain', season_dates: [{ limitations: 'Any elk' }, { limitations: 'Antlerless elk' }] }), false);
  assert.equal(antlerlessOnly({ name: 'Unit 15: Bow', bag_limit: 'A' }), true, 'New Mexico');
  assert.equal(antlerlessOnly({ name: 'Brow-tined Bull or Antlerless Elk' }), false);
  assert.equal(antlerlessOnly({ name: 'Either-sex Elk' }), false);
  assert.equal(antlerlessOnly({ name: 'Elk', bag_limit: 'Antlered only' }), false);
});

// Montana's 2026 printed fees (FWP deer, elk and antelope regulations, PDF pages 10 and 11).
const cost = (id, item, amount, required_for, quote, species = null) => ({ cost_id: id, residency: 'nonresident', item, amount, species, required_for, source: { quote } });
function montana() {
  const hunt = (id, name, draw_id, ids) => ({ record_id: `MT:${id}:elk`, join_key: id, hunt_id: id, name, species: 'elk', species_group: 'elk', state: 'MT', year: 2026, units: [], weapon: null, weapons: [], season_dates: [], refs: { hunts: [] }, odds: { R: [], NR: [], both: [], combined: [], other: [] }, draws: [{ draw_id, residency: 'NR' }], features: { cost_ids: { nonresident: ids } } });
  const hunts = [hunt('100-general-elk-1', 'Brow-tined Bull Elk', 'MT-NR-COMBO-2026', ['C', 'B', 'BIG', 'ELK']), hunt('004-00', 'Antlerless Elk', 'MT-ELK-B-2026', ['C', 'B', 'DRAWN', 'COUNTER'])];
  const drawsById = new Map(['MT-NR-COMBO-2026', 'MT-ELK-B-2026'].map((d) => [d, { draw_id: d, name: d, kind: 'draw', season_year: 2026, residency: 'NR', species: ['elk'] }]));
  return readyBundle({ state: 'MT', agency: 'Montana Fish, Wildlife & Parks', hunts, huntsById: new Map(hunts.map((h) => [h.record_id, h])), drawsById, history: [], report: { missing: [], problems: [] },
    planner: { point_systems: [], history: [], costs: [
      cost('C', 'license', 10, ['every hunting license or drawing (prerequisite)'], 'Conservation License $8.00 $4.00 $8.00 $10.00 Prerequisite.'),
      cost('B', 'license', 50, ['hunting or applying for a permit or license (prerequisite)'], 'Base Hunting License $10.00 $10.00 $10.00 $50.00'),
      cost('BIG', 'license', 1312, ['nonresident general deer and elk hunts'], 'Big Game Combination- Drawing $1,312.00 April 1', 'deer and elk'),
      cost('ELK', 'license', 1112, ['nonresident general elk hunts'], 'Elk Combination- Drawing $1,112.00 April 1', 'elk'),
      cost('FEE', 'application fee', 5, ['each license or permit you apply for (deer, elk, antelope booklet)'], 'all applications require a nonrefundable $5 application fee'),
      cost('DRAWN', 'tag', 275, ['Elk B License (drawing)'], '', 'elk'), cost('COUNTER', 'tag', 270, ['Elk B License (over the counter)'], '', 'elk')] } });
}

test('Montana bull elk costs a combination license; the cow tag is priced once and marked', () => {
  const prices = pricesByDraw(montana(), { id: 'h', home_state: 'OR', weapons: ['rifle'], points: {} }, 'elk', today, { evaluateHunt, speciesMatches, seriesOf });
  const [bull] = prices.get('MT-NR-COMBO').prices;
  assert.equal(bull.low, 1177);
  assert.equal(bull.antlerless, false);
  assert.deepEqual(bull.items.map((x) => x.name), ['Elk Combination', 'Base Hunting License', 'Conservation License', 'Combination license application fee (deer and elk)']);
  assert.deepEqual(bull.instead, [{ name: 'Big Game Combination (deer and elk)', amount: 1312, total: 1377 }]);
  const [cow] = prices.get('MT-ELK-B').prices;
  assert.deepEqual([cow.low, cow.antlerless], [330, true]);
});

test('licenses alone are not a full price', () => {
  const c = (items) => ({ known: true, items, or_instead: [], to_apply: { total: 0 }, if_drawn: { total: 0 } });
  assert.equal(hasTagPrice(c([{ item: 'license', name: 'Game-Hunting License', amount: 90 }]), 'elk'), false);
  assert.equal(hasTagPrice(c([{ item: 'license', name: 'Elk License', amount: 685.6 }]), 'elk'), true);
  assert.deepEqual(insteadOf({ known: false }), []);
});

test('suggestions are not all cow tags where other hunts exist', () => {
  const ranked = [1, 2, 3, 4, 5, 6].map((n) => ({ state: 'MT', species: 'elk', record_id: String(n), cow: n < 5 }));
  assert.deepEqual(mixSuggestions(ranked, (x) => x.cow).map((x) => x.record_id), ['1', '5', '6']);
  assert.deepEqual(mixSuggestions(ranked.slice(0, 4), (x) => x.cow).map((x) => x.record_id), ['1', '2', '3']);
});
