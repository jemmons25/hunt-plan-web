// State pages for the western states, the /states/ hub and the /draw-systems/ comparison.
//
//   /<slug>/          one page per western state (src/western/states/<slug>.mjs profile, through src/states.mjs):
//                     summary, draw facts, strategy notes, species, counts from the import manifest, links to the
//                     state's hunts, draws, rules and glossary, the state's next published deadlines (draws.json,
//                     dates only as published; public/js/state-page.js marks the ones already past in the browser),
//                     the planner's point systems (public planner.json fields only), what the agency doesn't
//                     publish (profile gaps) and the official sources.
//   /states/          every state as a card, a tile map (a labelled square per state in rough geographic position:
//                     no state outlines are in this repo or the app repo, so no geography is drawn), and the
//                     "How each state's draw works" table from each profile's drawFacts.
//   /draw-systems/    the full comparison, then each state's section of the app repo's DRAW_SYSTEMS.md (agency quotes,
//                     data-verbatim) for the 11 cross-state slugs; Oregon from its registry facts.
//
// Oregon and Idaho keep their own state pages (src/pages.mjs). Nothing paid is read here: hunt counts, draws,
// regulations, glossary and point systems are public fields of src/western-data.mjs.

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc, pageHead, crumbs, disclaimerBlock, hasRoute } from './layout.mjs';
import { STATES, LIVE_STATES } from './states.mjs';
import { westernState } from './western-data.mjs';
import { oregonRegulations } from './oregon-rules.mjs';
import { CROSS_STATE_SLUGS, WESTERN_SLUGS } from './western-slugs.mjs';
import { drawDates, drawAnchors, drawStates, resLabel, oregonRows } from './deadlines-pages.mjs';
import { KIND_WORDS } from './plan-pages.mjs';
import { appData } from './guide-pages.mjs';
import { fmtDate } from './hunt-common.mjs';
import { CHART_ASSETS, speciesByStateChart, stateCharts, chartHunts } from './chart-data.mjs';
import { STATE_PAGE_STYLES, fold, keyFigures, poolsBar } from './charts-statepage.mjs';
import { WHO_WORDS, entriesChart, leadRow, splitBoard, splitHtml } from './charts-states.mjs';
import { deadlineText, nextDate } from '../public/js/states-ui.js';
import { BIG_GAME_GROUPS } from '../public/js/finder-core.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const STYLES = ['/hunts.css', '/deadlines.css', '/states.css'];
const COMPARE_STYLES = ['/hunts.css', '/states.css', '/charts.css', '/states-charts.css'];
const UI_SCRIPTS = '<script type="module" src="/js/charts-ui.js"></script>\n<script type="module" src="/js/states-ui.js"></script>';
const arr = (v) => (Array.isArray(v) ? v : []);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const num = (n) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('en-US') : '');
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const cap = (s) => {
  const t = String(s ?? '').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
};
// Agency text is quoted as printed (it may say "TBD" or "NA"); QA's placeholder scan skips data-verbatim.
const verbatim = (s) => `<span data-verbatim>${esc(s)}</span>`;

/** The comparison columns of "How each state's draw works", in the profiles' own drawFacts keys. */
export const COMPARE_KEYS = ['Draw type', 'How tags are split', 'Choices', 'Nonresidents'];

/** Every western registry entry (src/states.mjs), in registry order. */
export const westernEntries = () => STATES.filter((s) => WESTERN_SLUGS.includes(s.slug));
export const isWesternEntry = (s) => !!s && WESTERN_SLUGS.includes(s.slug);

// ---------------------------------------------------------------------------
// Facts per state

/** A drawFacts value by its key, or null. */
export const drawFact = (s, key) => {
  const f = arr(s.drawFacts).find(([k]) => k === key);
  return f ? f[1] : null;
};

/**
 * Counts for any state, from the data each state really has:
 * { hunts, species, draws, rules, glossary, source: 'western' | 'app' | null }. A count is null when it is not known.
 * Western states: the import manifest (data/western/manifest.json via the loader); hunts = the hunt pages listed
 * on /<slug>/hunts/. Oregon and Idaho: the app sync manifest (hunts the app shows) and the app's species list;
 * Idaho's draws come from its imported draws.json, Oregon's dated lines from the OR HuntPlan app text.
 */
export function stateCounts(s) {
  if (isWesternEntry(s)) {
    const st = westernState(s.slug);
    const c = (st && st.manifest && st.manifest.counts) || {};
    return {
      // Current hunts, as the Hunt Explorer counts them. New Mexico also keeps its earlier hunt numbers for their draw history.
      hunts: st ? st.hunts.filter((h) => h.current !== false).length : null,
      earlier: st ? st.hunts.filter((h) => h.current === false).length : null,
      // hunts.json lines behind those hunts (a hunt can be several lines; Nevada's whole-hunt TOTAL lines are
      // shown on their unit groups' pages): "1,092 hunts (1,139 lines)".
      lines: st && Number.isInteger(c.hunt_records) ? c.hunt_records : null,
      species: arr(s.species).length || null,
      draws: st ? arr(st.draws).length : null,
      rules: st ? c.regulations ?? arr(st.regulations).length : null,
      glossary: st ? c.glossary ?? arr(st.glossary).length : null,
      source: st ? 'western' : null,
    };
  }
  const d = appData(s.slug);
  const e = d && d.entry;
  const sp = d && d.species && Array.isArray(d.species.SPECIES) ? d.species.SPECIES : arr(s.species);
  const cross = CROSS_STATE_SLUGS.includes(s.slug) ? westernState(s.slug) : null;
  return {
    // Every hunt that has a page here; the Idaho app itself hides a few.
    hunts: e ? e.huntCount ?? e.huntsShownInApp ?? null : null,
    species: sp.length || null,
    draws: cross ? arr(cross.draws).length : s.slug === 'oregon' ? oregonRows().length || null : null,
    rules: cross ? arr(cross.regulations).length : s.slug === 'oregon' ? (oregonRegulations() || {}).record_count ?? null : null,
    glossary: cross ? arr(cross.glossary).length : null,
    source: e ? 'app' : null,
  };
}

