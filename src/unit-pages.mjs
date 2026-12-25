// Unit pages from the apps' public unit data (data/app/<state>/units.json, docs/APP-DATA.md):
//   /<state>/units/              index of units (and, for Oregon, the 2026 deer hunt areas)
//   /<state>/units/<unit-slug>/  map, land split, video tours, season picture, then hunts, access, land ownership, wilderness, TMAs, official maps

import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import {
  stateCtx, isBlank, shown, fmtPct, fmtInt, mmss, num, factsList, extLink, HUNTS_CSS, landPanel, tmaList, wildernessList,
  videoTour, speciesOrder, huntRowsTable, normKey, plural, NOT_PUBLISHED, huntSlug,
} from './hunt-common.mjs';
import { MAP_CSS, mapThumb, unitAreaMap, unitLocatorSvg, unitOutline } from './map-pages.mjs';
import { CHART_ASSETS, landChart } from './chart-data.mjs';
import { landCompare, printedPrivate, publicPct, seasonPicture, unitHuntCodes } from './charts-units.mjs';
import { barList, chartCard } from '../public/js/charts.js';

export const UNITS_CSS = '<link rel="stylesheet" href="/units.css">';

const ACCESS_LABEL = (c) => String(c || '').replace(/_/g, ' ').replace(/^\w/, (x) => x.toUpperCase());

function accessTable(rows) {
  if (!rows || !rows.length) return '';
  return `<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Access</th><th>Status</th><th>Share of unit</th><th>Acres</th><th>Basis and notes</th></tr></thead><tbody>${rows
    .map(
      (r) => `<tr><td>${esc(ACCESS_LABEL(r.access_category))}</td><td>${esc(shown(ACCESS_LABEL(r.status)))}</td><td>${esc(shown(fmtPct(isBlank(r.pct_of_unit) ? null : r.pct_of_unit)))}</td><td>${esc(shown(fmtInt(isBlank(r.acres) ? null : r.acres)))}</td><td>${esc(shown(r.basis, ''))}${!isBlank(r.notes) ? `<br><span class="small">${esc(r.notes)}</span>` : ''}${r.source_url ? `<br>${extLink(r.source_url, 'Source')}` : ''}</td></tr>`
    )
    .join('')}</tbody></table></div>`;
}

// ODFW's travel management list shortens two words the unit names spell out ("Evans Cr", "Snake Rvr").
const fullName = (x) => String(x ?? '').replace(/\bCr$/, 'Creek').replace(/\bRvr$/, 'River');
function tmaForUnit(ctx, u) {
  const keys = new Set([u.code, ...(u.names || []), ...(u.landOwnership || []).map((r) => r.unit_name)].map(normKey).filter(Boolean));
  return ctx.tmaAreas.filter((t) => (Array.isArray(t.units) ? t.units : [t.units]).some((x) => keys.has(normKey(fullName(x)))));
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
  const shownHunts = unitHuntCodes(ctx, u);
  const land = (u.landOwnership || [])[0];
  const pub = land && !isBlank(land.known_public_pct) ? fmtPct(land.known_public_pct) : null;
  const deer = u.kind === 'deer-area';
  const priv = printedPrivate(land);
  const mapLinks = (u.mapLinks || []).filter((m) => /^https?:\/\//.test(String(m.sourceUrl || '')));
  const area = unitAreaMap(state, u);
  const place = deer ? 'area' : 'unit';
  const seconds = videos.reduce((t, v) => t + v.parts.reduce((n, p) => n + (num(p.seconds) || 0), 0), 0);
  const acres = land && !isBlank(land.total_acres) ? fmtInt(land.total_acres) : null;
  const stats = [
    [String(shownHunts.length), shownHunts.length === 1 ? 'hunt' : 'hunts', '#hunts'],
    pub && [pub, 'known public land', '#land'],
    !pub && priv && [priv.printed, 'private land, as IDFG prints it', '#land'],
    acres && [acres, 'acres'],
    seconds && [mmss(seconds), 'video tour', '#video'],
  ].filter(Boolean);
  const season = seasonPicture(ctx, shownHunts, { place });
  const split = landChart(land);
  const facts = [
    ...((u.names || []).length > 1 ? [['Name', u.names.join(' · ')]] : []),
    ...(deer ? [['Herd range', u.herdRange]] : []),
  ];
  const locator = unitLocatorSvg(state, u, { caption: u.label });
  return `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/units/`, 'Units'], [`/${u.path}`, u.label]])}
