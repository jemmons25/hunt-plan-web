// The Hunt Finder's sliders: scales, words and markup. No DOM reads, so tests/finder-sliders.test.mjs runs it in node.
// Percents slide 0 to 100 in fives. Counts and sizes slide through the figures the hunts really carry (an even share
// of hunts between two stops), because one state's hunts run from 3 hunters to 9,000.
// A "min" slider keeps hunts at or above the mark and rests on the left; a "max" slider keeps hunts at or below it
// and rests on the right. At rest it filters nothing.

import { esc, fmtNum } from './lib.js';

const STOPS = 40;
const BARS = 20;

/** 0, 5, 10 … 100. */
export const PERCENT_STOPS = Array.from({ length: 21 }, (_, i) => i * 5);

/** Up to 40 of the hunts' own figures, lowest to highest, with about the same number of hunts between each two. */
export function stopsFrom(values) {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return [];
  const out = [];
  for (let i = 0; i <= STOPS; i++) {
    const n = v[Math.round((i / STOPS) * (v.length - 1))];
    if (out[out.length - 1] !== n) out.push(n);
  }
  return out;
}

/** The slider's place for a filter value ('' = at rest). */
export function placeOf(stops, dir, value) {
  const last = stops.length - 1;
  if (value === '' || value === null || value === undefined) return dir === 'max' ? last : 0;
  const n = Number(value);
  if (dir === 'max') { let i = last; while (i > 0 && stops[i] > n) i--; return i; }
  let i = 0;
  while (i < last && stops[i] < n) i++;
  return i;
}

/** The filter value for a slider's place ('' = at rest). */
export function valueAt(stops, dir, place) {
  const i = Math.min(stops.length - 1, Math.max(0, Number(place)));
  return i === (dir === 'max' ? stops.length - 1 : 0) ? '' : String(stops[i]);
}

/** "Any", "40% or more", "120 or fewer". */
export function sliderWords({ dir, unit = '' }, value) {
  if (value === '' || value === null || value === undefined) return 'Any';
  const n = `${fmtNum(Number(value))}${unit}`;
  return dir === 'max' ? `${n} or less` : `${n} or more`;
}

/** How many hunts sit at each part of a percent slider, as 20 bars from 0 to 1. */
export function spread(values) {
  const bins = Array(BARS).fill(0);
  for (const v of values) bins[Math.min(BARS - 1, Math.max(0, Math.floor((v / 100) * BARS)))]++;
  const top = Math.max(...bins);
  return top ? bins.map((n) => n / top) : [];
}

const bars = (list) => (list && list.length
  ? `<span class="hf-spread" aria-hidden="true">${list.map((h) => `<i style="height:${h ? Math.max(6, Math.round(h * 100)) : 0}%"></i>`).join('')}</span>` : '');

/**
 * One slider. s = { key, label, sub, dir, unit, stops, value, spread, locked }.
 * The key is a filter name ("minHarvest") or "rep:<report>".
 */
export function sliderHTML(s) {
  const id = `hf-s-${s.key.replace(/\W/g, '-')}`;
  const on = s.value !== '';
  return `<div class="hf-slide${on ? ' is-on' : ''}${s.locked ? ' is-locked' : ''}" data-slide="${esc(s.key)}">
    <div class="hf-slide-top"><label for="${id}">${esc(s.label)}</label><output for="${id}">${esc(sliderWords(s, s.value))}</output></div>
    <div class="hf-track">${bars(s.spread)}<input type="range" id="${id}" class="is-${s.dir}" min="0" max="${Math.max(1, s.stops.length - 1)}" step="1" value="${placeOf(s.stops, s.dir, s.value)}" aria-valuetext="${esc(sliderWords(s, s.value))}"${s.sub ? ` aria-describedby="${id}-sub"` : ''}></div>
    ${s.sub ? `<p class="hf-hint" id="${id}-sub">${esc(s.sub)}</p>` : ''}</div>`;
}
