// /maps/ (choose a state) and /<western state>/map/ (Oregon's and Idaho's are in src/map-pages.mjs).
//
// Every map is drawn from data/maps/<slug>.json, made by scripts/fetch-map-layers.py and scripts/build-map-data.mjs
// from the agency's own boundary layers; no shape is ever drawn from anything else. A state without that file says so,
// links the agency's map and lists its units. Where each animal has its own areas (Wyoming, Utah), each gets a page:
// /wyoming/map/ is the first animal and /wyoming/map/elk/ another. js/western-map.js adds the panel, zoom and search.
//
// Counts are the Hunt Explorer's: this year's hunts (current !== false), matched by unit as finder-core.js does.

import { existsSync, readFileSync } from 'node:fs';
import { MAP_SOURCES } from './map-sources.mjs';
import { LIVE_STATES, STATES } from './states.mjs';
import { crumbs, disclaimerBlock, esc, pageHead } from './layout.mjs';
import { extLink, fmtDate, plural } from './hunt-common.mjs';
import { stateGeometry, stateRegions } from './map-pages.mjs';
import { westernSlugs, westernState } from './western-data.mjs';
import { speciesLabel } from './western-hunt-render.mjs';
import { expandUnits, hasUnitMap, layersFor, mapViews } from './western/unit-map.mjs';
import { bareUnit, speciesGroup } from '../public/js/finder-core.js';
import { westPicture } from './charts-home.mjs';
import { binOf, finderHref, huntBins, labelSize, writeCounts } from '../public/js/western-map-geom.js';

export { unitMapSVG } from './western/unit-map.mjs';

const STYLES = ['/hunts.css', '/map.css', '/western-map.css'];
const cap = (t) => t[0].toUpperCase() + t.slice(1);

/** A unit's path in data/maps/<slug>.json back to rings of points. */
export function parsePath(d) {
  return d.split('z').filter(Boolean).map((part) => {
    const n = part.match(/-?\d+/g).map(Number);
    const ring = [[n[0], n[1]]];
    for (let i = 2; i < n.length; i += 2) { const [x, y] = ring[ring.length - 1]; ring.push([x + n[i], y + n[i + 1]]); }
    return ring;
  });
}

