// The pictures on /start/: the 20-year plan at a glance, what each of those years costs, and what a points plan costs by
// the year it is drawn. Every figure comes from the plan itself (start-years.js, start-core.js). No DOM: strings only, and
// each picture's figures are also printed as text in the rows below it.
import { esc } from './lib.js';
import { chartCard, columns } from './charts.js';
import { dollars } from './costs.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const WAYS = [['points', 'Hunt with your points'], ['random', 'Random draw'], ['open', 'Hunt, no drawing']];

/** A year's price in two parts: the hunt with the licenses it needs, and what the points for later hunts add to it. */
export function yearParts(y) {
  const hunt = y.hunt && isNum(y.hunt.total) ? Math.min(y.hunt.total, y.cost) : 0;
  return { hunt, points: Math.max(0, Math.round((y.cost - hunt) * 100) / 100) };
}

/** One line for each state and animal in the plan: { slug, group, buy: [t], hunts: [{ t, way, label }] }, by first year. */
export function planLines(rows) {
  const by = new Map();
  const at = (slug, group) => { const k = `${slug}|${group}`; if (!by.has(k)) by.set(k, { slug, group, buy: [], hunts: [] }); return by.get(k); };
  for (const y of rows) {
    for (const p of y.build) { const line = at(p.slug, p.group); if (!line.buy.includes(y.t)) line.buy.push(y.t); }
    if (y.hunt) at(y.hunt.F.slug, y.hunt.F.group).hunts.push({ t: y.t, way: y.hunt.way, label: y.hunt.F.no || y.hunt.F.name, points: y.points });
  }
  const first = (l) => Math.min(...l.buy, ...l.hunts.map((h) => h.t));
  return [...by.values()].sort((a, b) => (b.buy.length > 0) - (a.buy.length > 0) || first(a) - first(b));
}

const runs = (years) => years.reduce((out, t) => { const last = out[out.length - 1]; if (last && last[1] === t - 1) last[1] = t; else out.push([t, t]); return out; }, []);

/** The plan at a glance. `first` is the calendar year of t = 0; a mark is a link to its year in the list (#yr-2031). */
export function glanceChart(rows, { first, nameOf, level = 'h4' }) {
  const lines = planLines(rows);
  if (!lines.length) return '';
  const n = rows.length;
  const used = new Set(lines.flatMap((l) => l.hunts.map((h) => h.way)));
  const key = [...(lines.some((l) => l.buy.length) ? ['<li><span class="gl-key gl-buy" aria-hidden="true"></span>Buying points</li>'] : []),
    ...WAYS.filter(([w]) => used.has(w)).map(([w, words]) => `<li><span class="gl-key gl-${w}" aria-hidden="true"></span>${words}</li>`)];
  const row = (l) => {
    const name = `${nameOf(l.slug)} ${l.group}`;
    return `<li><span class="gl-name"><b>${esc(nameOf(l.slug))}</b> ${esc(l.group)}</span><span class="gl-track" style="--n:${n}">${
      runs(l.buy).map(([a, b]) => `<i class="gl-buy" style="grid-column:${a + 1}/${b + 2}" data-tip="${esc(`${name}: buy points ${a === b ? `in ${first + a}` : `${first + a} to ${first + b}`}`)}"></i>`).join('')}${
      l.hunts.map((h) => `<a class="gl-hunt gl-${h.way}" style="grid-column:${h.t + 1}" href="#yr-${first + h.t}" data-tip="${esc(`${first + h.t}: ${name}, ${h.label}${isNum(h.points) ? `, with ${h.points} point${h.points === 1 ? '' : 's'}` : ''}`)}"><span class="visually-hidden">${esc(`${first + h.t}: hunt ${name}, ${h.label}`)}</span></a>`).join('')}</span></li>`;
  };
  const ticks = rows.map((y) => y.t).filter((t) => t === 0 || t === n - 1 || (t % 5 === 0 && t < n - 2));
  return chartCard({
    title: `Your ${n} years at a glance`, sub: 'Each line is one state and animal. A mark is a year you hunt it. Press a mark to see that hunt.', level, cls: 'gl-card',
    body: `<ul class="ch-legend">${key.join('')}</ul><div class="gl"><span class="gl-axis gl-track" style="--n:${n}" aria-hidden="true">${ticks.map((t) => `<small style="grid-column:${t + 1}">${first + t}</small>`).join('')}</span><ul class="gl-lines">${lines.map(row).join('')}</ul></div>`,
  });
}

/** What each year costs, the hunt and the points apart, with the yearly budget as a line. */
export function yearCostChart(rows, { first, budget = null, level = 'h4' }) {
  const top = Math.max(...rows.map((y) => y.cost), budget || 0);
  if (!top) return '';
  const parts = rows.map((y) => ({ y, ...yearParts(y) }));
  const h = (v) => Math.round((v / top) * 10000) / 100;
  const best = rows.reduce((a, b) => (b.cost > a.cost ? b : a));
  const n = rows.length;
  return chartCard({
    title: 'What each year costs', level, cls: 'yc-card',
    sub: `The most is ${dollars(best.cost)} in ${first + best.t}.${budget ? ` The line is your ${dollars(budget)} a year.` : ''}`,
    body: `<ul class="ch-legend"><li><span class="ch-key yc-hunt"></span>The hunt: license, application and tag</li>${parts.some((p) => p.points) ? '<li><span class="ch-key yc-points"></span>Points for later hunts</li>' : ''}</ul>
<div class="yc"${budget ? ` style="--line:${h(budget) / 100}"` : ''}><ul class="yc-cols" style="--n:${n}">${parts.map(({ y, hunt, points }) => `<li data-tip="${esc(`${first + y.t}: ${dollars(y.cost)}${points && hunt ? ` (${dollars(hunt)} hunt, ${dollars(points)} points)` : ''}`)}"><span class="yc-col">${points ? `<i class="yc-points" style="height:${h(points)}%"></i>` : ''}${hunt ? `<i class="yc-hunt" style="height:${h(hunt)}%"></i>` : ''}</span><small${y.t === 0 || y.t === n - 1 || (y.t % 5 === 0 && y.t < n - 2) ? '' : ' class="visually-hidden"'}>${first + y.t}</small><span class="visually-hidden">${esc(dollars(y.cost))}</span></li>`).join('')}</ul>${budget ? '<i class="yc-budget" aria-hidden="true"></i>' : ''}</div>`,
  });
}

/** The whole price of a points plan by the year it is drawn. items: [[year, total | null]]. '' when no total is known. */
export const drawYearChart = (items) => {
  const body = columns(items.map(([y, total]) => ({ label: `Year ${y}`, value: total, tip: `Draw in year ${y}: ${total === null ? 'not known' : dollars(total)} in all` })), { format: (v) => dollars(Math.round(v)), cls: 'st-draw-cols' });
  return body && `<div class="chart st-draw"><p class="chart-title">What it costs in all, by the year you draw</p>${body}</div>`;
};
