// Tests for the unit maps (src/map-pages.mjs): geometry integrity against the app's checksums, the SVG path
// encoder, simplification tolerance, unit ↔ shape joins, page weight, locator helper and the no-shapes fallback.
// Geometry tests need the app's boundary files (data/app/<state>/map/ or an app checkout, see map-pages.mjs);
// they are skipped, with a message, when none is present.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  adler32, parseLine, ringsToPath, simplifyRing, labelPoint, stateGeometry, stateRegions, pages, unitLocatorSvg,
  LOCATOR_TOLERANCE, PUBLIC_BINS,
} from '../src/map-pages.mjs';
import { stateCtx, isBlank, num } from '../src/hunt-common.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const appJson = (s, n) => JSON.parse(readFileSync(join(ROOT, 'data', 'app', s, `${n}.json`), 'utf8'));
const STATES = ['oregon', 'idaho'];

/** Decode an "M x y l dx dy ... z" path back to absolute points per ring. */
function decodePath(d) {
  const rings = [];
  for (const part of d.split('z').filter(Boolean)) {
    const m = /^M(-?\d+) (-?\d+)l(.*)$/.exec(part);
    assert.ok(m, `bad path segment ${part.slice(0, 40)}`);
    let x = +m[1];
    let y = +m[2];
    const pts = [[x, y]];
    const nums = (m[3].match(/-?\d+/g) || []).map(Number);
    assert.equal(nums.length % 2, 0);
    for (let i = 0; i < nums.length; i += 2) pts.push([(x += nums[i]), (y += nums[i + 1])]);
    rings.push(pts);
  }
  return rings;
}

describe('map primitives', () => {
  test('adler32 matches the app validator on a known string', () => {
    assert.equal(adler32('Wikipedia'), 0x11e60398);
  });

  test('parseLine decodes absolute first point + steps', () => {
    const f = parseLine('7|10,20 1,0 0,1 -1,0');
    assert.deepEqual(f, { id: '7', rings: [[[10, 20], [11, 20], [11, 21], [10, 21]]] });
    assert.equal(parseLine('bad'), null);
  });

  test('ringsToPath round-trips (y flipped, padded) and skips zero-length steps', () => {
    const g = { bounds: { minx: 0, miny: 0, maxx: 100, maxy: 100 } };
    const ring = [[10, 20], [11, 20], [11, 20], [11, 25], [-5, 25]];
    const back = decodePath(ringsToPath(g, [ring]))[0];
    assert.deepEqual(back, [[18, 88], [19, 88], [19, 83], [3, 83]]);
  });

  test('simplifyRing stays within tolerance and keeps the start point', () => {
    const ring = [];
    for (let i = 0; i < 200; i++) {
      const a = (i / 200) * Math.PI * 2;
      ring.push([Math.round(100 * Math.cos(a) + (i % 3)), Math.round(100 * Math.sin(a))]);
    }
    const out = simplifyRing(ring, LOCATOR_TOLERANCE);
    assert.ok(out.length < ring.length && out.length >= 4);
    assert.deepEqual(out[0], ring[0]);
    // Every dropped point lies within the tolerance of the simplified outline.
    const seg = (p, a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    };
    for (const p of ring) {
      let m = Infinity;
      for (let i = 0; i < out.length; i++) m = Math.min(m, seg(p, out[i], out[(i + 1) % out.length]));
      assert.ok(m <= LOCATOR_TOLERANCE + 1e-9, `point ${p} is ${m} from the outline`);
    }
  });

  test('labelPoint is inside the polygon', () => {
    const L = [[0, 0], [100, 0], [100, 10], [10, 10], [10, 100], [0, 100]];
    const { point, room } = labelPoint([L]);
    assert.ok(room > 0 && room <= 5.9);
    assert.ok(point[0] <= 10 || point[1] <= 10);
  });

  test('no shapes → no map, no invented boundary', () => {
    assert.equal(stateGeometry('new-mexico'), null);
    assert.equal(unitLocatorSvg('new-mexico', '1'), '');
  });
});

