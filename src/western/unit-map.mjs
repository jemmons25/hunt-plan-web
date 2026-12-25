// Small "where is it" map for hunt pages, and how a hunt's unit words map to drawn units. No file reads, so the
// build and the hunt pages' Function can both import it. Shapes: unit-map-shapes.mjs (scripts/build-map-data.mjs).
import { SHAPES } from './unit-map-shapes.mjs';
import { esc } from '../hunt-html.mjs';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (d) => { const m = /^(\d{4})-(\d{2})/.exec(String(d)); return m ? `${MONTHS[m[2] - 1]} ${m[1]}` : String(d); };

/** True when a western state's unit outlines are loaded. */
export const hasUnitMap = (slug) => Object.hasOwn(SHAPES, slug);

/**
 * The drawn units a unit label of a hunt covers: "2A" → [2A]; "2" → [2A, 2B, 2C] (the agency draws only the lettered
 * parts); "23-27" → every unit from 23 to 27; "16B/22" → both. [] when nothing drawn matches.
 */
export function expandUnits(slug, label) {
  if (!hasUnitMap(slug)) return [];
  const ids = Object.keys(SHAPES[slug].paths).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const one = (text) => {
    const t = text.trim().toUpperCase().replace(/^(GMU|UNIT)S?\s+/, '');
    if (ids.includes(t)) return [t];
    if (/^\d+$/.test(t)) return ids.filter((id) => new RegExp(`^${t}[A-Z]$`).test(id));
    const m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(t);
    return m ? ids.filter((id) => parseInt(id, 10) >= Number(m[1]) && parseInt(id, 10) <= Number(m[2])) : [];
  };
  const hits = new Set(String(label ?? '').split('/').flatMap(one));
  return ids.filter((id) => hits.has(id));
}

/**
 * The state with a hunt's units picked out, linked to the full map. '' when the state has no outlines or none of the
 * units is drawn, so a caller can print it as is.
 *   slug   'new-mexico'
 *   units  hunt.units, e.g. ["2A", "2B"]
 *   opts   { code } the hunt's code, so the link opens the map with this hunt picked out
 * The page needs /western-map.css.
 */
export function unitMapSVG(slug, units, { code = '' } = {}) {
  const list = Array.isArray(units) ? units : [units];
  const on = new Set(list.flatMap((u) => expandUnits(slug, u)));
  if (!on.size) return '';
  const { width, height, paths, published } = SHAPES[slug];
  const ids = [...on];
  const words = `${ids.length === 1 ? 'Unit' : 'Units'} ${ids.join(', ')}`;
  const href = `/${slug}/map/?${code ? `hunt=${encodeURIComponent(code)}` : `unit=${encodeURIComponent(ids[0])}`}`;
  const rest = Object.keys(paths).filter((id) => !on.has(id)).map((id) => paths[id]).join('');
  return `<figure class="wm-loc"><a href="${esc(href)}"><svg viewBox="-6 -6 ${width + 12} ${height + 12}" role="img" aria-label="${esc(words)} on the state map"><path class="wm-loc-bg" d="${rest}"/><path class="wm-loc-on" d="${ids.map((id) => paths[id]).join('')}"/></svg></a><figcaption>${esc(words)}<span class="small">Simplified from the agency’s unit map file of ${esc(monthOf(published))}, for planning only. A hunt can be open in only part of a unit. <a href="${esc(href)}">Open the unit map</a></span></figcaption></figure>`;
}
