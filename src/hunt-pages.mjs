// Static hunt pages from the apps' data — PUBLIC fields only (docs/APP-DATA.md).
//   /<state>/hunts/              every hunt grouped by species (plain lists, no JS needed)
//   /<state>/hunts/<code>/       one hunt: the same sections, in the same order, as the app's full hunt page
// Paid fields (point-level odds, applicants, projections, history, harvest) are never written into static HTML.
// The page mounts <section id="hunt-paid" data-state data-hunt-code> and /js/hunt-detail.js fills it from the API
// for entitled users; everyone else keeps the locked "Pro" panel.
// Hunts the app hides (details.shownInApp === false: Idaho mountain lion and gray wolf lines) get no page,
// exactly as the app does not show them.

import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { stateData } from './site-data.mjs';
import {
  stateCtx, huntSlug, isBlank, shown, fmtInt, fmtDate, factsList, extLink, HUNTS_CSS, proLock, landRowForHunt, landPanel,
  tmaList, wildernessList, videoTour, speciesOrder, weaponLabel, seasonText, huntRowsTable, tagCountText, isDeer, plural, NOT_PUBLISHED, appFile, huntFacts,
} from './hunt-common.mjs';
import { unitPages } from './unit-pages.mjs';
import { videoPages } from './video-pages.mjs';
import { premiumPages } from './premium-pages.mjs';
import { unitLocatorSvg } from './map-pages.mjs';
import { idfgLandChart, tagBinsBySpecies } from './chart-data.mjs';
import { LIST_SCRIPTS, LIST_STYLES, listTools, speciesCharts, speciesIndex } from './charts-huntlists.mjs';
import { fromAppHunt } from '../public/js/finder-core.js';
import { CHART_ASSETS, chartCard, seasonStrip, tagCompare } from '../public/js/charts.js';

export { huntSlug };
export const seasonLabel = (h) => seasonText(h);

/** [{ code, hunt (public fields), years, path }] for a state's hunt pages (hunts the app shows). */
export function huntIndex(slug) {
  return stateCtx(slug).huntEntries;
}

/** Compact hunt summary for the state page: counts by species, linking to the full hunt list. '' with no data. */
export function huntTable(s) {
  const ctx = stateCtx(s.slug);
  if (!ctx.huntEntries.length) return '';
  const order = speciesOrder(ctx);
  const counts = new Map();
  for (const e of ctx.huntEntries) counts.set(e.hunt.species, (counts.get(e.hunt.species) || 0) + 1);
  return `<ul class="species-counts">${order
    .filter((sp) => counts.has(sp))
    .map((sp) => `<li><a href="/${s.slug}/hunts/#${esc(huntSlug(sp))}"><strong>${esc(sp)}</strong><span>${esc(plural(counts.get(sp), 'hunt'))}</span></a></li>`)
    .join('')}</ul>
<p><a class="btn btn-accent btn-sm" href="/${s.slug}/hunts/">All ${esc(ctx.huntEntries.length.toLocaleString('en-US'))} ${esc(s.name)} hunts</a> <a class="btn btn-ghost btn-ghost-dark btn-sm" href="/${s.slug}/units/">Units</a>${ctx.videos.size ? ` <a class="btn btn-ghost btn-ghost-dark btn-sm" href="/${s.slug}/videos/">Video tours</a>` : ''}</p>
<p class="small">${esc(ctx.year)} data from the ${esc(s.name)} app · seasons, weapons and tag counts are free. Draw odds by point level, applicants, projections, history and harvest need a <a href="/pricing/">${esc(s.name)} subscription</a>. Search and filter in the <a href="/hunts/">Hunt Finder</a>.</p>
${HUNTS_CSS}`;
}

// ---------------------------------------------------------------------------

