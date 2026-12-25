// The Hunt Finder's live charts and the drawings on Compare: strings in, strings out, plus drawCharts() which puts a
// new drawing in place and lets each bar move from its old size. The frame, months and tag bins come from charts.js.
// Rules (docs/CHARTS.md): free figures only, a missing figure is counted in the note and never drawn as zero, tag
// figures are never added together, and every figure is real text.
import { HUNT_YEAR, MONTHS, MONTH_NAMES, TAG_BINS, chartCard, tagBinLabel, tagBins } from './charts.js';

const escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => escMap[c]);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const fmt = (n) => n.toLocaleString('en-US');
const hunts = (n) => `${fmt(n)} ${n === 1 ? 'hunt' : 'hunts'}`;
const r2 = (n) => Math.round(n * 100) / 100;

/* --------------------------------------------------- bars you can press -- */

/** Columns that are toggle buttons. items: [{ key, tick, name, value, on }]; `name` is the full label read aloud with the exact count (the cap over a column is short: 2.8k). */
function pressColumns(act, items) {
  const top = Math.max(...items.map((x) => x.value)) || 1;
  const picked = items.some((x) => x.on);
  return `<ul class="ch-cols hf-press${picked ? ' has-on' : ''}" style="--n:${items.length}">${items
    .map((x) => `<li class="${x.on ? 'is-on' : ''}" data-tip="${esc(`${x.name}: ${hunts(x.value)}`)}"><button type="button" data-act="${act}" data-key="${esc(x.key)}" aria-pressed="${!!x.on}"><span class="visually-hidden">${esc(`${x.name}, ${hunts(x.value)}`)}</span><span class="ch-col" aria-hidden="true"><span class="ch-cap">${x.value >= 1000 ? `${(x.value / 1000).toFixed(x.value >= 9950 ? 0 : 1)}k` : x.value}</span><span class="ch-fill" style="height:${r2((x.value / top) * 100)}%"></span></span><span class="ch-tick" aria-hidden="true">${esc(x.tick)}</span></button></li>`)
    .join('')}</ul>`;
}

/** Ranked bars that are toggle buttons. items: [{ key, name, value, on }]. */
function pressBars(act, items) {
  const top = Math.max(...items.map((x) => x.value)) || 1;
  const picked = items.some((x) => x.on);
  return `<ul class="ch-bars hf-press${picked ? ' has-on' : ''}">${items
    .map((x) => `<li class="${x.on ? 'is-on' : ''}" data-tip="${esc(`${x.name}: ${hunts(x.value)}`)}"><button type="button" data-act="${act}" data-key="${esc(x.key)}" aria-pressed="${!!x.on}"><span class="ch-name">${esc(x.name)}</span><span class="ch-track"><span class="ch-bar" style="width:${r2((x.value / top) * 100)}%"></span><span class="ch-val">${fmt(x.value)}<span class="visually-hidden"> ${x.value === 1 ? 'hunt' : 'hunts'}</span></span></span></button></li>`)
    .join('')}</ul>`;
}

/** "When can I hunt?" t = finder-core monthTally(); picked = month numbers. */
export function monthsCard(t, picked) {
  const best = Math.max(...t.counts);
  const m = t.counts.indexOf(best);
  return chartCard({
    title: 'When can I hunt?',
    sub: best ? `${MONTH_NAMES[m]} has the most: ${hunts(best)}. Tap months to filter.` : 'No season dates to draw for these filters.',
    body: pressColumns('month', HUNT_YEAR.map((n) => ({ key: n, tick: MONTHS[n - 1], name: MONTH_NAMES[n - 1], value: t.counts[n - 1], on: picked.includes(n) }))),
    note: `A hunt open in two months counts in both.${t.missing ? ` ${hunts(t.missing)} with no season dates ${t.missing === 1 ? 'is' : 'are'} left out.` : ''}`,
    cls: 'hf-c-months',
  });
}

