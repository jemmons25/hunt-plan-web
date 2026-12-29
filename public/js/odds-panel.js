// The Pro draw charts on a hunt page (hunt-detail.js, western-hunt.js) over the figures of odds-model.js.
// renderBody() and renderFigure() are pure strings (tests/odds-model.test.mjs); mountOdds() wires taps and keys.
// Residency, drawing, year and points change every chart and table here together. Each chart has the same figures as a
// table, opens larger in a dialog, and says so in words when there is nothing to draw. No forecast is drawn.

import { firstGroup, harvestRows, hasLine, isFew, levelAt, yearSeries } from './odds-model.js';
import { pctText } from './huntpage-charts.js';
import { readableLine } from './readable-line.js';
import { getYours } from './points-links.js';

const escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => escMap[c]);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const n = (v) => (isNum(v) ? v.toLocaleString('en-US') : 'Not published');
const r2 = (v) => Math.round(v * 100) / 100;
const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
export const PROMISE = 'Past results are not a promise of a tag.';
export const FEW_NOTE = 'Striped = few applicants (under 5). One lucky hunter changes the percent a lot.';

const RES = { R: 'Residents', NR: 'Nonresidents', both: 'Residents and nonresidents together' };
const pts = (l) => (l === '1' ? '1 point' : `${l} points`);
const people = (g, a) => (a === 1 ? g.countWord.replace(/s$/, '') : g.countWord);
/** The percent as words: the agency's own text, a percent, or why there is none. */
export function pctWords(x) {
  if (x.printed) return x.printed;
  if (isNum(x.pct)) return pctText(x.pct, x.drawn, 2);
  if (x.applicants === 0) return 'No one applied';
  if (isNum(x.drawn) && isNum(x.applicants) && x.drawn > x.applicants) return 'Not worked out';
  return 'Not published';
}
export const poolLabel = (g) => (g.pool ? `${g.pool}${g.res === 'both' ? ' (everyone together)' : ''}` : g.res === 'both' ? 'Everyone together' : 'Main draw');

/** The groups to choose from for a residency: its own drawings, then the ones printed for everyone together. */
export const groupsFor = (model, res) => model.groups.filter((g) => g.years.length && (g.res === res || g.res === 'both'));
/** The year to open: the newest with a result, else the newest (California prints 2026 applicants before who drew). */
const openYear = (g) => (g && g.years.length ? (g.years.find((y) => y.pct !== null || y.printed) || g.years[0]).year : null);
export function newState(model, { res = 'R', points = null } = {}) {
  const g = firstGroup(model, res);
  return { res, gid: g ? g.id : null, year: openYear(g), points, mode: 'pct', off: [], at: {}, tap: {}, table: false, dialog: null };
}
/** The state with one choice made. A year the new group has no line for falls back to its newest. */
export function choose(model, state, change) {
  const s = { ...state, ...change };
  if (change.res) {
    const old = model.groups.find((g) => g.id === state.gid);
    const list = groupsFor(model, change.res);
    s.gid = (list.find((g) => old && g.res === change.res && g.pool === old.pool) || firstGroup(model, change.res) || {}).id ?? null;
  }
  const g = model.groups.find((x) => x.id === s.gid);
  if (g && !g.years.some((y) => y.year === s.year)) s.year = openYear(g);
  if (change.gid || change.res || change.year || change.points !== undefined) s.at = {};
  return s;
}
const current = (model, state) => {
  const g = model.groups.find((x) => x.id === state.gid) || null;
  return { g, y: g ? g.years.find((x) => x.year === state.year) || g.years[0] || null : null };
};

/* ---------------------------------------------------------- the pieces -- */

