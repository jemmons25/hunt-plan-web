// Figures for the unit, unit map and video pages (docs/CHARTS.md rules): the bins the maps are shaded by, a unit's
// season picture, where its land figure sits among the state's units, and the small unit outlines.
// Free figures only: numbers of hunts, season dates and land. Counts are for one unit at a time: a hunt listed under
// several units counts once in each of them, so unit counts are never added together.
import { isBlank, num, plural, speciesOrder, huntSlug, weaponLabel } from './hunt-common.mjs';
import { esc } from './hunt-html.mjs';
import { HUNT_YEAR, MONTHS, chartCard } from '../public/js/charts.js';
import { fromAppHunt } from '../public/js/finder-core.js';

/** The hunts a unit's own page lists, each once. */
export const unitHuntCodes = (ctx, u) => [...new Set((u.hunts || []).map(String))].filter((c) => ctx.huntByCode.has(c));

/** The unit's known public land percent as its land row has it, or null. */
export const publicPct = (row) => (row && !isBlank(row.known_public_pct) ? num(row.known_public_pct) : null);

/** IDFG's own printed "Private" line { pct, printed }, or null when the page prints none. */
export function printedPrivate(row) {
  if (!row || !Array.isArray(row.idfg_land_by_manager) || row.idfg_land_by_manager_usable === false) return null;
  const m = row.idfg_land_by_manager.find((x) => /^private/i.test(x.manager) && typeof x.pct === 'number');
  return m ? { pct: m.pct, printed: m.printed } : null;
}

/* ---------------------------------------------------------------- bins -- */

/** Percent bins, low to high: [from, below, label]. */
export const PCT_BINS = [
  [0, 20, '0–20%'],
  [20, 40, '20–40%'],
  [40, 60, '40–60%'],
  [60, 80, '60–80%'],
  [80, 100.0001, '80–100%'],
];
export const pctBin = (p) => (p === null || p === undefined ? 'x' : String(PCT_BINS.findIndex(([lo, hi]) => p >= lo && p < hi)));

/** Five equal groups of hunt counts from 1 up to at least `max`. Bin 0 is no hunts. [{ from, to, label }] */
export function huntBins(max) {
  const step = Math.max(1, Math.ceil(max / 5));
  return [
    { from: 0, to: 0, label: 'No hunts' },
    ...Array.from({ length: 5 }, (_, i) => {
      const from = i * step + 1;
      const to = (i + 1) * step;
      return { from, to, label: from === to ? String(from) : `${from}–${to}` };
    }),
  ];
}
export const huntBin = (bins, n) => String(bins.findIndex((b) => n >= b.from && n <= b.to));

/* ------------------------------------------------------------- outlines -- */

