// Species pages, the Learn hub and the FAQ, built only from the apps' own data (data/, synced from the app repo).
//
//   /<state>/species/               every species the state's app shows, with hunt counts
//   /<state>/<species-slug>/        one species: its hunts (code, name, unit, weapon, season, tags), units,
//                                   draw rules (the app's Guide text, quoted), premium hunts, video tours, sources
//   /learn/                         the draw in each state at a glance (the apps' own lines), with links into the
//                                   state guides (src/guide-pages.mjs) rather than repeating them
//   /faq/                           common questions answered from the apps' Guide, rules and text (FAQPage JSON-LD)
//
// Nothing here adds a fact. Every sentence about a state's rules is the app's text, quoted, with where it comes from;
// every number is a count of the app's records or a value read verbatim (tag counts are free/public).
// Paid data (draw odds, point tables, projections, history, harvest, premium history) is never read here.

import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock, jsonLd, DISCLAIMER } from './layout.mjs';
import { stateCtx, HUNTS_CSS, proLock, seasonText, speciesOrder, weaponLabel, plural, slug, isBlank, shown } from './hunt-common.mjs';
import { homeFacts } from './home-facts.mjs';
import { westernManifest, westernState } from './western-data.mjs';
import { RULES_CHART_ASSETS, entriesChart, mechanicsSection, speciesCharts, speciesIndexCharts, splitChart } from './charts-rules.mjs';
import { statesBarChart } from './chart-data.mjs';
import { filterBox } from './rules-pages.mjs';
import { fromAppHunt, newestField } from '../public/js/finder-core.js';
import { appData, officialLinks, extLink, ODDS_LEVELS, ODDS_GENERAL, ODDS_UNKNOWN } from './guide-pages.mjs';

export const LEARN_CSS = '<link rel="stylesheet" href="/learn.css">';

