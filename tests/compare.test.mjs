// /compare/: links, hunt numbers, the season axis, cost bars, the browser's compare list and named comparisons, on real hunts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { costsDoc, setOregonHunts } from '../src/costs-data.mjs';
import { factsDoc, pages, westernRows } from '../src/compare-pages.mjs';
import { costForHunt } from '../public/js/costs.js';
import { codeKey, costParts, findHunts, heldIn, joined, levelRows, overlaps, picksFrom, pointBoxes, readNamed, refOf, seasonRanges, timeline, withNamed } from '../public/js/compare-core.js';
import { costBar, costChart, seasonChart } from '../public/js/compare-view.js';
import { compareHref, getCompare, setCompare } from '../public/js/lib.js';
import { levelOf } from '../public/js/finder-core.js';

const SLUGS = ['oregon', 'idaho', 'montana', 'california', 'wyoming', 'colorado', 'arizona', 'washington'];
const planner = existsSync(new URL('../.cache/western-planner/montana/meta.json', import.meta.url));
const skip = planner ? false : 'no western data in this checkout';
const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
const r = (a, b) => ({ start: day(a), end: day(b) });

test('links: new and old forms, bad parts dropped, four at most', () => {
  const p = picksFrom('?h=montana/410-21,idaho/1001,texas/9,montana/410-21,oregon/464,california/464,wyoming/301', SLUGS);
  assert.deepEqual(p.map((x) => `${x.state}/${x.code}`), ['montana/410-21', 'idaho/1001', 'oregon/464', 'california/464']);
  assert.equal(p[0].id, 'w:montana:410-21');
  assert.equal(p[1].id, null, 'the year comes from the list, never guessed');
  assert.deepEqual(picksFrom('?ids=w:montana:410-21,idaho-2025-1001', SLUGS).map((x) => [x.state, x.code, x.year]), [['montana', '410-21', undefined], ['idaho', '1001', 2025]]);
  assert.deepEqual(picksFrom('?h=montana/%3Cscript%3E', SLUGS).map((x) => x.code), ['script']);
  assert.equal(refOf('nonsense'), null);
  assert.equal(codeKey('DE 001-1M'), 'de-001-1m');
});

test('compareHref and picksFrom agree', () => {
  const href = compareHref([{ id: 'w:montana:410-21', state: 'montana' }, { id: 'idaho-2026-1001', state: 'idaho' }]);
  assert.match(href, /^\/compare\/\?h=/);
  assert.deepEqual(picksFrom(href.slice(href.indexOf('?')), SLUGS).map((x) => `${x.state}/${x.code}`), ['montana/410-21', 'idaho/1001']);
});

test('the list moves from sessionStorage to localStorage once', () => {
  const box = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const old = [globalThis.localStorage, globalThis.sessionStorage];
  Object.defineProperty(globalThis, 'localStorage', { value: box(), configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: box(), configurable: true, writable: true });
  try {
    sessionStorage.setItem('hp_compare', JSON.stringify([{ id: 'w:montana:410-21', state: 'montana' }]));
    assert.deepEqual(getCompare().map((x) => x.id), ['w:montana:410-21']);
    assert.ok(localStorage.getItem('hp_compare'));
    assert.equal(sessionStorage.getItem('hp_compare'), null);
    setCompare([]);
    assert.deepEqual(getCompare(), []);
  } finally { [globalThis.localStorage, globalThis.sessionStorage] = old; }
});

test('one number in several states: every state is listed, none is guessed', { skip }, () => {
  const codes = {};
  for (const s of ['california', 'wyoming', 'arizona', 'washington', 'montana']) codes[s] = westernRows(s).map((x) => [x.code, x.number, x.name, x.species]);
  const a = findHunts(codes, '301');
  assert.equal(a.exact, true);
  assert.deepEqual([...new Set(a.rows.map((x) => x.state))].sort(), ['california', 'wyoming']);
  assert.deepEqual(findHunts(codes, '301', { state: 'wyoming' }).rows.map((x) => x.state), ['wyoming']);
  assert.deepEqual(findHunts(codes, ' 410 21 ').rows.map((x) => x.code), ['410-21'], 'spaces and dashes don’t matter');
  assert.equal(findHunts(codes, 'zzzz9').rows.length, 0);
  assert.equal(findHunts(codes, '  ').rows.length, 0);
});

test('seasons: joined, shared days, and one axis', () => {
  const a = [r('2026-10-24', '2026-11-29')];
  const b = [r('2026-11-20', '2026-12-05'), r('2026-09-05', '2026-10-01')];
  const o = overlaps([a, b]);
  assert.deepEqual(o, [{ start: day('2026-11-20'), end: day('2026-11-29'), who: [0, 1] }]);
  assert.equal(overlaps([a, [r('2026-11-30', '2026-12-01')]]).length, 0, 'next-day seasons share no day');
  assert.equal(overlaps([[r('2026-01-01', '2026-01-02')], [r('2027-01-01', '2027-01-02')]]).length, 0, 'the same dates in different years do not overlap');
  assert.equal(joined([r('2026-09-01', '2026-09-10'), r('2026-09-11', '2026-09-20')]).length, 1);
  assert.equal(overlaps([a, a, a])[0].who.length, 3);
  const t = timeline([a, b, []]);
  assert.deepEqual(t.months.map((m) => m.label), ['Sep', 'Oct', 'Nov', 'Dec']);
  assert.deepEqual(t.rows[2], []);
  assert.ok(Math.abs(t.months.reduce((n, m) => n + m.width, 0) - 100) < 0.1);
  assert.equal(timeline([[], []]), null);
  const html = seasonChart(t, [{ name: 'A <b>', words: 'x' }, { name: 'B', words: 'y' }, { name: 'C', none: 'Not published by FWP' }]);
  assert.match(html, /A and B<\/strong> are open together for 10 days/);
  assert.match(html, /Not published by FWP/);
  assert.ok(!html.includes('A <b>'), 'data text is escaped');
});

