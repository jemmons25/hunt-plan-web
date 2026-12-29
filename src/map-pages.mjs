// Interactive unit maps (spec §27), drawn from the boundary data the HuntPlan apps already ship.
//
//   /<state>/map/                    statewide map: every unit (Oregon WMUs, Oregon 2026 deer hunt areas as a
//                                    toggle, Idaho GMUs) as a linked, keyboard-focusable SVG shape, a search box,
//                                    a legend and optional known-public-land shading
//   unitLocatorSvg(state, keys)      small "where is it" map for unit and hunt pages
//
// Where the shapes come from (never drawn by hand, never estimated):
//   The app packs hold the agencies' own simplified boundary layers, one line per feature
//   (`ID|x,y dx,dy dx,dy ...`, first point absolute, the rest as steps; grid units of 2,000 ft in a projected
//   state coordinate system — Oregon Lambert EPSG:2992 / Idaho TM EPSG:8826). They are listed, with file hash,
//   per-feature Adler-32 checksums, source service and read date, in data/app/<state>/maps.json `mapSources`
//   (synced from the pack's data/map/map_sources.json). The .txt files themselves are looked up in:
//     1. data/app/<state>/map/<file>                      (if the app-data sync copies them; preferred)
//     2. $APP_REPO_DIR/<pack>/data/map/<file>             (the checkout the sync read)
//     3. .cache/app-repo/<pack>/data/map/<file>           (the sync's own clone, present in CI after a sync)
//     4. ../app-ms/<pack>/data/map/<file>                 (a sibling checkout, local development)
//   Every line is checked against the Adler-32 checksum in maps.json before it is drawn; a line that does not
//   match is not drawn. A state with no usable shapes gets the official agency map links instead.
//
// Projection: the coordinates are already projected (planar, equal units on both axes), so the SVG uses them
// directly with y flipped (north up). No lat/long reprojection is needed or done.
//
// Simplification: the statewide map draws every vertex of the app's layer (already simplified by the app to
// about 900 m). The small locator map's grey background is thinned again with Douglas-Peucker at
// LOCATOR_TOLERANCE grid units (4 × 2,000 ft = 8,000 ft ≈ 2.4 km, under one screen pixel at locator size); the highlighted unit keeps every vertex.
// Neither is a legal boundary; both pages say so and point to the agency maps.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { stateCtx, isBlank, isDeer, num, fmtPct, fmtDate, extLink, normKey, plural, NOT_PUBLISHED, HUNTS_CSS } from './hunt-common.mjs';
import { PCT_BINS, huntBin, huntBins, outlineSvg, pctBin, printedPrivate, unitHuntCodes } from './charts-units.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const LOCATOR_TOLERANCE = 4;
export const MAP_CSS = '<link rel="stylesheet" href="/map.css">';
const MAP_JS = '<script type="module" src="/js/map.js"></script>';
const PAD = 8;

// Layer names in map_sources.json → what the website calls them.
const LAYER_ROLE = { wildlifeManagementUnits: 'unit', easternOregonDeerHuntAreas: 'deer-area' };

// Public-land shading bins (known public %, from land-ownership.json only).
export const PUBLIC_BINS = PCT_BINS;

