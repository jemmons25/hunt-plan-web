// dist/data/w/draw-dates.json: every draw's dates and species, small enough for the Hunt Finder to show the deadlines of
// the animal being searched (public/js/species-dates.js). Draw dates are free, so nothing here is paid.
// Oregon's app prints its deadlines as sentences without a year, so Oregon carries those lines instead of dates.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { speciesGroup } from '../engine/western/normalize.js';
import { compactDraw } from '../public/js/species-dates.js';
import { drawStates, oregonRows } from './deadlines-pages.mjs';

export function drawDates(states = drawStates(), oregon = oregonRows()) {
  const out = Object.fromEntries(states.map((s) => [s.slug, { draws: s.draws.map((d) => compactDraw(d, speciesGroup)) }]));
  if (oregon.length) out.oregon = { lines: oregon.map((r) => ({ title: r.title, text: r.text })) };
  return { states: out };
}

export function emitDrawDates(outDir) {
  const dir = join(outDir, 'data', 'w');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'draw-dates.json'), JSON.stringify(drawDates()));
}
