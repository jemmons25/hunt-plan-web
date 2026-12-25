// Western unit maps: outlines, unit matching, the finder links' counts, page weight and the states with no outlines.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { drawnUnits, files, mapData, pages, parsePath, unitMapSVG, unitTable } from '../src/western-map-pages.mjs';
import { expandUnits } from '../src/western/unit-map.mjs';
import { MAP_SOURCES } from '../src/map-sources.mjs';
import { westernSlugs, westernState } from '../src/western-data.mjs';
import { huntFinderRow } from '../src/western-emit.mjs';
import { applyFilters, bareUnit, fromWesternRow, parseFilters } from '../public/js/finder-core.js';
import { clampView, huntBins, binOf, labelSize, readCounts, writeCounts, zoomView } from '../public/js/western-map-geom.js';
import { ringArea, selfCrossings, shapeArea, simplifyShared } from '../scripts/lib/topology.mjs';

const NM = 'new-mexico';
const data = mapData(NM);
const have = westernState(NM) ? {} : { skip: 'no western data cache' };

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

describe('New Mexico outlines', () => {
  const rings = new Map(data.units.map((u) => [u.id, parsePath(u.d)]));
  test('70 units with source, date and hash', () => {
    assert.equal(data.units.length, 70);
    assert.equal(new Set(data.units.map((u) => u.id)).size, 70);
    assert.match(data.url, /^https:\/\/wildlife\.dgf\.nm\.gov\//);
    assert.match(data.sha256, /^[0-9a-f]{64}$/);
    assert.match(data.retrieved, /^\d{4}-\d\d-\d\d$/);
    assert.ok(data.published && data.layer && data.crs);
  });
  test('every outline is closed, inside the frame, uncrossed and within 1% of the agency’s area', () => {
    for (const u of data.units) {
      const r = rings.get(u.id);
      assert.ok(r.every((x) => x.length >= 4 && ringArea(x) !== 0), u.id);
      assert.ok(r.flat().every(([x, y]) => x >= 0 && y >= 0 && x <= data.width && y <= data.height), u.id);
      assert.equal(selfCrossings(r).length, 0, u.id);
      const acres = (shapeArea(r) * data.grid ** 2) / 4046.8564224;
      assert.ok(Math.abs(acres / u.acres - 1) < 0.01, `${u.id} ${acres} vs ${u.acres}`);
    }
  });
  test('neighbours meet: every edge belongs to one or two units, and single edges form the state border', () => {
    const n = new Map();
    for (const r of rings.values()) for (const ring of r) ring.forEach((p, i) => {
      const k = [String(p), String(ring[(i + 1) % ring.length])].sort().join(' ');
      n.set(k, (n.get(k) || 0) + 1);
    });
    assert.ok([...n.values()].every((v) => v <= 2));
    // At each point on the border the single edges pair up, so they form closed loops.
    const ends = new Map();
    let km = 0;
    for (const [k, v] of n) if (v === 1) {
      const [a, b] = k.split(' ');
      for (const e of [a, b]) ends.set(e, (ends.get(e) || 0) + 1);
      const [p, q] = [a, b].map((t) => t.split(',').map(Number));
      km += (Math.hypot(p[0] - q[0], p[1] - q[1]) * data.grid) / 1000;
    }
    assert.ok([...ends.values()].every((v) => v % 2 === 0));
    assert.ok(km < 2500, `${km} km of outer border`); // a gap inside the state would add to it
  });
  test('the boundary wording covers every drawn unit', () => {
    for (const u of data.units) assert.ok(data.rule.text[u.id], u.id);
  });
  test('close to the agency’s newer online layer', () => {
    for (const u of data.units) assert.ok(Math.abs(u.newerAcres / u.acres - 1) < 0.015, u.id);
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
});

test('unitMapSVG: picked-out units, a link, and nothing for a state or unit that is not drawn', () => {
  const svg = unitMapSVG(NM, ['2'], { code: 'elk-2-129' });
  assert.match(svg, /href="\/new-mexico\/map\/\?hunt=elk-2-129"/);
  assert.match(svg, /Units 2A, 2B, 2C/);
  assert.equal(unitMapSVG(NM, []), '');
  assert.equal(unitMapSVG('utah', ['Beaver']), '');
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
  test('every New Mexico unit name in the hunts is drawn; the units with no hunts are known', () => {
    const d = drawnUnits(NM);
    assert.deepEqual(d.undrawn.map((u) => u.label), []);
    assert.deepEqual(d.units.filter((u) => !u.total).map((u) => u.id), ['1', '3', '11', '35']);
  });
  for (const slug of westernSlugs()) test(`${slug}: the Hunt Finder shows as many hunts as each link says`, () => {
    const t = unitTable(slug);
    const page = pages().find((p) => p.path === `${slug}/map/`).body;
    const info = { slug, agency: '' };
    const rows = westernState(slug).hunts.filter((h) => h.current !== false).map((h) => fromWesternRow(huntFinderRow(h, new Map(), { slug }), {}, info));
    const names = new Set(rows.flatMap((F) => F.units.map(bareUnit)));
    const ctx = { today: '2026-12-25', isUnit: (u) => names.has(u) };
    const links = [...page.matchAll(/data-u="[^"]*" data-s="([^"]*)"(?: data-all="[^"]*")?><a href="([^"]+)"/g)];
    assert.ok(links.length >= t.units.length * 0.8, `${links.length} links`);
    const own = new Map(t.units.map((u) => [u.key, u]));
    for (const [, shown, href] of links) {
      const q = new URL(href.replace(/&amp;/g, '&'), 'https://x.test').searchParams;
      const u = own.get(bareUnit(q.get('unit')));
      assert.ok(u, href);
      assert.equal(applyFilters(rows, parseFilters(q, [slug]), ctx).rows.length, u.hunts.length, href);
      const n = Object.values(readCounts(shown)).reduce((a, b) => a + b, 0);
      assert.ok(n === 0 || n === u.hunts.length, `${href} says ${n}`);
    }
    // And by animal, for the first units.
    for (const u of t.units.slice(0, 15)) for (const [sp, n] of Object.entries(u.species)) {
      const f = parseFilters(new URLSearchParams({ states: slug, unit: u.label, species: sp, youth: 'all' }), [slug]);
      assert.equal(applyFilters(rows, f, ctx).rows.length, n, `${u.label} ${sp}`);
    }
  });
  test('a page for every state: a map only from an agency file, else the agency’s own map and no shapes', () => {
    const all = pages();
    assert.deepEqual(all.map((p) => p.path).sort(), ['maps/', ...westernSlugs().map((s) => `${s}/map/`)].sort());
    for (const slug of westernSlugs()) {
      const { body } = all.find((p) => p.path === `${slug}/map/`);
      assert.equal(/<path/.test(body), !!mapData(slug), slug);
      assert.ok(body.includes(MAP_SOURCES[slug].map[0].replace(/&/g, '&amp;')), slug);
      assert.match(body, /doesn’t guarantee/);
      assert.match(body, /unit-list/);
      if (!mapData(slug)) assert.match(body, /isn’t ready yet/);
    }
    const hub = all.find((p) => p.path === 'maps/').body;
    for (const slug of ['oregon', 'idaho', ...westernSlugs()]) assert.ok(hub.includes(`href="/${slug}/map/"`), slug);
  });
  test('page weight and public data only', () => {
    const page = pages().find((p) => p.path === `${NM}/map/`).body;
    const [file] = files();
    assert.ok(gzipSync(page).length + gzipSync(file.content).length < 400 * 1024);
    const d = JSON.parse(file.content);
    assert.deepEqual(Object.keys(d).sort(), ['hunts', 'rule', 'units']);
    for (const [name, ids] of Object.values(d.hunts)) { assert.equal(typeof name, 'string'); assert.ok(ids.every((id) => d.units[id])); }
  });
});