// ---------------------------------------------------------------------------
// Geometry

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Same Adler-32 as the app's scripts/validate-map-data.js (over UTF-16 code units; the text is ASCII). */
export function adler32(text) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < text.length; i += 1) {
    a = (a + text.charCodeAt(i)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Parse one app geometry line into { id, rings: [[[x,y],...]] } (absolute grid coordinates). */
export function parseLine(line) {
  const bar = line.indexOf('|');
  if (bar < 1) return null;
  const id = line.slice(0, bar);
  const rings = [];
  for (const ring of line.slice(bar + 1).split(';')) {
    let x = 0;
    let y = 0;
    const pts = [];
    ring.trim().split(/\s+/).forEach((pair, i) => {
      const [a, b] = pair.split(',').map(Number);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return;
      if (i === 0) [x, y] = [a, b];
      else [x, y] = [x + a, y + b];
      pts.push([x, y]);
    });
    if (pts.length >= 3) rings.push(pts);
  }
  return rings.length ? { id, rings } : null;
}

function candidateDirs(slug, pack) {
  const dirs = [join(ROOT, 'data', 'app', slug, 'map')];
  const packs = [pack, slug === 'oregon' ? 'oregon' : null].filter(Boolean);
  const repos = [process.env.APP_REPO_DIR, join(ROOT, '.cache', 'app-repo'), join(ROOT, '..', 'app-ms')].filter(Boolean);
  for (const r of repos) for (const p of packs) dirs.push(join(r, p, 'data', 'map'));
  return dirs;
}

const geoCache = new Map();

/**
 * The state's map geometry, verified against data/app/<state>/maps.json, or null when the app's shapes
 * aren't available. { slug, readOn, coordinateSystem, layers: [{ name, role, source, file, names, features: Map }],
 * bounds, width, height, dropped: [ids], sourceFile }.
 */
export function stateGeometry(slug) {
  if (geoCache.has(slug)) return geoCache.get(slug);
  const maps = readJson(join(ROOT, 'data', 'app', slug, 'maps.json'));
  const ms = maps && maps.mapSources;
  let out = null;
  if (ms && ms.layers && typeof ms.layers === 'object') {
    const layers = [];
    const dropped = [];
    for (const [name, layer] of Object.entries(ms.layers)) {
      if (!layer || !layer.file || !layer.adler32) continue;
      const dir = candidateDirs(slug, maps.pack).find((d) => existsSync(join(d, layer.file)));
      if (!dir) continue;
      const raw = readFileSync(join(dir, layer.file));
      const hashOk = createHash('sha256').update(raw).digest('hex') === layer.sha256;
      const features = new Map();
      for (const line of raw.toString('utf8').split('\n')) {
        if (!line.trim()) continue;
        const id = line.slice(0, line.indexOf('|'));
        if (adler32(line) !== layer.adler32[id]) {
          dropped.push(`${name}:${id}`);
          continue;
        }
        const f = parseLine(line);
        if (f) features.set(f.id, f);
      }
      if (!features.size) continue;
      layers.push({ name, role: LAYER_ROLE[name] || 'unit', source: layer.source, file: layer.file, names: layer.names || {}, features, hashOk, dir });
    }
    const base = layers.find((l) => l.role === 'unit') || layers[0];
    if (base) {
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (const l of layers) for (const f of l.features.values()) for (const r of f.rings) for (const [x, y] of r) {
        if (x < minx) minx = x;
        if (x > maxx) maxx = x;
        if (y < miny) miny = y;
        if (y > maxy) maxy = y;
      }
      out = {
        slug,
        readOn: ms.readOn || null,
        coordinateSystem: ms.coordinateSystem || null,
        layers,
        base,
        bounds: { minx, miny, maxx, maxy },
        width: maxx - minx + 2 * PAD,
        height: maxy - miny + 2 * PAD,
        dropped,
      };
      if (dropped.length) console.warn(`[map-pages] ${slug}: ${dropped.length} boundary line(s) failed the maps.json checksum and are not drawn: ${dropped.join(', ')}`);
    }
  }
  geoCache.set(slug, out);
  return out;
}

// Screen coordinates (y down, north up).
const sx = (g, x) => x - g.bounds.minx + PAD;
const sy = (g, y) => g.bounds.maxy - y + PAD;

/** Compact relative SVG path for rings of absolute grid points. */
export function ringsToPath(g, rings) {
  let d = '';
  for (const r of rings) {
    let px = sx(g, r[0][0]);
    let py = sy(g, r[0][1]);
    let seg = `M${px} ${py}l`;
    let first = true;
    for (let i = 1; i < r.length; i++) {
      const x = sx(g, r[i][0]);
      const y = sy(g, r[i][1]);
      const dx = x - px;
      const dy = y - py;
      if (!dx && !dy) continue;
      seg += `${first || dx < 0 ? '' : ' '}${dx}${dy < 0 ? '' : ' '}${dy}`;
      first = false;
      px = x;
      py = y;
    }
    d += first ? '' : `${seg}z`;
  }
  return d;
}

function perpDist([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const L = dx * dx + dy * dy;
  if (!L) return Math.hypot(x - ax, y - ay);
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Douglas-Peucker on a closed ring (split at the point farthest from the first). Keeps ≥ 4 points. */
export function simplifyRing(ring, tol) {
  if (ring.length <= 4 || tol <= 0) return ring;
  const dp = (pts) => {
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let best = -1;
      let bi = -1;
      for (let i = a + 1; i < b; i++) {
        const d = perpDist(pts[i], pts[a], pts[b]);
        if (d > best) [best, bi] = [d, i];
      }
      if (best > tol) {
        keep[bi] = 1;
        stack.push([a, bi], [bi, b]);
      }
    }
    return pts.filter((_, i) => keep[i]);
  };
  let far = 0;
  let fd = -1;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > fd) [fd, far] = [d, i];
  }
  const a = dp(ring.slice(0, far + 1));
  const b = dp([...ring.slice(far), ring[0]]);
  const out = [...a, ...b.slice(1, -1)];
  return out.length >= 4 ? out : ring;
}

function pointInRings([x, y], rings) {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function edgeDist(p, rings) {
  let m = Infinity;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) m = Math.min(m, perpDist(p, r[j], r[i]));
  return m;
}

/** An interior label point (grid search for the point farthest from every edge) and its clearance. */
export function labelPoint(rings) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const r of rings) for (const [x, y] of r) {
    minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  }
  let best = null;
  let room = -1;
  const search = (x0, y0, x1, y1, n) => {
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const p = [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n];
      if (!pointInRings(p, rings)) continue;
      const d = edgeDist(p, rings);
      if (d > room) [room, best] = [d, p];
    }
  };
  search(minx, miny, maxx, maxy, 16);
  if (best) {
    const sxr = (maxx - minx) / 16;
    const syr = (maxy - miny) / 16;
    search(best[0] - sxr, best[1] - syr, best[0] + sxr, best[1] + syr, 8);
  }
  return best ? { point: best, room } : { point: [(minx + maxx) / 2, (miny + maxy) / 2], room: 0 };
}

