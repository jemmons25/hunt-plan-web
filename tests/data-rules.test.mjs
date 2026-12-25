// Comparing two versions of the hunt data (src/hunt-index.mjs) and the validation rules (src/data-rules.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { archiveRows, diffEmpty, diffMarkdown, diffState, indexText } from '../src/hunt-index.mjs';
import { RULES, checkAppHunt, checkDraws, checkDuplicates, checkFees, checkHunt, checkOdds, complete, factsOf, priceOnFile } from '../src/data-rules.mjs';

const row = (c, o = {}) => ({ c, id: c, sp: 'elk', u: ['1'], n: 'Hunt', y: 2026, k: 'draw', w: 'Rifle', b: 'One elk', s: [['2026-10-01', '2026-10-10']], t: [10, null, null], ...o });
const idx = (hunts, o = {}) => ({ slug: 'utah', years: ['2026'], count: hunts.length, fees: {}, draws: {}, hunts, ...o });
const many = (n) => Array.from({ length: n }, (_, i) => row(`h${i}`));

test('diff: added, removed, changed, fees and deadlines', () => {
  const d = diffState(idx([row('a'), row('b')], { fees: { f: { n: 'Tag', r: 'resident', a: 50, y: 2026 } }, draws: { d: { n: 'Draw', c: '2026-05-01' } } }), idx([row('a', { t: [12, null, null] }), row('c')], { fees: { f: { n: 'Tag', r: 'resident', a: 55, y: 2026 } }, draws: { d: { n: 'Draw', c: '2026-05-02' } } }));
  assert.deepEqual([d.added.map((h) => h.c), d.removed.map((h) => h.c)], [['c'], ['b']]);
  assert.deepEqual(d.changed[0].fields.map((f) => [f.field, f.was, f.now]), [['tags', '10', '12']]);
  assert.equal(d.fees.length, 1);
  assert.equal(d.draws.length, 1);
  assert.equal(diffEmpty(diffState(idx([row('a')]), idx([row('a')]))), true);
  assert.match(diffMarkdown([d]), /\| utah \| 2 \| 2 \| 1 \| 1 \| 1 \|/);
});

test('diff: same number on another animal or in other units is called out', () => {
  assert.equal(diffState(idx([row('a')]), idx([row('a', { sp: 'deer' })])).reused[0].why, 'species');
  assert.equal(diffState(idx([row('a')]), idx([row('a', { u: ['9'] })])).reused[0].why, 'units');
  assert.equal(diffState(idx([row('a', { u: ['1', '2'] })]), idx([row('a', { u: ['2'] })])).reused.length, 0);
});

test('diff: jumps are flagged but do not stop the sync', () => {
  const d = diffState(idx([row('a', { t: [10, null, null] }), row('b'), row('c')]), idx([row('a', { t: [1000, null, null] }), row('b', { t: null }), row('c', { s: [['2026-03-01', '2026-03-10']] })]));
  assert.equal(d.jumps.length, 3);
  assert.deepEqual(d.corrupt, []);
});

test('diff: clear corruption stops it: over 30% fewer hunts, a code used twice, tag numbers gone', () => {
  assert.equal(diffState(idx(many(100)), idx(many(70))).corrupt.length, 0);
  assert.equal(diffState(idx(many(100)), idx(many(69))).corrupt.length, 1);
  assert.equal(diffState(idx([row('a')]), idx([row('a'), row('a')])).corrupt.length, 1);
  assert.equal(diffState(idx(many(100)), idx([])).corrupt.length, 1);
  assert.match(diffState(idx(many(100)), idx(many(100).map((h) => ({ ...h, t: null })))).corrupt[0], /tag numbers/);
});

test('history: a row that leaves or moves to a new year is kept, once, and earlier rows stay', () => {
  const before = idx([row('a'), row('b')]);
  const after = idx([row('a', { y: 2027 })], { years: ['2027'] });
  const a = archiveRows(before, after, new Map(), '2027-01-02').get('2026');
  assert.deepEqual(a.hunts.map((h) => [h.c, h.until]), [['a', '2027-01-02'], ['b', '2027-01-02']]);
  assert.equal(archiveRows(before, after, new Map([['2026', a]]), '2028-01-01').get('2026').hunts.length, 2);
});

test('committed index: 12 states, one hunt a line, free facts only', () => {
  const dir = new URL('../data/registry/hunts/', import.meta.url);
  const files = readdirSync(dir);
  assert.equal(files.length, 12);
  const allowed = new Set(['c', 'id', 'sp', 'u', 'n', 'y', 'k', 'w', 'b', 's', 't', 'cur']);
  for (const f of files) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    const d = JSON.parse(text);
    assert.equal(indexText(d), text);
    assert.equal(new Set(d.hunts.map((h) => h.c)).size, d.hunts.length, f);
    for (const h of d.hunts) for (const k of Object.keys(h)) assert.ok(allowed.has(k), `${f} ${k}`);
  }
});