const PAID_KEYS = {
  pointOdds: (d) => (d.projected2027ByResidency && Object.values(d.projected2027ByResidency).some((r) => r && Array.isArray(r.oddsByPoint2026) && r.oddsByPoint2026.length)) || (Array.isArray(d.pointDrawRows) && d.pointDrawRows.length),
  firstChoice: (d) => Object.keys(d).some((k) => /FirstChoice(Applicants|Drawn)20\d\d$/.test(k) && typeof d[k] === 'number') || !!d.drawOddsPrintedPct2026,
  secondChoice: (d) => !isBlank(d.secondChoiceStatus) || !!d.secondDrawing2026,
  projection: (d) => !!d.projected2027ByResidency,
  history: (d) => Array.isArray(d.historicDrawTrend) && d.historicDrawTrend.length,
  harvest: (d) => (Array.isArray(d.successRateRows) && d.successRateRows.length) || !isBlank(d.successRateLabel),
  nrGeneral: (d) => !!d.nonResidentGeneralDraw2026,
};

function paidItems(s, full) {
  const d = (full && full.details) || {};
  const pts = s.hasPoints;
  const items = [];
  if (PAID_KEYS.pointOdds(d)) items.push(pts ? 'Draw odds at every point level, residents and nonresidents separately' : 'Draw results, residents and nonresidents separately');
  if (PAID_KEYS.firstChoice(d)) items.push(pts ? 'First-choice applicants and tags drawn' : "First-choice applicants, tags drawn and IDFG's printed draw percent");
  if (PAID_KEYS.secondChoice(d)) items.push(s.slug === 'idaho' ? 'Second-choice results and the second drawing' : 'Second-choice outlook');
  if (PAID_KEYS.nrGeneral(d)) items.push('Nonresident general-tag draw by unit and choice');
  if (pts && PAID_KEYS.projection(d)) items.push('Estimated 2027 draw odds (HuntPlan projection, not an agency number)');
  if (PAID_KEYS.history(d)) items.push('Draw history by year');
  if (PAID_KEYS.harvest(d)) items.push('Harvest: hunters, animals taken and success rate');
  if (!items.length) items.push('Draw odds and history when the agency publishes them');
  return items;
}

const CHIPS = [
  ['isYouth', 'Youth hunt'],
  ['isNew', 'New hunt'],
  ['isGeneral', 'General season'],
  ['closedToNonresidents', 'Residents only'],
  ['isPrivateLandOnly', 'Private land only'],
  ['isOutfitterAllocated', 'Outfitter allocation'],
  ['isExtraTagHunt', 'Extra tag'],
  ['cwdTestingRequired', 'CWD testing required'],
];

function sourceBlock(ctx, h) {
  const d = h.details || {};
  const ids = Array.isArray(h.sourceIds) ? h.sourceIds : [];
  const recs = ids.map((id) => ctx.srcById.get(id)).filter(Boolean);
  const lines = [];
  for (const src of recs)
    lines.push(`<li>${extLink(src.url, src.title || src.url)}${src.publisher ? ` — ${esc(src.publisher)}` : ''}${src.year ? ` · ${esc(src.year)}` : ''}${src.retrievedAt ? ` · retrieved ${esc(fmtDate(src.retrievedAt))}` : ''}</li>`);
  const a = d.agencySource;
  if (a && typeof a === 'object')
    lines.push(`<li>Agency line: ${a.url ? extLink(a.url, a.file || 'agency file') : esc(a.file || '')}${a.printedPage != null ? `, printed page ${esc(a.printedPage)}` : ''}${a.pdfPage != null ? ` (PDF page ${esc(a.pdfPage)})` : ''}${a.line ? `<br><code class="agency-line">${esc(a.line)}</code>` : ''}</li>`);
  else if (!isBlank(d.sourceFile)) lines.push(`<li>Agency file: ${esc(d.sourceFile)}${!isBlank(d.regulationPage) ? `, regulation page ${esc(d.regulationPage)}` : ''}</li>`);
  if (!isBlank(d.officialDescriptionSource)) lines.push(`<li>Official description: ${esc(d.officialDescriptionSource)}</li>`);
  if (!isBlank(d.specialRequirementSource)) lines.push(`<li>Special requirement: ${esc(d.specialRequirementSource)}</li>`);
  if (!isBlank(d.transitionSource)) lines.push(`<li>Deer area transition: ${esc(d.transitionSource)}</li>`);
  if (!isBlank(d.elkDataSource)) lines.push(`<li>Elk herd data: ${esc(d.elkDataSource)}</li>`);
  return lines.length ? `<ul class="source-list">${lines.join('')}</ul>` : `<p>Source unavailable for this record. See <a href="/sources/${ctx.state}/">${esc(ctx.s.name)} sources</a>.</p>`;
}