// ---------------------------------------------------------------------------
// Regions: geometry features joined to the website's unit / deer-area entries.

const titleCase = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bNp\b/g, 'NP')
    .replace(/\bMtn\b/g, 'Mtn');

const regionCache = new Map();

/** Every drawable region of a state: { key, id, role, entry|null, name, label, rings, hunts, pub, lp }. */
export function stateRegions(slug) {
  if (regionCache.has(slug)) return regionCache.get(slug);
  const g = stateGeometry(slug);
  if (!g) {
    regionCache.set(slug, null);
    return null;
  }
  const ctx = stateCtx(slug);
  const deerByKey = new Map(ctx.deerAreas.map((a) => [normKey(a.code), a]));
  const landFor = (id) => ctx.wmuLand && (ctx.wmuLand.get(normKey(id)) || ctx.wmuLand.get(normKey(id).padStart(2, '0')));
  const regions = [];
  for (const layer of g.layers) {
    for (const f of layer.features.values()) {
      const entry = layer.role === 'deer-area' ? deerByKey.get(normKey(f.id)) || null : ctx.unitByCode.get(String(f.id)) || null;
      const agencyName = layer.names[f.id];
      let name;
      let label;
      if (entry) {
        name = entry.name;
        label = entry.label;
      } else if (layer.role === 'deer-area') {
        name = `${agencyName || ''} ${f.id.slice(0, 2)}-${f.id.slice(2)}`.trim();
        label = `Deer hunt area ${name}`;
      } else {
        name = agencyName && agencyName !== f.id ? titleCase(agencyName) : `Unit ${f.id}`;
        label = /^unit\b/i.test(name) ? name : `Unit ${f.id} · ${name}`;
      }
      const landRow = entry ? (entry.landOwnership || [])[0] : layer.role === 'unit' ? landFor(f.id) : null;
      const pubN = landRow && !isBlank(landRow.known_public_pct) ? num(landRow.known_public_pct) : null;
      const priv = entry && layer.role === 'unit' ? printedPrivate(landRow) : null;
      const codes = entry ? unitHuntCodes(ctx, entry) : [];
      regions.push({
        key: `${layer.role === 'deer-area' ? 'd' : 'u'}-${f.id}`,
        id: f.id,
        role: layer.role,
        entry,
        name,
        label,
        code: layer.role === 'deer-area' ? `${f.id.slice(0, 2)}-${f.id.slice(2)}` : f.id,
        rings: f.rings,
        hunts: codes.length,
        deerHunts: codes.filter((c) => isDeer(ctx.huntByCode.get(c).hunt.species)).length,
        pub: pubN,
        priv,
        lp: labelPoint(f.rings),
      });
    }
  }
  // Oregon deer view: WMUs that no 2026 deer hunt area covers (the app's deer map shows units 10–30 there).
  const deer = regions.filter((r) => r.role === 'deer-area');
  for (const r of regions) {
    if (r.role !== 'unit') continue;
    r.deerView = !deer.length || !deer.some((d) => pointInRings(r.lp.point, d.rings));
  }
  regionCache.set(slug, regions);
  return regions;
}

