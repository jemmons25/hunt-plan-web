// The unit map that opens over a page: src/unit-view.mjs (data), public/js/unit-viewer.js (tiles and views).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { TO_LONLAT, WORLD, mercator } from '../src/western/projection.mjs';
import { files } from '../src/unit-view.mjs';
import { fitView, tilesFor } from '../public/js/unit-viewer.js';
import { huntsIn, overviewHTML } from '../public/js/unit-overview.js';
import { unitLocatorSvg } from '../src/map-pages.mjs';
import { unitMapSVG } from '../src/western/unit-map.mjs';

// [EPSG, x, y, longitude, latitude] from PROJ (pyproj 3).
const PROJ = [
  [2855, 300000, 100000, -123.50725144, 47.86817341],
  [2855, 800000, 250000, -116.71736549, 49.17618936],
  [2992, 400000, 300000, -123.88438929, 42.52127267],
  [2992, 2200000, 1600000, -117.00166562, 46.08718027],
  [3310, -300000, 400000, -123.59282506, 41.56610856],
  [3310, 500000, -550000, -114.65692456, 32.93618143],
  [3338, -2100000, 400000, -183.54927686, 49.31861025],
  [3338, 1400000, 900000, -131.13341807, 55.91971646],
  [8826, 2300000, 1300000, -116.448698, 42.87440146],
  [8826, 2700000, 1900000, -111.30468927, 48.26958623],
  [26911, 300000, 4000000, -119.22239139, 36.12409583],
  [26911, 750000, 4600000, -114.00423861, 41.51262735],
  [26912, 150000, 3500000, -114.68765682, 31.58191965],
  [26912, 650000, 4600000, -109.20178709, 41.53760272],
  [26913, 100000, 3550000, -109.23381954, 32.01552238],
  [26913, 700000, 4980000, -102.46483556, 44.94529348],
  [32100, 200000, 300000, -114.74967855, 46.82910164],
  [32100, 1000000, 100000, -104.42030436, 45.03293785],
];
const all = files();
const read = (path) => { const f = all.find((x) => x.path === `data/maps/view/${path}.json`); return f && JSON.parse(f.content); };

test('every projection agrees with PROJ to a metre', () => {
  for (const [code, x, y, lon, lat] of PROJ) {
    const got = TO_LONLAT[code](x, y);
    assert.ok(Math.abs(got[0] - lon) < 1e-5 && Math.abs(got[1] - lat) < 1e-5, `EPSG:${code} ${x},${y}: ${got}`);
  }
});

test('Idaho: all 100 units at the agency’s finer lines, in the right place', () => {
  const u = read('idaho/units');
  assert.equal(Object.keys(u.units).length, 100);
  assert.equal(u.tolerance, 100);
  const [label, short, x, y, , , href] = u.units['39'];
  assert.deepEqual([label, short, href], ['Unit 39', '39', '/idaho/units/39/']);
  // Boise is in Unit 39 (within about half a degree of its middle).
  const [bx, by] = mercator([-115.9, 43.8]);
  assert.ok(Math.hypot(x + u.box[0] - bx, y + u.box[1] - by) < WORLD / 360, 'Unit 39 is near Boise');
});

test('every hunt’s units are drawn in the layer it names', () => {
  const states = [...new Set(all.map((f) => f.path.split('/')[3]))];
  assert.ok(states.includes('idaho') && states.includes('oregon'));
  for (const slug of states) {
    const hunts = Object.entries(read(`${slug}/hunts`));
    assert.ok(hunts.length > 50, slug);
    for (const [code, [name, layers]] of hunts) {
      assert.ok(name && layers.length, code);
      for (const [key, ids] of layers) for (const id of ids) assert.ok(Object.hasOwn(read2(slug, key).units, id), `${slug} ${code}: ${key} ${id}`);
    }
  }
});
const seen = new Map();
const read2 = (slug, key) => { const k = `${slug}/${key}`; if (!seen.has(k)) seen.set(k, read(k)); return seen.get(k); };

test('every state with an agency map file knows where on earth it is', () => {
  for (const slug of ['alaska', 'arizona', 'california', 'colorado', 'idaho', 'montana', 'nevada', 'new-mexico', 'utah', 'washington', 'wyoming']) {
    const d = JSON.parse(readFileSync(new URL(`../data/maps/${slug}.json`, import.meta.url), 'utf8'));
    assert.ok(Array.isArray(d.origin) && d.origin.every(Number.isInteger), slug);
    assert.ok(TO_LONLAT[/EPSG:(\d+)/.exec(d.crs)[1]], `${slug}: ${d.crs}`);
  }
});

