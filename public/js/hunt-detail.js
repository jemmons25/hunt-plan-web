// Paid panels on static hunt pages (/<state>/hunts/<code>/) and the Premium Hunts page.
//   <div id="hunt-paid" data-state data-hunt-code data-year>  → GET /api/hunt?state=&code=&year=
//   <div id="premium-paid" data-state>                         → GET /api/premium-hunts?state=
// The API decides entitlement server-side. When it says "locked" (or is unreachable) the static Pro lock stays,
// with wording for signed-out vs signed-in users. Values are shown exactly as the data holds them: a value the
// agency did not publish reads "Not published", never 0. HuntPlan's own projections and worked-out percents keep
// the app's labels so they are never mistaken for agency numbers.

import { readableLine } from './readable-line.js';
import { harvestYearsBlock } from './harvest-years.js';
import { api, esc, getMe } from './lib.js';
import { mountCharts, panelBody } from './odds-mount.js';
import { appModel } from './odds-model.js';
import { focusTables, nobodyDrew, pctText, statTiles } from './huntpage-charts.js';

const NP = 'Not published';
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && (v.trim() === '' || /^n\/?a$/i.test(v.trim())));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const int = (v) => (isNum(v) ? Math.round(v).toLocaleString('en-US') : blank(v) ? NP : esc(v));
const pct = (v) => (isNum(v) ? pctText(v, 0) : blank(v) ? NP : esc(v));
const frac = (v) => (isNum(v) ? pct(v * 100) : blank(v) ? NP : esc(v));
const txt = (v) => (blank(v) ? NP : esc(v));

const table = (head, rows, cls = '') =>
  rows.length
    ? `<div class="table-scroll"><table class="table table-compact ${cls}"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr${r.cls ? ` class="${r.cls}"` : ''}${r.yr ? ` data-yr="${esc(r.yr)}"` : ''}>${(r.cells || r).map((c) => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`
    : '';
const fold = (n, inner) => (n > 10 ? `<details><summary>By point level (${n} rows)</summary>${inner}</details>` : inner);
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

/**
 * The hunt's own-year result as the first-choice fields the blocks read. Oregon's sheep, goat and some other hunts
 * carry the agency's draw counts only in `applicants` / `successful`, and the app repeats that total in its
 * "…Applicants2025" field, so that field is dropped here rather than shown as another year's draw.
 */
export function ownYearResult(h) {
  const d = { ...(h.details || {}) };
  const y = h.drawYear ?? h.year;
  const a = h.applicants;
  const s = h.successful;
  if (!y || !a || !s || !isNum(a.total) || isNum(d[`firstChoiceDrawn${y}`]) || isNum(d[`residentFirstChoiceDrawn${y}`])) return d;
  for (const [p, k] of [['residentFirstChoice', 'resident'], ['nonResidentFirstChoice', 'nonresident'], ['firstChoice', 'total']]) {
    if (!isNum(a[k])) continue;
    d[`${p}Applicants${y}`] = a[k];
    d[`${p}Drawn${y}`] = s[k];
    d[`${p}DrawOdds${y}`] = a[k] > 0 && isNum(s[k]) ? s[k] / a[k] : null;
  }
  const trend = Array.isArray(d.historicDrawTrend) ? d.historicDrawTrend : [];
  if (d.firstChoiceApplicants2025 === a.total && !trend.some((r) => r.year === 2025 && r.totalApps === a.total)) delete d.firstChoiceApplicants2025;
  return d;
}