const arr = (v) => (Array.isArray(v) ? v : []);
const ul = (items, cls = 'checks') => (arr(items).length ? `<ul class="${cls}">${arr(items).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
const stripTags = (html) =>
  String(html || '')
    .replace(/<li>/g, ' • ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

// ---------------------------------------------------------------------------
// App text lookups (each returns null/[] when the app does not hold the line: the caller then leaves it out).

const appNameOf = (s) => {
  const d = appData(s.slug);
  return (d && d.identity && d.identity.appName) || (s.app && s.app.name) || `HuntPlan ${s.name}`;
};
const guideOf = (s) => (appData(s.slug) && appData(s.slug).guide) || {};
const textOf = (s) => (appData(s.slug) && appData(s.slug).text) || {};
const rulesOf = (s) => (appData(s.slug) && appData(s.slug).rules) || {};
const speciesFileOf = (s) => (appData(s.slug) && appData(s.slug).species) || {};

/** Guide topic section points by topic key and a heading test, e.g. section(s, 'draw', /^No points/). */
function section(s, topicKey, headingRe) {
  const t = arr(guideOf(s).GUIDE_TOPICS).find((x) => x.key === topicKey);
  const sec = t && arr(t.sections).find((x) => headingRe.test(String(x.heading || '')));
  return sec ? { heading: sec.heading, points: arr(sec.points) } : null;
}
const drawStep = (s, icon) => arr(guideOf(s).DRAW_STEPS).find((x) => x.icon === icon) || null;
const glossary = (s, wordRe) => {
  const t = arr(guideOf(s).GUIDE_TOPICS).find((x) => x.key === 'words');
  const g = t && arr(t.glossary).find(([w]) => wordRe.test(String(w)));
  return g ? g[1] : null;
};
const guideTopicPath = (s, key) => (arr(guideOf(s).GUIDE_TOPICS).some((t) => t.key === key) ? `/${s.slug}/guide/${key}/` : null);
const randomSpecies = (s) => arr(speciesFileOf(s).RANDOM_DRAW_SPECIES);
const speciesMeta = (s, sp) => (speciesFileOf(s).SPECIES_META || {})[sp] || {};
const speciesLabel = (s, sp) => speciesMeta(s, sp).label || sp;

const an = (word) => (/^[AEIOU]/i.test(String(word)) ? 'an' : 'a');
const fromGuide = (s, page) => `<p class="small learn-cite">From the ${esc(appNameOf(s))} Guide${page ? ` · <a href="${page}">read the full topic</a>` : ''}.</p>`;

// ---------------------------------------------------------------------------
// Species

const isGeneralHunt = (h) => {
  const d = h.details || {};
  return d.isGeneral === true || String(d.seasonType || '').toLowerCase() === 'general';
};

/** Oregon premium hunts for one species: only code, unit and tag count are read (free in the app). */
function premiumFor(ctx, species) {
  const files = (ctx.premium && ctx.premium.files) || {};
  const out = [];
  for (const f of Object.values(files)) {
    for (const p of arr(f && f.premiumHunts)) {
      if (!p || !p.officialCode) continue;
      if (String(p.species || '').replace(/^Premium\s+/i, '') !== species) continue;
      out.push({ code: p.officialCode, unit: p.unitNumber, unitName: p.unitName, tags: newestField(p, 'tagCount') ?? p.tagCount });
    }
    break;
  }
  return out.sort((a, b) => String(a.unit).localeCompare(String(b.unit), 'en', { numeric: true }));
}

/** Everything a species page shows, from public data only. */
function speciesInfo(ctx, species) {
  const entries = ctx.huntEntries.filter((e) => e.hunt.species === species);
  const weapons = new Map();
  const groups = { controlled: new Map(), general: new Map() };
  const units = new Map();
  const videoKeys = new Set();
  const sourceIds = new Set();
  for (const e of entries) {
    const h = e.hunt;
    const w = weaponLabel(ctx, h) || 'Weapon not listed';
    weapons.set(w, (weapons.get(w) || 0) + 1);
    const g = groups[isGeneralHunt(h) ? 'general' : 'controlled'];
    if (!g.has(w)) g.set(w, []);
    g.get(w).push(e.code);
    for (const u of ctx.unitsForHunt.get(e.code) || []) {
      if (!units.has(u.path)) units.set(u.path, { u, n: 0 });
      units.get(u.path).n++;
    }
    const vk = h.details && h.details.recapVideoKey;
    if (vk && ctx.videos.has(vk)) videoKeys.add(vk);
    for (const id of arr(h.sourceIds)) sourceIds.add(id);
  }
  const unitList = [...units.values()].sort((a, b) => String(a.u.code).localeCompare(String(b.u.code), 'en', { numeric: true }));
  const videos = [...videoKeys].map((k) => ctx.videos.get(k)).sort((a, b) => String(a.unit).localeCompare(String(b.unit), 'en', { numeric: true }));
  return { species, entries, weapons, groups, units: unitList, videos, sourceIds: [...sourceIds], premium: premiumFor(ctx, species) };
}

/** Every premium hunt in the app's premium list (code, unit, tags only). */
function allPremium(ctx) {
  const files = (ctx.premium && ctx.premium.files) || {};
  const f = Object.values(files)[0];
  return arr(f && f.premiumHunts).filter((p) => p && p.officialCode);
}
const hasPremium = (ctx) => allPremium(ctx).length > 0;

/** Hunt table for one weapon group: code (link), name, units (linked to unit pages), season, tag count. */
function huntTable(ctx, codes) {
  const rows = codes.map((c) => ctx.huntByCode.get(String(c))).filter(Boolean);
  if (!rows.length) return '';
  return `<div class="table-scroll"><table class="table table-compact hunt-list" data-sort><thead><tr><th scope="col">Hunt</th><th scope="col">Name</th><th scope="col">Unit</th><th scope="col">Season</th><th scope="col">${esc(ctx.year || '')} tags</th></tr></thead><tbody>${rows
    .map(({ code, hunt: h, path }) => {
      const d = h.details || {};
      const tags = d[`tagsAuthorized${h.year}`];
      const linked = ctx.unitsForHunt.get(code) || [];
      const unitCell = linked.length
        ? linked.map((u) => `<a href="/${u.path}">${esc(u.kind === 'deer-area' ? u.name : `Unit ${u.code}`)}</a>`).join(', ')
        : esc(shown(arr(h.units).length ? arr(h.units).map((u) => (/^[0-9]+[A-Z]?$/.test(u) ? `Unit ${u}` : u)).join(', ') : null));
      return `<tr><td><a href="/${path}"><strong>${esc(h.huntCode)}</strong></a></td><td>${esc(h.name)}</td><td>${unitCell}</td><td data-v="${esc(fromAppHunt(h, ctx.s).seasonStart ?? '')}">${esc(seasonText(h))}</td><td>${esc(shown(typeof tags === 'number' ? tags.toLocaleString('en-US') : tags))}</td></tr>`;
    })
    .join('')}</tbody></table></div>`;
}

const speciesPath = (state, species) => `${state}/${slug(species)}/`;

/** The draw rules that apply to a species: the app's own Guide lines, picked by section heading. */
function drawRulesFor(s, info) {
  const sp = info.species;
  const blocks = [];
  const add = (sec) => sec && sec.points.length && blocks.push(`<h3>${esc(sec.heading)}</h3>${ul(sec.points)}`);
  const hasGeneral = info.groups.general.size > 0;
  if (s.hasPoints) {
    if (randomSpecies(s).includes(sp)) add(section(s, 'draw', /sheep|goat|random/i));
    else {
      add(section(s, 'draw', /^Preference points/i));
      add(section(s, 'draw', /^First choice/i));
    }
    if (hasGeneral) add(section(s, 'draw', /^Two kinds/i));
    if (info.premium.length) {
      const g = glossary(s, /^Premium hunt/i);
      if (g) blocks.push(`<h3>Premium hunts</h3><p>${esc(g)}</p>`);
    }
  } else {
    add(section(s, 'draw', /^No points/i));
    add(section(s, 'draw', /^First choice/i));
    if (/moose|sheep|goat/i.test(sp)) add(section(s, 'draw', /moose|sheep|goat/i));
    if (/deer|elk|pronghorn/i.test(sp)) add(section(s, 'draw', /^Waiting/i));
    if (hasGeneral) add(section(s, 'draw', /^Two kinds/i));
  }
  if (!blocks.length) return '';
  const head = s.hasPoints
    ? randomSpecies(s).includes(sp)
      ? `${esc(s.name)} draws ${esc(speciesLabel(s, sp))} tags at random: points are not used.`
      : `${esc(s.name)} draws ${esc(speciesLabel(s, sp))} controlled hunts on preference points.`
    : `${esc(s.name)} has no preference points: every controlled hunt is a random drawing.`;
  return `<h2 class="h-sub" id="draw">How the draw works for ${esc(speciesLabel(s, sp))}</h2>
<p><strong>${head}</strong></p>
<div class="learn-quote">${blocks.join('')}</div>
${fromGuide(s, guideTopicPath(s, 'draw'))}
<p class="small">More: <a href="/${s.slug}/guide/draw-rules/">${esc(s.name)} draw rules</a> (party, choices, nonresidents, fees, leftover tags) · <a href="/${s.slug}/guide/who/">Who can apply</a> · <a href="/${s.slug}/guide/odds/">Reading your chance</a></p>`;
}

function weaponRulesFor(s, info) {
  const wnl = guideOf(s).weaponNeedLines || {};
  const wg = guideOf(s).WEAPON_GUIDE || {};
  const rows = Object.entries(wnl)
    .filter(([, bySp]) => bySp && Array.isArray(bySp[info.species]) && bySp[info.species].length)
    .map(([w, bySp]) => `<div><dt>${esc((wg[w] && wg[w].title) || w)}</dt><dd>${bySp[info.species].map((x) => esc(x)).join('<br>')}</dd></div>`);
  if (!rows.length) return '';
  return `<h2 class="h-sub" id="weapons">What each weapon needs for ${esc(speciesLabel(s, info.species))}</h2>
<dl class="facts">${rows.join('')}</dl>
${fromGuide(s, `/${s.slug}/guide/weapons/`)}`;
}

function videoCards(ctx, videos) {
  if (!videos.length) return '';
  return `<ul class="video-grid learn-strip">${videos
    .map((v) => {
      const home = ctx.videoHome.get(v.key);
      const href = home ? `/${home.path}#video` : null;
      const title = href ? `<a href="${esc(href)}">${esc(v.title)}</a>` : esc(v.title);
      return `<li class="video-card">${v.posterUrl ? `<img src="${esc(v.posterUrl)}" alt="" loading="lazy" decoding="async" width="320" height="180">` : ''}<div><strong>${title}</strong><span class="small">${esc(plural(v.parts.length, 'part'))}</span></div></li>`;
    })
    .join('')}</ul>`;
}

function sourcesFor(ctx, info) {
  const s = ctx.s;
  const items = [];
  const seen = new Set();
  const push = (url, label, note) => {
    const key = `${url}|${label}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(`<li>${extLink(url, label)}${note ? ` <span class="small">· ${esc(note)}</span>` : ''}</li>`);
  };
  for (const id of info.sourceIds) {
    const src = ctx.srcById.get(id);
    if (src && src.url) push(src.url, src.title || id, src.publisher || '');
  }
  for (const [label, url] of officialLinks(s.slug)) push(url, label, s.agencyShort || '');
  const honesty = arr(guideOf(s).DATA_HONESTY);
  return `<h2 class="h-sub" id="sources">Official sources</h2>
${items.length ? `<ul class="learn-sources">${items.join('')}</ul>` : ''}
${honesty.length ? `<h3>Where the numbers come from</h3>${ul(honesty)}${fromGuide(s, `/${s.slug}/guide/`)}` : ''}
<p class="small">See every source on <a href="/sources/">Official sources</a>. Found a mistake? <a href="/report-data/">Report incorrect data</a>.</p>`;
}

