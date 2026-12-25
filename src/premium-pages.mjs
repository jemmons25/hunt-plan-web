// /oregon/premium-hunts/ — Oregon's random-draw Premium Hunts (data/app/oregon/premium-hunts.json).
// Public here: what the program is (the app's own wording), each premium hunt's official code, species, unit and
// tag count (tags are free in the app). Paid (Pro "Premium Hunts" screen in the app): first-choice applicants,
// 2026 odds, 2021–2025 history, five-year averages and trend — loaded by /js/hunt-detail.js for subscribers.
// A state whose premium list is empty (Idaho has no premium program) gets no page.

import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { stateCtx, HUNTS_CSS, proLock, fmtDate, extLink, isBlank } from './hunt-common.mjs';
import { CHARTS_UI, PREMIUM_SPECIES, PRICING_STYLES, premiumSquares } from './charts-pricing.mjs';

/** The year of the newest tag-count field in the file ("tagCount2026"), or null. */
const listYear = (list) => Math.max(0, ...list.flatMap((p) => Object.keys(p)).map((k) => Number((/^tagCount(\d{4})$/.exec(k) || [])[1] || 0))) || null;

/**
 * The file's hunts for the page. A hunt with a tag count for the newest year is current; one without it is an earlier
 * code (in 2026, Eastern Oregon's deer hunt areas replaced the unit-based buck hunts), kept apart. Codes such as
 * LAD01 are deer hunt areas (AD-01), whose `unitNumber` in the file is only the area's own number, not a unit.
 */
export function premiumList(ctx, list) {
  const year = listYear(list);
  const norm = (c) => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const areas = new Map((ctx.deerAreas || []).map((a) => [norm(a.code), a]));
  const rows = list.map((p) => {
    const m = /^L([A-Z]{2}\d{2})$/.exec(String(p.officialCode));
    const area = m ? areas.get(m[1]) || null : null;
    const unit = m ? null : String(p.unitNumber || '').replace(/\D/g, '');
    const u = area || (unit && ctx.unitByCode.get(unit)) || null;
    const tags = year ? p[`tagCount${year}`] : p.tagCount;
    return {
      species: p.species,
      code: String(p.officialCode),
      area: !!m,
      place: area ? area.name : m ? `Deer hunt area ${m[1].slice(0, 2)}-${m[1].slice(2)}` : `Unit ${unit || 'not given'}${p.unitName ? ` · ${p.unitName}` : ''}`,
      href: u ? `/${u.path}` : null,
      order: Number(unit) || 0,
      tags: typeof tags === 'number' ? tags : null,
    };
  });
  return { year, current: rows.filter((r) => r.tags !== null), earlier: rows.filter((r) => r.tags === null) };
}

const placeLink = (r) => (r.href ? `<a href="${esc(r.href)}">${esc(r.place)}</a>` : esc(r.place));
const tagWords = (n) => `${n} ${n === 1 ? 'tag' : 'tags'}`;

/** One row a place, one column a species: codes and tag counts side by side. */
function placeTable(rows, caption, head) {
  const cols = PREMIUM_SPECIES.filter(([k]) => rows.some((r) => r.species === k));
  const places = new Map();
  for (const r of rows) places.set(r.place, [...(places.get(r.place) || []), r]);
  const list = [...places.values()].sort((a, b) => a[0].order - b[0].order || a[0].place.localeCompare(b[0].place));
  return `<table class="pm-table"><caption class="visually-hidden">${esc(caption)}</caption><thead><tr><th scope="col">${esc(head)}</th>${cols.map(([, label]) => `<th scope="col">${esc(label)}</th>`).join('')}</tr></thead><tbody>${list
    .map((g) => `<tr><th scope="row">${placeLink(g[0])}</th>${cols
      .map(([k]) => {
        const hits = g.filter((r) => r.species === k);
        return `<td>${hits.length ? hits.map((r) => `<code>${esc(r.code)}</code><span>${esc(tagWords(r.tags))}</span>`).join('') : '<span class="none">None listed</span>'}</td>`;
      })
      .join('')}</tr>`)
    .join('')}</tbody></table>`;
}

function premiumBody(ctx, file, { year, current, earlier }) {
  const { s, state } = ctx;
  const units = current.filter((r) => !r.area);
  const areas = current.filter((r) => r.area);
  const nUnits = new Set(units.map((r) => r.place)).size;
  return `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/premium-hunts/`, 'Premium Hunts']])}
