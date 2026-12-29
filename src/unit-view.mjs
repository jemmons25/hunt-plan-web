// Data for the unit map that opens over the page (public/js/unit-viewer.js): the whole state with a hunt's units
// picked out, then the unit and its neighbours, then the unit on the USGS topographic map.
//
//   /data/maps/view/<slug>/<layer>.json   every unit's outline in web Mercator, so it lies on the USGS tiles
//   /data/maps/view/<slug>/hunts.json     { code: [name, [[layer, [unit ids]], ...], animal, tags, address] }; an earlier
//                                         year's hunt stops after its units, so it is left out of the unit overviews
//
// The overview beside the map (public/js/unit-overview.js) also reads each unit's size and land from the layer file. Only
// free figures are written here: harvest success and the western states' public-land share are Pro.
//
// Outlines come from data/maps/<slug>.json (scripts/fetch-map-layers.py, scripts/build-map-data.mjs). A state without
// that file, or without its origin, uses the app's own lines, which are simplified to about 900 m, and the map says so.
import { existsSync, readFileSync } from 'node:fs';
import { stateCtx, normKey, fmtDate, isBlank, num, seasonText, tagCountText } from './hunt-common.mjs';
import { NOT_PUBLISHED } from './hunt-html.mjs';
import { appHuntNumber, huntNumber } from './hunt-top.mjs';
import { seasonSummary, sexOf } from './western-hunt-render.mjs';
import { publicPct } from './charts-units.mjs';
import { finderTags } from './western-emit.mjs';
import { LIVE_STATES, STATES } from './states.mjs';
import { stateGeometry, stateRegions } from './map-pages.mjs';
import { westernSlugs, westernState } from './western-data.mjs';
import { mapData, parsePath } from './western-map-pages.mjs';
import { expandUnits, layersFor } from './western/unit-map.mjs';
import { TO_LONLAT, mercator } from './western/projection.mjs';

const APP_TOLERANCE = 900; // metres, the app's simplified lines (src/map-pages.mjs)
const EPSG = /EPSG:(\d+)/;

/** Rings in web Mercator units → one path from the state's top left corner. */
function pathFrom(rings, [ox, oy]) {
  return rings.map((ring) => {
    const pts = ring.map(([x, y]) => [Math.round(x - ox), Math.round(y - oy)]);
    let [px, py] = pts[0];
    let d = `M${px} ${py}l`;
    let n = 0;
    for (const [x, y] of pts.slice(1)) {
      if (x === px && y === py) continue;
      d += `${n ? ' ' : ''}${x - px} ${y - py}`;
      n += 1;
      [px, py] = [x, y];
    }
    return n > 1 ? `${d.replace(/ -/g, '-')}z` : '';
  }).join('');
}

/** units: [{ id, label, short, at: [x, y, room], rings }] with rings and at in the state's own coordinates. */
function layerFile({ key, name, term, agency, title, url, dated, tolerance, units, ground, project }) {
  const turn = (rings) => rings.map((r) => r.map(project));
  const drawn = units.map((u) => ({ ...u, rings: turn(u.rings) }));
  const land = ground ? turn(ground) : [];
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of [...land, ...drawn.flatMap((u) => u.rings)]) for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const box = [Math.floor(x0), Math.floor(y0)];
  return {
    key,
    json: {
      name, term, agency, title, url, dated, tolerance,
      box: [...box, Math.ceil(x1 - box[0]), Math.ceil(y1 - box[1])],
      ...(land.length ? { ground: pathFrom(land, box) } : {}),
      units: Object.fromEntries(drawn.map((u) => {
        const [x, y] = project(u.at);
        const [ex] = project([u.at[0] + u.at[2], u.at[1]]);
        return [u.id, [u.label, u.short, Math.round(x - box[0]), Math.round(y - box[1]), Math.round(Math.abs(ex - x)), pathFrom(u.rings, box), u.href || '', u.info || {}]];
      })),
    },
  };
}

const unitName = (id, term) => (/^\d/.test(id) ? `${term} ${id}` : /^[a-z]+(-[a-z0-9]+)*$/.test(id) ? (id[0].toUpperCase() + id.slice(1)).replace(/-/g, ' ') : id);
const capital = (t) => t[0].toUpperCase() + t.slice(1);