/** The draws/deadline count in words for a card: "18 draws and sales" / Oregon's undated lines. */
const drawsWords = (s, c) => {
  if (c.draws == null) return '';
  if (s.slug === 'oregon') return `${plural(c.draws, 'key date')} (no year printed)`;
  return plural(c.draws, 'draw and sale', 'draws and sales');
};

/** One state card (same markup as the home page's cards): point system, species, hunts, deadlines. */
export function stateCardHtml(s) {
  const c = stateCounts(s);
  const line = [c.hunts != null ? plural(c.hunts, 'hunt') : '', c.species ? plural(c.species, 'species', 'species') : '', drawsWords(s, c)].filter(Boolean).join(' · ');
  return `<a class="state-card" href="/${s.slug}/" id="card-${esc(s.slug)}">
        <span class="state-abbr">${esc(s.abbr)}</span>
        <span class="state-name">${esc(s.name)}</span>
        <span class="pill ${s.hasPoints ? 'pill-points' : 'pill-random'}">${esc(s.pointSystem)}</span>
        <span class="state-species">${esc(line || 'Data Coming Soon')}</span>
        <span class="state-go">Explore ${esc(s.name)} →</span>
      </a>`;
}

// Source files by name (for the cites in DRAW_SYSTEMS.md): the draw sources, then the hunt sources.
const sourceCache = new Map();
export function sourceFilesOf(slug) {
  if (sourceCache.has(slug)) return sourceCache.get(slug);
  const read = (f) => {
    try {
      return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
    } catch {
      return null;
    }
  };
  const draw = read(join(ROOT, 'data', 'western', 'draw-sources.json'));
  const hunt = read(join(ROOT, 'data', 'western', 'sources', `${slug}.json`));
  const files = { ...((hunt && hunt.files) || {}), ...((draw && draw.states && draw.states[slug] && draw.states[slug].files) || {}) };
  const out = { files, drawFiles: (draw && draw.states && draw.states[slug] && draw.states[slug].files) || {}, huntFileCount: hunt ? Object.keys(hunt.files || {}).length : 0 };
  sourceCache.set(slug, out);
  return out;
}

// ---------------------------------------------------------------------------
// DRAW_SYSTEMS.md section → HTML (paragraphs, "> " quotes, **bold**, `file` cites, ---)

// Notes the app repo writes for its own checker ("Arizona's draws file `data/AZ_2026_draws.json` … is compared by
// the checker") are about the app's files, not the draw. Those sentences are left out; nothing else is changed.
const INTERNAL_SENTENCE = /`data\/|\.json`|\bchecker\b|explainer calendar/i;

function inline(text, files) {
  return esc(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, (_, name) => {
      const raw = name.replace(/&amp;/g, '&');
      const f = files[raw];
      return f && f.url ? `<a href="${esc(f.url)}" rel="noopener" title="${esc(f.title || raw)}"><code>${name}</code></a>` : `<code>${name}</code>`;
    });
}

/** The state's DRAW_SYSTEMS.md section as HTML, without its own "## XX — Agency" heading. */
export function drawSystemsHtml(md, files = {}) {
  const lines = String(md || '').replace(/\r/g, '').split('\n');
  const out = [];
  let para = [];
  const flush = () => {
    if (!para.length) return;
    const text = para.join(' ').trim();
    para = [];
    const kept = text
      .split(/(?<=\.)\s+(?=[A-Z])/)
      .filter((x) => !INTERNAL_SENTENCE.test(x))
      .join(' ')
      .trim();
    if (kept) out.push(`<p>${inline(kept, files)}</p>`);
  };
  for (const line of lines) {
    const t = line.trim();
    if (/^##\s/.test(t)) {
      flush();
      continue;
    }
    if (!t || /^-{3,}$/.test(t)) {
      flush();
      continue;
    }
    if (t.startsWith('>')) {
      flush();
      out.push(`<blockquote class="ds-quote"><p>${inline(t.replace(/^>\s?/, ''), files)}</p></blockquote>`);
      continue;
    }
    // A bold lead-in ("**Choices:** …") starts its own paragraph.
    if (/^\*\*/.test(t)) flush();
    para.push(t);
  }
  flush();
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Point systems (planner.json, public fields)

const BY_WORDS = {
  points_rank: 'by points, most points first',
  random_all_unsuccessful: 'by random drawing among everyone not yet drawn',
  random_no_points: 'by random drawing, no points',
  random: 'by random drawing',
  weighted_random: 'by weighted random drawing',
  random_weighted_by_points: 'by random drawing weighted by points',
  random_weighted_by_squared_points: 'by random drawing weighted by squared points',
  random_min_5_points: 'by random drawing among applicants with at least 5 points',
  bonus_draw: 'in the bonus draw',
  first_come_first_served: 'first come, first served',
  first_come_or_unlimited: 'first come, or unlimited',
  over_the_counter: 'over the counter',
  everyone_who_applies: 'to everyone who applies',
  lottery_order: 'in lottery order',
  next_applicant_in_line: 'to the next applicant in line',
  score_rank: 'by score',
  youth_reserved: 'held for youth',
  youth_first_then_not_stated: 'to youth first; the agency does not say how the rest are given out',
  lifetime_license_holders_first: 'to lifetime license holders first',
};
const byWords = (by) => (by == null ? '' : BY_WORDS[by] || String(by).replace(/_/g, ' '));
const RESIDENCY_WORDS = { both: 'Residents and nonresidents', resident: 'Residents', nonresident: 'Nonresidents', R: 'Residents', NR: 'Nonresidents' };

/** HuntPlan's own planner note as reader text: drops a trailing internal id like "(CO-PREF-DEER-ELK)" or "(see costs)". */
const plainNote = (s) => String(s).replace(/\s*\((?:[A-Z0-9]+(?:-[A-Z0-9]+)+|see costs)\)\s*(?=[.]?$)/, '').trim();

function splitLine(t) {
  if (!isObj(t)) return typeof t === 'string' ? verbatim(t) : '';
  const q = typeof t.share_qualifier === 'string' ? t.share_qualifier.trim() : '';
  const shortQ = q && q.length <= 12; // "up to", "at least": read before the share; a longer note follows the line
  const share = typeof t.share_pct === 'number' ? `${shortQ ? `${q} ` : ''}${t.share_pct}% ` : '';
  const how = byWords(t.by);
  // The record's own "when" (e.g. which licenses) tells apart lines that would otherwise read the same.
  // HuntPlan's own note on the line (Colorado's hybrid draw: where the rest of the licenses go), without the
  // internal system id it ends with.
  const own = typeof t.note === 'string' ? plainNote(t.note) : '';
  const note = [typeof t.when === 'string' && t.when ? t.when : '', q && !(shortQ && share) ? plainNote(q) : '', own].filter(Boolean);
  const words = typeof t.agency_words === 'string' && t.agency_words ? ` <span class="small">“${verbatim(t.agency_words)}”</span>` : '';
  const text = `${share}${esc(how)}${note.length ? ` <span class="small">(${note.map(verbatim).join('; ')})</span>` : ''}`.trim();
  return text || words ? `${text}${words}` : '';
}

const listOrText = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : typeof v === 'string' && v ? [v] : []);