/** The state's outlines file, or null. */
export function mapData(slug) {
  if (!loaded.has(slug)) {
    const f = new URL(`../data/maps/${slug}.json`, import.meta.url);
    loaded.set(slug, existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
  }
  return loaded.get(slug);
}
const loaded = new Map();

const countSpecies = (hunts) => {
  const n = {};
  for (const h of hunts) { const g = speciesGroup(h.species) || 'other'; n[g] = (n[g] || 0) + 1; }
  return Object.fromEntries(Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
};

const unitsOf = (h) => (h.units || []).filter((u) => u !== null && u !== undefined && u !== '');

/** The hunts of a map page: its animal's, or on a shared map every animal without a layer of its own. */
function viewHunts(slug, view, hunts) {
  return hunts.filter((h) => (view.species ? speciesGroup(h.species) === view.species : true) && layersFor(slug, h.species).some((l) => l.key === view.layer));
}

/**
 * Every unit this year's hunts name: { key, label, hunts, species } sorted by label, plus the hunts that name none.
 * view (mapViews): only that map's animals and unit names.
 */
export function unitTable(slug, view = null) {
  const state = westernState(slug);
  if (!state) return null;
  const now = state.hunts.filter((h) => h.current !== false);
  const layers = view ? mapData(slug).layers : [];
  const only = layers.filter((l) => l.only);
  const mine = only.find((l) => view && l.key === view.layer);
  const fits = (u) => (mine ? new RegExp(mine.only, 'i').test(u) : !only.some((l) => new RegExp(l.only, 'i').test(u)));
  const hunts = (view ? viewHunts(slug, view, now) : now).filter((h) => !mine || unitsOf(h).some((u) => fits(String(u))));
  const by = new Map();
  for (const h of hunts) for (const u of new Map(unitsOf(h).filter((x) => fits(String(x))).map((x) => [bareUnit(x), String(x)]))) {
    const [key, label] = u;
    if (!by.has(key)) by.set(key, { key, label, hunts: [] });
    by.get(key).hunts.push(h);
  }
  const units = [...by.values()].map((u) => ({ ...u, species: countSpecies(u.hunts) })).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
  return { state, hunts, units, noUnit: hunts.filter((h) => !unitsOf(h).length) };
}

/** The drawn units of one map joined to the hunts: own = hunts naming this unit, groups = wider unit names that take it in. */
export function drawnUnits(slug, view = mapViews(slug)[0], table = unitTable(slug, view), layer = mapData(slug).layers.find((l) => l.key === view.layer)) {
  const byKey = new Map(table.units.map((u) => [u.key, u]));
  const found = table.units.map((u) => ({ u, ids: expandUnits(slug, u.label, view.layer) }));
  const wide = found.filter((x) => x.ids.length && bareUnit(x.ids[0]) !== x.u.key);
  return {
    units: layer.units.map((s) => {
      const own = byKey.get(bareUnit(s.id)) || null;
      const groups = wide.filter((w) => w.ids.includes(s.id)).map((w) => w.u);
      const all = [...new Set([...(own ? own.hunts : []), ...groups.flatMap((g) => g.hunts)])];
      return { ...s, own, groups, total: all.length, species: countSpecies(all) };
    }),
    groups: wide.map((w) => w.u),
    // Unit words in the hunts that match nothing drawn.
    undrawn: found.filter((x) => !x.ids.length).map((x) => x.u),
  };
}

const speciesText = (sp) => Object.entries(sp).map(([k, n]) => `${speciesLabel(k)} ${n}`).join(' · ');
/** "Unit 5", "Hunt area 12"; a name is left as the agency prints it. */
const unitName = (label, term = 'unit') => (/^\d/.test(label) ? `${cap(term)} ${label}` : /^[a-z]+(-[a-z0-9]+)*$/.test(label) ? cap(label.replace(/-/g, ' ')) : label);

/** One unit in the list. The figure is what its link opens: the hunts listed under this very name. */
function listItem(slug, { id = '', label, own, species, groups = [], term, only = '' }) {
  const name = unitName(label, term);
  const mine = own ? own.species : {};
  const inner = `<strong>${esc(name)}</strong><span class="wm-count">${esc(own ? speciesText(mine) : groups.length ? 'No hunts by itself' : 'No hunts listed')}</span>`;
  // One wider name and no hunts of its own: open that name's hunts.
  const target = own ? label : groups.length === 1 ? groups[0].label : '';
  const note = groups.length ? `<span>Also part of ${esc(groups.map((g) => `${unitName(g.label, term)} (${plural(g.hunts.length, 'hunt')})`).join(', '))}</span>` : '';
  return `<li${id ? ` data-k="${esc(id)}"` : ''} data-u="${esc(label)}" data-s="${esc(writeCounts(mine))}"${groups.length ? ` data-all="${esc(writeCounts(species))}"` : ''}>${target ? `<a href="${esc(finderHref(slug, target, only))}">${inner}${note}</a>` : `<span class="map-list-off">${inner}${note}</span>`}</li>`;
}

function speciesSelect(units, only = '') {
  // One animal's map: nothing to choose, but the script reads the animal from here.
  if (only) return `<select id="wm-species" hidden aria-label="Animal"><option value="${esc(only)}" selected>${esc(speciesLabel(only))}</option></select>`;
  const n = {};
  for (const u of units) for (const k of Object.keys(u.species)) n[k] = (n[k] || 0) + 1;
  const keys = Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b));
  return `<label for="wm-species">Animal</label><select id="wm-species"><option value="">All animals</option>${keys.map((k) => `<option value="${esc(k)}">${esc(speciesLabel(k))} (${n[k]} ${n[k] === 1 ? 'unit' : 'units'})</option>`).join('')}</select>`;
}

const controls = (units, only = '') => `<div class="map-controls wm-controls" hidden>
  <div class="wm-field"><label for="wm-q">Find a unit</label><input type="search" id="wm-q" placeholder="Unit number or name" autocomplete="off" aria-describedby="wm-status"></div>
  ${only ? speciesSelect(units, only) : `<div class="wm-field">${speciesSelect(units)}</div>`}
  <span id="wm-status" class="small" role="status" aria-live="polite"></span>
</div>`;

