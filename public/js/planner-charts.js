// Pictures for the planners (/plan/ in western-plan.js, /five-year-plan/ in planner.js) and their static pages
// (src/charts-planner.mjs). Pure string builders: no DOM. Every figure is one the plan engine returned or the
// agency printed; nothing here works out a cost, a chance or a year. Styles: /plan.css and /charts.css.
import { chartCard, columns, MONTHS } from './charts.js';

const escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => escMap[c]);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r2 = (n) => Math.round(n * 100) / 100;
const uniq = (list) => [...new Set(list)];
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const PRO = '<span class="pill pill-pro">Pro</span>';

/** Runs of years in a row: [2027, 2028, 2030] → [[2027, 2028], [2030, 2030]]. */
export function yearRuns(years) {
  const out = [];
  for (const y of uniq(years).sort((a, b) => a - b)) {
    const run = out[out.length - 1];
    if (run && run[1] === y - 1) run[1] = y;
    else out.push([y, y]);
  }
  return out;
}
const runText = ([a, b]) => (a === b ? String(a) : `${a} to ${b}`);

/* --------------------------------------------------------- 20-year timeline -- */

export const SPAN = 20;

/**
 * One hunter's plan as rows of { st, name, group, locked, apply, otc, buy, reach, hard, later }, one row per state and
 * species group. states: [{ st, name, locked, groups }]; groupOf is the engine's speciesGroup. For a locked state only
 * the over-the-counter lines are read, whatever the engine returned.
 */
export function timelineRows(H, { py, states, groupOf }) {
  const short = H.short_term;
  const far = [...H.medium_term.lines, ...H.long_term.lines];
  const buys = H.long_term.point_purchases_by_year || [];
  const all = [...short.apply, ...short.over_the_counter, ...far, ...buys];
  const rows = [];
  for (const s of states) {
    const mine = (list, g) => list.filter((l) => l.state === s.st && groupOf(l.species) === g);
    const groups = uniq([...(s.groups || []), ...(s.locked ? short.over_the_counter : all).filter((l) => l.state === s.st).map((l) => groupOf(l.species))]);
    for (const g of groups) {
      const row = { st: s.st, name: s.name, group: g, locked: !!s.locked, otc: uniq(mine(short.over_the_counter, g).map(numberIn)), apply: [], buy: [], reach: [], hard: [], later: [] };
      if (!s.locked) {
        row.apply = uniq(mine(short.apply, g).map(numberIn));
        row.buy = uniq(mine(buys, g).map((l) => l.year).filter((y) => y < py + SPAN)).sort((a, b) => a - b);
        const at = new Map();
        for (const l of mine(far, g)) {
          if (!isNum(l.year_reached) || l.year_reached <= py) row.hard.push(numberIn(l));
          else if (l.year_reached >= py + SPAN) row.later.push(numberIn(l));
          else at.set(l.year_reached, uniq([...(at.get(l.year_reached) || []), numberIn(l)]));
        }
        row.reach = [...at.entries()].sort((a, b) => a[0] - b[0]).map(([year, hunts]) => ({ year, hunts }));
        row.hard = uniq(row.hard);
        row.later = uniq(row.later);
      }
      rows.push(row);
    }
  }
  return rows;
}

/** The agency's number for a plan line, or the hunt's name where none is printed (western-plan.js sets `shown`). */
const numberIn = (l) => l.shown || l.hunt_id;
function rowText(r, py) {
  const t = [];
  const now = [r.apply.length ? `apply for ${esc(r.apply.join(', '))}` : '', r.otc.length ? plural(r.otc.length, 'over-the-counter hunt') : ''].filter(Boolean);
  if (now.length) t.push(`<strong>${py}:</strong> ${now.join(', ')}`);
  if (r.buy.length) t.push(`<strong>Points:</strong> ${esc(yearRuns(r.buy).map(runText).join(', '))}`);
  if (r.reach.length) t.push(`<strong>Points reach:</strong> ${r.reach.map((x) => `${x.year} (${esc(x.hunts.join(', '))})`).join(', ')}`);
  if (r.later.length) t.push(`<strong>After ${py + SPAN - 1}:</strong> ${esc(r.later.join(', '))}`);
  if (r.hard.length) t.push(`<strong>Hard to draw, apply each year:</strong> ${esc(r.hard.join(', '))}`);
  if (!t.length) return r.locked ? 'No over-the-counter hunts in this plan.' : 'Nothing planned for your choices.';
  return t.join('<span aria-hidden="true"> · </span>');
}