/** "Points a year, waiting periods and party applications": what a closed fold holds. */
const sentence = (keys) => {
  const k = keys.map((x) => x.replace(/^Buy a point/, 'Buying a point')).map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x));
  return k.length > 1 ? `${k.slice(0, -1).join(', ')} and ${k[k.length - 1]}` : k[0] || '';
};

export function pointSystemHtml(p, agency) {
  const a = isObj(p.applies_to) ? p.applies_to : {};
  const species = arr(a.species).filter((x) => typeof x === 'string');
  const licenses = arr(a.licenses).filter((x) => typeof x === 'string');
  const rows = [];
  if (species.length) rows.push(['Species', esc(species.join(', '))]);
  if (licenses.length) rows.push(['Licenses', verbatim(licenses.join('; '))]);
  if (a.residency) rows.push(['Who', esc(RESIDENCY_WORDS[a.residency] || a.residency)]);
  const split = arr(p.how_tags_are_split).map(splitLine).filter(Boolean);
  const bar = poolsBar(p.how_tags_are_split);
  if (split.length) rows.push(['How tags are split', split.join('<br>')]);
  else if (typeof p.how_tags_are_split_null_reason === 'string') rows.push(['How tags are split', verbatim(p.how_tags_are_split_null_reason)]);
  if (typeof p.points_per_year_max === 'number') rows.push(['Points a year', esc(p.points_per_year_max === 0 ? 'None' : `At most ${p.points_per_year_max}`)]);
  const lost = listOrText(p.points_lost_when);
  if (lost.length) rows.push(['Points lost when', lost.map(verbatim).join('<br>')]);
  const wait = [...listOrText(p.waiting_period_rules), ...(typeof p.waiting_period_years === 'number' ? [`${p.waiting_period_years} years`] : [])];
  if (wait.length) rows.push(['Waiting periods', wait.map(verbatim).join('<br>')]);
  const buy = isObj(p.buy_without_applying) ? p.buy_without_applying : null;
  if (buy && buy.allowed === true) {
    const fee = (v) => (typeof v === 'number' ? `$${v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2 })}` : typeof v === 'string' && v ? v : '');
    const fees = [fee(buy.fee_resident) ? `${fee(buy.fee_resident)} resident` : '', fee(buy.fee_nonresident) ? `${fee(buy.fee_nonresident)} nonresident` : ''].filter(Boolean).join(', ');
    const feeNote = typeof buy.fee_note === 'string' && buy.fee_note ? plainNote(buy.fee_note) : '';
    rows.push(['Buy a point without applying', `Yes${fees ? `: ${esc(fees)}` : ''}${typeof buy.when === 'string' && buy.when ? ` <span class="small">(${verbatim(buy.when)})</span>` : ''}${feeNote ? `<br><span class="small">${verbatim(feeNote)}</span>` : ''}`]);
  } else if (buy && buy.allowed === false) rows.push(['Buy a point without applying', 'No']);
  if (isObj(p.party_rule) && typeof p.party_rule.agency_words === 'string') rows.push(['Party applications', `“${verbatim(p.party_rule.agency_words)}”`]);
  // In the open: the species, who, and how the tags are split (a bar when the agency's shares make 100, else its words).
  const open = rows.filter(([k]) => k === 'Species' || k === 'Who' || (k === 'How tags are split' && !bar));
  const more = rows.filter((r) => !open.includes(r));
  const list = (r) => `<dl class="facts facts-tight">${r.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  return `<article class="ps-card">
    <h3>${verbatim(cap(p.agency_name || p.system_id))} <span class="chip chip-sm">${esc(KIND_WORDS[p.kind] || p.kind || '')}</span></h3>
    ${bar}
    ${rows.length ? '' : `<p class="small">Not published by ${esc(agency)}</p>`}
    ${open.length ? list(open) : ''}
    ${more.length ? `<details class="ps-more"><summary>${esc(sentence(more.map(([k]) => k)))}</summary>${list(more)}</details>` : ''}
  </article>`;
}

// ---------------------------------------------------------------------------
// Next published deadlines (draws.json)

/** "8 p.m. MT". Some records hold a note instead of a zone ("not printed (…)"): said in plain words. */
const timeWords = (d) => (d.time && /^not printed/i.test(d.time_zone || '') ? `${d.time} (no time zone printed)` : [d.time, d.time_zone].filter(Boolean).join(' '));

/**
 * One row per draw that publishes a date of its own (never a "last published" date of an earlier season):
 * { date, label, apply, time, open, rec, anchor }, sorted by date (`apply`: the application deadline of a draw or a points purchase). The date is the application deadline, else the draw's first
 * own published date.
 */
export function deadlineRows(draws) {
  const anchors = drawAnchors(draws);
  const out = [];
  draws.forEach((rec, i) => {
    const own = drawDates(rec).filter((d) => !d.lastPublished);
    if (!own.length) return;
    const close = own.find((d) => d.path === 'apply_close');
    const first = close || [...own].sort((a, b) => a.date.localeCompare(b.date))[0];
    const open = own.find((d) => d.path === 'apply_open');
    out.push({ date: first.date, label: first.label, apply: first === close && /draw|points/i.test(rec.kind || '') && !/harvest report|incentive/i.test(rec.name || ''), time: timeWords(first), open: open && open !== first ? open.date : null, rec, anchor: anchors[i] });
  });
  return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.rec.name || '').localeCompare(String(b.rec.name || '')));
}

/** The state's dated draws as a table (state-page.js folds the past ones and reads the next one from it). */
export function deadlinesTable(s, rows, undated) {
  if (!rows.length)
    return `<p class="dl-none">${esc(s.agencyShort)} has no full dates published in this data yet.${undated ? ` ${esc(plural(undated, 'draw'))} print only a month, a rule or last season’s dates: see <a href="/${s.slug}/draws/">every ${esc(s.name)} draw</a>.` : ''}</p>`;
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(s.name)} dates"><table class="table table-compact table-stack dl-table sp-deadlines" id="sp-deadlines"><thead><tr><th scope="col">Date</th><th scope="col">What</th><th scope="col">Draw or sale</th><th scope="col">Who</th><th scope="col">Applications open</th></tr></thead><tbody>
${rows
  .map(
    (r) => `<tr class="dl-row" data-date="${esc(r.date)}"${r.apply ? ' data-apply' : ''}><td class="dl-when"><time datetime="${esc(r.date)}">${esc(fmtDate(r.date) || r.date)}</time>${r.time ? `<br><span class="small">${verbatim(r.time)}</span>` : ''}</td><td>${esc(r.label)}</td><td><a href="/${s.slug}/draws/#${esc(r.anchor)}">${verbatim(r.rec.name || r.rec.draw_id || 'Draw')}</a>${arr(r.rec.species).length ? `<br><span class="small">${esc(arr(r.rec.species).join(', '))}</span>` : ''}</td><td data-label="Who">${esc(resLabel(r.rec.residency))}</td><td data-label="Applications open">${r.open ? `<time datetime="${esc(r.open)}">${esc(fmtDate(r.open) || r.open)}</time>` : '<span class="dl-none">—</span>'}</td></tr>`
  )
  .join('\n')}
</tbody></table></div>
<p class="small" id="sp-deadlines-note">Dates exactly as ${esc(s.agencyShort)} publishes them, sorted by date.${undated ? ` ${esc(plural(undated, 'more draw'))} print${undated === 1 ? 's' : ''} no full date yet.` : ''} Your browser greys out the dates already past.</p>`;
}

