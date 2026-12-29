// Chart markup shared by the static build (src/chart-data.mjs), the western hunt-page Function
// (src/western-hunt-render.mjs) and the Pro panels in the browser (hunt-detail.js, western-hunt.js).
// Pure string builders: no DOM, no imports. Styles: /charts.css. Tooltips: /js/charts-ui.js.
//
// Rules every chart here follows (docs/CHARTS.md):
//   - it draws figures the page already has the right to show; it never estimates, fills or smooths one;
//   - a missing figure is left out and the caption says how many are missing, never drawn as zero;
//   - the numbers are real text in the markup (list items, table cells), so a chart reads without color or a mouse.

const escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => escMap[c]);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const fmt = (n) => n.toLocaleString('en-US');
const r2 = (n) => Math.round(n * 100) / 100;

export const CHART_ASSETS = '<link rel="stylesheet" href="/charts.css">\n<script type="module" src="/js/charts-ui.js"></script>';

/** The card around a chart: title, optional subtitle, the chart, optional note (HTML). */
export function chartCard({ title, sub = '', body, note = '', cls = '', level = 'h3', id = '' }) {
  if (!body) return '';
  return `<figure class="chart${cls ? ` ${cls}` : ''}"${id ? ` id="${esc(id)}"` : ''}><figcaption><${level} class="chart-title">${esc(title)}</${level}>${sub ? `<p class="chart-sub">${esc(sub)}</p>` : ''}</figcaption>${body}${/ch-heat/.test(body) ? '<p class="chart-note ch-tapnote">Tap a square for its number.</p>' : ''}${note ? `<p class="chart-note">${note}</p>` : ''}</figure>`;
}

/** Ranked horizontal bars. items: [{ label, value, href?, tip? }] in the order to show. */
export function barList(items, { format = fmt, max = null } = {}) {
  const rows = items.filter((x) => isNum(x.value));
  if (!rows.length) return '';
  const top = max || Math.max(...rows.map((x) => x.value)) || 1;
  return `<ul class="ch-bars">${rows
    .map((x) => {
      const name = x.href ? `<a href="${esc(x.href)}">${esc(x.label)}</a>` : esc(x.label);
      return `<li data-tip="${esc(x.tip || `${x.label}: ${format(x.value)}`)}"><span class="ch-name">${name}</span><span class="ch-track"><span class="ch-bar" style="width:${r2((x.value / top) * 100)}%"></span><span class="ch-val">${esc(format(x.value))}</span></span></li>`;
    })
    .join('')}</ul>`;
}

/**
 * Columns. items: [{ label, value, show?, on?, tip?, href?, attrs? }]. `show` false keeps the value for screen
 * readers and the tooltip only; `on` marks the column the chart is about; `tick` false hides the axis label.
 */
export function columns(items, { format = fmt, cls = '', max = null } = {}) {
  if (!items.some((x) => isNum(x.value))) return '';
  const top = max || Math.max(...items.map((x) => (isNum(x.value) ? x.value : 0))) || 1;
  return `<ul class="ch-cols${cls ? ` ${cls}` : ''}" style="--n:${items.length}">${items
    .map((x) => {
      const v = isNum(x.value) ? format(x.value) : 'Not published';
      const tip = x.tip || `${x.label}: ${v}`;
      const label = `<span class="ch-tick${x.tick === false ? ' visually-hidden' : ''}">${esc(x.label)}</span>`;
      const val = `<span class="${x.show === false ? 'visually-hidden' : 'ch-cap'}">${esc(v)}</span>`;
      const inner = `${label}<span class="ch-col">${val}<span class="ch-fill" style="height:${isNum(x.value) ? r2((x.value / top) * 100) : 0}%"></span></span>`;
      return `<li class="${x.on ? 'is-on' : ''}" data-tip="${esc(tip)}"${x.attrs || ''}>${inner}</li>`;
    })
    .join('')}</ul>`;
}