const sideFor = (ctx, current) => {
  const { s, state } = ctx;
  const order = speciesOrder(ctx).filter((sp) => ctx.huntEntries.some((e) => e.hunt.species === sp));
  return `<aside class="side">
  <div class="side-card"><h3>${esc(s.name)} species</h3>${order
    .map((sp) => {
      const p = `/${speciesPath(state, sp)}`;
      return p === current ? `<span aria-current="page"><strong>${esc(speciesLabel(s, sp))}</strong></span>` : `<a href="${p}">${esc(speciesLabel(s, sp))}</a>`;
    })
    .join('')}<a href="/${state}/species/">All species →</a></div>
  <div class="side-card"><h3>Learn</h3><a href="/${state}/guide/">${esc(s.name)} guide</a><a href="/${state}/guide/draw-rules/">Draw rules</a><a href="/learn/">Learn hub</a><a href="/faq/">FAQ</a></div>
  <div class="side-card"><h3>${esc(s.name)}</h3><a href="/${state}/hunts/">All hunts</a><a href="/${state}/units/">Units</a>${ctx.videos.size ? `<a href="/${state}/videos/">Video tours</a>` : ''}${hasPremium(ctx) ? `<a href="/${state}/premium-hunts/">Premium Hunts</a>` : ''}<a href="/${state}/">${esc(s.name)} overview →</a></div>
  </aside>`;
};

const PRO_ITEMS = (s) =>
  s.hasPoints
    ? ['Draw odds at your points and residency for every hunt', 'Point-by-point draw tables', 'Projected odds (labelled projections)', 'Draw history and point creep', 'Harvest success']
    : ['Draw odds from the agency’s published results, residents and nonresidents separately', 'Second-choice results', 'Draw history', 'Harvest success'];