/** What the state's map can be shaded by, first = shown first. Every figure is free and as the agency's data has it. */
function figuresFor(regions, s) {
  const max = Math.max(1, ...regions.map((r) => r.hunts));
  const out = [{
    id: 'hunts', attr: 'h', label: 'Number of hunts', bins: huntBins(max).map((b) => b.label), missing: null,
    bin: (r) => huntBin(huntBins(max), r.hunts), deerBin: (r) => huntBin(huntBins(max), r.deerHunts),
    note: `Hunts listed for the unit in the ${s.name} app. A hunt listed under several units counts once in each. More hunts doesn’t mean more tags.`,
  }];
  if (regions.some((r) => r.pub !== null)) out.unshift({
    id: 'pub', attr: 'p', label: 'Public land', bins: PCT_BINS.map((b) => b[2]), missing: NOT_PUBLISHED, bin: (r) => pctBin(r.pub),
    note: `Share of each unit that is known public land, from the ${s.name} app’s land-ownership table (${s.agencyShort} unit boundaries over public land ownership layers). Private, unknown and tribal land are not public.`,
  });
  if (regions.some((r) => r.priv)) out.push({
    id: 'priv', attr: 'v', label: 'Private land', bins: PCT_BINS.map((b) => b[2]), missing: `None printed`, bin: (r) => pctBin(r.priv ? r.priv.pct : null),
    note: `The “Private” percent ${s.agencyShort} prints for each unit. ${s.agencyShort} publishes no public-land percent, so none is shown.`,
  });
  return out;
}

function regionTitle(r, s) {
  const bits = [r.label];
  if (r.entry) bits.push(plural(r.hunts, 'hunt'));
  else bits.push(`no hunts in the ${s.name} app`);
  if (r.priv) bits.push(`${r.priv.printed} private land`);
  else if (s.slug !== 'idaho') bits.push(r.pub === null ? `known public land: ${NOT_PUBLISHED.toLowerCase()}` : `${fmtPct(r.pub)} known public land`);
  return bits.join(' · ');
}

// ---------------------------------------------------------------------------
// Statewide map

function statewideSvg(ctx, g, regions, figures) {
  const { s, state } = ctx;
  const hasDeer = regions.some((r) => r.role === 'deer-area');
  const vbW = Math.ceil(g.width);
  const vbH = Math.ceil(g.height);
  const scale = Math.max(vbW, vbH) / 1000; // font sizes in grid units relative to a ~1000-unit map
  const shape = (r) => {
    const cls = ['r', r.entry && r.hunts ? 'on' : 'off', r.role === 'unit' && r.deerView ? 'west' : ''].filter(Boolean).join(' ');
    const t = esc(regionTitle(r, s));
const west = r.role === 'unit' && r.deerView && hasDeer;
    const figs = figures.map((f) => ` data-b${f.attr}="${f.bin(r)}"${west && f.deerBin ? ` data-bd="${f.deerBin(r)}"` : ''}`).join('');
    const attrs = `class="${cls}" id="m-${esc(r.key)}" data-k="${esc(r.key)}" data-code="${esc(r.code)}" data-name="${esc(r.name)}" data-h="${r.hunts}"${west ? ` data-hd="${r.deerHunts}"` : ''}${r.pub === null ? '' : ` data-pub="${esc(fmtPct(r.pub))}"`}${r.priv ? ` data-priv="${esc(r.priv.printed)}"` : ''}${figs}`;
    const path = `<path d="${ringsToPath(g, r.rings)}"/>`;
    return r.entry
      ? `<a href="/${esc(r.entry.path)}" ${attrs} aria-label="${t}"><title>${t}</title>${path}</a>`
      : `<g ${attrs} role="img" aria-label="${t}"><title>${t}</title>${path}</g>`;
  };
  const label = (r) => {
    const text = r.code;
    // The figures whose shade is dark here, so the label turns white.
    const dark = figures.filter((f) => f.bin(r) !== 'x' && Number(f.bin(r)) >= f.bins.length - 2).map((f) => f.attr).join(' ');
    const fs = Math.min(16 * scale, Math.max(7 * scale, r.lp.room * 0.75));
    if (r.lp.room * 2 < fs * 0.62 * text.length || r.lp.room < 4) return '';
    return `<text data-k="${esc(r.key)}"${r.role === 'unit' && r.deerView ? ' class="west"' : ''}${dark ? ` data-d="${dark}"` : ''} x="${Math.round(sx(g, r.lp.point[0]))}" y="${Math.round(sy(g, r.lp.point[1]) + fs * 0.35)}" font-size="${Math.round(fs)}">${esc(text)}</text>`;
  };
  const units = regions.filter((r) => r.role === 'unit');
  const deer = regions.filter((r) => r.role === 'deer-area');
  return `<svg class="statemap" viewBox="0 0 ${vbW} ${vbH}" role="group" aria-labelledby="map-title map-desc">
<title id="map-title">${esc(s.name)} ${esc(s.slug === 'idaho' ? 'game management units' : 'hunting units')}</title>
<desc id="map-desc">Each shape is a unit and links to its page. The shade shows the figure picked above the map; the legend and the list under the map give the same figures as text. The same units are listed as links under the map.</desc>
<g class="lyr lyr-units">${units.map(shape).join('')}</g>
${hasDeer ? `<g class="lyr lyr-deer">${deer.map(shape).join('')}</g>` : ''}
<g class="lbl lbl-units" aria-hidden="true">${units.map(label).join('')}</g>
${hasDeer ? `<g class="lbl lbl-deer" aria-hidden="true">${deer.map(label).join('')}</g>` : ''}
</svg>`;
}