/** The layers of data/maps/<slug>.json, or null when the file can't be placed on the earth. */
function agencyLayers(slug, labels = null) {
  const data = mapData(slug);
  const code = data && data.origin && EPSG.exec(data.crs);
  if (!code) return null;
  const s = STATES.find((x) => x.slug === slug);
  const back = TO_LONLAT[code[1]];
  const project = ([x, y]) => mercator(back((data.origin[0] + x) * data.grid, (data.origin[1] - y) * data.grid));
  const term = capital((s.unitTerm && s.unitTerm.singular) || 'unit');
  return data.layers.map((l) => layerFile({
    key: l.key, name: s.name, term, agency: data.agency, title: l.title, url: l.url, dated: `${l.dated}, downloaded ${fmtDate(l.retrieved)}`, tolerance: data.tolerance * (data.crs.includes('feet') ? 0.3048 : 1), project,
    ground: parsePath(data.ground),
    units: l.units.map((u) => ({ id: u.id, label: unitName(u.id, term), short: u.short || u.id, at: u.at, rings: parsePath(u.d), info: { acres: u.acres, measured: true }, ...(labels ? labels(l.key, u.id) : {}) })),
  }));
}

const APP_LAYER = { unit: 'units', 'deer-area': 'deer-areas' };

const LAND = [['usfs_pct', 'U.S. Forest Service'], ['blm_pct', 'BLM'], ['state_pct', 'state'], ['other_federal_pct', 'other federal'], ['local_regional_public_pct', 'local'], ['other_public_pct', 'other public']];

/** A unit's size and land as its land row has them: Oregon's known public share, or the shares IDFG prints by manager. */
function landInfo(slug, id, r) {
  const row = (r.entry && (r.entry.landOwnership || [])[0]) || null;
  const drawn = slug === 'idaho' && mapData(slug) && mapData(slug).layers[0].units.find((u) => u.id === id);
  const acres = row && !isBlank(row.total_acres) ? { acres: num(row.total_acres) } : drawn ? { acres: drawn.acres, measured: true } : {};
  if (!row) return { ...acres, land: [] };
  const pub = publicPct(row);
  if (pub !== null) return { ...acres, pub, land: LAND.filter(([k]) => num(row[k]) > 0).map(([k, who]) => [who, `${row[k]}%`]) };
  const printed = row.idfg_land_by_manager_usable === false ? [] : row.idfg_land_by_manager || [];
  return { ...acres, land: printed.map((m) => [m.manager, m.printed]) };
}

/** A tag count as a number where it is one, else the agency's words, else null. */
const tagValue = (t) => (t === null || t === undefined || t === '' ? null : /^[\d,]+$/.test(String(t)) ? Number(String(t).replace(/,/g, '')) : String(t));

/** Idaho and Oregon: the agency's finer lines when they are here, else the app's. */
function appLayers(slug) {
  const g = stateGeometry(slug);
  const regions = g && stateRegions(slug);
  if (!regions) return [];
  const byId = new Map(regions.map((r) => [`${APP_LAYER[r.role]} ${normKey(r.id)}`, r]));
  const words = (key, id) => { const r = byId.get(`${key} ${normKey(id)}`); return r ? { id: r.id, label: r.label, short: r.code, ...(r.entry ? { href: `/${r.entry.path}` } : {}), info: landInfo(slug, id, r) } : {}; };
  const fine = agencyLayers(slug, words);
  if (fine) return fine;
  const s = LIVE_STATES.find((x) => x.slug === slug);
  const back = TO_LONLAT[EPSG.exec(g.coordinateSystem)[1]];
  const step = slug === 'idaho' ? 609.6 : 2000;
  return g.layers.map((l) => layerFile({
    key: APP_LAYER[l.role], name: s.name, term: 'Unit', agency: s.agency, title: l.role === 'deer-area' ? '2026 Eastern Oregon Deer Hunt Areas' : slug === 'idaho' ? 'Game Units' : 'Wildlife Management Units', url: l.source, dated: g.readOn ? `read ${fmtDate(g.readOn)}` : '', tolerance: APP_TOLERANCE,
    project: ([x, y]) => mercator(back(x * step, y * step)),
    // The deer hunt areas cover only the east, so the rest of the state is drawn behind them.
    ...(l.role === 'deer-area' ? { ground: regions.filter((r) => r.role === 'unit').flatMap((r) => r.rings) } : {}),
    units: regions.filter((r) => r.role === l.role).map((r) => ({ rings: r.rings, at: [...r.lp.point, r.lp.room], ...words(APP_LAYER[r.role], r.id) })),
  }));
}

