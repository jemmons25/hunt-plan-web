// Western unit maps: outlines, unit matching, the finder links' counts, page weight and the states with no outlines.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { drawnUnits, files, mapData, pages, parsePath, unitMapSVG, unitTable } from '../src/western-map-pages.mjs';
import { expandUnits, layersFor, mapViews } from '../src/western/unit-map.mjs';
import { MAP_SOURCES } from '../src/map-sources.mjs';
import { westernSlugs, westernState } from '../src/western-data.mjs';
import { huntFinderRow } from '../src/western-emit.mjs';
import { applyFilters, bareUnit, fromWesternRow, parseFilters } from '../public/js/finder-core.js';
import { clampView, huntBins, binOf, labelSize, readCounts, writeCounts, zoomView } from '../public/js/western-map-geom.js';
import { ringArea, selfCrossings, shapeArea, simplifyShared } from '../scripts/lib/topology.mjs';

const NM = 'new-mexico';
const nm = mapData(NM);
const have = westernState(NM) ? {} : { skip: 'no western data cache' };
const SLUGS = ['alaska', 'arizona', 'california', 'colorado', 'montana', 'nevada', 'new-mexico', 'utah', 'washington', 'wyoming'];

let built;
const all = () => (built ||= pages());
const pageOf = (path) => all().find((p) => p.path === path.slice(1));

describe('topology', () => {
  test('two squares keep one shared wavy border', () => {
    const wave = Array.from({ length: 21 }, (_, i) => [100 + (i % 2 ? 3 : 0), i * 5]);
    const a = [[0, 0], ...wave, [0, 100]];
    const b = [[200, 100], ...[...wave].reverse(), [200, 0]];
    const { shapes, sharedArcs } = simplifyShared([[a], [b]], { grid: 1, tol: 5 });
    assert.equal(sharedArcs, 1);
    assert.equal(shapeArea(shapes[0]) + shapeArea(shapes[1]), 20000, 'no gap or overlap');
    assert.ok(shapes[0][0].length < 8);
  });
  test('a crossing outline is found', () => {
    assert.equal(selfCrossings([[[0, 0], [10, 10], [10, 0], [0, 10]]]).length, 1);
    assert.equal(selfCrossings([[[0, 0], [10, 0], [10, 10], [0, 10]]]).length, 0);
  });
});