const hunt = (o = {}) => ({ code: 'a', hunt_id: 'EB1000', species: 'elk', units: ['1'], weapon: 'Rifle', bag_limit: 'One', kind: 'draw', year: 2026, season_dates: [{ open: '2026-10-01', close: '2026-10-10' }], tags_total: 5, tags_resident: null, tags_nonresident: null, draws: [{ draw_id: 'D' }], lines: [{ _ref: 'r', source: { file: 'f.pdf', line: 'x' } }], ...o });
const rules = (l) => [...new Set(l.map((f) => f.rule))].sort();
const opts = { drawIds: new Set(['D']), regYears: new Set([2026]), urls: new Set(['f.pdf']) };

test('rules: a good hunt has no findings; each fault is named', () => {
  assert.deepEqual(rules(checkHunt('utah', hunt(), opts)), []);
  const one = (o, rule) => assert.ok(rules(checkHunt('utah', hunt(o), opts)).includes(rule), rule);
  one({ season_dates: [{ open: '2026-02-30', close: null }] }, 'date-invalid');
  one({ season_dates: [{ open: '2026-10-10', close: '2026-10-01' }] }, 'season-reversed');
  one({ tags_total: -1 }, 'tags-invalid');
  one({ tags_total: 0 }, 'tags-zero');
  one({ tags_total: null }, 'tags-missing');
  one({ tags_resident: 4, tags_nonresident: 4 }, 'tags-sum');
  one({ hunt_id: '??' }, 'code-format');
  one({ year: 2025 }, 'year-mixed');
  one({ lines: [{ _ref: 'r', source: {} }] }, 'source-missing');
  one({ draws: [{ draw_id: 'Z' }] }, 'draw-unknown');
  one({ weapon: null }, 'fact-missing');
});

test('rules: duplicates, deadlines without a year, fees without an amount', () => {
  assert.deepEqual(rules(checkDuplicates('utah', [hunt(), hunt()])), ['code-twice', 'line-twice']);
  assert.ok(rules(checkDraws('utah', [{ draw_id: 'D', kind: 'draw', season_year: 2026, apply_close: { date: null, text: 'April 23' } }])).includes('deadline-year'));
  assert.ok(rules(checkDraws('utah', [{ draw_id: 'D', kind: 'draw', season_year: 2026, apply_open: { date: '2026-05-01' }, apply_close: { date: '2026-04-01' } }])).includes('deadline-order'));
  assert.ok(rules(checkFees('utah', [{ cost_id: 'x', amount: null, residency: 'both' }], [])).includes('fee-amount'));
  assert.ok(rules(checkFees('utah', [], [{ draw_id: 'D', kind: 'draw' }])).includes('fee-draw'));
});

test('rules: 0% where nobody applied is named and the finding repeats no figure', () => {
  const f = checkOdds('nevada', { code: 'a', odds: [{ residency: 'R', applicants_first_choice: 0, odds_pct_published: 0 }, { residency: 'NR', applicants_first_choice: 987, tags_drawn_first_choice: 988 }] });
  assert.deepEqual(rules(f), ['odds-invalid', 'zero-nobody']);
  assert.ok(!/98[78]/.test(JSON.stringify(f)));
  for (const x of f) assert.ok(RULES[x.rule]);
});

test('an app hunt with fewer tags drawn than applied for passes; the reverse does not', () => {
  const h = { huntCode: '112', name: 'x', species: 'Deer', units: ['1'], weapon: 'Any', bagLimit: 'One', seasonStart: '2026-10-01', seasonEnd: '2026-10-05', tags: 5, year: 2026, sourceIds: ['s'], details: { isGeneral: false, sourceFile: 'f.pdf' }, applicants: { total: 5 }, successful: { total: 5 } };
  assert.deepEqual(checkAppHunt('oregon', h, { year: 2026 }), []);
  assert.deepEqual(rules(checkAppHunt('oregon', { ...h, successful: { total: 6 } }, { year: 2026 })), ['odds-invalid']);
});

test('facts: a price must fit every hunter the hunt is open to; a missing tag number is a gap only for a draw', () => {
  const costs = [{ cost_id: 'T', item: 'tag', species: 'elk', residency: 'resident', amount: 50, required_for: ['D'] }];
  const bundle = { state: 'UT', planner: { costs }, drawsById: new Map() };
  assert.deepEqual(priceOnFile(hunt(), bundle).missing, ['nonresident']);
  costs.push({ ...costs[0], cost_id: 'N', residency: 'nonresident' });
  assert.ok(complete(factsOf(hunt(), { bundle, urls: opts.urls })));
  assert.equal(factsOf(hunt({ kind: 'general', tags_total: null }), { bundle }).tags, null);
  assert.equal(factsOf(hunt({ tags_total: null }), { bundle }).tags, false);
});
