// Paid panels on static hunt pages (/<state>/hunts/<code>/) and the Premium Hunts page.
//   <div id="hunt-paid" data-state data-hunt-code data-year>  → GET /api/hunt?state=&code=&year=
//   <div id="premium-paid" data-state>                         → GET /api/premium-hunts?state=
// The API decides entitlement server-side. When it says "locked" (or is unreachable) the static Pro lock stays,
// with wording for signed-out vs signed-in users. Values are shown exactly as the data holds them: a value the
// agency did not publish reads "Not published", never 0. HuntPlan's own projections and worked-out percents keep
// the app's labels so they are never mistaken for agency numbers.

import { api, esc, getMe } from './lib.js';
import { chartCard, oddsColumns, yearLines } from './charts.js';

const NP = 'Not published';
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && (v.trim() === '' || /^n\/?a$/i.test(v.trim())));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const int = (v) => (isNum(v) ? Math.round(v).toLocaleString('en-US') : blank(v) ? NP : esc(v));
const pct = (v) => (isNum(v) ? `${v.toFixed(v % 1 === 0 ? 0 : 1)}%` : blank(v) ? NP : esc(v));
const frac = (v) => (isNum(v) ? pct(v * 100) : blank(v) ? NP : esc(v));
const txt = (v) => (blank(v) ? NP : esc(v));

const table = (head, rows, cls = '') =>
  rows.length
    ? `<div class="table-scroll"><table class="table table-compact ${cls}"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr${r.cls ? ` class="${r.cls}"` : ''}>${(r.cells || r).map((c) => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`
    : '';
const section = (title, inner, note = '') => (inner ? `<section class="paid-block"><h3>${esc(title)}</h3>${inner}${note ? `<p class="small">${note}</p>` : ''}</section>` : '');

/* ------------------------------------------------------------ hunt panel -- */

function firstChoiceYears(d) {
  const years = new Set();
  for (const k of Object.keys(d)) {
    const m = /^(?:resident|nonResident)?[Ff]irstChoice(?:Applicants|Drawn|DrawOdds)(\d{4})$/.exec(k);
    if (m && (isNum(d[k]) || blank(d[k]) === false)) years.add(m[1]);
  }
  return [...years].sort().reverse().filter((y) => ['residentFirstChoiceApplicants', 'firstChoiceApplicants'].some((p) => isNum(d[p + y])));
}

function firstChoiceBlock(d, state) {
  const out = [];
  for (const y of firstChoiceYears(d)) {
    const printed = y === '2026' ? d.drawOddsPrintedPct2026 : null;
    const worked = y === '2026' ? d.drawnPctWorkedOut2026 : null;
    const row = (label, p, key) => {
      const cells = [label, int(d[`${p}Applicants${y}`]), int(d[`${p}Drawn${y}`]), frac(d[`${p}DrawOdds${y}`])];
      if (printed) cells.push(pct(printed[key]));
      if (worked) cells.push(pct(worked[key]));
      return cells;
    };
    const head = ['Who', 'Applied (1st choice)', 'Drew', 'Drew ÷ applied'];
    if (printed) head.push(state === 'idaho' ? "IDFG's printed %" : 'Printed %');
    if (worked) head.push('Worked out by HuntPlan');
    const has = (p) => isNum(d[`${p}Applicants${y}`]) || isNum(d[`${p}Drawn${y}`]);
    const rows = [['Residents', 'residentFirstChoice', 'Resident'], ['Nonresidents', 'nonResidentFirstChoice', 'Nonresident'], ['All applicants', 'firstChoice', 'All']]
      .filter(([, p]) => has(p))
      .map(([label, p, key]) => row(label, p, key));
    if (!rows.length) continue;
    const notes = [];
    if (printed && printed.label) notes.push(`${esc(printed.label)}.`);
    if (worked && worked.computed_label) notes.push(esc(worked.computed_label));
    out.push(section(`${y} first-choice draw`, table(head, rows), notes.join(' ')));
  }
  return out.join('');
}