/** One whole split into parts. parts: [{ label, value (percent), cls, printed? }]. The legend carries every figure. */
export function splitBar(parts, { label }) {
  const p = parts.filter((x) => isNum(x.value) && x.value > 0);
  if (!p.length) return '';
  const text = (x) => x.printed || `${r2(x.value)}%`;
  return `<div class="ch-split" aria-hidden="true">${p.map((x) => `<span class="${esc(x.cls)}" style="width:${r2(Math.min(x.value, 100))}%" data-tip="${esc(`${x.label}: ${text(x)}`)}"></span>`).join('')}</div>
<ul class="ch-legend" aria-label="${esc(label)}">${p.map((x) => `<li><span class="ch-key ${esc(x.cls)}"></span>${esc(x.label)} <strong>${esc(text(x))}</strong></li>`).join('')}</ul>`;
}

/** Shade 0 to 5: none, then under 5%, 20%, 45% and 75% of the largest value, then the rest. */
export const heatStep = (v, max) => (!v ? 0 : 1 + [0.05, 0.2, 0.45, 0.75].filter((c) => v / max >= c).length);

/**
 * A heat table. rows: [{ label, href?, values: number[] }]; cols: string[]. Each row is shaded against its own
 * largest value when `perRow` (rows of very different size), else against the largest value of the table.
 */
export function heatTable(rows, cols, { corner = '', caption, perRow = false, unit = 'hunts', colNames = cols } = {}) {
  const list = rows.filter((r) => r.values.some((v) => v > 0));
  if (!list.length) return '';
  const all = Math.max(...list.flatMap((r) => r.values));
  return `<div class="ch-heat-wrap"><table class="ch-heat${cols.every((c) => c.length === 3) ? ' ch-heat-m' : ''}"><caption class="visually-hidden">${esc(caption)}</caption><thead><tr><th scope="col">${corner ? esc(corner) : '<span class="visually-hidden">Row</span>'}</th>${cols.map((c, i) => `<th scope="col"><abbr title="${esc(colNames[i])}">${esc(c.slice(0, 1))}<span class="ch-rest">${esc(c.slice(1))}</span></abbr></th>`).join('')}</tr></thead><tbody>${list
    .map((r) => {
      const top = perRow ? Math.max(...r.values) : all;
      return `<tr><th scope="row">${r.href ? `<a href="${esc(r.href)}">${esc(r.label)}</a>` : esc(r.label)}</th>${r.values
        .map((v, i) => `<td class="q${heatStep(v, top)}" data-tip="${esc(`${r.label}, ${colNames[i]}: ${fmt(v)} ${v === 1 ? unit.replace(/s$/, '') : unit}`)}"><span>${fmt(v)}</span></td>`)
        .join('')}</tr>`;
    })
    .join('')}</tbody></table></div>`;
}

export const heatKey = (low, high) => `<span class="ch-ramp" aria-hidden="true">${esc(low)} <i class="q1"></i><i class="q2"></i><i class="q3"></i><i class="q4"></i><i class="q5"></i> ${esc(high)}</span>`;

/* ----------------------------------------------------- the hunting year -- */

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Calendar months in hunting-year order, July to June, so a fall and winter season stays in one piece. */
export const HUNT_YEAR = [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6];