function firstChoiceBlock(d, state, own) {
  const out = [];
  const trend = Array.isArray(d.historicDrawTrend) ? d.historicDrawTrend : [];
  for (const y of firstChoiceYears(d)) {
    // An earlier year's total that the history table below already has is not repeated.
    if (y !== String(own) && trend.some((r) => String(r.year) === y && r.totalApps === d[`firstChoiceApplicants${y}`])) continue;
    const printed = d[`drawOddsPrintedPct${y}`] || null;
    const worked = d[`drawnPctWorkedOut${y}`] || null;
    const groups = [['Residents', 'residentFirstChoice', 'Resident'], ['Nonresidents', 'nonResidentFirstChoice', 'Nonresident'], ['All applicants', 'firstChoice', 'All']]
      .filter(([, p]) => isNum(d[`${p}Applicants${y}`]) || isNum(d[`${p}Drawn${y}`]))
      .map(([label, p, key]) => {
        const applied = d[`${p}Applicants${y}`];
        // Applicants alone (an earlier year the app holds no result for): just that figure.
        if (!isNum(d[`${p}Drawn${y}`]) && !printed && !worked) return `<h4>${label}</h4>${statTiles([['Applied (1st choice)', int(applied)]])}`;
        const tiles = [];
        if (printed) tiles.push([state === 'idaho' ? "IDFG's printed %" : 'Printed %', pct(printed[key]), true]);
        if (worked) tiles.push(['Worked out by HuntPlan', pct(worked[key])]);
        else tiles.push(['Drew ÷ applied', applied === 0 ? 'No applicants' : frac(d[`${p}DrawOdds${y}`]), !printed && applied !== 0]);
        tiles.push(['Applied (1st choice)', int(applied)], ['Drew', int(d[`${p}Drawn${y}`])]);
        return `<h4>${label}</h4>${statTiles(tiles)}`;
      });
    if (!groups.length) continue;
    const notes = [];
    if (printed && printed.label) notes.push(`${esc(printed.label)}.`);
    if (worked && worked.computed_label) notes.push(esc(worked.computed_label));
    out.push(section(`${y} first-choice draw`, groups.join(''), notes.join(' ')));
  }
  return out.join('');
}

function pointBlocks(d) {
  const p = d.projected2027ByResidency;
  if (!p || typeof p !== 'object') return '';
  const out = [];
  const rowsOf = (r) => !!r && r.pointBased && Array.isArray(r.oddsByPoint2026) && r.oddsByPoint2026.length > 0;
  // Some hunts have point levels only for all applicants together: one table, named as such.
  const split = ['Resident', 'Nonresident'].filter((x) => rowsOf(p[x]));
  let defs = '';
  const NAME = { Resident: 'residents', Nonresident: 'nonresidents', All: 'residents and nonresidents together' };
  for (const res of split.length ? split : ['All']) {
    const r = p[res];
    if (!rowsOf(r)) continue;
    // A target is a level where about 9 in 10 drew; a level far under that is not one (the 85 allows for rounding “about 90%”).
    const target = r.targetPointLevel && r.targetPointLevel.actual2026OddsPct >= 85 ? r.targetPointLevel : null;
    const fifty = r.fiftyPercentPointLevel;
    const rows = [...r.oddsByPoint2026]
      .sort((a, b) => b.points - a.points)
      .map((x) => ({
        cls: target && x.points === target.points ? 'is-target' : '',
        cells: [`${esc(x.points)} pt${x.points === 1 ? '' : 's'}${target && x.points === target.points ? ' <span class="chip chip-sm">Target</span>' : ''}`, int(x.applicants), int(x.drawn), pct(x.oddsPct), x.projected2027Range && x.projected2027Range.label ? esc(x.projected2027Range.label) : '—'],
      }));
    const none = r.oddsByPoint2026.length > 1 && r.oddsByPoint2026.every((x) => !x.drawn && !x.oddsPct);
    const chart = none ? nobodyDrew(r.oddsByPoint2026.filter((x) => x.applicants !== 0).length) : '';
    const facts = [];
    if (target) facts.push(`<strong>${res === 'All' ? 'Target' : `${esc(res)} target`}:</strong> ${esc(target.points)} pt${target.points === 1 ? '' : 's'} · ${pct(target.actual2026OddsPct)} in 2026${target.range2027 && target.range2027.label ? ` · 2027 est. ${esc(target.range2027.label)}` : ''}`);
    if (fifty) facts.push(`<strong>50% level:</strong> ${esc(fifty.points)} pt${fifty.points === 1 ? '' : 's'} · ${pct(fifty.actual2026OddsPct)} in 2026${fifty.range2027 && fifty.range2027.label ? ` · 2027 est. ${esc(fifty.range2027.label)}` : ''}`);
    const rules = r.displayRules || {};
    if (Object.keys(rules).length) defs = 'Target is the fewest points where about 9 in 10 applicants drew in 2026. The 50% level is the fewest points where about half drew. The 2027 estimate starts from the 2026 result and is HuntPlan’s, not the agency’s.';
    if (!target && !none) facts.push('No point level is marked as the target: none drew about 90% or better in 2026.');
    out.push(section(`2026 draw odds by point level: ${NAME[res]}`, `${facts.length ? `<p>${facts.join('<br>')}</p>` : ''}${chart}${fold(rows.length, table(['Points', 'Applied', 'Drew', '2026 odds', '2027 estimate*'], rows, 'odds-table'))}${r.workedOut ? `<p class="small">${esc(r.workedOut)}</p>` : ''}`));
  }
  return out.length ? `${out.join('')}<p class="small">${defs} *The 2027 figure is a HuntPlan projection, not a published agency number.</p>` : '';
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
  const body = rows.map((r) => ({ yr: r.year, cells: [esc(r.year), int(r.tags), int(r.residentApps), int(r.residentDrawn), pct(r.residentOverallOddsPct), int(r.nonresidentApps), int(r.nonresidentDrawn), pct(r.nonresidentOverallOddsPct), blank(r.targetPoints) ? '—' : esc(r.targetPoints), pct(r.targetOddsPct), isNum(r.randomOddsPct) ? pct(r.randomOddsPct) : '—'] }));
  const a = d.historicFiveYearAverages;
  if (a) body.push({ cls: 'is-avg', cells: [`Avg${a.years ? ` ${esc(a.years)}` : ''}`, int(a.tags), '', '', pct(a.residentOverallOddsPct), '', '', '', blank(a.targetPoints) ? '—' : esc(a.targetPoints), pct(a.targetOddsPct), isNum(a.randomOddsPct) ? pct(a.randomOddsPct) : '—'] });
  return section('Draw history', table(['Year', 'Tags', 'Res. applied', 'Res. drew', 'Res. odds', 'Nonres. applied', 'Nonres. drew', 'Nonres. odds', 'Target pts', 'Target odds', 'Random'], body, 'history-table'), 'First-choice results by year. Odds = drew ÷ applied.');
}