function speciesPage(ctx, species) {
  const { s, state, year } = ctx;
  const info = speciesInfo(ctx, species);
  const n = info.entries.length;
  const label = speciesLabel(s, species);
  const appName = appNameOf(s);
  const meta = speciesMeta(s, species);
  const path = speciesPath(state, species);
  const nCtl = [...info.groups.controlled.values()].reduce((t, l) => t + l.length, 0);
  const nGen = n - nCtl;
  const weaponsTxt = [...info.weapons.entries()].sort((a, b) => b[1] - a[1]).map(([w, c]) => `${w} (${c})`).join(', ');
  const drawLine = !nCtl ? 'No drawing: buy a general season tag' : s.hasPoints ? (randomSpecies(s).includes(species) ? 'Random draw, points not used' : 'Preference points') : 'Random draw, no preference points';

  const groupHtml = (kind, title) => {
    const g = info.groups[kind];
    if (!g.size) return '';
    const ws = [...g.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    return `<h2 class="h-sub" id="${kind}">${esc(title)} <span class="learn-count">${esc(plural(ws.reduce((t, [, l]) => t + l.length, 0), 'hunt'))}</span></h2>
${ws
  .map(([w, codes]) => `<h3 class="learn-weapon" id="${kind}-${esc(slug(w))}">${esc(w)} <span class="learn-count">${esc(plural(codes.length, 'hunt'))}</span></h3>${huntTable(ctx, codes)}`)
  .join('')}`;
  };
  const jump = [
    info.groups.controlled.size ? ['#controlled', 'Controlled hunts', nCtl] : null,
    info.groups.general.size ? ['#general', 'General season', nGen] : null,
    info.premium.length ? ['#premium', 'Premium hunts', info.premium.length] : null,
    info.units.length ? ['#units', 'Units', info.units.length] : null,
    info.videos.length ? ['#videos', 'Video tours', info.videos.length] : null,
    ['#draw', 'Draw rules', null],
    ['#sources', 'Sources', null],
  ].filter(Boolean);

  const premiumHtml = info.premium.length
    ? `<h2 class="h-sub" id="premium">Premium ${esc(label)} hunts <span class="learn-count">${esc(plural(info.premium.length, 'hunt'))}</span></h2>
<p>${esc(glossary(s, /^Premium hunt/i) || '')} <a href="/${state}/premium-hunts/">All ${esc(s.name)} Premium Hunts →</a></p>
<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Official code</th><th>Unit</th><th>Tags</th></tr></thead><tbody>${info.premium
        .map((p) => {
          const u = ctx.unitByCode.get(String(p.unit || '').replace(/^0+(?=\d)/, ''));
          const unit = `Unit ${esc(p.unit)}${p.unitName ? ` · ${esc(p.unitName)}` : ''}`;
          return `<tr><td><strong>${esc(p.code)}</strong></td><td>${u ? `<a href="/${u.path}">${unit}</a>` : unit}</td><td>${esc(shown(p.tags))}</td></tr>`;
        })
        .join('')}</tbody></table></div>`
    : '';

  const unitsHtml = info.units.length
    ? `<h2 class="h-sub" id="units">Units with ${esc(label)} hunts <span class="learn-count">${esc(info.units.length)}</span></h2>
<ul class="learn-chips">${info.units.map(({ u, n: c }) => `<li><a href="/${u.path}">${esc(u.label)} <span>${esc(plural(c, 'hunt'))}</span></a></li>`).join('')}</ul>`
    : '';

  const videosHtml = info.videos.length
    ? `<h2 class="h-sub" id="videos">Video tours for ${esc(label)} units <span class="learn-count">${esc(info.videos.length)}</span></h2>
<p class="small">Narrated map tours from the ${esc(appName)} app. Each one plays on its unit page. <a href="/${state}/videos/">All ${esc(s.name)} video tours →</a></p>
${videoCards(ctx, info.videos)}`
    : '';

  const body = `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/species/`, 'Species'], [`/${path}`, label]])}
${pageHead(`${esc(s.name)} · ${esc(appName)}`, `${esc(s.name)} ${esc(label)} hunts`, `${meta.plain ? `${esc(meta.plain)}. ` : ''}${esc(plural(n, 'hunt'))} in the ${esc(appName)} app’s ${esc(year || '')} data, with the hunt code, unit, weapon, season and tag count for each. Always confirm with the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a> before applying.`)}
${HUNTS_CSS}${LEARN_CSS}${RULES_CHART_ASSETS}
<section class="section section-tight"><div class="wrap state-layout">
<div class="hunt-main learn-main">
<nav class="jump" aria-label="On this page">${jump.map(([h, l, c]) => `<a href="${h}">${esc(l)}${c != null ? ` <span>${esc(c)}</span>` : ''}</a>`).join('')}</nav>
<h2 class="visually-hidden">${esc(label)} at a glance</h2>
${speciesCharts(s, label, info.entries.map((e) => e.hunt), (h) => weaponLabel(ctx, h))}
<dl class="facts learn-facts">
  <div><dt>Hunts</dt><dd>${esc(n.toLocaleString('en-US'))}</dd></div>
  <div><dt>Controlled / general</dt><dd>${esc(nCtl.toLocaleString('en-US'))} controlled · ${esc(nGen.toLocaleString('en-US'))} general season</dd></div>
  <div><dt>Weapons</dt><dd>${esc(weaponsTxt || 'Not published')}</dd></div>
  <div><dt>Units</dt><dd>${info.units.length ? esc(info.units.length) : 'No unit pages linked'}</dd></div>
  <div><dt>Draw</dt><dd>${esc(drawLine)}</dd></div>
  ${info.premium.length ? `<div><dt>Premium hunts</dt><dd>${esc(info.premium.length)}</dd></div>` : ''}
  ${info.videos.length ? `<div><dt>Video tours</dt><dd>${esc(info.videos.length)}</dd></div>` : ''}
</dl>
${videosHtml}
${proLock(`${label} draw odds and history`, PRO_ITEMS(s), s, 'species-lock')}
${groupHtml('controlled', 'Controlled hunts')}
${groupHtml('general', 'General season')}
<p class="small">Tags are the ${esc(year || '')} tag numbers the ${esc(appName)} app holds, as the agency printed them. “Not published” means the agency printed none.</p>
${premiumHtml}
${unitsHtml}
${drawRulesFor(s, info)}
${weaponRulesFor(s, info)}
${sourcesFor(ctx, info)}
${disclaimerBlock()}
</div>
${sideFor(ctx, `/${path}`)}
</div></section>`;

  return {
    path,
    title: `${s.name} ${label} Hunts ${year || ''}: Codes, Units, Seasons & Tags`.replace(/\s+/g, ' '),
    description: `All ${n} ${s.name} ${label.toLowerCase()} hunts${year ? ` for ${year}` : ''}: hunt codes, units, weapons, season dates and tag counts, the draw rules that apply${info.videos.length ? ', and unit video tours' : ''}. From the ${appName} app.`,
    body,
    bodyClass: 'species-page',
  };
}

function speciesIndex(ctx) {
  const { s, state, year } = ctx;
  const appName = appNameOf(s);
  const order = speciesOrder(ctx).filter((sp) => ctx.huntEntries.some((e) => e.hunt.species === sp));
  const cards = order
    .map((sp) => {
      const n = ctx.huntEntries.filter((e) => e.hunt.species === sp).length;
      const meta = speciesMeta(s, sp);
      return `<a class="link-card" href="/${speciesPath(state, sp)}"><strong>${esc(speciesLabel(s, sp))}</strong><span>${esc(plural(n, 'hunt'))}${meta.plain ? ` · ${esc(meta.plain)}` : ''}</span></a>`;
    })
    .join('');
  return {
    path: `${state}/species/`,
    title: `${s.name} Hunting by Species: ${order.map((sp) => speciesLabel(s, sp)).join(', ')}`,
    description: `Every species in the ${appName} app's ${year || ''} ${s.name} data, with how many hunts each has. Open a species for its hunt codes, units, seasons, tags and draw rules.`.replace(/\s+/g, ' '),
    body: `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/species/`, 'Species']])}