function pointBlocks(d) {
  const p = d.projected2027ByResidency;
  if (!p || typeof p !== 'object') return '';
  const out = [];
  for (const res of ['Resident', 'Nonresident']) {
    const r = p[res];
    if (!r || !r.pointBased || !Array.isArray(r.oddsByPoint2026) || !r.oddsByPoint2026.length) continue;
    const target = r.targetPointLevel;
    const fifty = r.fiftyPercentPointLevel;
    const rows = [...r.oddsByPoint2026]
      .sort((a, b) => b.points - a.points)
      .map((x) => ({
        cls: target && x.points === target.points ? 'is-target' : '',
        cells: [`${esc(x.points)} pt${x.points === 1 ? '' : 's'}${target && x.points === target.points ? ' <span class="chip chip-sm">Target</span>' : ''}`, int(x.applicants), int(x.drawn), pct(x.oddsPct), x.projected2027Range && x.projected2027Range.label ? esc(x.projected2027Range.label) : '—'],
      }));
    const chart = chartCard({
      title: `Odds climb with points: ${res === 'Resident' ? 'residents' : 'nonresidents'}`,
      sub: 'Percent of first-choice applicants who drew in 2026, by points held',
      level: 'h4',
      body: oddsColumns(r.oddsByPoint2026.map((x) => ({ points: x.points, pct: x.oddsPct, target: !!target && x.points === target.points }))),
    });
    const facts = [];
    if (target) facts.push(`<strong>${esc(res)} target:</strong> ${esc(target.points)} pt${target.points === 1 ? '' : 's'} · ${pct(target.actual2026OddsPct)} in 2026${target.range2027 && target.range2027.label ? ` · 2027 est. ${esc(target.range2027.label)}` : ''}`);
    if (fifty) facts.push(`<strong>50% level:</strong> ${esc(fifty.points)} pt${fifty.points === 1 ? '' : 's'} · ${pct(fifty.actual2026OddsPct)} in 2026${fifty.range2027 && fifty.range2027.label ? ` · 2027 est. ${esc(fifty.range2027.label)}` : ''}`);
    const rules = r.displayRules || {};
    const notes = [rules.targetDefinition, rules.fiftyDefinition, rules.projectionDefinition].filter(Boolean).map(esc).join(' ');
    out.push(section(`2026 draw odds by point level — ${res === 'Resident' ? 'residents' : 'nonresidents'}`, `${facts.length ? `<p>${facts.join('<br>')}</p>` : ''}${chart}${table(['Points', 'Applied', 'Drew', '2026 odds', '2027 estimate*'], rows, 'odds-table')}`, `${notes} *The 2027 figure is a HuntPlan projection, not a published agency number.`));
  }
  return out.join('');
}

function randomBlock(d) {
  const files = d.drawOddsFiles && typeof d.drawOddsFiles === 'object' ? d.drawOddsFiles : {};
  for (const f of Object.values(files))
    for (const rows of Object.values(f || {}))
      for (const row of Array.isArray(rows) ? rows : []) {
        if (row && (isNum(row.residentRandomOddsPctApprox) || isNum(row.nonresidentRandomOddsPctApprox)))
          return section('Random draw chance (approx.)', table(['Who', 'Random chance'], [['Residents', pct(row.residentRandomOddsPctApprox)], ['Nonresidents', pct(row.nonresidentRandomOddsPctApprox)]]), `From the ${esc(row.drawYear || '')} draw file in the app. Approximate, as labelled there.`);
      }
  return '';
}

function secondChoiceBlock(d) {
  const parts = [];
  if (!blank(d.secondChoiceStatus)) parts.push(`<p><strong>Outlook:</strong> ${esc(d.secondChoiceStatus)}</p>`);
  if (!blank(d.secondChoiceNotes)) parts.push(`<p class="small">${esc(d.secondChoiceNotes)}</p>`);
  const sd = d.secondDrawing2026;
  if (sd && typeof sd === 'object') {
    parts.push(`<p><strong>${esc(sd.label || 'Second drawing')}</strong> · tags available ${int(sd.tagsAvailable)} · drawn ${int(sd.tagsDrawnTotal)}</p>`);
    parts.push(table(['Who', 'Applied', 'Drew', 'Printed %'], [
      ['Residents (1st choice)', int(sd.resident && sd.resident.applicants), int(sd.resident && sd.resident.drawn), pct(sd.resident && sd.resident.drawOddsPrinted)],
      ['Nonresidents (1st choice)', int(sd.nonResident && sd.nonResident.applicants), int(sd.nonResident && sd.nonResident.drawn), pct(sd.nonResident && sd.nonResident.drawOddsPrinted)],
      ['All, 1st choice', int(sd.firstChoiceApplicants), int(sd.firstChoiceDrawn), pct(sd.firstChoiceDrawOddsPrinted)],
      [`All, 2nd choice${sd.secondChoiceLabel ? ` (${esc(sd.secondChoiceLabel)})` : ''}`, int(sd.secondChoiceApplicants), int(sd.secondChoiceDrawn), pct(sd.secondChoiceDrawOddsPrinted)],
    ]));
    if (sd.drawnPctWorkedOut && sd.drawnPctWorkedOut.computed_label) parts.push(`<p class="small">Worked out: residents ${pct(sd.drawnPctWorkedOut.Resident)}, nonresidents ${pct(sd.drawnPctWorkedOut.Nonresident)}. ${esc(sd.drawnPctWorkedOut.computed_label)}</p>`);
  }
  return parts.length ? section('Second choice', parts.join('')) : '';
}