function seasonsTable(d) {
  const rows = Array.isArray(d.seasonDates) ? d.seasonDates : [];
  if (rows.length < 2 && !(rows[0] && (rows[0].restriction || rows[0].notes))) return '';
  return `<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Season</th><th>Weapon</th><th>Take</th><th>Notes</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(shown(r.text || [fmtDate(r.open), fmtDate(r.close)].filter(Boolean).join(' – ')))}</td><td>${esc(shown(r.weapon))}</td><td>${esc(shown([r.sex, r.restriction].filter((x) => !isBlank(x)).join(' ')))}</td><td>${esc(shown(r.notes, ''))}</td></tr>`)
    .join('')}</tbody></table></div>`;
}

function legacyBlock(d) {
  const rows = Array.isArray(d.legacyHunts) ? d.legacyHunts : [];
  if (!rows.length && isBlank(d.legacySummary) && isBlank(d.deerTransitionNote)) return '';
  return `<h2 class="h-sub">2025 WMU reference</h2>
${factsList([['2026 herd range', d.deerHerdRangeName]])}
${rows.length ? `<div class="table-scroll"><table class="table table-compact"><thead><tr><th>2025 hunt</th><th>Name</th><th>Overlap</th><th>Section</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(shown(r.oldHuntNumber))}</td><td>${esc(shown(r.oldHuntName))}</td><td>${r.percentOverlap != null ? `${esc(r.percentOverlap)}%` : NOT_PUBLISHED}</td><td>${esc(shown(r.sourceSection, ''))}</td></tr>`)
    .join('')}</tbody></table></div>` : ''}
${!isBlank(d.legacySummary) ? `<p class="small">${esc(d.legacySummary)}</p>` : ''}
${!isBlank(d.deerTransitionNote) ? `<p class="small">${esc(d.deerTransitionNote)}</p>` : ''}`;
}

function herdBlock(h) {
  const d = h.details || {};
  let rows = [];
  if (h.species === 'Elk')
    rows = [['Elk bull:cow', d.bullCowRatio], ['Estimated elk', d.estimatedElkPopulation], ['Herd objective', d.herdObjectiveStatus], ...(isBlank(d.elkSurveyUnit) ? [] : [['Elk survey unit', d.elkSurveyUnit]])];
  else if (isDeer(h.species) && ('buckDoeRatio' in d || 'deerPopulation2022' in d))
    rows = [['Deer buck:doe', d.buckDoeRatio], ['Deer herd 2022 population', fmtInt(d.deerPopulation2022) ?? d.deerPopulation2022], ['Deer 5-year growth', d.deerGrowth5Year], ['Deer concern level', d.deerConcernLevel]];
  if (!rows.length || rows.every((r) => isBlank(r[1]))) return '';
  return `<h2 class="h-sub">Herd / unit notes</h2>${factsList(rows)}${!isBlank(d.deerHerdDataNote) && isDeer(h.species) ? `<p class="small">${esc(d.deerHerdDataNote)}</p>` : ''}`;
}

