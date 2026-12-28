// "Harvest by year" on a hunt's Pro panel: the state's harvest report lines of the last five seasons
// (src/harvest-history.mjs makes the data; both hunt pages show it: western-hunt.js and hunt-detail.js).
// { note, sources: [{ year, url }], groups: [{ label, rows: [{ year, residency?, hunters, tags?, taken, success_pct }] }] }

import { esc } from './lib.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const WHO = { R: 'Residents', NR: 'Nonresidents', unknown: 'Residency not given' };
const OPEN = 3; // groups shown open; the rest fold

function groupTable(g) {
  const cols = [
    ['Year', (r) => esc(r.year), true],
    ['Who', (r) => esc(WHO[r.residency] || 'Everyone'), g.rows.some((r) => r.residency)],
    ['Hunters', (r) => (isNum(r.hunters) ? r.hunters.toLocaleString('en-US') : 'Not published'), g.rows.some((r) => isNum(r.hunters))],
    ['Tags', (r) => (isNum(r.tags) ? r.tags.toLocaleString('en-US') : 'Not published'), g.rows.some((r) => isNum(r.tags))],
    ['Taken', (r) => (isNum(r.taken) ? r.taken.toLocaleString('en-US') : 'Not published'), true],
    ['Success', (r) => (r.hunters === 0 ? 'No hunters' : isNum(r.success_pct) ? `${r.success_pct}%` : 'Not published'), g.rows.some((r) => isNum(r.success_pct))],
  ].filter((c) => c[2]);
  return `<div class="table-scroll"><table class="table table-compact"><thead><tr>${cols.map((c) => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${g.rows
    .map((r) => `<tr data-yr="${esc(r.year)}">${cols.map((c) => `<td>${c[1](r)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}

export function harvestYearsBlock(h) {
  const groups = h && Array.isArray(h.groups) ? h.groups.filter((g) => g && Array.isArray(g.rows) && g.rows.length) : [];
  if (!groups.length) return '';
  const fold = groups.length > OPEN;
  const body = groups.map((g) => (fold ? `<details><summary>${esc(g.label)}</summary>${groupTable(g)}</details>` : `<h4>${esc(g.label)}</h4>${groupTable(g)}`)).join('');
  const sources = (Array.isArray(h.sources) ? h.sources : []).filter((s) => /^https:\/\//.test(s.url || ''));
  const byUrl = new Map();
  for (const s of sources) byUrl.set(s.url, [...(byUrl.get(s.url) || []), s.year]);
  const links = [...byUrl].map(([url, years]) => `<a href="${esc(url)}" rel="noopener">${esc([...new Set(years)].sort().join(', '))}</a>`).join(' · ');
  return `<section class="paid-block"><h3>Harvest by year</h3>${h.note ? `<p class="small">${esc(h.note)} Areas and seasons can change from year to year.</p>` : ''}${body}${links ? `<p class="small">Agency reports: ${links}</p>` : ''}</section>`;
}
