// Paid panel on the western states' hunt pages (/<slug>/hunts/<code>/, rendered by functions/[state]/hunts/[code].js).
//   <section id="hunt-paid" data-state data-hunt-code data-year data-agency>  → GET /api/w/hunt?state=&code=
// The API decides entitlement server-side (all-states plan). Locked, signed out or offline: the Pro lock stays,
// with wording for each case. Values are shown exactly as the agency's records hold them:
//   - the agency's counts and its published odds (odds_pct_published) first;
//   - drawn_pct_computed only as a second figure, always with its computed_label;
//   - a record with no odds shows its no_odds_reason sentence;
//   - residency "combined" (the agency publishes residents and nonresidents only together) stays one row.
// Nothing is estimated or filled in: a missing value reads "Not published".

import { api, esc, getMe } from './lib.js';
import { readableLine } from './readable-line.js';
import { harvestYearsBlock } from './harvest-years.js';
import { mountCharts, panelBody } from './odds-mount.js';
import { harvestRows, hunterWords, westernModel } from './odds-model.js';
import { focusTables, levelLabel, levelOrder, levelPools, pctText, statTiles } from './huntpage-charts.js';

const NP = 'Not published';
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && (v.trim() === '' || /^n\/?a$/i.test(v.trim())));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const flat = (v) =>
  Object.entries(v)
    .filter(([, x]) => !blank(x) && typeof x !== 'object')
    .map(([k, x]) => `${k.replace(/_/g, ' ')} ${isNum(x) ? x.toLocaleString('en-US') : x}`)
    .join(', ');
const int = (v) => (isNum(v) ? Math.round(v).toLocaleString('en-US') : blank(v) ? NP : v && typeof v === 'object' ? esc(flat(v) || NP) : esc(v));
const pct = (v, drawn) => (isNum(v) ? pctText(v, drawn, 2) : blank(v) ? NP : esc(v));
const txt = (v) => (blank(v) ? NP : esc(typeof v === 'object' ? flat(v) || NP : v));
const RES = { R: 'Residents', NR: 'Nonresidents', combined: 'Residents and nonresidents (published together)' };
const RES_WORD = { resident: 'Residents', nonresident: 'Nonresidents', combined: 'Residents and nonresidents (published together)' };

const table = (head, rows) =>
  rows.length
    ? `<div class="table-scroll"><table class="table table-compact"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr${r.yr ? ` data-yr="${esc(r.yr)}"` : ''}>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`
    : '';
const section = (title, inner) => (inner ? `<section class="paid-block"><h3>${esc(title)}</h3>${inner}</section>` : '');
const small = (t) => (blank(t) ? '' : `<p class="small">${esc(t)}</p>`);
// Alaska prints some odds as words, not a number ("<1"): shown as printed.
const oddsWords = (o) => (blank(o.odds_pct_published_text) || /^[\d.]+%?$/.test(o.odds_pct_published_text) ? null : `${o.odds_pct_published_text}`.replace(/(\d)$/, '$1%'));
const nobody = (o) => o.applicants === 0 || o.applicants_first_choice === 0;
// Some agencies print 100% or 0% on a line nobody applied for: that is no result.
const odds = (o, drawn) => (nobody(o) ? 'No one applied' : oddsWords(o) ? esc(oddsWords(o)) : pct(o.odds_pct_published, drawn));
const hasOdds = (o) => isNum(o.odds_pct_published) || !!oddsWords(o);
/** The file name an agency's document has, without the folders it is kept in here. */
const fileName = (f) => String(f).split('/').pop();
const srcLine = (s) => {
  if (!s || typeof s !== 'object') return '';
  const where = [s.file && fileName(s.file), s.page != null ? `page ${s.page}` : null].filter(Boolean).join(', ');
  const line = readableLine(s.line || s.total_line || s.quote).text;
  return `<p class="small">Source: ${esc(where)}${line ? `<code class="agency-line">${esc(line)}</code>` : ''}</p>`;
};

/* ---------------------------------------------------------------- odds -- */

