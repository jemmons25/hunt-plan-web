// Static hunt pages from the apps' data — PUBLIC fields only (docs/APP-DATA.md).
//   /<state>/hunts/              every hunt grouped by species (plain lists, no JS needed)
//   /<state>/hunts/<code>/       one hunt: the same sections, in the same order, as the app's full hunt page
// Paid fields (point-level odds, applicants, projections, history, harvest) are never written into static HTML.
// The page mounts <section id="hunt-paid" data-state data-hunt-code> and /js/hunt-detail.js fills it from the API
// for entitled users; everyone else keeps the locked "Pro" panel.
// Idaho's mountain lion and gray wolf seasons are listed too, though the app itself leaves them out
// (details.shownInApp === false): Joe asked on 2026-12-27 for every state's lion seasons to show.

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
import { inWords } from './western-hunt-render.mjs';
import { fromAppHunt } from '../public/js/finder-core.js';
import { seasonRanges } from '../public/js/compare-core.js';
import { privateLandWords } from '../public/js/hunt-terms.js';
import { startsOver } from './past-draw.mjs';
import { CHART_ASSETS, chartCard, seasonStrip, tagCompare } from '../public/js/charts.js';
import { focusTables } from '../public/js/huntpage-charts.js';
import { agencyCard, deadlineTiles, glanceStrip, jumpLinks, tileText } from './charts-huntpage.mjs';
import { westernState } from './western-data.mjs';
import { sourceLabel } from './source-names.mjs';
import { costCode, costsDoc, setOregonHunts } from './costs-data.mjs';
import { HUNT_TOP_ASSETS, actionRow, appHuntNumber, checkedLine, costSection, drawFor, numberLine } from './hunt-top.mjs';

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
<p class="small">${esc(ctx.year)} data from the ${esc(s.name)} app · seasons, weapons and tag counts are free. Draw odds by point level, applicants, projections, history and harvest need a <a href="/pricing/">${esc(s.name)} subscription</a>. Search and filter in the <a href="/hunts/">Hunt Explorer</a>.</p>
${HUNTS_CSS}`;
}

// ---------------------------------------------------------------------------

/**
 * What Pro shows for this one hunt, in words. It reads the paid record only to see which kinds of record exist (and
 * how many years of history); no figure from it is ever returned.
 */
export function paidItems(s, full) {
  const h = full || {};
  const d = h.details || {};
  const isNum = (v) => typeof v === 'number';
  const items = [];
  const proj = d.projected2027ByResidency || {};
  const levels = (r) => !!r && r.pointBased && Array.isArray(r.oddsByPoint2026) && r.oddsByPoint2026.length > 0;
  const split = [['Resident', 'residents'], ['Nonresident', 'nonresidents']].filter(([k]) => levels(proj[k])).map(([, w]) => w);
  const byPoint = s.hasPoints && (split.length > 0 || levels(proj.All));
  if (byPoint) items.push(split.length === 2 ? 'Draw odds at each point level, residents and nonresidents separately' : split.length ? `Draw odds at each point level for ${split[0]}` : 'Draw odds at each point level, residents and nonresidents together');
  const printed = s.slug === 'idaho' && !!d.drawOddsPrintedPct2026;
  if ((h.applicants && isNum(h.applicants.total)) || printed) items.push(printed ? "First-choice applicants, tags drawn and IDFG's printed draw percent" : 'First-choice applicants and tags drawn');
  if (!isBlank(d.secondChoiceStatus) || d.secondDrawing2026) items.push(s.slug === 'idaho' ? 'Second-choice results and the second drawing' : 'Second-choice outlook');
  if (d.nonResidentGeneralDraw2026) items.push('Nonresident general-tag draw by unit and choice');
  if (byPoint) items.push('Estimated 2027 draw odds (HuntPlan projection, not an agency number)');
  const years = Array.isArray(d.historicDrawTrend) ? new Set(d.historicDrawTrend.map((r) => r.year)).size : 0;
  if (years) items.push(years > 1 ? `Draw history: ${years} years of applicants, tags and odds` : 'Draw history: 1 year so far');
  if ((Array.isArray(d.successRateRows) && d.successRateRows.length) || !isBlank(d.successRateLabel)) items.push('Harvest: hunters, animals taken and success rate');
  return items;
}

/** The locked panel. A hunt with no draw or harvest record says so instead of selling one. */
function huntLock(s, full) {
  const items = paidItems(s, full);
  if (startsOver(full)) {
    // New this year, or the same number on another area: earlier results are not this hunt's. The app says why.
    const why = (full.details || {}).drawNotes;
    const p = `<p><strong>No draw history yet.</strong> ${esc(isBlank(why) ? `${s.agencyShort} lists this hunt as new for ${full.year}.` : why)}</p>`;
    return `<section class="pro-lock pro-none" id="hunt-lock" aria-labelledby="hunt-lock-h"><h2 id="hunt-lock-h">No draw odds for this hunt yet</h2>${p}</section>`;
  }
  if (items.length) return proLock('What Pro shows for this hunt', items, s, 'hunt-lock');
  return `<section class="pro-lock pro-none" id="hunt-lock" aria-labelledby="hunt-lock-h"><h2 id="hunt-lock-h">No draw odds for this hunt</h2><p>HuntPlan has no draw, history or harvest record from ${esc(s.agencyShort)} for this hunt, so Pro adds nothing to this page. Everything we have is free above and below.</p></section>`;
}

// Idaho: the app names each drawing in the "Application codes (IDFG)" line; these are the same drawings in IDFG's draw
// records (draws.json), which carry the dates. Tag sales and outfitter hunts have no application deadline of their own.
const IDAHO_DRAWS = [
  [/^(\d{4}) controlled hunt drawing, first period$/, (y) => [`ID-CH-1-${y}`]],
  [/^(\d{4}) Extra hunt application$/, (y) => [`ID-CH-EXTRA-1-${y}`]],
  [/^(\d{4}) second drawing$/, (y) => [`ID-CH-2-${y}`]],
  [/^(\d{4}) spring bear drawing$/, (y) => [`ID-CH-SPRING-BEAR-${y}`]],
  [/^(\d{4}) moose, sheep and goat first drawing$/, (y) => [`ID-CH-MSG-1-${y}`]],
  [/^(\d{4}) moose, sheep and goat second drawing$/, (y) => [`ID-CH-MSG-2-${y}`]],
  [/^(\d{4}) and (\d{4}) Nonresident Draw, first period$/, (y, z) => [`ID-NR-GENERAL-${y}-1`, `ID-NR-GENERAL-${z}-1`]],
  [/^(\d{4}) and (\d{4}) Nonresident Draw, second period$/, (y, z) => [`ID-NR-GENERAL-${y}-2`, `ID-NR-GENERAL-${z}-2`]],
];
/** draws.json ids of the drawings named in a hunt's application-codes line. */
export function idahoDrawIds(line) {
  const out = [];
  for (const part of String(line || '').split(' | ')) {
    const name = part.replace(/:[^:]*$/, '').trim();
    for (const [re, ids] of IDAHO_DRAWS) {
      const m = re.exec(name);
      if (m) out.push(...ids(m[1], m[2]));
    }
  }
  return out;
}

let idahoDraws = null;
let oregonDue; // { day, rest, bear } from the app's own draw step ("… applications are due May 15 at 11:59 p.m. Pacific.")
function deadlineFor(ctx, h, full, today) {
  const d = h.details || {};
  if (ctx.state === 'idaho') {
    idahoDraws ||= new Map(((westernState('idaho') || {}).draws || []).map((x) => [x.draw_id, x]));
    const line = applyLines(full && full.details).find(([k]) => k.startsWith('Application codes'));
    const list = idahoDrawIds(line && line[1]).map((id) => idahoDraws.get(id)).filter(Boolean);
    const open = { label: 'Deadline', value: 'No drawing', sub: 'Sold without an application' };
    // General deer and elk: only nonresidents have a drawing. Residents buy the tag.
    const instead = (r) => (d.isGeneral && !list.some((x) => drawFor(x, r)) && !(r === 'NR' && d.closedToNonresidents === true) ? open : null);
    const tiles = deadlineTiles((r) => list.filter((x) => drawFor(x, r)), today, null, { all: [...idahoDraws.values()], kind: d.isGeneral ? 'general' : 'draw', year: d.huntYear || h.year, instead });
    if (tiles[0]) return tiles;
    return d.isGeneral ? { label: 'Deadline', value: 'No drawing', sub: 'Sold without an application' } : { label: 'Next deadline', value: null };
  }
  if (d.isGeneral) return { label: 'Deadline', value: 'No drawing', sub: 'General season' };
  if (oregonDue === undefined) {
    const step = ((appFile(ctx.state, 'guide') || {}).guide?.DRAW_STEPS || []).find((x) => x.icon === 'ic_calendar');
    const m = /due ([A-Z][a-z]+ \d{1,2}) at ([^.]*(?:[ap]\.m\.)[^.]*)\./.exec((step && step.text) || '');
    const bear = /[Ss]pring bear is earlier: ([A-Z][a-z]+ \d{1,2})\./.exec((step && step.text) || '');
    oregonDue = m ? { day: m[1], rest: m[2], bear: bear && bear[1] } : null;
  }
  // ODFW runs the spring bear drawing earlier: its own day from the same step, or none is claimed.
  const bear = /spring bear/i.test(h.species);
  if (oregonDue && bear && oregonDue.bear) return { label: 'Apply by', value: oregonDue.bear, sub: 'Each year' };
  if (!oregonDue || bear) return { label: 'Next deadline', value: null, subHtml: extLink(ctx.s.agencyUrl, `Check with ${ctx.s.agencyShort}`) };
  return { label: 'Apply by', value: oregonDue.day, sub: `Each year, ${oregonDue.rest}` };
}

const CHIPS = [
  ['isYouth', 'Youth hunt'],
  ['isNew', 'New hunt'],
  ['isGeneral', 'General season'],
  ['isPrivateLandOnly', 'Private land only'],
  ['isOutfitterAllocated', 'Outfitter allocation'],
  ['isExtraTagHunt', 'Extra tag'],
  ['cwdTestingRequired', 'CWD testing required'],
];

function sourceBlock(ctx, h, { quoted = false } = {}) {
  const d = h.details || {};
  const ids = Array.isArray(h.sourceIds) ? h.sourceIds : [];
  const recs = ids.map((id) => ctx.srcById.get(id)).filter(Boolean);
  const lines = [];
  for (const src of recs)
    lines.push(`<li>${extLink(src.url, src.title || src.url)}${src.publisher ? ` — ${esc(src.publisher)}` : ''}${src.year ? ` · ${esc(src.year)}` : ''}${src.retrievedAt ? ` · retrieved ${esc(fmtDate(src.retrievedAt))}` : ''}</li>`);
  const a = d.agencySource;
  if (a && typeof a === 'object')
    lines.push(`<li>Agency line: ${a.url ? extLink(a.url, sourceLabel(a.file || '')) : esc(sourceLabel(a.file || ''))}${a.printedPage != null ? `, printed page ${esc(a.printedPage)}` : ''}${a.pdfPage != null ? ` (PDF page ${esc(a.pdfPage)})` : ''}${a.line && !quoted ? `<br><code class="agency-line">${esc(a.line)}</code>` : ''}</li>`);
  else if (!isBlank(d.sourceFile)) lines.push(`<li>${esc(sourceLabel(d.sourceFile).replace(/^./, (c) => c.toUpperCase()))}${!isBlank(d.regulationPage) ? `, regulation page ${esc(d.regulationPage)}` : ''}</li>`);
  if (!isBlank(d.officialDescriptionSource)) lines.push(`<li>Official description: ${esc(d.officialDescriptionSource)}</li>`);
  if (!isBlank(d.specialRequirementSource)) lines.push(`<li>Special requirement: ${esc(d.specialRequirementSource)}</li>`);
  if (!isBlank(d.transitionSource)) lines.push(`<li>Deer area transition: ${esc(d.transitionSource)}</li>`);
  if (!isBlank(d.elkDataSource)) lines.push(`<li>Elk herd data: ${esc(d.elkDataSource)}</li>`);
  return lines.length ? `<ul class="source-list">${lines.join('')}</ul>` : `<p>Source unavailable for this record. See <a href="/sources/${ctx.state}/">${esc(ctx.s.name)} sources</a>.</p>`;
}

function seasonsTable(d) {
  const rows = Array.isArray(d.seasonDates) ? d.seasonDates : [];
  // One season whose only note is the restriction shown under the table: the page already says all of it.
  if (rows.length === 1 && isBlank(rows[0].restriction) && rows[0].notes === d.restrictionNotes && String(d.bagLimit || '').toLowerCase().includes(String(rows[0].sex || '').toLowerCase())) return '';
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
${line.url ? `<p class="small">Source: ${extLink(line.url, sourceLabel(line.file || ''))}${line.page ? `, page ${esc(line.page)}` : ''}.</p>` : ''}`);
  }
  const z7 = d.zoneTagLimits2027;
  if (z7 && typeof z7 === 'object') {
    const src = z7.source || {};
    const cells = [['Nonresident tags', z7.nonresident], ['Outfitter allocated tags', z7.outfitter], ['Resident tags', z7.resident], ['Total capped tags', z7.total]].filter(([, v]) => !isBlank(v));
    if (cells.length) out.push(`<h2 class="h-sub">Zone tag limits for 2027</h2>
${factsList(cells.map(([k, v]) => [k, fmtInt(v) ?? v]))}
<p class="small">Only the numbers IDFG prints are here.${src.url ? ` Source: ${extLink(src.url, sourceLabel(src.file || ''))}${src.page ? `, page ${esc(src.page)}` : ''}.` : ''}</p>`);
  }
  const rows = Array.isArray(d.nonResidentTagLimitsByUnit) ? d.nonResidentTagLimitsByUnit.filter((r) => r && typeof r === 'object') : [];
  if (rows.length) {
    const src = rows.find((r) => r.file);
    out.push(`<h2 class="h-sub">Nonresident tag limits by unit</h2>
<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Unit</th><th>Nonresident tags</th><th>Outfitter allocation</th><th>Total</th></tr></thead><tbody>${rows
      .map((r) => `<tr><td>${esc(shown(r.unit))}</td><td>${esc(shown(fmtInt(r.nonresident_tags)))}</td><td>${esc(shown(fmtInt(r.outfitter_allocation_tags)))}</td><td>${esc(shown(fmtInt(r.total)))}</td></tr>`)
      .join('')}</tbody></table></div>
${src ? `<p class="small">Source: ${src.url ? extLink(src.url, sourceLabel(src.file)) : esc(sourceLabel(src.file))}${src.page ? `, page ${esc(src.page)}` : ''}.</p>` : ''}`);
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

/** The state's fee document; Oregon's is made from its own hunts the first time (data/fees/oregon.json). */
let oregonCosts;
function costDoc(ctx) {
  if (ctx.state !== 'oregon') return costsDoc(ctx.state);
  if (oregonCosts === undefined) {
    oregonCosts = setOregonHunts(ctx.huntEntries.map((e) => {
      const d = e.hunt.details || {};
      return { code: costCode(e.hunt.huntCode), species: e.hunt.species, general: d.isGeneral === true, youth: d.isYouth === true, closedNR: d.closedToNonresidents === true };
    }), { agency: ctx.s.agencyShort });
  }
  return oregonCosts;
}

function huntBody(ctx, entry, full) {
  const { s, state } = ctx;
  const h = entry.hunt;
  const d = h.details || {};
  const year = h.year;
  const tags = tagCountText(h);
  const units = ctx.unitsForHunt.get(String(h.huntCode)) || [];
  const locator = units.length ? unitLocatorSvg(state, units, { caption: units.length === 1 ? units[0].label : 'Units in this hunt', hunt: h.huntCode }) : '';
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
  const privateOnly = privateLandWords(d, s.agencyShort);
  const who = d.closedToNonresidents === true ? `${d.isYouth ? 'Youth only. ' : ''}${s.name} residents only. Not open to nonresidents${!isBlank(d.closedToNonresidentsNote) ? ` (${d.closedToNonresidentsNote})` : ''}` : d.isYouth ? 'Youth only (see the agency rules for ages)' : d.isOutfitterAllocated ? 'Only hunters with a written agreement with a licensed outfitter' : 'Residents and nonresidents';

  const season = seasonText(h);
  const weapon = weaponLabel(ctx, h);
  const cut = (v) => !isBlank(v) && tileText(v).cut;
  const [tagsR, tagsNR] = [d[`residentTags${year}`], d[`nonResidentTags${year}`]];
  const split = !isBlank(tagsR) || !isBlank(tagsNR);
  const draw = s.hasPoints ? ((h.drawType ?? (full && full.drawType)) === 'random' ? 'Random draw (points are not used)' : d.isGeneral ? 'General season (no draw)' : 'Controlled hunt, preference points') : d.isGeneral ? 'General season' : 'Random draw, no points';
  const glance = glanceStrip([
    { label: 'Season', value: season },
    { label: `${year} tags`, value: tags, sub: split ? `Resident ${shown(fmtInt(tagsR) ?? tagsR)}, nonresident ${shown(fmtInt(tagsNR) ?? tagsNR)}` : '' },
    { label: 'Weapon', value: weapon },
    { label: 'Who can apply', value: who },
    ...[deadlineFor(ctx, h, full, new Date().toISOString().slice(0, 10))].flat(),
  ]);
  const unitNumber = d.unitNumber ?? (Array.isArray(d.unitCodes) && d.unitCodes.length ? d.unitCodes.join(', ') : null);
  // What the strip shows in full is not repeated here.
  const facts = [
    ...(cut(season) ? [['Season', season]] : []),
    ['What you can take', h.bagLimit ?? d.bagLimit],
    ...(cut(weapon) ? [['Weapon', weapon]] : []),
    ...(cut(tags) ? [[`${year} tags`, tags]] : []),
    ...(cut(who) ? [['Who can apply', who]] : []),
    ['Draw', draw],
    ['Unit / area', unitName],
    ...(subName ? [['Hunt area', subName]] : []),
    ...(!isBlank(unitNumber) && !String(unitName ?? '').includes(String(unitNumber)) ? [['Unit number', unitNumber]] : []),
    ...(!isBlank(d.huntAreaCode) ? [['Hunt area code', d.huntAreaCode]] : []),
    ...(!isBlank(d.elkZone) ? [['Elk zone', d.elkZone]] : []),
  ];
  const a = d.agencySource && typeof d.agencySource === 'object' ? d.agencySource : null;
  const regsUrl = appFile(state, 'guide')?.guide?.OFFICIAL_LINKS?.regs || s.agencyUrl;
  const line = a && !isBlank(a.line) ? a.line : null;
  const checked = (yearInfo && yearInfo.verifiedAt) || (Array.isArray(h.sourceIds) ? h.sourceIds : []).map((id) => (ctx.srcById.get(id) || {}).retrievedAt).filter(Boolean).sort().at(-1) || null;
  const source = agencyCard({
    agency: s.agencyShort,
    line,
    url: a ? a.url : regsUrl,
    title: a ? sourceLabel(a.file || '') : isBlank(d.sourceFile) && isBlank(d.regulationPage) ? null : `${s.agencyShort} regulations`,
    where: a
      ? [a.printedPage != null ? `printed page ${a.printedPage}` : null, a.pdfPage != null ? `PDF page ${a.pdfPage}` : null]
      : [isBlank(d.regulationPage) ? null : `regulation page ${d.regulationPage}`, isBlank(d.sourceFile) ? null : sourceLabel(d.sourceFile)],
  });

  const num = appHuntNumber(h.huntCode);
  const unitLinks = units.length
    ? `<ul class="tags unit-links">${units.map((u) => `<li><a href="/${u.path}">${esc(u.label)}</a></li>`).join('')}</ul>`
    : '';

  return `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/hunts/`, 'Hunts'], [`/${entry.path}`, num.none ? h.name : `Hunt ${h.huntCode}`]])}