${pageHead(`${esc(s.name)} · ${esc(appName)}`, `${esc(s.name)} hunts by species`, `${esc(plural(ctx.huntEntries.length, 'hunt'))} across ${esc(order.length)} species in the ${esc(appName)} app’s ${esc(year || '')} data.`)}
${LEARN_CSS}${RULES_CHART_ASSETS}
<section class="section section-tight"><div class="wrap">${speciesIndexCharts(s, order.map((sp) => ({ label: speciesLabel(s, sp), href: `/${speciesPath(state, sp)}`, hunts: ctx.huntEntries.filter((e) => e.hunt.species === sp).map((e) => e.hunt) })))}
<h2 class="h-sub">Pick a species</h2><div class="link-grid">${cards}</div>
<p class="small">${s.hasPoints ? `${esc(s.name)} controlled hunts use preference points, except ${esc(randomSpecies(s).join(' and ') || 'the random-draw species')}, which are drawn at random.` : `${esc(s.name)} has no preference points: every controlled hunt is a random drawing.`} <a href="/${state}/guide/draw/">How the draw works →</a></p>
${disclaimerBlock()}</div></section>`,
    bodyClass: 'species-index',
  };
}

// ---------------------------------------------------------------------------
// Learn hub

/** The draw in a state at a glance: [label, text, guide page] rows, each the app's own line. */
function atAGlance(s) {
  const X = textOf(s).TEXT || {};
  const nr = section(s, 'who', /^Nonresidents/i);
  const rows = [
    ['Points', drawStep(s, 'ic_trend') && drawStep(s, 'ic_trend').text, `/${s.slug}/guide/draw/`],
    ['Applying', drawStep(s, 'ic_calendar') && drawStep(s, 'ic_calendar').text, `/${s.slug}/guide/`],
    ['Choices', arr(X.drawAppBullets)[0], `/${s.slug}/guide/draw-rules/#choices`],
    ['Second choice', arr(X.drawAppBullets)[1], `/${s.slug}/guide/draw-rules/#choices`],
    ['Groups', X.partyAverageRule, `/${s.slug}/guide/draw-rules/#party`],
    ['Nonresidents', nr && nr.points[0], `/${s.slug}/guide/who/`],
    ['Leftover tags', X.leftoverTags, `/${s.slug}/guide/draw-rules/#leftover`],
  ];
  return rows.filter(([, t]) => !isBlank(t));
}

function learnHub() {
  const states = LIVE_STATES.filter((s) => appData(s.slug) && appData(s.slug).guide);
  const cards = states
    .map((s) => {
      const ctx = stateCtx(s.slug);
      const g = guideOf(s);
      const topics = arr(g.GUIDE_TOPICS);
      const order = speciesOrder(ctx).filter((sp) => ctx.huntEntries.some((e) => e.hunt.species === sp));
      return `<article class="learn-state" aria-labelledby="learn-${esc(s.slug)}">
<h3 id="learn-${esc(s.slug)}">${esc(s.name)}</h3>
<p class="learn-pill"><span class="pill ${s.hasPoints ? 'pill-points' : 'pill-random'}">${esc(s.hasPoints ? s.pointSystem || 'Preference points' : 'No preference points')}</span></p>
<dl class="facts learn-glance">${atAGlance(s)
        .map(([k, t, href]) => `<div><dt>${esc(k)}</dt><dd>${esc(t)} <a class="small" href="${href}">More</a></dd></div>`)
        .join('')}</dl>
${fromGuide(s, `/${s.slug}/guide/`)}
<h4>Guide topics</h4>
<ul class="learn-links">${topics.map((t) => `<li><a href="/${s.slug}/guide/${t.key}/">${esc(t.title)}</a> <span class="small">${esc(t.summary)}</span></li>`).join('')}
<li><a href="/${s.slug}/guide/weapons/">Weapon guide</a></li><li><a href="/${s.slug}/guide/draw-rules/">Draw rules</a></li><li><a href="/${s.slug}/guide/regulations/">Regulation notes</a></li><li><a href="/${s.slug}/rules/">Every rule by topic</a></li></ul>
${order.length ? `<h4>Species</h4><ul class="learn-chips">${order.map((sp) => `<li><a href="/${speciesPath(s.slug, sp)}">${esc(speciesLabel(s, sp))} <span>${esc(ctx.huntEntries.filter((e) => e.hunt.species === sp).length)}</span></a></li>`).join('')}</ul>` : ''}
<p class="small"><a href="/${s.slug}/hunts/">All hunts</a> · <a href="/${s.slug}/units/">Units</a>${ctx.videos.size ? ` · <a href="/${s.slug}/videos/">Video tours</a>` : ''}${hasPremium(ctx) ? ` · <a href="/${s.slug}/premium-hunts/">Premium Hunts</a>` : ''}</p>
</article>`;
    })
    .join('');
  const levels = `<dl class="facts">${ODDS_LEVELS.map(([w, r]) => `<div><dt>${esc(w)}</dt><dd>${esc(r)}</dd></div>`).join('')}</dl>`;
  return {
    path: 'learn/',
    title: 'Learn: How Western Draw Hunts Work, State by State',
    description: `How the controlled hunt draw works in ${states.map((s) => s.name).join(' and ')}: points or no points, choices, groups, nonresident limits and leftover tags, in the HuntPlan apps' own words.`,
    body: `${crumbs([['/', 'Home'], ['/learn/', 'Learn']])}
${pageHead('Learn', 'How the draw works, state by state', 'Points mean different things in different states. See what yours do before you spend another year building them.')}
${LEARN_CSS}${RULES_CHART_ASSETS}
<section class="section section-tight"><div class="wrap">
<nav class="learn-chips" aria-label="On this page"><a href="#systems">Draw types</a><a href="#splits">Who gets the tags</a><a href="#entries">Your entries</a><a href="#guides">Oregon and Idaho guides</a></nav>
${mechanicsSection()}
${splitChart((drawStep(LIVE_STATES.find((s) => s.slug === 'oregon'), 'ic_trend') || {}).text)}
${entriesChart()}
<h2 class="h-sub" id="guides">${esc(states.map((s) => s.name).join(' and '))} in detail</h2>
<p>In the words of each state’s HuntPlan app, with links to the full guide pages and every species.</p>
<div class="learn-states">${cards}</div>
<h2 class="h-sub">The odds words the apps use</h2>
${levels}
<p class="small">The apps always print the word and the percent together. A general (over-the-counter) hunt shows “${esc(ODDS_GENERAL)}”; a hunt with no published result shows “${esc(ODDS_UNKNOWN)}”.</p>
<div class="link-grid">
<a class="link-card" href="/faq/"><strong>Frequently asked questions</strong><span>Points, premium hunts, groups, nonresidents and what is free.</span></a>
<a class="link-card" href="/methodology/"><strong>Data methodology</strong><span>Where every number comes from.</span></a>
</div>
${disclaimerBlock()}
</div></section>`,
    bodyClass: 'learn',
  };
}