const MARKS = [
  ['apply', 'Apply this year', (r) => r.apply.length],
  ['otc', 'Over the counter', (r) => r.otc.length],
  ['buy', 'Build points', (r) => r.buy.length],
  ['reach', 'Points reach a hunt', (r) => r.reach.length],
  ['hard', 'Hard to draw: apply each year', (r) => r.hard.length],
  ['lock', 'Pro', (r) => r.locked],
];

/** The timeline card. note: extra HTML for the caption (already escaped). '' with no rows. */
export function timelineChart(rows, { py, title = 'Your next 20 years, state by state', note = '', level = 'h4' }) {
  if (!rows.length) return '';
  const col = (y) => y - py + 1;
  const place = (a, b) => `grid-column:${col(a)}/${col(b) + 1}`;
  const track = (r) => `<span class="tl-track" aria-hidden="true"><i class="tl-band tl-now"></i><i class="tl-band tl-mid"></i><i class="tl-band tl-far"></i>${
    r.hard.length ? `<i class="tl-hard" data-tip="${esc(`Hard to draw, apply each year: ${r.hard.join(', ')}`)}"></i>` : ''}${
    yearRuns(r.buy).map((x) => `<i class="tl-buy" style="${place(x[0], x[1])}" data-tip="${esc(`Build ${r.group} points in ${r.name}: ${runText(x)}`)}"></i>`).join('')}${
    r.apply.length || r.otc.length ? `<span class="tl-start">${r.apply.length ? `<i class="tl-apply" data-tip="${esc(`${py}: apply for ${r.apply.join(', ')}`)}"></i>` : ''}${r.otc.length ? `<i class="tl-otc" data-tip="${esc(`${py}: over the counter, ${r.otc.join(', ')}`)}"></i>` : ''}</span>` : ''}${
    r.reach.map((x) => `<i class="tl-reach" style="${place(x.year, x.year)}" data-tip="${esc(`About ${x.year}: your points reach ${x.hunts.join(', ')}. Not a forecast.`)}"></i>`).join('')}${
    r.locked ? '<span class="tl-lock"><b>Pro</b></span>' : ''}</span>`;
  const byState = [];
  for (const r of rows) {
    const last = byState[byState.length - 1];
    if (last && last.st === r.st) last.rows.push(r);
    else byState.push({ st: r.st, name: r.name, rows: [r] });
  }
  const locked = rows.some((r) => r.locked);
  const body = `<ul class="ch-legend tl-legend">${MARKS.filter(([, , has]) => rows.some(has)).map(([k, words]) => `<li><span class="tl-key tl-${k}" aria-hidden="true"></span>${words}</li>`).join('')}</ul>
<div class="tl"><div class="tl-head" aria-hidden="true"><span class="tl-track"><span>This year</span><span>Years 2 to 5</span><span>Years 6 to 20</span>${[0, 4, 9, 14, 19].map((n) => `<small style="grid-column:${n + 1}">${py + n}</small>`).join('')}</span></div>
${byState.map((s) => `<div class="tl-state"><strong class="tl-name">${esc(s.name)}</strong><ul>${s.rows.map((r) => `<li><span class="tl-group">${esc(cap(r.group))}</span>${track(r)}<span class="tl-text">${rowText(r, py)}</span></li>`).join('')}</ul></div>`).join('\n')}</div>`;
  const notes = [note, locked ? `${PRO} covers what to apply for, points to buy and the year your points reach a hunt. <a href="/pricing/">See plans</a>` : ''].filter(Boolean);
  return chartCard({ title, sub: `${py} to ${py + SPAN - 1}. Hunt codes are under each line.`, body, note: notes.join(' '), cls: 'tl-card', level });
}

/* ------------------------------------------------------------------- costs -- */