${pageHead(`${esc(s.name)} · ${deer ? '2026 deer hunt area' : 'Unit'} · ${esc(ctx.year)} data`, esc(u.label), `The map, the land, the seasons and every hunt in the ${esc(s.name)} app for this ${place}. Always confirm boundaries and access with the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>.`)}
${HUNTS_CSS}${MAP_CSS}${UNITS_CSS}
${CHART_ASSETS}
<section class="section section-tight u-open"><div class="wrap">
  <ul class="u-stats">${stats.map(([n, t, href]) => `<li>${href ? `<a href="${href}">` : '<div>'}<strong>${esc(n)}</strong> <span>${esc(t)}</span>${href ? '</a>' : '</div>'}</li>`).join('')}</ul>
  <h2 class="visually-hidden">Map and land</h2>
  <div class="u-top${area && split ? '' : ' u-top-one'}">
    ${area}
    ${split ? `<div class="u-land">${split}${landCompare(ctx, u)}<p class="small">${pub ? 'Public land isn’t always reachable. Check access before you go.' : `${esc(s.agencyShort)} publishes no public-land percent. These are the figures it prints for who manages the land.`} <a href="#land">All land figures</a></p></div>` : ''}
  </div>
  ${videos.map((v, i) => videoTour(v, { deer, id: i ? `video-${i + 1}` : 'video' })).join('')}
</div></section>
<section class="section section-tight u-rest"><div class="wrap state-layout">
  <div class="hunt-main">
    ${season ? `<h2 class="visually-hidden">Seasons</h2>${season}` : ''}
    <h2 class="h-sub" id="hunts">Hunts in this ${deer ? 'area' : 'unit'}</h2>
    ${shownHunts.length ? huntsBySpecies(ctx, shownHunts) : `<p>No hunt in the ${esc(s.name)} app lists this ${deer ? 'area' : 'unit'}.</p>`}
    ${u.access && u.access.length ? `<h2 class="h-sub">Access details</h2>${accessTable(u.access)}` : ''}
    ${land ? `<div id="land">${landPanel(land, { chart: !split })}</div>` : `<h2 class="h-sub" id="land">Land ownership</h2><p>${NOT_PUBLISHED} for this ${deer ? 'area' : 'unit'}.</p>`}
    ${tmas.length ? `<h2 class="h-sub">Travel Management Areas</h2>${tmaList(tmas)}` : ''}
    ${u.wilderness && u.wilderness.length ? `<h2 class="h-sub">Wilderness areas / rules</h2>${wildernessList(u.wilderness, ctx.wildernessRules)}` : ''}
    ${facts.length ? factsList(facts) : ''}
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

const PCT_STEPS = [25, 50, 75];

