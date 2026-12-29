// Shared by the build (src/western-map-pages.mjs) and the page (western-map.js).

/** Shading groups for "number of hunts": none, then five even steps up to the highest count. */
export function huntBins(max) {
  const step = Math.max(1, Math.ceil(max / 5));
  return [{ from: 0, to: 0, label: 'No hunts' }, ...Array.from({ length: 5 }, (_, i) => {
    const from = i * step + 1;
    const to = (i + 1) * step;
    return { from, to, label: from === to ? String(from) : `${from}–${to}` };
  })];
}
export const binOf = (bins, n) => bins.findIndex((b) => n >= b.from && n <= b.to);

/**
 * Size of a unit's number on the map, or 0 when it doesn't fit. room: clearance around the label point in map units;
 * per: map units per screen pixel.
 */
export function labelSize(room, text, per) {
  const px = Math.min(15, Math.max(10, (room / per) * 0.75));
  return (room / per) * 2 >= px * 0.62 * text.length && room / per >= px * 0.45 ? px * per : 0;
}

/** "deer:5|elk:7" → { deer: 5, elk: 7 } and back. */
export const readCounts = (t) => Object.fromEntries(String(t || '').split('|').filter(Boolean).map((x) => { const i = x.lastIndexOf(':'); return [x.slice(0, i), Number(x.slice(i + 1))]; }));
export const writeCounts = (c) => Object.entries(c).map(([k, n]) => `${k}:${n}`).join('|');

/** Hunt Finder link. The finder leaves youth-only hunts out unless asked, and the counts here include them. */
export function finderHref(slug, unit = '', species = '') {
  const q = new URLSearchParams({ states: slug });
  if (species) q.set('species', species);
  if (unit) q.set('unit', unit);
  q.set('youth', 'all');
  return `/hunts/?${q}#hf-results`;
}

/** The part of the map in view after zooming by k around (px, py), kept inside the map. */
export function zoomView(v, full, k, px, py, maxZoom = 12) {
  const w = Math.min(full.w, Math.max(full.w / maxZoom, v.w / k));
  const s = w / v.w;
  return clampView({ x: px - (px - v.x) * s, y: py - (py - v.y) * s, w, h: full.h * (w / full.w) }, full);
}
export function clampView(v, full) {
  const at = (p, size, all) => Math.min(Math.max(0, p), Math.max(0, all - size));
  return { ...v, x: at(v.x, v.w, full.w), y: at(v.y, v.h, full.h) };
}