function pointLevels(o) {
  const bpl = Array.isArray(o.by_point_level) ? o.by_point_level : [];
  if (!bpl.length) return '';
  const anyComputed = bpl.some((r) => isNum(r.drawn_pct_computed));
  const weighted = bpl.some((r) => r.extra && isNum(r.extra.weighted_points));
  const pools = levelPools(bpl);
  const pooled = pools.length > 1;
  const h = [...(pooled ? ['Pool'] : []), 'Point level', ...(weighted ? ['Weighted points'] : []), 'Applicants', 'Drew', 'Odds (agency)', ...(anyComputed ? ['Worked out by HuntPlan'] : [])];
  const rows = pools.flatMap(([pool, list]) =>
    [...list]
      .sort((a, b) => levelOrder(b) - levelOrder(a))
      .map((r) => [...(pooled ? [txt(pool)] : []), esc(levelLabel(r)), ...(weighted ? [int(r.extra && r.extra.weighted_points)] : []), int(r.applicants), int(r.drawn), odds(r, r.drawn), ...(anyComputed ? [pct(r.drawn_pct_computed, r.drawn)] : [])])
  );
  return `<details><summary>By point level (${bpl.length} ${bpl.length === 1 ? 'row' : 'rows'})</summary>${table(h, rows)}${anyComputed ? small(o.computed_label) : ''}</details>`;
}

/** Which draw a record is, when an agency runs several for one group (Wyoming's random and special price draws). */
const poolName = (o) => {
  const name = String((!blank(o.pool) && o.pool) || (typeof o.drawing === 'string' && o.drawing) || (o.extra && typeof o.extra.drawing === 'string' && o.state === 'WY' && o.extra.drawing) || '').trim();
  return name.replace(/^(non-?)?residents?\b\s*/i, '').replace(/^(\w)/, (c) => c.toUpperCase());
};
const headOf = (group, o) => `${esc(group)}${poolName(o) ? ` · ${esc(poolName(o))}` : ''}`;

function oddsRecord(o) {
  const head = headOf(RES[o.residency] || o.residency, o);
  // A record with a reason instead of odds can still hold the agency's counts (California prints who applied, never
  // who drew): the reason first, then what is published.
  const reason = !blank(o.no_odds_reason);
  const counts = [o.applicants_first_choice, o.tags_available, o.tags_drawn_first_choice].some(isNum);
  const computed = isNum(o.drawn_pct_computed) && !reason;
  const out = [`<h4>${head}</h4>`];
  if (reason) out.push(`<p>${esc(hunterWords(o.no_odds_reason))}</p>`);
  if (!reason || counts) {
    const drew = o.tags_drawn_first_choice;
    const tiles = [['Applied (1st choice)', int(o.applicants_first_choice)]];
    const total = o.extra && o.extra.total_quota; // Colorado prints the hunt's quota, not the tags in the draw
    tiles.push(isNum(o.tags_available) || !isNum(total) ? ['Tags', int(o.tags_available)] : ['Total quota', int(total)]);
    if (!reason || isNum(drew)) tiles.push(['Drew (1st choice)', int(drew)]);
    if (!reason) tiles.push(['Odds (agency)', odds(o, drew), hasOdds(o)]);
    if (computed) tiles.push(['Worked out by HuntPlan', pct(o.drawn_pct_computed, drew), !hasOdds(o)]);
    if (!blank(o.lowest_point_level_drawn)) tiles.push(['Lowest point level drawn', int(o.lowest_point_level_drawn)]);
    out.push(statTiles(tiles));
  }
  if (computed) out.push(small(o.computed_label || 'Worked out by HuntPlan from the agency’s counts. Not published by the agency.'));
  if (!reason || counts) out.push(pointLevels(o));
  const notes = o.extra && Array.isArray(o.extra.notes) ? o.extra.notes : [];
  if (notes.length) out.push(`<details class="small"><summary>How to read these figures</summary><ul class="small">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></details>`);
  if (o.extra && !blank(o.extra.drawn_pct_computed_null_reason) && !computed && !reason) out.push(small(o.extra.drawn_pct_computed_null_reason));
  const lines = Array.isArray(o.source_lines) ? o.source_lines : [];
  if (lines.length) out.push(`<details class="small"><summary>Agency lines (${lines.length})</summary>${lines.map(srcLine).join('')}</details>`);
  return out.join('');
}