function regionList(regions, role, s) {
  const list = regions.filter((r) => r.role === role).sort((a, b) => String(a.code).localeCompare(String(b.code), 'en', { numeric: true }));
  return `<ul class="map-list">${list
    .map((r) => {
      const meta = `${r.entry ? plural(r.hunts, 'hunt') : `no hunts in the ${s.name} app`}${r.pub === null ? '' : ` · ${fmtPct(r.pub)} public`}${r.priv ? ` · ${r.priv.printed} private` : ''}`;
      const inner = `<strong>${esc(r.role === 'deer-area' ? r.name : r.label)}</strong><span>${esc(meta)}</span>`;
      return `<li data-k="${esc(r.key)}" data-q="${esc(`${r.code} ${normKey(r.code)} ${r.name} ${r.label}`.toLowerCase())}">${r.entry ? `<a href="/${esc(r.entry.path)}">${inner}</a>` : `<span class="map-list-off">${inner}</span>`}</li>`;
    })
    .join('')}</ul>`;
}

function attribution(ctx, g) {
  const { s } = ctx;
  const read = g.readOn ? fmtDate(g.readOn) : null;
  return `<p class="map-attrib">Boundaries: ${esc(s.agency)} map data (${g.layers.map((l) => extLink(l.source, l.role === 'deer-area' ? '2026 Eastern Oregon Deer Hunt Areas' : s.slug === 'idaho' ? 'Game Units' : 'Wildlife Management Units')).join(', ')})${read ? `, read ${esc(read)}` : ''}, the same simplified lines the ${esc(s.name)} app uses (about 900 m). For choosing a unit only, not a legal boundary and not for navigation. Use ${esc(s.agencyShort)} maps and the regulations for exact boundary lines.</p>`;
}

/**
 * The legend is also a count: how many units fall in each group. Pressing a group picks its units out on the map and
 * names them, so nothing depends on telling the shades apart.
 */
function legend(regions, figures) {
  const hasDeer = regions.some((r) => r.role === 'deer-area');
  const block = (f, layer) => {
    const list = regions.filter((r) => (layer === 'deer' ? r.role === 'deer-area' || r.deerView : r.role === 'unit'));
    const bin = (r) => (layer === 'deer' && r.role === 'unit' && f.deerBin ? f.deerBin(r) : f.bin(r));
    const count = (b) => list.filter((r) => bin(r) === b).length;
    const rows = [...f.bins.map((t, i) => [String(i), t]), ...(f.missing ? [['x', f.missing]] : [])].map(([b, t]) => [b, t, count(b)]);
    const top = Math.max(...rows.map((x) => x[2]));
    return `<div class="lg-block lg-${f.id} lg-${layer}"><h2>${esc(layer === 'deer' && f.deerBin ? 'Number of deer hunts' : f.label)}</h2>
<div class="lg-rows">${rows.filter(([b, , n]) => n || (b !== 'x' && b !== '0')).map(([b, t, n]) => `<button type="button" class="lg-row" data-fig="${f.id}" data-bin="${b}" aria-pressed="false"${n ? '' : ' disabled'}><span class="sw sw-${f.attr}${b}"></span><span class="lg-t">${esc(t)}</span><span class="lg-bar" aria-hidden="true"><i style="width:${Math.round((n / top) * 100)}%"></i></span><span class="lg-n">${n}<span class="visually-hidden"> ${n === 1 ? 'unit' : 'units'}</span></span></button>`).join('')}</div>
<p class="small">${esc(f.note)}</p></div>`;
  };
  return `<div class="map-legend" role="group" aria-label="Legend">${figures.map((f) => block(f, 'units') + (hasDeer ? block(f, 'deer') : '')).join('')}<p class="lg-pick small" role="status">Press a group to find its units on the map.</p></div>`;
}

function officialLinksBlock(ctx) {
  const { s, state } = ctx;
  const units = ctx.units.filter((u) => (u.mapLinks || []).some((m) => /^https?:\/\//.test(String(m.sourceUrl || ''))));
  return units.length
    ? `<ul class="link-list map-official">${units
        .map((u) => {
          const m = u.mapLinks.find((x) => /^https?:\/\//.test(String(x.sourceUrl || '')));
          return `<li><a href="/${esc(u.path)}">${esc(u.label)}</a> · ${extLink(m.sourceUrl, m.label || 'Official map')}</li>`;
        })
        .join('')}</ul>`
    : `<p>${esc(NOT_PUBLISHED)}: no official unit map links are listed in the ${esc(s.name)} app. See the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>.</p>${ctx.units.length ? `<p><a href="/${state}/units/">All ${esc(s.name)} units</a></p>` : ''}`;
}

function mapPage(s) {
  const ctx = stateCtx(s.slug);
  const { state } = ctx;
  const g = stateGeometry(state);
  const regions = stateRegions(state);
  const head = `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/map/`, 'Map']])}`;
  const unitWord = state === 'idaho' ? 'game management units' : 'wildlife management units';
  if (!g || !regions || !regions.length) {
    return {
      path: `${state}/map/`,
      title: `${s.name} hunting unit maps`,
      description: `Official ${s.agencyShort} unit maps for every ${s.name} hunting unit in the HuntPlan app.`,
      bodyClass: 'map-page',
      body: `${head}