function appHunts(slug) {
  const ctx = stateCtx(slug);
  const regions = stateRegions(slug) || [];
  const drawn = new Map(regions.filter((r) => r.entry).map((r) => [r.entry, r]));
  const out = {};
  for (const e of ctx.huntEntries) {
    const by = {};
    for (const u of ctx.unitsForHunt.get(String(e.hunt.huntCode)) || []) { const r = drawn.get(u); if (r) (by[APP_LAYER[r.role]] ||= []).push(r.id); }
    // An Oregon deer hunt can name its deer hunt area and the older units it replaced: the area is the hunt's place.
    const layers = by['deer-areas'] ? { 'deer-areas': by['deer-areas'] } : by;
    if (Object.keys(layers).length) out[e.hunt.huntCode] = [String(e.hunt.name || e.hunt.huntCode), Object.entries(layers), String(e.hunt.species || 'Other'), tagValue(tagCountText(e.hunt)), `/${e.path}`, appHuntNumber(e.hunt.huntCode).number || '', [e.hunt.weapon, seasonText(e.hunt)].filter((x) => x && x !== '—').join(', ').slice(0, 110)];
  }
  return out;
}

function westernHunts(slug) {
  const out = {};
  for (const h of westernState(slug).hunts) {
    const units = (h.units || []).filter((u) => u !== null && u !== undefined && u !== '');
    const hit = layersFor(slug, h.species).map((l) => [l.key, [...new Set(units.flatMap((u) => expandUnits(slug, u, l.key)))]]).filter(([, ids]) => ids.length);
    if (!hit.length) continue;
    const t = finderTags(h);
    const no = huntNumber(h).number || '';
    // After the address: the agency's number ('' when it prints none), then the weapon and dates that tell like-named hunts apart.
    out[h.code] = [String(h.name || [no, sexOf(h)].filter(Boolean).join(', ') || h.code), hit, ...(h.current === false ? [] : [String(h.species || 'other'), tagValue(t.total ?? t.printed), `/${slug}/hunts/${encodeURIComponent(h.code)}/`, no, [h.weapon, seasonSummary(h)].filter((x) => x && x !== NOT_PUBLISHED).join(', ').slice(0, 110)])];
  }
  return out;
}

/** The season of the app's harvest table, for the figures that don't carry their own year. */
function harvestYear(slug) {
  const f = new URL(`../data/app/${slug}/harvest.json`, import.meta.url);
  const years = existsSync(f) ? new Set(Object.values(JSON.parse(readFileSync(f, 'utf8')).files || {}).map((x) => (/\b20\d\d\b/.exec(x.source || '') || [])[0]).filter(Boolean)) : new Set();
  return years.size === 1 ? Number([...years][0]) : null;
}

export function files() {
  const western = westernSlugs();
  const states = [
    ...LIVE_STATES.filter((s) => !western.includes(s.slug)).map((s) => [s.slug, appLayers(s.slug), appHunts]),
    ...western.map((slug) => [slug, agencyLayers(slug) || [], westernHunts]),
  ];
  return states.filter(([, layers]) => layers.length).flatMap(([slug, layers, hunts]) => [
    ...layers.map((l) => ({ path: `data/maps/view/${slug}/${l.key}.json`, content: JSON.stringify({ ...l.json, harvestYear: harvestYear(slug) || undefined }) })),
    // Names alone, for the lists of units to pick from (js/state-keeps.js): the outlines are many times larger.
    { path: `data/maps/view/${slug}/names.json`, content: JSON.stringify({ layers: layers.map((l) => ({ key: l.key, term: l.json.term, units: Object.entries(l.json.units).map(([id, u]) => [id, u[0], u[1]]) })) }) },
    { path: `data/maps/view/${slug}/hunts.json`, content: JSON.stringify(hunts(slug)) },
  ]);
}

export const pages = () => [];

/** True when a state's unit map can be opened. */
export const hasUnitView = (slug) => existsSync(new URL(`../data/maps/${slug}.json`, import.meta.url)) || existsSync(new URL(`../data/app/${slug}/map`, import.meta.url));