function oddsBlocks(odds) {
  const years = [...new Set(odds.map((o) => o.odds_year ?? o.year))].sort((a, b) => (Number(b) || 0) - (Number(a) || 0));
  return years
    .map((y) => {
      const recs = odds
        .filter((o) => (o.odds_year ?? o.year) === y)
        .sort((a, b) => ['R', 'NR', 'combined'].indexOf(a.residency) - ['R', 'NR', 'combined'].indexOf(b.residency));
      const seen = new Set();
      const uniq = recs.filter((o) => {
        const k = JSON.stringify([o.residency, o.pool, o.no_odds_reason, o.applicants_first_choice, o.odds_pct_published, o.tags_drawn_first_choice]);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      return section(y == null ? 'Draw odds' : `Draw odds · ${y} draw`, uniq.map(oddsRecord).join(''));
    })
    .join('');
}

/* ------------------------------------------------------------- history -- */

function historyBlock(history) {
  if (!history.length) return '';
  const parts = history.map((h) => {
    const years = Array.isArray(h.years) ? [...h.years].sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0)) : [];
    if (!years.length) return '';
    // Columns only some agencies print show up only where one does.
    const cols = [
      ['Year', (y) => esc(y.year), true],
      ['Draw', (y) => txt(y.draw), years.some((y) => !blank(y.draw))],
      ['Applicants', (y) => int(y.applicants), true],
      ['Tags', (y) => int(y.tags), true],
      ['Tags are for', (y) => txt(typeof y.tags_scope === 'string' ? y.tags_scope.replace(/_/g, ' ') : null), years.some((y) => !blank(y.tags_scope))],
      ['Drew', (y) => int(y.drawn), true],
      ['Odds (agency)', (y) => odds(y, y.drawn), years.some(hasOdds)],
      ['Lowest point level drawn', (y) => int(blank(y.lowest_point_level_drawn) ? y.lowest_point_level_drawn_printed : y.lowest_point_level_drawn), years.some((y) => !blank(y.lowest_point_level_drawn) || !blank(y.lowest_point_level_drawn_printed))],
      ['As printed', (y) => txt(y.drawn_out_at_printed), years.some((y) => !blank(y.drawn_out_at_printed))],
    ].filter((c) => c[2]);
    const rows = years.map((y) => Object.assign(cols.map((c) => c[1](y)), { yr: y.year }));
    const first = years[0] || {};
    const meaning = [first.applicants_meaning && `Applicants: ${first.applicants_meaning}.`, first.tags_meaning && `Tags: ${first.tags_meaning}.`, first.drawn_meaning && `Drew: ${first.drawn_meaning}.`].filter(Boolean).join(' ');
    return `<h4>${headOf(RES_WORD[h.residency] || h.residency || 'All applicants', h)}</h4>${table(cols.map((c) => c[0]), rows)}${small(meaning)}${small([].concat(h.match_basis || []).join('; '))}`;
  });
  return section('Draw history', parts.join(''));
}

/* ------------------------------------------------------------- harvest -- */

const label = (k) => k.replace(/^harvest_?/, '').replace(/_/g, ' ').trim();

