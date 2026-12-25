// /maps/ (choose a state) and /<western state>/map/ (Oregon's and Idaho's are in src/map-pages.mjs).
//
// A state with data/maps/<slug>.json (made by scripts/build-map-data.mjs from the agency's own boundary file) gets a
// map; every other state says its outlines aren't loaded, links the agency's map and lists its units. No shape is
// ever drawn from anything but the agency's file. js/western-map.js adds the unit panel, zoom, search and links.
//
// Counts are the Hunt Finder's: this year's hunts (current !== false), matched by unit as finder-core.js does.

import { existsSync, readFileSync } from 'node:fs';
import { MAP_SOURCES } from './map-sources.mjs';
import { LIVE_STATES, STATES } from './states.mjs';
import { crumbs, disclaimerBlock, esc, pageHead } from './layout.mjs';
import { extLink, fmtDate, plural } from './hunt-common.mjs';
import { labelPoint, stateGeometry, stateRegions } from './map-pages.mjs';
import { westernSlugs, westernState } from './western-data.mjs';
import { speciesLabel } from './western-hunt-render.mjs';
import { expandUnits } from './western/unit-map.mjs';
import { bareUnit, speciesGroup } from '../public/js/finder-core.js';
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
  const f = new URL(`../data/maps/${slug}.json`, import.meta.url);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
}

const countSpecies = (hunts) => {
  const n = {};
  for (const h of hunts) { const g = speciesGroup(h.species) || 'other'; n[g] = (n[g] || 0) + 1; }
  return Object.fromEntries(Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
};

const unitsOf = (h) => (h.units || []).filter((u) => u !== null && u !== undefined && u !== '');

/** Every unit this year's hunts name: { key, label, hunts, species } sorted by label, plus the hunts that name none. */
export function unitTable(slug) {
  const state = westernState(slug);
  if (!state) return null;
  const hunts = state.hunts.filter((h) => h.current !== false);
  const by = new Map();
  for (const h of hunts) for (const u of new Map(unitsOf(h).map((x) => [bareUnit(x), String(x)]))) {
    const [key, label] = u;
    if (!by.has(key)) by.set(key, { key, label, hunts: [] });
    by.get(key).hunts.push(h);
  }
  const units = [...by.values()].map((u) => ({ ...u, species: countSpecies(u.hunts) })).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
  return { state, hunts, units, noUnit: hunts.filter((h) => !unitsOf(h).length) };
}

/** The drawn units joined to the hunts: own = hunts naming this unit, groups = wider unit names that take it in. */
export function drawnUnits(slug, data = mapData(slug), table = unitTable(slug)) {
  const byKey = new Map(table.units.map((u) => [u.key, u]));
  const wide = table.units.map((u) => ({ u, ids: expandUnits(slug, u.label) })).filter((x) => x.ids.length && bareUnit(x.ids[0]) !== x.u.key);
  return {
    units: data.units.map((s) => {
      const own = byKey.get(bareUnit(s.id)) || null;
      const groups = wide.filter((w) => w.ids.includes(s.id)).map((w) => w.u);
      const all = [...new Set([...(own ? own.hunts : []), ...groups.flatMap((g) => g.hunts)])];
      return { ...s, own, groups, total: all.length, species: countSpecies(all) };
    }),
    groups: wide.map((w) => w.u),
    // Unit words in the hunts that match nothing drawn.
    undrawn: table.units.filter((u) => !expandUnits(slug, u.label).length),
  };
}

const speciesText = (sp) => Object.entries(sp).map(([k, n]) => `${speciesLabel(k)} ${n}`).join(' · ');
const unitName = (label, term = 'unit') => (/^\d/.test(label) ? `${cap(term)} ${label}` : /^[a-z]+(-[a-z0-9]+)*$/.test(label) ? cap(label.replace(/-/g, ' ')) : label);

/** One unit in the list. The figure is what its link opens: the hunts listed under this very name. */
function listItem(slug, { id = '', label, own, species, groups = [], term }) {
  const name = unitName(label, term);
  const mine = own ? own.species : {};
  const inner = `<strong>${esc(name)}</strong><span class="wm-count">${esc(own ? speciesText(mine) : groups.length ? 'No hunts by itself' : 'No hunts listed')}</span>`;
  // One wider name and no hunts of its own: open that name's hunts.
  const target = own ? label : groups.length === 1 ? groups[0].label : '';
  const note = groups.length ? `<span>Also part of ${esc(groups.map((g) => `${unitName(g.label)} (${plural(g.hunts.length, 'hunt')})`).join(', '))}</span>` : '';
  return `<li${id ? ` data-k="${esc(id)}"` : ''} data-u="${esc(label)}" data-s="${esc(writeCounts(mine))}"${groups.length ? ` data-all="${esc(writeCounts(species))}"` : ''}>${target ? `<a href="${esc(finderHref(slug, target))}">${inner}${note}</a>` : `<span class="map-list-off">${inner}${note}</span>`}</li>`;
}

function speciesSelect(units) {
  const n = {};
  for (const u of units) for (const k of Object.keys(u.species)) n[k] = (n[k] || 0) + 1;
  const keys = Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b));
  return `<label for="wm-species">Animal</label><select id="wm-species"><option value="">All animals</option>${keys.map((k) => `<option value="${esc(k)}">${esc(speciesLabel(k))} (${n[k]} ${n[k] === 1 ? 'unit' : 'units'})</option>`).join('')}</select>`;
}