const LAND_NOTE = 'Public land isn’t shown on this map. Even where land is public, that doesn’t guarantee you can legally reach it or hunt it.';

function svgMap(slug, data, view, units, name, term) {
  const { width: W, height: H } = data;
  const bins = huntBins(Math.max(1, ...units.map((u) => u.total)));
  const per = Math.max(W, H) / 760; // the page redraws the numbers for its real size
  // Some states' areas lie on top of each other, so the smaller ones are drawn last and can be tapped.
  const drawn = [...units].sort((a, b) => b.acres - a.acres);
  const shapes = drawn.map((u) => {
    const nm = unitName(u.id, term);
    const t = `${nm}, ${u.total ? plural(u.total, 'hunt') : 'no hunts listed'}`;
    return `<a class="r on" href="${view.path}?unit=${esc(encodeURIComponent(u.id))}" data-k="${esc(u.id)}" data-n="${esc(nm)}" data-bh="${binOf(bins, u.total)}" data-s="${esc(writeCounts(u.species))}" aria-label="${esc(t)}"><title>${esc(t)}</title><path d="${u.d}"/></a>`;
  }).join('');
  const labels = units.map((u) => {
    const text = u.short || u.id;
    const [x, y, room] = u.at;
    const fs = labelSize(room, text, per);
    return `<text data-k="${esc(u.id)}" data-room="${room}" x="${x}" y="${y}" dy=".35em" font-size="${Math.round(fs || per * 10)}"${binOf(bins, u.total) >= 4 ? ' class="is-light"' : ''}${fs ? '' : ' visibility="hidden"'}>${esc(text)}</text>`;
  }).join('');
  return `<svg class="statemap wm-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="Map of ${esc(name)} hunting units. The same units are in the list under the map.">
<path class="wm-ground" d="${data.ground}"/><g>${shapes}</g><g class="lbl" aria-hidden="true">${labels}</g></svg>`;
}

function legend(units) {
  const bins = huntBins(Math.max(1, ...units.map((u) => u.total)));
  return `<div class="map-legend wm-legend"><h2>Number of hunts</h2><div class="lg-rows">${bins.map((b, i) => {
    const n = units.filter((u) => binOf(bins, u.total) === i).length;
    return `<button type="button" class="lg-row" data-bin="${i}" aria-pressed="false"${n ? '' : ' disabled'}><span class="sw sw-h${i}"></span><span class="lg-t">${esc(b.label)}</span><span class="lg-bar" aria-hidden="true"><i style="width:${Math.round((n / units.length) * 100)}%"></i></span><span class="lg-n">${n}<span class="visually-hidden"> units</span></span></button>`;
  }).join('')}</div><p class="small">A hunt listed for several units counts in each. More hunts doesn’t mean more tags.</p><p class="small wm-pick" role="status">Press a group to find its units on the map.</p></div>`;
}

/** Links between a state's maps, when animals have their own. */
function viewTabs(slug, view, data) {
  const views = mapViews(slug);
  if (views.length < 2) return '';
  return `<nav class="wm-views" aria-label="Maps by animal"><ul>${views.map((v) => `<li><a href="${v.path}"${v.key === view.key ? ' aria-current="page"' : ''}>${esc(viewLabel(v, data))}</a></li>`).join('')}</ul></nav>`;
}
/** "Elk"; a second layer for the same animal keeps its own name ("Elk areas"), and a shared one says what it holds. */
function viewLabel(v, data) {
  const l = data.layers.find((x) => x.key === v.layer);
  return v.species && !l.only ? speciesLabel(v.species) : l.label;
}

/** True when some of a layer's areas lie on top of others. */
const overlaps = (data, layer) => {
  const drawn = layer.units.reduce((a, u) => a + u.acres, 0) * 4046.8564224;
  const ground = parsePath(data.ground).reduce((a, r) => a + ringArea(r), 0) * data.grid ** 2;
  return drawn > Math.abs(ground) * 1.05 || !!layer.only;
};
const ringArea = (r) => r.reduce((a, [x, y], i) => { const [p, q] = r[(i + 1) % r.length]; return a + (x * q - p * y) / 2; }, 0);

