// The drawings on /compare/ and /budget/, as HTML text (no DOM). Figures come in worked out; every bar has its number
// and words beside it, and a missing price or date is said, never drawn as zero.
import { chartCard } from './charts.js';
import { compareBadge } from './finder-charts.js';
import { COST_PARTS, dayText, rangeText } from './compare-core.js';
import { dollars } from './costs.js';

const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => MAP[c]);
const L = 'ABCD';
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
const who = (list) => (list.length === 2 ? `${L[list[0]]} and ${L[list[1]]}` : `${list.slice(0, -1).map((i) => L[i]).join(', ')} and ${L[list[list.length - 1]]}`);

/** Every hunt on one real calendar, the days two or more are open at once hatched. list: [{ name, href, words, none, year }]. */
export function seasonChart(t, list) {
  if (!t) return '';
  const css = (x) => `left:${x.left}%;width:${x.width}%`;
  const step = t.months.length > 18 ? 3 : t.months.length > 9 ? 2 : 1;
  const wide = new Set(t.months.map((m) => m.year)).size > 1;
  const axis = `<span class="tl-axis" aria-hidden="true">${t.months.map((m, i) => `<i style="${css(m)}">${i % step ? '' : `${m.label}${wide && (i === 0 || m.label === 'Jan' || (i >= step && t.months[i - step].year !== m.year)) ? `<span class="tl-y"> ’${String(m.year).slice(2)}</span>` : ''}`}</i>`).join('')}</span>`;
  const grid = t.months.slice(1).map((m) => `<i class="tl-month" style="left:${m.left}%"></i>`).join('');
  const rows = t.rows.map((bars, k) => {
    const h = list[k];
    const both = t.shared.filter((o) => o.who.includes(k));
    return `<li class="cmp-k${k}"><span class="cmp-row-name">${compareBadge(k)}${h.href ? `<a href="${esc(h.href)}">${esc(h.name)}</a>` : esc(h.name)}</span><span class="cmp-row-val">${bars.length ? esc(h.words) : `<span class="hp-locked-cell">${esc(h.none)}</span>`}</span>
      <span class="tl-track">${grid}${bars.map((b) => `<span class="tl-bar" style="${css(b)}" data-tip="${esc(`${L[k]}: ${rangeText(b, true)} (${days(b.end - b.start + 1)})`)}"></span>`).join('')}${both.map((o) => `<span class="tl-both" style="${css(o)}" data-tip="${esc(`${who(o.who)} both open: ${rangeText(o, true)}`)}"></span>`).join('')}</span></li>`;
  }).join('');
  const total = new Map();
  for (const o of t.shared) { const k = o.who.join(); const x = total.get(k) || { who: o.who, n: 0, r: [] }; x.n += o.end - o.start + 1; x.r.push(rangeText(o)); total.set(k, x); }
  const dated = t.rows.filter((r) => r.length).length;
  const years = [...new Set(list.map((x) => x.year).filter(Boolean).map(String))].sort();
  const words = dated < 2 ? '' : total.size
    ? `<ul class="tl-shared">${[...total.values()].map((x) => `<li><span class="tl-key" aria-hidden="true"></span><span><strong>${esc(who(x.who))}</strong> are open together for ${days(x.n)}: ${esc(x.r.slice(0, 4).join(', '))}${x.r.length > 4 ? ' and other days' : ''}</span></li>`).join('')}</ul>`
    : '<p class="tl-none"><strong>No shared days.</strong> None of these seasons overlap.</p>';
  return chartCard({
    title: 'Seasons on one calendar',
    level: 'h2',
    cls: 'chart-wide cmp-seasons',
    body: `<ul class="cmp-rows">${rows}</ul>${axis}${words}`,
    note: `${years.length > 1 ? `These hunts are from different years’ lists (${esc(years.join(', '))}), so each is drawn in its own year. ` : ''}Dates are as the agencies print them. Units inside a hunt can have their own dates; the hunt page lists them.`,
  });
}

/** The stacked bar itself. top = the largest bar's dollars; open = the price isn't fully known. */
export function costBar(parts, top, open = false) {
  const words = parts.map((p) => `${p.label}: ${dollars(p.amount)}`).join('. ');
  return `<span class="cb" role="img" aria-label="${esc(words || 'No price known')}">${parts.map((p) => `<i class="cb-${p.key}" style="width:${Math.max(0.6, Math.round((p.amount / top) * 9000) / 100)}%" data-tip="${esc(`${p.label}: ${dollars(p.amount)} (${p.names.join(', ')})`)}"></i>`).join('')}${open ? '<i class="cb-open" data-tip="Part of the price is not known"></i>' : ''}</span>`;
}
/** The legend: only the parts drawn. */
export const costKey = (list, open) => `<ul class="ch-legend cb-legend">${COST_PARTS.filter(([k]) => list.some((parts) => parts.some((p) => p.key === k))).map(([k, label]) => `<li><span class="cb-k cb-${k}" aria-hidden="true"></span>${esc(label)}</li>`).join('')}${open ? '<li><span class="cb-k cb-open" aria-hidden="true"></span>Part of the price not known</li>' : ''}</ul>`;