function idfgLandBlock(d) {
  const land = d.idfgLandByManager;
  if (!land) return isBlank(d.idfgLandByManagerNote) ? '' : `<h2 class="h-sub">Land ownership</h2><p>${esc(d.idfgLandByManagerNote)}</p>`;
  const mgrs = Array.isArray(land.managers) ? land.managers : [];
  return `<h2 class="h-sub">Land ownership</h2>
<p class="small">${esc(land.label || 'Land by managing agency, percent of the area (IDFG Hunt Planner).')}${land.scope ? ` Area: ${esc(land.scope)}.` : ''}</p>
${land.usable === false ? '' : idfgLandChart(mgrs)}
${land.usable === false || !mgrs.length ? `<p>${esc(land.note || "IDFG's printed figures for this area are not usable, so none are shown.")}</p>` : `<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Managing agency</th><th>Percent of the area (as printed)</th></tr></thead><tbody>${mgrs
    .map((m) => `<tr><td>${esc(m.manager)}</td><td>${esc(shown(m.printed))}</td></tr>`)
    .join('')}</tbody></table></div>`}
${land.idfgExplanation ? `<p class="small">${esc(land.idfgExplanation)}</p>` : ''}
${Array.isArray(land.nationalForests) && land.nationalForests.length ? `<p class="small"><strong>National forests:</strong> ${esc(land.nationalForests.join(', '))}</p>` : ''}
${Array.isArray(land.accessYes) && land.accessYes.length ? `<p class="small"><strong>Access Yes! areas:</strong> ${esc(land.accessYes.join(', '))}</p>` : ''}
<p class="small">IDFG publishes no public-land percent. ${land.pageUrl ? extLink(land.pageUrl, 'IDFG Hunt Planner page') : ''}${land.retrieved ? ` · read ${esc(fmtDate(land.retrieved))}` : ''}</p>`;
}

// Tag limits the agency prints for a whole zone or for nonresidents by unit (Idaho supplemental proclamation).
// Free: these are tag counts, not draw results. Values exactly as printed; "-" (none printed) reads "Not published".
function tagLimitsBlock(d) {
  const out = [];
  const z = d.zoneTagLimits2026;
  if (z && typeof z === 'object') {
    const cell = (n, printed) => shown(fmtInt(n) ?? (printed === '-' ? null : printed));
    const line = z.agencyLine || {};
    out.push(`<h2 class="h-sub">Zone tag limits</h2>
${factsList([
  ['Nonresident tags', cell(z.nonresident_tags, z.nonresident_tags_as_printed)],
  ['Outfitter allocated tags', cell(z.outfitter_allocated_tags, z.outfitter_allocated_tags_as_printed)],
  ['Resident tags', cell(z.resident_tags, z.resident_tags_as_printed)],
  ['Total capped tags', cell(z.total_capped_tags, z.total_capped_tags_as_printed)],
])}
${!isBlank(z.star_note) ? `<p class="small">${esc(z.star_note)}</p>` : ''}${!isBlank(z.agency_caveat) ? `<p class="small">${esc(z.agency_caveat)}</p>` : ''}
${line.url ? `<p class="small">Source: ${extLink(line.url, line.file || 'agency proclamation')}${line.page ? `, page ${esc(line.page)}` : ''}.</p>` : ''}`);
  }
  const rows = Array.isArray(d.nonResidentTagLimitsByUnit) ? d.nonResidentTagLimitsByUnit.filter((r) => r && typeof r === 'object') : [];
  if (rows.length) {
    const src = rows.find((r) => r.file);
    out.push(`<h2 class="h-sub">Nonresident tag limits by unit</h2>
<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Unit</th><th>Nonresident tags</th><th>Outfitter allocation</th><th>Total</th></tr></thead><tbody>${rows
      .map((r) => `<tr><td>${esc(shown(r.unit))}</td><td>${esc(shown(fmtInt(r.nonresident_tags)))}</td><td>${esc(shown(fmtInt(r.outfitter_allocation_tags)))}</td><td>${esc(shown(fmtInt(r.total)))}</td></tr>`)
      .join('')}</tbody></table></div>
${src ? `<p class="small">Source: ${esc(src.file)}${src.page ? `, page ${esc(src.page)}` : ''}.</p>` : ''}`);
  }
  return out.join('\n');
}