function drawnBody(s, data, view, table) {
  const { slug, name } = s;
  const layer = data.layers.find((l) => l.key === view.layer);
  const term = s.unitTerm && s.unitTerm.singular;
  const only = view.species || '';
  const d = drawnUnits(slug, view, table, layer);
  const [mapUrl, mapLabel] = MAP_SOURCES[slug].map;
  const first = view.path === `/${slug}/map/`;
  return `<section class="section section-tight"><div class="wrap map-layout" data-wmap="${slug}" data-file="${view.file}" data-layer="${view.layer}" data-fig="hunts">
  <div class="map-main">
    ${viewTabs(slug, view, data)}
    ${controls(d.units, only)}
    <div class="wm-zoom" role="group" aria-label="Zoom" hidden><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">−</button><button type="button" data-zoom="all">Whole state</button></div>
    <div class="map-frame">${svgMap(slug, data, view, d.units, name, term)}</div>
    <p class="map-attrib"><strong>For planning only.</strong> These lines are simplified (by up to ${data.tolerance} m) and are not a legal boundary. Outlines: ${extLink(layer.url, layer.title)}, ${esc(data.agency)}, ${esc(layer.dated)}, downloaded ${esc(fmtDate(layer.retrieved))}.${data.rule ? ` The rule that describes the ${extLink(data.rule.url, 'boundaries in words')} took effect ${esc(fmtDate(data.rule.effective))}.` : ''} Check the ${extLink(mapUrl, 'agency’s own maps')} before you hunt near a line.</p>
    ${overlaps(data, layer) ? '<p class="map-attrib">Some of these areas cover the same ground, or have the same outline under two names. The smaller ones are drawn on top, and the list below has them all.</p>' : ''}
    <p class="map-attrib">${LAND_NOTE}</p>
  </div>
  <aside class="map-side">
    <div class="side-card wm-panel" id="wm-panel" tabindex="-1" aria-live="polite"><h2>Pick a unit</h2><p>Tap a unit on the map to see its hunts. Small unit? Press + or pinch to zoom in first.</p></div>
    ${legend(d.units)}
    <div class="side-card"><h3>${esc(name)}</h3><a href="${esc(finderHref(slug, '', only))}">All ${only ? `${esc(speciesLabel(only).toLowerCase())} ` : ''}hunts in the Hunt Explorer</a><a href="${esc(mapUrl)}" rel="noopener">${esc(s.agencyShort)} ${esc(inFirst(mapLabel))}</a><a href="/maps/">Maps for other states</a></div>
  </aside>
  <div class="map-lists">
    <h2 class="h-sub" id="unit-list">All units</h2>
    <ul class="map-list wm-list">${d.units.map((u) => listItem(slug, { id: u.id, label: u.id, own: u.own, species: u.species, groups: u.groups, term, only })).join('')}</ul>
    ${d.groups.length ? `<h2 class="h-sub">Hunts listed for more than one unit</h2><p class="small">The agency lists these hunts under a wider name. On the map they count in every unit they take in.</p><ul class="map-list wm-list">${d.groups.map((u) => listItem(slug, { label: u.label, own: u, term, only })).join('')}</ul>` : ''}
    ${d.undrawn.length ? `<h2 class="h-sub">Not on the map</h2><p class="small">Hunts are listed for these areas, but the agency’s map file has no outline under their names.</p><ul class="map-list wm-list">${d.undrawn.map((u) => listItem(slug, { label: u.label, own: u, term, only })).join('')}</ul>` : ''}
    ${notOnMap(table)}
    ${first ? otherAnimals(slug) : ''}
    ${disclaimerBlock()}
  </div>
</div></section>
<script type="module" src="/js/western-map.js"></script>`;
}

/** The animals none of a state's maps cover, with their hunts. */
function otherAnimals(slug) {
  const rest = Object.entries(countSpecies(westernState(slug).hunts.filter((h) => h.current !== false && !layersFor(slug, h.species).length)));
  if (!rest.length) return '';
  return `<h2 class="h-sub">Animals with no map here</h2><p class="small">Their hunts use other areas, or are open statewide.</p><ul class="map-list">${rest.map(([sp, n]) => `<li><a href="${esc(finderHref(slug, '', sp))}"><strong>${esc(speciesLabel(sp))}</strong><span>${plural(n, 'hunt')}</span></a></li>`).join('')}</ul>`;
}

