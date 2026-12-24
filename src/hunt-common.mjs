// Shared helpers for the app-data pages (hunt, unit, video, premium pages).
// Everything here reads PUBLIC data only (docs/APP-DATA.md): HuntYear public fields + public `details`
// (src/data.mjs publicFields), and the public data/app/<state>/ files. Paid files (draw-odds, projected-odds,
// harvest, premium-hunts history) are never written into static HTML; the one exception is the premium-hunt list,
// from which only code, species, unit and tag count are read. Tag counts (how many tags a hunt has) are free, as
// in the apps; applicants, tags drawn, odds, projections, history and harvest are paid.

import { LIVE_STATES } from './states.mjs';
import { esc } from './layout.mjs';
import { stateData, publicFields } from './site-data.mjs';

let dataMod = null;
try {
  dataMod = await import('./data.mjs');
} catch {
  dataMod = null;
}

const appFileCache = new Map();
/** One public data/app/<state>/<name>.json file, or null. */
export function appFile(state, name) {
  const key = `${state}/${name}`;
  if (!appFileCache.has(key)) {
    let v = null;
    try {
      v = dataMod && typeof dataMod.loadAppFile === 'function' ? dataMod.loadAppFile(state, name) : null;
    } catch {
      v = null;
    }
    appFileCache.set(key, v);
  }
  return appFileCache.get(key);
}

export const slug = (v) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export const normKey = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---------------------------------------------------------------------------
// Value helpers. The app writes "N/A" (and "", null) when the agency published nothing. On the website that
// reads "Not published"; nothing is ever turned into 0.

export const NOT_PUBLISHED = 'Not published';
export const isBlank = (v) =>
  v === null || v === undefined || (typeof v === 'string' && (v.trim() === '' || /^n\/?a$/i.test(v.trim()))) || (Array.isArray(v) && !v.length);
export const shown = (v, fallback = NOT_PUBLISHED) => (isBlank(v) ? fallback : Array.isArray(v) ? v.join(', ') : String(v));
export const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
// One shared formatter each: toLocaleString / toLocaleDateString build a new Intl formatter on every call, which
// was the build's top hotspot (thousands of hunt pages) and costs CPU time in Functions. Same output.
const INT_FMT = new Intl.NumberFormat('en-US');
const DATE_FMT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const DATE_MEMO = new Map();
export const fmtInt = (v) => {
  const n = num(v);
  return n === null ? null : INT_FMT.format(Math.round(n));
};
export const fmtPct = (v) => {
  const n = num(v);
  if (n === null) return null;
  return `${n.toFixed(n % 1 === 0 ? 0 : n < 1 ? 2 : 1)}%`;
};
export const plural = (n, word, many = `${word}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? word : many}`;
export const mmss = (s) => {
  const n = num(s);
  if (n === null) return '';
  const m = Math.floor(n / 60);
  return `${m}:${String(Math.round(n % 60)).padStart(2, '0')}`;
};
const fmtIsoDate = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  if (!m) return d ? String(d) : null;
  const key = m[0];
  let out = DATE_MEMO.get(key);
  if (out === undefined) {
    out = DATE_FMT.format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
    if (DATE_MEMO.size < 5000) DATE_MEMO.set(key, out);
  }
  return out;
};
export const fmtDate = fmtIsoDate;

/** Definition list (`.facts`) from [[label, value, rawHtml?]]; rows with value undefined are skipped. */
export const factsList = (rows, cls = '') =>
  `<dl class="facts ${cls}">${rows
    .filter((r) => r && r[1] !== undefined)
    .map(([k, v, html]) => `<div><dt>${esc(k)}</dt><dd>${html ? v : esc(shown(v))}</dd></div>`)
    .join('')}</dl>`;

export const extLink = (url, label) =>
  /^https?:\/\//.test(String(url || '')) ? `<a href="${esc(url)}" rel="noopener">${esc(label || url)}</a>` : esc(label || '');

export const HUNTS_CSS = '<link rel="stylesheet" href="/hunts.css">';