// The Idaho pack (app 528d8fb) puts IDFG's application codes and the tag quota line into each hunt's description, which
// the app shows under "Regulation Description". The whole description stays paid here (it also carries the harvest
// success rate), so only these two lines are copied out, word for word with the app's own labels. Both are free in the
// app (codes and tag counts). Hunts without the lines (Oregon) show nothing.
const APPLY_LINE_RE = /^(Application codes \(IDFG\)|Tag quota \([^)]*\)): (.+)$/;
export function applyLines(details) {
  const out = [];
  for (const line of String((details && details.description) || '').split('\n')) {
    const m = APPLY_LINE_RE.exec(line.trim());
    if (m) out.push([m[1], m[2]]);
  }
  return out;
}
function applyLinesBlock(d) {
  const rows = applyLines(d);
  if (!rows.length) return '';
  return `<h2 class="h-sub">Application codes and tag quota</h2>
    ${factsList(rows.map(([k, v]) => (k.startsWith('Application codes') ? [k, `<ul class="checks">${v.split(' | ').map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`, true] : [k, v])))}`;
}

function huntBody(ctx, entry, full) {
  const { s, state } = ctx;
  const h = entry.hunt;
  const d = h.details || {};
  const year = h.year;
  const tags = tagCountText(h);
  const units = ctx.unitsForHunt.get(String(h.huntCode)) || [];
  const locator = units.length ? unitLocatorSvg(state, units, { caption: units.length === 1 ? units[0].label : 'Units in this hunt' }) : '';
  const video = d.recapVideoKey ? ctx.videos.get(d.recapVideoKey) : null;
  const videoHome = video ? ctx.videoHome.get(video.key) : null;
  const chips = CHIPS.filter(([k]) => d[k] === true).map(([, label]) => label);
  const yearInfo = ctx.data.years.find((y) => String(y.year) === String(year));
  const land = landRowForHunt(ctx, h);
  const tmaRows = Array.isArray(d.tmaDetails) ? d.tmaDetails : [];
  const wildRows = Array.isArray(d.wildernessDetails) ? d.wildernessDetails : [];
  const mapLinks = [];
  const seenMap = new Set();
  const addMap = (url, label) => {
    if (!/^https?:\/\//.test(String(url || '')) || seenMap.has(url)) return;
    seenMap.add(url);
    mapLinks.push(extLink(url, label));
  };
  for (const u of units) for (const m of u.mapLinks || []) addMap(m.sourceUrl, m.label || `${u.label} map`);
  addMap(d.mapSourceUrl, d.hasOfficialMap ? 'Official hunt map' : `${s.agencyShort} maps`);
  addMap(d.tmaMapUrl, 'Travel Management Area map');
  for (const r of tmaRows) for (const m of r.mapUrls || []) addMap(m.url, `TMA ${r.areaNo || ''} ${m.label || 'map'}`.replace(/\s+/g, ' '));
  const unitName = !isBlank(d.unitName) ? d.unitName : h.units && h.units.join(', ');
  const subName = !isBlank(d.huntArea) && d.huntArea !== unitName ? d.huntArea : null;
  const who = d.closedToNonresidents === true ? `${s.name} residents only${!isBlank(d.closedToNonresidentsNote) ? ` (${d.closedToNonresidentsNote})` : ''}` : d.isYouth ? 'Youth hunters (see the agency rules for ages)' : 'Residents and nonresidents';

  const facts = [
    ['Season', seasonText(h)],
    ['What you can take', h.bagLimit ?? d.bagLimit],
    ['Weapon', weaponLabel(ctx, h)],
    [`${year} tags`, tags],
    ...(!isBlank(d.residentTags2026) || !isBlank(d.nonResidentTags2026) ? [['Resident / nonresident tags', `${shown(fmtInt(d.residentTags2026) ?? d.residentTags2026)} / ${shown(fmtInt(d.nonResidentTags2026) ?? d.nonResidentTags2026)}`]] : []),
    ['Who can apply', who],
    ['Unit / area', unitName],
    ...(subName ? [['Hunt area', subName]] : []),
    ...(!isBlank(d.huntAreaCode) ? [['Hunt area code', d.huntAreaCode]] : []),
    ...(!isBlank(d.elkZone) ? [['Elk zone', d.elkZone]] : []),
    ['Draw', s.hasPoints ? (h.drawType === 'random' ? 'Random draw (points are not used)' : d.isGeneral ? 'General season (no draw)' : 'Controlled hunt, preference points') : d.isGeneral ? 'General season' : 'Random draw, no points'],
    ['Regulation page', d.regulationPage],
    ['Data year', year],
  ];

  const unitLinks = units.length
    ? `<ul class="tags unit-links">${units.map((u) => `<li><a href="/${u.path}">${esc(u.label)}</a></li>`).join('')}</ul>`
    : '';

  return `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/hunts/`, 'Hunts'], [`/${entry.path}`, `Hunt ${h.huntCode}`]])}