for (const state of STATES) {
  const g = stateGeometry(state);
  describe(`${state} map`, { skip: g ? false : `no app boundary files for ${state} on this machine` }, () => {
    const maps = appJson(state, 'maps');
    const regions = stateRegions(state);
    const ctx = stateCtx(state);

    test('every boundary line matches maps.json (file hash, feature count, per-line checksum)', () => {
      assert.deepEqual(g.dropped, []);
      for (const [name, layer] of Object.entries(maps.mapSources.layers)) {
        const l = g.layers.find((x) => x.name === name);
        assert.ok(l, `layer ${name} not loaded`);
        assert.equal(l.hashOk, true, `${name}: file sha256 differs from maps.json`);
        assert.equal(l.features.size, layer.features);
        for (const id of Object.keys(layer.adler32)) assert.ok(l.features.has(id), `${name}: feature ${id} missing`);
      }
    });

    test('statewide paths carry every vertex of the app geometry, nothing added', () => {
      for (const r of regions) {
        const back = decodePath(ringsToPath(g, r.rings));
        const want = r.rings.map((ring) => ring.filter((p, i) => !i || p[0] !== ring[i - 1][0] || p[1] !== ring[i - 1][1]).map(([x, y]) => [x - g.bounds.minx + 8, g.bounds.maxy - y + 8]));
        assert.deepEqual(back, want, r.key);
      }
    });

    test('every unit in units.json is on the map and links to its unit page', () => {
      for (const u of ctx.units) {
        const r = regions.find((x) => x.role === 'unit' && x.entry === u);
        assert.ok(r, `unit ${u.code} has no shape`);
      }
      for (const a of ctx.deerAreas) assert.ok(regions.find((x) => x.entry === a), `deer area ${a.code} has no shape`);
      const page = pages().find((p) => p.path === `${state}/map/`).body;
      for (const r of regions.filter((x) => x.entry)) assert.ok(page.includes(`href="/${r.entry.path}"`), `${r.key} not linked`);
    });

    test('public-land shading uses land-ownership.json known_public_pct verbatim, never derived', () => {
      const land = appJson(state, 'land-ownership');
      const rows = [...land.units, ...(land.huntAreas || [])];
      for (const r of regions) {
        if (r.pub === null) continue;
        const row = (r.entry && r.entry.landOwnership[0]) || null;
        if (row) assert.equal(r.pub, num(row.known_public_pct));
        else assert.ok(rows.some((x) => num(x.known_public_pct) === r.pub));
      }
      for (const r of regions) {
        const row = r.entry && r.entry.landOwnership && r.entry.landOwnership[0];
        if (row && isBlank(row.known_public_pct)) assert.equal(r.pub, null, `${r.key}: N/A must stay not published`);
      }
      const page = pages().find((p) => p.path === `${state}/map/`).body;
      assert.equal(page.includes('id="ml-pub"'), regions.some((r) => r.pub !== null), 'shading toggle only when values exist');
      assert.equal(PUBLIC_BINS.length, 5);
    });

    test('page weight under 150 KB and CSP-safe markup', () => {
      const page = pages().find((p) => p.path === `${state}/map/`).body;
      assert.ok(page.length < 150 * 1024, `${(page.length / 1024).toFixed(1)} KB`);
      assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(page.replace(/<script type="application\/ld\+json">/g, '')), 'inline script');
      assert.ok(!/<style/.test(page), 'inline <style>');
      assert.ok(page.includes('rel="noopener"') && page.includes(maps.mapSources.layers.wildlifeManagementUnits.source.replace(/&/g, '&amp;')), 'attribution links the agency layer');
      assert.ok(/not a legal boundary/.test(page));
    });

    test('locator: highlights the unit, empty for unknown keys, small', () => {
      const u = ctx.units[ctx.units.length - 1];
      const html = unitLocatorSvg(state, u.code);
      assert.ok(html.includes('class="loc-hl"'));
      assert.equal((html.match(/class="loc-hl"/g) || []).length, 1);
      assert.equal(unitLocatorSvg(state, 'NOPE-999'), '');
      assert.equal(unitLocatorSvg(state, u), html.replace(/<figcaption>[^<]*/, (m) => m));
      const two = unitLocatorSvg(state, [ctx.units[0].code, u.code]);
      assert.equal((two.match(/class="loc-hl"/g) || []).length, 2);
      assert.ok(html.length < 20 * 1024, `${(html.length / 1024).toFixed(1)} KB`);
      if (ctx.deerAreas.length) {
        const a = ctx.deerAreas[0];
        assert.ok(unitLocatorSvg(state, a.code).includes('loc-hl'));
        assert.ok(unitLocatorSvg(state, a).includes(`#m-d-`));
      }
    });

    test('deer view matches the app (WMUs not covered by a 2026 deer hunt area)', () => {
      const dirs = g.layers.map((l) => l.dir);
      const geoJs = dirs.map((d) => join(d, '..', '..', 'src', 'map', 'geo.js')).find((f) => existsSync(f));
      if (!geoJs || !regions.some((r) => r.role === 'deer-area')) return;
      const m = /DEER_VIEW_WMU_KEYS = (\[[^\]]*\])/.exec(readFileSync(geoJs, 'utf8'));
      const want = JSON.parse(m[1]).map((k) => k.slice(4)).sort();
      const got = regions.filter((r) => r.role === 'unit' && r.deerView).map((r) => r.id).sort();
      assert.deepEqual(got, want);
    });
  });
}