${pageHead(`${esc(s.name)} · Premium Hunts`, `${esc(s.name)} Premium Hunts`, `${esc(current.length)} long-shot premium tag drawings${year ? ` for ${esc(year)}` : ''} in ${esc(nUnits)} units${areas.length ? ` and ${esc(areas.length)} deer hunt areas` : ''}. Always confirm with the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a> before applying.`)}
${HUNTS_CSS}
<section class="section section-tight"><div class="wrap state-layout">
  <div class="hunt-main">
    ${premiumSquares(current, year || '')}
    <div class="callout"><p><strong>How Premium Hunts work.</strong> Premium Buck Deer, Premium Elk, and Premium Pronghorn are random/no-point hunts.</p>
    <ul><li>No preference points used.</li><li>Equal random draw.</li><li>One tag per listed premium hunt.</li><li>No Target or 50% Level applies to premium hunts.</li></ul></div>
    <div id="premium-paid" class="hunt-paid" data-state="${esc(state)}">
      ${proLock('Premium Hunt odds and history', ['2026 first-choice applicants and odds (1 in N)', 'Five-year average odds', '2021–2026 first-choice applicants by year', 'Trend: getting tougher or improving'], s, 'premium-lock')}
    </div>
    <h2 class="h-sub" id="find">Find a premium hunt</h2>
    <div class="pm-find" id="pm-find" hidden><label>Unit, deer hunt area or hunt code<input type="search" autocomplete="off"></label></div>
    <p class="small" id="pm-found" role="status"></p>
    ${units.length ? `<div data-pm><h3 id="units">By unit</h3>${placeTable(units, `${s.name} premium hunts by unit`, 'Unit')}</div>` : ''}
    ${areas.length ? `<div data-pm><h3 class="h-sub" id="deer-areas">By deer hunt area</h3><p class="small">In 2026 Eastern Oregon deer hunt areas replaced the old WMU-based mule deer hunt areas.</p>${placeTable(areas, `${s.name} premium buck deer hunts by deer hunt area`, 'Deer hunt area')}</div>` : ''}
    ${earlier.length ? `<details class="pm-old"><summary>${esc(earlier.length)} earlier hunt codes with no ${esc(year)} tag count</summary><p>These codes are in the list for earlier years’ results. The list has no ${esc(year)} figure for them, so check with ${esc(s.agencyShort)} before you put one on an application.</p><ul>${PREMIUM_SPECIES.map(([k, label]) => [label, earlier.filter((r) => r.species === k)]).filter(([, l]) => l.length).map(([label, l]) => `<li><strong>${esc(label)}:</strong> ${l.map((r) => esc(r.code)).join(', ')}</li>`).join('')}</ul></details>` : ''}
    <p class="small">Random premium hunt · 1 tag · no points used · no Target level.${file.generated ? ` List generated ${esc(fmtDate(file.generated))}.` : ''}${!isBlank(file.method) ? ` ${esc(file.method)}` : ''}</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side">
    <div class="side-card"><h3>${esc(s.name)}</h3><a href="/${state}/hunts/">All hunts</a><a href="/${state}/units/">Units</a><a href="/${state}/">${esc(s.name)} overview →</a></div>
    <div class="side-card"><h3>Official</h3>${extLink(s.agencyUrl, s.agency)}</div>
  </aside>
</div></section>
${CHARTS_UI}
<script type="module" src="/js/pricing-premium.js"></script>
<script type="module" src="/js/hunt-detail.js"></script>`;
}

/** Premium Hunts page for each live state whose app holds a non-empty premium list (today: Oregon). */
export function premiumPages() {
  const out = [];
  for (const s of LIVE_STATES) {
    const ctx = stateCtx(s.slug);
    const files = (ctx.premium && ctx.premium.files) || {};
    for (const file of Object.values(files)) {
      const list = (file && Array.isArray(file.premiumHunts) ? file.premiumHunts : []).filter((p) => p && p.officialCode);
      if (!list.length) continue;
      const view = premiumList(ctx, list);
      out.push({
        path: `${s.slug}/premium-hunts/`,
        title: `${s.name} Premium Hunts — every premium tag by unit`,
        description: `${s.name} Premium Hunts: ${view.current.length} random-draw premium buck deer, elk and pronghorn hunts${view.year ? ` for ${view.year}` : ''} by unit, with official codes and tag counts.`,
        body: premiumBody(ctx, file, view),
        bodyClass: 'premium',
        ...PRICING_STYLES,
      });
      break;
    }
  }
  return out;
}
