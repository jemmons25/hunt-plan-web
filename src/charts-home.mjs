// The home page's own figures (docs/CHARTS.md): the western hunt map, the "how a number gets here" line, the point
// system table and the featured unit video. Everything is read from the records the build already has, so a data
// sync redraws it. Free fields only: numbers of hunts, seasons, tag numbers, point systems. A figure with no data
// gives '' and the page leaves it out.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { LIVE_STATES } from './states.mjs';
import { chartHunts } from './chart-data.mjs';
import { westernState } from './western-data.mjs';
import { lineHasPaidText } from './western-fields.mjs';
import { huntPath, speciesLabel } from './western-hunt-render.mjs';
import { stateCtx, mmss } from './hunt-common.mjs';
import { esc, plural } from './hunt-html.mjs';
import { BIG_GAME_GROUPS } from '../public/js/finder-core.js';
import { HUNT_YEAR, MONTHS, MONTH_NAMES } from '../public/js/charts.js';
import { mapStep, UNDATED } from '../public/js/home-map.js';

const fmt = (n) => n.toLocaleString('en-US');

/* ------------------------------------------------------------- the map -- */

// State outlines: U.S. Census Bureau cartographic boundary file (public domain, 1:10,000,000), projected (equal
// area), simplified and rounded for this 600 x 650 drawing. Alaska is drawn smaller, below California, as usual.
// `at` is where the state's label sits.
const SHAPES = {
  'washington': { at: [142,62], d: 'M83 59l2-5 0 3 2 2zM81 30l4-6 2 4-3 0-2 3 2 1 1 6 1-3 3 2 0 3-2 1-1-2-3-2 1-4zM72 17l4 0 3-3 4 2-2 1 1 2-1 4-6-1-2-2zM209 14l-2 29-2 56-1 2 3 6-1 3 1 3-47-2-4 2-3-1-5 1-2-1-2 2-7 1-6 3-7 0-1-1-7 1-1 1-4-1-3 2 0-2-8-3-6 0-7 4-4 1-9-4-2-1 0-11-2-4-4-4-4 1-4-1 0-3-2 0-4-2-3 2-3-3-2 1 1-7 1-5 1 2-1 7 1 0 2-5-1-4 3-2-4 0-1-2-1-5 1 1 6-2-7-3 0-9-2-2 0-8-2-8-3-3-1-9 3-7 5 4 3 1 6 4 6 1 2 1 8 2 2-1 2 2 3 0 0 3 2-1-1-2 3-1-1 3 2 5-5 6 1-3-2 4-6 7-1 3 5-7 5-3 2-4 3-1-1-3 2 1 0 6 0 5-4 12-3 2-3-5 2 5 2 1 4-6 2 1 3-2-2-8 2-1-2-1 2-3 0-2 4-7-3-4 0-3-2 1 2 5-3-3 0-4 4-1-3-3-1-2-2 0-1-3 2 0 3 2 0-3 1-1-1-2 1-3-5-2-2-6 1-1 22 2 23 2 28 2 27 2z' },
  'montana': { at: [384,78], d: 'M230 15l18 0 34 1 42-1 35-1 25-1 34-2 29-2 23-2 22-3 3 21 8 80 4 31-1 0-58 5-40 3-19 1-38 2-8 0 1 17-2 0-3-5-4-4-3 6 2 1-6 0-3 1-1-1-5 1-5-1-2 4-2-1-7 0-2 4-3-3-1-3-1-2 0-1-2-5-2-2-2 2-3-3 0-6-3-3-1-2-3-4-2-7 1-2-4-4-4 5-3 0-2 3-2-3-3 0 0-3 2-2-2-2 2-3 2 0 0-4-2-1 1-5 3-15-1-2-2 1-4 0 0-2-7-5 0-2-6-8-2-1 0-3-5-1 0-2-4-2 2-1-2-3 0-5-2-2-5-8z' },
  'oregon': { at: [112,168], d: 'M56 93l2 0 0 3 4 1 4-1 4 4 2 4 0 11 2 1 9 4 4-1 7-4 6 0 8 3 0 2 3-2 4 1 1-1 7-1 1 1 7 0 6-3 7-1 2-2 2 1 5-1 3 1 4-2 47 2 4 6 3 2 3 5-5 10-2 6-2 3 0 3-3 5-2 1-3 8-2 1 0 6 6 2 1 2-2 3 1 2-2 7-3 61-38-2-34-2-26-2-35-4-29-3-13-2-3-3-1-5 0-7 2-4 0-3-2-3-1-3 3-5 3-9 2-4 4-9 2-7 2-12 3-13 0-4 4-12 3-17-1-3 1-6 1-1 1-3-1-6 2 3 4 0z' },
  'idaho': { at: [272,200], d: 'M207 113l-1-3 1-3-3-6 1-2 2-56 2-29 21 1-1 33 5 8 2 2 0 5 2 3-2 1 4 2 0 2 5 1 0 3 2 1 6 8 0 2 7 5 0 2 4 0 2-1 1 2-3 15-1 5 2 1 0 4-2 0-2 3 2 2-2 2 0 3 3 0 2 3 2-3 3 0 4-5 4 4-1 2 2 7 3 4 1 2 3 3 0 6 3 3 2-2 2 2 2 5 0 1 1 2 1 3 3 3 2-4 7 0 2 1 2-4 5 1 5-1 1 1 3-1 6 0-2-1 3-6 4 4 3 5 2 0 1 58 1 24-28 1-40 1-5-1-25 0-32-1-17 0 3-61 2-7-1-2 2-3-1-2-6-2 0-6 2-1 3-8 2-1 3-5 0-3 2-3 2-6 5-10-3-5-3-2z' },
  'wyoming': { at: [430,208], d: 'M506 136l1 4 5 52 1 10 7 66-19 2-22 2-47 4-35 2-30 1-20 1-1-34-1-24-1-58-1-17 8 0 38-2 19-1 40-3z' },
  'california': { at: [92,380], d: 'M145 526l6 3 1 3-4-1 0-3zM144 541l6 7-3-1zM110 504l4 1 5 2-4 1-4-1zM100 506l6-1 2 3-4 2zM24 231l13 2 29 3 35 4 26 2-5 63-2 28-1 8 22 23 71 72 43 44 0 4 2 3 2 2 4 9 4 3 1 3-5 4-3 2 0 2-3 3 1 8-1 5-3 4-2 0 0 4 1 1-1 6 2 2 3 0 2 4-2 5-5 1-68 4 0-2-2-3-1 1 0-7-2-8-4-8-4-3-2-1-2-3-4-2-4-4-2-2-3 2-4-1 1-3-2-6-2-1-5 0-2 1-11-6-1-4-8-5-4 0-4-1-4-2-4 0-9 0-1-3-3-2 2-4-1-2 1-3-2-2 2-7-4-1-3-4 1-3-1-3-2-1-4-6-2-1-2-4-3-4-1-4-2-1-3-6-4-3-1-7 0-5 2 1 2-2 1-4-2-5-2-1-4 0-2-2-5-7 1-5-1-4-2-2 1-4 0-4 3-1 0 7 3 1 4 5-1-8-2-3-2-1 1-2-3-4 4-2-3-4-2 1-1 2 1 2-1 2 0 3-1 0-3-3-1 0-3-3-3-2-2 1 2-5 0-3-4-7-4-5-3-5-4-5-2-4 1-3-2-10 2-7-1-9-4-7-7-9 1-3-1-3 3-5 4-7 2-6 0-4 1-3 2-7 0-3-1-7-2-2 1-2z' },
  'nevada': { at: [198,312], d: 'M127 242l34 2 38 2 17 0 32 1 25 0-1 33 0 30 0 48 0 9-1 46 0 27-3 6-2 0-3-4-6 0-5 1 0 4 3 4-2 2 2 6-1 6 2 3 1 7-2 5-43-44-71-72-22-23 1-8 2-28z' },
  'utah': { at: [328,336], d: 'M273 247l5 1 40-1 28-1 1 34 20-1 30-1 0 16 3 53 1 21 0 4 2 39-37 1-1 0-24 1-30 0-40 0 1-46 0-9 0-48 0-30z' },
  'colorado': { at: [490,336], d: 'M397 278l35-2 47-4 22-2 19-2 25-3 25-3 4 33 4 29 9 70-25 3-35 4-17 2-49 4-1 0-36 2-21 2-2-39 0-4-1-21-3-53z' },
  'arizona': { at: [332,508], d: 'M252 555l5-1 2-5-2-4-3 0-2-2 1-6-1-1 0-4 2 0 3-4 1-5-1-8 3-3 0-2 3-2 5-4-1-3-4-3-4-9-2-2-2-3 0-4 2-5-1-7-2-3 1-6-2-6 2-2-3-4 0-4 5-1 6 0 3 4 2 0 3-6 0-27 40 0 30 0 24-1 1 0 37-1 4 82 1 17 5 88-41 1-17 1-59-20-47-18 0-4z' },
  'new-mexico': { at: [488,492], d: 'M403 411l21-2 36-2 1 0 49-4 17-2 35-4 2 17-1 0 3 29 2 12 5 43 3 30 4 34-19 2-22 2-26 3-33 2-1 4 4 3-22 2-25 2 0 14-23 2-5-88-1-17z' },
  'alaska': { at: [204,594], d: 'M80 619l1 0 0-1 1 0 1-2 1-1-1 2 2 0 0 2-2-1 0 1-2 1zM74 624l1-1 2-1 1 0 0-1 1 0 1 0 0-1 2 0 0 1 1-1 0 3 2-1-1 2-2-1 1 1 0 1-2 0 0 1 1 0-2 0-2 3-1 0 1-2 0-1-2 2-1-1 0-1zM52 641l1-2 0 1zM50 638l1 0 0 1-1 0zM51 614l0-1 2 0-1 1zM27 643l1 1-1 0zM30 599l2 0 1 0 2-1 0 1 1 1 0 1 0 1-2 0 0 1-4-3zM18 647l3 0 1-1 1-1-1-1 1 0 1-1 1 1 1 0-2 2 2-1-1 1-1 0-1 1-2 0-2 1zM36 560l8-3 4-1 2 0-1 3 0 1 3 0 3 1 1-2 1 0-1-1-1 0 0-1-2-3 1 0 1 1-1 1 2 2-1-2 1-2 0-1-2 1-4-2 0-3-3-4-1-1-1-1-1-1 1-1 1-2 2 0 3 0 2-1 1-1 1-4 2-2 1-1 2 1 2-2 2-2 1 0 1 1 2-1 1 0 2-3 3 1-1 2 1 1 1-2 1 0 0 2 1 0 1-1 1 0 3 1-1 1 2 1 0 1 2 0 1-1 0 1 3-1 4 1 5 0 2 1 3-1 1-1 5 3 1 0 13 66 2 0 0-1 2 1 1-1 2-1 0 2 2 1 1 1 4 2 1 3 2-3 1 0 0-3 2-2 2 1 1 2 1 0 3 2 1 0 3 2-1 0 2 1 5 6 0 1 2 0 0 1 1 0 0 1 1 0 3 1 2 0 1 1 1-1 1 1 0 2 2 3-1 3-1 2-1-1-1-2 0-1-1-2 1 2-1 1-1 0-2-1 0-3 0 3-2-1 0-2-1 1-1-1-1 0 0-2 1 0-1-2-1-1-2-1-2 0 0-2-2-2 2 0-2 0-3-3-1 0-2-1-2-2 0-2-1-1-1 0 3 4 1 3-1 0-1-1-1 1-1-2-1-1 0 1-3-1 3 1 1 2-2 2-4-2-2-2-1-1-5-1-1-1 0-2-2 2-2 0-3-1 1-1-1 1-4-1-1 0-4 2-1-1-2 0 0-2-2 1-1-1-2 0 0 1-2 1 1-1 2-2-2 0-1-2 0-1-1 1-1-1 0 2-1-1-1 1-1 1 1-3-1 1-1 2 1 0 0 2 0-1 1 1-1 2 2 1-2 1 0-1-1 1-3 0 0-1-1 3 0-2 0 3-1-1-1 2 0-1-2 1 0 2-2-1-1 1-1 0 0-2 2-1 1-1-1 1-2-1 1-2 1-1 0-3 0-1 1-1 2-1 1 1 1-1 3 0-3 0-1-1 0-1-2 0-2 2-1 0-1 1 0 1-2 2 1 0-1 2 0 1-2 3-2 0 0 1-2 1 0 2 3 1 0 1-2 2-1 3-1 0-2 1-1 1-1 0-1 2-1 0-2 2 0-1 0 2 0 1-2 0-1 1-1 0-1 1-1 1-2 0 0 1 1 1-1 1-1 1-4 0 0 2-1 0 1-1-1-1-2 2-1 1-1-1-2 1-1 0 1-2-1 0-1 2-1 2-2 0-2 1-1-2 0 1-1 1-1 1-3 0-1 1-2 0 0-1 1-1 2-1 2-1 1 0 1 2 0-2 2 0 3-4 2-1 3 0 1 0 0 1 2 0-1-1 1-2 2-2 4-1 1 0 0-2 1-1 3-2 1-6 1-1 1-2 1-1-1 0-4 2-1-2 0-1-1 1-1 1 1 2-1 0-1-2-2-2 0 1-2-1 0-1-4 2-1 1-1-1 1 0 0-2-1-2 2-2-1-3-1-2-1 1-2 1-2 0-2 0 0-2-1-2-2-1 1 0-2-1 2-1 0-2 1 0-1-1-1 0 0-1-1-2 1 0-2 0 0-1 2 0-1-1 1 0 1-2 3-4 0-1 1-2 2-1 2 2 1 0 2-1 1-1 2 0 2 0 1-2 0-3-1-3 1 1 1-2-1-1-1 1-1 0-3 1-1 1 0-1-2-1-3 0-1 1-4-2-1-1 1-1-1-2 2-1-3-2-2-1zM13 649l1-1 0-1 2 0 0-1 2-1 1 1-1 1-2 0-1 2zM21 572l1-1 2 2 2-1 1 1 0 1 1 1 3 1-1 1-2 0-1 1 0-1-2-2-2-1-1 0-1 0zM11 592l1 0 2 2-2 0zM168 626l0-2 1 0 0 2zM159 619l1-1 1 0-1 1zM159 626l1-2 0 2-1 1zM157 622l1-1-1-2 2 0 2 2 1 0 1 2 2 1-2-1 2 1 0 1 1 0 1 4-2 0 1-1-2 0 0-2 0 2-1-1-1-1 1 2 1 0 1 2-1 0-2-2-1-1-1 0 1-2-1-1-2-1zM153 617l1-1 1 0-1-1 1 0 3-1 1 1 2 1-1 1-1 1-2 1 0-1 0 4-1 0-1 0zM148 607l2 1 1 0 2 2 0 1-1-2 2 3 0 1-1 3-1-1 0-2-2-2 0-1zM147 615l1-2 2 0 1 2 2 3 1 4-1 0-3-3-1 0 0-2 0-1 0-1zM147 616l0-1 1 1 0 1zM143 612l0-1 2-3 2 1 2 0 0 1 1 3-1 0-2-1 0 3-2-1-1-2zM99 606l1-2 1-1 1-2 1 1-2 3zM99 603l0-2 1-1 0 3z' },
};