/** The five answers for one hunt's money, in words. c = huntCost() result. */
export function costFacts(c) {
  const v = (n) => (n === null || n === undefined ? '<span class="hp-locked-cell">Not known</span>' : `<strong>${esc(dollars(n))}</strong>`);
  if (!c.drawn) return `<dl class="cb-facts"><div><dt>To buy it</dt><dd>${v(c.total)}</dd></div></dl>`;
  return `<dl class="cb-facts"><div><dt>Licenses and fees to apply</dt><dd>${v(c.applyCost)}</dd></div><div><dt>Charged up front</dt><dd>${v(c.upfront)}</dd></div><div><dt>Lost if not drawn</dt><dd>${v(c.lostIfNotDrawn)}</dd></div><div><dt>More if you draw</dt><dd>${v(c.ifDrawn)}</dd></div></dl>`;
}

/** list: [{ name, cost, parts, panel (HTML), none }]. Each row opens to that hunt's fee list. */
export function costChart(list, { who: whom, open = [] } = {}) {
  const top = Math.max(0, ...list.map((x) => (x.cost ? x.cost.listed || 0 : 0)));
  if (!top) return '';
  const gap = list.some((x) => x.cost && !x.cost.closed && x.cost.total === null);
  return chartCard({
    title: 'What each one costs',
    level: 'h2',
    sub: `${whom} Tap a hunt to see every fee.`,
    cls: 'chart-wide cmp-costs',
    body: `${costKey(list.map((x) => x.parts), gap)}<div class="cb-list">${list.map((x, i) => {
      const c = x.cost;
      const total = !c ? x.none : c.closed ? 'Not open to you' : c.total !== null ? (c.total === 0 && !c.lines.length ? 'No fee' : dollars(c.total)) : c.listed ? `${dollars(c.listed)} + more` : 'Price not known';
      return `<details class="cmp-k${i}" data-cost="${i}"${open.includes(i) ? ' open' : ''}><summary><span class="cmp-row-name">${compareBadge(i)}${esc(x.name)}</span><strong class="cb-total">${esc(total)}</strong>${c && !c.closed ? costBar(x.parts, top, c.total === null) : '<span class="cb"></span>'}</summary>
        <div class="cb-open-body">${c && !c.closed ? costFacts(c) : ''}${x.panel}</div></details>`;
    }).join('')}</div>`,
    note: 'Prices are the agencies’ own. HuntPlan only adds them up. Each hunt is priced alone here, with its license. A license two hunts share is counted once in your <a href="/budget/">budget</a>.',
  });
}

/** Past draw results by points, one small chart a hunt. list: [{ i, name, rows (levelRows), year, note }]. */
export function levelCharts(list) {
  const shown = list.filter((x) => x.rows.filter((r) => r.pct !== null).length > 1);
  if (!shown.length) return '';
  return chartCard({
    title: 'Past results by points',
    level: 'h2',
    sub: 'Share of applicants who drew at each point level in the last drawing.',
    cls: 'chart-wide cmp-levels',
    body: `<div class="lv-grid">${shown.map((x) => {
      const rows = x.rows;
      const every = rows.length > 24 ? 5 : rows.length > 12 ? 2 : 1;
      return `<section class="cmp-k${x.i}"><h3>${compareBadge(x.i)}${esc(x.name)}</h3><p class="small">${esc(x.note)}</p><ul class="lv" style="--n:${rows.length}">${rows.map((r, j) => {
        const text = `${r.label} ${r.label === '1' ? 'point' : 'points'}: ${r.pct === null ? `${r.applied === 0 ? 'nobody applied' : 'how many drew is not published'}` : `${r.pct}% drew`}`;
        return `<li class="${r.mine ? 'is-mine' : ''}" data-tip="${esc(`${text}${r.mine ? ' (your points)' : ''}`)}"><span class="visually-hidden">${esc(text)}${r.mine ? ', your points' : ''}</span><span class="lv-col" aria-hidden="true">${r.mine ? `<b>${r.pct === null ? '–' : `${Math.round(r.pct)}%`}</b>` : ''}<i style="height:${r.pct === null ? 0 : Math.max(1, r.pct)}%"></i></span><span class="lv-tick" aria-hidden="true">${j % every === 0 || r.mine ? esc(r.label) : ''}</span></li>`;
      }).join('')}</ul></section>`;
    }).join('')}</div>`,
    note: 'Past results, not a forecast. A striped column is your points. Point systems differ by state, so 3 points in one state isn’t 3 points in another.',
  });
}
export { dayText };
