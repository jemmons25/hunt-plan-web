// Unit pages from the apps' public unit data (data/app/<state>/units.json, docs/APP-DATA.md):
//   /<state>/units/              index of units (and, for Oregon, the 2026 deer hunt areas)
//   /<state>/units/<unit-slug>/  access details, land ownership, wilderness, TMAs, official maps, hunts, video tours

import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import {
  stateCtx, isBlank, shown, fmtPct, fmtInt, factsList, extLink, HUNTS_CSS, landPanel, tmaList, wildernessList,
  videoTour, speciesOrder, huntRowsTable, normKey, plural, NOT_PUBLISHED, huntSlug,
} from './hunt-common.mjs';
import { unitLocatorSvg } from './map-pages.mjs';
import { CHART_ASSETS, publicLandChart } from './chart-data.mjs';

const ACCESS_LABEL = (c) => String(c || '').replace(/_/g, ' ').replace(/^\w/, (x) => x.toUpperCase());

function accessTable(rows) {
  if (!rows || !rows.length) return '';
  return `<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Access</th><th>Status</th><th>Share of unit</th><th>Acres</th><th>Basis and notes</th></tr></thead><tbody>${rows
    .map(
      (r) => `<tr><td>${esc(ACCESS_LABEL(r.access_category))}</td><td>${esc(shown(ACCESS_LABEL(r.status)))}</td><td>${esc(shown(fmtPct(isBlank(r.pct_of_unit) ? null : r.pct_of_unit)))}</td><td>${esc(shown(fmtInt(isBlank(r.acres) ? null : r.acres)))}</td><td>${esc(shown(r.basis, ''))}${!isBlank(r.notes) ? `<br><span class="small">${esc(r.notes)}</span>` : ''}${r.source_url ? `<br>${extLink(r.source_url, 'Source')}` : ''}</td></tr>`
    )
    .join('')}</tbody></table></div>`;
}

function tmaForUnit(ctx, u) {
  const keys = new Set([u.code, ...(u.names || []), ...(u.landOwnership || []).map((r) => r.unit_name)].map(normKey).filter(Boolean));
  return ctx.tmaAreas.filter((t) => (Array.isArray(t.units) ? t.units : [t.units]).some((x) => keys.has(normKey(x))));
}

function huntsBySpecies(ctx, codes) {
  const order = speciesOrder(ctx);
  const by = new Map();
  for (const c of codes) {
    const e = ctx.huntByCode.get(String(c));
    if (!e) continue;
    if (!by.has(e.hunt.species)) by.set(e.hunt.species, []);
    by.get(e.hunt.species).push(c);
  }
  return order
    .filter((sp) => by.has(sp))
    .map((sp) => `<h3 class="h-mini" id="hunts-${esc(huntSlug(sp))}">${esc(sp)} <span class="count">${esc(plural(by.get(sp).length, 'hunt'))}</span></h3>${huntRowsTable(ctx, by.get(sp), { showSpecies: false })}`)
    .join('');
}

function unitBody(ctx, u) {
  const { s, state } = ctx;
  const videos = u.videoKeys.map((k) => ctx.videos.get(k)).filter(Boolean);
  const tmas = u.kind === 'unit' ? tmaForUnit(ctx, u) : [];
  const shownHunts = (u.hunts || []).filter((c) => ctx.huntByCode.has(String(c)));
  const land = (u.landOwnership || [])[0];
  const pub = land && !isBlank(land.known_public_pct) ? fmtPct(land.known_public_pct) : null;
  const deer = u.kind === 'deer-area';
  const mapLinks = (u.mapLinks || []).filter((m) => /^https?:\/\//.test(String(m.sourceUrl || '')));
  const locator = unitLocatorSvg(state, u, { caption: u.label });
  return `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/units/`, 'Units'], [`/${u.path}`, u.label]])}