function nrGeneralBlock(d) {
  const g = d.nonResidentGeneralDraw2026;
  if (!g || typeof g !== 'object') return '';
  const rows = [];
  for (const u of Array.isArray(g.byUnit) ? g.byUnit : [])
    for (const c of Array.isArray(u.choices) ? u.choices : [])
      rows.push([txt(u.unit), txt(u.drawCode), int(u.tags), txt(c.choice), int(c.applicants), int(c.drawn), pct(c.drawOddsPrinted ?? c.drawOddsPrintedPct ?? c.printedPct)]);
  const src = g.source && g.source.url ? `<a href="${esc(g.source.url)}" rel="noopener">${esc(g.source.file || 'Agency file')}</a>${g.source.published ? ` · ${esc(g.source.published)}` : ''}` : '';
  return section(g.label || 'Nonresident general tag draw', `${g.residentNote ? `<p class="small">${esc(g.residentNote)}</p>` : ''}${table(['Unit', 'Draw code', 'Tags', 'Choice', 'Applied', 'Drew', 'Printed %'], rows)}`, src);
}

function historyBlock(d) {
  const rows = Array.isArray(d.historicDrawTrend) ? [...d.historicDrawTrend].sort((a, b) => a.year - b.year) : [];
  if (!rows.length) return '';
  const body = rows.map((r) => [esc(r.year), int(r.tags), int(r.residentApps), int(r.residentDrawn), pct(r.residentOverallOddsPct), int(r.nonresidentApps), int(r.nonresidentDrawn), pct(r.nonresidentOverallOddsPct), blank(r.targetPoints) ? '—' : esc(r.targetPoints), pct(r.targetOddsPct), isNum(r.randomOddsPct) ? pct(r.randomOddsPct) : '—']);
  const a = d.historicFiveYearAverages;
  if (a) body.push({ cls: 'is-avg', cells: [`Avg${a.years ? ` ${esc(a.years)}` : ''}`, int(a.tags), '', '', pct(a.residentOverallOddsPct), '', '', '', blank(a.targetPoints) ? '—' : esc(a.targetPoints), pct(a.targetOddsPct), isNum(a.randomOddsPct) ? pct(a.randomOddsPct) : '—'] });
  const line = (name, cls, key) => ({ name, cls, points: rows.map((r) => ({ year: Number(r.year), value: r[key] })) });
  const pctOf = (v) => `${v.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
  const chart = chartCard({
    title: 'Odds by year',
    sub: 'Percent of first-choice applicants who drew',
    level: 'h4',
    body: yearLines([line('Residents', 'c-r', 'residentOverallOddsPct'), line('Nonresidents', 'c-nr', 'nonresidentOverallOddsPct')], { format: pctOf, label: 'First-choice odds by year for residents and nonresidents. The table below has every figure.' }),
  });
  return section('Draw history', chart + table(['Year', 'Tags', 'Res. applied', 'Res. drew', 'Res. odds', 'Nonres. applied', 'Nonres. drew', 'Nonres. odds', 'Target pts', 'Target odds', 'Random'], body, 'history-table'), 'First-choice results by year. Odds = drew ÷ applied.');
}

function harvestBlock(d) {
  const rows = Array.isArray(d.successRateRows) ? d.successRateRows : [];
  if (!rows.length && blank(d.successRateLabel) && blank(d.successRateNotes)) return '';
  const head = ['Year', 'Area / weapon', 'Hunters', 'Taken', 'Hunter days', 'Success'];
  const body = rows.map((r) => [blank(r.year) ? '' : esc(r.year), txt([r.area, r.weapon].filter((x) => !blank(x)).join(' · ') || r.huntCode), int(r.hunters), int(r.harvest), int(r.hunterDays ?? r.days), txt(r.successRateLabel ?? (isNum(r.successPct) ? `${r.successPct}%` : null))]);
  const extra = rows
    .map((r) => (r.antlerClasses && typeof r.antlerClasses === 'object' ? Object.entries(r.antlerClasses).map(([k, v]) => `${esc(k)} ${blank(v) ? NP : esc(v)}`).join(' · ') : ''))
    .filter(Boolean);
  return section(
    'Harvest',
    `<p><strong>Success rate:</strong> ${txt(d.successRateLabel)}${!blank(d.successRateSource) ? ` <span class="small">· ${esc(d.successRateSource)}</span>` : ''}</p>${!blank(d.successRateNotes) ? `<p class="small">${esc(d.successRateNotes)}</p>` : ''}${table(head, body)}${extra.length ? `<p class="small">${extra.join('<br>')}</p>` : ''}`
  );
}

function agencyLineBlock(d) {
  const a = d.drawOddsAgencyLine;
  if (!a || typeof a !== 'object') return '';
  return section('Agency draw-odds line', `<p class="small">${a.url ? `<a href="${esc(a.url)}" rel="noopener">${esc(a.file || 'Agency file')}</a>` : esc(a.file || '')}</p>${a.line ? `<code class="agency-line">${esc(a.line)}</code>` : ''}`);
}

function renderHunt(el, data) {
  const h = data.hunt || {};
  const d = h.details || {};
  const state = el.dataset.state;
  const parts = [];
  if (!blank(d.noOddsReason)) parts.push(`<p class="callout">${esc(d.noOddsReason)}</p>`);
  if (d.isGeneral) parts.push('<p class="callout">General season hunt: no controlled draw.</p>');
  parts.push(firstChoiceBlock(d, state));
  parts.push(pointBlocks(d));
  parts.push(randomBlock(d));
  parts.push(secondChoiceBlock(d));
  parts.push(nrGeneralBlock(d));
  parts.push(historyBlock(d));
  parts.push(harvestBlock(d));
  parts.push(agencyLineBlock(d));
  const inner = parts.filter(Boolean).join('');
  el.innerHTML = `<section class="paid-panel" aria-labelledby="paid-h"><div class="pro-lock-head"><span class="pill pill-pro">Pro</span><h2 id="paid-h">Draw odds, history and harvest</h2></div>
${inner || `<p>${NP}: the agency has no draw or harvest figures for this hunt in the ${esc(data.year || '')} data.</p>`}
<p class="small">Data year ${esc(data.year || h.year || '')}${data.verifiedAt ? ` · verified ${esc(String(data.verifiedAt).slice(0, 10))}` : ''}. Confirm with the agency before applying.</p></section>`;
}

/* --------------------------------------------------------- premium panel -- */

function renderPremium(el, data) {
  const list = Array.isArray(data.premiumHunts) ? data.premiumHunts : [];
  const sorted = [...list].sort((a, b) => (Number(b.odds2026Percent) || 0) - (Number(a.odds2026Percent) || 0));
  const rows = sorted.map((p) => [
    `<strong>${esc(p.officialCode)}</strong>`,
    esc(p.species),
    `Unit ${esc(p.unitNumber)}${p.unitName ? ` · ${esc(p.unitName)}` : ''}`,
    `${pct(p.odds2026Percent)}${isNum(p.odds2026OneIn) ? ` / 1 in ${int(p.odds2026OneIn)}` : ''}`,
    pct(p.fiveYearAvgOddsPercent),
    int(p.firstChoice2026),
    txt(p.trend),
  ]);
  el.innerHTML = `<section class="paid-panel"><div class="pro-lock-head"><span class="pill pill-pro">Pro</span><h2>Premium Hunts by best 2026 odds</h2></div>
${table(['Code', 'Species', 'Unit', '2026 odds', '5-year avg odds', '2026 1st choice', 'Trend'], rows)}
<p class="small">Odds shown use 2026 first-choice results. Premium hunts are random; no points are used.</p></section>`;
}

/* --------------------------------------------------------------- locking -- */

async function lockFor(el, result) {
  const lock = el.querySelector('.pro-lock');
  if (!lock) return;
  const me = await getMe();
  const cta = lock.querySelector('.pro-lock-cta span');
  if (result && result.offline) {
    if (cta) cta.textContent = 'Subscriber data could not be loaded right now. Please try again later.';
    return;
  }
  if (me && cta) {
    cta.textContent = 'Your account does not include this state yet. Subscribe to see it here and in the app.';
    const signIn = lock.querySelector('a[href="/account/"]');
    if (signIn) signIn.remove();
  }
}

async function initHunt(el) {
  const { state, huntCode, year } = el.dataset;
  if (!state || !huntCode) return;
  const q = new URLSearchParams({ state, code: huntCode });
  if (year) q.set('year', year);
  const r = await api(`/api/hunt?${q}`);
  if (r.ok && r.data && r.data.paid && r.data.access === 'included' && r.data.hunt) return renderHunt(el, r.data);
  return lockFor(el, r);
}

async function initPremium(el) {
  const { state } = el.dataset;
  if (!state) return;
  const r = await api(`/api/premium-hunts?${new URLSearchParams({ state })}`);
  if (r.ok && r.data && r.data.paid && Array.isArray(r.data.premiumHunts)) return renderPremium(el, r.data);
  return lockFor(el, r.status === 404 ? { offline: false } : r);
}

const huntEl = document.getElementById('hunt-paid');
if (huntEl) initHunt(huntEl);
const premEl = document.getElementById('premium-paid');
if (premEl) initPremium(premEl);