// ---------------------------------------------------------------------------
// Pages

/** A profile source's date in words: "published Feb 23, 2026", the profile's own note, or "publication date not stated". */
export const publishedWords = (v) =>
  !v || /^not stated$/i.test(v) ? 'publication date not stated' : /^\d{4}-\d{2}(-\d{2})?$/.test(v) ? `published ${fmtDate(v) || v}` : String(v);

/** The next-deadline tile: filled in the browser from the page's deadline table; without JS it points there. */
export const nextDeadline = (s, rows) =>
  rows.length ? { title: 'Next draw or points deadline', date: 'See the dates', text: `${s.agencyShort} has published ${plural(rows.length, 'date')} for its draws and sales.`, href: '#deadlines', link: `All ${s.name} dates`, live: true } : null;

const linkIf = (href, html) => (hasRoute(href) ? html : '');

function westernStatePage(s) {
  const st = westernState(s.slug);
  const c = stateCounts(s);
  const agency = s.agency;
  const planner = st && st.plannerPublic;
  const systems = arr(planner && planner.point_systems);
  const draws = st ? arr(st.draws) : [];
  const rows = deadlineRows(draws);
  const undated = draws.length - rows.length;
  const unit = (s.unitTerm && s.unitTerm.plural) || 'units';
  return {
    path: `${s.slug}/`,
    title: `${s.name} Hunt Planning`,
    description: `${s.name} hunt planning from ${s.agencyShort}’s own data: ${[c.hunts != null ? plural(c.hunts, 'hunt') : '', c.draws != null ? plural(c.draws, 'draw and sale', 'draws and sales') : ''].filter(Boolean).join(', ')}${c.hunts != null || c.draws != null ? ', ' : ''}${s.pointSystem.toLowerCase()}, deadlines and official sources.`.slice(0, 300),
    bodyClass: 'state-page',
    styles: STATE_PAGE_STYLES,
    get body() {
      const huntLinks = [
        linkIf(`/${s.slug}/hunts/`, `<a class="btn btn-accent btn-sm" href="/${s.slug}/hunts/">All ${c.hunts != null ? `${esc(num(c.hunts))} ` : ''}${esc(s.name)} hunts</a>`),
        linkIf(`/${s.slug}/map/`, `<a class="btn btn-ghost btn-sm" href="/${s.slug}/map/">${esc(s.name)} unit map</a>`),
        linkIf('/plan/', `<a class="btn btn-ghost btn-sm" href="/plan/">Application Planner</a>`),
        linkIf('/deadlines/', `<a class="btn btn-ghost btn-sm" href="/deadlines/?state=${encodeURIComponent(s.slug)}">All deadlines</a>`),
      ].filter(Boolean);
      const tile = (label, n, sec, link) => ({ label, value: num(n), href: hasRoute(`/${s.slug}/${sec}/`) ? `/${s.slug}/${sec}/` : '', link });
      const band = st
        ? keyFigures({
            next: nextDeadline(s, rows),
            figures: [tile('Hunts', c.hunts, 'hunts', 'See them'), tile('Draws and sales', c.draws, 'draws', 'Dates and fees'), tile('Rules sections', c.rules, 'rules', 'Read them'), tile('Glossary terms', c.glossary, 'glossary', 'Look one up')],
            actions: huntLinks.join(' '),
            note: `${c.earlier ? `${esc(plural(c.earlier, 'earlier hunt number'))} ${c.earlier === 1 ? 'has a page' : 'have pages'} too, kept for draw history. ` : ''}${c.lines != null && c.lines !== c.hunts + (c.earlier || 0) ? `The ${esc(num(c.hunts + (c.earlier || 0)))} hunt numbers are ${esc(num(c.lines))} lines in ${esc(s.agencyShort || 'the agency')}’s files. ` : ''}Hunts are listed by ${esc(unit)}. ${s.dataYear ? `Data year ${esc(s.dataYear)}. ` : ''}Counts from ${esc(agency)}’s own files as imported${st.manifest && st.manifest.generated ? ` (${esc(fmtDate(st.manifest.generated))})` : ''}. See <a href="/data-status/">Data status</a>.`,
          })
        : '';
      const facts = arr(s.drawFacts);
      const factList = (l) => `<dl class="facts">${l.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
      const main = facts.filter(([k]) => COMPARE_KEYS.includes(k));
      const others = facts.filter(([k]) => !COMPARE_KEYS.includes(k));
      return `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${s.slug}/`, s.name]])}
${pageHead(`${esc(s.agencyShort)} draw · ${s.dataYear ? `${esc(s.dataYear)} data` : 'Data Coming Soon'}`, `${esc(s.name)} hunt planning`, esc(s.summary))}
${band}
<section class="section sp-main"><div class="wrap">
  <nav class="jump" aria-label="On this page"><a href="#deadlines">Deadlines</a><a href="#draw">How the draw works</a><a href="#strategy">Strategy</a><a href="#points">Points</a><a href="#sources">Sources</a></nav>
  ${!s.hasPoints ? `<div class="callout"><strong>No Preference Point System.</strong> ${esc(s.name)} does not use preference or bonus points for its draw: ${esc(s.pointSystem)}.</div>` : ''}
  ${st ? stateCharts(s) : `<div class="empty-state"><span class="pill pill-soon">Data Coming Soon</span><h2>${esc(s.name)} data is not in this build</h2><p>Hunts, draws and rules appear here once ${esc(s.agencyShort)}’s data is imported. HuntPlan never shows estimated or placeholder hunts.</p></div>`}
  <h2 class="h-sub" id="deadlines">Next published deadlines</h2>
  ${st ? deadlinesTable(s, rows, undated) : `<p class="dl-none">Not in this build yet.</p>`}
  ${rows.length || undated ? `<p class="cta-row">${linkIf(`/${s.slug}/draws/`, `<a class="btn btn-sm btn-ghost btn-ghost-dark" href="/${s.slug}/draws/">Every ${esc(s.name)} draw</a>`)}${draws.length ? ` <a class="btn btn-sm btn-ghost btn-ghost-dark" href="/deadlines/${s.slug}.ics" download>${esc(s.name)} dates for your calendar (.ics)</a>` : ''}</p>` : ''}
</div>
<div class="wrap state-layout sp-layout">
  <div style="min-width:0">
    <h2 class="h-sub" id="draw">How ${esc(s.name)} draws</h2>
    ${main.length ? factList(main) : ''}
    ${others.length ? fold(sentence(others.map(([k]) => k)), factList(others)) : ''}
    ${s.residencyNote ? fold('Residents and nonresidents', `<p>${esc(s.residencyNote)}</p>`) : ''}
    ${linkIf(`/draw-systems/${s.slug}/`, `<p><a href="/draw-systems/${s.slug}/">How the ${esc(s.name)} draw works, step by step →</a></p>`)}
    ${linkIf('/draw-systems/', `<p><a href="/draw-systems/#${s.slug}">${esc(s.name)} in the draw systems comparison, in ${esc(s.agencyShort)}’s own words →</a></p>`)}
    <h2 class="h-sub" id="strategy">Strategy notes</h2>
    <ul class="checks">${arr(s.strategyNotes).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="small">Draw rules as ${esc(agency)} publishes them. Confirm current rules with <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agencyShort)}</a> before applying.</p>
    <h2 class="h-sub" id="points">${esc(s.name)} point systems</h2>
    ${
      systems.length
        ? `<p>${esc(plural(systems.length, 'draw or point system'))}, named the way ${esc(s.agencyShort)} names them. ${linkIf('/plan/', `The <a href="/plan/">Application Planner</a> tracks your points in each one.`)}</p>
    ${fold(`Show ${systems.length === 1 ? 'it' : `all ${systems.length} point and draw systems`}`, `<div class="ps-grid">${systems.map((p) => pointSystemHtml(p, s.agencyShort)).join('\n')}</div>`)}`
        : `<p class="dl-none">Not in this build yet.</p>`
    }
    <h2 class="h-sub" id="gaps">What ${esc(s.agencyShort)} doesn’t publish</h2>
    <p>HuntPlan never fills these in. Where a page needs one of them, it says it isn’t published.</p>
    <ul class="sp-gaps">${arr(s.gaps).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h2 class="h-sub" id="sources">Official sources</h2>
    <ul class="link-list sp-sources">${arr(s.sources).map((x) => `<li><a href="${esc(x.url)}" rel="noopener">${esc(x.label)}</a> <span class="small">· ${esc(publishedWords(x.published))}</span></li>`).join('')}</ul>
    <p><a href="/sources/${s.slug}/">All ${esc(s.name)} sources →</a></p>
  </div>
  <aside class="side">
    <div class="side-card"><h3>Species</h3><ul class="tags">${arr(s.species).map((x) => `<li>${esc(cap(x))}</li>`).join('')}</ul></div>
    <div class="side-card"><h3>Point system</h3><p>${esc(s.pointSystem)}</p>${linkIf('/plan/', '<a href="/plan/">Plan your points →</a>')}</div>
    ${linkIf(`/${s.slug}/access/`, `<div class="side-card"><h3>Access and youth</h3><a href="/${s.slug}/access/">Places to hunt →</a><a href="/${s.slug}/youth/">Youth programs →</a><a href="/youth/hunts/?states=${s.slug}">Youth hunts →</a></div>`)}
    <div class="side-card"><h3>Data year</h3><p>${s.dataYear ? `${esc(s.dataYear)} data` : 'Data Coming Soon'}</p><a href="/data-status/">Data status</a></div>
    <div class="side-card"><h3>Official ${esc(s.agencyShort)} site</h3><a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a></div>
    <div class="side-card"><h3>Official sources</h3><p>${esc(plural(arr(s.sources).length, 'agency document'))} on this page</p><a href="/sources/${s.slug}/">${esc(s.name)} sources →</a></div>
    <div class="side-card"><h3>${esc(s.name)} app</h3><p>No app yet — the website has the data.</p><a href="/apps/${s.slug}/">HuntPlan ${esc(s.name)} →</a></div>
  </aside>
</div>
<div class="wrap">${disclaimerBlock()}</div></section>
<script type="module" src="/js/state-page.js"></script>`;
    },
  };
}