const btn = (act, v, label, on, extra = '') => `<button type="button" data-ox="${act}" data-v="${esc(v)}" data-key="${act}:${esc(v)}" aria-pressed="${on}"${extra}>${label}</button>`;
const table = (head, rows, caption) =>
  `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(caption)}"><table class="table table-compact"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.on ? ' class="is-target"' : ''}>${r.cells.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
const legend = (items, off) => `<div class="ox-legend" role="group" aria-label="Show or hide">${items.map((x) => btn('series', x.id, `<span class="ox-key k-${x.cls}"></span>${esc(x.name)}`, !off.includes(x.id))).join('')}</div>`;
const figure = (id, { title, sub = '', body, note = '', tableHtml = '', tableOpen = false, tableName = 'See the figures as a table' }, big) =>
  `<figure class="chart ox-fig" data-fig="${id}"><figcaption><h4 class="chart-title">${esc(title)}</h4>${sub ? `<p class="chart-sub">${esc(sub)}</p>` : ''}</figcaption>${big ? '' : `<button type="button" class="ox-expand" data-ox="expand" data-v="${id}" data-key="expand:${id}" aria-label="Open larger: ${esc(title)}">Larger</button>`}${body}${note ? `<p class="chart-note">${esc(note)}</p>` : ''}${tableHtml ? `<details data-table="${id}"${tableOpen || big ? ' open' : ''}><summary>${esc(tableName)}</summary>${tableHtml}</details>` : ''}</figure>`;

/** Round top for an axis: 1, 2, 5, 10, 20, 50 … */
function top(v, least = 1) {
  if (v < least) return least;
  if (v <= 4) return Math.max(1, Math.ceil(v));
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k >= v && Number.isInteger(k)) || 10 * p;
}
const axis = (max, f) => `<span class="ox-y" aria-hidden="true"><span>${esc(f(max))}</span><span>${esc(f(max / 2))}</span><span>0</span></span>`;

/* ------------------------------------------------- A. result by points -- */

const subsOf = (y) => [...new Set(y.levels.map((l) => l.sub))];
export function levelWords(g, l, y) {
  const who = `${l.weighted ? `${l.label} (preference + weighted points)` : pts(l.label)}`;
  if (l.applicants === 0) return `${who}: no one applied in ${y.year}.`;
  const bits = [`${n(l.applicants)} ${people(g, l.applicants)}`];
  bits.push(isNum(l.drawn) ? `${n(l.drawn)} drew` : 'how many drew is not published');
  if (l.worked) return `${who} in ${y.year}: ${bits[0]}, ${pctWords(l)} drew (worked out by HuntPlan; the agency prints only the total).${l.few ? ' Few applicants.' : ''}`;
  if (l.pct !== null) bits.push(pctWords(l));
  if (g.bonus && isNum(l.first) && l.drawn > 0) bits.push(`${n(l.first)} in the ${ROUND[g.st] || 'bonus point'} round, ${n(l.rest)} later`);
  return `${who} in ${y.year}: ${bits.join(', ')}.${l.lifetime ? ` ${l.lifetime === l.drawn ? 'All' : n(l.lifetime)} of the ${n(l.drawn)} who drew hold a lifetime license, which Utah fills first, so this is not what your points alone would do.` : ''}${l.few ? ' Few applicants.' : ''}`;
}
const ROUND = { AZ: 'bonus pass', UT: 'bonus point' };

function levelFig(model, state, sub, big) {
  const { g, y } = current(model, state);
  const list = y.levels.filter((l) => l.sub === sub);
  if (!list.length) return '';
  if (y.applicants > 0 && list.every((l) => !l.applicants)) return `<p class="ox-one">${n(y.applicants)} ${people(g, y.applicants)} are counted for ${y.year}, but the agency prints 0 at every point level, so there is no chart by points.</p>`;
  if (list.length === 1 && !big) return `<p class="ox-one"><strong>${y.year}, by points held.</strong> The agency prints one point level for this group. ${esc(levelWords(g, list[0], y))}</p>`;
  const id = `levels${sub ? `-${sub}` : ''}`;
  const who = `${RES[g.res]}${g.pool ? `, ${g.pool.toLowerCase()}` : ''}${sub && subsOf(y).length > 1 ? `, ${sub}` : ''}`;
  const anyPct = list.some((l) => l.pct !== null);
  const anyDrawn = list.some((l) => isNum(l.drawn));
  const mode = anyPct ? state.mode : 'n';
  const hasRounds = g.bonus && list.some((l) => isNum(l.first));
  const rounds = mode === 'n' && g.bonus && list.some((l) => isNum(l.first) && l.rest > 0);
  const off = state.off;
  const mine = levelAt(list, state.points);
  const sel = state.at[id] ?? (mine >= 0 ? mine : Math.max(0, list.findIndex((l) => l.drawn > 0 || (l.worked && l.pct > 0))));
  const parts = (l) => {
    if (mode === 'pct') return l.pct === null ? [] : [['drew', l.pct]];
    if (!anyDrawn || !isNum(l.drawn)) return [['not', isNum(l.applicants) ? l.applicants : 0]];
    const rest = isNum(l.first) && rounds ? [['drew', l.first], ['late', l.rest]] : [['drew', l.drawn]];
    return [...rest, ['not', Math.max(0, (l.applicants || 0) - l.drawn)]];
  };
  const shown = (l) => parts(l).filter(([k, v]) => v > 0 && (mode === 'pct' || !off.includes(k)));
  const max = mode === 'pct' ? 100 : top(Math.max(1, ...list.map((l) => shown(l).reduce((t, [, v]) => t + v, 0))));
  // As many level names as fit on a phone (about 40 letters across), and none touching the hunter's own.
  const need = (list.length * (Math.max(...list.map((l) => l.label.length)) + 1)) / 40;
  const every = [1, 2, 5, 10].find((k) => k >= need) || 20;
  const cols = list.map((l, i) => {
    const bars = shown(l).map(([k, v]) => `<i class="k-${k}" style="height:${r2((v / max) * 100)}%"></i>`).join('');
    const zero = mode === 'pct' && l.pct === 0 ? '<i class="k-zero"></i>' : '';
    return `<span class="ox-col${l.few ? ' is-few' : ''}${i === sel ? ' is-sel' : ''}${i === mine ? ' is-me' : ''}">${i === mine ? '<b class="ox-me">You</b>' : ''}<span class="ox-stack">${bars}${zero}</span><span class="ox-tick${i !== mine && (i % every || (every > 1 && mine >= 0 && Math.abs(i - mine) < every)) ? ' is-off' : ''}">${esc(l.label)}</span></span>`;
  }).join('');
  const nobody = list.every((l) => !l.drawn) && anyDrawn;
  const src = new Set(list.map((l) => l.source).filter(Boolean));
  const notes = [];
  if (list.some((l) => l.lifetime)) notes.push('Utah fills lifetime license holders first, at any points. Tap a column to see how many of its tags went to them.');
  if (nobody) notes.push('No one drew at any level.');
  if (list.some((l) => l.few)) notes.push(FEW_NOTE);
  if (list.some((l) => l.applicants === 0)) notes.push('No bar = no one applied at that level.');
  if (list.some((l) => l.weighted)) notes.push('3+5 means 3 preference points and 5 weighted points. Tap your own column.');
  const keys = !anyDrawn ? [] : [{ id: 'drew', cls: 'drew', name: rounds ? `Drew in the ${ROUND[g.st] || 'point'} round` : 'Drew' }, ...(rounds ? [{ id: 'late', cls: 'late', name: 'Drew later' }] : []), { id: 'not', cls: 'not', name: 'Did not draw' }];
  const toggle = anyPct ? `<div class="ox-seg" role="group" aria-label="Show">${btn('mode', 'pct', 'Percent', mode === 'pct')}${btn('mode', 'n', cap(g.countWord), mode === 'n')}</div>` : '';
  const proj = list.some((l) => l.projection);
  const rows = [...list.keys()].reverse().map((i) => {
    const l = list[i];
    return { on: i === mine, cells: [`${l.label}${l.target ? ' (target)' : ''}${i === mine ? ' (you)' : ''}`, n(l.applicants), n(l.drawn), ...(hasRounds ? [n(l.first), n(l.rest)] : []), `${pctWords(l)}${l.few ? ' (few applicants)' : ''}`, ...(proj ? [l.projection || '—'] : [])] };
  });
  const head = ['Points', cap(g.countWord), 'Drew', ...(hasRounds ? [`${cap(ROUND[g.st] || 'point')} round`, 'Later rounds'] : []), src.has('agency') ? 'Percent (agency)' : 'Percent (drew ÷ applied)', ...(proj ? ['2027 estimate*'] : [])];
  return figure(id, {
    title: `${y.year}: ${mode === 'pct' ? 'percent who drew' : anyDrawn ? 'who applied and who drew' : 'who applied'}, by points held`,
    sub: `${who}. ${mode === 'pct' ? (src.has('agency') ? 'The agency’s own percent' : 'Worked out by HuntPlan: drew ÷ applied') : anyDrawn ? 'The agency’s counts' : 'The agency does not print who drew at each level'}.`,
    body: `${toggle}${mode === 'n' && keys.length ? legend(keys, off) : ''}<div class="ox-plot">${axis(max, mode === 'pct' ? (v) => `${v}%` : (v) => (Number.isInteger(v) ? n(v) : ''))}<div class="ox-cols" data-cols="${id}" data-key="cols:${id}" role="slider" tabindex="0" aria-label="Points held" aria-valuemin="0" aria-valuemax="${list.length - 1}" aria-valuenow="${sel}" aria-valuetext="${esc(levelWords(g, list[sel], y))}" style="--n:${list.length}">${cols}</div></div><p class="ox-axis" aria-hidden="true">Points held</p><p class="ox-read" data-read="${id}">${esc(levelWords(g, list[sel], y))}</p>`,
    note: [...notes, proj ? '*The 2027 figure in the table is a HuntPlan projection, not a published agency number.' : ''].filter(Boolean).join(' '),
    tableHtml: table(head, rows, `${y.year} by points held: ${who}`), tableOpen: state.table, tableName: `${y.year} table: every point level`,
  }, big);
}

/* ---------------------------------------------------- B. year by year -- */

const NAMES = { applicants: 'Applied', tags: 'Tags', drawn: 'Drew', pct: 'Percent who drew', low: 'Lowest points drawn', target: 'Target points', hunters: 'Hunters', taken: 'Taken', success: 'Hunter success' };
/** One plot over the years. The line under it says the newest year's figures, or the year that was tapped. */
function lineChart(g, state, keys, { f = n, max = null, id, least = 1, series = null, sayYear = null }) {
  const s = series || yearSeries(g);
  const on = keys.filter((k) => !state.off.includes(k));
  const vals = on.flatMap((k) => s[k].map((p) => p.value)).filter(isNum);
  const hi = max || top(Math.max(1, ...vals), least);
  const X = (i) => ((i + 0.5) / s.years.length) * 100;
  const Y = (v) => 100 - (v / hi) * 100;
  const paths = on.map((k) => {
    let d = '';
    s[k].forEach((p, i) => { if (isNum(p.value)) d += `${i && isNum(s[k][i - 1].value) && s.years[i] - s.years[i - 1] === 1 ? 'L' : 'M'}${r2(X(i))} ${r2(Y(p.value))}`; });
    return `<path class="k-${k}" d="${d}" vector-effect="non-scaling-stroke"/>`;
  }).join('');
  const dots = on.flatMap((k) => s[k].map((p, i) => (isNum(p.value) ? `<i class="ox-dot k-${k}" style="left:${r2(X(i))}%;top:${r2(Y(p.value))}%"></i>` : ''))).join('');
  const words = s.years.map((yr, i) => {
    if (sayYear) return `${yr}: ${sayYear(yr)}`;
    const y = g.years.find((x) => x.year === yr);
    const say = keys.map((k) => { const v = s[k][i] && s[k][i].value; return `${NAMES[k].toLowerCase()} ${k === 'pct' ? pctWords(y).replace(/^N/, 'n') : k === 'low' && y.lowPrinted ? y.lowPrinted : isNum(v) ? f(v) : 'not published'}`; }).join(', ');
    return `${yr}: ${say}${keys.includes('pct') && isFew(y.applicants) ? ', few applicants' : ''}`;
  });
  const at = s.years.includes(state.tap[id]) ? s.years.indexOf(state.tap[id]) : s.years.length - 1;
  const hits = s.years.map((yr, i) => `<button type="button" data-ox="tap" data-v="${id}:${yr}" data-key="yt-${id}:${yr}" data-tip="${esc(words[i])}" aria-label="${esc(words[i])}" aria-pressed="${i === at}"><span>${yr}</span></button>`).join('');
  return `<div class="ox-plot">${axis(hi, (v) => (Number.isInteger(v) ? f(v) : ''))}<div class="ox-lines"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>${dots}<div class="ox-hits">${hits}</div></div></div><p class="ox-read" role="status">${esc(words[at])}.</p>`;
}

/** What a line did, from its first and last printed year. Plain counting, no forecast. */
function change(s, k, f, name) {
  const p = s[k].filter((x) => isNum(x.value));
  if (p.length < 2) return '';
  const [a, b] = [p[0], p.at(-1)];
  return f(a.value) === f(b.value) ? `${name}: ${f(a.value)} in both ${a.year} and ${b.year}.` : `${name} went ${b.value > a.value ? 'up' : 'down'}, from ${f(a.value)} in ${a.year} to ${f(b.value)} in ${b.year}.`;
}
/** Years skipped inside the range: a gap in the line is a year without figures, not a zero. */
function skipped(years) {
  const miss = [];
  for (let y = years[0]; y < years.at(-1); y++) if (!years.includes(y)) miss.push(y);
  return miss.length ? `No figures matched to this hunt for ${miss.join(', ')}, so the line breaks there.` : '';
}
const same = (s, a, b) => s[a].length && s[b].length && s[a].every((p, i) => p.value === s[b][i].value);

function yearFigs(model, state, big, only) {
  const { g } = current(model, state);
  const s = yearSeries(g);
  const who = `${RES[g.res]}${g.pool ? `, ${g.pool.toLowerCase()}` : ''}`;
  const out = [];
  const want = (id) => !only || only === id;
  const asc = [...g.years].sort((a, b) => a.year - b.year);
  const tap = 'Tap a year to read its figures.';
  const gap = skipped(s.years);
  const counts = ['applicants', 'tags', 'drawn'].filter((k) => hasLine(s[k]));
  const none = hasLine(s.applicants) && s.applicants.every((p) => !p.value) && s.drawn.every((p) => !p.value);
  if (none && !only) out.push(`<p class="ox-one">No one applied in this group in any year HuntPlan has: ${s.years.join(', ')}.</p>`);
  if (counts.length && !none && want('counts')) {
    const scope = (g.years.find((y) => isNum(y.tags)) || {}).tagsFor;
    out.push(figure('counts', {
      title: `${counts.map((k) => (k === 'applicants' ? cap(g.countWord) : NAMES[k].toLowerCase())).join(', ').replace(/, ([^,]*)$/, ' and $1')} by year`, sub: `${who}. ${tap}`,
      body: `${counts.length > 1 ? legend(counts.map((k) => ({ id: k, cls: k, name: k === 'applicants' ? cap(g.countWord) : NAMES[k] })), state.off) : ''}${lineChart(g, state, counts, { id: 'counts' })}`,
      note: [counts.includes('applicants') ? change(s, 'applicants', n, cap(g.countWord)) : '', counts.includes('tags') && counts.includes('drawn') && same(s, 'tags', 'drawn') ? 'Every tag was drawn, so the Tags and Drew lines are the same line.' : '', counts.includes('drawn') && counts.includes('applicants') && same(s, 'applicants', 'drawn') ? 'Everyone who applied drew, so those two lines are the same line.' : '', gap, scope && counts.includes('tags') ? `Tags are for ${scope}.` : '', counts.length > 1 ? 'Tap a name above to hide or show its line.' : ''].filter(Boolean).join(' '),
      tableHtml: yearTable(g, asc, state),
    }, big));
  }
  if (hasLine(s.pct) && want('pct')) out.push(figure('pct', {
    title: 'Percent who drew, by year', sub: `${who}. ${g.countWord === 'applications' ? '' : 'First choice. '}${tap}`,
    body: lineChart(g, state, ['pct'], { id: 'pct', f: (v) => pctText(v, 1, 1), max: top(Math.max(1, ...s.pct.map((p) => p.value || 0))) }),
    note: [change(s, 'pct', (v) => pctText(v, 1, 1), 'The share who drew'), asc.some((y) => y.printed) ? `The agency prints “${asc.find((y) => y.printed).printed}” for ${asc.filter((y) => y.printed).map((y) => y.year).join(', ')}, so there is no dot there.` : '', gap, g.years.some((y) => y.source === 'computed') ? 'Worked out by HuntPlan: drew ÷ applied.' : 'The agency’s own percent.', g.years.some((y) => isFew(y.applicants)) ? 'Some years had fewer than 5 applicants.' : ''].filter(Boolean).join(' '),
    tableHtml: yearTable(g, asc, state),
  }, big));
  const key = hasLine(s.target) ? 'target' : hasLine(s.low) ? 'low' : null;
  const flat = key && s[key].every((p) => !isNum(p.value) || p.value === 0);
  if (flat && !only) out.push(`<p class="ox-one">Someone with 0 points drew in every year HuntPlan has figures for (${s[key].filter((p) => isNum(p.value)).map((p) => p.year).join(', ')}).</p>`);
  if (key && !flat && want('low')) {
    const cut = asc.filter((y) => y.lowPrinted);
    out.push(figure('low', {
      title: key === 'target' ? 'Target points by year' : 'Lowest points that drew, by year', sub: `${who}. ${tap}`,
      body: lineChart(g, state, [key], { id: 'low', least: 5 }),
      note: [change(s, key, n, key === 'target' ? 'Target points' : 'The lowest points that drew'), gap, key === 'target' ? 'The target points HuntPlan’s Oregon app lists for each year. Where every applicant drew, it lists 1. HuntPlan works this out; ODFW does not print it.' : g.bonus ? 'In this draw one lucky hunter with few points can win, so a low number does not mean those points are enough.' : 'When this line climbs, it takes more points than it used to (“point creep”).', cut.length ? `Left out, because the agency prints a range: ${cut.map((y) => `${y.year} (${y.lowPrinted})`).join(', ')}.` : ''].filter(Boolean).join(' '),
      tableHtml: yearTable(g, asc, state),
    }, big));
  }
  if (only) return out.join('');
  if (!out.length) out.push(`<p class="ox-one">${g.years.length === 1 ? `HuntPlan has one year of figures for this group (${g.years[0].year}), so there is no line to draw.` : 'There are not two years with the same figure, so there is no line to draw.'}</p>`);
  const why = [...new Map(g.left.map((x) => [`${x.year}${x.reason}`, x])).values()];
  if (why.length) out.push(`<details class="small ox-left"><summary>Years not shown, and why (${why.length})</summary><ul class="small">${why.map((x) => `<li>${x.year ? `${esc(x.year)}: ` : ''}${esc(x.reason)}</li>`).join('')}</ul></details>`);
  if (g.match) out.push(`<p class="small">How the years were matched: ${esc(g.match)}.</p>`);
  return out.join('');
}
function yearTable(g, asc, state) {
  const has = (k) => asc.some((y) => isNum(y[k]) || (k === 'low' && y.lowPrinted));
  const cols = [['Year', (y) => `${y.year}`], [cap(g.countWord), (y) => n(y.applicants)], ...(has('tags') ? [['Tags', (y) => `${n(y.tags)}`]] : []), ['Drew', (y) => n(y.drawn)], ['Percent who drew', (y) => `${pctWords(y)}${isFew(y.applicants) && y.pct !== null ? ' (few applicants)' : ''}`], ...(has('low') ? [['Lowest points drawn', (y) => y.lowPrinted || n(y.low)]] : []), ...(has('target') ? [['Target points', (y) => n(y.target)]] : [])];
  return table(cols.map((c) => c[0]), [...asc].reverse().map((y) => ({ on: y.year === state.year, cells: cols.map((c) => c[1](y)) })), 'Every year');
}

/* -------------------------------------------- C. the drawings compared -- */

function poolFig(model, state) {
  const rows = model.groups.map((g) => ({ g, y: g.years.find((y) => y.year === state.year) })).filter((x) => x.y && (x.y.pct !== null || x.y.applicants > 0));
  if (rows.length < 2 || !rows.some((x) => x.y.pct !== null)) return '';
  const name = (g) => `${RES[g.res]}${g.pool ? `: ${g.pool.toLowerCase()}` : ''}`;
  return figure('pools', {
    title: `${state.year}: every group side by side`, sub: 'Percent of first-choice applicants who drew. Tap a group to see it above.',
    body: `<div class="ox-rows">${rows.map(({ g, y }) => `<button type="button" data-ox="gid" data-v="${esc(g.id)}" data-key="row:${esc(g.id)}" aria-pressed="${g.id === state.gid}"><span class="ox-row-n">${esc(name(g))}</span><span class="ox-track"><i class="${isFew(y.applicants) ? 'is-few' : ''}" style="width:${isNum(y.pct) ? Math.min(100, r2(y.pct)) : 0}%"></i></span><span class="ox-row-v">${esc(pctWords(y))} <small>${isNum(y.drawn) ? `${n(y.drawn)} of ${n(y.applicants)} drew` : `${n(y.applicants)} applied`}</small></span></button>`).join('')}</div>`,
    note: rows.some((x) => isFew(x.y.applicants)) ? FEW_NOTE : '',
    tableHtml: table(['Group', 'Applied', 'Drew', 'Percent who drew'], rows.map(({ g, y }) => ({ on: g.id === state.gid, cells: [name(g), n(y.applicants), n(y.drawn), pctWords(y)] })), `${state.year}: every group`),
  }, state.dialog === 'pools-big');
}

/* ---------------------------------------------------------- D. harvest -- */

export function harvestFig(h, big = false) {
  if (!h || !h.rows.length) return '';
  const word = h.word || 'Animals taken';
  const max = Math.max(1, ...h.rows.flatMap((r) => [r.hunters || 0, r.taken || 0]));
  const counts = h.rows.some((r) => isNum(r.hunters) || isNum(r.taken));
  const bar = (cls, v, m, t) => `<span class="ox-track"><i class="k-${cls}" style="width:${isNum(v) ? Math.min(100, r2((v / m) * 100)) : 0}%"></i></span><span class="ox-row-v">${esc(t)}</span>`;
  const rate = (r) => (r.printed ? `${r.printed} success` : isNum(r.pct) ? `${r.pct.toLocaleString('en-US', { maximumFractionDigits: 2 })}% success` : r.hunters === 0 ? 'No hunters' : 'Success not published');
  return figure('harvest', {
    title: `Harvest${h.year ? `, ${h.year}` : ''}`, sub: counts ? 'Hunters who went and animals they took. This is hunting success, not the chance of drawing.' : 'Share of hunters who took an animal. This is hunting success, not the chance of drawing.',
    body: `<div class="ox-harvest">${h.rows.map((r) => `<div class="ox-h"><p><strong>${esc(r.label)}</strong> <span>${esc(rate(r))}</span></p>${counts ? `<div>${bar('hunters', r.hunters, max, isNum(r.hunters) ? `${n(r.hunters)} ${r.hunters === 1 ? 'hunter' : 'hunters'}` : 'Hunters not published')}</div><div>${bar('taken', r.taken, max, isNum(r.taken) ? `${n(r.taken)} ${word === 'Animals taken' ? 'taken' : 'successful'}` : 'Taken: not published')}</div>` : `<div>${bar('taken', r.pct, 100, isNum(r.pct) ? `${r.pct}%` : 'Not published')}</div>`}</div>`).join('')}</div>`,
    note: h.year ? `Figures for ${h.year} only.` : '',
    tableHtml: table(['Area', 'Hunters', word, 'Success'], h.rows.map((r) => ({ cells: [r.label, n(r.hunters), n(r.taken), rate(r).replace(' success', '')] })), 'Harvest'),
  }, big);
}

const HY_WHO = { R: 'residents', NR: 'nonresidents' };
/** Harvest over the years: one chart for each group and residency the agency reports, never added together. */
export function harvestYearsFigs(h, state, big = false, only = '') {
  const out = [];
  for (const [gi, g] of ((h && h.groups) || []).entries()) for (const res of [...new Set((g.rows || []).map((r) => r.residency || ''))]) {
    const rows = g.rows.filter((r) => (r.residency || '') === res).sort((a, b) => a.year - b.year);
    const years = [...new Set(rows.map((r) => r.year))];
    if (years.length < 2 || years.length !== rows.length) continue;
    const id = `hy-${gi}-${res || 'all'}`;
    if (only && only !== id) continue;
    const pick = (k) => rows.map((r) => ({ year: r.year, value: isNum(r[k]) && !(k === 'success_pct' && r.hunters === 0) ? r[k] : null }));
    const s = { years, success: pick('success_pct'), taken: pick('taken') };
    const k = hasLine(s.success) ? 'success' : hasLine(s.taken) ? 'taken' : null;
    if (!k) continue;
    const pct = (v) => `${v}%`;
    const line = (r) => [isNum(r.hunters) ? `${n(r.hunters)} ${r.hunters === 1 ? 'hunter' : 'hunters'}` : isNum(r.tags) ? `${n(r.tags)} ${r.tags === 1 ? 'tag' : 'tags'}` : '', isNum(r.taken) ? `${n(r.taken)} taken` : 'taken not published', isNum(r.success_pct) && r.hunters !== 0 ? `${r.success_pct}% success` : ''].filter(Boolean).join(', ');
    const f = k === 'success' ? pct : n;
    out.push(figure(id, {
      title: k === 'success' ? 'Hunter success, by year' : 'Animals taken, by year', sub: [g.label, HY_WHO[res]].filter(Boolean).join(', ') + '. Tap a year to read its figures.',
      body: lineChart(null, state, [k], { id, f, least: k === 'success' ? 10 : 5, series: s, sayYear: (y) => line(rows.find((r) => r.year === y)) }),
      note: [change(s, k, f, k === 'success' ? 'Success' : 'Animals taken'), skipped(years), h.note || '', 'This is hunting success, not the chance of drawing.'].filter(Boolean).join(' '),
      tableHtml: table(['Year', 'Hunters', ...(rows.some((r) => isNum(r.tags)) ? ['Tags'] : []), 'Taken', 'Success'], [...rows].reverse().map((r) => ({ cells: [`${r.year}`, n(r.hunters), ...(rows.some((x) => isNum(x.tags)) ? [n(r.tags)] : []), n(r.taken), r.hunters === 0 ? 'No hunters' : isNum(r.success_pct) ? `${r.success_pct}%` : 'Not published'] })), 'Harvest by year'),
    }, big));
  }
  if (only || out.length <= 2) return out.join('');
  return `${out.slice(0, 2).join('')}<details class="small ox-left"><summary>${out.length - 2} more harvest ${out.length === 3 ? 'chart' : 'charts'} by year</summary>${out.slice(2).join('')}</details>`;
}

/* ------------------------------------------------------------ the whole -- */

/** The one sentence at the top: the result at the hunter's points, else the whole group's. */
export function headline(g, y, points) {
  if (isNum(points) && y.levels.length) {
    for (const sub of subsOf(y)) {
      const list = y.levels.filter((l) => l.sub === sub);
      const i = levelAt(list, points);
      if (i >= 0) return `${list[i].label === String(points) ? '' : `Your ${points} points are on the “${list[i].label}” line. `}${cap(levelWords(g, list[i], y))}`;
    }
    if (y.levels.some((l) => l.weighted)) return 'This draw counts preference and weighted points apart. Tap your own column below.';
    return `The ${y.year} table has no line for ${points === 1 ? '1 point' : `${points} points`}.`;
  }
  if (y.applicants === 0) return `No one applied in this group in ${y.year}.`;
  const who = g.res === 'both' ? people(g, y.applicants) : `${g.res === 'R' ? 'resident' : 'nonresident'} ${people(g, y.applicants)}`;
  if (!isNum(y.applicants)) return `The agency does not print how many applied in ${y.year}.`;
  return `${y.year}: ${n(y.applicants)} ${g.countWord === 'applications' ? '' : 'first-choice '}${who}. ${isNum(y.drawn) ? `${n(y.drawn)} drew${y.pct !== null ? `: ${pctWords(y)}` : ''}.` : y.pct !== null || y.printed ? `The agency’s percent: ${pctWords(y)}.` : y.levels.some((l) => l.drawn > 0) ? 'How many of them drew is not published as one total. The chart below has who drew at each point level.' : 'How many drew is not published.'}${isFew(y.applicants) ? ' Few applicants, so the percent says little.' : ''}`;
}

const ORDER = ['R', 'NR'];
/** Everything but the dialog. `extra`: { harvest, pointsFrom }. '' when no group has a year. */
export function renderBody(model, state, extra = {}) {
  const { g, y } = current(model, state);
  const taken = harvestFig(extra.harvest) + harvestYearsFigs(extra.harvestYears, state);
  if (!g || !y) return taken;
  const resHas = ORDER.filter((r) => model.groups.some((x) => x.res === r && x.years.length));
  const pools = groupsFor(model, state.res);
  const usesPoints = model.groups.some((x) => x.years.some((z) => z.levels.length));
  const ctl = [];
  if (resHas.length) ctl.push(`<div class="ox-ctl"><span class="ox-lab">Residency</span><div class="ox-seg" role="group" aria-label="Residency">${ORDER.map((r) => btn('res', r, r === 'R' ? 'Resident' : 'Nonresident', r === state.res)).join('')}</div></div>`);
  else ctl.push('<p class="small ox-both">The agency prints residents and nonresidents together for this hunt.</p>');
  if (pools.length > 1) ctl.push(`<div class="ox-ctl"><span class="ox-lab">Drawing</span><div class="ox-chips" role="group" aria-label="Drawing">${pools.map((x) => btn('gid', x.id, esc(poolLabel(x)), x.id === g.id)).join('')}</div></div>`);
  ctl.push(`<div class="ox-ctl"><span class="ox-lab">Draw year</span><div class="ox-chips" role="group" aria-label="Draw year">${g.years.map((x) => btn('year', x.year, x.year, x.year === y.year)).join('')}</div></div>`);
  if (usesPoints) ctl.push(`<div class="ox-ctl"><label class="ox-lab" for="ox-pts">Your points</label><div class="ox-step"><button type="button" data-ox="less" data-key="less" aria-label="One point less">−</button><input id="ox-pts" data-key="pts" inputmode="decimal" autocomplete="off" maxlength="6" placeholder="–" value="${isNum(state.points) ? state.points : ''}"><button type="button" data-ox="more" data-key="more" aria-label="One point more">+</button></div>${getYours(model.st)}<span class="small">${extra.pointsFrom || 'Only for this page. <a href="/points/">Save them in My Points</a>'}</span></div>`);
  const other = resHas.length && !model.groups.some((x) => x.res === state.res && x.years.length) ? `<p class="small">HuntPlan has no figures for ${RES[state.res].toLowerCase()} here. ${esc((model.groups.find((x) => x.res === state.res && x.reason) || {}).reason || '')}</p>` : '';
  const low = y.lowPrinted || y.lowAgency || (isNum(y.low) ? String(y.low) : '');
  const facts = [[cap(g.countWord), n(y.applicants)], [y.tagsFor ? `Tags (${y.tagsFor})` : 'Tags', n(y.tags)], ['Drew', n(y.drawn)], [y.source === 'computed' ? 'Percent (drew ÷ applied)' : 'Percent (agency)', pctWords(y)], ...(low ? [['Lowest points that drew (can be one lucky hunter)', low]] : []), ...(isNum(y.target) ? [['Target points', n(y.target)]] : [])];
  const levels = subsOf(y).map((s) => levelFig(model, state, s, false)).join('');
  const both = !levels && g.res !== 'both' ? model.groups.find((x) => x.res === 'both' && !x.pool && x.years.some((z) => z.year === y.year && z.levels.length)) : null;
  const notes = [...new Set([...(y.lowWords ? [y.lowWords] : []), ...(y.lowAgency && isNum(y.low) && y.lowAgency !== String(y.low) ? [`The agency’s own lowest-level cell says ${y.lowAgency}. The lowest level where anyone drew is ${y.low}.`] : []), ...y.notes, g.countNote, y.source === 'computed' ? 'Percent worked out by HuntPlan: drew ÷ first-choice applicants. Not published by the agency.' : ''])].filter(Boolean);
  const lines = y.lines.filter((l) => l.line || l.url);
  return `<div class="ox-controls">${ctl.join('')}</div>${other}