/** One unit as a card: outline, name, hunts bar, land bar. data-* carry the figures js/units-list.js sorts by. */
function unitCard(ctx, u, maxHunts) {
  const codes = unitHuntCodes(ctx, u);
  const land = (u.landOwnership || [])[0];
  const pub = publicPct(land);
  const priv = printedPrivate(land);
  const pct = pub !== null ? pub : priv ? priv.pct : null;
  const species = speciesOrder(ctx).filter((sp) => codes.some((c) => ctx.huntByCode.get(c).hunt.species === sp));
  const meter = (value, max, text, cls) => `<span class="um"><span class="um-t">${text}</span><span class="um-b" aria-hidden="true"><i class="${cls}" style="width:${Math.round((value / max) * 1000) / 10}%"></i></span></span>`;
  const landText = pub !== null ? `<b>${esc(fmtPct(pub))}</b> public land` : priv ? `<b>${esc(priv.printed)}</b> private` : null;
  return `<li data-n="${codes.length}"${pct === null ? '' : ` data-p="${pct}"`} data-s="${esc(species.join('|'))}" data-q="${esc(`${u.code} ${u.label}`.toLowerCase())}"><a class="unit-row" href="/${u.path}">${unitOutline(ctx.state, u)}<strong>${esc(u.label.replace(/^Deer hunt area /, ''))}</strong>
${meter(codes.length, maxHunts, `<b>${codes.length}</b> ${codes.length === 1 ? 'hunt' : 'hunts'}`, 'um-h')}
${landText ? meter(pct, 100, landText, pub !== null ? 'um-p' : 'um-v') : `<span class="um"><span class="um-t">${ctx.state === 'idaho' ? 'IDFG prints no private-land line' : `Public land: ${NOT_PUBLISHED.toLowerCase()}`}</span></span>`}
<span class="ur-sp small">${species.length ? esc(species.join(', ')) : 'No hunts in the app'}</span></a>${u.videoKeys.length ? `<a class="ur-video" href="/${u.path}#video">Video tour<span class="visually-hidden">: ${esc(u.label)}</span></a>` : ''}</li>`;
}

function unitIndex(ctx) {
  const { s, state } = ctx;
  const all = [...ctx.units, ...ctx.deerAreas];
  const count = (u) => unitHuntCodes(ctx, u).length;
  const maxHunts = Math.max(1, ...all.map(count));
  const row = (u) => (u.landOwnership || [])[0];
  const hasPub = all.some((u) => publicPct(row(u)) !== null);
  const hasPriv = !hasPub && all.some((u) => printedPrivate(row(u)));
  const speciesList = speciesOrder(ctx).filter((sp) => all.some((u) => unitHuntCodes(ctx, u).some((c) => ctx.huntByCode.get(c).hunt.species === sp)));
  const land = ctx.units.filter((u) => count(u) && publicPct(row(u)) !== null).sort((a, b) => publicPct(row(b)) - publicPct(row(a)));
  const TOP = 10;
  const top = land.length >= TOP
    ? chartCard({ title: 'Huntable units with the most public land', sub: 'Known public land, percent of the unit. Units with no hunts are left out.', body: barList(land.slice(0, TOP).map((u) => ({ label: u.label, href: `/${u.path}`, value: publicPct(row(u)) })), { format: (n) => fmtPct(n), max: 100 }), note: 'Public land isn’t always reachable. Check access on the unit’s page.' })
    : chartCard({ title: 'Units with the most hunts', sub: `Hunts listed for the unit in the ${s.name} app`, body: barList([...ctx.units].sort((a, b) => count(b) - count(a)).slice(0, TOP).map((u) => ({ label: u.label, href: `/${u.path}`, value: count(u) }))), note: 'A hunt listed under several units counts once in each. More hunts doesn’t mean more tags.' });
  const thumb = mapThumb(state);
  const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
  const controls = `<form class="ul-controls" role="search" aria-label="Sort and filter units"><fieldset disabled><legend class="visually-hidden">Sort and filter</legend>
<label>Find<input type="search" name="q" placeholder="Number or name" autocomplete="off"></label>
<label>Sort by<select name="sort">${opt('', 'Unit number')}${hasPub ? opt('p-desc', 'Most public land') : ''}${hasPriv ? opt('p-asc', 'Least private land') : ''}${opt('n-desc', 'Most hunts')}${opt('n-asc', 'Fewest hunts')}</select></label>
${hasPub ? `<label>Public land<select name="pmin">${opt('', 'Any')}${PCT_STEPS.map((n) => opt(n, `${n}% or more`)).join('')}</select></label>` : ''}
${hasPriv ? `<label>Private land<select name="pmax">${opt('', 'Any')}${PCT_STEPS.map((n) => opt(n, `${n}% or less`)).join('')}</select></label>` : ''}
<label>Hunts<select name="nmin">${opt('', 'Any')}${[1, 5, 10, 20].filter((n) => n < maxHunts).map((n) => opt(n, `${n} or more`)).join('')}</select></label>
<label>Species<select name="s">${opt('', 'Any')}${speciesList.map((x) => opt(x, x)).join('')}</select></label>
<button type="reset" class="btn btn-sm btn-ghost btn-ghost-dark">Clear</button></fieldset><p class="ul-status small" role="status">${all.length} listed.</p></form>`;
  const list = (units) => `<ul class="unit-rows">${units.map((u) => unitCard(ctx, u, maxHunts)).join('')}</ul>`;
  return {
    path: `${state}/units/`,
    title: `${s.name} hunting units: land, access, maps and hunts`,
    description: `Every ${s.name} hunting unit in the HuntPlan app: land ownership, access, wilderness, travel management, official maps${ctx.videos.size ? ', video tours' : ''} and the hunts in each unit.`,
    bodyClass: 'unit-index',
    body: `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/units/`, 'Units']])}