${pageHead([s.name, h.species, !isBlank(unitName) && String(unitName).length <= 32 && !String(h.name).includes(String(unitName)) ? unitName : null, `${year} data`].filter(Boolean).map(esc).join(' · '), num.none ? esc(h.name) : `${esc(h.huntCode)} — ${esc(h.name)}`, numberLine(num, { slug: state, year, use: num.number && !d.isGeneral ? `Enter it on your ${s.agencyShort} application.` : '' }))}
${HUNTS_CSS}
${CHART_ASSETS}
${HUNT_TOP_ASSETS}
${glance}
<section class="section section-tight hunt-body"><div class="wrap state-layout">
  <div class="hunt-main">
    ${costSection(costDoc(ctx), costCode(h.huntCode), { slug: state, agency: s.agencyShort })}
    ${actionRow({ slug: state, st: s.abbr, huntId: h.id, planHref: `/five-year-plan/?state=${state}&hunt=${encodeURIComponent(h.id)}`, regs: { url: a && a.url ? a.url : regsUrl, page: a && a.url ? a.pdfPage : null }, draw: !d.isGeneral, agency: s.agencyShort })}
    ${checkedLine(checked ? fmtDate(checked) : null, a && a.url ? [{ url: a.url, title: sourceLabel(a.file || ''), page: a.printedPage ?? null, year }] : [], { url: s.agencyUrl, name: s.agency })}
    ${jumpLinks([['details', 'Details'], ['hunt-paid', 'Draw odds'], video && ['video', 'Video tour'], ['access', 'Land and access'], ['sources', 'Sources']])}
    ${!isBlank(d.huntYearNote) ? `<p class="callout"><strong>${esc(d.huntYear || year)} hunt.</strong> ${esc(s.agencyShort)}: “${esc(typeof d.huntYearNote === 'object' ? d.huntYearNote.text : d.huntYearNote)}”</p>` : ''}
    ${chips.length ? `<div class="hunt-chips">${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>` : ''}
    ${chartCard({ title: 'Season', body: seasonStrip(seasonRanges(fromAppHunt(h, s))) })}
    ${tagCompare({ bins: tagBinsBySpecies(state)[h.species], tags: h.tags, species: h.species, state: s.name })}
    ${source}
    <h2 class="h-sub" id="details">Hunt details</h2>
    ${factsList(facts)}
    ${unitLinks ? `<p class="small">Unit pages:</p>${unitLinks}` : ''}
    ${seasonsTable(d)}
    ${!isBlank(d.agencyWeapon) && d.agencyWeapon !== weapon ? `<p class="small"><strong>Weapon:</strong> ${esc(d.agencyWeapon)}${d.agencyWeaponSource && d.agencyWeaponSource.url ? ` (${extLink(d.agencyWeaponSource.url, sourceLabel(d.agencyWeaponSource.file || ''))}${d.agencyWeaponSource.page ? `, page ${esc(d.agencyWeaponSource.page)}` : ''})` : ''}.</p>` : ''}
    ${tagLimitsBlock(d)}
    ${!isBlank(d.restrictionNotes) ? `<p class="callout"><strong>Restriction:</strong> ${esc(d.restrictionNotes)}</p>` : ''}
    ${(d.cwdTestingRequired || !isBlank(d.specialRequirement)) && !(!isBlank(d.specialRequirement) && String(d.restrictionNotes || '').includes(d.specialRequirement)) ? `<p class="callout"><strong>Special requirement:</strong> ${esc(shown(d.specialRequirement, 'CWD sampling required'))}</p>` : ''}
    ${!isBlank(d.huntNameNote) ? `<p class="small">${esc(d.huntNameNote)}</p>` : ''}
    ${applyLinesBlock(full && full.details)}
    ${!s.hasPoints ? `<p class="small">${esc(s.name)} has no preference point system — controlled hunts are drawn at random.</p>` : ''}

    <div id="hunt-paid" class="hunt-paid" data-state="${esc(state)}" data-hunt-code="${esc(h.huntCode)}" data-hunt-id="${esc(h.id)}" data-year="${esc(year)}">
      ${huntLock(s, full)}
    </div>

    ${video ? videoTour(video, { deer: isDeer(h.species), id: 'video' }) + (videoHome ? `<p class="small">Also on the <a href="/${videoHome.path}">${esc(videoHome.label)}</a> page.</p>` : '') : ''}

    <h2 class="h-sub">Maps</h2>
    ${mapLinks.length ? `<ul class="link-list">${mapLinks.map((l) => `<li>${l}</li>`).join('')}</ul>` : `<p>${NOT_PUBLISHED}: no official map link is listed for this hunt.</p>`}

    ${state === 'oregon' && isDeer(h.species) ? legacyBlock(d) : ''}

    <h2 class="h-sub" id="access">Land and access</h2>
    ${factsList([
      ['Public land', state === 'idaho' ? (d.idfgLandByManager ? 'IDFG publishes no public-land percent (land by managing agency below)' : null) : d.publicLandText ?? d.publicLandPercent],
      ['Huntable land', d.huntableLandText],
      ['Travel access', d.travelManagementArea ?? d.accessNotes],
      ...(!isBlank(d.accessNotes) && d.accessNotes !== d.travelManagementArea ? [['Access notes', d.accessNotes]] : []),
      ...(!isBlank(d.conditionalAccessText) ? [['Conditional access', d.conditionalAccessText]] : []),
    ])}
    ${state === 'idaho' ? idfgLandBlock(d) : land ? landPanel(land.row, { heading: privateOnly ? 'Land in the whole hunt area' : 'Land ownership', viaLink: `${privateOnly ? `<p class="callout">${esc(privateOnly)} The figures below are for the whole area.</p>` : ''}${land.via ? `<p class="small">From the <a href="/${land.via.path}">${esc(land.via.label)}</a> land dataset.</p>` : ''}` }) : `<h2 class="h-sub">Land ownership</h2><p>${NOT_PUBLISHED} for this hunt's area.</p>${privateOnly ? `<p>${esc(privateOnly)}</p>` : ''}`}
    ${tmaRows.length ? `<h2 class="h-sub">Travel Management Areas</h2>${tmaList(tmaRows)}` : ''}

    <h2 class="h-sub">Wilderness areas / rules</h2>
    ${wildRows.length ? wildernessList(wildRows, d.wildernessRules || ctx.wildernessRules) : '<p>No wilderness area is flagged for this hunt.</p>'}

    ${herdBlock(h)}

    ${!isBlank(d.officialDescriptionFull) ? `<h2 class="h-sub">Official hunt area description</h2>
    <blockquote class="official-desc">${!isBlank(d.officialDescriptionTitle) ? `<p><strong>${esc(d.officialDescriptionTitle)}</strong></p>` : ''}<p>${esc(d.officialDescriptionFull).replace(/\n+/g, '</p><p>')}</p><footer>Official source: ${esc(shown(d.officialDescriptionSource, s.agency))}</footer></blockquote>` : `<h2 class="h-sub">Official hunt area description</h2><p>${NOT_PUBLISHED} in the ${esc(s.name)} app for this hunt. See the ${extLink(appFile(state, 'guide')?.guide?.OFFICIAL_LINKS?.regs || s.agencyUrl, `${s.agencyShort} regulations`)}.</p>`}
    ${!isBlank(d.boundaryDescription) && d.boundaryDescription !== d.officialDescriptionFull ? `<h2 class="h-sub">Boundary</h2><p>${esc(d.boundaryDescription)}</p>` : ''}
    ${!isBlank(d.newHuntHistoryNote) ? `<p class="small">${esc(d.newHuntHistoryNote)}</p>` : ''}

    <h2 class="h-sub" id="sources">Official sources</h2>
    ${sourceBlock(ctx, h, { quoted: !!line })}
    <p class="small">Data year ${esc(year)}${yearInfo && yearInfo.verifiedAt ? ` · last verified ${esc(fmtDate(yearInfo.verifiedAt))}` : ''}. Something wrong? <a href="/report-data/?state=${esc(state)}&amp;huntCode=${encodeURIComponent(h.huntCode)}&amp;year=${esc(year)}">Report incorrect data</a> for hunt ${esc(h.huntCode)}.</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side">
    <div class="side-card"><h3>Actions</h3>
      <a href="/hunts/?state=${esc(state)}&amp;code=${encodeURIComponent(h.huntCode)}">Open in Hunt Explorer</a>
      ${d.agencySource && d.agencySource.url ? `<a href="${esc(d.agencySource.url)}" rel="noopener">Open agency source</a>` : ''}
    </div>
    ${locator ? `<div class="side-card side-map" id="map"><h3>Where it is</h3>${locator}</div>` : `<div class="side-card" id="map"><h3>Where it is</h3><p class="small">Our unit map doesn’t draw this hunt’s area by itself. Read the area in the hunt details, or open the <a href="/${state}/map/">${esc(s.name)} unit map</a>.</p></div>`}
    ${units.length ? `<div class="side-card"><h3>Units</h3>${units.map((u) => `<a href="/${u.path}">${esc(u.label)}</a>`).join('')}</div>` : ''}
    ${video ? `<div class="side-card"><h3>Video tour</h3><a href="#video">${esc(video.title)}</a></div>` : ''}
    <div class="side-card"><h3>${esc(s.name)}</h3><a href="/${state}/hunts/">All ${esc(s.name)} hunts</a><a href="/${state}/units/">${esc(s.name)} units</a><a href="/${state}/">${esc(s.name)} overview →</a><a href="/data-status/">Data status</a></div>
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
        body: focusTables(huntBody(ctx, entry, fullByCode.get(String(h.huntCode)))),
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
${pageHead(`${esc(s.name)} · ${esc(ctx.year)} data`, `${esc(s.name)} hunts`, `${esc(ctx.huntEntries.length.toLocaleString('en-US'))} hunts from the ${esc(s.name)} app, grouped by species. Sort and filter them here, or search every state in the <a href="/hunts/">Hunt Explorer</a>.`)}
${LIST_SCRIPTS}
<section class="section section-tight"><div class="wrap">
  ${speciesIndex(groups.map((g) => ({ label: g.label, href: `#${g.id}`, count: g.codes.length, recs: g.recs })), { state: s.name })}
  ${ctx.videos.size ? `<p class="hl-video"><a class="btn btn-ghost btn-ghost-dark btn-sm" href="/${state}/videos/">Watch the unit video tours</a></p>` : ''}
  ${listTools([...recs.values()])}
  ${groups.map((g) => `<section class="hl-species"><h2 class="h-sub" id="${esc(g.id)}">${esc(g.label)} <span class="count">${esc(plural(g.codes.length, 'hunt'))}</span></h2>${speciesCharts({ recs: g.recs, label: inWords(g.label), level: 'h3' })}${huntRowsTable(ctx, g.codes, { sortFor: g.id })}</section>`).join('\n')}
  <p class="small">Seasons, weapons and tag counts are free. Draw odds, applicants, history and harvest are part of a <a href="/pricing/">${esc(s.name)} subscription</a>.</p>
  ${disclaimerBlock()}
</div></section>`,
  };
}

/** Every page this module family adds: hunt pages + hunt indexes, units, videos, premium hunts. */
export function extraPages() {
  return [...huntPages(), ...unitPages(), ...videoPages(), ...premiumPages()];
}