// ---------------------------------------------------------------------------
// FAQ

/** [{ group, q, a (html), cite (html) }]. A question whose app line is missing is left out. */
export function faqItems() {
  const items = [];
  const add = (group, q, a, cite = '') => {
    if (!q || isBlank(stripTags(a))) return;
    items.push({ group, q, a, cite });
  };
  const states = LIVE_STATES.filter((s) => appData(s.slug) && appData(s.slug).guide);
  const names = states.map((s) => s.name);

  // About HuntPlan
  const counts = states.map((s) => `${s.name}: ${plural(stateCtx(s.slug).huntEntries.length, 'hunt')}`);
  const W = homeFacts().states.filter((r) => !states.some((s) => s.slug === r.slug));
  const wNames = W.map((r) => r.name);
  const andList = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a.join(''));
  add(
    'About HuntPlan',
    'Which states and hunts does HuntPlan cover?',
    `<p>${esc(states.length + W.length)} western states. ${esc(names.join(' and '))} have every hunt their HuntPlan app shows (${esc(counts.join('; '))}); browse them by species: ${states
      .map((s) => `<a href="/${s.slug}/species/">${esc(s.name)} species</a>`)
      .join(' · ')}.${
      W.length
        ? ` ${esc(andList(wNames))} come from each agency’s own hunt lists: ${W.map((r) => `${r.hunts && westernState(r.slug) ? `<a href="/${r.slug}/hunts/">${esc(r.name)}</a>` : esc(r.name)}${r.hunts ? ` (${esc(plural(r.hunts, 'hunt'))})` : ''}`).join(', ')}. Search them all at once in the <a href="/hunts/">Hunt Explorer</a>.`
        : ''
    }</p>`,
    'Counted from the apps’ hunt lists and the agencies’ hunt files.'
  );
  add(
    'About HuntPlan',
    'What does HuntPlan show for free?',
    `<p>On this website, free: every hunt’s code, name, units, weapon, season, bag limit and tag count; unit pages with land, access and map links; the narrated unit video tours; and each state’s Guide. Pro: draw odds, point-by-point tables, projections, draw history, harvest success and Premium Hunt history.</p>
<p>In the apps, the Hunt Finder cards (with the odds for your own points and residency, seasons, rules and tags) and the Guide are free, and the free plan opens three full hunt pages every 12 hours. <a href="/pricing/">See plans</a>.</p>`,
    'The apps’ free and Pro split (OR HuntPlan 2.1.5).'
  );
  add(
    'About HuntPlan',
    'Can I use my app subscription on the website?',
    `<p>Yes, once your app has the update that adds linking. App subscriptions are held by Apple or Google, so the website can’t see them on its own. In the app, tap <strong>Use Pro on the HuntPlan website</strong>, then sign in or create a free website account. From then on the website unlocks the same states your app subscription covers, automatically. Until your app has that update, Pro sections on the website stay locked, and your subscription keeps working in the app as before. <a href="/link/">How app linking works</a>.</p>
<p><a href="/billing-help/">Subscription &amp; billing help</a></p>`
  );
  add('About HuntPlan', 'Is HuntPlan an official state agency website?', `<p>No. ${esc(DISCLAIMER)}</p>`);
  add(
    'About HuntPlan',
    'What do the odds words mean?',
    `<ul>${ODDS_LEVELS.map(([w, r]) => `<li>${esc(w)}: ${esc(r)}</li>`).join('')}</ul><p>A general (over-the-counter) hunt shows “${esc(ODDS_GENERAL)}”; a hunt with no published result shows “${esc(ODDS_UNKNOWN)}”.</p>`,
    'The apps’ odds levels.'
  );

  // Western states (the cross-state hubs and the Western planner)
  {
    const G = 'Western states';
    const man = westernManifest();
    const ms = (man && man.states) || {};
    const combinedNames = homeFacts().states.filter((r) => { const c = ms[r.slug] && ms[r.slug].counts; return !!(c && c.odds_by_residency && c.odds_by_residency.combined > 0); }).map((r) => r.name);
    add(
      G,
      'Is there a HuntPlan app for every state?',
      `<p>Not yet. ${states
        .map((s) => {
          const d = appData(s.slug);
          const name = appNameOf(s);
          return d && d.identity && d.identity.appStoreId ? `${esc(name)} is on the App Store, with Pro in the app.` : `${esc(name)} is built and in testing, but not released.`;
        })
        .join(' ')}${W.length ? ` ${esc(andList(wNames))} are on this website: hunts, deadlines, point rules and regulations are free, and their Pro odds come with HuntPlan’s all-states (Western) access, which has no price yet.` : ''} <a href="/apps/">All HuntPlan apps</a> · <a href="/pricing/">Pricing</a>.</p>`
    );
    add(
      G,
      'What is the Application Planner?',
      `<p>The <a href="/plan/">Application Planner</a> plans your hunting applications across the western states. Enter the hunters in your party, where you live and your points in every state. It shows what to apply for this year, the hunts your points reach in 2 to 5 years, and what to keep building toward in years 6 to 20, with every deadline and what it costs.</p><p>Free: deadlines, costs, point systems, point-only purchases, same-year rules and hunts that fit your weapons, months and species. Pro: draw chances at your points, years until your points reach a hunt, earlier years’ results and a full plan that picks what to apply for each year. Your entries stay in your browser, and in your account when you sign in.</p>`,
      'From the Application Planner page.'
    );
    add(
      G,
      'Does the planner predict next year’s draw?',
      '<p>No. “Years until your points reach it” counts from the lowest point level that drew in the agency’s latest published year, with the agency’s earlier years beside it. It is never a forecast of next year’s numbers. Oregon’s projected odds in OR HuntPlan are always labeled as a projection from ODFW’s draw reports.</p>'
    );
    add(
      G,
      'Where do I find every draw deadline?',
      `<p>On <a href="/deadlines/">Draw deadlines</a>: every application period, deadline, results date and sale each agency publishes, in one list, with a page per state. You can add one state’s dates, or every state’s, to your calendar. A date the agency gives only as a month is listed but gets no calendar event. Always check the date with the agency before you apply.</p>`
    );
    add(
      G,
      'What does “Worked out by HuntPlan” mean?',
      '<p>It marks a number HuntPlan calculated from the agency’s own published counts — for example, tags drawn divided by applicants — where the agency published the counts but not the percent. The label reads “Worked out by HuntPlan from the agency’s counts. Not published by” and then the agency’s name. The agency’s own published figure, when there is one, always comes first.</p>'
    );
    add(
      G,
      'Why do some odds say “Not published”?',
      `<p>Because the agency didn’t publish that figure. HuntPlan never estimates or fills in a missing number. When an agency gives a reason, the page shows the agency’s reason; otherwise it says “Not published by” and the agency’s name.</p><p>Residents and nonresidents each come from the agency’s own table.${combinedNames.length ? ` Where an agency publishes them only together (${esc(andList(combinedNames))}, for some hunts), HuntPlan shows the combined figure and never splits it.` : ''}</p>`
    );
  }

  for (const s of states) {
    const G = s.name;
    const appName = appNameOf(s);
    const cite = `From the ${appName} Guide.`;
    const T = textOf(s).TOOL_TEXT || {};
    const X = textOf(s).TEXT || {};
    const C = rulesOf(s).constants || {};
    const ctx = stateCtx(s.slug);

    if (s.hasPoints) {
      const pts = section(s, 'draw', /^Preference points/i);
      add(G, `Does ${s.name} use preference points?`, pts ? `<p>Yes.</p>${ul(pts.points, '')}` : '', cite);
      const step = drawStep(s, 'ic_trend');
      add(G, `How are ${s.name} controlled hunt tags split?`, step ? `<p>${esc(step.text)}</p>${ul(T.drawRulesBullets, '')}` : '', cite);
    } else {
      const step = drawStep(s, 'ic_trend');
      const np = section(s, 'draw', /^No points/i);
      add(G, `Does ${s.name} have preference points?`, step || np ? `<p>No.${step ? ` ${esc(step.text)}` : ''}</p>${np ? ul(np.points, '') : ''}` : '', cite);
    }

    // Premium hunts (a state whose app holds a premium list: Oregon).
    const prem = allPremium(ctx);
    const pg = glossary(s, /^Premium hunt/i);
    if (prem.length && pg) {
      const party = arr(T.partyRulesBullets).find((b) => /premium/i.test(b));
      add(
        G,
        `What is ${an(s.name)} ${s.name} Premium Hunt?`,
        `<p>${esc(pg)}</p><p>The ${esc(appName)} app lists ${esc(prem.length)} premium hunts: ${[...new Set(prem.map((p) => p.species))]
          .map((sp) => `${esc(prem.filter((p) => p.species === sp).length)} ${esc(String(sp).replace(/^Premium\s+/i, '').toLowerCase())}`)
          
          .join(', ')}${prem.every((p) => (newestField(p, 'tagCount') ?? p.tagCount) === 1) ? ', one tag each' : ''}.${party ? ` ${esc(party)}` : ''}</p><p><a href="/${s.slug}/premium-hunts/">Every ${esc(s.name)} Premium Hunt by unit →</a></p>`,
        cite
      );
    }

    const rs = section(s, 'draw', /sheep|goat/i);
    if (rs) add(G, `How do ${s.name} ${String(rs.heading).toLowerCase()} tags work?`, ul(rs.points, ''), cite);
    if (C.ONE_SPECIES_SHUT_OUT_TEXT) add(G, `Can I apply for moose, bighorn sheep and mountain goat in ${s.name} in the same year?`, `<p>${esc(C.ONE_SPECIES_SHUT_OUT_TEXT)}</p>`, `From the ${appName} rules.`);
    const wait = section(s, 'draw', /^Waiting/i);
    if (wait) add(G, `Does ${s.name} have waiting periods after you draw?`, ul(wait.points, ''), cite);
    const fc = section(s, 'draw', /^First choice/i);
    if (fc) add(G, `How does a second choice work in ${s.name}?`, ul(fc.points, ''), cite);
    const grp = section(s, 'draw', /group/i);
    if (grp) add(G, `Can I apply with a group or party in ${s.name}?`, `${ul(grp.points, '')}${X.partyAverageRule && s.hasPoints ? `<p>${esc(X.partyAverageRule)}</p>` : ''}`, cite);
    const nr = section(s, 'who', /^Nonresidents/i);
    if (nr) add(G, `Can nonresidents apply for ${s.name} controlled hunts?`, ul(nr.points, ''), cite);
    const cal = drawStep(s, 'ic_calendar');
    if (cal) add(G, `When are ${s.name} controlled hunt applications due?`, `<p>${esc(cal.text)}</p>`, cite);
    if (X.leftoverTags) add(G, `When are ${s.name} leftover tags sold?`, `<p>${esc(X.leftoverTags)}</p>`, `From the ${appName} app.`);
    const honesty = arr(guideOf(s).DATA_HONESTY);
    if (honesty.length) add(G, `Where do HuntPlan’s ${s.name} numbers come from?`, ul(honesty, ''), cite);
    if (C.COMPUTED_LABEL) add(G, `What does “worked out” mean on ${an(s.name)} ${s.name} percent?`, `<p>${esc(C.COMPUTED_LABEL)}</p>`, `From the ${appName} rules.`);
    if (C.NO_PROJECTION_TEXT) add(G, `Does HuntPlan show ${s.name} projected odds?`, `<p>${esc(C.NO_PROJECTION_TEXT)}.</p>`, `From the ${appName} rules.`);
    else {
      const proj = honesty.find((x) => /projection/i.test(x));
      if (proj) add(G, `Does HuntPlan show ${s.name} projected odds?`, `<p>${esc(proj)} Projections are part of Pro.</p>`, cite);
    }
  }
  return items;
}