describe('outlines from the agencies', () => {
  const UNITS = { alaska: 73, arizona: 76, california: 44, colorado: 186, montana: 139, nevada: 129, 'new-mexico': 70, utah: 177, washington: 152, wyoming: 126 };
  for (const slug of SLUGS) test(`${slug}: every outline is closed, inside the frame and within 1% of the agency’s area`, () => {
    const data = mapData(slug);
    assert.equal(data.layers[0].units.length, UNITS[slug]);
    const size = Math.max(data.width, data.height);
    for (const l of data.layers) {
      assert.match(l.url, /^https:\/\/[\w.-]+(?:arcgis\.com|\.gov)\//, l.key);
      assert.match(l.sha256, /^[0-9a-f]{64}$/);
      assert.match(l.retrieved, /^2026-12-\d\d$/);
      assert.ok(l.title && l.dated, l.key);
      assert.equal(new Set(l.units.map((u) => u.id)).size, l.units.length, l.key);
      for (const u of l.units) {
        const r = parsePath(u.d);
        const at = `${l.key} ${u.id}`;
        assert.ok(r.every((x) => x.length >= 3 && ringArea(x) !== 0), at);
        assert.ok(r.flat().every(([x, y]) => x >= 0 && y >= 0 && x <= data.width && y <= data.height), at);
        // A crossing is a hair wide: a few are left where no thinner line avoids them.
        assert.ok(selfCrossings(r).length <= 4, at);
        const acres = (shapeArea(r) * data.grid ** 2) / 4046.8564224;
        assert.ok(Math.abs(acres / u.acres - 1) < 0.0101, `${at}: ${acres} vs ${u.acres}`);
        assert.ok(u.at[0] >= 0 && u.at[1] >= 0 && Math.max(u.at[0], u.at[1]) <= size, at);
      }
    }
  });
  test('neighbours meet: in New Mexico nearly every edge inside the state belongs to two units', () => {
    const n = new Map();
    for (const u of nm.layers[0].units) for (const ring of parsePath(u.d)) ring.forEach((p, i) => {
      const k = [String(p), String(ring[(i + 1) % ring.length])].sort().join(' ');
      n.set(k, (n.get(k) || 0) + 1);
    });
    let km = 0;
    for (const [k, v] of n) if (v === 1) {
      const [p, q] = k.split(' ').map((t) => t.split(',').map(Number));
      km += (Math.hypot(p[0] - q[0], p[1] - q[1]) * nm.grid) / 1000;
    }
    assert.ok(km < 2900, `${km} km of outer border`); // a gap inside the state would add to it
  });
  test('New Mexico uses the agency’s current layer, not the 2017 file, and the boundary wording covers every unit', () => {
    assert.ok(nm.layers[0].edited >= '2026-09-25');
    for (const u of nm.layers[0].units) assert.ok(nm.rule.text[u.id], u.id);
  });
});

test('expandUnits: exact, lettered parts, ranges and pairs', () => {
  assert.deepEqual(expandUnits(NM, '2A'), ['2A']);
  assert.deepEqual(expandUnits(NM, '2'), ['2A', '2B', '2C']);
  assert.deepEqual(expandUnits(NM, '4–7'), ['4', '5A', '5B', '6A', '6B', '6C', '7']);
  assert.deepEqual(expandUnits(NM, '16B/22'), ['16B', '22']);
  assert.deepEqual(expandUnits(NM, '44'), []);
  assert.deepEqual(expandUnits(NM, 'Bernardo WMA'), []);
  assert.deepEqual(expandUnits('utah', '2'), []);
  assert.deepEqual(expandUnits('oregon', '2'), []);
  assert.deepEqual(expandUnits('alaska', '01'), ['1A', '1B', '1C', '1D']);
  assert.deepEqual(expandUnits('alaska', '26BC'), ['26B', '26C']);
  assert.deepEqual(expandUnits('nevada', '11'), ['011']);
  assert.deepEqual(expandUnits('california', 'D3-5', 'deer'), ['D3', 'D4', 'D5']);
  assert.deepEqual(expandUnits('utah', 'Chalk Creek/Kamas', 'mountain-lion'), ['Chalk Creek/Kamas']);
  assert.deepEqual(expandUnits('montana', 'Region 3', 'wolf'), ['Region 3']);
});

test('each animal is matched on its own layer', () => {
  const keys = (slug, sp) => layersFor(slug, sp).map((l) => l.key);
  assert.deepEqual(keys('wyoming', 'elk'), ['elk']);
  assert.deepEqual(keys('utah', 'cougar'), ['mountain-lion']);
  assert.deepEqual(keys('colorado', 'mountain lion'), ['units']);
  assert.deepEqual(keys('colorado', 'mountain goat'), ['mountain-goat']);
  assert.deepEqual(keys('washington', 'elk'), ['units', 'elk-areas']);
  assert.deepEqual(keys('wyoming', 'pheasant'), []);
  assert.deepEqual(keys('oregon', 'elk'), []);
  assert.deepEqual(mapViews('montana').slice(0, 2).map((v) => v.path), ['/montana/map/', '/montana/map/elk/']);
});

test('unitMapSVG: picked-out units, a link, and nothing for a state or unit that is not drawn', () => {
  const svg = unitMapSVG(NM, ['2'], { code: 'elk-2-129' });
  assert.match(svg, /href="\/new-mexico\/map\/\?hunt=elk-2-129"/);
  assert.match(svg, /Units 2A, 2B, 2C/);
  assert.equal(unitMapSVG(NM, []), '');
  assert.equal(unitMapSVG('utah', ['Nowhere'], { species: 'deer' }), '');
  assert.equal(unitMapSVG('wyoming', ['1'], { species: 'pheasant' }), '');
  assert.match(unitMapSVG('wyoming', ['7'], { species: 'elk', code: 'x' }), /href="\/wyoming\/map\/elk\/\?hunt=x"/);
  assert.doesNotMatch(unitMapSVG(NM, ['34'], { code: '"><script>' }), /<script>/);
});

test('view and shading helpers', () => {
  const full = { x: 0, y: 0, w: 100, h: 200 };
  const v = zoomView(full, full, 2, 50, 100);
  assert.deepEqual(v, { x: 25, y: 50, w: 50, h: 100 });
  assert.deepEqual(zoomView(v, full, 0.1, 25, 50), full);
  assert.equal(clampView({ x: 90, y: -5, w: 50, h: 100 }, full).x, 50);
  for (const max of [1, 5, 6, 43]) assert.equal(binOf(huntBins(max), max) > 0, true);
  assert.equal(labelSize(5, '16A', 1), 0);
  assert.ok(labelSize(30, '16A', 1) >= 10);
  assert.deepEqual(readCounts(writeCounts({ deer: 5, 'bighorn sheep': 2 })), { deer: 5, 'bighorn sheep': 2 });
});

describe('unit matching and links', have, () => {
  test('unit names in the hunts are drawn; the ones the agency’s layer lacks are known', () => {
    const missing = Object.fromEntries(SLUGS.flatMap((slug) => mapViews(slug).map((v) => [`${slug} ${v.key}`, drawnUnits(slug, v).undrawn.map((u) => u.label)])).filter(([, x]) => x.length));
    assert.deepEqual(Object.keys(missing).sort(), ['california deer', 'california elk', 'montana deer', 'utah turkey', 'washington units']);
    assert.deepEqual(missing['montana deer'], ['statewide']);
    // California's additional hunts (A, G, J, M numbers) and county elk hunts, and Washington's moose, sheep and goat areas.
    assert.ok(missing['california deer'].every((x) => /^(?:MA?|A|G|J)\d+$|Wildlife Area|ER$/.test(x)), missing['california deer'].join());
    assert.ok(missing['washington units'].every((x) => /^(?:Moose Area|Sheep Unit|Goat Hunt Area)/.test(x)), missing['washington units'].join());
  });
  for (const slug of westernSlugs()) test(`${slug}: the Hunt Finder shows as many hunts as each link says`, () => {
    const info = { slug, agency: '' };
    const rows = westernState(slug).hunts.filter((h) => h.current !== false).map((h) => fromWesternRow(huntFinderRow(h, new Map(), { slug }), {}, info));
    const names = new Set(rows.flatMap((F) => F.units.map(bareUnit)));
    const ctx = { today: '2026-12-25', isUnit: (u) => names.has(u) };
    for (const view of mapViews(slug)) {
      const t = unitTable(slug, view);
      const page = pageOf(view.path).body;
      const links = [...page.matchAll(/data-u="[^"]*" data-s="([^"]*)"(?: data-all="[^"]*")?><a href="([^"]+)"/g)];
      assert.ok(links.length >= t.units.length * 0.8, `${links.length} links`);
      const own = new Map(t.units.map((u) => [u.key, u]));
      for (const [, shown, href] of links) {
        const q = new URL(href.replace(/&amp;/g, '&'), 'https://x.test').searchParams;
        const u = own.get(bareUnit(q.get('unit')));
        assert.ok(u, href);
        assert.equal(q.get('species'), view.species || null, href);
        assert.equal(applyFilters(rows, parseFilters(q, [slug]), ctx).rows.length, u.hunts.length, href);
        const n = Object.values(readCounts(shown)).reduce((a, b) => a + b, 0);
        assert.ok(n === 0 || n === u.hunts.length, `${href} says ${n}`);
      }
      // And by animal, for the first units.
      for (const u of t.units.slice(0, 15)) for (const [sp, n] of Object.entries(u.species)) {
        const f = parseFilters(new URLSearchParams({ states: slug, unit: u.label, species: sp, youth: 'all' }), [slug]);
        assert.equal(applyFilters(rows, f, ctx).rows.length, n, `${u.label} ${sp}`);
      }
    }
  });
  test('a page for every state and animal, drawn from the agency’s file and linked to its own maps', () => {
    assert.deepEqual(all().map((p) => p.path).sort(), ['maps/', ...westernSlugs().flatMap((s) => mapViews(s).map((v) => v.path.slice(1)))].sort());
    for (const slug of westernSlugs()) for (const view of mapViews(slug)) {
      const { body } = pageOf(view.path);
      const layer = mapData(slug).layers.find((l) => l.key === view.layer);
      assert.equal(body.split('<a class="r on"').length - 1, layer.units.length, view.path);
      assert.ok(body.includes(MAP_SOURCES[slug].map[0].replace(/&/g, '&amp;')), view.path);
      assert.ok(body.includes(layer.dated), view.path);
      assert.match(body, /doesn’t guarantee/);
      assert.match(body, /unit-list/);
      for (const v of mapViews(slug)) if (v !== view) assert.ok(mapViews(slug).length < 2 || body.includes(`href="${v.path}"`), `${view.path} to ${v.path}`);
    }
    const hub = pageOf('/maps/').body;
    for (const slug of ['oregon', 'idaho', ...westernSlugs()]) assert.ok(hub.includes(`href="/${slug}/map/"`), slug);
  });
  test('page weight and public data only', () => {
    const data = files();
    for (const slug of westernSlugs()) for (const view of mapViews(slug)) {
      const file = data.find((f) => f.path === `data/maps/${view.file}.json`);
      assert.ok(gzipSync(pageOf(view.path).body).length + gzipSync(file.content).length < 200 * 1024, view.path);
      const d = JSON.parse(file.content);
      assert.deepEqual(Object.keys(d).sort(), slug === NM ? ['hunts', 'rule', 'units'] : ['hunts', 'units']);
      for (const u of Object.values(d.units)) assert.ok(Object.keys(u).every((k) => ['own', 'groups', 'rule'].includes(k)));
      for (const [name, ids] of Object.values(d.hunts)) { assert.equal(typeof name, 'string'); assert.ok(ids.every((id) => d.units[id])); }
    }
  });
  test('every state with lion hunts shows them on a map, and each lion hunt page has one', () => {
    for (const slug of westernSlugs().filter((s) => s !== 'california')) {
      const lions = westernState(slug).hunts.filter((h) => h.current !== false && /lion|cougar/i.test(h.species));
      assert.ok(lions.length, slug);
      assert.ok(lions.some((h) => unitMapSVG(slug, h.units, { species: h.species, code: h.code })), slug);
    }
  });
});