// Tile map: [slug, column, row], each state a square in rough geographic position. Not a map of borders.
export const TILES = [
  ['alaska', 0, 0],
  ['washington', 1, 1],
  ['idaho', 2, 1],
  ['montana', 3, 1],
  ['oregon', 1, 2],
  ['nevada', 2, 2],
  ['wyoming', 3, 2],
  ['california', 1, 3],
  ['utah', 2, 3],
  ['colorado', 3, 3],
  ['arizona', 2, 4],
  ['new-mexico', 3, 4],
];

/** Hunts for each big game species group of a state: { deer: 335, elk: 303 }. */
const groupCounts = (slug) => {
  const out = {};
  for (const h of chartHunts(slug)) out[h.group.toLowerCase()] = (out[h.group.toLowerCase()] || 0) + 1;
  return Object.fromEntries(Object.entries(out).filter(([g]) => BIG_GAME_GROUPS.includes(g)));
};

/**
 * A state's own published draw deadlines open to nonresidents, by date: [{ date, species }], never a past season's.
 * Point-only purchases, over-the-counter sales, raffles and auctions are left out.
 */
export function openDeadlines(slug) {
  const st = drawStates().find((x) => x.slug === slug);
  const by = new Map();
  for (const r of st ? st.draws : []) {
    if (r.residency === 'R' || !['draw', 'second draw'].includes(r.kind)) continue;
    const d = drawDates(r).find((x) => x.path === 'apply_close' && !x.lastPublished);
    if (d) by.set(d.date, new Set([...(by.get(d.date) || []), ...arr(r.species)]));
  }
  return [...by].sort(([x], [y]) => x.localeCompare(y)).map(([date, set]) => ({ date, species: set.size > 3 ? `${set.size} species` : [...set].join(', ') }));
}
const datesAttr = (list) => esc(list.map((d) => `${d.date}|${d.species}`).join(';'));
/** Oregon's guide prints its deadline without a year: "May 15". */
const yearlyDeadline = (slug) => (slug === 'oregon' ? (oregonRows().map((r) => /^Apply by ([A-Z][a-z]+ \d{1,2})$/.exec(r.title || '')).find(Boolean) || [])[1] || '' : '');