const controls = (units) => `<div class="map-controls wm-controls" hidden>
  <div class="wm-field"><label for="wm-q">Find a unit</label><input type="search" id="wm-q" placeholder="Unit number or name" autocomplete="off" aria-describedby="wm-status"></div>
  <div class="wm-field">${speciesSelect(units)}</div>
  <span id="wm-status" class="small" role="status" aria-live="polite"></span>
</div>`;

const LAND_NOTE = 'Public land isn’t shown on this map. Even where land is public, that doesn’t guarantee you can legally reach it or hunt it.';

function svgMap(slug, data, units, name) {
  const { width: W, height: H } = data;
  const bins = huntBins(Math.max(1, ...units.map((u) => u.total)));
  const per = Math.max(W, H) / 760; // the page redraws the numbers for its real size
  const shapes = units.map((u) => {
    const t = `${unitName(u.id)}, ${u.total ? plural(u.total, 'hunt') : 'no hunts listed'}`;
    return `<a class="r on" id="m-${esc(u.id)}" href="/${slug}/map/?unit=${esc(u.id)}" data-k="${esc(u.id)}" data-bh="${binOf(bins, u.total)}" data-s="${esc(writeCounts(u.species))}" aria-label="${esc(t)}"><title>${esc(t)}</title><path d="${u.d}"/></a>`;
  }).join('');
  const labels = units.map((u) => {
    const { point: [x, y], room } = labelPoint(parsePath(u.d));
    const fs = labelSize(room, u.id, per);
    return `<text data-k="${esc(u.id)}" data-room="${Math.round(room)}" x="${Math.round(x)}" y="${Math.round(y)}" dy=".35em" font-size="${Math.round(fs || per * 10)}"${binOf(bins, u.total) >= 4 ? ' class="is-light"' : ''}${fs ? '' : ' visibility="hidden"'}>${esc(u.id)}</text>`;
  }).join('');
  return `<svg class="statemap wm-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="Map of ${esc(name)} hunting units. The same units are in the list under the map.">
<g>${shapes}</g><g class="lbl" aria-hidden="true">${labels}</g></svg>`;
}

function legend(units) {
  const bins = huntBins(Math.max(1, ...units.map((u) => u.total)));
  return `<div class="map-legend wm-legend"><h2>Number of hunts</h2><div class="lg-rows">${bins.map((b, i) => {
    const n = units.filter((u) => binOf(bins, u.total) === i).length;
    return `<button type="button" class="lg-row" data-bin="${i}" aria-pressed="false"${n ? '' : ' disabled'}><span class="sw sw-h${i}"></span><span class="lg-t">${esc(b.label)}</span><span class="lg-bar" aria-hidden="true"><i style="width:${Math.round((n / units.length) * 100)}%"></i></span><span class="lg-n">${n}<span class="visually-hidden"> units</span></span></button>`;
  }).join('')}</div><p class="small">A hunt listed for several units counts in each. More hunts doesn’t mean more tags.</p><p class="small wm-pick" role="status">Press a group to find its units on the map.</p></div>`;
}