/** A unit's outline scaled into a 100 × 100 box, for thumbnails. simplify = map-pages.mjs simplifyRing. */
export function outlineSvg(rings, simplify, cls = 'u-shape') {
  const xs = rings.flatMap((r) => r.map((p) => p[0]));
  const ys = rings.flatMap((r) => r.map((p) => p[1]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const size = Math.max(x1 - x0, y1 - y0) || 1;
  const k = 96 / size;
  const ox = 2 + (96 - (x1 - x0) * k) / 2;
  const oy = 2 + (96 - (y1 - y0) * k) / 2;
  const d = rings
    .map((r) => simplify(r, size / 70).map(([x, y]) => `${Math.round(ox + (x - x0) * k)} ${Math.round(oy + (y1 - y) * k)}`))
    .filter((p) => new Set(p).size > 2)
    .map((p) => `M${p[0]}L${p.slice(1).join(' ')}z`)
    .join('');
  return `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
}

/* -------------------------------------------------------------- seasons -- */

const DAY = 86400000;
const START = [181, 212, 243, 273, 304, 334, 0, 31, 59, 90, 120, 151]; // day of a 365-day year each hunting-year month starts
// Day of the hunting year (0 = July 1), Feb 29 as Feb 28.
export function huntYearDay(day) {
  const d = new Date(day * DAY);
  const i = HUNT_YEAR.indexOf(d.getUTCMonth() + 1);
  const dom = d.getUTCMonth() === 1 ? Math.min(d.getUTCDate(), 28) : d.getUTCDate();
  return (START[i] + dom - 1 - 181 + 365) % 365;
}
const dayText = (day) => `${MONTHS[new Date(day * DAY).getUTCMonth()]} ${new Date(day * DAY).getUTCDate()}`;
const pc = (n) => Math.round((n / 365) * 10000) / 100;

/** Calendar months as words, July first: [8,9,10,4] → "Aug to Oct, Apr". */
export function monthRuns(months) {
  const on = HUNT_YEAR.map((m) => months.includes(m));
  const out = [];
  for (let i = 0; i < 12; i++) {
    if (!on[i] || (i && on[i - 1])) continue;
    let j = i;
    while (on[j + 1]) j++;
    out.push(i === j ? MONTHS[HUNT_YEAR[i] - 1] : `${MONTHS[HUNT_YEAR[i] - 1]} to ${MONTHS[HUNT_YEAR[j] - 1]}`);
  }
  return out.join(', ');
}

/** One thin line per hunt on a July-to-June strip, grouped by species. '' when no hunt has dates to draw. */
export function seasonPicture(ctx, codes, { place = 'unit' } = {}) {
  const recs = codes.map((c) => ctx.huntByCode.get(String(c)).hunt).map((h) => ({ h, f: fromAppHunt(h, ctx.s) }));
  const dated = recs.filter((r) => r.f.ranges.length);
  if (!dated.length) return '';
  const seen = new Map();
  for (const r of dated) seen.set(r.h.species, [...(seen.get(r.h.species) || []), r]);
  const rows = speciesOrder(ctx)
    .filter((sp) => seen.has(sp))
    .map((sp) => {
      const list = seen
        .get(sp)
        .map((r) => ({ ...r, first: Math.min(...r.f.ranges.map((x) => huntYearDay(x.start))) }))
        .sort((a, b) => a.first - b.first);
      const lanes = list
        .map(({ h, f }) => {
          const uniq = [...new Map(f.ranges.map((r) => [`${r.start}|${r.end}`, r])).values()];
          const bars = uniq
            .flatMap((r) => {
              const a = huntYearDay(r.start);
              const b = huntYearDay(r.end);
              return r.end - r.start >= 364 ? [[0, 364]] : b >= a ? [[a, b]] : [[a, 364], [0, b]];
            })
            .map(([a, b]) => `<i class="ss-bar" style="left:${pc(a)}%;width:${pc(b - a + 1)}%"></i>`)
            .join('');
          const dates = uniq.map((r) => (r.start === r.end ? dayText(r.start) : `${dayText(r.start)} – ${dayText(r.end)}`)).join('; ');
          return `<span class="sp-lane" data-tip="${esc(`${h.huntCode}: ${dates}. ${weaponLabel(ctx, h)}`)}">${bars}</span>`;
        })
        .join('');
      const months = [...new Set(list.flatMap((r) => r.f.months))];
      return `<li><span class="sp-name"><a href="#hunts-${esc(huntSlug(sp))}">${esc(sp)}</a><span>${esc(plural(list.length, 'hunt'))} · ${esc(monthRuns(months))}</span></span><span class="sp-lanes" aria-hidden="true">${lanes}</span></li>`;
    });
  const left = recs.length - dated.length;
  const some = dated.some((r) => /\bonly\)/i.test((r.h.details || {}).seasonDatesText || ''));
  return chartCard({
    title: `When you can hunt this ${place}`,
    sub: 'Each line is one hunt, from July to June',
    cls: 'season-pic',
    body: `<ul class="sp-list">${rows.join('')}</ul><div class="ss-axis" aria-hidden="true">${HUNT_YEAR.map((m) => `<span>${MONTHS[m - 1]}</span>`).join('')}</div>`,
    note: `Exact dates are in the hunt tables below.${some ? ` ${esc(ctx.s.agencyShort)} prints some dates for certain units or kinds of animal only, and those are drawn too.` : ''}${left ? ` ${esc(plural(left, 'hunt'))} with no season dates the chart can read ${left === 1 ? 'is' : 'are'} left out.` : ''}`,
  });
}

/* ----------------------------------------------------------------- land -- */

/** Where one unit's land figure sits among its state's units: a tick for each unit, this one marked. '' without one. */
export function landCompare(ctx, u) {
  const deer = u.kind === 'deer-area';
  const idaho = ctx.state === 'idaho';
  const value = (x) => {
    const row = (x.landOwnership || [])[0];
    if (!idaho) return publicPct(row);
    const p = printedPrivate(row);
    return p ? p.pct : null;
  };
  const mine = value(u);
  const others = (deer ? ctx.deerAreas : ctx.units).filter((x) => x !== u).map(value).filter((v) => v !== null);
  if (mine === null || others.length < 10) return '';
  const word = deer ? 'deer hunt areas' : 'units';
  const beats = others.filter((v) => (idaho ? mine < v : mine > v)).length;
  const text = `${idaho ? 'Less private land' : 'More known public land'} than ${beats} of the other ${others.length} ${esc(ctx.s.name)} ${word}${idaho ? ', by the percents IDFG prints' : ''}.`;
  return `<div class="land-rank"><p>${text}</p><div class="lr-track" aria-hidden="true">${others.map((v) => `<i style="left:${Math.round(v * 10) / 10}%"></i>`).join('')}<b style="left:${Math.round(mine * 10) / 10}%"></b></div><p class="lr-ends"><span>0% ${idaho ? 'private' : 'public'}</span><span>100%</span></p></div>`;
}
