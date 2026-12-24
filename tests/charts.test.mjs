// Chart markup and the figures behind the free charts (public/js/charts.js, src/chart-data.mjs; docs/CHARTS.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../public/js/charts.js';
import { bySpeciesGroup, chartHunts, deadlineChart, idfgLandChart, landChart, tagBinsBySpecies } from '../src/chart-data.mjs';
import { applyDeadlines } from '../src/deadlines-pages.mjs';
import { stateCtx } from '../src/hunt-common.mjs';
import { westernState } from '../src/western-data.mjs';

const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
const bars = (html) => [...html.matchAll(/class="ss-bar" style="left:([\d.]+)%;width:([\d.]+)%"/g)].map((m) => [Number(m[1]), Number(m[2])]);

test('tag bins: every whole number is in one bin, anything else in none', () => {
  assert.deepEqual([0, 5, 6, 10, 11, 100, 101, 500, 501, 9e4].map(C.tagBinOf), [0, 0, 1, 1, 2, 4, 5, 6, 7, 7]);
  assert.deepEqual([null, undefined, 'Unlimited', -1, NaN].map(C.tagBinOf), [-1, -1, -1, -1, -1]);
  assert.deepEqual(C.tagBins([3, 7, null, 7]), [1, 2, 0, 0, 0, 0, 0, 0]);
});

test('season strip: July first, one bar over New Year, two over July 1, none without both dates', () => {
  assert.deepEqual(bars(C.seasonStrip([{ start: day('2026-07-01'), end: day('2026-07-01') }]))[0][0], 0);
  assert.equal(bars(C.seasonStrip([{ start: day('2026-12-01'), end: day('2027-01-31') }])).length, 1);
  assert.equal(bars(C.seasonStrip([{ start: day('2026-06-15'), end: day('2026-07-15') }])).length, 2);
  assert.deepEqual(bars(C.seasonStrip([{ start: day('2026-07-01'), end: day('2027-06-30') }])), [[0, 100]]);
  assert.equal(C.seasonStrip([{ start: null, end: 5 }]), '');
  for (const [l, w] of bars(C.seasonStrip([{ start: day('2028-02-29'), end: day('2028-06-30') }]))) assert.ok(l + w <= 100.02);
});

test('a missing figure is never drawn as zero', () => {
  assert.ok(!C.barList([{ label: 'A', value: null }, { label: 'B', value: 2 }]).includes('>A<'));
  assert.match(C.columns([{ label: 'A', value: null }, { label: 'B', value: 2 }]), /Not published/);
  assert.equal(C.oddsColumns([{ points: 1, pct: null }, { points: 2, pct: 5 }]), '');
  const d = C.yearLines([{ name: 'R', cls: 'c-r', points: [{ year: 2021, value: 1 }, { year: 2022, value: null }, { year: 2023, value: 3 }] }], { label: 'x' });
  assert.equal((d.match(/yl-line[^>]* d="([^"]*)"/)[1].match(/M/g) || []).length, 2, 'the line breaks at the missing year');
});

test('chart text is escaped', () => {
  const html = C.barList([{ label: '<b>"x"</b>', value: 1 }]) + C.heatTable([{ label: '<i>', values: [1] }], ['<u>'], { caption: '<s>' });
  assert.ok(!/<(b|i|u|s)>/.test(html));
});

test('Oregon and Idaho: chart counts are the hunts the app shows', () => {
  for (const slug of ['oregon', 'idaho']) {
    const hunts = chartHunts(slug);
    assert.equal(hunts.length, stateCtx(slug).hunts.length);
    assert.equal(bySpeciesGroup(hunts).reduce((n, g) => n + g.list.length, 0), hunts.length);
    const bins = Object.values(tagBinsBySpecies(slug)).flat().reduce((a, b) => a + b, 0);
    assert.equal(bins, stateCtx(slug).hunts.filter((h) => typeof h.tags === 'number').length);
  }
});

test('Oregon land: the five parts are the dataset’s own percents and make the whole', () => {
  for (const u of stateCtx('oregon').units) {
    const html = landChart(u.landOwnership[0]);
    const sum = [...html.matchAll(/<strong>([\d.]+)%<\/strong>/g)].reduce((n, m) => n + Number(m[1]), 0);
    assert.ok(Math.abs(sum - 100) < 0.1, `${u.code}: ${sum}`);
  }
});

test('Idaho land: IDFG’s printed percents, small managers named as a sum', () => {
  const html = idfgLandChart([{ manager: 'U.S. Forest Service (USFS)', pct: 60, printed: '60.00%' }, { manager: 'Private', pct: 30, printed: '30.00%' }, { manager: 'Other', pct: 4, printed: '4%' }, { manager: 'U.S. Military', pct: 6, printed: '6%' }]);
  assert.match(html, /60\.00%/);
  assert.match(html, /2 other managers together <strong>10%/);
  assert.equal(landChart({ idfg_land_by_manager: [{ manager: 'Private', pct: 1 }], idfg_land_by_manager_usable: false }), '');
});

test('deadline chart: 12 months from now, last season’s dates left out', () => {
  const html = deadlineChart(['2027-01-05', '2027-01-20', '2026-02-01', '2028-01-01'], { now: new Date('2026-12-24T00:00:00Z') });
  assert.equal((html.match(/data-month=/g) || []).length, 12);
  assert.match(html, /January 2027: 2 deadlines/);
  assert.match(html, /November 2027: 0 deadlines/);
  assert.equal(deadlineChart([], {}), '');
  for (const d of applyDeadlines()) assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
});

test('western states: earlier hunt numbers are not counted', { skip: !westernState('new-mexico') && 'no western data' }, () => {
  assert.equal(chartHunts('new-mexico').length, westernState('new-mexico').hunts.filter((h) => h.current !== false).length);
});