${pageHead(`${esc(s.name)} · maps`, `${esc(s.name)} unit maps`, `The ${esc(s.name)} app’s boundary shapes aren’t available to the website yet, so no map is drawn here. These are the official ${esc(s.agencyShort)} maps.`)}
${HUNTS_CSS}${MAP_CSS}
<section class="section section-tight"><div class="wrap">${officialLinksBlock(ctx)}${disclaimerBlock()}</div></section>`,
    };
  }
  const hasDeer = regions.some((r) => r.role === 'deer-area');
  const figures = figuresFor(regions, s);
  const nUnits = regions.filter((r) => r.role === 'unit').length;
  const nDeer = regions.filter((r) => r.role === 'deer-area').length;
  const controls = `<div class="map-controls">
  ${hasDeer ? `<fieldset class="seg"><legend class="map-sr">Map layer</legend>
    <input type="radio" name="map-layer" id="ml-units" value="units" checked><label for="ml-units">Units (WMUs)</label>
    <input type="radio" name="map-layer" id="ml-deer" value="deer"><label for="ml-deer">2026 deer hunt areas</label>
  </fieldset>` : ''}
  <fieldset class="seg"><legend>Shade by</legend>
    ${figures.map((f, i) => `<input type="radio" name="map-fig" id="ml-${f.id}" value="${f.id}"${i ? '' : ' checked'}><label for="ml-${f.id}">${esc(f.label)}</label>`).join('')}
  </fieldset>
  <div class="map-search" hidden><label for="map-q">Find a unit</label><input type="search" id="map-q" placeholder="Unit number or name" autocomplete="off" aria-describedby="map-q-status"><span id="map-q-status" class="small" role="status" aria-live="polite"></span></div>
</div>`;
  return {
    path: `${state}/map/`,
    title: `${s.name} hunting unit map — every ${state === 'idaho' ? 'GMU' : 'WMU'}${hasDeer ? ' and 2026 deer hunt area' : ''}`,
    description: `Interactive map of ${nUnits} ${s.name} ${unitWord}${hasDeer ? ` and ${nDeer} 2026 deer hunt areas` : ''}, from ${s.agencyShort} boundary data. Click a unit for its hunts, land ownership, access and official maps.`,
    bodyClass: 'map-page',
    body: `${head}
${pageHead(`${esc(s.name)} · ${esc(ctx.year)} data`, `${esc(s.name)} unit map`, `${esc(plural(nUnits, state === 'idaho' ? 'game management unit' : 'wildlife management unit'))}${hasDeer ? ` and ${esc(plural(nDeer, '2026 deer hunt area'))}` : ''}. Pick a unit to see its hunts, land, access and official maps.`)}
${HUNTS_CSS}${MAP_CSS}
<section class="section section-tight"><div class="wrap map-layout" data-map-state="${esc(state)}">
  <div class="map-main">
    ${controls}
    <div class="map-frame"><div class="map-scroll">${statewideSvg(ctx, g, regions, figures)}</div><div class="map-tip" hidden></div></div>
    <p class="map-tools" hidden><label class="map-check"><input type="checkbox" id="map-nums"> Print the figures on the map</label><button type="button" class="btn btn-sm btn-ghost btn-ghost-dark map-zoom" aria-pressed="false">Bigger map</button></p>
    ${attribution(ctx, g)}
  </div>
  <aside class="map-side">
    ${legend(regions, figures)}
    <div class="side-card"><h3>${esc(s.name)}</h3><a href="/${state}/units/">Sort and filter units</a><a href="/${state}/hunts/">All hunts</a><a href="/${state}/">${esc(s.name)} overview →</a></div>
  </aside>
  <div class="map-lists">
    <h2 class="h-sub" id="unit-list">${state === 'idaho' ? 'Game management units' : 'Wildlife management units'}</h2>
    ${regionList(regions, 'unit', s)}
    ${hasDeer ? `<h2 class="h-sub" id="deer-list">2026 deer hunt areas</h2><p class="small">In 2026 Eastern Oregon deer hunt areas replaced the old WMU-based mule deer hunt areas. West of them, deer hunts still use units 10–30.</p>${regionList(regions, 'deer-area', s)}` : ''}
    <h2 class="h-sub">Official ${esc(s.agencyShort)} unit maps</h2>
    <details class="map-more"><summary>Show the official map links</summary>${officialLinksBlock(ctx)}</details>
    ${disclaimerBlock()}
  </div>
