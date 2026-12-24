// The split bars, state picker and draw-number chart (src/charts-states.mjs, public/js/states-ui.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitKind, splitOf, splitHtml, splitRows, entryRows } from '../src/charts-states.mjs';
import { deadlineText, drawNumbers, nextDate, readDates, tileShade } from '../public/js/states-ui.js';
import { LIVE_STATES } from '../src/states.mjs';
import { westernManifest, westernState } from '../src/western-data.mjs';
import { pages, openDeadlines } from '../src/state-pages.mjs';

const skip = westernManifest() ? false : 'western cache missing';
const sys = (split, kind = 'bonus') => splitOf({ kind, how_tags_are_split: split });

test('"up to" is a ceiling and the unsaid rest carries no number', () => {
  for (const line of [{ share_pct: 20, share_is_maximum: true, by: 'points_rank' }, { share_pct: 20, share_qualifier: 'up to', by: 'points_rank' }]) {
    const { parts } = sys([line]);
    assert.equal(parts[0].printed, 'Up to 20%');
    assert.match(parts[0].cls, /dw-max/);
    assert.deepEqual(parts[1], { label: 'The rest', cls: 'dw-rest', value: 80, printed: 'no percent published' });
    assert.ok(!splitHtml({ parts, quotas: [] }).includes('80%</strong>'), 'the remainder is never printed as a figure');
  }
});

test('the rest is named only when the record names it', () => {
  assert.deepEqual(sys([{ quota: 1, by_points: 0, random: 1 }, { quota: '4 or more', share_pct: 75, by: 'points_rank', rest: 'random_no_points' }], 'preference').parts.map((p) => [p.cls, p.printed]), [['dw-points', '75%'], ['dw-random', 'The rest']]);
  assert.equal(sys([{ share_pct: 20, share_qualifier: 'up to', by: 'random_min_5_points' }, { share_pct: null, by: 'points_rank', note: 'the rest of the licenses go by points' }], 'hybrid').parts[1].cls, 'dw-points');
  // Youth share, then "100% of the permits left": not 120%, and the rest is not given to one group.
  const ut = sys([{ share_pct: null, by: 'lifetime_license_holders_first' }, { share_pct: 20, by: 'youth_reserved' }, { share_pct: 100, by: 'points_rank', of: 'the permits left', share_qualifier: 'the permits left after the youth share' }], 'preference');
  assert.deepEqual(ut.parts.map((p) => p.cls), ['dw-youth', 'dw-rest']);
  assert.match(ut.notes.join(' '), /after the youth share go to the most points first/);
});

test('no published share means words, not a bar; an unknown method is never colored', () => {
  assert.deepEqual(sys([{ share_pct: null, by: 'random_weighted_by_squared_points', agency_words: 'Squared.' }]).parts, []);
  assert.equal(splitOf({ kind: 'weighted', how_tags_are_split: null, how_tags_are_split_null_reason: 'No share is printed.' }).text, 'No share is printed.');
  assert.equal(splitKind('something_new', 'bonus'), null);
  assert.deepEqual(sys([{ share_pct: 70, by: 'points_rank' }, { share_pct: 70, by: 'random' }]).parts, [], 'over 100% is not drawn');
});

test('every state has its drawings, each bar is one whole, and every figure is in the records', { skip }, () => {
  for (const s of LIVE_STATES) {
    const rows = splitRows(s);
    assert.ok(rows.length, s.slug);
    const src = s.slug === 'oregon' ? JSON.stringify(s.drawFacts) : JSON.stringify(westernState(s.slug).plannerPublic.point_systems);
    for (const r of rows) {
      assert.ok(r.species.length, `${s.slug} ${r.name}: species`);
      assert.ok(r.parts.length || r.text, `${s.slug} ${r.name}: a bar or words`);
      if (r.parts.length) assert.equal(r.parts.reduce((n, p) => n + p.value, 0), 100, `${s.slug} ${r.name}`);
      for (const p of r.parts) for (const n of p.printed.match(/\d+/g) || []) assert.ok(src.includes(s.slug === 'oregon' ? `${n}%` : `"share_pct":${n}`), `${s.slug}: ${n}% is published`);
    }
  }
});

test('draw numbers follow the printed formulas', { skip }, () => {
  assert.equal(drawNumbers({ square: true, per: 1, add: 0, plus: 1 }, 5), 26);
  assert.equal(drawNumbers({ square: false, per: 1, add: 0, plus: 1 }, 5), 6);
  assert.equal(drawNumbers({ square: true, per: 1, add: 0, plus: 1 }, 0), 1);
  const rows = entryRows(LIVE_STATES);
  assert.ok(rows.length && rows.every((r) => westernState(r.s.slug).plannerPublic.point_systems.some((p) => p.entries_formula)));
});

test('dates and shades', () => {
  const list = readDates('2027-01-25|wild turkey;2027-02-15|elk');
  assert.equal(deadlineText(nextDate(list, '2027-01-26')), 'Feb 15, 2027 (elk)');
  assert.equal(deadlineText(nextDate(list, '2027-01-25')), 'Jan 25, 2027 (wild turkey)');
  assert.equal(deadlineText(nextDate(list, '2028-01-01')), 'Not published yet');
  assert.deepEqual([tileShade(0, 10), tileShade(1, 100), tileShade(10, 10)], [0, 1, 4]);
});

test('pages: one id each, headings in order, deadlines only from draws open to nonresidents', { skip }, () => {
  for (const p of pages().slice(0, 2)) {
    const ids = [...p.body.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `/${p.path} ids: ${ids.filter((x, i) => ids.indexOf(x) !== i)}`);
    let last = 1;
    for (const m of p.body.matchAll(/<h([1-6])\b/g)) {
      assert.ok(+m[1] <= last + 1, `/${p.path}: h${m[1]} after h${last}`);
      last = +m[1];
    }
  }
  for (const s of LIVE_STATES) for (const d of openDeadlines(s.slug)) assert.ok(westernState(s.slug).draws.some((r) => r.residency !== 'R' && /draw/.test(r.kind) && JSON.stringify(r).includes(d.date)), `${s.slug} ${d.date}`);
});
