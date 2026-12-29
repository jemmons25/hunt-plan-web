// Draw deadlines across every state, built only from the agencies' own draw records.
//
//   /deadlines/              one calendar of every draw period, sale and deadline (draws.json of the 11 cross-state
//                            slugs, plus Oregon's dates from the OR HuntPlan app), sorted by date; filters by state,
//                            species and residency are a JS enhancement (public/js/deadlines.js), and the full list
//                            renders without JS. "Today" is marked in the browser only, so the HTML stays date-neutral.
//   /<slug>/draws/           every draw record of one state in full (dates, codes, choices, points, who can apply,
//                            blocks, if not drawn, group rules, fees, the ordered steps you need first, sources)
//   /deadlines/<slug>.ics    one all-day event per published date of that state (files(), written by build.mjs)
//   /deadlines/all.ics       the same for every state
//
// Rules: a date is only ever the record's own ISO `date` (or an ISO string the record gives for a period or code).
// Nothing is computed, estimated or filled: a field the agency did not publish shows the record's own reason/note,
// or "Not published by <agency>". `calendar_position` (where the app places a month-only date) is not a published
// date and never becomes an event. Draw records hold no paid fields (no odds, counts or history).
// Agency file names are linked through data/western/draw-sources.json (scripts/sync-draw-sources.mjs).

import { plainNote, sourceLabel } from './source-names.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE } from '../site.config.mjs';
import { esc, pageHead, crumbs } from './layout.mjs';
import { HUNTS_CSS, fmtDate } from './hunt-common.mjs';
import { westernState } from './western-data.mjs';
import { citedUrls } from './western-fields.mjs';
import { CROSS_STATE, codeSlug } from './western-slugs.mjs';
import { appData } from './guide-pages.mjs';
import { APPLY_LINKS } from './agency-links.mjs';
import { agencyName, agencyShortName } from './western-agency.mjs';
import { CHART_ASSETS, deadlineChart } from './chart-data.mjs';
import { chartCard } from '../public/js/charts.js';
import { VIEWS, cards, clockText, kindGroup, pick, speciesKeys, timeline } from '../public/js/deadlines-core.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DRAW_SOURCES = join(ROOT, 'data', 'western', 'draw-sources.json');
const CSS = `${HUNTS_CSS}\n<link rel="stylesheet" href="/deadlines.css">`;
// async: the cards and charts at the top get today's days left without waiting for the long list to arrive.
const JS = '<script type="module" async src="/js/deadlines.js"></script>';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const arr = (v) => (Array.isArray(v) ? v : []);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v == null || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);

// QA's banned-word scan (scripts/qa.mjs) is for our own placeholder text. Agency quotes are verbatim and may print
// "TBD" or "NA"; verbatim text is marked data-verbatim so the scan skips it.
const BANNED = /\b(TBD|TODO|FIXME|undefined|NaN|null)\b/;
const txt = (s) => {
  const t = plainNote(s); // our own notes may name a field or a saved file
  return BANNED.test(t) ? `<span data-verbatim>${esc(t)}</span>` : esc(t);
};
const quote = (s) => `<q data-verbatim>${esc(s)}</q>`;

// ---------------------------------------------------------------------------
// Data

let sourcesDoc;
const ownUrls = new Map();
/** { file: { url, title } } of a state's cited files; a page kept outside the source record has its address in the cite itself. */
export function sourceFiles(slug) {
  if (sourcesDoc === undefined) sourcesDoc = existsSync(DRAW_SOURCES) ? JSON.parse(readFileSync(DRAW_SOURCES, 'utf8')) : null;
  if (!ownUrls.has(slug)) ownUrls.set(slug, Object.fromEntries(Object.entries(citedUrls((westernState(slug) || {}).draws || [])).map(([f, x]) => [f, { url: x.url, title: null, published: null, retrieved_utc: x.read }])));
  return { ...ownUrls.get(slug), ...((sourcesDoc && sourcesDoc.states && sourcesDoc.states[slug] && sourcesDoc.states[slug].files) || {}) };
}

// Short agency names for the calendar's narrow cells (the draw pages use the full name from the manifest).
const AGENCY_SHORT = { AK: 'ADF&G', AZ: 'AZGFD', CA: 'CDFW', CO: 'CPW', ID: 'IDFG', MT: 'FWP', NM: 'NMDOW', NV: 'NDOW', UT: 'UDWR', WA: 'WDFW', WY: 'WGFD' };

const RES_LABEL = { R: 'Residents', NR: 'Nonresidents', both: 'Residents and nonresidents' };
export const resLabel = (r) => RES_LABEL[r] || r || '';

/** Dates in a draw record that are not a date for a hunter: the day a price was read, and season tables (hunts have them). */
export const NOT_EVENTS = /date_read$|^season_\d+_statewide\.|\.worked_out\./;

/** Labels for the record's date fields, in calendar order. */
export const DATE_FIELDS = [
  ['apply_open', 'Applications open'],
  ['apply_close', 'Application deadline'],
  ['modify_withdraw_by', 'Change or withdraw by'],
  ['results', 'Results'],
  ['buy_by', 'Buy or pay by'],
  ['surrender_by', 'Surrender deadline'],
  ['licenses_by', 'Licenses issued'],
];
const DATE_LABEL = Object.fromEntries(DATE_FIELDS);
const EXTRA_DATE_LABEL = { first_come: 'First-come sale opens', deadline: 'Deadline' };