<p class="ox-head" role="status">${esc(headline(g, y, state.points))}</p>
<dl class="pro-stats">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
${levels || (both ? `<div class="ox-one"><p>The agency’s table by points for ${y.year} counts residents and nonresidents together.</p>${btn('gid', both.id, 'Show the chart by points', false, ' class="btn btn-sm btn-accent"')}</div>` : usesPoints ? `<p class="ox-one">No figures by point level for this group in ${y.year}.</p>` : '')}${yearFigs(model, state, false)}${poolFig(model, state)}${taken}
${notes.length ? `<ul class="small ox-notes">${notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}${g.reason ? `<p class="small">${esc(g.reason)}</p>` : ''}
${lines.length ? `<details class="small"><summary>Agency lines for ${y.year} (${lines.length})</summary><p>The rows of the agency’s report behind these figures, without its column headings. The charts above explain them.</p>${lines.map((l) => `<p class="small">${l.url ? `<a href="${esc(l.url)}" rel="noopener">${esc(l.file || 'Agency file')}</a>` : esc(l.file || '')}${l.page != null ? `, page ${esc(l.page)}` : ''}${readableLine(l.line).text ? `<code class="agency-line">${esc(readableLine(l.line).text)}</code>` : ''}</p>`).join('')}</details>` : ''}
<p class="small"><strong>${PROMISE}</strong> The number of applicants and tags changes every year.</p>`;
}

