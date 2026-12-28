#!/usr/bin/env node
// Step 2 of the western unit maps: thins the outlines that scripts/fetch-map-layers.py downloaded from the state
// agencies and writes data/maps/<slug>.json (the map pages) and src/western/unit-map-shapes.mjs (the small maps on
// hunt pages). The site build only reads the results.
//
//   python3 scripts/fetch-map-layers.py <work folder> <app repo folder>
//   node --max-old-space-size=6000 scripts/build-map-data.mjs <work folder> <app repo folder>
//
// The app repo folder gives New Mexico's boundary wording (state-data/nm/app/boundaries.json).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { labelPoint } from '../src/map-pages.mjs';
import { selfCrossings, shapeArea, simplifyShared } from './lib/topology.mjs';

const [work, app] = process.argv.slice(2);
if (!app) throw new Error('usage: build-map-data.mjs <work folder> <app repo folder>');

// grid: metres per map unit. tol: how far a line may move. small: the same for the little maps.
const SIZES = {
  alaska: { grid: 100, tol: 400, small: { grid: 1000, tol: 4000 } },
  'new-mexico': { grid: 25, tol: 50, small: { grid: 250, tol: 500 } },
  // Oregon's coordinates are in feet: the same 50 m steps and 100 m tolerance as the others.
  oregon: { grid: 164, tol: 328, small: { grid: 1640, tol: 2625 } },
};
const SIZE = { grid: 50, tol: 100, small: { grid: 500, tol: 800 } };
const ACRE = 4046.8564224;
// Idaho's and Oregon's own map pages and small maps draw the app's lines (src/map-pages.mjs). Their files here are only
// for the detailed map (src/unit-view.mjs).
const DETAIL_ONLY = ['idaho', 'oregon'];

const steps = (ring, left, top) => ring.map(([x, y], i) => (i ? [x - ring[i - 1][0], ring[i - 1][1] - y] : [x - left, top - y]));
const ringPath = ([start, ...rest]) => `M${start.join(' ')}l${rest.map((p) => p.join(' ')).join(' ').replace(/ -/g, '-')}z`;
const pathOf = (rings, box) => rings.map((r) => ringPath(steps(r, box.left, box.top))).join('');
function boxOf(shapes) {
  let [l, r, b, t] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const s of shapes) for (const ring of s) for (const [x, y] of ring) { l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); t = Math.max(t, y); }
  return { left: l, top: t, width: r - l, height: t - b };
}

/**
 * Thin a layer. An outline may not cross itself or change its area by 1% or more: a unit that does (they are small
 * or narrow) gets a finer line of its own, then the whole layer is checked again.
 */
function thinLayer(slug, layer, { grid, tol }) {
  const raw = layer.units.map((u) => u.rings);
  // Islets and slivers too small to see are left out, but never a unit's largest piece.
  const minRing = (grid * 3) ** 2;
  const keep = raw.map((rings) => { const big = Math.max(...rings.map((r) => Math.abs(shapeArea([r])))); return rings.filter((r) => { const a = Math.abs(shapeArea([r])); return a === big || a >= minRing; }); });
  const shapes = simplifyShared(keep, { grid, tol }).shapes;
  let worst = 0;
  const refined = [];
  layer.units.forEach((u, i) => {
    const was = shapeArea(raw[i]);
    const change = (s) => Math.abs((shapeArea(s) * grid * grid) / was - 1) * 100;
    // [too much area change, crossings]: the first is never allowed, a hair's crossing is taken when no line avoids it.
    const score = (s) => (change(s) >= 1 ? 1000 : 0) + selfCrossings(s).length;
    let now = score(shapes[i]);
    for (let t = tol / 2; now && t >= (now >= 1000 ? 1 : tol / 8); t /= 2) {
      const next = simplifyShared([keep[i]], { grid, tol: t }).shapes[0];
      if (score(next) >= now) continue;
      [shapes[i], now] = [next, score(next)];
      if (!refined.includes(u.id)) refined.push(u.id);
    }
    const c = change(shapes[i]);
    if (!shapes[i].length) throw new Error(`${slug} ${layer.key} ${u.id}: nothing left`);
    if (c >= 1 || selfCrossings(shapes[i]).length) console.log(`  CHECK ${slug} ${layer.key} ${u.id}: area ${c.toFixed(2)}% (${Math.round(was / ACRE)} acres), ${selfCrossings(shapes[i]).length} crossings`);
    worst = Math.max(worst, c);
  });
  if (refined.length) console.log(`  ${layer.key}: finer lines for ${refined.length} units`);
  return { shapes, worst };
}

const order = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });
const smallFile = new URL('../src/western/unit-map-shapes.mjs', import.meta.url);
const SMALL = existsSync(smallFile) ? { ...(await import(smallFile)).SHAPES } : {};
mkdirSync(new URL('../data/maps/', import.meta.url), { recursive: true });