function harvestBlock(d, year) {
  const rows = Array.isArray(d.successRateRows) ? d.successRateRows : [];
  if (!rows.length && blank(d.successRateLabel) && blank(d.successRateNotes)) return '';
  const dated = rows.some((r) => !blank(r.year));
  const head = [...(dated ? ['Year'] : []), 'Area / weapon', rows.length && rows.every((r) => !isNum(r.hunters) && isNum(r.tags)) ? 'Tags' : 'Hunters', 'Taken', 'Hunter days', 'Success'];
  const body = rows.map((r) => [...(dated ? [txt(r.year)] : []), txt([r.area, r.weapon].filter((x) => !blank(x)).join(' · ') || r.huntCode), int(r.hunters ?? r.tags), int(r.harvest), int(r.hunterDays ?? r.days), txt(r.successRateLabel ?? (isNum(r.successPct) ? `${r.successPct}%` : null))]);
  const extra = rows
    .map((r) => (r.antlerClasses && typeof r.antlerClasses === 'object' ? Object.entries(r.antlerClasses).map(([k, v]) => `${esc(k)} ${blank(v) ? NP : esc(v)}`).join(' · ') : ''))
    .filter(Boolean);
  return section(
    year ? `${year} harvest` : 'Harvest',
    `<p><strong>Success rate:</strong> ${txt(d.successRateLabel)}${!blank(d.successRateSource) ? ` <span class="small">· ${esc(d.successRateSource)}</span>` : ''}</p>${!blank(d.successRateNotes) ? `<p class="small">${esc(String(d.successRateNotes).replace(/; the unit lines are in [\w.]+\.json \([^)]*\)/, ''))}</p>` : ''}${table(head, body)}${extra.length ? `<p class="small">${extra.join('<br>')}</p>` : ''}`
  );
}

