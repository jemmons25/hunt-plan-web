// /data-quality/ (src/data-quality-pages.mjs) and its record list (public/js/quality-core.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIELDS, auditLog, pages, recordsDoc, reportsOf, sourceState, stateQuality, tally } from '../src/data-quality-pages.mjs';
import { pageOf, pick } from '../public/js/quality-core.js';

const facts = (o = {}) => ({ season: true, units: true, weapon: true, bag: true, tags: true, price: true, source: true, draw: true, harvest: true, ...o });
const hunts = [
  { code: 'a', id: 'A', species: 'elk', name: 'One', facts: facts() },
  { code: 'b', id: 'B', species: 'elk', name: 'Two', facts: facts({ price: false, harvest: false }) },
  { code: 'c', id: 'C', species: 'deer', name: 'Three', facts: facts({ tags: null, draw: false }) },
];

test('counts: only required facts make a hunt incomplete; a fact that does not apply is not counted', () => {
  const q = tally('x', hunts);
  assert.deepEqual([q.hunts, q.complete, q.incomplete], [3, 2, 1]);
  assert.equal(q.of.tags, 2);
  assert.equal(q.missing.draw, 1);
});

test('the record list finds the same hunts the numbers count, page by page', () => {
  const q = tally('x', hunts);
  const doc = JSON.parse(JSON.stringify(recordsDoc(q, 'X')));
  assert.equal(pick([doc], 'any').length, q.incomplete);
  for (const [k] of FIELDS) assert.equal(pick([doc], k).length, q.missing[k], k);
  assert.deepEqual(pick([doc], 'price')[0].missing, ['Price', 'Harvest report']);
  const p = pageOf(Array.from({ length: 101 }), 9, 50);
  assert.deepEqual([p.page, p.pages, p.from, p.to], [3, 3, 101, 101]);
  assert.equal(pageOf([], 'x').from, 0);
});

test('reports: a missing report is only yes or no, never a figure', () => {
  const r = reportsOf({ kind: 'draw', species: 'elk', odds: [{ no_odds_reason: 'New hunt' }] }, { features: { harvest_success_published: 41.5 } }, 'utah');
  assert.deepEqual(r, { draw: false, harvest: true });
  assert.equal(reportsOf({ kind: 'general', odds: [] }, null, 'utah').draw, null);
});

test('sources and audit log', () => {
  const s = sourceState({ sources: [{ id: 'a' }, { id: 'b' }] }, { sources: { a: { last_checked: '2026-01-02', status: 'changed', review: { class: 'changed' } }, gone: { last_checked: '2026-01-01', review: { class: 'moved' } } } });
  assert.deepEqual([s.sources, s.checked, s.waiting.length, s.last], [2, 1, 1, '2026-01-02']);
  const log = auditLog({ runs: [{ at: '2026-01-03T01:00:00Z', kind: 'source check', checked: 1, counts: { unchanged: 1 } }], changelog: [{ date: '2026-01-05', state: 'x', summary: 's' }, { date: '2026-01-05', state: 'x', summary: 's' }] });
  assert.equal(log.length, 2);
  assert.equal(log[0].at, '2026-01-05');
});

test('discrepancies: every entry is whole, dated and links to the agency', () => {
  const { items } = JSON.parse(readFileSync(new URL('../data/registry/discrepancies.json', import.meta.url), 'utf8'));
  for (const d of items) {
    assert.ok([1, 2, 3].includes(d.priority));
    for (const k of ['state', 'record', 'ours', 'agency', 'status']) assert.ok(d[k], `${d.record} ${k}`);
    assert.match(d.url, /^https?:\/\//);
    assert.match(d.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(['open', 'asked', 'fixed'].includes(d.status));
  }
});

test('the page: not indexed, every link into the list names a real field, Idaho and Oregon counted', () => {
  const [p] = pages();
  assert.equal(p.noindex, true);
  assert.ok(stateQuality('oregon').hunts > 600);
  assert.ok(stateQuality('idaho').hunts > 800);
  const keys = new Set(['any', ...FIELDS.map(([k]) => k)]);
  const links = [...p.body.matchAll(/data-quality\/\?(?:state=[a-z-]+&amp;)?missing=(\w+)/g)];
  assert.ok(links.length > 5);
  for (const [, k] of links) assert.ok(keys.has(k), k);
  assert.ok(!/<script(?![^>]*src=)/.test(p.body));
  assert.ok(!/undefined|NaN|\[object/.test(p.body));
});