${pageHead(`${esc(s.name)} · ${esc(h.species)} · ${esc(year)} data`, `${esc(h.huntCode)} — ${esc(h.name)}`, `Official hunt code <strong>${esc(h.huntCode)}</strong>. Always confirm with the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a> before applying.`)}
${HUNTS_CSS}
<section class="section section-tight"><div class="wrap state-layout">
  <div class="hunt-main">
    <div class="hunt-chips">${[h.species, weaponLabel(ctx, h), ...chips].filter(Boolean).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
    <h2 class="h-sub">Hunt details</h2>
    ${factsList(facts)}
    ${CHART_ASSETS}
    ${chartCard({ title: 'Season', body: seasonStrip(fromAppHunt(h, s).ranges) })}
    ${tagCompare({ bins: tagBinsBySpecies(state)[h.species], tags: h.tags, species: h.species, state: s.name })}
    ${seasonsTable(d)}
    ${tagLimitsBlock(d)}
    ${!isBlank(d.restrictionNotes) ? `<p class="callout"><strong>Restriction:</strong> ${esc(d.restrictionNotes)}</p>` : ''}
    ${d.cwdTestingRequired || !isBlank(d.specialRequirement) ? `<p class="callout"><strong>Special requirement:</strong> ${esc(shown(d.specialRequirement, 'CWD sampling required'))}</p>` : ''}
    ${!isBlank(d.huntNameNote) ? `<p class="small">${esc(d.huntNameNote)}</p>` : ''}
    ${applyLinesBlock(full && full.details)}
    ${!s.hasPoints ? `<p class="small">${esc(s.name)} has no preference point system — controlled hunts are drawn at random.</p>` : ''}

    <div id="hunt-paid" class="hunt-paid" data-state="${esc(state)}" data-hunt-code="${esc(h.huntCode)}" data-hunt-id="${esc(h.id)}" data-year="${esc(year)}">
      ${proLock('Draw odds, history and harvest', paidItems(s, full), s, 'hunt-lock')}
    </div>

    ${video ? videoTour(video, { deer: isDeer(h.species), id: 'video' }) + (videoHome ? `<p class="small">Also on the <a href="/${videoHome.path}">${esc(videoHome.label)}</a> page.</p>` : '') : ''}

    <h2 class="h-sub">Maps</h2>
    ${mapLinks.length ? `<ul class="link-list">${mapLinks.map((l) => `<li>${l}</li>`).join('')}</ul>` : `<p>${NOT_PUBLISHED}: no official map link is listed for this hunt.</p>`}

    <h2 class="h-sub">Hunt basics</h2>
    ${factsList([
      ['Unit', unitName],
      ['Sub-hunt', subName],
      ['Unit number', d.unitNumber ?? (Array.isArray(d.unitCodes) && d.unitCodes.length ? d.unitCodes.join(', ') : null)],
      ['Regulation page', d.regulationPage],
    ])}
    ${unitLinks ? `<p class="small">Unit pages:</p>${unitLinks}` : ''}

    ${state === 'oregon' && isDeer(h.species) ? legacyBlock(d) : ''}

    <h2 class="h-sub">Access / huntability</h2>
    ${factsList([
      ['Public land', state === 'idaho' ? (d.idfgLandByManager ? 'IDFG publishes no public-land percent (land by managing agency below)' : null) : d.publicLandText ?? d.publicLandPercent],
      ['Huntable land', d.huntableLandText],
      ['Travel access', d.travelManagementArea ?? d.accessNotes],
      ...(!isBlank(d.accessNotes) && d.accessNotes !== d.travelManagementArea ? [['Access notes', d.accessNotes]] : []),
      ...(!isBlank(d.conditionalAccessText) ? [['Conditional access', d.conditionalAccessText]] : []),
    ])}
    ${state === 'idaho' ? idfgLandBlock(d) : land ? landPanel(land.row, { heading: 'Land ownership', viaLink: land.via ? `<p class="small">From the <a href="/${land.via.path}">${esc(land.via.label)}</a> land dataset.</p>` : '' }) : `<h2 class="h-sub">Land ownership</h2><p>${NOT_PUBLISHED} for this hunt's area.</p>`}
    ${tmaRows.length ? `<h2 class="h-sub">Travel Management Areas</h2>${tmaList(tmaRows)}` : ''}

    <h2 class="h-sub">Wilderness areas / rules</h2>
    ${wildRows.length ? wildernessList(wildRows, d.wildernessRules || ctx.wildernessRules) : '<p>No wilderness area is flagged for this hunt.</p>'}

    ${herdBlock(h)}

    ${!isBlank(d.officialDescriptionFull) ? `<h2 class="h-sub">Official hunt area description</h2>
    <blockquote class="official-desc">${!isBlank(d.officialDescriptionTitle) ? `<p><strong>${esc(d.officialDescriptionTitle)}</strong></p>` : ''}<p>${esc(d.officialDescriptionFull).replace(/\n+/g, '</p><p>')}</p><footer>Official source: ${esc(shown(d.officialDescriptionSource, s.agency))}</footer></blockquote>` : `<h2 class="h-sub">Official hunt area description</h2><p>${NOT_PUBLISHED} in the ${esc(s.name)} app for this hunt. See the ${extLink(appFile(state, 'guide')?.guide?.OFFICIAL_LINKS?.regs || s.agencyUrl, `${s.agencyShort} regulations`)}.</p>`}
    ${!isBlank(d.boundaryDescription) && d.boundaryDescription !== d.officialDescriptionFull ? `<h2 class="h-sub">Boundary</h2><p>${esc(d.boundaryDescription)}</p>` : ''}
    ${!isBlank(d.newHuntHistoryNote) ? `<p class="small">${esc(d.newHuntHistoryNote)}</p>` : ''}

    <h2 class="h-sub">Official sources</h2>
    ${sourceBlock(ctx, h)}
    <p class="small">Data year ${esc(year)}${yearInfo && yearInfo.verifiedAt ? ` · last verified ${esc(fmtDate(yearInfo.verifiedAt))}` : ''}. Something wrong? <a href="/report-data/">Report incorrect data</a> for hunt ${esc(h.huntCode)}.</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side">
    <div class="side-card"><h3>Actions</h3>
      <a href="/hunts/?state=${esc(state)}&amp;code=${encodeURIComponent(h.huntCode)}">Open in Hunt Finder</a>
      <a href="/hunts/compare/">Compare hunts</a>
      <a href="/five-year-plan/">Add to Five-Year Plan</a>
      ${d.agencySource && d.agencySource.url ? `<a href="${esc(d.agencySource.url)}" rel="noopener">Open agency source</a>` : ''}
    </div>
    ${locator ? `<div class="side-card side-map"><h3>Where it is</h3>${locator}</div>` : ''}
    ${units.length ? `<div class="side-card"><h3>Units</h3>${units.map((u) => `<a href="/${u.path}">${esc(u.label)}</a>`).join('')}</div>` : ''}
    ${video ? `<div class="side-card"><h3>Video tour</h3><a href="#video">${esc(video.title)}</a></div>` : ''}
    <div class="side-card"><h3>Data year</h3><p>${esc(year)}</p><a href="/data-status/">Data status</a></div>
    <div class="side-card"><h3>${esc(s.name)}</h3><a href="/${state}/hunts/">All ${esc(s.name)} hunts</a><a href="/${state}/units/">${esc(s.name)} units</a><a href="/${state}/">${esc(s.name)} overview →</a></div>
  </aside>
</div></section>
<script type="module" src="/js/hunt-detail.js"></script>`;
}

/** Every hunt detail page across live states (hunts the app shows). */
export function huntPages() {
  const out = [];
  for (const s of LIVE_STATES) {
    const ctx = stateCtx(s.slug);
    if (!ctx.huntEntries.length) continue;
    const fullByCode = new Map(stateData(s.slug).hunts.map((h) => [String(h.huntCode), h]));
    for (const entry of ctx.huntEntries) {
      const h = entry.hunt;
      out.push({
        path: entry.path,
        title: `${s.name} Hunt ${h.huntCode} — ${h.name}`,
        description: `${s.name} hunt ${h.huntCode}: ${h.name}. ${h.species || ''}, ${weaponLabel(ctx, h) || ''}, season ${seasonText(h)}.${tagCountText(h) ? ` ${h.year} tags: ${tagCountText(h)}.` : ''} ${h.year} data from ${s.agencyShort}, with units, land, access, maps and the official description.`.replace(/\s+/g, ' ').trim().slice(0, 300),
        body: huntBody(ctx, entry, fullByCode.get(String(h.huntCode))),
        bodyClass: 'hunt',
      });
    }
    out.push(huntIndexPage(ctx));
  }
  return out;
}

function huntIndexPage(ctx) {
  const { s, state } = ctx;
  const order = speciesOrder(ctx);
  const bySp = new Map();
  for (const e of ctx.huntEntries) {
    if (!bySp.has(e.hunt.species)) bySp.set(e.hunt.species, []);
    bySp.get(e.hunt.species).push(e.code);
  }
  const recs = new Map(ctx.huntEntries.map((e) => [e.code, huntFacts(ctx, e.hunt)]));
  const groups = order.filter((sp) => bySp.has(sp)).map((sp) => ({ label: sp, id: huntSlug(sp), codes: bySp.get(sp), recs: bySp.get(sp).map((c) => recs.get(c)) }));
  return {
    path: `${state}/hunts/`,
    title: `${s.name} hunts ${ctx.year} — every hunt code by species`,
    description: `All ${ctx.huntEntries.length} ${s.name} hunts in the ${ctx.year} data, grouped by species, with weapon, season dates and tag numbers from ${s.agencyShort}.`,
    bodyClass: 'hunt-index',
    styles: LIST_STYLES,
    body: `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/hunts/`, 'Hunts']])}
${pageHead(`${esc(s.name)} · ${esc(ctx.year)} data`, `${esc(s.name)} hunts`, `${esc(ctx.huntEntries.length.toLocaleString('en-US'))} hunts from the ${esc(s.name)} app, grouped by species. Sort and filter them here, or search every state in the <a href="/hunts/">Hunt Finder</a>.`)}
${LIST_SCRIPTS}
<section class="section section-tight"><div class="wrap">
  ${speciesIndex(groups.map((g) => ({ label: g.label, href: `#${g.id}`, count: g.codes.length, recs: g.recs })), { state: s.name })}
  ${ctx.videos.size ? `<p class="hl-video"><a class="btn btn-ghost btn-ghost-dark btn-sm" href="/${state}/videos/">Watch the unit video tours</a></p>` : ''}
  ${listTools([...recs.values()])}
  ${groups.map((g) => `<section class="hl-species"><h2 class="h-sub" id="${esc(g.id)}">${esc(g.label)} <span class="count">${esc(plural(g.codes.length, 'hunt'))}</span></h2>${speciesCharts({ recs: g.recs, label: g.label.toLowerCase(), level: 'h3' })}${huntRowsTable(ctx, g.codes, { sortFor: g.id })}</section>`).join('\n')}
  ${ctx.hidden ? `<p class="small">${esc(plural(ctx.hidden, 'hunt line'))} the ${esc(s.name)} app does not show yet (over-the-counter only species) are left out here too.</p>` : ''}
  <p class="small">Seasons, weapons and tag counts are free. Draw odds, applicants, history and harvest are part of a <a href="/pricing/">${esc(s.name)} subscription</a>.</p>
  ${disclaimerBlock()}
</div></section>`,
  };
}

/** Every page this module family adds: hunt pages + hunt indexes, units, videos, premium hunts. */
export function extraPages() {
  return [...huntPages(), ...unitPages(), ...videoPages(), ...premiumPages()];
}
