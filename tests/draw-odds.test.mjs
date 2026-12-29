// /draw-odds/ (src/draw-odds-pages.mjs, public/js/draw-odds-core.js): bands, the Explorer link and the scatter agree with
// the Hunt Explorer's own per-point logic, and the static page holds counts of hunts only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { BANDS, bandOf, countBands, explorerHref, namePlus, pageQuery, readQuery, rowsFor, scatterOf, seasonRows } from '../public/js/draw-odds-core.js';
import { applyFilters, emptyFilters, fromWesternRow, parseFilters } from '../public/js/finder-core.js';
import { fitWestern, pointsFor, residencyIn } from '../public/js/finder-fit.js';
import { finderPaidRow } from '../src/finder-emit.mjs';
import { WESTERN_SLUGS } from '../functions/_lib/states.js';

test('bands: edges, no figure, more drawn than applied', () => {
  const b = (pct, o = {}) => bandOf({ group: 'likely', pct, ...o });
  assert.deepEqual([100, 99.9, 50.1, 50, 10, 9.9, 0.1, 0].map((p) => b(p)), ['all', 'over50', 'over50', 'mid', 'mid', 'under10', 'under10', 'nobody']);
  assert.equal(b(null), 'none');
  assert.equal(b(null, { under: 1 }), 'under10');
  assert.equal(b(200, { applicants: 1, drawn: 2 }), 'none');
  assert.equal(b(0, { applicants: 9000, drawn: 1 }), 'under10', 'somebody drew');
  assert.equal(bandOf({ group: 'ask', pct: null }), 'ask');
  assert.equal(bandOf({ group: 'general', pct: null }), 'nodraw');
  assert.equal(bandOf(null), 'none');
});

test('the address holds the choices and the Explorer reads the same ones', () => {
  const slugs = ['nevada', 'utah'];
  const f = readQuery(new URLSearchParams('species=elk&states=nevada,utah&home=UT&pts=4&weapon=rifle'), slugs);
  assert.deepEqual([f.species, f.states, f.home, f.pts, f.weapons], ['elk', slugs, 'UT', '4', []]);
  assert.deepEqual(readQuery(new URLSearchParams(pageQuery(f)), slugs), f);
  const e = parseFilters(new URL(explorerHref(f, 'over50'), 'https://x.y').searchParams, slugs);
  assert.deepEqual([e.species, e.states, e.home, e.pts, e.drew, e.minChance, e.sort], ['elk', slugs, 'UT', '4', 'over50', '', 'chance']);
});

test('a bar’s link keeps that bar’s hunts and no others; a lowest chance never lets in a hunt with no figure', () => {
  const F = (key, group, pct) => ({ key, slug: 'x', open: { R: true, NR: true }, source: 'western', youthOnly: false, _x: { group, pct } });
  const all = [F('a', 'likely', 100), F('b', 'possible', 30), F('c', 'likely', null), F('d', 'general', null), F('e', 'ask', null)];
  const ctx = { today: '2026-12-25', entitled: () => true, paid: () => ({}), fit: (f) => f._x, drew: (f) => bandOf(f._x) };
  const keys = (o) => applyFilters(all, { ...emptyFilters(), youth: 'all', ...o }, ctx).rows.map((r) => r.F.key);
  const seen = BANDS.flatMap((b) => keys({ drew: b.key }).map((x) => [b.key, x]));
  assert.deepEqual(seen, [['all', 'a'], ['mid', 'b'], ['none', 'c']]);
  assert.deepEqual(keys({ minChance: '10' }), ['a', 'b']);
  assert.deepEqual(keys({ minChance: '10', nodraw: true }), ['a', 'b', 'd']);
});

test('a hunt is named by its number once; one without a number never shows our own id', () => {
  assert.equal(namePlus({ name: 'EE001', code: 'EE001', no: 'EE001', units: ['1', '2', '201', '3'] }), 'EE001, Units 1, 2, 201 and more');
  assert.equal(namePlus({ name: 'EE001', code: 'EE001', no: 'EE001', units: [] }), 'EE001');
  assert.equal(namePlus({ name: 'Bull elk', code: 'EB1', no: 'EB1' }), 'EB1, Bull elk');
  assert.equal(namePlus({ name: 'General season', code: 'GEN-ELK-1' }), 'General season');
});

test('scatter: only hunts with tags and applicants, on log scales', () => {
  const r = (tags, applicants) => ({ tags, applicants, F: { key: `${tags}` } });
  const s = scatterOf([r(1, 1), r(10, 1000), r(0, 5), r(5, null), r(null, 5)]);
  assert.deepEqual([s.X, s.Y, s.left], [10, 1000, 3]);
  assert.deepEqual(s.points.map((p) => [p.x, p.y]), [[0, 0], [100, 100]]);
});

test('hunts that all got new numbers fall back to last season’s, animal by animal', () => {
  const all = [{ code: 'a', species: 'elk', year: 2027 }, { code: 'b', species: 'elk', year: 2026, current: false }, { code: 'c', species: 'deer', year: 2027 }, { code: 'd', species: 'deer', year: 2026, current: false }];
  const s = seasonRows(all, { b: { o: [{ a: 5 }] }, c: { o: [{ a: 5 }] }, d: { o: [{ a: 5 }] } });
  assert.deepEqual(s.list.map((r) => r.code), ['b', 'c']);
  assert.deepEqual([...s.last], [['elk', 2026]]);
  assert.deepEqual(seasonRows(all, null).list.map((r) => r.code), ['a', 'c']);
});

const file = (p) => { const u = new URL(p, import.meta.url); return existsSync(u) ? JSON.parse(readFileSync(u)) : null; };
for (const slug of WESTERN_SLUGS) {
  const index = file(`../dist/data/w/${slug}/index.json`);
  const paid = file(`../.cache/western/${slug}/hunts.paid.json`);
  test(`${slug}: every hunt is in the band its Explorer figure says`, { skip: index && paid ? false : 'needs a build and the paid cache' }, () => {
    const recs = paid.hunts || paid;
    const rowsOf = Object.fromEntries(index.hunts.filter((h) => recs[h.code]).map((h) => [h.code, finderPaidRow(recs[h.code], h, slug)]));
    const info = { slug, name: slug, agency: index.agency, hasPoints: true };
    const st = { slug, abbr: index.st, info, entitled: true, paid: rowsOf, records: index.hunts.filter((h) => h.current !== false).map((h) => fromWesternRow(h, index, info)) };
    const f = { ...emptyFilters(), states: [slug], pts: '3' };
    const rows = rowsFor(st, f);
    assert.ok(rows.length > 0);
    const c = countBands(rows);
    assert.equal(Object.values(c).reduce((a, b) => a + b, 0), rows.length);
    for (const r of rows) assert.deepEqual(r.fit, fitWestern(r.F, rowsOf[r.F.urlCode], info, residencyIn(f, index.st), pointsFor(r.F, f, r.res)));
  });
}

test('the static page: counts of hunts, an unlock link, no draw figure', { skip: existsSync(new URL('../dist/draw-odds/index.html', import.meta.url)) ? false : 'needs a build' }, () => {
  const html = readFileSync(new URL('../dist/draw-odds/index.html', import.meta.url), 'utf8');
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  assert.match(main, /href="\/pricing\/"/);
  assert.match(main, /not a promise of a tag/);
  assert.doesNotMatch(main, /\d%|undefined|NaN/);
  assert.ok(BANDS.length === 6 && existsSync(new URL('../dist/tools/draw-odds/index.html', import.meta.url)));
});