export function tileMap(states = LIVE_STATES) {
  const tiles = TILES.map(([slug, cx, cy]) => {
    const s = states.find((x) => x.slug === slug);
    if (!s) return '';
    const fixed = yearlyDeadline(slug);
    return `<a href="/${s.slug}/" class="tile ${s.hasPoints ? 'tile-points' : 'tile-random'}" style="grid-area:${cy + 1}/${cx + 1}" data-name="${esc(s.name)}" data-counts="${esc(JSON.stringify(groupCounts(slug)))}" data-dates="${datesAttr(openDeadlines(slug))}"${fixed ? ` data-fixed="${esc(fixed.replace(/^([A-Z][a-z]{2})[a-z]*/, '$1'))}"` : ''}><span class="tile-abbr">${esc(s.abbr)}</span> <span class="tile-name">${esc(s.name)}</span> <span class="tile-val">${s.hasPoints ? 'Points' : 'No points'}</span></a>`;
  }).join('');
  return `<figure class="tile-map">
  <div class="tiles" role="group" aria-label="The ${esc(String(TILES.length))} HuntPlan states, one square each, placed roughly where they are">${tiles}</div>
  <figcaption class="small">One square per state, placed roughly where it is, with Alaska top left. This is not a map of state borders. <span class="tile-legend"><span class="tile-key tile-key-points"></span> Points (preference, bonus or weighted) <span class="tile-key tile-key-random"></span> No points</span></figcaption>
</figure>`;
}