test('Oregon ranges use the list’s printed year', () => {
  assert.deepEqual(seasonRanges(null), []);
  const x = seasonRanges({ slug: 'oregon', year: 2026, raw: { details: { seasonDatesText: 'Oct. 3 - Oct. 14' } } });
  assert.deepEqual(x.map((y) => [y.start, y.end]), [[day('2026-10-03'), day('2026-10-14')]]);
});

test('cost bars add up to the engine’s own total; a missing price is never $0', { skip }, () => {
  let priced = 0; let gaps = 0;
  for (const slug of ['montana', 'california', 'nevada', 'wyoming', 'colorado', 'utah']) {
    const doc = costsDoc(slug);
    for (const code of Object.keys(doc.hunts)) {
      for (const residency of ['R', 'NR']) {
        const c = costForHunt(doc, code, { residency });
        if (!c || c.closed) continue;
        const sum = costParts(c.lines, () => c.drawn).reduce((n, p) => n + p.amount, 0);
        assert.ok(Math.abs(sum - c.listed) < 0.011, `${slug} ${code} ${residency}`);
        if (c.total === null) gaps += 1; else priced += 1;
      }
    }
  }
  assert.ok(priced > 5000 && gaps > 0, `${priced} priced, ${gaps} with a gap`);
  const doc = costsDoc('california');
  const code = Object.keys(doc.hunts).find((k) => { const c = costForHunt(doc, k, { residency: 'NR' }); return c && !c.closed && c.total === null; });
  const cost = costForHunt(doc, code, { residency: 'NR' });
  const full = costForHunt(costsDoc('montana'), '410-21', { residency: 'NR' });
  const html = costChart([{ name: 'Gap', cost, parts: costParts(cost.lines, () => cost.drawn), panel: '' }, { name: 'Full', cost: full, parts: costParts(full.lines, () => full.drawn), panel: '' }], { who: 'x' });
  assert.match(html, /cb-open/);
  assert.match(html, /\+ more|Price not known/);
  assert.ok(!/<strong class="cb-total">\$0</.test(html));
  assert.match(costBar([], 10, true), /No price known/);
});

test('youth prices differ from adult where the agency prints them', { skip }, () => {
  const doc = costsDoc('montana');
  const at = (age) => costForHunt(doc, '100-general-elk-1', { residency: 'R', age });
  assert.equal(at('adult').total, 38);
  assert.ok(at('youth').total === null || at('youth').total < 38);
  const or = setOregonHunts([{ code: '100', species: 'Buck Deer' }, { code: '200', species: 'Elk' }], { agency: 'ODFW' });
  const deer = '100';
  assert.deepEqual(['R', 'NR'].map((x) => costForHunt(or, deer, { residency: x }).total), [82, 703], 'one regular license, application and tag');
});

test('points: each state’s own box, own table row', () => {
  const boxes = pointBoxes([{ slug: 'montana', state: 'Montana', sys: { key: 'MT:a', name: 'bonus points' } }, { slug: 'montana', state: 'Montana', sys: { key: 'MT:a' } }, { slug: 'nevada', state: 'Nevada', sys: { key: 'NV:b' } }, { slug: 'idaho', state: 'Idaho', sys: null }]);
  assert.deepEqual(boxes.map((b) => b.key), ['MT:a', 'NV:b']);
  assert.equal(heldIn({ 'MT:a': 3 }, { key: 'MT:a', id: 'a' }), '3');
  assert.equal(heldIn({}, { key: 'MT:a', id: 'a' }), '', 'nothing typed is not 0 points');
  const rows = levelRows({ lv: [['exact', 2, 2, '2', 10, 5, null], ['exact', 0, 0, '0', 0, 0, null]] }, 2, (x) => ({ exact: x[1] }));
  assert.deepEqual(rows.map((x) => [x.label, x.pct, x.mine]), [['0', null, false], ['2', 50, true]], 'nobody applied is not 0%');
  assert.equal(typeof levelOf, 'function');
});

test('named comparisons: replaced by name, broken storage is empty', () => {
  const a = withNamed([], ' Fall  elk ', ['w:montana:410-21'], '2026-12-25');
  assert.equal(a[0].name, 'Fall elk');
  const b = withNamed(a, 'fall ELK', ['idaho-2026-1001'], '2026-12-26');
  assert.equal(b.length, 1);
  assert.deepEqual(readNamed(JSON.stringify(b))[0].hunts, ['idaho-2026-1001']);
  assert.deepEqual(readNamed('{bad'), []);
  assert.deepEqual(readNamed('{"a":1}'), []);
});

test('the public files hold no Pro figures, and both pages exist', { skip }, () => {
  const doc = factsDoc('wyoming', westernRows('wyoming'));
  assert.ok(Object.keys(doc.hunts).length > 500);
  for (const v of Object.values(doc.hunts)) {
    assert.ok(v.length === 7 || v.length === 8);
    if (v[7]) assert.ok(!/applicants|odds|success|points|harvest/i.test(Object.keys(v[7]).join(' ')), 'the extra facts are dates, words and permits only');
  }
  assert.ok(!/applicants|"odds|success|harvest rate|%/i.test(JSON.stringify([doc.bags, doc.species])));
  const list = pages();
  assert.deepEqual(list.map((p) => p.path), ['compare/', 'budget/']);
  for (const p of list) assert.ok(!/<script(?![^>]*(?:src=|ld\+json))|\son\w+=/i.test(p.body), 'no inline script');
  assert.match(readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8'), /^\/hunts\/compare\/\s+\/compare\/\s+301/m);
});
