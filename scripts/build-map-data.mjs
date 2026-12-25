#!/usr/bin/env node
// Builds data/maps/new-mexico.json from the agency's own boundary file. Run by hand when the agency publishes a
// new file; the site build only reads the result.
//
//   curl -L -o nm.zip "https://wildlife.dgf.nm.gov/download/nm-gmu-shapefile-2017/?wpdmdl=44883"
//   unzip -d nm nm.zip
//   node scripts/build-map-data.mjs nm.zip nm/NM_GMU <retrieved YYYY-MM-DD> <app repo folder>
//
// The app repo folder gives the boundary wording (state-data/nm/app/boundaries.json) and the acres of the agency's
// newer online layer (state-data/nm/verification/unit_layer_rule_check.md) that each unit is compared with.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { readDbf, readShpPolygons, selfCrossings, shapeArea, simplifyShared } from './lib/topology.mjs';

const GRID = 25; // metres per map unit
const TOL = 50; // metres a line may move
const ACRE = 4046.8564224;
const [zip, base, retrieved, app] = process.argv.slice(2);
if (!app) throw new Error('usage: build-map-data.mjs <zip> <shapefile without extension> <retrieved> <app repo>');

const shapes = readShpPolygons(readFileSync(`${base}.shp`));
const rows = readDbf(readFileSync(`${base}.dbf`));
if (shapes.length !== rows.length) throw new Error('shape and table rows differ');
const got = simplifyShared(shapes, { grid: GRID, tol: TOL });

const newer = new Map([...readFileSync(join(app, 'state-data/nm/verification/unit_layer_rule_check.md'), 'utf8')
  .matchAll(/^\| (\w+) \| units \| [\d,]+ \| ([\d,]+) \|/gm)].map((m) => [m[1], Number(m[2].replace(/,/g, ''))]));

let maxChange = 0;
const units = rows.map((r, i) => {
  const was = shapeArea(shapes[i]);
  const change = Math.abs((shapeArea(got.shapes[i]) * GRID * GRID) / was - 1) * 100;
  if (change >= 1) throw new Error(`unit ${r.GMU}: area changed ${change}%`);
  if (selfCrossings(got.shapes[i]).length) throw new Error(`unit ${r.GMU}: the outline crosses itself`);
  maxChange = Math.max(maxChange, change);
  const acres = Math.round(was / ACRE);
  if (!newer.has(r.GMU)) throw new Error(`unit ${r.GMU} is not in the newer layer`);
  return { id: r.GMU, acres, newerAcres: newer.get(r.GMU), d: got.shapes[i] };
}).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
if (newer.size !== units.length) throw new Error('the newer layer has other units');

const all = units.flatMap((u) => u.d.flat());
const x0 = Math.min(...all.map((p) => p[0]));
const y1 = Math.max(...all.map((p) => p[1]));
const width = Math.max(...all.map((p) => p[0])) - x0;
const height = y1 - Math.min(...all.map((p) => p[1]));
// Rings as steps, x to the east and y to the south from the top left corner: "x,y dx,dy dx,dy".
const steps = (ring, left, top) => ring.map(([x, y], i) => (i ? [x - ring[i - 1][0], ring[i - 1][1] - y] : [x - left, top - y]));
const ringPath = ([start, ...rest]) => `M${start.join(' ')}l${rest.map((p) => p.join(' ')).join(' ').replace(/ -/g, '-')}z`;
for (const u of units) u.d = u.d.map((ring) => ringPath(steps(ring, x0, y1))).join('');

const rule = JSON.parse(readFileSync(join(app, 'state-data/nm/app/boundaries.json'), 'utf8'));
const out = {
  slug: 'new-mexico',
  layer: 'NM_GMU',
  title: 'New Mexico GMU, Shapefile zip (October 2017)',
  agency: 'New Mexico Department of Wildlife',
  url: 'https://wildlife.dgf.nm.gov/download/nm-gmu-shapefile-2017/?wpdmdl=44883',
  published: '2017-10',
  retrieved,
  sha256: createHash('sha256').update(readFileSync(zip)).digest('hex'),
  crs: 'NAD 1983 UTM Zone 13N (EPSG:26913)',
  grid: GRID,
  tolerance: TOL,
  maxAreaChangePct: Number(maxChange.toFixed(3)),
  newer: {
    layer: "NMDGF_Game_Management_Units_I_E__v2_WFL1, layer 0 (the agency's online unit map)",
    url: 'https://services2.arcgis.com/CjbW1bVhK4dB3WOa/arcgis/rest/services/NMDGF_Game_Management_Units_I_E__v2_WFL1/FeatureServer/0',
    read: '2026-12-23',
  },
  width,
  height,
  units,
  rule: {
    title: '19.30.4 NMAC, Boundary Descriptions',
    effective: '2020-08-25',
    url: 'https://www.srca.nm.gov/parts/title19/19.030.0004.html',
    text: Object.fromEntries(rule.records.map((r) => [r.id.replace(/^GMU /, ''), r.text])),
  },
};

// The small "where is it" picture for hunt pages: the same lines, thinner. A plain module with no file reads, so the
// hunt pages' Function can use it too (src/western/unit-map.mjs).
const SMALL = { grid: 250, tol: 500 }; // at this size a line may cross itself by a hair, which can't be seen
const small = simplifyShared(shapes, SMALL).shapes;
const flat = small.flat(2);
const sx = Math.min(...flat.map((p) => p[0]));
const sy = Math.max(...flat.map((p) => p[1]));
const paths = Object.fromEntries(rows.map((r, i) => [r.GMU, small[i].map((ring) => ringPath(steps(ring, sx, sy))).join('')]));
writeFileSync(new URL('../src/western/unit-map-shapes.mjs', import.meta.url), `// Made by scripts/build-map-data.mjs from ${out.url} (${out.title}). Do not edit.
export const SHAPES = ${JSON.stringify({ 'new-mexico': { width: Math.max(...flat.map((p) => p[0])) - sx, height: sy - Math.min(...flat.map((p) => p[1])), source: out.agency, published: out.published, paths } }, null, 1)};
`);
const text = `${JSON.stringify(out, null, 1)}\n`;
writeFileSync(new URL('../data/maps/new-mexico.json', import.meta.url), text);
console.log(`${units.length} units, ${got.arcs} lines (${got.sharedArcs} used by two units), largest area change ${maxChange.toFixed(3)}%, ${gzipSync(text).length} bytes gzipped`);
for (const u of units) { const p = (u.newerAcres / u.acres - 1) * 100; if (Math.abs(p) >= 0.1) console.log(`  unit ${u.id}: newer layer ${p.toFixed(2)}%`); }