// A zero-width space after the dash lets a long range break onto two lines.
const TICKS = ['0–5', ...TAG_BINS.slice(1, -1).map(tagBinLabel), '501+'].map((t) => t.replace('–', '–\u200b'));
/** The tag filter a column sets: { minTags, maxTags } as form values. */
export function tagRange(i) {
  const [a, b] = TAG_BINS[i];
  return { minTags: a === 0 ? '' : String(a), maxTags: b === Infinity ? '' : String(b) };
}
const inRange = (i, min, max) => {
  if (min === '' && max === '') return false;
  const [a, b] = TAG_BINS[i];
  return b >= Number(min || 0) && a <= (max === '' ? Infinity : Number(max));
};

/** "How many tags does a hunt have?" t = finder-core tagFigures(); min / max = the tag filters as form values. */
export function tagsCard(t, min, max) {
  const n = t.values.length;
  const mid = n ? t.values[Math.floor((n - 1) / 2)] : null;
  const bins = tagBins(t.values);
  return chartCard({
    title: 'How many tags per hunt?',
    sub: n > 1 ? `The middle hunt has ${fmt(mid)} ${mid === 1 ? 'tag' : 'tags'}. Tap a column to filter.` : n ? `One hunt prints a tag number: ${fmt(mid)}.` : 'None of these hunts prints one tag number.',
    body: pressColumns('tags', bins.map((v, i) => ({ key: i, tick: TICKS[i], name: `${tagBinLabel(TAG_BINS[i])} tags`, value: v, on: inRange(i, min, max) }))),
    note: `Columns count hunts, not tags.${t.missing ? ` ${hunts(t.missing)} without one published number ${t.missing === 1 ? 'is' : 'are'} left out.` : ''}`,
    cls: 'hf-c-tags',
  });
}

/**
 * "Which species?" and "Which state?" in one card with a switch. species / states: [{ key, name, value }] most first.
 * `states` empty = one state searched, no switch.
 */
export function splitCard({ species, states, by, all, pickedSpecies, top = 7 }) {
  const showStates = states.length > 1 && by === 'state';
  let items = (showStates ? states : species).map((x) => ({ ...x, on: !showStates && x.key === pickedSpecies }));
  const total = items.length;
  if (!all && total > top + 1) {
    const head = items.slice(0, top);
    const on = items.slice(top).find((x) => x.on);
    items = on ? [...head.slice(0, top - 1), on] : head;
  }
  const tab = (k, label) => `<button type="button" data-act="by" data-key="${k}" aria-pressed="${(k === 'state') === showStates}">${label}</button>`;
  return chartCard({
    title: showStates ? 'Which state?' : 'Which species?',
    sub: showStates ? 'Hunts that match your filters. Tap a state to search only it.' : 'Tap a species to filter.',
    body: `${states.length > 1 ? `<div class="hf-switch" role="group" aria-label="Count hunts by">${tab('species', 'Species')}${tab('state', 'State')}</div>` : ''}${items.length ? pressBars(showStates ? 'state' : 'species', items) : '<p class="chart-note">No hunts match.</p>'}${total > top + 1 ? `<button type="button" class="hp-link-btn" data-act="all" data-key="all">${all ? 'Show fewer' : `Show all ${total}`}</button>` : ''}`,
    cls: 'hf-c-split',
  });
}

/**
 * Put `html` into `box`, moving each bar from its old size to the new one and keeping keyboard focus and scroll
 * where they were. Sizes are set in one step, so the figures are right at once and only the bars move.
 */
export function drawCharts(box, html) {
  const id = (b) => `${b.dataset.act}|${b.dataset.key}`;
  const size = (b) => b.querySelector('.ch-fill, .ch-bar');
  const old = new Map([...box.querySelectorAll('.hf-press button')].map((b) => [id(b), size(b).style.cssText]));
  const focus = box.contains(document.activeElement) && document.activeElement.dataset.act ? id(document.activeElement) : '';
  const left = box.scrollLeft;
  box.innerHTML = html;
  if (left) box.scrollLeft = left;
  const moves = [];
  for (const b of box.querySelectorAll('[data-act]')) {
    if (focus && id(b) === focus) b.focus({ preventScroll: true });
    const bar = size(b);
    const was = bar && old.get(id(b));
    if (was && was !== bar.style.cssText) {
      moves.push([bar, bar.style.cssText]);
      bar.style.cssText = was;
    }
  }
  if (moves.length) requestAnimationFrame(() => requestAnimationFrame(() => moves.forEach(([bar, css]) => { bar.style.cssText = css; })));
}

