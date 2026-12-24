// Hunt Finder — mounts on #hunt-finder (data-states='[{slug,name,abbr,hasPoints,species,source,agency,count}]').
// Searches every state at once: Oregon and Idaho from their app packs (/data/<state>/<year>.json, paid rows merged
// from /api/hunts when entitled) and the western states from /data/w/<slug>/index.json, each loaded only when that
// state is picked. Filter logic is public/js/finder-core.js (tested under node in tests/finder.test.mjs).
// Free filters read public fields only. Pro filters (draw chance at my points, points needed last year, harvest
// success, public land, trophy indicators) read paid figures that come only from the API for entitled users
// (/api/hunts for Oregon and Idaho, /api/w/finder for the western states); otherwise they show the Pro lock.
// A figure the agency doesn't publish is never read as zero: the hunt is left out of that filter and counted, or
// shown marked "Not published by <agency>" when the hunter asks to see those hunts too.
// Above the results sit live charts (finder-charts.js) of the hunts that match: season months, tag numbers, species or
// state. Each counts its hunts without its own filter, and pressing a bar sets that filter.
// Results are a sortable table on wide screens and cards on phones; ?view= keeps the hunter's own pick.
// Rendering: results are shown PAGE at a time ("Show more", count announced in the live region); filters and the
// number shown are kept in the URL so a refresh or a shared link comes back to the same place.

import {
  api, esc, getMe, initHeader, readJSONAttr, hasPaid, fmtNum, fmtPct,
  fmtResidency, fmtDate, fmtSeason, titleCase, debounce, setStatus, toast, focusEl, trapFocus,
  getCompare, setCompare, compareHref, COMPARE_MAX, sourceHTML, lockHTML, emptyHTML, signInHref, listFrom, isNum,
} from './lib.js';
import { loadStateHunts, loadHuntDetail, seasonText, appOddsFor, hasPaidDetail, targetPointsFor, loadWesternIndex, loadWesternFinderPaid } from './hunt-data.js';
import {
  MONTH_LABELS, WEAPONS, WEAPON_WORDS, RES_OPTIONS, KIND_OPTIONS, KIND_WORDS, YOUTH_OPTIONS, DEADLINE_OPTIONS, TROPHY_OPTIONS, SORTS, PAID_FILTERS,
  emptyFilters, parseFilters, filtersToParams, applyFilters, searchRows, sorterFor, speciesOptions, fromAppHunt, fromWesternRow,
  westernPaidView, nextDeadline, notPublishedBy, normCode, facetRows, monthTally, tally, tagFigures,
} from './finder-core.js';
import { drawCharts, monthsCard, splitCard, strip, stripAxis, tagRange, tagsCard } from './finder-charts.js';
import { getAdapter } from '/engine/index.js';
import { appFormatPercent } from '/engine/common.js';

const PAGE = 50;
// The sort buttons, and what each reads as when it is turned around by a second press.
const SORT_PILLS = ['code', 'name', 'season', 'tags', 'nrtags', 'deadline', 'chance'];
const SORT_TURNED = { code: 'Hunt code, last first', name: 'Hunt name, Z to A', season: 'Latest season start', tags: 'Fewest tags', nrtags: 'Fewest nonresident tags', deadline: 'Latest deadline', chance: 'Lowest draw chance' };
const root = document.getElementById('hunt-finder');
if (root) init(root);