/** Oregon's deer hunts of 2025 that this area replaced, with the points each took then (Pro: src/data.mjs publicDetails). */
export function oldPointsBlock(d) {
  const rows = (Array.isArray(d.legacyHunts) ? d.legacyHunts : []).filter((r) => r && (!blank(r.oldPointLabel) || !blank(r.oldFullDrawPointLabel)));
  if (!rows.length) return '';
  return section('Points the 2025 hunts took', table(['2025 hunt', 'Name', 'Overlap', 'Points', 'Points for a sure tag'], rows.map((r) => [txt(r.oldHuntNumber), txt(r.oldHuntName), blank(r.percentOverlap) ? NP : `${esc(r.percentOverlap)}%`, txt(r.oldPointLabel), txt(r.oldFullDrawPointLabel)])), 'From the 2025 hunts whose land this area overlaps. Not this hunt’s own result.');
}

/** successRateRows in the shape of odds-model.js harvestRows. */
export function harvestTable(d) {
  const rows = (Array.isArray(d.successRateRows) ? d.successRateRows : []).filter((r) => isNum(r.hunters) || isNum(r.harvest) || isNum(r.successPct));
  if (!rows.length) return null;
  const years = [...new Set(rows.map((r) => r.year).filter((y) => !blank(y)))];
  // Oregon's rows carry no year; the app's source line names it ("ODFW 2025 Estimated Harvest …").
  const named = /\b(20\d\d)\b/.exec(d.successRateSource || '');
  return { year: years.length === 1 ? years[0] : !years.length && named ? Number(named[1]) : null, rows: rows.map((r) => ({ label: [years.length > 1 ? r.year : null, r.area, r.weapon].filter((x) => !blank(x)).join(' · ') || r.huntCode || 'This hunt', hunters: isNum(r.hunters) ? r.hunters : null, taken: isNum(r.harvest) ? r.harvest : null, pct: isNum(r.successPct) && r.hunters !== 0 ? r.successPct : null, printed: r.hunters !== 0 && !blank(r.successRateLabel) ? String(r.successRateLabel) : null })) };
}

function agencyLineBlock(d) {
  const a = d.drawOddsAgencyLine;
  if (!a || typeof a !== 'object') return '';
  return section('Agency draw-odds line', `<p class="small">${a.url ? `<a href="${esc(a.url)}" rel="noopener">${esc(a.file || 'Agency file')}</a>` : esc(a.file || '')}</p>${readableLine(a.line).text ? `<code class="agency-line">${esc(readableLine(a.line).text)}</code>` : ''}`);
}

/** Fill the mount point with the paid panel (exported for tests). */
export function renderHunt(el, data) {
  const h = data.hunt || {};
  const d = ownYearResult(h);
  const state = el.dataset.state;
  const parts = [];
  const top = [];
  if (!blank(d.noOddsReason)) top.push(`<p class="callout">${esc(d.noOddsReason)}</p>`);
  // New this year, or the same number on another area: the app's note says why no earlier result is shown.
  if (d.isNew === true || d[`areaChangedFor${h.year}`] === true) top.push(`<p class="callout"><strong>No draw history yet.</strong> ${blank(d.drawNotes) ? '' : esc(d.drawNotes)}</p>`);
  if (d.isGeneral) top.push('<p class="callout">General season hunt: no controlled draw.</p>');
  parts.push(firstChoiceBlock(d, state, h.drawYear ?? h.year));
  parts.push(pointBlocks(d));
  parts.push(randomBlock(d));
  parts.push(secondChoiceBlock(d));
  parts.push(nrGeneralBlock(d));
  parts.push(historyBlock(d));
  parts.push(oldPointsBlock(d));
  parts.push(harvestBlock(d, h.harvestYear));
  parts.push(harvestYearsBlock(d.harvestByYear));
  parts.push(agencyLineBlock(d));
  const line = d.drawOddsAgencyLine && d.drawOddsAgencyLine.line ? { file: d.drawOddsAgencyLine.file || null, page: null, line: d.drawOddsAgencyLine.line, url: d.drawOddsAgencyLine.url || null } : null;
  const model = appModel(d, { st: state === 'idaho' ? 'ID' : 'OR', year: h.drawYear ?? h.year, source: line });
  const harvest = harvestTable(d);
  const inner = panelBody(harvest || d.harvestByYear || model.groups.length > 0, parts.filter(Boolean).join(''), top.join(''));
  el.innerHTML = focusTables(`<section class="paid-panel" aria-labelledby="paid-h"><div class="pro-lock-head"><span class="pill pill-pro">Pro</span><h2 id="paid-h">Draw odds, history and harvest</h2></div>
${inner || `<p>${NP}: the agency has no draw or harvest figures for this hunt in the ${esc(data.year || '')} data.</p>`}
<p class="small">Data year ${esc(data.year || h.year || '')}${data.verifiedAt ? ` · verified ${esc(String(data.verifiedAt).slice(0, 10))}` : ''}. Confirm with the agency before applying.</p></section>`, 'Pro table');
  mountCharts(el, model, { harvest, harvestYears: d.harvestByYear, species: h.species || model.species });
}

