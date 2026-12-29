// Small "where is it" map for hunt pages, and how a hunt's unit words map to drawn units. No file reads, so the
// build and the hunt pages' Function can both import it. Shapes: unit-map-shapes.mjs (scripts/build-map-data.mjs).
//
// A state has one or more layers. Where every animal shares the same units there is one layer with species null; in
// Wyoming or Utah each animal has a layer of its own, because the same number or name is different ground.
import { SHAPES } from './unit-map-shapes.mjs';
import { esc } from '../hunt-html.mjs';
import { bareUnit, speciesGroup } from '../../public/js/finder-core.js';

/** True when a western state's unit outlines are loaded. */
export const hasUnitMap = (slug) => Object.hasOwn(SHAPES, slug);

/** The layers an animal's units are drawn on, main one first. An `only` layer holds names of one kind ("Elk Area 1008"). */
export function layersFor(slug, species) {
  if (!hasUnitMap(slug)) return [];
  const { layers } = SHAPES[slug];
  const group = speciesGroup(species);
  const own = layers.filter((l) => l.species && l.species.includes(group));
  const main = own.filter((l) => !l.only);
  return [...(main.length ? main : layers.filter((l) => !l.species)), ...own.filter((l) => l.only)];
}

/** The map pages of a state: one for each animal that has its own layer, one for a layer all animals share. */
export function mapViews(slug) {
  if (!hasUnitMap(slug)) return [];
  const views = SHAPES[slug].layers.flatMap((l) => (l.species && l.species.length > 1
    ? l.species.map((sp) => ({ key: sp.replace(/ /g, '-'), layer: l.key, species: sp }))
    : [{ key: l.key, layer: l.key, species: l.species && l.species[0] }]));
  return views.map((v, i) => ({ ...v, path: i ? `/${slug}/map/${v.key}/` : `/${slug}/map/`, file: i ? `${slug}-${v.key}` : slug }));
}

const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const known = new Map();
function idsOf(slug, key) {
  const k = `${slug} ${key}`;
  if (!known.has(k)) {
    const layer = SHAPES[slug].layers.find((l) => l.key === key);
    const ids = Object.keys(layer.paths).sort(natural);
    known.set(k, { layer, ids, bare: new Map(ids.map((id) => [bareUnit(id), id])) });
  }
  return known.get(k);
}

/**
 * The drawn units a unit label of a hunt covers: "2A" → [2A]; "2" → [2A, 2B, 2C] (the agency draws only the lettered
 * parts); "23-27" → every unit from 23 to 27; "16B/22" → both. [] when nothing drawn matches.
 */
export function expandUnits(slug, label, key = hasUnitMap(slug) ? SHAPES[slug].layers[0].key : '') {
  if (!hasUnitMap(slug)) return [];
  const { layer, ids, bare } = idsOf(slug, key);
  const one = (text) => {
    const t = bareUnit(text);
    if (bare.has(t)) return [bare.get(t)];
    const group = layer.groups && layer.groups[text.trim().toUpperCase()];
    if (group) return group;
    if (/^\d+$/.test(t)) return ids.filter((id) => new RegExp(`^${t}[a-z]$`).test(bareUnit(id)));
    const m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(t);
    return m ? ids.filter((id) => /^\d+[A-Z]?$/.test(id) && parseInt(id, 10) >= Number(m[1]) && parseInt(id, 10) <= Number(m[2])) : [];
  };
  const text = String(label ?? '');
  const whole = one(text); // a unit's own name can hold a slash ("Chalk Creek/Kamas")
  if (whole.length || !/^[\dA-Z]+(\/[\dA-Z]+)+$/i.test(text.trim())) return whole;
  const hits = new Set(text.split('/').flatMap(one));
  return ids.filter((id) => hits.has(id));
}

/**
 * The state with a hunt's units picked out, linked to the full map. '' when the state has no outlines or none of the
 * units is drawn, so a caller can print it as is.
 *   slug   'new-mexico'
 *   units  hunt.units, e.g. ["2A", "2B"]
 *   opts   { code, species } the hunt's code, so the link opens the map with this hunt picked out, and its animal
 * The page needs /western-map.css.
 */
export function unitMapSVG(slug, units, { code = '', species = '', term = 'Unit' } = {}) {
  const list = Array.isArray(units) ? units : [units];
  const hit = layersFor(slug, species).map((layer) => ({ layer, ids: [...new Set(list.flatMap((u) => expandUnits(slug, u, layer.key)))] })).filter((x) => x.ids.length);
  if (!hit.length) return '';
  const { width: w, height: h, ground } = SHAPES[slug];
  const ids = hit.flatMap((x) => x.ids);
  const word = ids.every((id) => /^\d/.test(id)) ? (ids.length === 1 ? `${term.replace(/ \/ .*/, '')} ` : `${term.replace(/ \/ .*/, '')}s `) : '';
  const words = ids.length > 12 ? `${ids.length} units` : `${word}${ids.join(ids.some((id) => id.includes(',')) ? '; ' : ', ')}`;
  const group = speciesGroup(species);
  const views = mapViews(slug).filter((v) => v.layer === hit[0].layer.key);
  const view = views.find((v) => v.species === group) || views[0];
  const href = `${view.path}?${code ? `hunt=${encodeURIComponent(code)}` : `unit=${encodeURIComponent(ids[0])}`}`;
  const open = code ? ` data-unit-map="${slug}" data-hunt="${esc(code)}"` : ` data-unit-map="${slug}" data-layer="${hit[0].layer.key}" data-unit="${esc(ids[0])}"`;
  const pad = Math.round(Math.max(w, h) / 100);
  return `<figure class="wm-loc"><a href="${esc(href)}"${open}><svg viewBox="${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}" role="img" aria-label="${esc(words)} on the state map"><path class="wm-loc-bg" d="${ground}"/><path class="wm-loc-on" d="${hit.map((x) => x.ids.map((id) => x.layer.paths[id]).join('')).join('')}"/></svg></a><figcaption>${esc(words)}<span class="small">Simplified from the agency’s unit map (${esc(hit[0].layer.dated)}), for planning only. A hunt can be open in only part of a unit.</span><a class="btn btn-sm btn-accent" href="${esc(href)}"${open}>Open the unit map</a></figcaption></figure>`;
}