</div></section>
${MAP_JS}`,
  };
}

/** The /<state>/map/ page for every live state. */
export function pages() {
  // A state gets a map page once the app has its units (shapes, or at least units with official map links).
  return LIVE_STATES.filter((s) => stateGeometry(s.slug) || stateCtx(s.slug).units.length).map((s) => mapPage(s));
}

// ---------------------------------------------------------------------------
// Locator map

const locatorBg = new Map();

/** Grey state silhouette (every unit of the base layer, thinned at LOCATOR_TOLERANCE). */
function locatorBackground(g) {
  if (locatorBg.has(g.slug)) return locatorBg.get(g.slug);
  const d = [...g.base.features.values()].map((f) => ringsToPath(g, f.rings.map((r) => simplifyRing(r, LOCATOR_TOLERANCE)))).join('');
  const out = `<path class="loc-bg" d="${d}"/>`;
  locatorBg.set(g.slug, out);
  return out;
}

/**
 * Small map of the state with one or more units highlighted, for unit and hunt pages.
 *   state    'oregon' | 'idaho'
 *   unitKey  a unit code ("46", "4A"), an Oregon deer hunt area ("NE-05" / "NE05"), a unit/area entry from
 *            stateCtx (anything with .kind and .code), or an array of those
 *   opts     { caption?: string (plain text), link?: boolean (default true: link to the statewide map),
 *              hunt?: hunt code, so the map that opens shows all of the hunt's units }
 * Returns '' when the state has no app shapes or none of the keys is on the map (nothing is ever invented).
 */
export function unitLocatorSvg(state, unitKey, opts = {}) {
  const g = stateGeometry(state);
  const regions = stateRegions(state);
  if (!g || !regions) return '';
  const keys = (Array.isArray(unitKey) ? unitKey : [unitKey]).filter((k) => k !== null && k !== undefined && k !== '');
  const hits = [];
  for (const k of keys) {
    let r;
    if (typeof k === 'object') {
      const role = k.kind === 'deer-area' ? 'deer-area' : 'unit';
      r = regions.find((x) => x.role === role && normKey(x.id) === normKey(k.code));
    } else {
      const nk = normKey(k);
      r = regions.find((x) => x.role === 'unit' && normKey(x.id) === nk) || regions.find((x) => x.role === 'deer-area' && normKey(x.id) === nk);
    }
    if (r && !hits.includes(r)) hits.push(r);
  }
  if (!hits.length) return '';
  const s = LIVE_STATES.find((x) => x.slug === state);
  const names = hits.map((r) => r.label);
  const what = names.length === 1 ? names[0] : `${names.length} units (${hits.map((r) => r.code).join(', ')})`;
  const id = `loc-${hits.map((r) => r.key).join('_')}`.replace(/[^A-Za-z0-9_-]/g, '');
  const vbW = Math.ceil(g.width);
  const vbH = Math.ceil(g.height);
  const svg = `<svg class="loc-svg" viewBox="0 0 ${vbW} ${vbH}" role="img" aria-labelledby="${id}-t"><title id="${id}-t">Where ${esc(what)} is in ${esc(s ? s.name : state)}</title>${locatorBackground(g)}${hits.map((r) => `<path class="loc-hl" d="${ringsToPath(g, r.rings)}"/>`).join('')}</svg>`;
  const open = opts.link === false ? '' : unitMapLink(state, hits[0], opts.hunt);
  return `${MAP_CSS}<figure class="map-locator">${open ? `<a ${open}>${svg}</a>` : svg}<figcaption>${esc(opts.caption || what)}<span class="small">Simplified ${esc(s ? s.agencyShort : '')} boundaries</span>${open ? `<a class="btn btn-sm btn-accent" ${open}>Open the unit map</a>` : ''}</figcaption></figure>`;
}

/** A link's attributes: opens the unit map over the page (js/unit-viewer.js), or the statewide page without scripts. */
const unitMapLink = (state, r, hunt = '') => `href="/${esc(state)}/map/#m-${esc(r.key)}" data-unit-map="${esc(state)}" ${hunt ? `data-hunt="${esc(hunt)}"` : `data-layer="${r.role === 'deer-area' ? 'deer-areas' : 'units'}" data-unit="${esc(r.id)}"`}`;

/** The region drawn for a unit or deer-area entry, or null. */
export function regionFor(state, u) {
  const regions = stateRegions(state);
  return (regions && regions.find((r) => r.entry === u)) || null;
}

/** A unit's own outline as a small picture. '' without a shape. */
export function unitOutline(state, u) {
  const r = u && regionFor(state, u);
  return r ? outlineSvg(r.rings, simplifyRing) : '';
}

/** The statewide map as one shaded picture (unit index). '' without shapes. */
export function mapThumb(state) {
  const g = stateGeometry(state);
  const regions = stateRegions(state);
  if (!g || !regions) return '';
  const s = LIVE_STATES.find((x) => x.slug === state);
  const f = figuresFor(regions, s)[0];
  const units = regions.filter((r) => r.role === 'unit');
  const what = f.id === 'pub' ? 'share of known public land' : 'number of hunts';
  return `<svg class="map-thumb" viewBox="0 0 ${Math.ceil(g.width)} ${Math.ceil(g.height)}" width="${Math.ceil(g.width)}" height="${Math.ceil(g.height)}" role="img" aria-label="${esc(s.name)} units shaded by ${what}">${units.map((r) => `<path class="sw-${f.attr}${f.bin(r)}" d="${ringsToPath(g, r.rings.map((x) => simplifyRing(x, LOCATOR_TOLERANCE / 2)))}"/>`).join('')}</svg>