export const proLock = (title, items, s, id = '', extraAttrs = '') =>
  `<section class="pro-lock" ${id ? `id="${esc(id)}"` : ''} ${extraAttrs} aria-labelledby="${esc(id || 'pro')}-h">
  <div class="pro-lock-head"><span class="pill pill-pro">Pro</span><h2 id="${esc(id || 'pro')}-h">${esc(title)}</h2></div>
  <ul class="checks">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
  <p class="pro-lock-cta"><span>Included with ${/^[AEIOU]/i.test(s.name) ? 'an' : 'a'} ${esc(s.name)} subscription, the same as Pro in the ${esc(s.name)} app.</span> <a class="btn btn-accent btn-sm" href="/pricing/">See plans</a> <a class="btn btn-ghost btn-ghost-dark btn-sm" href="/account/">Sign in</a></p>
</section>`;

// ---------------------------------------------------------------------------
// Per-state public context (built once).

const ctxCache = new Map();

/** Hunt detail page slug: "NB101" → "nb101", "Panhandle A" → "panhandle-a". */
export const huntSlug = (code) => slug(code) || 'hunt';

function unitPathSegment(u) {
  const name = (u.names || [])[0] || '';
  const s = slug(name);
  const codeSlug = slug(u.code) || 'unit';
  if (!s || s === `unit-${codeSlug}` || s === codeSlug) return codeSlug;
  return `${codeSlug}-${s}`;
}

/** Oregon 2026 deer hunt area code for a hunt, as the app finds it (states/or/src/pack/maps.js). */
export function deerAreaCodeForHunt(d) {
  const text = String(d.huntNumber || d.huntName || d.huntArea || '').toUpperCase();
  const m = text.match(/^([A-Z]{2})(\d{3})/);
  if (m) return `${m[1]}${m[2].slice(-2)}`;
  const area = String(d.huntName || d.huntArea || d.unitName || '').toUpperCase();
  const a = area.match(/\b(AD|CR|DE|DG|DO|EH|FX|HX|JK|JT|KB|KE|MC|NB|NE|PB|PH|SE|SH|ST|SW|TC)[- ]?0?([1-6])\b/);
  return a ? `${a[1]}0${a[2]}` : null;
}

export const isDeer = (species) => /deer/i.test(String(species || ''));