const inFirst = (t) => (/^[A-Z][a-z]+ [a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

function notOnMap(table) {
  const n = table.noUnit.length;
  return n ? `<p class="small">${plural(n, 'hunt')} ${n === 1 ? 'has' : 'have'} no unit we can draw (statewide hunts and single wildlife areas, for example), so ${n === 1 ? 'it isn’t' : 'they aren’t'} counted here.</p>` : '';
}

function listBody(s, table) {
  const src = MAP_SOURCES[s.slug];
  const [mapUrl, mapLabel] = src.map;
  const units = table.units.map((u) => ({ ...u, own: u, total: u.hunts.length }));
  const word = (s.unitTerm && s.unitTerm.plural) || 'units';
  return `<section class="section section-tight"><div class="wrap map-lists" data-wmap="${s.slug}">
    <div class="side-card wm-missing"><h2>The ${esc(s.name)} map isn’t ready yet</h2><p>${esc(s.agency)} publishes its own boundary map. Its outlines aren’t loaded here yet, and we don’t draw boundaries from anything else.</p><p><a class="btn btn-sm btn-accent" href="${esc(mapUrl)}" rel="noopener">${esc(mapLabel)} from ${esc(s.agencyShort)}</a></p></div>
    <h2 class="h-sub" id="unit-list">${esc(cap(word))} with hunts</h2>
    ${controls(units)}
    <ul class="map-list wm-list">${units.map((u) => listItem(s.slug, { ...u, term: s.unitTerm && s.unitTerm.singular })).join('')}</ul>
    ${notOnMap(table)}
    <p class="small">Even where land is public, that doesn’t guarantee you can legally reach it or hunt it. Check the agency’s own boundary description before you hunt.</p>
    ${disclaimerBlock()}
</div></section>
<script type="module" src="/js/western-map.js"></script>`;
}

function statePages(s) {
  if (!westernState(s.slug)) return [];
  const word = (s.unitTerm && s.unitTerm.plural) || 'units';
  const yearsOf = (table) => [...new Set(table.hunts.map((h) => h.year))].sort().join(' and ');
  const data = mapData(s.slug);
  if (!data) {
    const table = unitTable(s.slug);
    return [{
      path: `${s.slug}/map/`,
      title: `${s.name} ${word}: hunts in each one`,
      description: `Every ${s.name} hunting unit with its number of hunts by animal, and a link to the official ${s.agencyShort} map.`,
      bodyClass: 'map-page',
      styles: STYLES,
      body: `${crumbs([['/', 'Home'], ['/maps/', 'Maps'], [`/${s.slug}/map/`, s.name]])}
${pageHead(`${esc(s.name)} · ${esc(yearsOf(table))} hunts`, `${esc(s.name)} ${esc(word)}`, `See which hunts each of these ${esc(word)} has.`)}
${listBody(s, table)}`,
    }];
  }
  const views = mapViews(s.slug);
  return views.map((view, i) => {
    const table = unitTable(s.slug, view);
    const layer = data.layers.find((l) => l.key === view.layer);
    const many = views.length > 1;
    const what = many ? `${s.name} ${view.species && !layer.only ? `${speciesLabel(view.species).toLowerCase()} unit` : layer.label.toLowerCase().replace(/s$/, '')} map` : `${s.name} unit map`;
    const same = many && !data.layers.some((l) => !l.species);
    return {
      path: view.path.slice(1),
      title: `${what}: hunts in every unit`,
      description: `Map of ${layer.units.length} ${s.name} ${layer.label.toLowerCase()} from ${data.agency} boundary data, shaded by number of hunts. Tap one to see its hunts.`,
      bodyClass: 'map-page',
      styles: STYLES,
      body: `${crumbs([['/', 'Home'], ['/maps/', 'Maps'], [`/${s.slug}/map/`, s.name], ...(i ? [[view.path, viewLabel(view, data)]] : [])])}
${pageHead(`${esc(s.name)} · ${esc(yearsOf(table))} hunts`, esc(what), same ? `Tap a unit to see its hunts. Each animal has its own units in ${esc(s.name)}, so pick your animal first.` : 'Tap a unit to see its hunts. Pick an animal to see where its hunts are.')}
${drawnBody(s, data, view, table)}`,
    };
  });
}

/** Every state's map status for /maps/. */
export function mapStatus() {
  return STATES.filter((s) => LIVE_STATES.includes(s) || westernState(s.slug)).map((s) => {
    if (!s.western) {
      const g = stateGeometry(s.slug);
      const n = g ? stateRegions(s.slug).filter((r) => r.role === 'unit').length : 0;
      return { s, ready: !!g, line: g ? `${n} units. ${s.agencyShort} outlines, read ${fmtDate(g.readOn)}.` : 'Official maps only for now.' };
    }
    const data = mapData(s.slug);
    const maps = mapViews(s.slug).length;
    return data
      ? { s, ready: true, line: maps > 1 && !data.layers.some((l) => !l.species) ? `${maps} maps, one for each animal. ${s.agencyShort} outlines.` : `${data.layers[0].units.length} units. ${s.agencyShort} outlines, ${data.layers[0].dated}.` }
      : { s, ready: false, line: `Unit list and the official ${s.agencyShort} map. Outlines aren’t loaded yet.` };
  });
}

function hubPage() {
  const all = mapStatus();
  const cards = (list) => `<ul class="map-list wm-states">${list.map(({ s, line }) => `<li><a href="/${s.slug}/map/"><strong>${esc(s.name)}</strong><span>${esc(line)}</span></a></li>`).join('')}</ul>`;
  const ready = all.filter((x) => x.ready);
  const wait = all.filter((x) => !x.ready);
  return {
    path: 'maps/',
    title: 'Hunting unit maps by state',
    description: `Hunting unit maps for ${ready.map((x) => x.s.name).join(', ')}${wait.length ? `, and unit lists with official map links for ${wait.length} more` : ''}.`,
    bodyClass: 'map-page',
    styles: STYLES,
    body: `${crumbs([['/', 'Home'], ['/maps/', 'Maps']])}
${pageHead('Maps', 'Hunting unit maps', 'Choose a state to see its units and the hunts in each one.')}
<section class="section section-tight"><div class="wrap">
  ${westPicture((slug) => `/${slug}/map/`, ready.map((x) => x.s.slug))}
  <h2 class="h-sub">All ${ready.length} maps</h2>${cards(ready)}
  ${wait.length ? `<h2 class="h-sub">Unit lists</h2><p class="small">We only draw outlines from the state agency’s own boundary data. It isn’t loaded for these states yet.</p>${cards(wait)}` : ''}
  <p class="small">The maps are for planning. They are not legal boundaries, and public land doesn’t guarantee legal access. Check the agency’s boundary description before you hunt.</p>
  ${disclaimerBlock()}
</div></section>`,
  };
}

export function pages() {
  return [hubPage(), ...westernSlugs().flatMap((slug) => statePages(STATES.find((s) => s.slug === slug)))];
}

/** /data/maps/<slug>.json, or <slug>-<animal>.json: the panel's details and each hunt's units (public fields only). */
export function files() {
  return westernSlugs().filter(hasUnitMap).flatMap((slug) => {
    const data = mapData(slug);
    return mapViews(slug).map((view) => {
      const table = unitTable(slug, view);
      const d = drawnUnits(slug, view, table);
      const units = Object.fromEntries(d.units.map((u) => [u.id, {
        own: u.own ? u.own.species : {},
        ...(u.groups.length ? { groups: u.groups.map((g) => [g.label, g.hunts.length, g.species]) } : {}),
        ...(data.rule && data.rule.text[u.id] ? { rule: data.rule.text[u.id] } : {}),
      }]));
      const hunts = Object.fromEntries(table.hunts.map((h) => [h.code, [h.name || `${h.hunt_id || h.code}, ${speciesLabel(speciesGroup(h.species))}`, [...new Set(unitsOf(h).flatMap((x) => expandUnits(slug, x, view.layer)))]]]));
      const rule = data.rule ? { rule: { title: data.rule.title, url: data.rule.url, effective: fmtDate(data.rule.effective) } } : {};
      return { path: `data/maps/${view.file}.json`, content: JSON.stringify({ ...rule, units, hunts }) };
    });
  });
}