function harvestBlock(f) {
  if (!f || typeof f !== 'object') return '';
  const keys = Object.keys(f).filter((k) => /^harvest/.test(k));
  if (!keys.length) return '';
  const out = [];
  const year = f.harvest_success_year ?? f.harvest_year;
  const h = f.harvest;
  if (h && typeof h === 'object' && !Array.isArray(h)) {
    const rows = [
      ['Year', txt(h.year)],
      ['Hunters', int(h.hunters)],
      ['Animals taken', int(h.harvest)],
      ['Success', pct(h.success_pct)],
      ...(h.hunter_days !== undefined ? [['Hunter days', int(h.hunter_days)]] : []),
      ...(h.average_days !== undefined ? [['Average days', txt(h.average_days)]] : []),
      ...(h.by_sex_or_age && typeof h.by_sex_or_age === 'object' ? [['By sex or age', esc(Object.entries(h.by_sex_or_age).map(([k, v]) => `${k} ${v}`).join(', '))]] : []),
    ];
    out.push(`<dl class="facts facts-tight">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>${small(h.match ? `Matched: ${h.match}` : '')}${srcLine(h.source)}`);
  }
  if (!blank(f.harvest_success_published)) out.push(`<p><strong>Success rate (as published${year ? `, ${esc(year)}` : ''}):</strong> ${isNum(f.harvest_success_published) ? pct(f.harvest_success_published) : txt(f.harvest_success_published)}</p>`);
  if (isNum(f.harvest_success_worked_out)) out.push(`<p><strong>Success rate (worked out${year ? `, ${esc(year)}` : ''}):</strong> ${pct(f.harvest_success_worked_out)}</p>`);
  if (Array.isArray(f.harvest_lines) && f.harvest_lines.length > 1) { // Wyoming: a line for each area, residency and kind of deer
    const RES = { all: 'Everyone', R: 'Residents', NR: 'Nonresidents' };
    out.push(table(['Hunt area', 'Hunters', 'Taken', 'Hunter days', 'Success'], f.harvest_lines.map((l) => [
      esc([l.area, l.kind, l.residency !== 'all' && RES[l.residency]].filter(Boolean).join(' · ')), int(l.hunters), int(l.taken), int(l.days), l.hunters ? pct(l.success_pct) : 'No hunters',
    ])));
  }
  if (f.harvest_antler_points) out.push(`<p class="small"><strong>Antler points:</strong> ${esc(Object.entries(f.harvest_antler_points).map(([k, v]) => `${k} ${v}`).join(', '))}</p>`);
  const shown = new Set(['harvest', 'harvest_success_published', 'harvest_success_worked_out', 'harvest_lines', 'harvest_total', 'harvest_antler_points', ...(isNum(f.harvest_success_worked_out) ? ['harvest_success_published_reason', 'harvest_year'] : [])]);
  for (const k of keys) {
    if (shown.has(k)) continue;
    const v = f[k];
    // The year is on the success line; the other two are notes about our copy of the file.
    if (blank(v) || (/_year$/.test(k) && !blank(f.harvest_success_published)) || /_as_stored_by_|_found_in_/.test(k)) continue;
    if (/source$/.test(k) && typeof v === 'object') out.push(srcLine(v));
    else if (/reason$|note$/.test(k) && typeof v === 'string') out.push(small(v));
    else if (typeof v !== 'object') out.push(`<p class="small"><strong>${esc(label(k))}:</strong> ${esc(v)}</p>`);
  }
  return section('Harvest', out.join(''));
}

/* ------------------------------------------------------------ withheld -- */

// Agency text left off the free page because it prints a paid figure (src/western-fields.mjs withholdPaidText),
// kept verbatim on the paid record's `withheld` list with its source: a quoted line, a sentence of the agency's
// prose, or a whole field (California's quota-filled date and the agency-texts-disagree note).
const where = (s) => (s && typeof s === 'object' ? [s.file && fileName(s.file), s.page != null ? `page ${s.page}` : null, s.sheet, s.table].filter((x) => !blank(x)).join(', ') : '');

function fieldValue(v, key) {
  if (blank(v)) return '';
  if (typeof v !== 'object') return `<p class="small"><strong>${esc(String(key).replace(/_/g, ' '))}:</strong> ${esc(v)}</p>`;
  if (Array.isArray(v)) return v.map((x) => fieldValue(x, key)).join('');
  const parts = [];
  for (const [k, x] of Object.entries(v)) {
    if (blank(x) || /^_/.test(k)) continue;
    if ((k === 'source' || /_source$/.test(k)) && typeof x === 'object' && !Array.isArray(x)) parts.push(srcLine(x));
    else if (/^(note|plain_words|text)$/.test(k) && typeof x === 'string') parts.push(`<p>${esc(x)}</p>`);
    else if (!['file', 'page', 'url'].includes(k)) parts.push(fieldValue(x, k));
  }
  if (v.file || v.url) parts.push(srcLine(v));
  return parts.join('');
}