export function stateCtx(state) {
  if (ctxCache.has(state)) return ctxCache.get(state);
  const s = LIVE_STATES.find((x) => x.slug === state);
  const data = stateData(state);
  const year = data.dataYear;
  const all = data.hunts.filter((h) => h && h.huntCode).map((h) => publicFields(h));
  const hunts = all.filter((h) => !(h.details && h.details.shownInApp === false));
  const hidden = all.length - hunts.length;

  // Hunt pages (one per hunt code; latest year wins — only one year file exists per state today).
  const byCode = new Map();
  const used = new Set();
  for (const h of [...hunts].sort((a, b) => String(a.huntCode).localeCompare(String(b.huntCode), 'en', { numeric: true }) || (Number(b.year) || 0) - (Number(a.year) || 0))) {
    const code = String(h.huntCode);
    if (byCode.has(code)) {
      byCode.get(code).years.push(h.year);
      continue;
    }
    let seg = huntSlug(code);
    for (let i = 2; used.has(seg); i++) seg = `${huntSlug(code)}-${i}`;
    used.add(seg);
    byCode.set(code, { code, hunt: h, years: [h.year], path: `${state}/hunts/${seg}/` });
  }

  // Units (data/app/<state>/units.json) + Oregon 2026 deer hunt areas (land-ownership huntAreas).
  const unitsFile = appFile(state, 'units');
  const land = appFile(state, 'land-ownership');
  const videosFile = appFile(state, 'videos');
  const videos = new Map();
  for (const v of (videosFile && videosFile.videos) || []) {
    const parts = (v.parts || []).filter((p) => p && /^https:\/\//.test(String(p.url || '')));
    if (parts.length) videos.set(v.key, { ...v, parts });
  }
  const units = [];
  const unitByCode = new Map();
  const unitsForHunt = new Map();
  const usedU = new Set();
  for (const u of (unitsFile && unitsFile.units) || []) {
    let seg = unitPathSegment(u);
    for (let i = 2; usedU.has(seg); i++) seg = `${unitPathSegment(u)}-${i}`;
    usedU.add(seg);
    const name = (u.names || [])[0] || `Unit ${u.code}`;
    const label = /^unit\b/i.test(name) ? name : `Unit ${u.code} · ${name}`;
    const entry = { kind: 'unit', ...u, name, label, path: `${state}/units/${seg}/`, videoKeys: (u.videoKeys || []).filter((k) => videos.has(k)) };
    units.push(entry);
    unitByCode.set(String(u.code), entry);
    for (const code of u.hunts || []) {
      if (!unitsForHunt.has(code)) unitsForHunt.set(code, []);
      unitsForHunt.get(code).push(entry);
    }
  }
  const deerAreas = [];
  const deerAreaByKey = new Map();
  if (state === 'oregon' && land && Array.isArray(land.huntAreas)) {
    for (const row of land.huntAreas) {
      const display = row.unit_id_display;
      if (!display) continue;
      let seg = `${slug(display)}-${slug(row.herd_range || '')}`.replace(/-$/, '');
      for (let i = 2; usedU.has(seg); i++) seg = `${slug(display)}-${i}`;
      usedU.add(seg);
      const vk = `deer:${display}`;
      const entry = {
        kind: 'deer-area',
        code: display,
        name: row.unit_name || display,
        label: `Deer hunt area ${row.unit_name || display}`,
        herdRange: row.herd_range || null,
        landOwnership: [row],
        access: [],
        wilderness: [],
        mapLinks: [],
        videoKeys: videos.has(vk) ? [vk] : [],
        hunts: [],
        path: `${state}/units/${seg}/`,
      };
      deerAreas.push(entry);
      for (const k of [row.unit_id_normalized, row.unit_id_display, ...String(row.app_match_keys || '').split('|')]) {
        const nk = normKey(k);
        if (nk) deerAreaByKey.set(nk, entry);
      }
    }
    for (const h of hunts) {
      const d = h.details || {};
      if (!isDeer(h.species)) continue;
      const code = deerAreaCodeForHunt(d);
      let area = code ? deerAreaByKey.get(normKey(code)) : null;
      if (!area) for (const k of [d.huntArea, d.huntName, d.unitName, d.deerHerdRangeName, d.huntNumber]) if ((area = deerAreaByKey.get(normKey(k)))) break;
      if (!area) continue;
      area.hunts.push(String(h.huntCode));
      if (!unitsForHunt.has(String(h.huntCode))) unitsForHunt.set(String(h.huntCode), []);
      unitsForHunt.get(String(h.huntCode)).push(area);
    }
  }

  // Land ownership rows (WMU/GMU) by key, as the app looks them up.
  const wmuLand = new Map();
  for (const row of (land && land.units) || []) {
    for (const k of [row.unit_id_normalized, row.unit_id_display, row.unit_name, ...String(row.app_match_keys || '').split('|')]) {
      const nk = normKey(k);
      if (nk && !wmuLand.has(nk)) wmuLand.set(nk, row);
    }
  }

  // Which units / areas carry each video.
  const videoHome = new Map();
  for (const u of [...units, ...deerAreas]) for (const k of u.videoKeys) if (!videoHome.has(k)) videoHome.set(k, u);

  const tma = appFile(state, 'tma');
  const tmaAreas = (tma && tma.files && Object.values(tma.files)[0] && Object.values(tma.files)[0].tmaAreas) || [];
  const wild = appFile(state, 'wilderness');
  const wildFile = wild && wild.files ? Object.values(wild.files)[0] : null;
  const premium = appFile(state, 'premium-hunts');
  const sourcesApp = appFile(state, 'sources');

  const ctx = {
    s,
    state,
    year,
    data,
    hunts,
    hidden,
    huntEntries: [...byCode.values()],
    huntByCode: byCode,
    units,
    unitByCode,
    deerAreas,
    unitsForHunt,
    videos,
    videosFile,
    videoHome,
    wmuLand,
    tmaAreas,
    wildernessRules: (wildFile && wildFile.rulesSummary) || null,
    premium,
    sourcesApp,
    srcById: new Map(data.sources.map((x) => [x.id, x])),
  };
  ctxCache.set(state, ctx);
  return ctx;
}

/** Land-ownership row for a hunt (WMU/GMU dataset or Oregon 2026 deer hunt area), or null. */
export function landRowForHunt(ctx, h) {
  const d = h.details || {};
  const areas = (ctx.unitsForHunt.get(String(h.huntCode)) || []).filter((u) => u.kind === 'deer-area');
  if (isDeer(h.species) && ctx.state === 'oregon') return areas.length ? { row: areas[0].landOwnership[0], via: areas[0] } : null;
  if (ctx.state === 'idaho') return null; // Idaho hunts carry IDFG's own land-by-manager figures in details
  const unit = d.unitNumber;
  for (const k of [unit, unit != null ? String(unit).padStart(2, '0') : null, d.unitName]) {
    const row = k != null && ctx.wmuLand.get(normKey(k));
    if (row) return { row, via: ctx.unitByCode.get(String(row.unit_id_normalized).replace(/^0+(?=\d)/, '')) || null };
  }
  const units = (ctx.unitsForHunt.get(String(h.huntCode)) || []).filter((u) => u.kind === 'unit' && u.landOwnership && u.landOwnership.length);
  if (units.length === 1) return { row: units[0].landOwnership[0], via: units[0] };
  return null;
}

// ---------------------------------------------------------------------------
// Shared renderers

const pctCell = (row, key) => shown(fmtPct(isBlank(row[key]) ? null : row[key]));
const acresCell = (row, key) => shown(fmtInt(isBlank(row[key]) ? null : row[key]));

/** Land ownership panel for one app land row (Oregon 38-column row or Idaho IDFG land-by-manager row). */
export function landPanel(row, { heading = 'Land ownership', viaLink = '' } = {}) {
  if (!row) return '';
  const idfg = Array.isArray(row.idfg_land_by_manager) && row.idfg_land_by_manager.length;
  let body;
  if (idfg) {
    body = `${row.label ? `<p class="small">${esc(row.label)}</p>` : ''}
<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Managing agency</th><th>Percent of the area (as printed)</th></tr></thead><tbody>${row.idfg_land_by_manager
      .map((m) => `<tr><td>${esc(m.manager)}</td><td>${esc(shown(m.printed))}</td></tr>`)
      .join('')}</tbody></table></div>
${row.idfg_land_by_manager_usable === false && row.idfg_land_note ? `<p class="small">${esc(row.idfg_land_note)}</p>` : ''}
${Array.isArray(row.idfg_national_forests) && row.idfg_national_forests.length ? `<p class="small"><strong>National forests:</strong> ${esc(row.idfg_national_forests.join(', '))}</p>` : ''}
${Array.isArray(row.idfg_access_yes) && row.idfg_access_yes.length ? `<p class="small"><strong>Access Yes! areas:</strong> ${esc(row.idfg_access_yes.join(', '))}</p>` : ''}
<p class="small">IDFG publishes no public-land percent; these are IDFG's printed figures for land by managing agency. ${row.source_url ? extLink(row.source_url, 'IDFG Hunt Planner page') : ''}${row.retrieved_utc ? ` · read ${esc(fmtDate(row.retrieved_utc))}` : ''}</p>`;
  } else {
    body = `${factsList([
      ['Land dataset', `${row.unit_id_display || ''} ${row.unit_name || ''}`.trim()],
      ['Total acres', acresCell(row, 'total_acres')],
      ['Known public land', pctCell(row, 'known_public_pct')],
      ['Private / unknown', pctCell(row, 'private_or_unknown_pct')],
      ['US Forest Service', pctCell(row, 'usfs_pct')],
      ['BLM', pctCell(row, 'blm_pct')],
      ['State', pctCell(row, 'state_pct')],
      ['Other public', pctCell(row, 'other_public_pct')],
      ['Tribal', pctCell(row, 'tribal_pct')],
      ['Wilderness overlay', pctCell(row, 'wilderness_overlay_pct')],
      ['WSA / roadless overlay', `WSA ${pctCell(row, 'wilderness_study_overlay_pct')} · Roadless ${pctCell(row, 'inventoried_roadless_overlay_pct')}`],
    ], 'facts-tight')}
<p class="small">Wilderness, WSA and roadless are overlays and are not added twice into public land.${row.land_data_source ? ` Source: ${esc(row.land_data_source)}.` : ''}${row.calculation_method ? ` Method: ${esc(row.calculation_method)}.` : ''}${row.last_calculated ? ` Calculated ${esc(fmtDate(row.last_calculated))}.` : ''}</p>`;
  }
  return `<h2 class="h-sub">${esc(heading)}</h2>${viaLink}${body}`;
}

/** TMA rows (Oregon/Idaho app shape: areaNo, units, closureName, effectivePeriod, location, mapUrls). */
export function tmaList(rows) {
  if (!rows || !rows.length) return '';
  return `<div class="info-cards">${rows
    .map(
      (r) => `<div class="info-card"><p class="info-kicker">Travel Management Area${r.areaNo ? ` · ${esc(r.areaNo)}` : ''}</p>
<h3>${esc(shown(r.closureName, 'Travel Management Area'))}</h3>
${factsList([
  ['Units', Array.isArray(r.units) ? r.units.join(', ') : r.units],
  ['Period', r.effectivePeriod],
  ['Rule', r.location],
], 'facts-tight')}
${r.mapNote ? `<p class="small">${esc(r.mapNote)}</p>` : ''}
${Array.isArray(r.mapUrls) && r.mapUrls.length ? `<p class="small">Maps: ${r.mapUrls.map((m) => extLink(m.url, m.label || 'Official map')).join(' · ')}</p>` : ''}
${r.sourceUrl ? `<p class="small">${extLink(r.sourceUrl, 'Official source')}</p>` : ''}</div>`
    )
    .join('')}</div>`;
}

/** Wilderness rows (app shape: names[], rules, note, matchSource, legacy*). */
export function wildernessList(rows, fallbackRules) {
  if (!rows || !rows.length) return '';
  return `<div class="info-cards">${rows
    .map((r) => {
      const names = Array.isArray(r.names) ? r.names.join('; ') : r.names;
      const legacy = r.matchSource === '2025 WMU overlap' ? `Flagged from old WMU overlap${r.legacyOverlapPercent !== undefined ? ` (${r.legacyOverlapPercent}% overlap)` : ''}${r.legacyHuntName ? `: ${r.legacyHuntName}` : ''}.` : r.unitName ? `Flagged from ${r.unitName}.` : '';
      return `<div class="info-card info-wild"><p class="info-kicker">Wilderness area flag</p><h3>${esc(shown(names, 'Wilderness area'))}</h3>
${legacy ? `<p class="small">${esc(legacy)}</p>` : ''}
<p>${esc(r.rules || fallbackRules || 'Motorized and mechanical transport restrictions may apply. Check managing agency rules.')}</p>
${r.note ? `<p class="small">Source note: ${esc(r.note)}</p>` : ''}${r.sourceUrl ? `<p class="small">${extLink(r.sourceUrl, 'Official source')}</p>` : ''}</div>`;
    })
    .join('')}</div>`;
}

/** Unit video tour: one native player per part, streamed from the app's R2 URLs (nothing preloaded). */
export function videoTour(v, { deer = false, headingLevel = 'h2', id = '' } = {}) {
  if (!v) return '';
  const total = v.parts.reduce((t, p) => t + (num(p.seconds) || 0), 0);
  const H = headingLevel;
  return `<section class="video-tour"${id ? ` id="${esc(id)}"` : ''}>
<p class="eyebrow">${deer ? 'Video tour of this hunt area' : 'Video tour of this unit'} · ${esc(plural(v.parts.length, 'part'))}${total ? ` · ${esc(mmss(total))}` : ''}</p>
<${H} class="video-title">${esc(v.title)}</${H}>
<p class="small">A narrated map tour to watch before you apply: the hunts and draw odds, what the country is like, and how to get in and where to camp.</p>
<ol class="video-parts">${v.parts
    .map(
      (p, i) => `<li class="video-part"><div class="video-frame"><video controls preload="none" playsinline${v.posterUrl ? ` poster="${esc(v.posterUrl)}"` : ''} src="${esc(p.url)}" aria-label="Part ${i + 1}: ${esc(p.title || v.title)}"></video></div>
<div class="video-meta"><span class="video-num">${i + 1}</span><div><strong>${esc(p.title || `Part ${i + 1}`)}</strong>${p.blurb ? `<span>${esc(p.blurb)}</span>` : ''}</div><span class="video-time">${esc(mmss(p.seconds))}</span></div>
<a class="small" href="${esc(p.url)}" rel="noopener">Open video file</a></li>`
    )
    .join('')}</ol>
<p class="small">Plays online, so you need a signal. Turn the sound on for the narration.</p>
</section>`;
}

/** Species display order (the app's HOME_SPECIES_ORDER when it holds plain names, else data order). */
export function speciesOrder(ctx) {
  const seen = [];
  for (const h of ctx.hunts) if (!seen.includes(h.species)) seen.push(h.species);
  const sp = appFile(ctx.state, 'species');
  const meta = sp && sp.species && (sp.species.HOME_SPECIES_ORDER || sp.species.SPECIES);
  if (Array.isArray(meta)) {
    const order = meta.map((x) => (typeof x === 'string' ? x : x && (x.name || x.label || x.key))).filter(Boolean);
    return [...order.filter((x) => seen.includes(x)), ...seen.filter((x) => !order.includes(x))];
  }
  return seen;
}

export const weaponLabel = (ctx, h) => {
  const w = h.weapon || (h.details && h.details.weaponType) || '';
  // The Idaho app shows IDFG's "Any Weapon" as "Any Weapon (any legal weapon)" (states/id/src/pack/data.js).
  if (ctx.state === 'idaho' && /any weapon/i.test(w) && !/any legal weapon/i.test(w)) return w.replace(/Any Weapon/g, 'Any Weapon (any legal weapon)');
  return w;
};

export const seasonText = (h) => {
  const d = h.details || {};
  if (!isBlank(d.seasonDatesText)) return d.seasonDatesText;
  const a = fmtDate(h.seasonStart), b = fmtDate(h.seasonEnd);
  return a && b ? `${a} – ${b}` : a || b || NOT_PUBLISHED;
};

/**
 * A hunt's tag count for display, or null when the agency published none. Reads the public fields the apps show
 * free: details.tagsAuthorized<year> (a number, or the agency's word such as "Unlimited"), else top-level `tags`,
 * else details.tagsPrintedText. An unlimited Idaho hunt adds IDFG's issued count the way the Idaho app does
 * (states/id/src/pack/rules.js unlimitedNote): "Unlimited (152 tags issued in 2026)".
 */
export function tagCountText(h) {
  const d = (h && h.details) || {};
  let v = d[`tagsAuthorized${h && h.year}`];
  if (isBlank(v)) v = h ? h.tags : null;
  if (isBlank(v)) v = d.tagsPrintedText;
  if (isBlank(v)) return null;
  const text = fmtInt(v) ?? String(v);
  if (/^unlimited$/i.test(String(v).trim()) && num(d.tagsIssued2026) !== null) {
    return `${text} (${fmtInt(d.tagsIssued2026)} ${isBlank(d.tagsIssued2026Label) ? 'tags issued' : d.tagsIssued2026Label})`;
  }
  return text;
}

/** Hunt list table rows linking to hunt pages. */
export function huntRowsTable(ctx, codes, { showSpecies = true } = {}) {
  const rows = codes.map((c) => ctx.huntByCode.get(String(c))).filter(Boolean);
  if (!rows.length) return '';
  return `<div class="table-scroll"><table class="table table-compact hunt-list"><thead><tr><th>Hunt</th><th>Name</th>${showSpecies ? '<th>Species</th>' : ''}<th>Weapon</th><th>Season</th><th>${esc(ctx.year || '')} tags</th></tr></thead><tbody>${rows
    .map(({ hunt: h, path }) => {
      return `<tr><td><a href="/${path}"><strong>${esc(h.huntCode)}</strong></a></td><td>${esc(h.name)}</td>${showSpecies ? `<td>${esc(h.species)}</td>` : ''}<td>${esc(weaponLabel(ctx, h))}</td><td>${esc(seasonText(h))}</td><td>${esc(shown(tagCountText(h)))}</td></tr>`;
    })
    .join('')}</tbody></table></div>`;
}

export const stateCtxs = () => LIVE_STATES.map((s) => stateCtx(s.slug));