/* --------------------------------------------------------- premium panel -- */

/** The Premium Hunts table (exported for tests). */
export function renderPremium(el, data) {
  const list = Array.isArray(data.premiumHunts) ? data.premiumHunts : [];
  const sorted = [...list].sort((a, b) => (Number(b.odds2026Percent) || 0) - (Number(a.odds2026Percent) || 0));
  const notes = [];
  const rows = sorted.map((p) => {
    // The same number on another area this year: no earlier result is this hunt's, and the app says so.
    const moved = Object.keys(p).some((k) => /^areaChangedFor\d{4}$/.test(k) && p[k] === true);
    if (moved && !blank(p.areaChangeNote)) notes.push(`<p class="small"><strong>${esc(p.officialCode)}:</strong> ${esc(p.areaChangeNote)}</p>`);
    return [
    `<strong>${esc(p.officialCode)}</strong>`,
    esc(p.species),
    `Unit ${esc(p.unitNumber)}${p.unitName ? ` · ${esc(p.unitName)}` : ''}`,
    moved ? 'N/A' : `${pct(p.odds2026Percent)}${isNum(p.odds2026OneIn) ? ` / 1 in ${int(p.odds2026OneIn)}` : ''}`,
    moved ? 'N/A' : pct(p.fiveYearAvgOddsPercent),
    moved ? 'N/A' : int(p.firstChoice2026),
    moved ? 'N/A' : txt(p.trend),
    ];
  });
  el.innerHTML = focusTables(`<section class="paid-panel"><div class="pro-lock-head"><span class="pill pill-pro">Pro</span><h2>Premium Hunts by best 2026 odds</h2></div>
${table(['Code', 'Species', 'Unit', '2026 odds', '5-year avg odds', '2026 1st choice', 'Trend'], rows)}
${notes.join('')}
<p class="small">Odds shown use 2026 first-choice results. Premium hunts are random; no points are used.</p></section>`, 'Pro table');
}

/* --------------------------------------------------------------- locking -- */

async function lockFor(el, result) {
  const lock = el.querySelector('.pro-lock');
  if (!lock) return;
  const me = await getMe();
  const cta = lock.querySelector('.pro-lock-cta span');
  // Only a refusal (401, 403) or an answer without the paid part means there is no plan; anything else is a fault here.
  if (result && (result.offline || (result.ok === false && ![401, 403].includes(result.status)))) {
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

/** The deadline tile was written when the site was built: say so in the browser once the day has passed. */
function markPassed(el) {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (el.dataset.deadline >= today) return;
  el.querySelector('dt').textContent = 'Last deadline';
  const s = el.querySelector('.glance-s');
  if (s) s.prepend('Passed. ');
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('.glance [data-deadline]').forEach(markPassed);
  const huntEl = document.getElementById('hunt-paid');
  if (huntEl) initHunt(huntEl);
  const premEl = document.getElementById('premium-paid');
  if (premEl) initPremium(premEl);
}