const DAY = 86400000;
// Day of the hunting year (0 = July 1) in a 365-day year; Feb 29 counts as Feb 28.
function huntDay(day) {
  const d = new Date(day * DAY);
  const m = d.getUTCMonth();
  const dom = m === 1 ? Math.min(d.getUTCDate(), 28) : d.getUTCDate();
  const doy = Date.UTC(2025, m, dom) / DAY - Date.UTC(2025, 0, 1) / DAY;
  return (doy - 181 + 365) % 365;
}
const dayText = (day) => {
  const d = new Date(day * DAY);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

/**
 * A hunt's seasons on a July-to-June strip. ranges: [{ start, end }] in days since 1970 (finder-core.js). The year is
 * never printed: some agencies print day and month only. '' when no season has both dates.
 */
export function seasonStrip(ranges, { max = 8 } = {}) {
  const seen = new Set();
  const list = (ranges || [])
    .filter((r) => r && isNum(r.start) && isNum(r.end) && r.end >= r.start)
    .filter((r) => !seen.has(`${r.start}|${r.end}`) && seen.add(`${r.start}|${r.end}`))
    .sort((a, b) => huntDay(a.start) - huntDay(b.start) || a.end - b.end);
  if (!list.length) return '';
  const rows = list.slice(0, max).map((r) => {
    const label = r.start === r.end ? dayText(r.start) : `${dayText(r.start)} – ${dayText(r.end)}`;
    const a = huntDay(r.start);
    const b = huntDay(r.end);
    const pieces = r.end - r.start >= 364 ? [[0, 364]] : b >= a ? [[a, b]] : [[a, 364], [0, b]];
    return `<li data-tip="${esc(label)}"><span class="ss-label">${esc(label)}</span><span class="ss-track">${pieces.map(([x, y]) => `<span class="ss-bar" style="left:${r2((x / 365) * 100)}%;width:${r2(((y - x + 1) / 365) * 100)}%"></span>`).join('')}</span></li>`;
  });
  return `<div class="ch-season"><ul>${rows.join('')}</ul><div class="ss-axis" aria-hidden="true">${HUNT_YEAR.map((m) => `<span>${MONTHS[m - 1]}</span>`).join('')}</div></div>${list.length > max ? `<p class="chart-note">${list.length - max} more ${list.length - max === 1 ? 'season is' : 'seasons are'} listed on this page.</p>` : ''}`;
}

/* ---------------------------------------------------------- tag counts -- */

export const TAG_BINS = [[0, 5], [6, 10], [11, 25], [26, 50], [51, 100], [101, 250], [251, 500], [501, Infinity]];
export const tagBinLabel = ([a, b]) => (a === 0 ? '5 or fewer' : b === Infinity ? 'Over 500' : `${a}–${b}`);
export const tagBinOf = (n) => (isNum(n) && n >= 0 ? TAG_BINS.findIndex(([, b]) => n <= b) : -1);
/** Hunts per tag bin from a list of whole-hunt tag figures (anything not a number is left out). */
export function tagBins(list) {
  const out = TAG_BINS.map(() => 0);
  for (const n of list) if (tagBinOf(n) >= 0) out[tagBinOf(n)]++;
  return out;
}
/** Tag-count columns; `mine` = this hunt's own tag figure, whose column is marked. */
export function tagColumns(bins, mine = null) {
  const at = tagBinOf(mine);
  return columns(
    bins.map((n, i) => ({
      label: tagBinLabel(TAG_BINS[i]),
      value: n,
      on: i === at,
      tip: `${tagBinLabel(TAG_BINS[i])} tags: ${fmt(n)} ${n === 1 ? 'hunt' : 'hunts'}${i === at ? ' (this hunt is here)' : ''}`,
    })),
    { cls: at >= 0 ? 'has-on' : '' }
  );
}
/** Fewest same-species hunts with a tag figure for a comparison to mean anything. */
export const TAG_COMPARE_MIN = 8;

/** "How this hunt's tags compare": this hunt's column among the state's hunts for the species. '' when it can't be said. */
export function tagCompare({ bins, tags, species, state }) {
  const n = (bins || []).reduce((a, b) => a + b, 0);
  if (n < TAG_COMPARE_MIN || tagBinOf(tags) < 0) return '';
  return chartCard({
    title: 'How this hunt’s tags compare',
    sub: `${state} ${species} hunts by number of tags. This hunt: ${fmt(tags)}.`,
    body: tagColumns(bins, tags),
    note: `Each column counts hunts, not tags: the ${fmt(n)} ${esc(state)} ${esc(species)} hunts with a published tag number.`,
  });
}

/* --------------------------------------------------------- Pro figures -- */

/** Odds by point level. rows: [{ points, pct, target? }]. '' under two levels with a figure. */
export function oddsColumns(rows) {
  const list = rows.filter((r) => isNum(r.points) && isNum(r.pct)).sort((a, b) => a.points - b.points);
  if (list.length < 2) return '';
  const p = (v) => `${v.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
  const every = list.length > 24 ? 5 : list.length > 12 ? 2 : 1;
  return columns(
    list.map((r, i) => ({ label: String(r.points), value: r.pct, on: !!r.target, show: !!r.target || list.length <= 6, tick: i % every === 0, tip: `${r.points} ${r.points === 1 ? 'point' : 'points'}: ${p(r.pct)}${r.target ? ' (target)' : ''}` })),
    { format: p, max: 100, cls: `ch-odds${list.some((r) => r.target) ? ' has-on' : ''}` }
  );
}

/**
 * Lines by year on one axis starting at zero. series: [{ name, cls, points: [{ year, value }] }]; a year with no
 * figure breaks the line. '' unless some series has two figures.
 */
export function yearLines(series, { format = fmt, max = null, label }) {
  const list = series.map((s) => ({ ...s, points: s.points.filter((p) => isNum(p.year) && isNum(p.value)).sort((a, b) => a.year - b.year) })).filter((s) => s.points.length);
  if (!list.some((s) => s.points.length > 1)) return '';
  const years = [...new Set(list.flatMap((s) => s.points.map((p) => p.year)))].sort((a, b) => a - b);
  const y0 = years[0];
  const y1 = years[years.length - 1];
  const top = max || niceTop(Math.max(...list.flatMap((s) => s.points.map((p) => p.value))));
  const W = 640, H = 230, L = 52, R = 18, T = 14, B = 30;
  const X = (y) => r2(L + ((y - y0) / (y1 - y0)) * (W - L - R));
  const Y = (v) => r2(T + (1 - v / top) * (H - T - B));
  const grid = [0, 0.5, 1].map((f) => `<line class="yl-grid" x1="${L}" x2="${W - R}" y1="${Y(top * f)}" y2="${Y(top * f)}"/><text class="yl-text" x="${L - 8}" y="${Y(top * f) + 4}" text-anchor="end">${esc(format(top * f))}</text>`).join('');
  const ticks = years.map((y) => `<text class="yl-text" x="${X(y)}" y="${H - 8}" text-anchor="middle">${y}</text>`).join('');
  const marks = list
    .map((s) => {
      let d = '';
      s.points.forEach((p, i) => (d += `${i && s.points[i - 1].year === p.year - 1 ? 'L' : 'M'}${X(p.year)} ${Y(p.value)}`));
      return `<path class="yl-line ${esc(s.cls)}" d="${d}"/>${s.points.map((p) => `<g data-tip="${esc(`${s.name}, ${p.year}: ${format(p.value)}`)}"><circle class="yl-hit" cx="${X(p.year)}" cy="${Y(p.value)}" r="14"/><circle class="yl-dot ${esc(s.cls)}" cx="${X(p.year)}" cy="${Y(p.value)}" r="5"/></g>`).join('')}`;
    })
    .join('');
  return `<ul class="ch-legend">${list.map((s) => `<li><span class="ch-key ${esc(s.cls)}"></span>${esc(s.name)}</li>`).join('')}</ul><svg class="ch-lines" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}${ticks}${marks}</svg>`;
}

/** The next round number (1, 2, 4, 5 or 10 times a power of ten, always even to halve) at or above v. */
export function niceTop(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const top = [1, 2, 4, 6, 8, 10].map((k) => k * p).find((k) => k >= v);
  return Math.max(2, top);
}