/** Today in the hunter's time zone (YYYY-MM-DD), for "deadline soon". */
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function init(root) {
  initHeader();
  const states = readJSONAttr(root, 'data-states', []).filter((s) => s && s.slug);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const slugs = states.map((s) => s.slug);
  // Picked by default (no states in the link): the app states, as the finder always searched them.
  const defaultStates = states.filter((s) => s.source !== 'western').map((s) => s.slug);
  const mq = window.matchMedia('(min-width: 1024px)');
  const today = todayISO();

  const params = new URLSearchParams(location.search);
  const f = parseFilters(params, slugs);
  if (!f.states.length) f.states = defaultStates.length ? [...defaultStates] : slugs.slice(0, 1);
  let selectedId = params.get('hunt') || '';
  const pageCount = (v) => Math.max(PAGE, Math.ceil((Number(v) || 0) / PAGE) * PAGE);
  let shown = pageCount(params.get('show'));
  let view = ['table', 'cards'].includes(params.get('view')) ? params.get('view') : ''; // '' = by screen width
  const isTable = () => (view || (mq.matches ? 'table' : 'cards')) === 'table';
  let splitBy = 'species'; // what the third chart counts: 'species' | 'state'
  let splitAll = false;
  let inCompare = new Set();
  const loadedBy = new Map(); // slug → { kind, records: [F], r (app result) | index (western), entitled, paid, error }
  let flat = []; // [F] for the picked states (finder-core record shape)
  let byId = new Map(); // Oregon / Idaho hunt id → { h, r } (detail panel, compare)
  let rows = []; // current filtered + sorted results: [{ F, notes }]
  let outcome = { left: [], locked: {}, pending: 0 };
  let user = null;
  const saved = new Set();
  let lastTrigger = null;
  let releaseTrap = null;
  let loadSeq = 0;
  const details = new Map(); // hunt id → { status: 'loading'|'ok'|'error', hunt, paid, sources, error }
  const paidViews = new Map(); // F.key → Pro figures view

  const checks = (name, options, legend, hint = '') => `<fieldset class="hf-group" data-group="${name}">
      <legend>${legend}${hint ? ` <span class="hf-hint">${hint}</span>` : ''}</legend>
      <div class="hp-checks">${options.map(([v, label]) => `<label class="hp-check"><input type="checkbox" name="${name}" value="${esc(v)}"> ${esc(label)}</label>`).join('')}</div>
    </fieldset>`;
  const select = (name, label, options, any) => `<label>${label}<select name="${name}"><option value="">${any}</option>${Object.entries(options).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></label>`;
  const numberField = (name, label, { max = 100000, hint = '', unit = '' } = {}) => `<label>${label}<input name="${name}" type="number" min="0" max="${max}" inputmode="numeric"${hint ? ` aria-describedby="hf-${name}-hint"` : ''}>${hint ? `<span id="hf-${name}-hint" class="hf-hint">${hint}</span>` : ''}${unit ? `<span class="visually-hidden"> ${unit}</span>` : ''}</label>`;

  root.innerHTML = `
  <div class="hf">
    <a class="hf-skip" href="#hf-results">Skip the filters to the hunts</a>
    <form class="hf-filters" role="search" aria-label="Hunt search" novalidate>
      <label class="hf-code-field">Hunt code or name
        <input type="search" name="code" autocomplete="off" spellcheck="false" placeholder="e.g. a hunt code from the regulations" aria-describedby="hf-code-hint">
        <span id="hf-code-hint" class="hf-hint">Exact codes match first, then codes that start with what you type. Spaces and dashes are ignored.</span>
      </label>
      <label>Species<select name="species"><option value="">All species</option></select></label>
      ${select('res', 'Residency', RES_OPTIONS, 'Any residency')}
      <fieldset class="hf-group" data-group="states">
        <legend>States <span class="hf-hint">Each state’s hunts load when you pick it.</span></legend>
        <div class="hp-checks">${states.map((s) => `<label class="hp-check"><input type="checkbox" name="states" value="${esc(s.slug)}"> ${esc(s.name)}${s.count ? ` <span class="hf-hint">(${fmtNum(s.count)})</span>` : ''}</label>`).join('')}</div>
        <div class="hf-group-actions"><button type="button" class="hp-link-btn" data-states-all>Pick all ${states.length} states</button>${defaultStates.length ? `<button type="button" class="hp-link-btn" data-states-default>Only ${esc(defaultStates.map((s) => bySlug[s].name).join(' and '))}</button>` : ''}</div>
      </fieldset>
      ${checks('weapons', WEAPONS.map((w) => [w, titleCase(WEAPON_WORDS[w])]), 'Weapons', 'Pick every weapon you hunt with; you see hunts for any of them. Matched from each agency’s own weapon words.')}
      <details class="hf-group hf-adv">
        <summary>More filters <span class="hf-adv-n"></span></summary>
        <div class="hf-adv-grid">
          <label>Unit<input name="unit" list="hf-units" autocomplete="off" placeholder="Any unit"><datalist id="hf-units"></datalist></label>
          ${select('kind', 'Kind of hunt', KIND_OPTIONS, 'Any kind')}
          ${select('youth', 'Youth', YOUTH_OPTIONS, 'Youth and adult hunts')}
          ${select('deadline', 'Deadline', DEADLINE_OPTIONS, 'Any deadline')}
          ${numberField('minTags', 'At least this many tags')}
          ${numberField('maxTags', 'At most this many tags')}
          ${numberField('minNRTags', 'At least this many nonresident tags')}
        </div>
      ${checks('months', MONTH_LABELS.map((m, i) => [String(i + 1), m]), 'Season months', 'Hunts with a season day in any month you pick.')}
      <fieldset class="hf-group hf-pro" data-group="pro">
        <legend>Pro filters <span class="hf-hint">Agency figures only. A worked-out percent is labelled.</span></legend>
        <div class="hf-pro-fields">
          ${numberField('pts', 'Points I hold', { max: 40, hint: 'Draw chance is read at this point level.' })}
          ${numberField('minChance', 'Draw chance at my points, at least %', { max: 100 })}
          ${numberField('maxPtsNeeded', 'Points needed last year, at most', { max: 40 })}
          ${numberField('minHarvest', 'Harvest success, at least %', { max: 100 })}
          ${numberField('minPublic', 'Public land, at least %', { max: 100 })}
          ${select('trophy', 'Trophy indicators', TROPHY_OPTIONS, 'Any hunt')}
        </div>
        <div class="hf-pro-lock"></div>
      </fieldset>
      <label class="hp-check hf-unpublished"><input type="checkbox" name="unpublished"> Also show hunts where a filtered figure isn’t published (marked “Not published by …”)</label>
      </details>
    </form>
    <div class="hf-head"><p class="hf-count" id="hf-results" tabindex="-1" role="status" aria-live="polite"></p><div class="hf-chips"></div></div>
    <div class="hf-notices"></div>
    <section class="hf-glance" aria-labelledby="hf-glance-h" hidden><h2 class="visually-hidden" id="hf-glance-h">These hunts at a glance</h2><div class="hf-charts"></div></section>
    <div class="hf-tools" hidden>
      <div class="hf-sorts" role="group" aria-label="Sort hunts"></div>
      <div class="hf-switch hf-views" role="group" aria-label="Show hunts as"><button type="button" data-view="table">Table</button><button type="button" data-view="cards">Cards</button></div>
    </div>
    <div class="hf-prostrip"></div>
    <div class="hf-layout">
      <div class="hf-results"><h2 class="visually-hidden">Hunts</h2><div class="hf-tablewrap" hidden></div><ul class="hf-list" aria-label="Hunts"></ul>
        <div class="hf-more" hidden><button type="button" class="btn btn-sm hp-btn-forest" data-more></button></div></div>
      <aside class="hf-detail" aria-labelledby="hf-detail-title"></aside>
    </div>
    <div class="hf-comparebar" hidden></div>
  </div>`;

  const form = root.querySelector('.hf-filters');
  const list = root.querySelector('.hf-list');
  const tableWrap = root.querySelector('.hf-tablewrap');
  const layout = root.querySelector('.hf-layout');
  const adv = root.querySelector('.hf-adv');
  const chips = root.querySelector('.hf-chips');
  const glance = root.querySelector('.hf-glance');
  const charts = root.querySelector('.hf-charts');
  const tools = root.querySelector('.hf-tools');
  const sorts = root.querySelector('.hf-sorts');
  const proStrip = root.querySelector('.hf-prostrip');
  const count = root.querySelector('.hf-count');
  const notices = root.querySelector('.hf-notices');
  const detail = root.querySelector('.hf-detail');
  const bar = root.querySelector('.hf-comparebar');
  const more = root.querySelector('.hf-more');
  const proLock = root.querySelector('.hf-pro-lock');
  const el = (n) => form.elements.namedItem(n);
  const SCALARS = ['code', 'res', 'unit', 'kind', 'youth', 'deadline', 'minTags', 'maxTags', 'minNRTags', 'pts', 'minChance', 'maxPtsNeeded', 'minHarvest', 'minPublic', 'trophy'];
  const LISTS = ['states', 'weapons', 'months'];

  function writeForm() {
    for (const k of SCALARS) el(k).value = f[k];
    for (const k of LISTS) for (const cb of form.querySelectorAll(`input[name="${k}"]`)) cb.checked = f[k].map(String).includes(cb.value);
    el('unpublished').checked = !!f.unpublished;
  }
  writeForm();
  /** Filters set inside "More filters" (the points box alone filters nothing). */
  const advanced = () => ['unit', 'kind', 'youth', 'deadline', 'minNRTags', 'minChance', 'maxPtsNeeded', 'minHarvest', 'minPublic', 'trophy'].filter((k) => f[k] !== '').length + (f.minTags !== '' || f.maxTags !== '' ? 1 : 0) + (f.months.length ? 1 : 0) + (f.unpublished ? 1 : 0);
  adv.open = advanced() > (f.months.length ? 1 : 0); // months show in the chart, so they alone don't open it

  /* ---------------------------------------------------------- loading -- */

  const stateName = (slug) => (bySlug[slug] && bySlug[slug].name) || titleCase(slug);
  const agencyOf = (slug) => (bySlug[slug] && bySlug[slug].agency) || 'the agency';

  /** Load one state (once): app pack or western list, plus its Pro figures when this user is entitled. */
  async function loadState(slug) {
    if (loadedBy.has(slug)) return loadedBy.get(slug);
    const s = bySlug[slug];
    const p = (async () => {
      if (s.source === 'western') {
        const w = await loadWesternIndex(slug);
        if (w.kind !== 'ok') return { kind: w.kind, records: [], error: w.error };
        const info = { slug, name: s.name, agency: w.index.agency || s.agency, hasPoints: s.hasPoints };
        const records = w.index.hunts.filter((row) => row.current !== false).map((row) => fromWesternRow(row, w.index, info));
        const older = w.index.hunts.length - records.length;
        let paid = null;
        if (w.access === 'included') {
          const pr = await loadWesternFinderPaid(slug);
          if (pr.ok) paid = pr.hunts;
        }
        return { kind: 'ok', records, index: w.index, info, entitled: !!paid, paid, older };
      }
      const r = await loadStateHunts(slug);
      if (r.kind !== 'ok') return { kind: r.kind, records: [], error: r.error, r };
      const info = { slug, name: s.name, agency: s.agency, hasPoints: s.hasPoints };
      return { kind: 'ok', records: r.hunts.map((h) => Object.assign(fromAppHunt(h, info), { r })), r, info, entitled: !!r.entitled };
    })();
    loadedBy.set(slug, p);
    const v = await p;
    if (v.kind === 'unavailable') loadedBy.delete(slug); // "Try again" reloads it
    return v;
  }

  async function load() {
    const seq = ++loadSeq;
    if (!f.states.length) {
      flat = [];
      picked = [];
      byId = new Map();
      refreshOptions();
      render();
      return;
    }
    root.setAttribute('aria-busy', 'true');
    setStatus(count, `Loading ${f.states.length === 1 ? stateName(f.states[0]) : `${f.states.length} states’`} hunts…`);
    const results = await Promise.all(f.states.map((s) => loadState(s)));
    if (seq !== loadSeq) return; // a newer pick is loading
    picked = results.map((r, i) => ({ slug: f.states[i], ...r }));
    paidViews.clear();
    flat = results.flatMap((r) => r.records);
    byId = new Map(flat.filter((F) => F.source === 'app').map((F) => [F.id, { h: F.raw, r: F.r }]));
    root.removeAttribute('aria-busy');
    refreshOptions();
    render();
  }

  let picked = []; // loaded results for the picked states, in order: [{ slug, ...result }]

  const entitledFor = (slug) => !!(picked.find((x) => x.slug === slug) || {}).entitled;

  /** Pro figures for one hunt (western: its paid row; Oregon / Idaho: the paid rows /api/hunts merged in). */
  function paidFor(F) {
    if (paidViews.has(F.key)) return paidViews.get(F.key);
    let view = null;
    const st = picked.find((x) => x.slug === F.slug);
    if (st && st.entitled) {
      if (F.source === 'western') {
        const row = st.paid && st.paid[F.urlCode];
        view = row ? westernPaidView(row, st.info) : null;
      } else if (hasPaid(F.raw)) {
        view = appPaidView(F, st.info);
      }
    }
    paidViews.set(F.key, view);
    return view;
  }

  /** Oregon / Idaho Pro figures in the finder-core view shape, from the app's own odds and the paid rows. */
  function appPaidView(F, info) {
    const h = F.raw;
    const D = h.details || {};
    const agency = info.agency || 'the agency';
    return {
      chance: (res, pts) => {
        if (info.hasPoints && (pts === '' || pts === null || pts === undefined)) return { status: 'points_not_entered', pct: null, words: 'Enter your points to see your level.' };
        const o = appOddsFor(F.slug, h, res, info.hasPoints ? pts : 0);
        if (!o) return { status: 'not_published', pct: null, words: notPublishedBy(agency) };
        return { status: 'app', pct: isNum(o.odds) ? Math.round(o.odds * 1000) / 10 : null, appLabel: o.label, words: o.label };
      },
      low: (res) => {
        if (!info.hasPoints) return { skip: 'No preference point system' };
        const p = h.pointsDrawn && h.pointsDrawn[res === 'nonresident' ? 'nonresident' : 'resident'];
        return p && isNum(p.min) ? { value: p.min, year: h.year } : { skip: `${agency} prints no lowest point level drawn for this hunt` };
      },
      harvest: isNum(h.harvestSuccess) ? { value: Math.round(h.harvestSuccess * 1000) / 10, year: null } : { skip: notPublishedBy(agency) },
      publicLand: isNum(D.publicLandPercent) ? { value: D.publicLandPercent, label: D.publicLandText || null } : { skip: notPublishedBy(agency) },
      trophy: [D.bullCowRatio, D.buckDoeRatio].some((v) => v !== null && v !== undefined && v !== '' && v !== 'N/A')
        ? { designation: null, figures: [['Bull:cow ratio', D.bullCowRatio], ['Buck:doe ratio', D.buckDoeRatio]].filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== 'N/A').map(([kind, value]) => ({ kind, value })) }
        : { skip: notPublishedBy(agency) },
    };
  }

  function refreshOptions() {
    const opts = speciesOptions(flat);
    const sp = el('species');
    const vals = f.species && !opts.some((o) => o.value === f.species) ? [...opts, { value: f.species, count: 0 }] : opts;
    sp.innerHTML = '<option value="">All species</option>' + vals.map((o) => `<option value="${esc(o.value)}">${esc(titleCase(o.value))}</option>`).join('');
    sp.value = f.species;
    root.querySelector('#hf-units').innerHTML = uniq(flat.flatMap((F) => F.units)).slice(0, 2000).map((u) => `<option value="${esc(u)}">`).join('');
    renderSortOptions();
    renderProLock();
  }

  let sortKeys = Object.keys(SORTS);
  function renderSortOptions() {
    const anyDeadline = flat.some((F) => F.deadlines.length);
    const anyPaid = f.states.some(entitledFor);
    sortKeys = Object.keys(SORTS).filter((k) => (k !== 'deadline' || anyDeadline) && (k !== 'chance' || anyPaid) && (k !== 'nrtags' || flat.some((F) => F.tags.NR !== null)));
    if (!sortKeys.includes(f.sort)) { f.sort = 'code'; f.dir = ''; }
  }

  /** Pro filters: usable when this user's access loads Pro figures for at least one picked state. */
  let lockKey = null;
  function renderProLock() {
    const open = f.states.filter(entitledFor);
    const key = `${f.states.join()}|${open.join()}`;
    if (key === lockKey) return;
    lockKey = key;
    const fields = root.querySelectorAll('.hf-pro-fields input, .hf-pro-fields select');
    fields.forEach((x) => { x.disabled = !open.length; });
    if (!open.length) {
      for (const k of ['pts', ...PAID_FILTERS]) f[k] = '';
      for (const k of ['pts', ...PAID_FILTERS]) el(k).value = '';
      proLock.innerHTML = lockHTML('', { compact: true }).replace('<strong>Subscription required</strong>', '<strong>Subscription required</strong><span>Draw chance at your points, points needed last year, harvest success, public land and trophy indicators.</span>');
    } else {
      const locked = f.states.filter((s) => !entitledFor(s));
      proLock.innerHTML = locked.length ? `<p class="hf-hint">Pro filters read ${esc(open.map(stateName).join(', '))}. ${esc(locked.map(stateName).join(', '))} ${locked.length === 1 ? 'is' : 'are'} not in your plan, so ${locked.length === 1 ? 'its' : 'their'} hunts are left out while a Pro filter is on.</p>` : '';
    }
  }

  /* ------------------------------------------------------- filtering -- */

  function results() {
    const ctx = { today, entitled: entitledFor, paid: paidFor };
    const out = applyFilters(flat, f, ctx);
    outcome = out;
    drawGlance(ctx, out.rows);
    return searchRows(out.rows, f.code, sorterFor(f, ctx));
  }

  /** The live charts: redrawn from the same rows on every change. */
  function drawGlance(ctx, kept) {
    glance.hidden = !flat.length;
    if (!flat.length) { charts.innerHTML = ''; return; }
    const bySpecies = tally(facetRows(flat, f, ctx, ['species'], kept), (F) => F.group).map((x) => ({ ...x, name: cap(x.key) }));
    const loaded = picked.filter((r) => r.kind === 'ok').map((r) => r.slug);
    const n = new Map(tally(searchRows(kept, f.code), (F) => F.slug).map((x) => [x.key, x.value]));
    const byState = loaded.map((slug) => ({ key: slug, name: stateName(slug), value: n.get(slug) || 0 })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
    drawCharts(charts, monthsCard(monthTally(facetRows(flat, f, ctx, ['months'], kept)), f.months)
      + tagsCard(tagFigures(facetRows(flat, f, ctx, ['minTags', 'maxTags'], kept)), f.minTags, f.maxTags)
      + splitCard({ species: bySpecies, states: byState, by: splitBy, all: splitAll, pickedSpecies: f.species }));
  }

  /* ---------------------------------------------------------- render -- */

  function render() {
    renderProLock();
    inCompare = new Set(getCompare().map((x) => x.id));
    rows = results();
    renderNotices();
    const total = flat.length;
    if (selectedId && !byId.has(selectedId)) selectedId = '';
    if (!f.states.length) {
      list.innerHTML = `<li class="hf-none">${emptyHTML('Pick a state', 'Tick one or more states above to search their hunts.')}</li>`;
      setStatus(count, 'No states picked');
    } else if (!total) {
      list.innerHTML = '';
      setStatus(count, picked.every((r) => r.kind === 'unavailable') ? 'Data unavailable' : 'Data Coming Soon');
    } else if (!rows.length) {
      const others = states.filter((s) => !f.states.includes(s.slug));
      const hint = others.length && f.code ? ` <button type="button" class="hp-link-btn" data-states-all>Search all ${states.length} states</button>` : '';
      list.innerHTML = `<li class="hf-none">${emptyHTML('No hunts match these filters', `Try a shorter hunt code, a different unit or clear a filter.${hint}`)}</li>`;
      setStatus(count, 'No hunts match these filters');
    } else {
      list.innerHTML = isTable() ? '' : rows.slice(0, shown).map(itemFor).join('');
      setStatus(count, countText());
    }
    renderTable();
    renderTools();
    renderMore();
    if (!selectedId && mq.matches && rows.length && f.code && rows[0].F.source === 'app' && normCode(rows[0].F.code) === normCode(f.code)) selectedId = rows[0].F.id;
    renderDetail(false);
    renderBar();
    syncURL();
  }

  /* The table: one line a hunt, every column sortable, the season drawn on one July-to-June line. */
  function renderTable() {
    const on = rows.length > 0 && isTable();
    tableWrap.hidden = !on;
    list.hidden = on;
    if (!on) { tableWrap.innerHTML = ''; return; }
    const back = tableWrap.contains(document.activeElement) && document.activeElement.dataset.sort;
    const cols = [['code', 'Code'], ['name', 'Hunt'], ...(f.states.length > 1 ? [['state', 'State']] : []), ['species', 'Species and weapon', 'hf-opt'], ['season', 'Season'], ['tags', 'Tags', 'hf-num'],
      ...(sortKeys.includes('nrtags') ? [['nrtags', 'Nonresident tags', 'hf-num hf-opt']] : []), ...(sortKeys.includes('deadline') ? [['deadline', 'Next deadline', 'hf-opt']] : []), ...(sortKeys.includes('chance') ? [['chance', 'Draw chance', 'hf-num']] : [])];
    const DOWN = ['tags', 'nrtags', 'chance']; // these start with the largest
    const th = ([k, label, cls = '']) => {
      const active = f.sort === k;
      const down = DOWN.includes(k) !== (f.dir === 'rev');
      return `<th scope="col" class="${cls}"${active ? ` aria-sort="${down ? 'descending' : 'ascending'}"` : ''}><button type="button" data-sort="${k}">${label}<span class="hf-arrow" aria-hidden="true">${active ? (down ? '↓' : '↑') : '↕'}</span></button>${k === 'season' ? stripAxis(true) : ''}</th>`;
    };
    tableWrap.innerHTML = `<table class="hf-table"><caption class="visually-hidden">Hunts that match your filters. The column buttons sort.</caption><thead><tr>${cols.map(th).join('')}<th scope="col">Compare</th></tr></thead><tbody>${rows.slice(0, shown).map(rowFor).join('')}</tbody></table>`;
    if (back) { const b = tableWrap.querySelector(`[data-sort="${back}"]`); if (b) b.focus({ preventScroll: true }); }
  }

  const none = (text) => `<span class="hp-locked-cell">${text}</span>`;
  function rowFor({ F, notes }) {
    const western = F.source === 'western';
    const name = western
      ? `<a class="hf-open" href="${esc(F.href)}">${esc(F.name)}</a>`
      : `<button type="button" class="hf-open" data-open="${esc(F.id)}">${esc(F.name)}</button>`;
    const tags = western ? tagCell(F.tags.total, F, 0, true) : (tagsText(F.raw) === '—' ? none('Not listed') : tagsText(F.raw));
    const nr = F.open.NR === false ? none('Not open') : western ? tagCell(F.tags.NR, F, 2, true) : isNum(F.tags.NR) ? fmtNum(F.tags.NR) : none('Not listed');
    const units = F.units.length ? `Unit${F.units.length > 1 ? 's' : ''} ${F.units.slice(0, 4).join(', ')}${F.units.length > 4 ? ` and ${F.units.length - 4} more` : ''}` : '';
    const chance = () => {
      if (!entitledFor(F.slug)) return none('Pro');
      const P = paidFor(F);
      const c = P ? P.chance(resKey() === 'nonresident' ? 'nonresident' : 'resident', f.pts) : null;
      if (c && isNum(c.pct)) return `${esc(c.pct)}%${c.label ? ` <abbr class="small" title="${esc(c.label)}">worked out</abbr>` : ''}`;
      return none(c && c.status === 'points_not_entered' ? 'Enter your points' : c && c.appLabel ? esc(c.appLabel) : 'Not published');
    };
    return `<tr class="hf-row${F.id === selectedId ? ' is-selected' : ''}" data-id="${esc(F.id)}">
      <td><span class="hp-code">${esc(F.code)}</span></td>
      <th scope="row">${name}${units ? `<span class="hf-sub">${esc(units)}</span>` : ''}${F.youth ? '<span class="pill">Youth only</span>' : ''}${notesHTML(notes)}</th>
      ${f.states.length > 1 ? `<td>${esc(stateName(F.slug))}</td>` : ''}
      <td class="hf-opt">${esc(titleCase(F.species))}<span class="hf-sub">${F.weaponText ? esc(titleCase(F.weaponText)) : 'Weapon not published'}</span></td>
      <td class="hf-c-season">${strip(F.ranges)}<span class="hf-sub">${esc(western ? westernSeason(F) : seasonText(F.raw))}</span></td>
      <td class="hf-num">${tags}</td>
      ${sortKeys.includes('nrtags') ? `<td class="hf-num hf-opt">${nr}</td>` : ''}
      ${sortKeys.includes('deadline') ? `<td class="hf-opt">${western ? deadlineText(F, true) : '<a href="/deadlines/">See calendar</a>'}</td>` : ''}
      ${sortKeys.includes('chance') ? `<td class="hf-num">${chance()}</td>` : ''}
      <td>${compareBox(F.id, F.slug, F.name, true)}</td>
    </tr>`;
  }

  function compareBox(id, slug, name, quiet = false) {
    return `<label class="hp-check hf-cmp"><input type="checkbox" data-compare="${esc(id)}" data-state="${esc(slug)}"${inCompare.has(id) ? ' checked' : ''}> <span${quiet ? ' class="visually-hidden"' : ''}>Compare<span class="visually-hidden"> ${esc(name)}</span></span></label>`;
  }

  /** Sort buttons, the table / cards switch, the active filters and the one Pro line. */
  function renderTools() {
    tools.hidden = !rows.length;
    const table = isTable();
    const back = sorts.contains(document.activeElement) && document.activeElement.dataset.sort;
    sorts.innerHTML = table ? '<p class="hf-hint">Press a column heading to sort. Press it again to turn it around.</p>'
      : SORT_PILLS.filter((k) => sortKeys.includes(k)).map((k) => {
        const on = f.sort === k;
        return `<button type="button" class="hf-pill" data-sort="${k}" aria-pressed="${on}">${esc(on && f.dir === 'rev' ? SORT_TURNED[k] : SORTS[k])}${on ? ' <span aria-hidden="true">⇅</span>' : ''}</button>`;
      }).join('');
    if (back) { const b = sorts.querySelector(`[data-sort="${back}"]`); if (b) b.focus({ preventScroll: true }); }
    root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.view === 'table') === table)));

    const chip = (key, text, value = '') => `<button type="button" class="hf-chip" data-unset="${key}" data-value="${esc(value)}"><span class="visually-hidden">Remove filter: </span>${esc(text)} <span aria-hidden="true">×</span></button>`;
    const tagWords = f.minTags !== '' && f.maxTags !== '' ? `${f.minTags} to ${f.maxTags} tags` : f.minTags !== '' ? `${f.minTags} or more tags` : f.maxTags !== '' ? `${f.maxTags} or fewer tags` : '';
    const items = [
      f.code.trim() && chip('code', `“${f.code.trim()}”`), f.species && chip('species', cap(f.species)), f.res && chip('res', RES_OPTIONS[f.res]),
      ...f.weapons.map((w) => chip('weapons', titleCase(WEAPON_WORDS[w]), w)), ...f.months.map((m) => chip('months', MONTH_LABELS[m - 1], String(m))),
      f.unit.trim() && chip('unit', `Unit ${f.unit.trim()}`), f.kind && chip('kind', KIND_OPTIONS[f.kind]), f.youth && chip('youth', YOUTH_OPTIONS[f.youth]), f.deadline && chip('deadline', DEADLINE_OPTIONS[f.deadline]),
      tagWords && chip('tags', tagWords), f.minNRTags !== '' && chip('minNRTags', `${f.minNRTags} or more nonresident tags`),
      f.minChance !== '' && chip('minChance', `Draw chance ${f.minChance}% or better`), f.maxPtsNeeded !== '' && chip('maxPtsNeeded', `${f.maxPtsNeeded} points or fewer needed`),
      f.minHarvest !== '' && chip('minHarvest', `Harvest success ${f.minHarvest}% or better`), f.minPublic !== '' && chip('minPublic', `Public land ${f.minPublic}% or more`), f.trophy && chip('trophy', TROPHY_OPTIONS[f.trophy]),
    ].filter(Boolean);
    chips.innerHTML = items.length ? `${items.join('')}<button type="button" class="hp-link-btn" data-clear-filters>Clear filters</button>` : '';
    const n = advanced();
    root.querySelector('.hf-adv-n').textContent = n ? `(${n} on)` : '';
    const locked = f.states.filter((x) => !entitledFor(x));
    proStrip.innerHTML = rows.length && locked.length ? `<p>Every figure shown here is free. ${locked.length === f.states.length ? 'Draw odds, applicants and draw history' : `${esc(locked.map(stateName).join(', '))} draw odds, applicants and draw history`} come with Pro. <a href="/pricing/">See plans</a></p>` : '';
  }

  function renderNotices() {
    const parts = [];
    for (const r of picked) {
      const s = bySlug[r.slug];
      if (!s) continue;
      const badge = s.hasPoints ? '' : '<span class="pill pill-random">No Preference Point System</span>';
      if (r.kind === 'coming-soon') parts.push(`<div class="hf-notice"><span class="pill pill-soon">Data Coming Soon</span> <strong>${esc(s.name)}</strong> ${badge}<span>Hunts appear once the data year is verified against official ${esc(s.name)} sources.</span></div>`);
      else if (r.kind === 'unavailable') parts.push(`<div class="hf-notice hf-notice-error"><strong>${esc(s.name)}: Data unavailable.</strong> <span>${esc(r.error || '')}</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-retry>Try again</button></div>`);
      else if (f.states.length === 1 && !s.hasPoints) parts.push(`<div class="hf-notice"><span class="pill pill-random">No Preference Point System</span> <span>${esc(s.name)} hunts are drawn at random. HuntPlan never shows points for ${esc(s.name)}.</span></div>`);
      if (r.older) parts.push(`<div class="hf-notice"><strong>${esc(s.name)}</strong> <span>${fmtNum(r.older)} older ${esc(s.name)} hunt numbers (kept for their draw history) are not searched here. They are on the ${esc(s.name)} hunt list.</span></div>`);
    }
    const locked = Object.entries(outcome.locked);
    if (locked.length) {
      parts.push(`<div class="hf-notice"><strong>Pro filters are on.</strong> <span>${locked.map(([slug, n]) => `${fmtNum(n)} ${esc(stateName(slug))}`).join(', ')} hunts are left out: their Pro figures come with a subscription.</span></div>`);
    }
    if (outcome.left.length) {
      const groups = new Map();
      for (const x of outcome.left) {
        const k = `${x.key}|${x.slug}`;
        if (!groups.has(k)) groups.set(k, { label: x.label, slug: x.slug, count: 0, reasons: [] });
        const g = groups.get(k);
        g.count += x.count;
        g.reasons.push(x);
      }
      const items = [...groups.values()].map((g) => {
        g.reasons.sort((a, b) => b.count - a.count);
        const top = g.reasons.slice(0, 3).map((x) => `${esc(x.reason)}${g.reasons.length > 1 ? ` (${fmtNum(x.count)})` : ''}`).join('; ');
        return `<li>${fmtNum(g.count)} ${esc(stateName(g.slug))} ${g.count === 1 ? 'hunt' : 'hunts'}, ${esc(g.label.toLowerCase())}: ${top}${g.reasons.length > 3 ? '; …' : ''}</li>`;
      });
      const n = outcome.left.reduce((a, x) => a + x.count, 0);
      parts.push(`<div class="hf-notice"><details class="hf-left"><summary>${f.unpublished ? `${fmtNum(n)} hunts shown without a figure a filter reads` : `${fmtNum(n)} hunts left out: the figure a filter reads isn’t published`}</summary><ul>${items.join('')}</ul></details>
        <button type="button" class="btn btn-sm hp-btn-quiet" data-unpublished>${f.unpublished ? 'Hide them' : 'Show them too'}</button></div>`);
    }
    notices.innerHTML = parts.join('');
  }

  function countText() {
    const n = rows.length;
    const where = f.states.length === 1 ? ` in ${stateName(f.states[0])}` : ` in ${f.states.length} states`;
    const base = `${n.toLocaleString('en-US')} ${n === 1 ? 'hunt' : 'hunts'}${where}${f.code ? ` for “${f.code.trim()}”` : ''}`;
    return n > shown ? `${base} · showing ${Math.min(shown, n).toLocaleString('en-US')}` : base;
  }

  function renderMore() {
    const left = rows.length - Math.min(shown, rows.length);
    more.hidden = left <= 0;
    if (left > 0) more.firstElementChild.textContent = `Show ${Math.min(PAGE, left)} more (${left.toLocaleString('en-US')} not shown)`;
  }

  /** Append the next page without re-rendering what is already on screen; focus moves to the first new hunt. */
  function showMore() {
    const box = isTable() ? tableWrap.querySelector('tbody') : list;
    const from = box.children.length;
    shown = pageCount(from + PAGE);
    const next = rows.slice(from, shown);
    if (!next.length) return;
    box.insertAdjacentHTML('beforeend', next.map(isTable() ? rowFor : itemFor).join(''));
    setStatus(count, countText());
    renderMore();
    syncURL();
    const first = box.children[from] && box.children[from].querySelector('.hf-open');
    if (first) first.focus({ preventScroll: false });
  }

  const resKey = () => (f.res === 'closed-nr' ? 'nonresident' : f.res);
  const itemFor = ({ F, notes }) => (F.source === 'western' ? westernItemHTML(F, notes) : itemHTML(F, notes));

  const notesHTML = (notes) => (notes && notes.length ? `<ul class="hf-flags">${notes.map((n) => `<li><strong>${esc(n.label)}:</strong> ${esc(n.reason)}</li>`).join('')}</ul>` : '');

  function westernSeason(F) {
    const s = F.raw.season || [];
    const dated = s.filter((x) => x.open || x.close);
    return dated.length ? dated.map((x) => fmtSeason(x.open, x.close)).join('; ') : `Season dates ${notPublishedBy(F.agency).toLowerCase()}`;
  }
  // A hunt's tag figure; else the agency's word ("Unlimited"); else each line's own figure when the lines differ.
  const tagCell = (v, F, i = 0, short = false) => {
    if (isNum(v)) return fmtNum(v);
    if (i === 0 && F.tags.printed) return esc(F.tags.printed);
    const by = [...new Set(((F.tags && F.tags.lines) || []).map((l) => l[i]).filter(isNum))];
    if (by.length) return `${by.map(fmtNum).join(' / ')} <span class="small">(differs by line)</span>`;
    return `<span class="hp-locked-cell">${esc(short ? 'Not published' : notPublishedBy(F.agency))}</span>`;
  };

  function deadlineText(F, short = false) {
    const res = f.res === 'resident' ? 'resident' : f.res ? 'nonresident' : '';
    const next = nextDeadline(F, res, today);
    if (next) return `${esc(fmtDate(next.close))}${next.closeTime ? ` <span class="small">${esc(next.closeTime)}</span>` : ''}`;
    const dated = F.deadlines.filter((d) => d.close);
    if (dated.length) return `<span class="hp-locked-cell">Closed ${esc(fmtDate(dated.map((d) => d.close).sort().pop()))}</span>`;
    return `<span class="hp-locked-cell">${esc(F.deadlines.length ? (short ? 'Not published' : notPublishedBy(F.agency)) : 'No application')}</span>`;
  }

  const kindLabel = (k) => KIND_WORDS[k] || (k ? titleCase(k) : 'Kind not stated');

  function westernPaidHTML(F) {
    const s = bySlug[F.slug] || {};
    if (!entitledFor(F.slug)) return '';
    const P = paidFor(F);
    if (!P) return `<p class="small">${esc(notPublishedBy(F.agency))}</p>`;
    const res = f.res === 'nonresident' || f.res === 'closed-nr' ? 'nonresident' : 'resident';
    const c = P.chance(res, f.pts);
    const chance = c && isNum(c.pct) ? `${esc(c.pct)}%${c.label ? ` <abbr class="small" title="${esc(c.label)}">worked out</abbr>` : ''}` : `<span class="hp-locked-cell">${esc(c ? (c.status === 'points_not_entered' ? 'Enter your points' : notPublishedBy(F.agency)) : notPublishedBy(F.agency))}</span>`;
    const low = P.low(res);
    const hs = P.harvest;
    const pts = Number(f.pts) || 0;
    return `<dl class="hf-stats">
      <div><dt>${res === 'nonresident' ? 'NR ' : ''}${s.hasPoints ? `Draw chance at ${f.pts === '' ? 'your' : pts} pt${pts === 1 ? '' : 's'}` : 'Draw chance'}</dt><dd>${chance}</dd></div>
      ${s.hasPoints ? `<div><dt>Points needed last year</dt><dd>${low.printed ? esc(low.printed) : low.skip ? `<span class="hp-locked-cell">${esc(notPublishedBy(F.agency))}</span>` : esc(low.value)}</dd></div>` : ''}
      <div><dt>Harvest success</dt><dd>${hs.skip ? `<span class="hp-locked-cell">${esc(notPublishedBy(F.agency))}</span>` : `${esc(hs.value)}%${hs.year ? ` <span class="small">(${esc(hs.year)})</span>` : ''}`}</dd></div>
    </dl>${c && c.words ? `<p class="hf-hint">${esc(c.words)}${c.label ? ` ${esc(c.label)}` : ''}</p>` : ''}`;
  }

  function westernItemHTML(F, notes) {
    const s = bySlug[F.slug] || {};
    const nrClosed = F.open.NR === false;
    return `<li class="hf-item" data-id="${esc(F.id)}">
      <div class="hf-item-top">
        <span class="hp-code">${esc(F.code)}</span>
        <span class="hf-state">${esc(stateName(F.slug))}</span>
        <span class="pill">${esc(kindLabel(F.kind))}</span>
        ${s.hasPoints === false ? '<span class="pill pill-random">No Preference Point System</span>' : ''}
        ${F.youth ? '<span class="pill">Youth only</span>' : ''}
      </div>
      <h3 class="hf-name"><a class="hf-open" href="${esc(F.href)}">${esc(F.name)}</a></h3>
      <p class="hf-meta">${[titleCase(F.species), F.weaponText ? titleCase(F.weaponText) : `Weapon ${notPublishedBy(F.agency).toLowerCase()}`, F.units.length ? `Unit${F.units.length > 1 ? 's' : ''} ${F.units.slice(0, 12).join(', ')}${F.units.length > 12 ? ` and ${F.units.length - 12} more` : ''}` : ''].filter(Boolean).map(esc).join(' · ')}</p>
      ${strip(F.ranges)}<p class="hf-season">${esc(westernSeason(F))}</p>
      <dl class="hf-stats">
        <div><dt>Tags</dt><dd>${tagCell(F.tags.total, F)}</dd></div>
        <div><dt>Nonresident tags</dt><dd>${nrClosed ? (F.closedNR === true ? 'Closed to nonresidents' : 'Not open to nonresidents') : tagCell(F.tags.NR, F, 2)}</dd></div>
        <div><dt>Next deadline</dt><dd>${deadlineText(F)}</dd></div>
      </dl>
      ${westernPaidHTML(F)}
      ${notesHTML(notes)}
      <p class="hp-prov">Data year ${esc(F.year || '—')} · Source: ${esc(F.agency)} · <a href="${esc(F.href)}">Hunt page with the agency’s lines</a></p>
      <div class="hf-actions">${compareBox(F.id, F.slug, F.name)}${saveButton({ id: F.id })}</div>
    </li>`;
  }

  // A result card names its first source; the rest fold behind "N more" (the hunt details list every one).
  function sourceShortHTML(h, sources) {
    const ids = Array.isArray(h.sourceIds) ? h.sourceIds : [];
    if (ids.length <= 2) return sourceHTML(h, sources);
    const rest = ids.slice(1);
    return `${sourceHTML({ sourceIds: ids.slice(0, 1) }, sources)} <details class="hp-src-more"><summary>and ${rest.length} more sources</summary>${sourceHTML({ sourceIds: rest }, sources)}</details>`;
  }

  function itemHTML(F, notes) {
    const h = F.raw;
    const r = F.r;
    const s = bySlug[r.state] || {};
    const paid = hasPaid(h);
    const o = oddsOf(r.state, h);
    const tp = s.hasPoints ? targetPointsFor(h, resKey() || 'resident') : null;
    return `<li class="hf-item${h.id === selectedId ? ' is-selected' : ''}" data-id="${esc(h.id)}">
      <div class="hf-item-top">
        <span class="hp-code">${esc(h.huntCode)}</span>
        <span class="hf-state">${esc(stateName(r.state))}</span>
        ${s.hasPoints === false ? '<span class="pill pill-random">No Preference Point System</span>' : ''}
      </div>
      <h3 class="hf-name"><button type="button" class="hf-open" data-open="${esc(h.id)}">${esc(h.name || h.huntCode)}</button></h3>
      <p class="hf-meta">${[titleCase(h.species), titleCase(h.weapon), fmtResidency(h.residency), unitsText(h)].filter(Boolean).map(esc).join(' · ')}</p>
      ${strip(F.ranges)}<p class="hf-season">${esc(seasonText(h))}</p>
      ${paid ? `<dl class="hf-stats">
          <div><dt>Tags</dt><dd>${tagsText(h)}</dd></div>
          <div><dt>${esc(oddsHeading(s))}</dt><dd>${o ? esc(o.label) : 'Data unavailable'}</dd></div>
          ${s.hasPoints ? `<div><dt>Target points</dt><dd>${tp === null ? esc((h.appOdds && h.appOdds.targetLabel) || '—') : tp}</dd></div>` : `<div><dt>Applicants${resKey() ? ` (${fmtResidency(resKey()).toLowerCase()})` : ''}</dt><dd>${fmtNum(h.applicants && h.applicants[resKey() || 'total'])}</dd></div>`}
        </dl>` : `${isNum(h.tags) || tagsText(h) !== '—' ? `<dl class="hf-stats"><div><dt>Tags</dt><dd>${tagsText(h)}</dd></div></dl>` : ''}`}
      ${notesHTML(notes)}
      <p class="hp-prov">Data year ${esc(h.year || r.year || '—')} · Source: ${sourceShortHTML(h, r.sources)}</p>
      <div class="hf-actions">
        ${compareBox(h.id, r.state, h.name || h.huntCode)}
        ${saveButton(h)}
      </div>
    </li>`;
  }

  /** The app's odds for this hunt at the filter's residency and points (null when no paid data is loaded). */
  function oddsOf(slug, h) {
    const st = bySlug[slug] || {};
    return appOddsFor(slug, h, resKey() || 'resident', st.hasPoints ? f.pts : 0);
  }
  function oddsHeading(s) {
    const who = resKey() === 'nonresident' ? 'NR ' : '';
    return s.hasPoints ? `${who}Odds at ${Number(f.pts) || 0} pt${Number(f.pts) === 1 ? '' : 's'}` : `${who}Draw odds`;
  }
  /** The newest tagsAuthorized<year> key in the app record (tag counts are free). */
  const tagKey = (d) => Object.keys(d).filter((k) => /^tagsAuthorized\d{4}$/.test(k)).sort().pop();
  /** The hunt's tag count as a number (free data), or null when the agency figure isn't a plain number. */
  function tagNum(h) {
    if (isNum(h.tags)) return h.tags;
    const d = h.details || {};
    const key = tagKey(d);
    const v = key && d[key] !== null && d[key] !== '' ? Number(d[key]) : NaN;
    return Number.isFinite(v) ? v : null;
  }
  function tagsText(h) {
    if (isNum(h.tags)) return fmtNum(h.tags);
    const d = h.details || {};
    const key = tagKey(d);
    return key && d[key] !== null && d[key] !== undefined && d[key] !== '' ? esc(d[key]) : '—';
  }

  const unitsText = (h) => (h.units && h.units.length ? `Unit${h.units.length > 1 ? 's' : ''} ${h.units.join(', ')}` : '');

  function saveButton(h) {
    return `<span class="hp-save-slot" data-save-slot="${esc(h.id)}">${saveInner(h)}</span>`;
  }
  function saveInner(h) {
    if (!user) return `<a class="hp-link-btn" href="${esc(signInHref())}">Sign in to save</a>`;
    const on = saved.has(h.id);
    return `<button type="button" class="btn btn-sm ${on ? 'hp-btn-quiet' : 'hp-btn-forest'}" data-save="${esc(h.id)}" aria-pressed="${on}">${on ? 'Saved' : 'Save hunt'}</button>`;
  }

  function findHunt(id) {
    return byId.get(id);
  }

  function renderDetail(moveFocus) {
    const modal = !mq.matches;
    const found = selectedId && findHunt(selectedId);
    if (!found) {
      detail.classList.remove('is-open');
      detail.removeAttribute('role');
      detail.removeAttribute('aria-modal');
      document.body.classList.remove('hp-noscroll');
      if (releaseTrap) { releaseTrap(); releaseTrap = null; }
      detail.hidden = true;
      detail.innerHTML = '';
      layout.classList.remove('has-detail');
      return;
    }
    const { h, r } = found;
    const s = bySlug[r.state] || {};
    if (!details.has(h.id)) {
      details.set(h.id, { status: 'loading' });
      loadHuntDetail(r.state, h).then((d) => {
        details.set(h.id, d.ok ? { status: 'ok', ...d } : { status: 'error', error: d.error });
        if (selectedId === h.id) {
          const had = detail.contains(document.activeElement);
          detail.innerHTML = detailHTML(h, r, s, !mq.matches);
          if (had) focusEl(detail.querySelector('#hf-detail-title'), { preventScroll: true });
        }
      });
    }
    detail.hidden = false;
    layout.classList.add('has-detail');
    detail.innerHTML = detailHTML(h, r, s, modal);
    detail.classList.add('is-open');
    if (modal) {
      detail.setAttribute('role', 'dialog');
      detail.setAttribute('aria-modal', 'true');
      document.body.classList.add('hp-noscroll');
      if (!releaseTrap) releaseTrap = trapFocus(detail);
    } else {
      detail.removeAttribute('role');
      detail.removeAttribute('aria-modal');
      document.body.classList.remove('hp-noscroll');
      if (releaseTrap) { releaseTrap(); releaseTrap = null; }
    }
    if (moveFocus) focusEl(detail.querySelector('#hf-detail-title'), { preventScroll: !modal });
  }

  function detailHTML(h0, r, s, modal) {
    const d = details.get(h0.id) || { status: 'loading' };
    // The full record from /api/hunt (public fields always; paid when entitled) over the list row.
    const h = d.status === 'ok' && d.hunt ? { ...h0, ...d.hunt, appOdds: d.hunt.appOdds || h0.appOdds } : h0;
    const paid = hasPaid(h);
    const D = h.details || {};
    const facts = [
      ['Official hunt code', `<span class="hp-code">${esc(h.huntCode)}</span>`],
      ['State', esc(s.name || titleCase(r.state))],
      ['Data year', esc(h.year || r.year || '—')],
      ['Species', esc(titleCase(h.species))],
      ['Weapon', esc(titleCase(h.weapon))],
      ['Residency', esc(fmtResidency(h.residency))],
      ['Unit(s)', esc((h.units || []).join(', ') || '—')],
      ['Season', esc(seasonText(h))],
      ['Bag limit', esc(h.bagLimit || D.bagLimit || '—')],
      ['Tags', tagsText(h)],
    ];
    if (D.regulationPage) facts.push(['Regulations page', esc(D.regulationPage)]);
    if (s.hasPoints === false) facts.push(['Points', 'No Preference Point System']);
    const factsHTML = facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    let paidHTML;
    if (paid) {
      const rows = [
        ['Draw type', esc(titleCase(h.drawType || '—'))],
        ['Tags (quota)', fmtNum(h.tags)],
        ['First-choice applicants', triple(h.applicants)],
        ['Drew', triple(h.successful)],
      ];
      rows.push(['Harvest success', D.successRateLabel ? `${esc(D.successRateLabel)}${D.successRateSource ? ` <span class="small">(${esc(D.successRateSource)})</span>` : ''}` : isNum(h.harvestSuccess) ? fmtPct(h.harvestSuccess) : 'Data unavailable']);
      paidHTML = `${oddsSectionHTML(h, r, s, d)}<h3 class="hf-detail-sub">Draw results (${esc(h.year || '')})</h3><dl class="hp-facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        ${historyHTML(D)}`;
    } else if (d.status === 'loading' && r.entitled) {
      paidHTML = '<p class="small" role="status">Loading draw odds…</p>';
    } else {
      paidHTML = lockHTML(s.name);
    }
    paidHTML = publicDetailHTML(D) + paidHTML;
    const conflicts = Array.isArray(h.conflicts) && h.conflicts.length
      ? `<div class="callout hp-warn"><strong>Sources disagree.</strong><ul>${h.conflicts.map((c) => `<li>${esc(titleCase(c.field))}: ${esc(c.note || 'Values differ between sources — confirm with the agency.')}</li>`).join('')}</ul></div>` : '';
    const notes = paid && h.notes ? `<p class="hf-notes">${esc(h.notes)}</p>` : '';
    const picked4 = getCompare().some((x) => x.id === h.id);
    const reportQ = new URLSearchParams({ state: r.state, huntCode: h.huntCode, year: h.year || '' });
    const planQ = new URLSearchParams({ state: r.state, hunt: h.id });
    return `<div class="hf-detail-inner">
      <div class="hf-detail-head">
        <div><p class="eyebrow">${esc(s.name || titleCase(r.state))} · ${esc(h.year || '')}</p>
        <h2 id="hf-detail-title" class="hf-detail-h">${esc(h.name || h.huntCode)}</h2></div>
        <button type="button" class="hf-close" data-close aria-label="Close hunt details">${modal ? 'Close' : '×'}</button>
      </div>
      ${s.hasPoints === false ? '<p><span class="pill pill-random">No Preference Point System</span></p>' : ''}
      <dl class="hp-facts">${factsHTML}</dl>
      ${paidHTML}
      ${conflicts}${notes}
      <p class="hp-prov">Data year ${esc(h.year || r.year || '—')}${r.verifiedAt ? ` · Last verified ${esc(fmtDate(r.verifiedAt))}` : ''} · Official source: ${sourceHTML(h, { ...r.sources, ...Object.fromEntries((d.sources || []).map((x) => [x.id, x])) })}</p>
      <div class="hf-detail-actions">
        ${saveButton(h)}
        <label class="hp-check"><input type="checkbox" data-compare="${esc(h.id)}" data-state="${esc(r.state)}"${picked4 ? ' checked' : ''}> Compare</label>
        <a class="btn btn-sm hp-btn-quiet" href="/five-year-plan/?${planQ}">Add to plan</a>
        <a class="hp-link-btn" href="/report-data/?${reportQ}">Report incorrect data</a>
      </div>
      <p class="small">Confirm seasons, codes and rules with the agency before applying.</p>
    </div>`;
  }

  /** The app's odds lines for this hunt (exact app wording when the full record is loaded). */
  function oddsSectionHTML(h, r, s, d) {
    const adapter = getAdapter(r.state);
    const app = (adapter && adapter.appRules) || {};
    const full = hasPaidDetail(h);
    const pts = s.hasPoints ? Math.max(0, Math.floor(Number(f.pts) || 0)) : 0;
    const line = (res) => {
      const o = appOddsFor(r.state, h, res, pts);
      if (!o) return 'Data unavailable';
      return `<strong>${esc(o.label)}</strong>${o.basis ? ` <span class="small">${esc(o.basis)}</span>` : ''}`;
    };
    const rows = [
      [s.hasPoints ? `Resident odds at ${pts} pt${pts === 1 ? '' : 's'}` : 'Resident draw odds', line('resident')],
      [s.hasPoints ? `Nonresident odds at ${pts} pt${pts === 1 ? '' : 's'}` : 'Nonresident draw odds', line('nonresident')],
    ];
    let extra = '';
    if (full) {
      const D = h.details;
      if (s.hasPoints && app.targetPointsDisplay) {
        const t = app.targetPointsDisplay(D, resKey() === 'nonresident' ? 'Nonresident' : 'Resident');
        rows.push(['Target (HuntPlan 2027 projection)', esc(t.value)]);
      }
      const second = app.secondChoiceChanceNumber ? app.secondChoiceChanceNumber(D) : null;
      if (s.hasPoints) {
        // Oregon: the app works this out from 2026 tags, 2025 first- and second-choice applicants. Without those
        // counts the app falls back to a flat figure; show its status text instead.
        const counts = [D.tagsAuthorized2026, D.firstChoiceApplicants2025, D.secondChoiceApplicants2025].every((v) => v !== null && v !== '' && Number.isFinite(Number(v))) && Number(D.secondChoiceApplicants2025) > 0;
        if (isNum(second) && second > 0 && counts) rows.push(['Second choice', `${esc(second)}% <span class="small">(worked out by the app: leftover tags ÷ second-choice applicants)</span>`]);
        else if (D.secondChoiceStatus) rows.push(['Second choice', esc(D.secondChoiceStatus)]);
      } else if (isNum(second)) rows.push(['Second choice', `IDFG ${esc(second)}% <span class="small">(residents and nonresidents combined)</span>`]);
      if (!s.hasPoints && app.agencyOddsSummary) extra += `<p class="small">${esc(app.agencyOddsSummary(D))}</p>`;
      if (s.hasPoints && app.pointRowsForDrawTable) {
        const R = resKey() === 'nonresident' ? 'Nonresident' : 'Resident';
        const pr = app.pointRowsForDrawTable(D, R);
        if (pr.length) {
          extra += `<details class="hf-points-table"><summary>${esc(R)} odds by point level</summary>
            <div class="table-wrap"><table class="table"><caption class="visually-hidden">${esc(R)} odds by point level</caption>
            <thead><tr><th scope="col">Points</th><th scope="col">Applicants</th><th scope="col">Drew</th><th scope="col">Odds</th><th scope="col">2027 projection</th></tr></thead>
            <tbody>${pr.map((x) => `<tr${x.points === pts ? ' class="is-current"' : ''}><th scope="row">${x.points}</th><td>${fmtNum(x.applicants)}</td><td>${fmtNum(x.drawn)}</td><td>${isNum(x.oddsPct) ? esc(appFormatPercent(x.oddsPct)) : '—'}</td><td>${esc(x.projected || '—')}</td></tr>`).join('')}</tbody></table></div>
            <p class="hf-hint">2027 figures are HuntPlan projections, not published numbers.</p></details>`;
        }
      }
    } else if (d.status === 'loading') {
      extra = '<p class="small" role="status">Loading the full odds lines…</p>';
    }
    return `<h3 class="hf-detail-sub">Draw odds</h3><dl class="hp-facts">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>${extra}`;
  }

  /** Five-year draw history the app holds (Oregon 2021–2026). */
  function historyHTML(D) {
    const t = Array.isArray(D.historicDrawTrend) ? D.historicDrawTrend : [];
    if (!t.length) return '';
    return `<details class="hf-history"><summary>Draw history ${esc(t[0].year)}–${esc(t[t.length - 1].year)}</summary>
      <div class="table-wrap"><table class="table"><caption class="visually-hidden">Draw history</caption>
      <thead><tr><th scope="col">Year</th><th scope="col">Tags</th><th scope="col">Resident apps</th><th scope="col">Resident odds</th><th scope="col">Nonresident apps</th><th scope="col">Nonresident odds</th></tr></thead>
      <tbody>${t.map((y) => `<tr><th scope="row">${esc(y.year)}</th><td>${fmtNum(y.tags)}</td><td>${fmtNum(y.residentApps)}</td><td>${isNum(y.residentOverallOddsPct) ? `${y.residentOverallOddsPct}%` : '—'}</td><td>${fmtNum(y.nonresidentApps)}</td><td>${isNum(y.nonresidentOverallOddsPct) ? `${y.nonresidentOverallOddsPct}%` : '—'}</td></tr>`).join('')}</tbody></table></div></details>`;
  }

  /** Free information the app shows on every hunt page. */
  function publicDetailHTML(D) {
    const parts = [];
    const add = (label, v) => { if (v !== null && v !== undefined && v !== '' && v !== 'N/A') parts.push(`<div><dt>${label}</dt><dd>${esc(v)}</dd></div>`); };
    add('Public land', D.publicLandText);
    add('Access', D.accessNotes);
    add('Restrictions', D.restrictionNotes);
    add('Special requirement', D.specialRequirement);
    const areas = (Array.isArray(D.tmaDetails) ? D.tmaDetails : []).filter((t) => t && t.closureName).map((t) => `${t.closureName}${t.effectivePeriod ? ` (${String(t.effectivePeriod).replace(/\.$/, '')})` : ''}`);
    add('Travel management', areas.join('; ') || D.travelManagementArea);
    const desc = D.officialDescriptionFull || D.boundaryDescription;
    const map = D.mapSourceUrl && /^https:\/\//.test(D.mapSourceUrl) ? `<p class="small"><a href="${esc(D.mapSourceUrl)}" rel="noopener" target="_blank">Official map<span class="visually-hidden"> (opens in a new tab)</span></a></p>` : '';
    return (parts.length ? `<dl class="hp-facts">${parts.join('')}</dl>` : '')
      + (desc ? `<details class="hf-desc"><summary>${esc(D.officialDescriptionTitle || 'Hunt boundary')}</summary><p class="small">${esc(desc)}</p></details>` : '') + map;
  }

  const triple = (o) => {
    if (!o) return 'Data unavailable';
    const parts = [['Resident', o.resident], ['Nonresident', o.nonresident], ['Total', o.total]].filter(([, v]) => isNum(v));
    return parts.length ? parts.map(([k, v]) => `${k} ${fmtNum(v)}`).join(' · ') : 'Data unavailable';
  };

  function renderBar() {
    const c = getCompare();
    bar.hidden = !c.length;
    if (!c.length) { bar.innerHTML = ''; return; }
    bar.innerHTML = `<div class="wrap hf-bar-inner"><span>${c.length} of ${COMPARE_MAX} hunts selected</span>
      <a class="btn btn-sm btn-accent" href="${compareHref(c)}${f.pts ? `&pts=${encodeURIComponent(f.pts)}` : ''}${resKey() === 'nonresident' ? '&res=nonresident' : ''}"${c.length < 2 ? ' aria-disabled="true"' : ''}>Compare${c.length < 2 ? ' (pick 2+)' : ''}</a>
      <button type="button" class="btn btn-sm hp-btn-quiet hp-on-dark" data-clear-compare>Clear</button></div>`;
  }

  function syncURL() {
    const q = filtersToParams(f);
    // The default pick (the app states) stays out of the link, so old links and the plain /hunts/ look the same.
    if (f.states.length === defaultStates.length && f.states.every((s) => defaultStates.includes(s))) q.delete('states');
    if (selectedId) q.set('hunt', selectedId);
    if (view) q.set('view', view);
    if (shown > PAGE && rows.length > PAGE) q.set('show', String(shown));
    const next = `${location.pathname}${q.toString() ? `?${q}` : ''}`;
    if (next !== location.pathname + location.search) history.replaceState(null, '', next);
  }

  /* ---------------------------------------------------------- events -- */

  function readList(name) {
    return [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((x) => x.value);
  }

  const onFilter = (e) => {
    const t = e.target;
    if (!t.name) return;
    shown = PAGE;
    if (LISTS.includes(t.name)) {
      const vals = readList(t.name);
      if (t.name === 'states') {
        f.states = slugs.filter((s) => vals.includes(s));
        selectedId = '';
        load();
        return;
      }
      f[t.name] = t.name === 'months' ? vals.map(Number) : WEAPONS.filter((w) => vals.includes(w));
      render();
      return;
    }
    if (t.name === 'unpublished') { f.unpublished = t.checked; render(); return; }
    if (!(t.name in f)) return;
    f[t.name] = t.value;
    render();
  };
  const debounced = debounce(onFilter, 180);
  form.addEventListener('input', (e) => (e.target.matches('input[type=search], input[name=unit], input[type=number]') ? debounced(e) : null));
  form.addEventListener('change', (e) => (e.target.tagName === 'SELECT' || e.target.type === 'checkbox' ? onFilter(e) : null));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    f.code = el('code').value;
    shown = PAGE;
    render();
    const first = layout.querySelector('.hf-open');
    if (first && normCode(f.code) && rows.length === 1 && first.tagName === 'BUTTON') first.click();
  });
  form.addEventListener('reset', () => {
    setTimeout(() => {
      const keep = f.states;
      Object.assign(f, emptyFilters(), { states: keep });
      selectedId = '';
      shown = PAGE;
      writeForm();
      refreshOptions();
      render();
    });
  });

  const pickStates = (list, focusCount = false) => {
    f.states = slugs.filter((s) => list.includes(s));
    writeForm();
    selectedId = '';
    shown = PAGE;
    const p = load();
    if (focusCount) p.then(() => focusEl(count, { preventScroll: true }));
  };

  /** Filters changed outside the form: write them back into it and redraw. */
  function changed() {
    shown = PAGE;
    writeForm();
    render();
  }

  function onChart(b) {
    const { act, key } = b.dataset;
    if (act === 'month') {
      const m = Number(key);
      f.months = (f.months.includes(m) ? f.months.filter((x) => x !== m) : [...f.months, m]).sort((x, y) => x - y);
      changed();
    } else if (act === 'species') {
      f.species = f.species === key ? '' : key;
      changed();
    } else if (act === 'tags') {
      const t = tagRange(Number(key));
      Object.assign(f, f.minTags === t.minTags && f.maxTags === t.maxTags ? { minTags: '', maxTags: '' } : t);
      changed();
    } else if (act === 'state') {
      splitBy = 'species';
      pickStates([key], true);
    } else {
      if (act === 'by') splitBy = key;
      else splitAll = !splitAll;
      render();
    }
  }

  root.addEventListener('click', async (e) => {
    const bar = e.target.closest('[data-act]');
    if (bar) { onChart(bar); return; }
    const sort = e.target.closest('[data-sort]');
    if (sort) {
      f.dir = f.sort === sort.dataset.sort && !f.dir ? 'rev' : '';
      f.sort = sort.dataset.sort;
      shown = PAGE;
      render();
      return;
    }
    const v = e.target.closest('[data-view]');
    if (v) { view = v.dataset.view; render(); return; }
    if (e.target.closest('[data-clear-filters]')) { form.reset(); focusEl(count, { preventScroll: true }); return; }
    const off = e.target.closest('[data-unset]');
    if (off) {
      const k = off.dataset.unset;
      if (k === 'tags') Object.assign(f, { minTags: '', maxTags: '' });
      else if (Array.isArray(f[k])) f[k] = f[k].filter((x) => String(x) !== off.dataset.value);
      else f[k] = '';
      changed();
      focusEl(count, { preventScroll: true });
      return;
    }
    const open = e.target.closest('button[data-open]');
    if (open) {
      lastTrigger = open;
      selectedId = open.dataset.open;
      layout.querySelectorAll('.hf-item, .hf-row').forEach((li) => li.classList.toggle('is-selected', li.dataset.id === selectedId));
      renderDetail(true);
      syncURL();
      return;
    }
    if (e.target.closest('[data-states-all]')) { pickStates(slugs); return; }
    if (e.target.closest('[data-states-default]')) { pickStates(defaultStates); return; }
    if (e.target.closest('[data-unpublished]')) { f.unpublished = !f.unpublished; writeForm(); render(); return; }
    if (e.target.closest('[data-more]')) { showMore(); return; }
    if (e.target.closest('[data-close]')) { closeDetail(); return; }
    if (e.target.closest('[data-retry]')) { load(); return; }
    if (e.target.closest('[data-clear-compare]')) {
      setCompare([]);
      root.querySelectorAll('[data-compare]').forEach((cb) => { cb.checked = false; });
      renderBar();
      toast('Comparison cleared');
      return;
    }
    const cmpLink = e.target.closest('.hf-comparebar a[aria-disabled="true"]');
    if (cmpLink) { e.preventDefault(); toast('Pick at least two hunts to compare'); return; }
    const save = e.target.closest('[data-save]');
    if (save) toggleSave(save.dataset.save);
  });

  root.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-compare]');
    if (!cb) return;
    let c = getCompare().filter((x) => x.id !== cb.dataset.compare);
    if (cb.checked) {
      if (c.length >= COMPARE_MAX) {
        cb.checked = false;
        toast(`You can compare up to ${COMPARE_MAX} hunts. Remove one first.`, 'error');
        return;
      }
      c.push({ id: cb.dataset.compare, state: cb.dataset.state });
    }
    setCompare(c);
    root.querySelectorAll(`[data-compare="${CSS.escape(cb.dataset.compare)}"]`).forEach((x) => { x.checked = cb.checked; });
    renderBar();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && detail.classList.contains('is-open') && !mq.matches) closeDetail();
  });
  mq.addEventListener('change', render);

  function closeDetail() {
    selectedId = '';
    layout.querySelectorAll('.hf-item.is-selected, .hf-row.is-selected').forEach((li) => li.classList.remove('is-selected'));
    renderDetail(false);
    syncURL();
    const back = lastTrigger && document.contains(lastTrigger) ? lastTrigger : layout.querySelector('.hf-open');
    if (back) back.focus();
  }

  async function toggleSave(id) {
    if (!user) { location.href = signInHref(); return; }
    const on = saved.has(id);
    const r = on
      ? await api(`/api/saved-hunts?huntId=${encodeURIComponent(id)}`, { method: 'DELETE', body: { huntId: id } })
      : await api('/api/saved-hunts', { method: 'POST', body: { huntId: id, note: '' } });
    if (r.unauthorized) { user = null; toast('Your session ended. Sign in to save hunts.', 'error'); rerenderButtons(); return; }
    if (!r.ok) { toast(r.error || 'Could not update saved hunts.', 'error'); return; }
    if (on) saved.delete(id); else saved.add(id);
    toast(on ? 'Removed from saved hunts' : 'Hunt saved to your account', 'success');
    rerenderButtons();
  }

  function rerenderButtons() {
    root.querySelectorAll('[data-save-slot]').forEach((slot) => {
      const had = slot.contains(document.activeElement);
      slot.innerHTML = saveInner({ id: slot.dataset.saveSlot });
      if (had && slot.firstElementChild) slot.firstElementChild.focus();
    });
  }

  /* ------------------------------------------------------------ start -- */

  load();
  const me = await getMe();
  if (me) {
    user = me.user;
    const r = await api('/api/saved-hunts');
    if (r.ok) for (const s of listFrom(r.data, 'savedHunts', 'saved', 'items', 'hunts')) if (s && (s.huntId || s.id)) saved.add(s.huntId || s.id);
    rerenderButtons();
  }
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

function uniq(arr) {
  const seen = new Map();
  for (const v of arr) {
    if (v === null || v === undefined || v === '') continue;
    const k = String(v).toLowerCase();
    if (!seen.has(k)) seen.set(k, String(v));
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