test('tiles cover the view, and Alaska’s run on past the date line', () => {
  const [x, y] = mercator([-116.2, 43.6]);
  const view = { x: 0, y: 0, w: 4000, h: 3000 };
  const tiles = tilesFor(view, [x, y], 1000, 'USGSTopo');
  assert.ok(tiles.length < 60);
  const size = tiles[0][4];
  assert.ok(Math.min(...tiles.map((t) => t[2])) <= 0 && Math.max(...tiles.map((t) => t[2])) + size >= view.w);
  assert.ok(Math.min(...tiles.map((t) => t[3])) <= 0 && Math.max(...tiles.map((t) => t[3])) + size >= view.h);
  assert.match(tiles[0][1], /^https:\/\/basemap\.nationalmap\.gov\/arcgis\/rest\/services\/USGSTopo\/MapServer\/tile\/\d+\/\d+\/\d+$/);
  const west = tilesFor({ x: 0, y: 0, w: 9000, h: 9000 }, mercator([176, 52]), 900, 'USGSTopo');
  assert.ok(west.every(([, href]) => Number(href.split('/').pop()) >= 0), 'no tile number below 0');
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(headers, /img-src [^;]*https:\/\/basemap\.nationalmap\.gov/);
});

test('a fitted view keeps the frame’s shape and holds the unit', () => {
  const v = fitView({ x0: 100, y0: 100, x1: 300, y1: 700 }, 1.5, 1.5);
  assert.equal(v.w / v.h, 1.5);
  assert.ok(v.x < 100 && v.y < 100 && v.x + v.w > 300 && v.y + v.h > 700);
});

test('the small maps open the unit map and still link to the map page', () => {
  assert.match(unitLocatorSvg('idaho', '39', { hunt: '1034' }), /<a href="\/idaho\/map\/#m-u-39" data-unit-map="idaho" data-hunt="1034">/);
  assert.match(unitMapSVG('nevada', ['011'], { code: 'x-1', species: 'elk' }), /data-unit-map="nevada" data-hunt="x-1"/);
  assert.ok(existsSync(new URL('../public/unit-viewer.css', import.meta.url)));
});

test('a unit’s overview: Idaho’s printed land shares, each hunt’s own tags, never a sum', () => {
  const info = read2('idaho', 'units').units['44'][7];
  assert.deepEqual(info.land[0], ['Private', '48.72%']);
  const groups = huntsIn(read('idaho/hunts'), 'units', '44');
  const deer = groups.find(([s]) => s === 'Deer')[1];
  assert.equal(deer.find((h) => h.code === '1034').tags, 225);
  const html = overviewHTML({ info, agency: 'IDFG', groups, pro: { state: 'locked' }, picked: '1034' });
  assert.match(html, /Who manages the land[\s\S]*Private: <b>48\.72%<\/b>[\s\S]*no public-land total/);
  assert.match(html, /<li>Deer: 5 hunts, 1 to 225 tags a hunt<\/li>/);
  assert.match(html, /Harvest success<\/dt><dd><a href="\/pricing\/">/);
  assert.ok(html.indexOf('<summary>Deer') < html.indexOf('<summary>Elk'), 'the opened hunt’s animal comes first');
});

test('a unit’s overview: harvest success only for a plan that covers the state, whole-hunt figures marked', () => {
  const groups = [['elk', [{ code: 'a', name: 'A', tags: 10, href: '/x/', units: 1 }, { code: 'b', name: 'B', tags: null, href: '/y/', units: 3 }]]];
  const of = (code) => ({ a: { success: 31.04, year: 2025, land: 60 }, b: { success: 50, year: 2025, land: 90 } })[code];
  const html = overviewHTML({ info: { acres: 1000 }, agency: 'X', groups, pro: { state: 'ok', of } });
  assert.match(html, /Elk: <b>31% to 50%<\/b> in 2025/);
  assert.match(html, /<b>60%<\/b> across the hunts open only here/); // the shared hunt’s land is not this unit’s
  assert.match(html, /whole hunt, 3 units/);
  assert.match(html, /10 tags; 1 without a tag number/);
});

test('no Pro figure is in the map files', () => {
  for (const f of all) {
    const d = JSON.parse(f.content);
    if (f.path.endsWith('hunts.json')) {
      for (const h of Object.values(d)) assert.ok(h.length === 2 || (h.length === 7 && /^\/[a-z-]+\/hunts\//.test(h[4]) && h.slice(5).every((x) => typeof x === 'string')), f.path); // name, units, animal, tags, address, printed number, weapon and dates
      continue;
    }
    if (f.path.endsWith('names.json')) {
      for (const l of d.layers) { assert.ok(l.units.length, f.path); for (const u of l.units) assert.ok(u.length === 3 && u.every((x) => typeof x === 'string' && x), `${f.path} ${u}`); } // id, name, short name
      continue;
    }
    const app = /\/(?:idaho|oregon)\//.test(f.path);
    for (const u of Object.values(d.units)) for (const k of Object.keys(u[7])) assert.ok(['acres', 'measured', ...(app ? ['pub', 'land'] : [])].includes(k), `${f.path}: ${k}`); // western land shares are Pro
  }
});