function faqPage() {
  const items = faqItems();
  const groups = [];
  for (const it of items) {
    let g = groups.find((x) => x.name === it.group);
    if (!g) groups.push((g = { name: it.group, items: [] }));
    g.items.push(it);
  }
  const ld = jsonLd({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((it) => ({ '@type': 'Question', name: it.q, acceptedAnswer: { '@type': 'Answer', text: stripTags(it.a) } })),
  });
  return {
    path: 'faq/',
    title: 'HuntPlan FAQ: Western States, Points, Deadlines and Draw Odds',
    description: 'Answers about the western states on HuntPlan, the Application Planner, draw deadlines, “Worked out by HuntPlan” and “Not published” odds, plus preference points, Oregon Premium Hunts, Idaho waiting periods, groups and nonresidents.',
    body: `${ld}
${crumbs([['/', 'Home'], ['/learn/', 'Learn'], ['/faq/', 'FAQ']])}
${pageHead('Learn', 'Frequently asked questions', 'State answers are the HuntPlan apps’ own text or a count of the records HuntPlan holds. Always confirm with the state wildlife agency before applying.')}
${HUNTS_CSS}${LEARN_CSS}${RULES_CHART_ASSETS}
<section class="section section-tight"><div class="wrap learn-faq">
${filterBox('Search the questions', '.faq > details', '.faq-group')}
<nav class="jump" aria-label="Topics">${groups.map((g) => `<a href="#${esc(slug(g.name))}">${esc(g.name)} <span>${esc(g.items.length)}</span></a>`).join('')}</nav>
${groups
  .map(
    (g, i) => `<section class="faq-group"><h2 class="h-sub" id="${esc(slug(g.name))}">${esc(g.name)}</h2><div class="faq">${g.items
      .map((it) => `<details><summary>${esc(it.q)}</summary><div class="faq-a">${it.a}${it.cite ? `<p class="small learn-cite">${esc(it.cite)}</p>` : ''}</div></details>`)
      .join('')}</div>${i === 0 ? statesBarChart(homeFacts(LIVE_STATES.filter((s) => appData(s.slug)).map((s) => ({ slug: s.slug, st: s.abbr, name: s.name, agency: s.agency, hunts: stateCtx(s.slug).huntEntries.length }))).states) : ''}</section>`
  )
  .join('\n')}
<p>More in the <a href="/learn/">Learn hub</a> and the <a href="/support/">Support center</a>.</p>
${disclaimerBlock()}
</div></section>`,
    bodyClass: 'faq-page',
  };
}

// ---------------------------------------------------------------------------

/** Species pages, species indexes, the Learn hub and the FAQ. */
export function pages() {
  const out = [];
  for (const s of LIVE_STATES) {
    const ctx = stateCtx(s.slug);
    if (!ctx.huntEntries.length) continue;
    out.push(speciesIndex(ctx));
    for (const sp of speciesOrder(ctx)) if (ctx.huntEntries.some((e) => e.hunt.species === sp)) out.push(speciesPage(ctx, sp));
  }
  out.push(learnHub());
  out.push(faqPage());
  return out;
}