/** The map with its questions: points, hunts for a species, next deadline (public/js/states-ui.js). */
function statePicker() {
  const counts = LIVE_STATES.map((s) => groupCounts(s.slug));
  const groups = BIG_GAME_GROUPS.filter((g) => counts.filter((c) => c[g]).length > 2);
  const none = LIVE_STATES.filter((s) => !s.hasPoints).map((s) => s.name);
  const chip = (lens, label, on = false, g = '') => `<button type="button" class="st-chip" data-lens="${lens}"${g ? ` data-group="${esc(g)}"` : ''} aria-pressed="${on}">${esc(label)}</button>`;
  return `<div class="picker" id="state-picker" data-lens="points">
    <div>
      <h2>Pick a state</h2>
      <p>Choose what matters to you and the map answers. Open a square for that state’s hunts, draw and deadlines.</p>
      <h3 id="pick-draw">The draw</h3>
      <div class="st-chips" role="group" aria-labelledby="pick-draw">${chip('points', 'Points or no points', true)}${chip('deadline', 'Next deadline')}</div>
      ${groups.length ? `<h3 id="pick-hunts">Where the hunts are</h3>
      <div class="st-chips" role="group" aria-labelledby="pick-hunts">${groups.map((g) => chip('species', cap(g), false, g)).join('')}</div>` : ''}
      <p class="pick-status" id="pick-status" role="status">${none.length ? `${esc(none.slice(0, -1).join(', '))} and ${esc(none[none.length - 1])} use no points in their drawings, so a first-time applicant starts level with everyone else.` : ''} The other ${esc(String(LIVE_STATES.length - none.length))} states use points in at least one draw.</p>
      <p class="pick-more" id="pick-more" hidden><a href="/hunts/">Hunt Explorer</a></p>
    </div>
    ${tileMap()}
  </div>`;
}

/** A state's card on /states/: the point system, how the deer or elk draw splits its tags, and its counts. */
function hubCard(s) {
  const c = stateCounts(s);
  const r = leadRow(s);
  const dates = openDeadlines(s.slug);
  const next = nextDate(dates, new Date().toISOString().slice(0, 10));
  const fixed = yearlyDeadline(s.slug);
  const deadline = fixed ? `${esc(fixed)} (no year printed)` : dates.length ? `<span class="st-next" data-dates="${datesAttr(dates)}">${esc(deadlineText(next))}</span>` : '';
  return `<article class="st-card" id="card-${esc(s.slug)}">
  <h3><span class="state-abbr" aria-hidden="true">${esc(s.abbr)}</span><a href="/${s.slug}/">${esc(s.name)}</a></h3>
  <span class="pill ${s.hasPoints ? 'pill-points' : 'pill-random'}">${esc(s.pointSystem)}</span>
  <div class="st-bar">${r ? `<p class="st-for">${esc([...new Set(r.species.filter((x) => /^(mule )?deer$|^elk$/i.test(x)))].map((x, i) => (i ? x : cap(x))).join(' and '))}: ${esc(r.name)}${WHO_WORDS[r.residency] ? ` (${esc(WHO_WORDS[r.residency].toLowerCase())})` : ''}</p>${splitHtml({ ...r, quotas: [] })}${[r.hunts1 && `Applies to: ${r.hunts1}.`, ...r.notes.filter((n) => n.length < 90)].filter(Boolean).map((n) => `<p class="dw-note">${verbatim(n)}</p>`).join('')}` : ''}</div>
  <dl class="st-facts">${[
    ['Hunts', c.hunts != null ? esc(num(c.hunts)) : 'Data Coming Soon'],
    ['Next draw deadline', deadline],
  ].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
</article>`;
}

const factCell = (s, key) => {
  const v = drawFact(s, key);
  return v ? esc(v) : `<span class="dl-none">Not in the ${esc(s.name)} summary: see <a href="/${s.slug}/#draw">${esc(s.name)}</a></span>`;
};

/** "How each state's draw works": one row per state, the profile's drawFacts in COMPARE_KEYS order. */
export function comparisonTable(states = LIVE_STATES, { id = 'compare', withPoints = true } = {}) {
  return `<div class="table-scroll"><table class="table table-compact table-stack ds-compare" id="${esc(id)}">
<thead><tr><th scope="col">State</th>${withPoints ? '<th scope="col">Point system</th>' : ''}${COMPARE_KEYS.map((k) => `<th scope="col">${esc(k)}</th>`).join('')}</tr></thead>
<tbody>${states
    .map((s) => `<tr data-state="${esc(s.slug)}"><th scope="row"><a href="/${s.slug}/">${esc(s.name)}</a></th>${withPoints ? `<td data-label="Point system">${esc(s.pointSystem)}</td>` : ''}${COMPARE_KEYS.map((k) => `<td data-label="${esc(k)}">${factCell(s, k)}</td>`).join('')}</tr>`)
    .join('\n')}</tbody></table></div>`;
}