${pageHead(`${esc(s.name)} · ${esc(ctx.year)} data`, `${esc(s.name)} units`, `Compare ${esc(plural(ctx.units.length, 'unit'))}${ctx.deerAreas.length ? ` and ${esc(plural(ctx.deerAreas.length, '2026 deer hunt area'))}` : ''} by land and by number of hunts, then open one for its map, seasons and access.`)}
${HUNTS_CSS}${MAP_CSS}${UNITS_CSS}
${CHART_ASSETS}
<section class="section section-tight"><div class="wrap">
  <h2 class="visually-hidden">${esc(s.name)} at a glance</h2>
  <div class="ui-top">${thumb ? `<div class="chart ui-map"><a href="/${state}/map/">${thumb.replace(/\n<p/, `<span class="btn btn-sm btn-accent">Open the ${esc(s.name)} map</span></a><p`)}</div>` : `<p><a class="btn btn-sm btn-accent" href="/${state}/map/">Official ${esc(s.name)} unit maps</a></p>`}${top}</div>
  ${hasPriv ? `<p class="small">${esc(s.agencyShort)} publishes no public-land percent, so none is shown. “Private land” is the percent ${esc(s.agencyShort)} prints for each unit.</p>` : ''}
  <div data-unit-list>
  ${controls}
  ${ctx.deerAreas.length ? `<nav class="jump" aria-label="Unit lists"><a href="#units">Units</a><a href="#deer-areas">2026 deer hunt areas</a></nav>` : ''}
  <h2 class="h-sub" id="units">${s.slug === 'idaho' ? 'Game management units' : 'Wildlife management units'} <span class="count">${ctx.units.length}</span></h2>
  ${list(ctx.units)}
  ${ctx.deerAreas.length ? `<h2 class="h-sub" id="deer-areas">2026 deer hunt areas <span class="count">${ctx.deerAreas.length}</span></h2><p class="small">In 2026 Eastern Oregon deer hunt areas replaced the old WMU-based mule deer hunt areas.</p>${list(ctx.deerAreas)}` : ''}
  </div>
  ${disclaimerBlock()}
</div></section>
<script type="module" src="/js/units-list.js"></script>`,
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
      const n = unitHuntCodes(ctx, u).length;
      out.push({
        path: u.path,
        title: `${s.name} ${u.label}: hunts, land and access`,
        description: `${s.name} ${u.label}: ${plural(n, 'hunt')}, land ownership, access, wilderness and travel management${u.videoKeys.length ? ', and a narrated video tour' : ''}, from ${s.agencyShort} data.`,
        body: unitBody(ctx, u),
        bodyClass: 'unit',
      });
    }
    out.push(unitIndex(ctx));
  }
  return out;
}