/* ---------------------------------------------------------- season strips -- */

const DAY = 86400000;
/** Where a day falls in a July-to-June year, 0 to 364 (Feb 29 reads as Feb 28), as charts.js seasonStrip draws it. */
export function yearDay(day) {
  const d = new Date(day * DAY);
  const m = d.getUTCMonth();
  const dom = m === 1 ? Math.min(d.getUTCDate(), 28) : d.getUTCDate();
  return ((Date.UTC(2025, m, dom) - Date.UTC(2025, 0, 1)) / DAY - 181 + 365) % 365;
}
export function dayWords(r) {
  const one = (day) => { const d = new Date(day * DAY); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  return r.start === r.end ? one(r.start) : `${one(r.start)} – ${one(r.end)}`;
}
/** A hunt's seasons on one July-to-June line (decoration beside the printed dates). '' without dates. */
export function strip(ranges) {
  if (!ranges || !ranges.length) return '';
  const seen = new Set();
  const bars = [];
  for (const r of ranges) {
    if (r.end < r.start) continue;
    const a = yearDay(r.start);
    const b = yearDay(r.end);
    for (const [x, y] of r.end - r.start >= 364 ? [[0, 364]] : b >= a ? [[a, b]] : [[a, 364], [0, b]]) {
      const css = `left:${r2((x / 365) * 100)}%;width:${r2(((y - x + 1) / 365) * 100)}%`;
      if (!seen.has(css)) { seen.add(css); bars.push(`<i style="${css}"></i>`); }
    }
  }
  return bars.length ? `<span class="hf-strip" aria-hidden="true">${bars.join('')}</span>` : '';
}
export const stripAxis = (short = false) => `<span class="hf-axis" aria-hidden="true">${HUNT_YEAR.map((m) => `<span>${short ? MONTHS[m - 1][0] : MONTHS[m - 1]}</span>`).join('')}</span>`;

/* -------------------------------------------------------------- compare -- */

const badge = (i) => `<span class="cmp-key cmp-k${i}" aria-hidden="true">${'ABCD'[i]}</span>`;
export { badge as compareBadge };

/** Every hunt's seasons on one calendar. list: [{ name, ranges, none }] in the order picked; `none` = words when undated. */
export function compareSeasons(list, note = '') {
  if (!list.some((x) => x.ranges.length)) return '';
  return chartCard({
    title: 'Seasons on one calendar',
    cls: 'chart-wide cmp-seasons',
    body: `<ul class="cmp-rows">${list.map((x, i) => `<li class="cmp-k${i}"><span class="cmp-row-name">${badge(i)}${esc(x.name)}</span><span class="cmp-row-val">${x.ranges.length ? esc([...new Set(x.ranges.map(dayWords))].slice(0, 4).join(', ')) + (new Set(x.ranges.map(dayWords)).size > 4 ? ', and more' : '') : `<span class="hp-locked-cell">${esc(x.none)}</span>`}</span>${strip(x.ranges) || '<span class="hf-strip" aria-hidden="true"></span>'}</li>`).join('')}</ul>${stripAxis()}`,
    note,
  });
}

/**
 * One measure for every hunt, on one scale. list: [{ name, value, text }]; a hunt with no number shows `text` and no
 * bar. '' when fewer than `least` hunts have a number (one bar compares nothing).
 */
export function compareBars(title, sub, list, { format = fmt, max = null, note = '', least = 2 } = {}) {
  const nums = list.map((x) => x.value).filter(isNum);
  if (nums.length < Math.min(least, list.length)) return '';
  const top = max || Math.max(...nums) || 1;
  return chartCard({
    title,
    sub,
    body: `<ul class="cmp-rows">${list.map((x, i) => `<li class="cmp-k${i}"><span class="cmp-row-name">${badge(i)}${esc(x.name)}</span><span class="cmp-row-val">${isNum(x.value) ? `<strong>${esc(format(x.value))}</strong>` : `<span class="hp-locked-cell">${esc(x.text)}</span>`}</span><span class="cmp-bar" aria-hidden="true">${isNum(x.value) ? `<i style="width:${r2((x.value / top) * 100)}%"></i>` : ''}</span></li>`).join('')}</ul>`,
    note,
  });
}