/** Species chips: the big game groups with the most hunts, most first. */
const MAP_SPECIES = 7;

/**
 * The map's figures: { species: [{ key, label, n }], counts: { <species key or ''>: { <slug>: [total, Jan … Dec, undated] } }, total }.
 * Counted from the hunts the Hunt Finder searches (chartHunts), so a state's figure is what the Finder lists.
 */
export function mapCounts() {
  const states = LIVE_STATES.filter((s) => SHAPES[s.slug] && chartHunts(s.slug).length);
  const n = (g) => states.reduce((t, s) => t + chartHunts(s.slug).filter((h) => h.group.toLowerCase() === g).length, 0);
  const species = BIG_GAME_GROUPS.map((key) => ({ key, label: speciesLabel(key), n: n(key) }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
    .slice(0, MAP_SPECIES);
  const counts = {};
  for (const key of ['', ...species.map((x) => x.key)]) {
    counts[key] = Object.fromEntries(
      states.map((s) => {
        const list = chartHunts(s.slug).filter((h) => !key || h.group.toLowerCase() === key);
        const row = [list.length, ...MONTHS.map((_, i) => list.filter((h) => h.months.includes(i + 1)).length)];
        row[UNDATED] = list.filter((h) => !h.months.length).length;
        return [s.slug, row];
      })
    );
  }
  return { states, species, counts, total: Object.values(counts['']).reduce((t, r) => t + r[0], 0) };
}

/** The map, inside a form that opens the Hunt Finder with the picked species and month (it works without scripts). */
export function westMap(m = mapCounts()) {
  if (!m.total) return '';
  const all = m.counts[''];
  const top = Math.max(...Object.values(all).map((r) => r[0]));
  const radio = (name, value, label, { on = false, title = '' } = {}) =>
    `<label class="wm-opt"${title ? ` title="${esc(title)}"` : ''}><input type="radio" name="${name}" value="${esc(value)}"${on ? ' checked' : ''}><span>${label}</span></label>`;
  // Drawn in SHAPES order, so keyboard focus moves from the northwest to the southeast, then Alaska.
  const states = Object.keys(SHAPES)
    .map((slug) => m.states.find((s) => s.slug === slug))
    .filter(Boolean)
    .map((s) => {
      const { at: [x, y], d } = SHAPES[s.slug];
      const v = all[s.slug][0];
      const out = s.slug === 'alaska';
      return `<a href="/${s.slug}/" class="wm-state q${mapStep(v, top)}${out ? ' wm-out' : ''}" data-slug="${s.slug}" data-name="${esc(s.name)}" aria-label="${esc(`${s.abbr} ${plural(v, 'hunt')}, ${s.name}`)}">${out ? '<rect class="wm-hit" x="0" y="566" width="280" height="84"/>' : ''}<path d="${d}"/><text x="${x}" y="${y}">${esc(s.abbr)}</text> <text class="wm-n" x="${x}" y="${y + 28}">${fmt(v)}</text></a>`;
    })
    .join('');
  return `<form class="west-map" id="west-map" action="/hunts/" method="get" data-counts="${esc(JSON.stringify(m.counts))}">
<input type="hidden" name="youth" value="all">
<p class="wm-how">Tap a state to open it. Pick an animal or a month to count just those hunts.</p>
<fieldset class="wm-species"><legend class="visually-hidden">Species</legend>${radio('species', '', 'All hunts', { on: true })}${m.species.map((x) => radio('species', x.key, esc(x.label))).join('')}</fieldset>
<svg class="wm-svg" viewBox="0 0 600 650" role="group" aria-label="Map of the number of hunts in each state">${states}</svg>
<div class="wm-when"><fieldset class="wm-months"><legend>Open in <span class="wm-month-name">any month</span></legend><div class="wm-strip">${radio('months', '', 'Any', { on: true })}${HUNT_YEAR.map((n) => radio('months', String(n), `<span aria-hidden="true">${MONTHS[n - 1][0]}</span><span class="visually-hidden">${MONTH_NAMES[n - 1]}</span>`, { title: MONTH_NAMES[n - 1] })).join('')}</div></fieldset></div>
<div class="wm-go"><button class="btn btn-accent" type="submit">See these hunts</button></div>
<p class="wm-note"><output class="wm-total">${fmt(m.total)}</output> hunts in each agency’s latest regulations. In Alaska and New Mexico the Hunt Explorer also lists last season’s hunts that are still open, so it shows a few more.<span class="wm-undated"></span></p>
</form>`;
}

/* --------------------------------------------- how a number gets here -- */

const SOURCES = fileURLToPath(new URL('../data/western/sources', import.meta.url));
const norm = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

/**
 * One hunt whose agency line prints its season, animal and tag number on a single line that may be quoted here (no
 * draw or harvest figure on it), cut into { text, mark } pieces. Arizona's regulation tables read best, so they are
 * tried first; null when no hunt qualifies.
 */
export function tracedLine(slugs = ['arizona', 'wyoming', 'new-mexico', 'nevada']) {
  for (const slug of slugs) {
    const st = westernState(slug);
    const s = LIVE_STATES.find((x) => x.slug === slug);
    const file = join(SOURCES, `${slug}.json`);
    if (!st || !s || !existsSync(file)) continue;
    const sources = JSON.parse(readFileSync(file, 'utf8'));
    for (const h of st.hunts) {
      if (h.current === false || h.species !== 'elk' || h.tags_basis !== 'line' || (h.lines || []).length !== 1) continue;
      const src = h.lines[0].source || {};
      const rec = src.file ? (sources.files || {})[src.file] : null;
      const line = String(src.line ?? '').trim();
      const season = norm((h.season_dates || []).length === 1 ? h.season_dates[0].text : '');
      const bag = norm(h.bag_limit);
      if (!rec || !/^https:/.test(rec.url || '') || src.paid_line_withheld || !line || /\n/.test(line) || lineHasPaidText(slug, line)) continue;
      if (!Number.isInteger(h.tags_total) || !season || !bag || src.page == null) continue;
      const pieces = cut(line, [['season', season], ['bag', bag], ['tags', String(h.tags_total)]]);
      if (pieces) return { slug, state: s.name, agency: st.manifest.agency, name: h.name, path: huntPath(slug, h.code), code: h.hunt_id, season, bag, tags: h.tags_total, pieces, page: src.page, title: rec.title, url: rec.url, line };
    }
  }
  return null;
}

// Each value must be in the line exactly once, in this order, the tag number last; anything less clear is not used.
function cut(line, marks) {
  const out = [];
  let at = 0;
  for (const [mark, text] of marks) {
    const i = mark === 'tags' ? (line.endsWith(` ${text}`) ? line.length - text.length : -1) : line.indexOf(text, at);
    if (i < at || (mark !== 'tags' && line.indexOf(text, i + 1) >= 0)) return null;
    if (i > at) out.push({ text: line.slice(at, i) });
    out.push({ text, mark });
    at = i + text.length;
  }
  return out;
}

export function tracedLineHtml(t = tracedLine()) {
  if (!t) return '';
  const N = { season: 1, bag: 2, tags: 3 };
  const badge = (k) => `<span class="tr-n" aria-hidden="true">${N[k]}</span>`;
  const row = (k, dt, dd) => `<div class="tr-${k}"><dt>${badge(k)}${dt}</dt><dd>${esc(dd)}</dd></div>`;
  return `<div class="trace">
<figure class="tr-doc"><figcaption><strong>What the agency printed</strong><span>${esc(t.title)}, page ${esc(t.page)}</span></figcaption>
<blockquote class="tr-line">${t.pieces.map((p) => (p.mark ? `<mark class="tr-${p.mark}">${esc(p.text)}${badge(p.mark)}</mark>` : esc(p.text))).join('')}</blockquote>
<a class="link-more" href="${esc(t.url)}" rel="noopener">Open the agency’s file</a></figure>
<span class="tr-arrow" aria-hidden="true"></span>
<div class="tr-card"><p class="tr-kicker">What HuntPlan shows</p><h3>${esc(t.state)} hunt ${esc(t.code)}</h3><p class="tr-name">${esc(t.name)}</p>
<dl>${row('season', 'Season', t.season)}${row('bag', 'Animal', t.bag)}${row('tags', 'Tags', fmt(t.tags))}</dl>
<a class="link-more" href="/${t.path}">Open this hunt</a></div>
</div>`;
}

/* ------------------------------------------------------- point systems -- */

const KIND_COLS = [['Preference points', 'Preference'], ['Bonus points', 'Bonus'], ['Weighted points', 'Weighted'], ['No points', 'No points']];

/** Which kinds of draw each state runs. rows: homeFacts().states; hrefOf(slug) → the state's page. '' without data. */
export function pointTable(rows, hrefOf) {
  const list = rows.filter((r) => r.kinds && r.kinds.length);
  if (!list.length) return '';
  const has = (r, word) => r.kinds.find((k) => k === word || k.startsWith(`${word} (`)) || null;
  const known = (k) => KIND_COLS.some(([w]) => k === w || k.startsWith(`${w} (`));
  const others = list.flatMap((r) => r.kinds.filter((k) => !known(k)).map((k) => `${r.name} also runs: ${k.toLowerCase()}.`));
  const order = (r) => KIND_COLS.map(([w]) => (has(r, w) ? '0' : '1')).join('');
  const sorted = [...list].sort((a, b) => order(a).localeCompare(order(b)) || a.name.localeCompare(b.name));
  const cell = (r, [word], i) => {
    const k = has(r, word);
    if (!k) return '<td><span class="visually-hidden">No</span></td>';
    const extra = /\((.+)\)$/.exec(k);
    return `<td><span class="pt-dot pt-${i}" aria-hidden="true"></span><span class="${extra ? 'pt-word' : 'visually-hidden'}">${extra ? esc(extra[1]) : 'Yes'}</span></td>`;
  };
  return `<figure class="chart"><figcaption><h3 class="chart-title">How each state draws</h3><p class="chart-sub">A state with two marks runs more than one kind of draw</p></figcaption>
<table class="pt"><caption class="visually-hidden">Kinds of draw in each state</caption><thead><tr><th scope="col">State</th>${KIND_COLS.map(([, h]) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${sorted
    .map((r) => `<tr><th scope="row"><a href="${esc(hrefOf(r.slug))}">${esc(r.name)}</a></th>${KIND_COLS.map((c, i) => cell(r, c, i)).join('')}</tr>`)
    .join('')}</tbody></table>${others.length ? `<p class="chart-note">${esc(others.join(' '))}</p>` : ''}</figure>`;
}

/* ------------------------------------------------------- featured tour -- */

/**
 * One of the app's own unit tours, played on the page: the part about the land, which holds no draw figure.
 * { title, href, part, parts, poster } or null when the unit, the part or its page is missing.
 */
export function featuredTour(slug = 'oregon', key = 'elk:54') {
  const ctx = stateCtx(slug);
  const all = ctx ? [...ctx.videos.values()] : [];
  const v = [ctx && ctx.videos.get(key), ...all].find((x) => x && x.posterUrl && ctx.videoHome.get(x.key) && x.parts.some((p) => p.title === 'The Land' && p.url));
  if (!v) return null;
  return { title: v.title, href: `/${ctx.videoHome.get(v.key).path}#video`, part: v.parts.find((p) => p.title === 'The Land'), parts: v.parts, poster: v.posterUrl };
}

export function featuredTourHtml(t = featuredTour()) {
  if (!t) return '';
  return `<figure class="home-tour"><video controls preload="none" playsinline width="1280" height="720" poster="${esc(t.poster)}" src="${esc(t.part.url)}" aria-label="${esc(`${t.title}: ${t.part.title}`)}"></video>
<figcaption><strong>${esc(t.title)}</strong> · ${esc(t.part.title)}${mmss(t.part.seconds) ? ` · ${esc(mmss(t.part.seconds))}` : ''}<br><a href="${esc(t.href)}">Watch all ${t.parts.length} parts on the unit’s page</a></figcaption></figure>`;
}

/** The western states as one picture, each a link: /maps/. hrefOf(slug) is where a state goes. */
export function westPicture(hrefOf, slugs) {
  const names = new Map(LIVE_STATES.map((s) => [s.slug, s]));
  const states = Object.keys(SHAPES).filter((slug) => slugs.includes(slug) && names.has(slug)).map((slug) => {
    const { at: [x, y], d } = SHAPES[slug];
    const s = names.get(slug);
    return `<a href="${esc(hrefOf(slug))}" aria-label="${esc(`${s.abbr}, ${s.name} unit map`)}">${slug === 'alaska' ? '<rect class="wp-hit" x="0" y="566" width="280" height="84"/>' : ''}<path d="${d}"/><text x="${x}" y="${y + 8}"${slug === 'alaska' ? ' class="wp-ak"' : ''}>${esc(s.abbr)}</text></a>`;
  }).join('');
  return `<figure class="west-pic"><figcaption>Tap a state to open its unit map.</figcaption><svg viewBox="0 0 600 650" role="group" aria-label="Map of the western states">${states}</svg></figure>`;
}