for (const slug of ['alaska', 'arizona', 'california', 'colorado', 'idaho', 'montana', 'nevada', 'new-mexico', 'oregon', 'utah', 'washington', 'wyoming']) {
  const src = join(work, `${slug}.json`);
  if (!existsSync(src)) { console.log(`${slug}: not downloaded, left as it is`); continue; }
  const d = JSON.parse(readFileSync(src, 'utf8'));
  const size = SIZES[slug] || SIZE;
  const { grid, tol, small } = size;
  const thin = d.layers.map((l) => thinLayer(slug, l, size));
  const ground = simplifyShared([d.ground], { grid, tol: tol * 3 }).shapes;
  const box = boxOf([...ground, ...thin.flatMap((t) => t.shapes)]);
  const out = {
    slug,
    agency: d.agency,
    crs: d.crs,
    grid,
    tolerance: tol,
    width: box.width,
    height: box.height,
    // The map's top left corner in the state's own coordinates, in grid steps: x = (origin[0] + mapX) * grid.
    origin: [box.left, box.top],
    ground: pathOf(ground[0], box),
    layers: d.layers.map((l, i) => ({
      key: l.key,
      label: l.label,
      species: l.species,
      ...(l.only ? { only: l.only } : {}),
      title: l.title,
      url: l.url,
      dated: l.dated,
      ...(l.edited ? { edited: l.edited } : {}),
      retrieved: l.retrieved,
      sha256: l.sha256,
      maxAreaChangePct: Number(thin[i].worst.toFixed(3)),
      ...(Object.keys(l.groups).length ? { groups: l.groups } : {}),
      // at: where the unit's number goes and the room around it, found once here because it is slow.
      units: l.units.map((u, n) => {
        const { point, room } = labelPoint(thin[i].shapes[n].map((r) => r.map(([x, y]) => [x - box.left, box.top - y])));
        return { id: u.id, ...(u.short ? { short: u.short } : {}), acres: u.acres, at: [...point, room].map(Math.round), d: pathOf(thin[i].shapes[n], box) };
      }).sort(order),
    })),
  };
  if (slug === 'new-mexico') {
    const rule = JSON.parse(readFileSync(join(app, 'state-data/nm/app/boundaries.json'), 'utf8'));
    out.rule = {
      title: '19.30.4 NMAC, Boundary Descriptions',
      effective: '2020-08-25',
      url: 'https://www.srca.nm.gov/parts/title19/19.030.0004.html',
      text: Object.fromEntries(rule.records.map((r) => [r.id.replace(/^GMU /, ''), r.text])),
    };
  }
  const text = `${JSON.stringify(out, null, 1).replace(/\[\s+(-?\d+),\s+(-?\d+),\s+(-?\d+)\s+\]/g, '[$1, $2, $3]')}\n`;
  writeFileSync(new URL(`../data/maps/${slug}.json`, import.meta.url), text);

  if (DETAIL_ONLY.includes(slug)) { console.log(`${slug}: ${out.layers.map((l) => `${l.key} ${l.units.length}, area within ${l.maxAreaChangePct}%`).join(', ')}`); continue; }

  // At the little maps' size a line may cross itself by a hair, which can't be seen. A tiny unit keeps a visible dot.
  const min = small.grid * 4;
  const littleGround = simplifyShared([d.ground], { ...small, tol: small.tol * 1.5, minRing: (small.grid * 4) ** 2 }).shapes;
  const little = d.layers.map((l) => simplifyShared(l.units.map((u) => u.rings), { ...small, minRing: small.grid ** 2 }).shapes.map((s, n) => {
    if (s.length) return s;
    const [x, y] = l.units[n].rings[0][0].map((v) => Math.round(v / small.grid));
    const r = min / small.grid / 2;
    return [[[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]];
  }));
  const lb = boxOf([...littleGround, ...little.flat()]);
  SMALL[slug] = {
    width: lb.width,
    height: lb.height,
    ground: pathOf(littleGround[0], lb),
    layers: d.layers.map((l, i) => ({
      key: l.key, species: l.species, ...(l.only ? { only: l.only } : {}), dated: l.dated, ...(Object.keys(l.groups).length ? { groups: l.groups } : {}),
      paths: Object.fromEntries(l.units.map((u, n) => [u.id, pathOf(little[i][n], lb)]).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))),
    })),
  };
  console.log(`${slug}: ${out.layers.map((l) => `${l.key} ${l.units.length} (${Math.round(gzipSync(JSON.stringify(l)).length / 1024)} KB, area within ${l.maxAreaChangePct}%)`).join(', ')}`);
}
writeFileSync(smallFile, `// Made by scripts/build-map-data.mjs from the agencies' boundary layers named in data/maps/. Do not edit.
export const SHAPES = ${JSON.stringify(Object.fromEntries(Object.entries(SMALL).sort()), null, 1)};
`);