/**
 * Two bars per row on one dollar scale. rows: [{ label, sub?, apply, applyWords, tag, tagWords }] with the engine's own
 * figures and words. A tag of $0 gets no bar (the agency's license may already include it).
 */
export function costBars(rows) {
  const list = rows.filter((r) => isNum(r.apply) || isNum(r.tag));
  if (!list.length) return '';
  const top = Math.max(...list.flatMap((r) => [r.apply || 0, r.tag || 0])) || 1;
  const bar = (cls, v, words, what, label) => (isNum(v) ? `<span class="pc-bar" data-tip="${esc(`${label}, ${what}: ${words}`)}"><i class="${cls}" style="width:${r2((v / top) * 100)}%"></i><span><b>${esc(words)}</b> <small>${what}</small></span></span>` : '');
  return `<ul class="pc-cost">${list.map((r) => `<li><span class="pc-name">${esc(r.label)}${r.sub ? ` <small>${esc(r.sub)}</small>` : ''}</span><span class="pc-bars">${bar('pc-apply', r.apply, r.applyWords, 'to apply', r.label)}${r.tag ? bar('pc-tag', r.tag, r.tagWords, 'tag', r.label) : ''}</span></li>`).join('')}</ul>`;
}

/** What this year costs by state, from the engine's cost.by_state. '' when the plan counts no fee. */
export function stateCostChart(cost, { py, nameOf, level = 'h4' }) {
  const by = Object.entries((cost && cost.by_state) || {});
  if (!by.length) return '';
  const rows = by.map(([st, x]) => ({ label: nameOf(st), apply: x.to_apply, applyWords: x.to_apply_words, tag: x.if_all_drawn, tagWords: x.if_all_drawn_words }))
    .sort((a, b) => b.apply - a.apply);
  return chartCard({
    title: `What ${py} costs, state by state`,
    body: `<ul class="pc-totals"><li><b>${esc(cost.to_apply_words)}</b> to apply this year</li><li><b>${esc(cost.if_all_drawn_words)}</b> more in tags if every one is drawn</li></ul>${costBars(rows)}`,
    note: `${esc(cost.computed_label)}${rows.some((r) => !r.tag) ? ' A state with no tag bar has no separate tag fee counted: the agency’s license may include it.' : ''}${cost.lines_without_cost ? ` ${plural(cost.lines_without_cost, 'line')} with no recorded cost ${cost.lines_without_cost === 1 ? 'is' : 'are'} left out.` : ''}`,
    level,
  });
}

/** Hunts that cost the same in one state share a bar. lines: engine lines with a known cost. */
export function huntCostRows(lines, { nameOf, resWords = {} }) {
  const seen = new Set();
  const by = new Map();
  for (const l of lines) {
    if (seen.has(l.record_id) || !l.cost || !l.cost.known) continue;
    seen.add(l.record_id);
    const a = l.cost.to_apply;
    const t = l.cost.if_drawn;
    const k = [l.state, l.species, l.residency, a.words, t.words].join('|');
    if (!by.has(k)) by.set(k, { label: `${nameOf(l.state)} ${l.species}`, res: resWords[l.residency] || '', agency: l.agency, hunts: [], apply: a.total, applyWords: a.words, tag: t.total, tagWords: t.words });
    by.get(k).hunts.push(numberIn(l));
  }
  return [...by.values()].map((r) => ({ ...r, sub: [r.res, r.hunts.length > 1 ? `${r.hunts.length} hunts` : r.hunts[0]].filter(Boolean).join(', ') }))
    .sort((a, b) => (a.apply || 0) - (b.apply || 0));
}

/** Cost of hunts that fit, for a plan whose draw picks are locked. label is the engine's costLabel(agencies). */
export function huntCostChart(lines, { nameOf, resWords, labelOf, level = 'h4' }) {
  const rows = huntCostRows(lines, { nameOf, resWords });
  if (!rows.length) return '';
  return chartCard({
    title: 'What hunts that fit you cost',
    sub: 'Over-the-counter hunts and other hunts that match your choices, lowest cost to apply first.',
    body: costBars(rows),
    note: `${esc(labelOf(uniq(rows.map((r) => r.agency))))} These are separate hunts, so their costs are not added together.${rows.some((r) => !r.tag) ? ' A line with no tag bar has no separate tag fee counted: the agency’s license may include it.' : ''}`,
    level,
  });
}