/** One figure alone, larger (the dialog). */
export function renderFigure(model, state, id, extra = {}) {
  if (id === 'harvest') return harvestFig(extra.harvest, true);
  if (id.startsWith('hy-')) return harvestYearsFigs(extra.harvestYears, state, true, id);
  if (id === 'pools') return poolFig(model, { ...state, dialog: 'pools-big' });
  if (id.startsWith('levels')) { const { y } = current(model, state); const sub = subsOf(y).find((s) => `levels${s ? `-${s}` : ''}` === id); return sub === undefined ? '' : levelFig(model, state, sub, true); }
  return yearFigs(model, state, true, id);
}

/** Put the charts into `root` and keep them live. opts: { res, points, pointsFrom, harvest, onRes, onYear }. */
export function mountOdds(root, model, opts = {}) {
  let state = newState(model, opts);
  let extra = { harvest: opts.harvest, harvestYears: opts.harvestYears, pointsFrom: opts.pointsFrom };
  root.innerHTML = '<div class="ox-body"></div><dialog class="ox-dialog" aria-label="Larger chart"><button type="button" class="btn btn-ghost btn-sm" data-ox="close" data-key="close">Close</button><div class="ox-big"></div></dialog>';
  const [body, dialog] = [root.querySelector('.ox-body'), root.querySelector('dialog')];
  const bigBox = dialog.querySelector('.ox-big');
  const draw = () => {
    const box = state.dialog ? dialog : root;
    const key = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const open = new Set([...body.querySelectorAll('details[open][data-table]')].map((d) => d.dataset.table));
    body.innerHTML = renderBody(model, state, extra);
    for (const d of body.querySelectorAll('details[data-table]')) if (open.has(d.dataset.table)) d.open = true;
    bigBox.innerHTML = state.dialog ? renderFigure(model, state, state.dialog, extra) : '';
    if (key) { const el = [...box.querySelectorAll('[data-key]')].find((x) => x.dataset.key === key); if (el) el.focus({ preventScroll: true }); }
    if (opts.onYear) opts.onYear(state.year);
  };
  const set = (change) => { state = choose(model, state, change); draw(); };
  const setPoints = (v) => { extra = { ...extra, pointsFrom: '' }; set({ points: v }); };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ox]');
    if (!b) return;
    const v = b.dataset.v;
    if (b.dataset.ox === 'res') { set({ res: v }); if (opts.onRes) opts.onRes(v); }
    else if (b.dataset.ox === 'gid') { const g = model.groups.find((x) => x.id === v); const res = g && g.res !== 'both' && g.res !== state.res ? g.res : null; if (res && opts.onRes) opts.onRes(res); state = res ? { ...state, res } : state; set({ gid: v }); }
    else if (b.dataset.ox === 'year') set({ year: Number(v) });
    else if (b.dataset.ox === 'tap') { const [id, yr] = v.split(':'); set({ tap: { ...state.tap, [id]: Number(yr) } }); } // the page stays where it is
    else if (b.dataset.ox === 'mode') set({ mode: v });
    else if (b.dataset.ox === 'series') set({ off: state.off.includes(v) ? state.off.filter((x) => x !== v) : [...state.off, v] });
    else if (b.dataset.ox === 'less') setPoints(isNum(state.points) && state.points >= 1 ? Math.round((state.points - 1) * 1000) / 1000 : 0);
    else if (b.dataset.ox === 'more') setPoints(isNum(state.points) ? Math.min(99, Math.round((state.points + 1) * 1000) / 1000) : 0);
    else if (b.dataset.ox === 'expand') { state = { ...state, dialog: v }; draw(); dialog.showModal(); }
    else if (b.dataset.ox === 'close') dialog.close();
  });
  dialog.addEventListener('close', () => { const id = state.dialog; state = { ...state, dialog: null }; bigBox.innerHTML = ''; const b = body.querySelector(`[data-ox="expand"][data-v="${CSS.escape(id || '')}"]`); if (b) b.focus({ preventScroll: true }); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  root.addEventListener('change', (e) => {
    if (e.target.id !== 'ox-pts') return;
    const t = e.target.value.trim();
    // After the focus has moved on, so the redraw can put it back on the control the hunter tabbed to.
    setTimeout(() => setPoints(/^\d{1,2}(\.\d{1,3})?$/.test(t) ? Number(t) : null));
  });
  const look = (el, i, keep) => {
    const id = el.dataset.cols;
    const { g, y } = current(model, state);
    const sub = subsOf(y).find((s) => `levels${s ? `-${s}` : ''}` === id);
    const list = y.levels.filter((l) => l.sub === sub);
    const at = Math.max(0, Math.min(list.length - 1, i));
    if (keep) state = { ...state, at: { ...state.at, [id]: at } };
    [...el.children].forEach((c, k) => c.classList.toggle('is-sel', k === at));
    const words = levelWords(g, list[at], y);
    el.setAttribute('aria-valuenow', at);
    el.setAttribute('aria-valuetext', words);
    el.closest('.ox-fig').querySelector('[data-read]').textContent = words;
  };
  const under = (el, x) => { const r = el.getBoundingClientRect(); return Math.floor(((x - r.left) / r.width) * el.children.length); };
  root.addEventListener('pointermove', (e) => { const el = e.target.closest('[data-cols]'); if (el) look(el, under(el, e.clientX), false); });
  root.addEventListener('pointerdown', (e) => { const el = e.target.closest('[data-cols]'); if (el) look(el, under(el, e.clientX), true); });
  root.addEventListener('keydown', (e) => {
    const el = e.target.closest('[data-cols]');
    if (!el) return;
    const now = Number(el.getAttribute('aria-valuenow'));
    const to = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: el.children.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    look(el, to, true);
  });
  draw();
  return { setRes: (res) => { if (res !== state.res) set({ res }); }, setPoints: (points, pointsFrom) => { extra = { ...extra, pointsFrom }; set({ points }); }, state: () => state };
}

export { harvestRows };
