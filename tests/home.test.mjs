// The home page's figures (src/charts-home.mjs, public/js/home-map.js): the map counts what the Hunt Finder lists, and
// the quoted agency line is one that may be public.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNDATED, finderHref, mapStep, mapView } from '../public/js/home-map.js';
import { parseFilters } from '../public/js/finder-core.js';
import { featuredTour, mapCounts, pointTable, tracedLine, tracedLineHtml, westMap } from '../src/charts-home.mjs';
import { chartHunts } from '../src/chart-data.mjs';
import { westernHunt, westernState } from '../src/western-data.mjs';
import { lineHasPaidText } from '../src/western-fields.mjs';
import { LIVE_STATES } from '../src/states.mjs';

const slugs = LIVE_STATES.map((s) => s.slug);

test('map view: a month counts that month only and says how many hunts have no dates', () => {
  const row = (total, sep, undated) => Object.assign(Array(14).fill(0), { 0: total, 9: sep, [UNDATED]: undated });
  const counts = { '': { a: row(10, 4, 2), b: row(2, 0, 1) } };
  assert.deepEqual(mapView(counts, '', ''), { rows: [{ slug: 'a', n: 10, step: 5 }, { slug: 'b', n: 2, step: 2 }], total: 12, undated: 0 });
  assert.deepEqual(mapView(counts, '', '9'), { rows: [{ slug: 'a', n: 4, step: 5 }, { slug: 'b', n: 0, step: 0 }], total: 4, undated: 3 });
  assert.equal(mapStep(0, 0), 0);
});

test('map links are Hunt Finder filters', () => {
  const href = finderHref({ slug: 'colorado', species: 'bighorn sheep', month: '9' });
  const f = parseFilters(new URL(href, 'https://x.test').searchParams, slugs);
  assert.deepEqual([f.states, f.species, f.months], [['colorado'], 'bighorn sheep', [9]]);
  assert.equal(finderHref(), '/hunts/');
});

test('map counts are the counts of the hunt rows', { skip: !chartHunts('colorado').length }, () => {
  const m = mapCounts();
  assert.equal(m.states.length, LIVE_STATES.filter((s) => chartHunts(s.slug).length).length, 'every state with hunts is on the map');
  assert.equal(m.total, slugs.reduce((n, s) => n + chartHunts(s).length, 0));
  for (const x of m.species) {
    assert.equal(parseFilters(new URLSearchParams({ species: x.key })).species, x.key, 'the Finder knows the species');
    assert.equal(mapView(m.counts, x.key, '').total, x.n);
  }
  assert.equal(m.counts.elk.colorado[9], chartHunts('colorado').filter((h) => h.group === 'Elk' && h.months.includes(9)).length);
  const html = westMap(m);
  assert.equal((html.match(/class="wm-state/g) || []).length, m.states.length);
  assert.ok(!/<script|<style/.test(html));
});

test('the quoted agency line is public and holds each figure shown', { skip: !westernState('arizona') }, () => {
  const t = tracedLine();
  assert.ok(t);
  const h = westernHunt(t.slug, t.path.split('/')[2]);
  assert.equal(h.lines[0].source.line.trim(), t.line);
  assert.equal(t.pieces.map((p) => p.text).join(''), t.line, 'the line is quoted whole and unchanged');
  assert.ok(!lineHasPaidText(t.slug, t.line));
  assert.deepEqual(t.pieces.filter((p) => p.mark).map((p) => p.text), [h.season_dates[0].text, h.bag_limit, String(h.tags_total)]);
  assert.equal(tracedLineHtml(null), '');
});

test('point table: only the kinds the records name, extra words kept', () => {
  const html = pointTable([
    { slug: 'a', name: 'A', kinds: ['Bonus points (squared)', 'No points'] },
    { slug: 'b', name: 'B', kinds: ['Preference points', 'Preference and random (hybrid)'] },
    { slug: 'c', name: 'C', kinds: null },
  ], (s) => `/${s}/`);
  assert.equal((html.match(/pt-dot/g) || []).length, 3);
  assert.match(html, /squared/);
  assert.match(html, /B also runs: preference and random \(hybrid\)/);
  assert.ok(!html.includes('/c/'));
});

test('the featured tour is one of the app’s own and its part has no odds', () => {
  const t = featuredTour();
  if (t) assert.ok(t.part.title === 'The Land' && /^https:/.test(t.part.url) && t.href.startsWith('/oregon/'));
});