/** Point fees by plan year, from the engine's yearly_cost. A year whose fees are not all recorded says so. */
export function pointFeeChart(yearly, { py, level = 'h4' }) {
  const list = (yearly || []).filter((y) => y.year < py + SPAN);
  // This year's points are already in what this year costs.
  const known = list.filter((y) => y.year > py && (y.point_fees > 0 || !y.unknown_fees));
  if (known.length < 2) return '';
  const gaps = list.filter((y) => y.unknown_fees);
  const few = known.length <= 10;
  const words = new Map(known.map((y) => [y.point_fees, y.point_fees_words]));
  return chartCard({
    title: 'Point fees, year by year', sub: `From ${py + 1}. The points you buy in ${py} are in that year’s cost.`,
    body: columns(known.map((y, i) => ({ label: String(y.year), value: y.point_fees, show: few || i === 0 || i === known.length - 1, tick: few || i % 5 === 0, tip: `${y.year}: ${y.point_fees_words} in point fees (${y.states.join(', ')})` })), { format: (v) => words.get(v) ?? String(v), cls: 'pc-years' }),
    note: `${esc(known[0].computed_label)}${gaps.length ? ` Some fees are not recorded, so these years cost more than shown: ${gaps.map((y) => `${y.year} (${plural(y.unknown_fees, 'fee')})`).join(', ')}.` : ''}`,
    level,
  });
}

/* ------------------------------------------------------- application windows -- */

const DAY = 86400000;
const doy = (iso) => {
  const [, m, d] = iso.split('-').map(Number);
  return (Date.UTC(2025, m - 1, m === 2 ? Math.min(d, 28) : d) - Date.UTC(2025, 0, 1)) / DAY;
};
const dayText = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/**
 * Drawings of one state as windows: [{ open, close, next, names }]. next: the date is still ahead. Otherwise it is the
 * date the agency last printed. draws: the engine's nextDraw() results. Sales, raffles and auctions are left out.
 */
export function drawWindows(draws, today) {
  const by = new Map();
  for (const d of draws) {
    if (!d || !/draw|points only/.test(d.kind || '')) continue;
    const next = !!(d.apply_close && d.apply_close >= today);
    const close = d.apply_close || (d.last_published && d.last_published.apply_close) || null;
    if (!close) continue;
    const open = d.apply_close && d.apply_open && d.apply_open <= close ? d.apply_open : null;
    const k = `${open}|${close}`;
    if (!by.has(k)) by.set(k, { open, close, next, names: [] });
    by.get(k).names.push(d.name || d.draw_id);
  }
  return [...by.values()].map((w) => ({ ...w, names: uniq(w.names) })).sort((a, b) => Number(b.next) - Number(a.next) || a.close.localeCompare(b.close));
}

const windowText = (w) => `${w.open ? `${dayText(w.open)}${w.open.slice(0, 4) === w.close.slice(0, 4) ? '' : `, ${w.open.slice(0, 4)}`} to ` : ''}${dayText(w.close)}, ${w.close.slice(0, 4)}`;