const month = (d) => new Date(`${d}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function drawnBody(s, data, table) {
  const { slug, name } = s;
  const d = drawnUnits(slug, data, table);
  const [mapUrl, mapLabel] = MAP_SOURCES[slug].map;
  const off = d.units.filter((u) => Math.abs(u.newerAcres / u.acres - 1) >= 0.005).map((u) => u.id);
  return `<section class="section section-tight"><div class="wrap map-layout" data-wmap="${slug}" data-fig="hunts">
  <div class="map-main">
    ${controls(d.units)}
    <div class="wm-zoom" role="group" aria-label="Zoom" hidden><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">−</button><button type="button" data-zoom="all">Whole state</button></div>
    <div class="map-frame">${svgMap(slug, data, d.units, name)}</div>
    <p class="map-attrib"><strong>For planning only.</strong> These lines are simplified (by up to ${data.tolerance} m) and are not a legal boundary. Outlines: ${extLink(data.url, data.title)}, ${esc(data.agency)}, published ${esc(month(data.published))}, downloaded ${esc(fmtDate(data.retrieved))}. The state reworded its ${extLink(data.rule.url, 'boundary descriptions')} on ${esc(fmtDate(data.rule.effective))}, after this file was made. We compared unit sizes with the agency’s newer online map: every unit is within ${(Math.ceil(Math.max(...d.units.map((u) => Math.abs(u.newerAcres / u.acres - 1) * 100)) * 10) / 10).toFixed(1)}%, and ${off.length === 1 ? 'unit' : 'units'} ${esc(off.join(', '))} differ most. Check the ${extLink(mapUrl, 'agency’s own maps')} before you hunt near a line.</p>
    <p class="map-attrib">${LAND_NOTE}</p>
  </div>
  <aside class="map-side">
    <div class="side-card wm-panel" id="wm-panel" tabindex="-1" aria-live="polite"><h2>Pick a unit</h2><p>Tap a unit on the map to see its hunts.</p></div>
    ${legend(d.units)}
    <div class="side-card"><h3>${esc(name)}</h3><a href="${esc(finderHref(slug))}">All hunts in the Hunt Finder</a><a href="${esc(mapUrl)}" rel="noopener">${esc(s.agencyShort)} ${esc(inFirst(mapLabel))}</a><a href="/maps/">Maps for other states</a></div>
  </aside>
  <div class="map-lists">
    <h2 class="h-sub" id="unit-list">All units</h2>
    <ul class="map-list wm-list">${d.units.map((u) => listItem(slug, { id: u.id, label: u.id, own: u.own, species: u.species, groups: u.groups })).join('')}</ul>
    ${d.groups.length ? `<h2 class="h-sub">Hunts listed for more than one unit</h2><p class="small">The agency lists these hunts under a wider name. On the map they count in every unit they take in.</p><ul class="map-list wm-list">${d.groups.map((u) => listItem(slug, { label: u.label, own: u })).join('')}</ul>` : ''}
    ${notOnMap(table, d.undrawn)}
    ${disclaimerBlock()}
  </div>
</div></section>
<script type="module" src="/js/western-map.js"></script>`;
}

const inFirst = (t) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

function notOnMap(table, undrawn) {
  const bits = [];
  if (table.noUnit.length) bits.push(`${plural(table.noUnit.length, 'hunt')} ${table.noUnit.length === 1 ? 'names' : 'name'} no unit (statewide hunts and single wildlife areas, for example), so ${table.noUnit.length === 1 ? 'it isn’t' : 'they aren’t'} counted here.`);
  if (undrawn.length) bits.push(`No outline in the agency’s file: ${undrawn.map((u) => u.label).join(', ')}.`);
  return bits.length ? `<p class="small">${esc(bits.join(' '))}</p>` : '';
}

function listBody(s, table) {
  const src = MAP_SOURCES[s.slug];
  const [mapUrl, mapLabel] = src.map;
  const units = table.units.map((u) => ({ ...u, own: u, total: u.hunts.length }));
  const word = (s.unitTerm && s.unitTerm.plural) || 'units';
  return `<section class="section section-tight"><div class="wrap map-lists" data-wmap="${s.slug}">
    <div class="side-card wm-missing"><h2>The ${esc(s.name)} map isn’t ready yet</h2><p>${esc(s.agency)} publishes its boundaries as map data (${esc(src.layers.join('; '))}). That data isn’t loaded here yet, and we don’t draw boundaries from anything else.</p><p><a class="btn btn-sm btn-accent" href="${esc(mapUrl)}" rel="noopener">${esc(mapLabel)} from ${esc(s.agencyShort)}</a></p></div>
    <h2 class="h-sub" id="unit-list">${esc(cap(word))} with hunts</h2>
    ${src.perSpecies ? `<p class="small">In ${esc(s.name)} each animal has its own ${esc(word)}. The same number can be different ground for elk than for deer, so pick your animal first.</p>` : ''}
    ${controls(units)}
    <ul class="map-list wm-list">${units.map((u) => listItem(s.slug, { ...u, term: s.unitTerm && s.unitTerm.singular })).join('')}</ul>
    ${notOnMap(table, [])}
    <p class="small">Even where land is public, that doesn’t guarantee you can legally reach it or hunt it. Check the agency’s own boundary description before you hunt.</p>
    ${disclaimerBlock()}
</div></section>
<script type="module" src="/js/western-map.js"></script>`;
}

function statePage(s) {
  const table = unitTable(s.slug);
  if (!table) return null;
  const data = mapData(s.slug);
  const years = [...new Set(table.hunts.map((h) => h.year))].sort().join(' and ');
  const head = crumbs([['/', 'Home'], ['/maps/', 'Maps'], [`/${s.slug}/map/`, s.name]]);
  const word = (s.unitTerm && s.unitTerm.plural) || 'units';
  return {
    path: `${s.slug}/map/`,
    title: data ? `${s.name} hunting unit map: hunts in every unit` : `${s.name} ${word}: hunts in each one`,
    description: data
      ? `Map of ${data.units.length} ${s.name} game management units from ${data.agency} boundary data, shaded by number of hunts. Tap a unit for its hunts by animal.`
      : `Every ${s.name} hunting unit with its number of hunts by animal, and a link to the official ${s.agencyShort} map.`,
    bodyClass: 'map-page',
    styles: STYLES,
    body: `${head}
${pageHead(`${esc(s.name)} · ${esc(years)} hunts`, data ? `${esc(s.name)} unit map` : `${esc(s.name)} ${esc(word)}`, data ? 'Tap a unit to see its hunts. Pick an animal to see where its hunts are.' : `See which hunts each of these ${esc(word)} has.`)}
${data ? drawnBody(s, data, table) : listBody(s, table)}`,
  };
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
    return data
      ? { s, ready: true, line: `${data.units.length} units. ${s.agencyShort} outlines, published ${month(data.published)}.` }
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
    description: `Hunting unit maps for ${ready.map((x) => x.s.name).join(', ')}, and unit lists with official map links for ${wait.length} more western states.`,
    bodyClass: 'map-page',
    styles: STYLES,
    body: `${crumbs([['/', 'Home'], ['/maps/', 'Maps']])}
${pageHead('Maps', 'Hunting unit maps', 'Choose a state to see its units and the hunts in each one.')}
<section class="section section-tight"><div class="wrap">
  <h2 class="h-sub">Maps</h2>${cards(ready)}
  ${wait.length ? `<h2 class="h-sub">Unit lists</h2><p class="small">We only draw outlines from the state agency’s own boundary data. It isn’t loaded for these states yet.</p>${cards(wait)}` : ''}
  <p class="small">The maps are for planning. They are not legal boundaries, and public land doesn’t guarantee legal access. Check the agency’s boundary description before you hunt.</p>
  ${disclaimerBlock()}
</div></section>`,
  };
}

export function pages() {
  return [hubPage(), ...westernSlugs().map((slug) => statePage(STATES.find((s) => s.slug === slug))).filter(Boolean)];
}

/** /data/maps/<slug>.json: the panel's details and each hunt's units (public fields only). */
export function files() {
  return westernSlugs().flatMap((slug) => {
    const data = mapData(slug);
    const table = data && unitTable(slug);
    if (!table) return [];
    const d = drawnUnits(slug, data, table);
    const units = Object.fromEntries(d.units.map((u) => [u.id, {
      own: u.own ? u.own.species : {},
      ...(u.groups.length ? { groups: u.groups.map((g) => [g.label, g.hunts.length]) } : {}),
      ...(Math.abs(u.newerAcres / u.acres - 1) >= 0.005 ? { newer: Number(((u.newerAcres / u.acres - 1) * 100).toFixed(1)) } : {}),
      rule: data.rule.text[u.id] || null,
    }]));
    const hunts = Object.fromEntries(table.hunts.map((h) => [h.code, [h.name || String(h.hunt_id || h.code), [...new Set(unitsOf(h).flatMap((x) => expandUnits(slug, x)))]]]));
    return [{ path: `data/maps/${slug}.json`, content: JSON.stringify({ rule: { title: data.rule.title, url: data.rule.url, effective: fmtDate(data.rule.effective) }, units, hunts }) }];
  });
}
