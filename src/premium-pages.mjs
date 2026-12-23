// /oregon/premium-hunts/ — Oregon's random-draw Premium Hunts (data/app/oregon/premium-hunts.json).
// Public here: what the program is (the app's own wording), each premium hunt's official code, species, unit and
// tag count (tags are free in the app). Paid (Pro "Premium Hunts" screen in the app): first-choice applicants,
// 2026 odds, 2021–2025 history, five-year averages and trend — loaded by /js/hunt-detail.js for subscribers.
// A state whose premium list is empty (Idaho has no premium program) gets no page.

import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { stateCtx, HUNTS_CSS, proLock, shown, fmtDate, extLink, isBlank } from './hunt-common.mjs';

const SPECIES_ORDER = { 'Premium Buck Deer': 1, 'Premium Elk': 2, 'Premium Pronghorn': 3 };

function premiumBody(ctx, file, list) {
  const { s, state } = ctx;
  const groups = new Map();
  for (const p of list) {
    const unit = String(p.unitNumber || '').replace(/\D/g, '') || String(p.unitNumber || 'Unknown');
    if (!groups.has(unit)) groups.set(unit, { unit, unitName: p.unitName || '', opps: [] });
    const g = groups.get(unit);
    g.opps.push(p);
    if (!g.unitName && p.unitName) g.unitName = p.unitName;
  }
  const units = [...groups.values()].sort((a, b) => Number(a.unit) - Number(b.unit));
  const species = [...new Set(list.map((p) => p.species))].sort((a, b) => (SPECIES_ORDER[a] || 99) - (SPECIES_ORDER[b] || 99));
  const tagsOf = (p) => (p.tagCount2026 ?? p.tagCount);
  return `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/premium-hunts/`, 'Premium Hunts']])}
${pageHead(`${esc(s.name)} · Premium Hunts`, `${esc(s.name)} Premium Hunts`, `${esc(list.length)} long-shot premium tag drawings in ${esc(units.length)} units. Always confirm with the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a> before applying.`)}
${HUNTS_CSS}
<section class="section section-tight"><div class="wrap state-layout">
  <div class="hunt-main">
    <div class="callout"><p><strong>How Premium Hunts work.</strong> Premium Buck Deer, Premium Elk, and Premium Pronghorn are random/no-point hunts.</p>
    <ul><li>No preference points used.</li><li>Equal random draw.</li><li>One tag per listed premium hunt.</li><li>No Target or 50% Level applies to premium hunts.</li></ul></div>
    <div id="premium-paid" class="hunt-paid" data-state="${esc(state)}">
      ${proLock('Premium Hunt odds and history', ['2026 first-choice applicants and odds (1 in N)', 'Five-year average odds', '2021–2026 first-choice applicants by year', 'Trend: getting tougher or improving'], s, 'premium-lock')}
    </div>
    <nav class="jump" aria-label="Species">${species.map((sp) => `<span>${esc(sp)} <span>${list.filter((p) => p.species === sp).length}</span></span>`).join('')}</nav>
    <div class="table-scroll"><table class="table table-compact"><thead><tr><th>Unit</th><th>Species</th><th>Official code</th><th>Tags</th></tr></thead><tbody>${units
      .map((g) => {
        const u = ctx.unitByCode.get(g.unit);
        const unitCell = `${u ? `<a href="/${u.path}">Unit ${esc(g.unit)}</a>` : `Unit ${esc(g.unit)}`}${g.unitName ? ` · ${esc(g.unitName)}` : ''}`;
        return [...g.opps]
          .sort((a, b) => String(a.species).localeCompare(String(b.species)))
          .map((p, i) => `<tr><td>${i === 0 ? unitCell : ''}</td><td>${esc(p.species)}</td><td><strong>${esc(p.officialCode)}</strong></td><td>${esc(shown(tagsOf(p)))}</td></tr>`)
          .join('');
      })
      .join('')}</tbody></table></div>
    <p class="small">Random premium hunt · 1 tag · no points used · no Target level.${file.generated ? ` List generated ${esc(fmtDate(file.generated))}.` : ''}${!isBlank(file.method) ? ` ${esc(file.method)}` : ''}</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side">
    <div class="side-card"><h3>${esc(s.name)}</h3><a href="/${state}/hunts/">All hunts</a><a href="/${state}/units/">Units</a><a href="/${state}/">${esc(s.name)} overview →</a></div>
    <div class="side-card"><h3>Official</h3>${extLink(s.agencyUrl, s.agency)}</div>
  </aside>
</div></section>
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
      out.push({
        path: `${s.slug}/premium-hunts/`,
        title: `${s.name} Premium Hunts — every premium tag by unit`,
        description: `${s.name} Premium Hunts: ${list.length} random-draw premium buck deer, elk and pronghorn tags by unit, with official codes and tag counts.`,
        body: premiumBody(ctx, file, list),
        bodyClass: 'premium',
      });
      break;
    }
  }
  return out;
}