${pageHead(`${esc(s.name)} · ${deer ? '2026 deer hunt area' : 'Unit'} · ${esc(ctx.year)} data`, esc(u.label), `${esc(plural(shownHunts.length, 'hunt'))} in the ${esc(s.name)} app${pub ? ` · ${esc(pub)} known public land` : ''}${videos.length ? ' · video tour' : ''}. Always confirm boundaries and access with the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>.`)}
${HUNTS_CSS}
<section class="section section-tight"><div class="wrap state-layout">
  <div class="hunt-main">
    ${factsList([
      [deer ? 'Hunt area' : 'Unit', u.code],
      ['Name', (u.names || [u.name]).join(' · ')],
      ...(deer ? [['Herd range', u.herdRange]] : []),
      ['Hunts in the app', String(shownHunts.length)],
    ])}
    ${videos.map((v, i) => videoTour(v, { deer, id: i ? `video-${i + 1}` : 'video' })).join('')}
    <h2 class="h-sub" id="hunts">Hunts in this ${deer ? 'area' : 'unit'}</h2>
    ${shownHunts.length ? huntsBySpecies(ctx, shownHunts) : `<p>No hunt in the ${esc(s.name)} app lists this ${deer ? 'area' : 'unit'}.</p>`}
    ${u.access && u.access.length ? `<h2 class="h-sub">Access details</h2>${accessTable(u.access)}` : ''}
    ${land ? CHART_ASSETS + landPanel(land) : `<h2 class="h-sub">Land ownership</h2><p>${NOT_PUBLISHED} for this ${deer ? 'area' : 'unit'}.</p>`}
    ${tmas.length ? `<h2 class="h-sub">Travel Management Areas</h2>${tmaList(tmas)}` : ''}
    ${u.wilderness && u.wilderness.length ? `<h2 class="h-sub">Wilderness areas / rules</h2>${wildernessList(u.wilderness, ctx.wildernessRules)}` : ''}
    <h2 class="h-sub">Official maps</h2>
    ${mapLinks.length ? `<ul class="link-list">${mapLinks.map((m) => `<li>${extLink(m.sourceUrl, m.label || m.sourceFilename || 'Official map')}${m.area ? ` <span class="small">· ${esc(m.area)}</span>` : ''}</li>`).join('')}</ul>` : `<p>${deer ? 'Official maps for the deer hunt areas are linked from each hunt page.' : `${NOT_PUBLISHED}: no official unit map link is listed.`}</p>`}
    <p class="small">Something wrong? <a href="/report-data/">Report incorrect data</a>.</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side">
    ${locator ? `<div class="side-card side-map"><h3>Where it is</h3>${locator}</div>` : ''}
    ${videos.length ? `<div class="side-card"><h3>Video tour</h3>${videos.map((v, i) => `<a href="#${i ? `video-${i + 1}` : 'video'}">${esc(v.title)}</a>`).join('')}</div>` : ''}
    <div class="side-card"><h3>${esc(s.name)}</h3><a href="/${state}/units/">All units</a><a href="/${state}/map/">Unit map</a><a href="/${state}/hunts/">All hunts</a>${ctx.videos.size ? `<a href="/${state}/videos/">Video tours</a>` : ''}<a href="/${state}/">${esc(s.name)} overview →</a></div>
  </aside>
</div></section>`;
}

function unitCards(ctx, list) {
  return `<div class="unit-grid">${list
    .map((u) => {
      const n = (u.hunts || []).filter((c) => ctx.huntByCode.has(String(c))).length;
      const land = (u.landOwnership || [])[0];
      const pub = land && !isBlank(land.known_public_pct) ? fmtPct(land.known_public_pct) : null;
      return `<a class="unit-card" href="/${u.path}"><strong>${esc(u.label)}</strong><span>${esc(plural(n, 'hunt'))}${pub ? ` · ${esc(pub)} public` : ''}</span>${u.videoKeys.length ? '<span class="chip chip-sm">Video tour</span>' : ''}</a>`;
    })
    .join('')}</div>`;
}

function unitIndex(ctx) {
  const { s, state } = ctx;
  return {
    path: `${state}/units/`,
    title: `${s.name} hunting units — land, access, maps and hunts`,
    description: `Every ${s.name} hunting unit in the HuntPlan app: land ownership, access, wilderness, travel management, official maps, video tours and the hunts in each unit.`,
    bodyClass: 'unit-index',
    body: `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/units/`, 'Units']])}
${pageHead(`${esc(s.name)} · ${esc(ctx.year)} data`, `${esc(s.name)} units`, `${esc(plural(ctx.units.length, 'unit'))}${ctx.deerAreas.length ? ` and ${esc(plural(ctx.deerAreas.length, '2026 deer hunt area'))}` : ''} from the ${esc(s.name)} app, with land ownership, access, maps and hunts.`)}
${HUNTS_CSS}
<section class="section section-tight"><div class="wrap">
  ${ctx.deerAreas.length ? `<nav class="jump"><a href="#units">Units <span>${ctx.units.length}</span></a><a href="#deer-areas">2026 deer hunt areas <span>${ctx.deerAreas.length}</span></a></nav>` : ''}
  <p><a class="btn btn-sm btn-accent" href="/${state}/map/">See every unit on the ${esc(s.name)} map →</a></p>
  ${publicLandChart(ctx.units)}
  <h2 class="h-sub" id="units">${s.slug === 'idaho' ? 'Game management units' : 'Wildlife management units'}</h2>
  ${unitCards(ctx, ctx.units)}
  ${ctx.deerAreas.length ? `<h2 class="h-sub" id="deer-areas">2026 deer hunt areas</h2><p class="small">In 2026 Eastern Oregon deer hunt areas replaced the old WMU-based mule deer hunt areas.</p>${unitCards(ctx, ctx.deerAreas)}` : ''}
  ${disclaimerBlock()}
</div></section>`,
  };
}

/** Unit pages + unit index for every live state with app unit data. */
export function unitPages() {
  const out = [];
  for (const s of LIVE_STATES) {
    const ctx = stateCtx(s.slug);
    const all = [...ctx.units, ...ctx.deerAreas];
    if (!all.length) continue;
    for (const u of all) {
      const n = (u.hunts || []).filter((c) => ctx.huntByCode.has(String(c))).length;
      out.push({
        path: u.path,
        title: `${s.name} ${u.label} — hunts, land and access`,
        description: `${s.name} ${u.label}: ${n} hunts, land ownership, access, wilderness and travel management${u.videoKeys.length ? ', and a narrated video tour' : ''}, from ${s.agencyShort} data.`,
        body: unitBody(ctx, u),
        bodyClass: 'unit',
      });
    }
    out.push(unitIndex(ctx));
  }
  return out;
}