/** When each state takes applications, on a January-to-December strip. states: [{ name, windows }]. */
export function drawCalendar(states, { species, level = 'h3' }) {
  const list = states.filter((s) => s.windows.length);
  if (!list.length) return '';
  const pieces = (w) => {
    const b = doy(w.close);
    if (!w.open) return [[b, b]];
    const a = doy(w.open);
    return a <= b ? [[a, b]] : [[a, 364], [0, b]];
  };
  const mark = (w) => pieces(w).map(([a, b]) => `<i class="${w.next ? 'dc-next' : 'dc-last'}${w.open ? '' : ' dc-day'}" style="left:${r2((a / 365) * 100)}%;width:${r2(((b - a + 1) / 365) * 100)}%" data-tip="${esc(`${windowText(w)}${w.next ? '' : ' (last printed date)'}: ${w.names[0]}${w.names.length > 1 ? ` and ${w.names.length - 1} more` : ''}`)}"></i>`).join('');
  const item = (w) => `<li><strong>${windowText(w)}</strong>${w.next ? '' : ' <em>last printed</em>'} ${esc(w.names[0])}${w.names.length > 1 ? ` and ${w.names.length - 1} more` : ''}</li>`;
  return chartCard({
    title: 'When to apply',
    sub: `Draw deadlines for ${species} in your states.`,
    body: `<ul class="ch-legend"><li><span class="dc-key dc-next" aria-hidden="true"></span>Dates still ahead</li><li><span class="dc-key dc-last" aria-hidden="true"></span>Date the agency last printed</li></ul>
<div class="dc-axis" aria-hidden="true"><span>${MONTHS.map((m) => `<i>${m.slice(0, 1)}<b>${m.slice(1)}</b></i>`).join('')}</span></div>
<ul class="dc">${list.map((s) => `<li><strong class="dc-name">${esc(s.name)}</strong><span class="dc-track" aria-hidden="true">${s.windows.map(mark).join('')}</span><ul class="dc-list">${s.windows.slice(0, 3).map(item).join('')}</ul>${s.windows.length > 3 ? `<details class="dc-more"><summary>${s.windows.length - 3} more dates</summary><ul class="dc-list">${s.windows.slice(3).map(item).join('')}</ul></details>` : ''}</li>`).join('')}</ul>`,
    note: 'A hollow mark is a past date. The agency has not printed the next one, and it can change. A thin mark is a deadline with no opening date printed.',
    level,
  });
}

/* ------------------------------------------------------------ before a plan -- */

const PREVIEW = [
  ['This year', [['Every draw deadline for your species', 0], ['Hunts you can buy over the counter', 0], ['What each hunt costs to apply for and to tag', 0], ['What to apply for at your points', 1]]],
  ['Years 2 to 5', [['How each state’s points work, and its waiting periods', 0], ['Hunts your points reach, and the year', 1], ['Points to buy each year, with the fee', 1]]],
  ['Years 6 to 20', [['Hard-to-draw hunts worth an application every year', 1], ['Long-term hunts to build points for', 1]]],
];
/** What a plan holds, before anything is entered. Words only: no sample plan and no made-up figure. */
export function planPreview({ level = 'h2' } = {}) {
  return `<div class="wp-preview"><${level} class="wp-preview-h">What you get</${level}><ol>${PREVIEW.map(([when, items]) => `<li><strong>${when}</strong><ul>${items.map(([t, pro]) => `<li><span>${esc(t)}</span> ${pro ? PRO : '<span class="pill pill-free">Free</span>'}</li>`).join('')}</ul></li>`).join('')}</ol></div>`;
}

/* ---------------------------------------------------- the Five-Year Plan -- */

const STEP = { build: 'Build a point', burn: 'Use your points', apply: 'Apply', random: 'Random draw' };
/**
 * Points held each plan year in one state, as the engine projected them (applications[].points). '' when the plan has
 * no point figure there. hunterYears: plan.hunters[].years.
 */
export function pointsHeldChart(hunterYears, { state, name, level = 'h4' }) {
  const rows = hunterYears.map((y) => ({ year: y.year, a: y.applications.find((a) => a.state === state && isNum(a.points) && (a.choice === 'first' || a.choice === 'point')) })).filter((x) => x.a);
  if (rows.length < 2) return '';
  const uses = rows.some((x) => x.a.action === 'burn');
  return chartCard({
    title: `${name}${rows[0].a.species ? ` ${String(rows[0].a.species).toLowerCase()}` : ''} points you hold each year`,
    sub: rows.map((x) => `${x.year}: ${(STEP[x.a.action] || x.a.action).toLowerCase()}`).join('. ') + '.',
    body: columns(rows.map((x) => ({ label: String(x.year), value: x.a.points, on: x.a.action === 'burn', tip: `${x.year}: ${plural(x.a.points, 'point')} held. ${STEP[x.a.action] || x.a.action}.` })), { cls: `pc-years${uses ? ' has-on' : ''}` }),
    note: `${uses ? 'The orange column is the year the plan uses your points. ' : ''}Counted at one point per unsuccessful year. It does not model point creep and is not a forecast.`,
    level,
  });
}