function withheldBlock(list) {
  if (!Array.isArray(list) || !list.length) return '';
  const items = list.map((w) => {
    const src = where(w.source);
    const from = src ? `<p class="small">Source: ${esc(src)}</p>` : '';
    if (w.kind === 'field') {
      const key = (w.paths && w.paths[0] ? w.paths[0].split('.').pop() : '').replace(/\[\d+\]$/, '');
      return `<li>${fieldValue(w.value, key)}${w.value && typeof w.value === 'object' && (w.value.source || w.value.file) ? '' : from}</li>`;
    }
    return `<li>${w.kind === 'sentence' ? `<p>${esc(w.text)}</p>` : `<code class="agency-line">${esc(w.text)}</code>`}${from}</li>`;
  });
  return section('Agency text with draw figures', `<p class="small">These lines and sentences print draw or harvest figures, so the free page leaves them out. They are shown here as the agency printed them.</p><ul class="source-list">${items.join('')}</ul>`);
}

/* --------------------------------------------------------------- panel -- */

/** Fill the mount point with the paid panel (exported for tests). */
export function render(el, data) {
  const h = data.hunt || {};
  const odds = Array.isArray(h.odds) ? h.odds : [];
  const history = Array.isArray(h.history) ? h.history : [];
  const agency = el.dataset.agency || 'the agency';
  const inner = [oddsBlocks(odds), historyBlock(history), harvestBlock(h.features), harvestYearsBlock(h.features && h.features.harvest_by_year), withheldBlock(h.withheld)].filter(Boolean).join('');
  const model = westernModel(h);
  const harvest = harvestRows(h.features);
  const body = panelBody(harvest || (h.features && h.features.harvest_by_year) || model.groups.some((g) => g.years.length), inner);
  el.innerHTML = focusTables(`<section class="paid-panel" aria-labelledby="paid-h"><div class="pro-lock-head"><span class="pill pill-pro">Pro</span><h2 id="paid-h">Draw odds, history and harvest</h2></div>
${body || `<p>${NP} by ${esc(agency)}: no draw or harvest figures for this hunt in HuntPlan's data.</p>`}
<p class="small">Odds are ${esc(agency)}'s own figures from past draws, not a promise of a tag. Confirm with the agency before applying.</p></section>`, 'Pro table');
  mountCharts(el, model, { harvest, harvestYears: h.features && h.features.harvest_by_year, name: h.name || '', tags: h.tags && typeof h.tags.total === 'number' ? h.tags.total : null });
}

async function lock(el, r) {
  const cta = el.querySelector('.pro-lock-cta span');
  if (!cta) return;
  if (r && r.offline) {
    cta.textContent = 'Subscriber data could not be loaded right now. Please try again later.';
    return;
  }
  const me = await getMe();
  if (me) {
    cta.textContent = 'Your account does not include this state yet. The all-states plan includes it.';
    const signIn = el.querySelector('.pro-lock a[href="/account/"]');
    if (signIn) signIn.remove();
  }
}

async function init(el) {
  const { state, huntCode } = el.dataset;
  if (!state || !huntCode) return;
  // The Pro panel is asked for only when this account has the state, so a free visit makes no refused request.
  const me = await getMe();
  if (!me || !me.access || (me.access.western || {})[state] !== 'included') return lock(el, null);
  const r = await api(`/api/w/hunt?${new URLSearchParams({ state, code: huntCode })}`);
  if (r.ok && r.data && r.data.paid && r.data.access === 'included' && r.data.hunt) return render(el, r.data);
  return lock(el, r);
}

const el = typeof document !== 'undefined' ? document.getElementById('hunt-paid') : null;
if (el) init(el);