<p class="thumb-key small">${esc(f.label)}: ${f.bins.map((t, i) => (units.some((r) => f.bin(r) === String(i)) ? `<span><span class="sw sw-${f.attr}${i}"></span>${esc(t)}</span>` : '')).join(' ')}</p>`;
}

/**
 * The unit close up, with the units around it as links. The unit keeps every vertex of the app's layer; the ones
 * around it are thinned to about a screen pixel. '' without a shape.
 */
export function unitAreaMap(state, u) {
  const g = stateGeometry(state);
  const me = regionFor(state, u);
  if (!g || !me) return '';
  const s = LIVE_STATES.find((x) => x.slug === state);
  const box = (rings) => {
    const p = rings.flat();
    const xs = p.map(([x]) => sx(g, x));
    const ys = p.map(([, y]) => sy(g, y));
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const [x0, y0, x1, y1] = box(me.rings);
  const W = Math.round(Math.max((x1 - x0) * 2.1, (y1 - y0) * 2.1 * 1.45, 90));
  const H = Math.round(W / 1.45);
  const vx = Math.round((x0 + x1 - W) / 2);
  const vy = Math.round((y0 + y1 - H) / 2);
  const inView = (x, y) => x > vx && x < vx + W && y > vy && y < vy + H;
  const near = stateRegions(state).filter(
    (r) => r !== me && (u.kind === 'deer-area' ? r.role === 'deer-area' || r.deerView : r.role === 'unit') && r.rings.some((ring) => ring.some(([x, y]) => inView(sx(g, x), sy(g, y))))
  );
  const fs = W / 26;
  const label = (r, cls) => {
    const x = sx(g, r.lp.point[0]);
    const y = sy(g, r.lp.point[1]);
    if (r !== me && (x < vx + fs || x > vx + W - fs || y < vy + fs || y > vy + H - fs)) return '';
    return `<text class="${cls}" x="${Math.round(x)}" y="${Math.round(y + fs * 0.35)}" font-size="${Math.round((r === me ? fs * 1.35 : fs) * 10) / 10}">${esc(r.code)}</text>`;
  };
  const shape = (r) => {
    const path = `<path d="${ringsToPath(g, r.rings.map((ring) => simplifyRing(ring, W / 450)))}"/>`;
    return r.entry ? `<a href="/${esc(r.entry.path)}" aria-label="${esc(r.label)}"><title>${esc(r.label)}</title>${path}</a>` : `<g>${path}</g>`;
  };
  return `${MAP_CSS}<figure class="unit-area"><svg viewBox="${vx} ${vy} ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="${esc(me.label)} and the units around it"><g class="ua-near">${near.map(shape).join('')}</g><a ${unitMapLink(state, me)} aria-label="Map of ${esc(me.label)}"><path class="ua-me" d="${ringsToPath(g, me.rings)}"/></a><g class="ua-lbl" aria-hidden="true">${near.map((r) => label(r, '')).join('')}${label(me, 'me')}</g></svg>
<figcaption class="small">Tap the orange unit for a closer map, or a unit around it to open its page. Simplified ${esc(s.agencyShort)} boundaries, not a legal boundary. <a ${unitMapLink(state, me)}>See it on the ${esc(s.name)} map</a> or open the <a ${unitMapLink(state, me)} data-step="detail">detailed map</a>.</figcaption></figure>`;
}