/** Every state with a draws.json in the cache: [{ slug, st, name, agency, generated, draws }]. */
export function drawStates() {
  const out = [];
  for (const e of CROSS_STATE) {
    const s = westernState(e.slug);
    if (!s) continue;
    out.push({
      slug: e.slug,
      st: e.st.toUpperCase(),
      name: e.name,
      agency: agencyName(e.slug, s.manifest && s.manifest.agency) || `${e.name} wildlife agency`,
      agencyShort: agencyShortName(e.slug, AGENCY_SHORT[e.st.toUpperCase()] || (s.manifest && s.manifest.agency)) || `${e.name} wildlife agency`,
      generated: (s.manifest && s.manifest.generated) || null,
      draws: arr(s.draws),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Anchor id of a draw on /<slug>/draws/. Unique per state (index suffix on a repeated draw_id). */
export function drawAnchors(draws) {
  const seen = new Map();
  return draws.map((d, i) => {
    const base = `d-${codeSlug(d.draw_id || `draw-${i + 1}`) || `draw-${i + 1}`}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}

/** The cites ({ file, page, quote }) the record gives for one field. */
function citesFor(rec, key) {
  const pools = [rec.sources, rec.source].filter(isObj);
  const keys = [key, key.replace(/_(open|close)$/, ''), key.replace(/^apply_/, ''), `last_published.${key}`];
  for (const p of pools)
    for (const k of keys) {
      const v = p[k];
      if (v) return Array.isArray(v) ? v.filter(isObj) : isObj(v) ? [v] : [];
    }
  return [];
}
const firstCite = (rec) => {
  for (const p of [rec.sources, rec.source].filter(isObj))
    for (const v of Object.values(p)) {
      const c = Array.isArray(v) ? v.find((x) => isObj(x) && x.file) : isObj(v) && v.file ? v : null;
      if (c) return c;
    }
  return null;
};

/**
 * Every published date of one draw record: [{ path, field, label, date, time, time_zone, printed, notes[], cites[],
 * lastPublished }]. Walks the whole record, so a date anywhere (periods, codes, more dates, last published) is found.
 */
export function drawDates(rec) {
  const out = [];
  const walk = (v, path, ctx) => {
    if (v == null) return;
    if (typeof v === 'string') {
      const leaf = path[path.length - 1];
      if (ISO.test(v) && leaf !== 'date') push({ date: v }, path, ctx);
      return;
    }
    if (typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, [...path, i], ctx));
    if (path.includes('calendar_position') || path.includes('sources') || path.includes('source')) return;
    if (typeof v.date === 'string' && ISO.test(v.date)) push(v, path, ctx);
    const next = { ...ctx };
    if (typeof path[path.length - 1] === 'number') {
      if (typeof v.name === 'string' && v.name) next.part = v.name;
      if (v.application_code) next.part = `Code ${v.application_code}`;
      if (typeof v.label === 'string' && v.label) next.partNote = v.label;
    }
    for (const [k, x] of Object.entries(v)) {
      if (k === 'date') continue;
      const c = k === 'last_published' && isObj(x) ? { ...next, lp: { label: x.label || null, year: x.season_year ?? x.year ?? null } } : next;
      walk(x, [...path, k], c);
    }
  };
  const push = (v, path, ctx) => {
    const named = path.filter((p) => typeof p === 'string');
    const leaf = named[named.length - 1];
    const top = named[0];
    const lp = named.includes('last_published');
    const fieldKey = DATE_LABEL[leaf] || EXTRA_DATE_LABEL[leaf] ? leaf : DATE_LABEL[top] ? top : leaf;
    let label = DATE_LABEL[fieldKey] || EXTRA_DATE_LABEL[fieldKey] || humanize(fieldKey);
    if (top === 'more_dates') label = 'More dates';
    if (ctx.part && (top === 'periods' || top === 'codes')) label = `${ctx.part}: ${label.toLowerCase()}`;
    const printed = v.as_printed ?? v.text ?? null;
    const notes = [ctx.partNote, v.note, v.year_basis, v.year_note, v.reason, v.status && v.status !== 'published' ? v.status : null, v.time_printed ? `Time as printed: ${v.time_printed}` : null].filter((x) => typeof x === 'string' && x).map(plainNote);
    let cites = arr(v.source).length ? arr(v.source) : isObj(v.source) ? [v.source] : [];
    if (!cites.length) cites = citesFor(rec, fieldKey);
    if (!cites.length && top !== fieldKey) cites = citesFor(rec, top);
    const lpInfo = lp ? { label: (ctx.lp && ctx.lp.label) || null, year: ctx.lp ? ctx.lp.year : null } : null;
    out.push({ path: path.join('.'), field: fieldKey, label, date: v.date, time: v.time || null, time_zone: v.time_zone || null, printed, notes, cites, lastPublished: lpInfo });
  };
  walk(rec, [], {});
  return out.filter((d) => !NOT_EVENTS.test(d.path));
}

/**
 * The windows the cards and the timeline draw (public/js/deadlines-core.js): one per draw with an own opening, closing
 * or results date on or after `from`. A past season's "last published" date is never in here.
 */
export function windows(st, from = '') {
  const anchors = drawAnchors(st.draws);
  return st.draws
    .map((rec, i) => {
      const own = drawDates(rec).filter((d) => !d.lastPublished);
      const at = (k) => own.find((d) => d.path === k && !has(d, WORKED_OUT));
      const c = at('apply_close');
      return {
        s: st.slug,
        n: st.name,
        t: rec.name || rec.draw_id,
        k: rec.kind || 'draw',
        r: resLabel(rec.residency),
        rc: rec.residency || '',
        sp: speciesKeys(arr(rec.species)),
        o: at('apply_open')?.date,
        c: c?.date,
        ct: (c && clockText(c.time, c.time_zone)) || undefined,
        x: at('results')?.date,
        b: at('buy_by')?.date,
        y: [at('apply_open'), c].some((d) => has(d, YEARLY)) || undefined,
        xt: has(at('results'), TENTATIVE) || undefined,
        a: anchors[i],
      };
    })
    .filter((w) => [w.o, w.c, w.x].some((d) => d && d >= from));
}

/**
 * Oregon's two controlled-hunt drawings, from ODFW's own table in its yearly booklet (data/regulations/oregon.json,
 * "CONTROLLED HUNT APPLICATION DEADLINE"): "Spring Black Bear | Feb. 10", "Results Available | Feb. 20". The table prints
 * the month and day; the year is the booklet's.
 */
export function oregonWindows(from = '', records = readRegs()) {
  const rec = records.find((r) => /^CONTROLLED HUNT APPLICATION DEADLINE$/i.test(r.section || ''));
  if (!rec) return [];
  const iso = (t) => { const m = /^([A-Z][a-z]{2})[a-z]*\.? (\d{1,2})$/.exec(t.trim()); const k = m ? 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[1]) / 3 : -1; return Number.isInteger(k) && k >= 0 ? `${rec.year}-${String(k + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null; };
  const rows = rec.text.split('\n').map((l) => l.split('|')).filter((p) => p.length === 2 && iso(p[1])).map(([a, b]) => [a.trim(), iso(b)]);
  const out = [];
  for (const [name, date] of rows) {
    if (/^results/i.test(name)) { if (out.length) out[out.length - 1].x = date; continue; }
    const bear = /bear/i.test(name);
    out.push({ s: 'oregon', n: 'Oregon', t: `${rec.year} ${bear ? 'spring black bear' : 'big game'} controlled hunts`, k: 'draw', r: 'Residents and nonresidents', rc: 'both', sp: speciesKeys(bear ? ['bear'] : ['deer', 'elk', 'pronghorn', 'bighorn sheep', 'mountain goat']), c: date, a: 'apply', h: '/oregon/guide/draw-rules/' });
  }
  return out.filter((w) => [w.c, w.x].some((d) => d && d >= from));
}
/** Where ODFW prints them: { url, booklet, page, line }, or null. */
export const oregonDeadlineSource = (records = readRegs()) => (records.find((r) => /^CONTROLLED HUNT APPLICATION DEADLINE$/i.test(r.section || '')) || {}).source || null;
/** The same days as calendar-file events. */
export function oregonEvents() {
  const src = oregonDeadlineSource();
  if (!src) return [];
  return oregonWindows().flatMap((w) => [['deadline', 'Application deadline', w.c], ['results', 'Results', w.x]].filter((x) => x[2]).map(([k, label, date]) => ({
    uid: `oregon-${codeSlug(w.t)}-${k}-${date}@huntplan`, date, summary: `Oregon: ${label.toLowerCase()}, ${w.t}`, url: `${SITE.url}${w.h}`,
    description: [`${label}: ${fmtDay(date)}`, w.t, `Note: ${src.booklet} prints the month and day.`, `Source: ${src.url}`, `Details: ${SITE.url}${w.h}`, 'Check the agency before you apply.'].join('\n'),
  })));
}
function readRegs() {
  const f = new URL('../data/regulations/oregon.json', import.meta.url);
  if (!existsSync(f)) return [];
  const d = JSON.parse(readFileSync(f, 'utf8'));
  return Array.isArray(d) ? d : d.records || [];
}

/** The day the newest agency records were read (ISO): what the static page counts from, so it holds no "today". */
export const readOn = (states) => (states.map((s) => s.generated).filter(Boolean).sort().pop() || '').slice(0, 10);

/** Cards ("closing next" and the other views) and the window timeline. The browser redraws both from data-w. */
function atAGlance(wins, from, { base = '', where = '', agency = '' } = {}) {
  if (!from) return '';
  if (!wins.length) return `<h2 class="h-sub" id="next">What closes next${where}</h2>\n<p class="dl-empty dl-now">The ${esc(agency)} records read on ${esc(fmtDay(from))} give no later opening, closing or results date. The draws and their earlier dates are listed below.</p>`;
  const tl = timeline(wins, { from, base });
  return `<div class="dl-glance" id="dl-glance" data-base="${esc(base)}" data-w="${esc(JSON.stringify(wins))}">
  <div class="dl-now">
  <h2 class="h-sub" id="next">What closes next${where}</h2>
  <div class="dl-views" role="group" aria-label="What the cards show">${VIEWS.map(([k, label], i) => `<button type="button" data-view="${k}" aria-pressed="${i === 0}">${label} <span class="dl-n"></span></button>`).join('')}</div>
  <p class="dl-asof" id="dl-asof">Dates as read from the agencies on ${esc(fmtDay(from))}.</p>
  <div id="dl-cards" aria-live="polite">${cards('closing', pick('closing', wins, () => from), { base })}</div>
  </div>
  ${chartCard({
    id: 'dl-timeline',
    title: 'When you can apply',
    sub: 'Each bar runs from the day applications open to the deadline',
    cls: tl.rows > 14 ? 'dl-timeline' : 'dl-timeline is-all',
    body: `<ul class="dl-key"><li class="dl-k-open"><i class="k-open"></i>Open now</li><li><i class="k-bar"></i>Application window</li><li><i class="k-end"></i>Deadline, no opening date printed</li><li><i class="k-res"></i>Results</li><li class="dl-k-open"><i class="k-now"></i>Today</li></ul><div id="dl-tl">${tl.html}</div><button type="button" class="btn btn-sm btn-ghost btn-ghost-dark dl-all" id="dl-tl-all" aria-expanded="false" aria-controls="dl-tl">Show all <span>${tl.rows}</span> windows</button>`,
    note: 'Drawings, point purchases and raffles. Tags sold without a drawing are in the list below.',
  })}
</div>`;
}

// Notes in a record that change what a date means: our own reading of a weekday rule (never drawn as a published
// date), a standing date the agency prints with no year, and a results date the agency calls tentative.
const WORKED_OUT = /worked out by HuntPlan/i;
const YEARLY = /without a year|no year|year rule/i;
const TENTATIVE = /tentative/i;
const has = (d, re) => !!d && d.notes.some((n) => re.test(n));

const KEY_ORDER = ['apply_close', 'apply_open', 'results', 'buy_by', 'modify_withdraw_by', 'surrender_by', 'licenses_by'];
/**
 * The date a draw sorts by: its own deadline first, then its other own dates. A record whose only dates are the
 * previous season's ("last published") has no date of its own yet and sorts with the undated draws.
 */
export function sortDate(rec, dates = drawDates(rec)) {
  const d = mainDate(dates);
  return d ? d.date : null;
}
/** The date object behind sortDate. */
function mainDate(dates) {
  const own = dates.filter((d) => !d.lastPublished);
  for (const k of KEY_ORDER) {
    const d = own.find((x) => x.path === k);
    if (d) return d;
  }
  return [...own].sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

/** Oregon's dates as the OR HuntPlan app prints them (no year printed, so no calendar date and no ICS event). */
export function oregonRows() {
  const d = appData('oregon');
  if (!d) return [];
  const steps = arr(d.guide && d.guide.DRAW_STEPS);
  const text = (d.text && d.text.TEXT) || {};
  const links = (d.text && d.text.TOOL_LINKS) || {};
  const rows = [];
  const step = steps.find((s) => s.icon === 'ic_calendar' && s.text);
  if (step)
    rows.push({
      title: step.title,
      text: step.text,
      what: 'Big game controlled hunts',
      kind: 'draw',
      where: 'OR HuntPlan Guide, draw steps',
      url: links.controlledApps || links.regulations || null,
      urlLabel: 'ODFW controlled hunt applications (official link in OR HuntPlan)',
    });
  if (typeof text.leftoverTags === 'string')
    rows.push({
      title: 'Leftover controlled tags',
      text: text.leftoverTags,
      what: 'Leftover controlled tags',
      kind: 'leftover sale',
      where: 'OR HuntPlan text, leftover tags',
      url: links.odfwApply || links.controlledApps || null,
      urlLabel: 'ODFW licensing and applications (official link in OR HuntPlan)',
    });
  return rows;
}

// ---------------------------------------------------------------------------
// Rendering helpers

const KEY_LABEL = {
  draw_id: 'Draw ID',
  draw_id_note: 'Draw ID note',
  kind: 'Kind',
  kind_note: 'Kind note',
  status: 'Status',
  status_basis: 'Status basis',
  rules_as_of: 'Rules as of',
  species: 'Species',
  residency: 'Who it’s for',
  season_year: 'Season year',
  year: 'Data year',
  what_you_apply_for: 'What you apply for',
  code_format: 'Code format',
  takes_codes: 'Takes hunt codes',
  codes: 'Codes',
  choices: 'Choices',
  points: 'Points',
  points_by_step: 'Points by step',
  points_by_step_source: 'Points by step: source',
  points_step: 'Points step',
  points_step_none_reason: 'Points step: why none',
  points_system: 'Point system',
  who_can_apply: 'Who can apply',
  blocks: 'Blocks',
  if_not_drawn: 'If not drawn',
  next_draw_ids: 'Next draws',
  group_rules: 'Group rules',
  fees: 'Fees',
  fees_null_reason: 'Fees: why none',
  fees_note: 'Fees note',
  refund_rules: 'Refund rules',
  landowners_only: 'Landowners only',
  last_published: 'Last published',
  hunts_not_listed_reason: 'Why hunts are not listed',
  hunts_referencing: 'Hunts that use this draw',
  hunts_linked: 'Hunts that use this draw',
  hunts_using_this_draw: 'Hunts that use this draw',
  notes: 'Notes',
  requires_note: 'Steps note',
  not_required: 'Not required',
  modify_withdraw_by: 'Change or withdraw by',
  more_dates: 'More dates',
  calendar_position: 'Calendar position (app)',
  as_printed: 'As printed',
  if_not_met: 'If you don’t',
  if_not_met_source: 'If you don’t: source',
  time_zone: 'Time zone',
  nonresident_rules: 'Nonresident rules',
  nonresident_limits: 'Nonresident limits',
  nonresident_allocation: 'Nonresident allocation',
  alternative_to_online: 'Other ways to apply',
  plain_words_label: 'In plain words',
  plain_words_note: 'In plain words',
  ...Object.fromEntries(DATE_FIELDS),
};
export const humanize = (k) =>
  KEY_LABEL[k] ||
  String(k)
    .replace(/[_.]/g, ' ')
    .replace(/\bnr\b/gi, 'nonresident')
    .replace(/^\w/, (c) => c.toUpperCase());

const fmtDay = (iso) => fmtDate(iso) || iso;

/** One cite: linked file title, page, verbatim quote. */
function cite(c, ctx) {
  if (!isObj(c)) return txt(String(c));
  const f = c.file ? ctx.files[c.file] : null;
  const name = (f && f.title) || (c.file ? sourceLabel(c.file) : 'Source');
  const link = f && f.url ? `<a href="${esc(f.url)}" rel="noopener">${esc(name)}</a>` : esc(name);
  const page = c.page != null && c.page !== '' ? `, p. ${esc(c.page)}` : '';
  const q = c.quote || c.line;
  const extra = c.line && c.quote && c.line !== c.quote ? ` <span class="small">Line: ${quote(c.line)}</span>` : '';
  const rest = Object.entries(c)
    .filter(([k, v]) => !['file', 'page', 'quote', 'line', 'extractor'].includes(k) && !blank(v))
    .map(([k, v]) => `<span class="small">${esc(humanize(k))}: ${value(v, ctx)}</span>`)
    .join(' ');
  return `<span class="dl-cite">${link}${page}${q ? `: ${quote(q)}` : ''}${extra}${rest ? ` ${rest}` : ''}</span>`;
}
const isCite = (v) => isObj(v) && typeof v.file === 'string' && ('quote' in v || 'page' in v || 'line' in v);
const isDateObj = (v) => isObj(v) && 'date' in v && ('as_printed' in v || 'text' in v || 'time' in v || 'reason' in v || 'basis' in v);

/** A date value (date object, string or null) as HTML. */
export function dateHtml(v, ctx, { compact = false } = {}) {
  if (v == null) return `<span class="dl-none">Not published by ${esc(ctx.agency)}</span>`;
  if (typeof v === 'string') return ISO.test(v) ? `<time datetime="${v}">${esc(fmtDay(v))}</time>` : txt(v);
  if (!isObj(v)) return txt(String(v));
  const parts = [];
  if (typeof v.date === 'string' && ISO.test(v.date)) {
    const at = [v.time, v.time_zone].filter(Boolean).join(' ');
    parts.push(`<strong><time datetime="${v.date}">${esc(fmtDay(v.date))}</time></strong>${at ? ` <span class="dl-time">${txt(at)}</span>` : ''}`);
  } else if (v.date) parts.push(txt(v.date));
  const printed = v.as_printed ?? v.text;
  if (printed) parts.push(`<span class="small">${compact ? '' : 'As printed: '}${quote(printed)}</span>`);
  for (const k of ['status', 'note', 'reason', 'year_basis', 'year_note', 'basis', 'time_printed']) {
    if (k === 'basis' && v[k] === 'printed') continue; // our own mark, not the agency's words
    if (typeof v[k] === 'string' && v[k] && !(k === 'status' && v[k] === 'published')) parts.push(`<span class="small">${k === 'status' ? 'Status: ' : ''}${txt(v[k])}</span>`);
  }
  if (!v.date && !printed && !parts.length) parts.push(`<span class="dl-none">Not published by ${esc(ctx.agency)}</span>`);
  if (isObj(v.last_published)) parts.push(`<span class="small">Last published${v.last_published.label ? ` (${txt(v.last_published.label)})` : ''}: ${dateHtml(v.last_published, ctx, { compact: true })}</span>`);
  if (!compact) {
    const src = arr(v.source).length ? arr(v.source) : isObj(v.source) ? [v.source] : [];
    if (src.length) parts.push(`<span class="small">Source: ${src.map((c) => cite(c, ctx)).join('; ')}</span>`);
    if (v.time_source) parts.push(`<span class="small">Time source: ${value(v.time_source, ctx)}</span>`);
    if (Array.isArray(v.more_dates)) parts.push(value(v.more_dates, ctx));
  }
  return parts.join('<br>');
}

/** A name for a scrollable table that is unique on its page (screen readers list these regions by name). */
function tableLabel(ctx) {
  const base = ctx.label || 'Draw details';
  const seen = ctx.seen || (ctx.seen = new Map());
  const n = (seen.get(base) || 0) + 1;
  seen.set(base, n);
  return n === 1 ? base : `${base} (${n})`;
}

/** Any record value as HTML: strings, lists, tables of like objects, nested facts, cites, dates. */
export function value(v, ctx, depth = 0) {
  if (v == null || v === '') return `<span class="dl-none">Not published by ${esc(ctx.agency)}</span>`;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return esc(String(v));
  if (typeof v === 'string') return ISO.test(v) ? `<time datetime="${v}">${esc(fmtDay(v))}</time>` : txt(v);
  if (Array.isArray(v)) {
    if (!v.length) return '<span class="dl-none">None listed</span>';
    if (v.every((x) => typeof x !== 'object' || x === null)) return `<ul class="dl-list">${v.map((x) => `<li>${value(x, ctx, depth + 1)}</li>`).join('')}</ul>`;
    if (v.every(isCite)) return `<ul class="dl-list">${v.map((x) => `<li>${cite(x, ctx)}</li>`).join('')}</ul>`;
    if (v.every(isDateObj)) return `<ul class="dl-list">${v.map((x) => `<li>${dateHtml(x, ctx)}</li>`).join('')}</ul>`;
    if (v.every(isObj) && v.length > 1 && depth < 2) {
      const keys = [...new Set(v.flatMap((x) => Object.keys(x)))];
      const cols = keys.filter((k) => !['source', 'sources', 'file', 'page'].includes(k));
      const src = keys.some((k) => ['source', 'sources', 'file'].includes(k));
      if (cols.length && cols.length <= 7)
        return `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(tableLabel(ctx))}"><table class="table table-compact dl-sub"><thead><tr>${cols.map((k) => `<th scope="col">${esc(humanize(k))}</th>`).join('')}${src ? '<th scope="col">Source</th>' : ''}</tr></thead><tbody>${v
          .map(
            (x) =>
              `<tr>${cols.map((k) => `<td>${k in x ? (Array.isArray(x[k]) && x[k].every((c) => typeof c === 'string') && k === 'row' ? txt(x[k].join(' | ')) : value(x[k], ctx, depth + 1)) : ''}</td>`).join('')}${
                src ? `<td>${[x.source, x.sources].flatMap((s) => (Array.isArray(s) ? s : s ? [s] : [])).map((c) => cite(c, ctx)).join('<br>')}${x.file ? cite({ file: x.file, page: x.page }, ctx) : ''}</td>` : ''
              }</tr>`
          )
          .join('')}</tbody></table></div>`;
    }
    return `<ul class="dl-list">${v.map((x) => `<li>${value(x, ctx, depth + 1)}</li>`).join('')}</ul>`;
  }
  if (isCite(v)) return cite(v, ctx);
  if (isDateObj(v)) return dateHtml(v, ctx);
  if (isObj(v)) {
    const rows = Object.entries(v).filter(([, x]) => !blank(x) || x === false);
    if (!rows.length) return '<span class="dl-none">None listed</span>';
    return `<dl class="dl-kv">${rows
      .map(([k, x]) => `<div><dt>${esc(humanize(k))}</dt><dd>${k === 'row' && Array.isArray(x) ? txt(x.join(' | ')) : k === 'source' || k === 'sources' || k === 'quotes' ? (Array.isArray(x) ? x : [x]).map((c) => cite(c, ctx)).join('<br>') : value(x, ctx, depth + 1)}</dd></div>`)
      .join('')}</dl>`;
  }
  return txt(String(v));
}

/** Fees in the agency's words, short: for the calendar. */
export function feeSummary(rec, agency, max = 6) {
  const f = rec.fees;
  const items = [];
  const amt = (x) => [x.amount, x.resident != null ? `resident ${x.resident}` : null, x.nonresident != null ? `nonresident ${x.nonresident}` : null].filter((y) => y != null && y !== '').join(', ');
  if (typeof f === 'string' && f) items.push(f);
  else if (Array.isArray(f))
    for (const x of f) {
      if (typeof x === 'string') items.push(x);
      else if (isObj(x)) {
        const a = amt(x) || x.as_printed || '';
        const r = x.residency && RES_LABEL[x.residency] && x.amount ? ` (${RES_LABEL[x.residency].toLowerCase()})` : '';
        items.push(`${x.item ? `${x.item}: ` : ''}${a}${r}`.trim());
      }
    }
  else if (isObj(f)) {
    if (typeof f.note === 'string' && f.note) items.push(f.note);
    for (const [k, x] of Object.entries(f)) {
      if (k === 'note' || blank(x)) continue;
      if (typeof x === 'string') items.push(`${humanize(k)}: ${x}`);
      else if (isObj(x) && (x.resident != null || x.nonresident != null || x.amount != null)) items.push(`${humanize(k)}: ${amt(x)}`);
      else if (Array.isArray(x)) for (const y of x) if (isObj(y) && Array.isArray(y.row)) items.push(y.row.join(' | '));
    }
  }
  const clean = items.filter(Boolean);
  if (!clean.length) return { items: [], more: 0, none: rec.fees_null_reason || rec.fees_note || `Not published by ${agency}` };
  return { items: clean.slice(0, max), more: Math.max(0, clean.length - max), none: null };
}

// ---------------------------------------------------------------------------
// /deadlines/

// Date fields that have their own column on /deadlines/ (modify_withdraw_by sits under Apply closes).
const CALENDAR_COLUMNS = ['apply_open', 'apply_close', 'results', 'buy_by', 'modify_withdraw_by'];

// The browser folds a long cell to four lines until the reader opens the line; a date we worked out is never folded.
const clamp = (html) => `<div${WORKED_OUT.test(html) ? '' : ' class="dl-c"'}>${html}</div>`;

function calendarRow(st, rec, anchor, ctx) {
  const dates = drawDates(rec);
  const main = mainDate(dates);
  const sd = main && main.date;
  const own = dates.filter((d) => !d.lastPublished);
  const close = own.find((d) => d.path === 'apply_close');
  const open = own.find((d) => d.path === 'apply_open');
  // The last day this line still has something ahead (its deadline, results or pay-by day): the browser folds away older lines.
  const last = own.map((d) => d.date).sort().pop();
  const species = arr(rec.species);
  const fee = feeSummary(rec, st.agencyShort);
  const cell = (k) => {
    const v = rec[k];
    let html = dateHtml(v, ctx, { compact: true });
    const lp = isObj(rec.last_published) ? rec.last_published[k] : null;
    if ((v == null || (isObj(v) && !v.date)) && lp != null) html += `<br><span class="small">Last published${rec.last_published.season_year || rec.last_published.year ? ` (${esc(rec.last_published.season_year || rec.last_published.year)})` : ''}: ${dateHtml(lp, ctx, { compact: true })}</span>`;
    return clamp(html);
  };
  const extra = dates.filter((d) => !['apply_open', 'apply_close', 'results', 'buy_by', 'modify_withdraw_by'].includes(d.path) && !d.path.startsWith('last_published') && !/^(apply_open|apply_close|results|buy_by)\.last_published/.test(d.path));
  // Date fields with no column and no date, but with the agency's own words (CPW's "licenses issued" note): shown as
  // printed, the way /<slug>/draws/ shows them.
  const undatedExtra = DATE_FIELDS.filter(([k]) => !CALENDAR_COLUMNS.includes(k) && isObj(rec[k]) && !(typeof rec[k].date === 'string' && ISO.test(rec[k].date)) && !blank(rec[k].as_printed ?? rec[k].text ?? rec[k].note ?? rec[k].reason));
  const srcUrls = [];
  for (const d of dates) for (const c of d.cites) if (c.file && ctx.files[c.file] && !srcUrls.some((u) => u.url === ctx.files[c.file].url)) srcUrls.push({ url: ctx.files[c.file].url, title: ctx.files[c.file].title || sourceLabel(c.file) });
  if (!srcUrls.length) {
    const c = firstCite(rec);
    if (c && ctx.files[c.file]) srcUrls.push({ url: ctx.files[c.file].url, title: ctx.files[c.file].title || sourceLabel(c.file) });
  }
  return {
    sort: sd,
    html: `<tr class="dl-row" data-state="${esc(st.slug)}" data-species="${esc(speciesKeys(species).join('|'))}" data-res="${esc(rec.residency || '')}"${sd ? ` data-date="${sd}" data-last="${last}"` : ''}${open ? ` data-open="${open.date}"` : ''}${close ? ` data-close="${close.date}"` : ''} data-type="${kindGroup(rec.kind || 'draw')}">
<td class="dl-when">${sd ? `<time datetime="${sd}">${esc(fmtDay(sd))}</time><span class="dl-what">${esc(main.label)}${has(main, WORKED_OUT) ? ', worked out by HuntPlan from the agency’s rule' : ''}</span>` : '<span class="dl-none">No date</span>'}</td>
<td><a href="/${st.slug}/draws/">${esc(st.name)}</a></td>
<td><a href="/${st.slug}/draws/#${anchor}"><strong>${txt(rec.name || rec.draw_id)}</strong></a><br><span class="chip chip-sm">${esc(rec.kind || 'draw')}</span> <span class="small">${esc(resLabel(rec.residency))}${species.length ? ` · ${esc(species.join(', '))}` : ''}</span>${rec.what_you_apply_for ? `<div class="small dl-c">${txt(rec.what_you_apply_for)}</div>` : ''}</td>
<td class="dl-x" data-label="Apply opens">${cell('apply_open')}</td>
<td class="dl-x" data-label="Apply closes">${cell('apply_close')}${rec.modify_withdraw_by ? `<div class="small dl-c">Change or withdraw by: ${dateHtml(rec.modify_withdraw_by, ctx, { compact: true })}</div>` : ''}</td>
<td class="dl-x" data-label="Results">${cell('results')}</td>
<td class="dl-x" data-label="Buy by">${cell('buy_by')}${extra.length ? `<br>${extra.map((d) => `<span class="small">${esc(d.label)}: <time datetime="${d.date}">${esc(fmtDay(d.date))}</time>${d.time || d.time_zone ? ` ${txt([d.time, d.time_zone].filter(Boolean).join(' '))}` : ''}</span>`).join('<br>')}` : ''}${undatedExtra.length ? `<br>${undatedExtra.map(([k, label]) => `<span class="small">${esc(label)}: ${dateHtml(rec[k], ctx, { compact: true })}</span>`).join('<br>')}` : ''}</td>
<td class="small dl-x" data-label="Fees">${fee.none ? clamp(txt(fee.none)) : `${clamp(fee.items.map(txt).join('<br>'))}${fee.more ? `<a href="/${st.slug}/draws/#${anchor}">and ${fee.more} more</a>` : ''}`}</td>
<td class="small dl-x" data-label="Sources">${srcUrls.slice(0, 3).map((u) => `<a href="${esc(u.url)}" rel="noopener">${esc(u.title)}</a>`).join('<br>') || `<span class="dl-none">No source link</span>`}<br><a href="/${st.slug}/draws/#${anchor}">Full draw details</a></td>
</tr>`,
  };
}

function oregonCalendarRow(r) {
  return `<tr class="dl-row" data-state="oregon" data-species="" data-res="both" data-type="${r.kind === 'draw' ? 'draw' : 'sale'}">
<td class="dl-when"><span class="dl-none">No year printed</span></td>
<td><a href="/oregon/">Oregon</a></td>
<td><strong>${esc(r.title)}</strong><br><span class="chip chip-sm">${esc(r.kind)}</span> <span class="small">${esc(r.what)}</span></td>
<td colspan="4"><span class="small">As printed in OR HuntPlan: ${quote(r.text)}</span><br><span class="small">The app prints no year, so this line has no calendar date and no calendar download.</span></td>
<td class="small dl-x" data-label="Fees"><a href="/oregon/guide/draw-rules/">Fees in the Oregon guide</a></td>
<td class="small dl-x" data-label="Sources">${r.url ? `<a href="${esc(r.url)}" rel="noopener">${esc(r.urlLabel)}</a><br>` : ''}<a href="/oregon/guide/draw-rules/">Oregon draw rules</a><br><span class="small">From: ${esc(r.where)}</span></td>
</tr>`;
}

const TABLE_HEAD = `<colgroup><col class="dl-c-date"><col class="dl-c-state"><col class="dl-c-draw"><col class="dl-c-d"><col class="dl-c-d"><col class="dl-c-d"><col class="dl-c-d"><col class="dl-c-fee"><col class="dl-c-src"></colgroup><thead><tr><th scope="col">Date</th><th scope="col">State</th><th scope="col">Draw or sale</th><th scope="col">Apply opens</th><th scope="col">Apply closes</th><th scope="col">Results</th><th scope="col">Buy by</th><th scope="col">Fees</th><th scope="col">Sources</th></tr></thead>`;
/** Every draw's own application deadline (ISO), one per draw; a past season's "last published" date is left out. */
export function applyDeadlines(states = drawStates()) {
  return states.flatMap((st) => st.draws.filter((rec) => kindGroup(rec.kind) === 'draw').map((rec) => drawDates(rec).find((d) => d.path === 'apply_close' && !d.lastPublished)).filter(Boolean).map((d) => d.date));
}

const monthLabel = (iso) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function calendarPage(states, orRows) {
  const dated = [];
  const undated = [];
  const speciesSet = new Map();
  let total = 0;
  for (const st of states) {
    const ctx = { agency: st.agencyShort, files: sourceFiles(st.slug), slug: st.slug, seen: new Map() };
    const anchors = drawAnchors(st.draws);
    st.draws.forEach((rec, i) => {
      total++;
      for (const s of speciesKeys(arr(rec.species))) if (s !== 'all') speciesSet.set(s, s);
      const row = calendarRow(st, rec, anchors[i], ctx);
      (row.sort ? dated : undated).push({ ...row, name: st.name, i });
    });
  }
  dated.sort((a, b) => a.sort.localeCompare(b.sort) || a.name.localeCompare(b.name) || a.i - b.i);
  let month = '';
  const datedHtml = dated
    .map((r) => {
      const m = r.sort.slice(0, 7);
      const head = m !== month ? `<tr class="dl-month" id="m-${m}" data-month="${m}"><th scope="rowgroup" colspan="9">${esc(monthLabel(r.sort))}</th></tr>` : '';
      month = m;
      return head + r.html;
    })
    .join('\n');
  const undatedHtml = undated.map((r) => r.html).join('\n') + orRows.map(oregonCalendarRow).join('\n');
  const stateOpts = [...states.map((s) => [s.slug, s.name]), ...(orRows.length ? [['oregon', 'Oregon']] : [])].sort((a, b) => a[1].localeCompare(b[1]));
  const speciesOpts = [...speciesSet.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const icsLinks = [...states, ...(oregonEvents().length ? [{ slug: 'oregon', name: 'Oregon' }] : [])].sort((a, b) => a.name.localeCompare(b.name)).map((s) => `<li><a href="/deadlines/${s.slug}.ics" download>${esc(s.name)}<span class="visually-hidden"> (.ics)</span></a></li>`).join('');
  const from = readOn(states);
  const wins = [...states.flatMap((s) => windows(s, from)), ...oregonWindows(from)];
  const closes = applyDeadlines(states);
  const body = `${crumbs([['/', 'Home'], ['/deadlines/', 'Draw deadlines']])}
${pageHead('Deadlines', 'Draw deadlines in every state', `See what is open, what closes next and how long you have. ${total.toLocaleString('en-US')} draws and sales from ${states.length + (orRows.length ? 1 : 0)} states, with dates and times exactly as each agency prints them. A date the agency hasn’t published is never guessed.`)}
<section class="section section-tight"><div class="wrap">
  <form class="dl-filters" id="dl-filters" aria-label="Filter the deadlines">
    <label>State<select name="state"><option value="">All states</option>${stateOpts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></label>
    <label>Species<select name="species"><option value="">All species</option>${speciesOpts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></label>
    <label>Residency<select name="res"><option value="">Everyone</option><option value="R">Residents</option><option value="NR">Nonresidents</option></select></label>
    <label>Type<select name="type"><option value="">Draws and sales</option><option value="draw">Draws, points and raffles</option><option value="sale">Sold without a draw</option></select></label>
  </form>
  ${CHART_ASSETS}
  ${atAGlance(wins, from, { base: '/*/draws/' })}
  ${JS}
  <div class="dl-pair">
  ${deadlineChart(closes, { id: 'dl-months', base: '', ...(from ? { now: new Date(`${from}T00:00:00Z`) } : {}) })}
  <div class="info-card dl-cal"><h3>Put the dates in your calendar</h3>
  <p>One all-day event for each published date, with the agency source in every event.</p>
  <p>${states.length ? '<a class="btn btn-sm btn-accent" href="/deadlines/all.ics" download>All states (.ics)</a>' : ''}</p>
  <p><a class="btn btn-sm btn-ghost btn-ghost-dark" href="/calendar/">See these dates on a calendar</a></p>
  <ul class="link-list dl-ics">${icsLinks}</ul></div>
  </div>
  <h2 class="h-sub" id="dated">Every published date, in order</h2>
  <p>Sorted by each draw’s application deadline, or its first published date when there is no deadline. Each line links to the agency page or booklet it came from. Check the agency before you apply.</p>
  <div class="dl-bar"><p class="dl-count" id="dl-count" aria-live="polite"></p><button type="button" class="btn btn-sm btn-ghost btn-ghost-dark" id="dl-earlier" aria-expanded="false" aria-controls="dl-dated" hidden></button></div>
  <div class="table-scroll" tabindex="0" role="region" aria-label="Dated deadlines"><table class="table table-compact table-stack dl-table" id="dl-dated">${TABLE_HEAD}<tbody>
${datedHtml}
</tbody></table></div>
  <button type="button" class="btn btn-ghost btn-ghost-dark dl-rest" id="dl-rest" hidden></button>
  <h2 class="h-sub" id="undated">No date published yet</h2>
  <p>The agency hasn’t printed a full date for these yet (often next season’s dates aren’t out), or it prints only a month or a rule, such as “seven days after the draw.” Each line shows what the agency did print, and last season’s dates where it gave them.</p>
  <details class="dl-fold" id="dl-later"><summary>Show the <span id="dl-later-n">${undated.length + orRows.length}</span> lines without a date</summary>
  <div class="table-scroll" tabindex="0" role="region" aria-label="Deadlines without a full date"><table class="table table-compact table-stack dl-table" id="dl-undated">${TABLE_HEAD}<tbody>
${undatedHtml}
</tbody></table></div>
  </details>
</div></section>
${CSS}`;
  return {
    path: 'deadlines/',
    title: 'Draw deadlines in every state: application dates, results and fees',
    description: `Every draw application period, deadline, results date and sale in ${states.map((s) => s.name).join(', ')}${orRows.length ? ' and Oregon' : ''}, from each wildlife agency, with calendar downloads.`,
    body,
    styles: ['/hunts.css', '/deadlines.css'],
  };
}

// ---------------------------------------------------------------------------
// /<slug>/draws/

const SHOWN_FIRST = [
  'draw_id', 'kind', 'kind_note', 'status', 'status_basis', 'species', 'residency', 'season_year', 'year',
  ...DATE_FIELDS.map((f) => f[0]), 'what_you_apply_for', 'code_format', 'takes_codes', 'codes', 'choices', 'points',
  'who_can_apply', 'blocks', 'if_not_drawn', 'group_rules', 'fees', 'refund_rules',
];
const ALWAYS = ['apply_open', 'apply_close', 'results', 'buy_by', 'what_you_apply_for', 'code_format', 'choices', 'points', 'who_can_apply', 'blocks', 'if_not_drawn', 'group_rules', 'fees'];
const HIDDEN = new Set(['state', 'name', 'sources', 'source', 'requires', 'requires_none_reason', 'requires_none_sources']);

function stepsHtml(rec, ctx, anchorOf) {
  const steps = arr(rec.requires);
  if (!steps.length) {
    const why = rec.requires_none_reason || `Not published by ${ctx.agency}`;
    const src = arr(rec.requires_none_sources);
    return `<p>${txt(why)}</p>${src.length ? `<p class="small">Source: ${src.map((c) => cite(c, ctx)).join('; ')}</p>` : ''}`;
  }
  const sorted = [...steps].sort((a, b) => (Number(a.step) || 0) - (Number(b.step) || 0));
  return `<ol class="dl-steps">${sorted
    .map((s) => {
      const rows = [];
      if (s.residency) rows.push(['For', esc(resLabel(s.residency))]);
      if (s.kind) rows.push(['Kind', txt(s.kind)]);
      if (s.license) rows.push(['License', txt(s.license)]);
      if (s.when) rows.push(['When', txt(s.when)]);
      if (s.draw_id) rows.push(['Draw', anchorOf.has(s.draw_id) ? `<a href="#${anchorOf.get(s.draw_id)}">${esc(s.draw_id)}</a>` : esc(s.draw_id)]);
      if (s.if_not_met) rows.push(['If you don’t', txt(s.if_not_met)]);
      for (const [k, v] of Object.entries(s)) {
        if (['step', 'what', 'residency', 'kind', 'license', 'when', 'draw_id', 'if_not_met', 'source'].includes(k) || blank(v)) continue;
        if (k === 'draw_ids' && Array.isArray(v)) {
          rows.push(['Draws', v.map((d) => (anchorOf.has(d) ? `<a href="#${anchorOf.get(d)}">${esc(d)}</a>` : esc(d))).join(', ')]);
          continue;
        }
        rows.push([humanize(k), value(v, ctx, 1)]);
      }
      const src = arr(s.source).length ? arr(s.source) : isObj(s.source) ? [s.source] : [];
      if (src.length) rows.push(['Source', src.map((c) => cite(c, ctx)).join('<br>')]);
      return `<li><strong>${txt(s.what || s.short || `Step ${s.step}`)}</strong><dl class="dl-kv">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl></li>`;
    })
    .join('')}</ol>`;
}

function sourcesHtml(rec, ctx) {
  const groups = [];
  for (const pool of [rec.sources, rec.source].filter(isObj))
    for (const [k, v] of Object.entries(pool)) {
      const list = (Array.isArray(v) ? v : [v]).filter(isObj);
      if (list.length) groups.push(`<li><strong>${esc(humanize(k))}</strong>: ${list.map((c) => cite(c, ctx)).join('<br>')}</li>`);
    }
  return groups.length ? `<details class="dl-sources"><summary>Agency sources (${groups.length})</summary><ul class="source-list">${groups.join('')}</ul></details>` : `<p class="small dl-none">No source lines in this record.</p>`;
}

function drawCard(rec, anchor, ctx, anchorOf) {
  const keys = [...SHOWN_FIRST.filter((k) => k in rec || ALWAYS.includes(k)), ...Object.keys(rec).filter((k) => !SHOWN_FIRST.includes(k) && !HIDDEN.has(k))];
  const rows = [];
  for (const k of keys) {
    if (HIDDEN.has(k)) continue;
    const v = rec[k];
    if (!ALWAYS.includes(k) && blank(v) && v !== false) continue;
    let html;
    if (k === 'draw_id') html = `<code>${esc(v)}</code>`;
    else if (k === 'residency') html = esc(resLabel(v));
    else if (k === 'species') html = arr(v).length ? esc(arr(v).join(', ')) : '<span class="dl-none">None listed</span>';
    else if (DATE_LABEL[k]) html = dateHtml(v, ctx);
    else if (k === 'fees' && blank(v)) html = `<span class="dl-none">${txt(rec.fees_null_reason || rec.fees_note || `Not published by ${ctx.agency}`)}</span>`;
    else if (k === 'next_draw_ids') html = arr(v).map((d) => (anchorOf.has(d) ? `<a href="#${anchorOf.get(d)}">${esc(d)}</a>` : esc(d))).join(', ');
    else if (k === 'code_format' && isObj(v)) {
      const parts = [];
      if (v.description) parts.push(txt(v.description));
      if (arr(v.examples).length)
        parts.push(
          `Examples: ${arr(v.examples)
            .map((x) => (isObj(x) ? `<code>${esc(x.code ?? x.example ?? '')}</code>${x.file ? ` <span class="small">(${cite({ file: x.file, page: x.page, quote: x.line ?? x.quote }, ctx)})</span>` : ''}` : `<code>${esc(x)}</code>`))
            .join(isObj(arr(v.examples)[0]) ? '<br>' : ' ')}`
        );
      if (v.pattern) parts.push(`<span class="small">Pattern: <code>${esc(v.pattern)}</code></span>`);
      const rest = Object.fromEntries(Object.entries(v).filter(([kk]) => !['description', 'examples', 'pattern'].includes(kk)));
      if (!blank(rest)) parts.push(value(rest, ctx, 1));
      html = parts.join('<br>');
    } else html = value(v, { ...ctx, label: `${rec.draw_id ? `${rec.draw_id}: ` : ''}${humanize(k)}` });
    rows.push(`<div><dt>${esc(humanize(k))}</dt><dd>${html}</dd></div>`);
  }
  const yr = rec.season_year ?? rec.year;
  const steps = arr(rec.requires).length;
  const key = [['apply_open', 'Opens'], ['apply_close', 'Closes'], ['results', 'Results'], ['buy_by', 'Buy or pay by']]
    .map(([k, label]) => {
      const v = rec[k];
      const iso = typeof v === 'string' && ISO.test(v) ? v : isObj(v) && typeof v.date === 'string' && ISO.test(v.date) ? v.date : null;
      const at = !iso || !isObj(v) ? '' : [clockText(v.time, v.time_zone), WORKED_OUT.test(v.note || v.year_basis || '') ? 'Worked out by HuntPlan from the agency’s rule' : ''].filter(Boolean).join('. ');
      return `<div><dt>${label}</dt><dd>${iso ? `<strong><time datetime="${iso}">${esc(fmtDay(iso))}</time></strong>${at ? `<span class="small">${txt(at)}</span>` : ''}` : '<span class="dl-none">No full date. See the details.</span>'}</dd></div>`;
    })
    .join('');
  return `<article class="info-card dl-draw" id="${anchor}">
<h3>${txt(rec.name || rec.draw_id)}</h3>
<p><span class="chip">${esc(rec.kind || 'draw')}</span> <span class="chip">${esc(resLabel(rec.residency))}</span>${yr != null ? ` <span class="chip">${esc(yr)}</span>` : ''}</p>
<dl class="dl-dates">${key}</dl>${APPLY_LINKS[ctx.slug] && ISO.test(String(isObj(rec.apply_close) ? rec.apply_close.date : rec.apply_close || '')) ? `\n<p class="dl-apply" data-close="${esc(isObj(rec.apply_close) ? rec.apply_close.date : rec.apply_close)}"><a class="btn btn-sm btn-accent" href="${esc(APPLY_LINKS[ctx.slug])}" rel="noopener">Where to apply</a></p>` : ''}
<details class="dl-fold"><summary>What you need first${steps ? ` (${steps} ${steps === 1 ? 'step' : 'steps'})` : ''}</summary>
${stepsHtml(rec, ctx, anchorOf)}</details>
<details class="dl-fold"><summary>Fees, points, who can apply and every other detail</summary>
<dl class="facts facts-tight">${rows.join('')}</dl></details>
${sourcesHtml(rec, ctx)}
</article>`;
}

function statePage(st) {
  const ctx = { agency: st.agency, files: sourceFiles(st.slug), slug: st.slug, seen: new Map() };
  const anchors = drawAnchors(st.draws);
  const anchorOf = new Map();
  st.draws.forEach((d, i) => {
    if (d.draw_id && !anchorOf.has(d.draw_id)) anchorOf.set(d.draw_id, anchors[i]);
  });
  // The same events the .ics file holds (stateEvents drops repeated "last published" dates), so the count matches.
  const events = stateEvents(st).length;
  const from = st.generated ? st.generated.slice(0, 10) : '';
  // Draws with a date still ahead (of the day the records were read) come first, then the undated, then the earlier ones.
  const order = st.draws
    .map((d, i) => {
      const own = drawDates(d).filter((x) => !x.lastPublished);
      return { d, i, sd: sortDate(d), g: !own.length ? 1 : own.some((x) => x.date >= from) ? 0 : 2 };
    })
    .sort((a, b) => a.g - b.g || (a.sd || '').localeCompare(b.sd || '') || a.i - b.i);
  const line = ({ d, i, sd }) => `<li><a href="#${anchors[i]}">${txt(d.name || d.draw_id)}</a> ${sd ? `<span class="small">${esc(fmtDay(sd))}</span>` : ''}</li>`;
  const jump = ['Dates still ahead', 'No full date published', 'Earlier dates only']
    .map((h, g) => {
      const list = order.filter((x) => x.g === g);
      return list.length ? `<h3 class="dl-jh">${h} <span class="small">(${list.length})</span></h3><ul class="link-list dl-jump">${list.map(line).join('')}</ul>` : '';
    })
    .join('');
  // The crumb goes through /deadlines/, which this module always builds (a state's own page may come from another area).
  const body = `${crumbs([['/', 'Home'], ['/deadlines/', 'Draw deadlines'], [`/${st.slug}/draws/`, `${st.name} draws`]])}
${pageHead(esc(st.name), `${esc(st.name)} draws and deadlines`, `All ${st.draws.length} draws, sales and point-only applications ${esc(st.agency)} publishes: dates, hunt code format, choices, points, who can apply, what blocks you, what happens if you don’t draw, group rules, fees and the steps you need first.`)}
<section class="section section-tight"><div class="wrap">
  ${CHART_ASSETS}
  ${atAGlance(windows(st, from), from, { where: ` in ${esc(st.name)}`, agency: st.agency })}
  ${JS}
  <div class="callout"><p>Everything here is the agency’s own record, with the page and line it came from. When ${esc(st.agency)} hasn’t published something, it says so. Check the agency before you apply.</p></div>
  <p class="dl-cta"><a class="btn btn-sm btn-accent" href="/deadlines/${st.slug}.ics" download>Add ${esc(st.name)} dates to your calendar (.ics, ${events.toLocaleString('en-US')} dates)</a> <a class="btn btn-sm btn-ghost" href="/deadlines/">Every state’s deadlines</a></p>
  <h2 class="h-sub">The draws, by date</h2>
  ${jump}
  <h2 class="h-sub">Every draw in full</h2>
  ${order.map(({ d, i }) => drawCard(d, anchors[i], ctx, anchorOf)).join('\n')}
</div></section>
${CSS}`;
  return {
    path: `${st.slug}/draws/`,
    title: `${st.name} draws and deadlines: every application, date and rule`,
    description: `${st.name} draw and sale records from ${st.agency}: application dates, results, hunt code format, choices, points, who can apply, fees and the steps you need first.`,
    body,
    styles: ['/hunts.css', '/deadlines.css'],
  };
}

export function pages() {
  const states = drawStates();
  const orRows = oregonRows();
  if (!states.length && !orRows.length) return [];
  return [calendarPage(states, orRows), ...states.map(statePage)];
}

// ---------------------------------------------------------------------------
// ICS (RFC 5545)

/** Escape a TEXT value (RFC 5545 3.3.11). */
export const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Fold one content line at 75 octets (RFC 5545 3.1), never inside a UTF-8 character. */
export function icsFold(line) {
  const out = [];
  let cur = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = Buffer.byteLength(ch, 'utf8');
    if (bytes + b > limit) {
      out.push(cur);
      cur = ' ';
      bytes = 1;
      limit = 75;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

const icsDate = (iso) => iso.replace(/-/g, '');
const nextDay = (iso) => {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + 1));
  return d.toISOString().slice(0, 10);
};
const stamp = (t) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(String(t || ''));
  return m ? `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}${m[6]}Z` : '20260101T000000Z';
};

/** Events of one state: [{ uid, date, summary, description, url, slug, drawId }]. */
export function stateEvents(st) {
  const files = sourceFiles(st.slug);
  const anchors = drawAnchors(st.draws);
  const out = [];
  const uids = new Set();
  st.draws.forEach((rec, i) => {
    for (const d of drawDates(rec)) {
      let cites = d.cites.filter((c) => c && c.file && files[c.file]);
      if (!cites.length) {
        const c = firstCite(rec);
        if (c && files[c.file]) cites = [c];
      }
      const urls = [...new Set(cites.map((c) => files[c.file].url))];
      let uid = `${st.slug}-${anchors[i].slice(2)}-${codeSlug(d.path)}-${d.date}@huntplan`;
      for (let n = 2; uids.has(uid); n++) uid = uid.replace(/(-\d+)?@huntplan$/, `-${n}@huntplan`);
      uids.add(uid);
      const at = [d.time, d.time_zone].filter(Boolean).join(' ');
      const lines = [
        `${d.label}${d.lastPublished ? ` (last published${d.lastPublished.year ? ` ${d.lastPublished.year}` : ''})` : ''}: ${fmtDay(d.date)}${at ? `, ${at}` : ''}`,
        `${rec.name || rec.draw_id}`,
        d.printed ? `As printed by ${st.agency}: "${d.printed}"` : null,
        ...d.notes.map((n) => `Note: ${n}`),
        d.lastPublished && d.lastPublished.label ? `Note: ${d.lastPublished.label}` : null,
        ...urls.map((u) => `Source: ${u}`),
        `Details: ${SITE.url}/${st.slug}/draws/#${anchors[i]}`,
        'Check the agency before you apply.',
      ].filter(Boolean);
      out.push({
        uid,
        date: d.date,
        slug: st.slug,
        drawId: rec.draw_id,
        path: d.path,
        summary: `${st.st}: ${d.label}${d.lastPublished ? ' (last published)' : ''}: ${rec.name || rec.draw_id}`,
        description: lines.join('\n'),
        url: urls[0] || null,
        sources: urls,
        field: d.field,
        printed: d.printed,
        lastPublished: !!d.lastPublished,
      });
    }
  });
  // A later season's record often repeats the earlier season's dates as "last published": when another record of the
  // same state already has that date as its own (same kind of date, same printed line), keep only the own event.
  const own = new Set(out.filter((e) => !e.lastPublished).map((e) => `${e.field}|${e.date}|${e.printed ?? ''}`));
  const kept = out.filter((e) => !e.lastPublished || !own.has(`${e.field}|${e.date}|${e.printed ?? ''}`));
  return kept.sort((a, b) => a.date.localeCompare(b.date) || a.uid.localeCompare(b.uid));
}

/** One VCALENDAR from events. Lines end CRLF and fold at 75 octets. */
export function icsCalendar(name, events, dtstamp) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HuntPlan//Draw deadlines//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsText(name)}`];
  for (const e of events) {
    L.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${icsDate(e.date)}`,
      `DTEND;VALUE=DATE:${icsDate(nextDay(e.date))}`,
      `SUMMARY:${icsText(e.summary)}`,
      `DESCRIPTION:${icsText(e.description)}`,
      ...(e.url ? [`URL:${e.url}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  }
  L.push('END:VCALENDAR');
  return L.map(icsFold).join('\r\n') + '\r\n';
}

/** Static files for build.mjs: dist/deadlines/<slug>.ics and all.ics. */
export function files() {
  const states = drawStates();
  if (!states.length) return [];
  const newest = states.map((s) => s.generated).filter(Boolean).sort().pop();
  const out = [];
  const all = [];
  for (const st of states) {
    const ev = stateEvents(st);
    all.push(...ev);
    out.push({ path: `deadlines/${st.slug}.ics`, content: icsCalendar(`HuntPlan: ${st.name} draw dates`, ev, stamp(st.generated || newest)) });
  }
  const or = oregonEvents();
  if (or.length) { all.push(...or); out.push({ path: 'deadlines/oregon.ics', content: icsCalendar('HuntPlan: Oregon draw dates', or, stamp(newest)) }); }
  all.sort((a, b) => a.date.localeCompare(b.date) || a.uid.localeCompare(b.uid));
  out.push({ path: 'deadlines/all.ics', content: icsCalendar('HuntPlan: draw dates, every state', all, stamp(newest)) });
  return out;
}