function statesHub() {
  return {
    path: 'states/',
    title: 'States',
    description: `HuntPlan states: ${LIVE_STATES.map((s) => s.name).join(', ')}. Every state’s draw, points, hunts and deadlines from its own wildlife agency.`,
    styles: COMPARE_STYLES,
    get body() {
      return `${pageHead('States', 'Western states', `${esc(String(LIVE_STATES.length))} states, each its own system with its own draw rules. HuntPlan never forces one state’s logic onto another.`)}
<section class="section"><div class="wrap">
  ${statePicker()}
  <h2 class="h-sub" id="all">How each state gives out its tags</h2>
  <p>Each bar is a deer or elk draw open to nonresidents. Other species can work differently: ${linkIf('/draw-systems/', 'the <a href="/draw-systems/">draw systems page</a> has a bar for every one.')}</p>
  <div class="st-cards">${LIVE_STATES.map(hubCard).join('\n')}</div>
  <p class="small">“Next draw deadline” is the state’s next published date to apply for a draw open to nonresidents, with the species it covers. Hatched and striped parts have no exact percent published.</p>
  <p class="cta-row">${linkIf('/hunts/', '<a class="btn btn-accent" href="/hunts/">Find a hunt</a>')}${linkIf('/deadlines/', ' <a class="btn btn-ghost btn-ghost-dark" href="/deadlines/">Every deadline</a>')}${linkIf('/plan/', ' <a class="btn btn-ghost btn-ghost-dark" href="/plan/">Plan several states</a>')}</p>
  ${speciesByStateChart().replace('class="chart"', 'class="chart st-species"')}
  <h2 class="h-sub" id="how-each-state-draws">How each state’s draw works</h2>
  <p>The short version for each state, from each agency’s own rules. ${linkIf('/draw-systems/', 'The <a href="/draw-systems/">draw systems page</a> has every fact and the agency’s exact words.')}</p>
  ${comparisonTable(LIVE_STATES, { id: 'compare', withPoints: false })}
  ${disclaimerBlock()}
</div></section>
${UI_SCRIPTS}`;
    },
  };
}

function drawSystemsPage() {
  return {
    path: 'draw-systems/',
    title: 'Draw systems compared: points, splits and nonresident rules in every western state',
    description: `How the draw works in ${LIVE_STATES.map((s) => s.name).join(', ')}: point systems, how tags are split, choices and nonresident limits, in each agency’s own words.`,
    styles: COMPARE_STYLES,
    get body() {
      const sections = LIVE_STATES.map((s) => {
        const st = CROSS_STATE_SLUGS.includes(s.slug) ? westernState(s.slug) : null;
        const text = st && st.drawSystemsText ? drawSystemsHtml(st.drawSystemsText, sourceFilesOf(s.slug).files) : '';
        const oregon = s.slug === 'oregon';
        return `<section class="ds-state" id="${esc(s.slug)}" aria-labelledby="ds-h-${esc(s.slug)}">
  <h2 class="h-sub" id="ds-h-${esc(s.slug)}"><span class="state-abbr sm">${esc(s.abbr)}</span> ${esc(s.name)} <span class="small">· ${esc(s.agency)}</span></h2>
  <p class="pill ${s.hasPoints ? 'pill-points' : 'pill-random'}">${esc(s.pointSystem)}</p>
  <dl class="facts">${arr(s.drawFacts).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  ${
    text
      ? `<details class="ds-words"><summary>In ${esc(s.agencyShort)}’s own words</summary><div class="ds-text" data-verbatim>${text}</div><p class="small">Quoted from ${esc(s.agencyShort)}’s files as collected for HuntPlan; each quote names the file and page.</p></details>`
      : oregon
        ? `<p class="small">Oregon’s facts are the OR HuntPlan Guide’s summary of ODFW’s rules.${linkIf('/oregon/guide/draw-rules/', ' <a href="/oregon/guide/draw-rules/">Oregon draw rules, with ODFW’s own words →</a>')}</p>`
        : `<p class="small">${esc(s.agencyShort)}’s own words are not in this build.</p>`
  }
  <p>${linkIf(`/draw-systems/${s.slug}/`, `<a href="/draw-systems/${s.slug}/">How the ${esc(s.name)} draw works, step by step →</a> · `)}<a href="/${s.slug}/">${esc(s.name)} state page →</a></p>
</section>`;
      }).join('\n');
      return `${crumbs([['/', 'Home'], ['/states/', 'States'], ['/draw-systems/', 'Draw systems']])}
${pageHead('Draw systems', 'How each state’s draw works', 'Points, how tags are split, how many choices you get and what nonresidents can draw, state by state. Every line comes from the agency’s own rules; open a state to read them in the agency’s words.')}
<section class="section"><div class="wrap">
  <nav class="jump" aria-label="States">${LIVE_STATES.map((s) => `<a href="#${esc(s.slug)}">${esc(s.name)}</a>`).join('')}</nav>
  <h2 class="h-sub" id="splits">Who gets the tags</h2>
  <p>Pick your species and where you live. Each bar is all the tags in one kind of draw, split the way the agency publishes it.</p>
  ${splitBoard(LIVE_STATES)}
  <h2 class="h-sub" id="bonus">What a bonus point buys you</h2>
  <p>In a bonus-point draw nobody waits in line. Each point adds draw numbers to your application.</p>
  ${entriesChart(LIVE_STATES)}
  <h2 class="h-sub" id="compare-all">Side by side</h2>
  ${comparisonTable(LIVE_STATES, { id: 'compare', withPoints: true })}
  <p class="small">A cell that says “Not in the summary” means that state’s short summary has no line for it, not that the state has no rule: open the state for its full rules.</p>
  ${sections}
  ${disclaimerBlock()}
</div></section>
${UI_SCRIPTS}`;
    },
  };
}

export function pages() {
  return [statesHub(), drawSystemsPage(), ...westernEntries().map(westernStatePage)];
}

export default pages;
