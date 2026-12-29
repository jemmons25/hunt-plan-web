// Hunt Finder — mounts on #hunt-finder (data-states='[{slug,name,abbr,hasPoints,species,source,agency,count}]').
// Searches every state at once: Oregon and Idaho from their app packs (/data/<state>/<year>.json, paid rows merged
// from /api/hunts when entitled) and the western states from /data/w/<slug>/list.json, each loaded only when that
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
  api, esc, unitMapLink, getMe, initHeader, readJSONAttr, hasPaid, fmtNum, fmtPct,
  fmtResidency, fmtDate, fmtSeason, titleCase, debounce, setStatus, toast, focusEl, trapFocus,
  getCompare, setCompare, compareHref, COMPARE_MAX, sourceHTML, lockHTML, emptyHTML, signInHref, listFrom, isNum,
} from './lib.js';
import { loadStateList, loadHuntDetail, seasonText, appOddsFor, hasPaidDetail, targetPointsFor, loadWesternIndex, loadWesternFinderPaid } from './hunt-data.js';
import {
  DREW_OPTIONS, MONTH_LABELS, POINTS_MAX, HUNT_WEAPONS, HUNT_WEAPON_WORDS, RES_OPTIONS, KIND_OPTIONS, KIND_WORDS, YOUTH_OPTIONS, YOUTH_VIEWS, youthFits, DEADLINE_OPTIONS, TROPHY_OPTIONS, SORTS, PAID_FILTERS,
  BIG_GAME_GROUPS, bareUnit, emptyFilters, parseWesternSavedId, parseFilters, filtersToParams, applyFilters, searchRows, sorterFor, speciesOptions, fromAppHunt, fromWesternRow, pointsProblem, statePool, notListed, ymWords,
  westernPaidView, activeReportWords, reportSort, deadlinesFor, laterWords, nextDeadline, notPublishedBy, numberText, sexWords, normCode, facetRows, monthTally, tally, tagFigures, sortFigure,
} from './finder-core.js';
import {
  FIT_GROUPS, STRATEGIES, closedTo, BAG_OPTIONS, fitApp, fitWestern, matchesStrategy, needWords, overlapCounter, pointsFor, rangesMeet, residencyIn, systemsIn, whoQuery, withParty,
} from './finder-fit.js';
import { LAND_OPTIONS, REPORTS, REPORT_GROUPS, WAIT_OPTIONS, figures, rangeWords, reportWords } from './finder-reports.js';
import { createHunterStore } from './finder-hunter.js';
import { activeParty, partyNote } from './people-ui.js';
import { getYours, getYoursFor } from './points-links.js';
import { licenseLabel, sharedBalance } from './point-types.js';
import { US_STATES } from './western-plan-lib.js';
import { nextDates, sortDay, whenHTML } from './species-dates.js';
import { todayIn } from './deadlines-core.js';
import { PERCENT_STOPS, placeOf, sliderHTML, sliderWords, spread, stopsFrom, valueAt } from './finder-sliders.js';
import { drawCharts, monthsCard, splitCard, strip, stripAxis, tagRange, tagsCard } from './finder-charts.js';
import { saveSearch } from './saved-searches.js';
import { seasonRows } from './draw-odds-core.js';
import { getAdapter } from '/engine/index.js';
import { appFormatPercent } from '/engine/common.js';

const PAGE = 50;
const AT_ONCE = 4; // states loading side by side, so the first ones finish early on a slow line
const REDRAW = 1200; // ms between redraws while more states are still coming
// The sort buttons, and what each reads as when it is turned around by a second press.
const SORT_PILLS = ['chance', 'points', 'code', 'name', 'season', 'tags', 'nrtags', 'deadline', 'harvest', 'public'];
const SORT_TURNED = { code: 'Hunt code, last first', name: 'Hunt name, Z to A', season: 'Latest season start', tags: 'Fewest tags', nrtags: 'Fewest nonresident tags', deadline: 'Latest deadline', chance: 'Lowest draw chance', points: 'Fewest points first', harvest: 'Lowest harvest success', public: 'Least public land' };
const PRO_SORTS = ['chance', 'points', 'harvest', 'public'];
// The sliders that are not reports, in the order shown.
const MAIN_SLIDERS = [
  { key: 'minChance', label: 'Draw chance', dir: 'min', unit: '%', sub: 'At your points, from last year’s draw.' },
  { key: 'minHarvest', label: 'Harvest success', dir: 'min', unit: '%', sub: 'Hunters who took an animal.' },
  { key: 'minPublic', label: 'Public land', dir: 'min', unit: '%', sub: 'Share of the hunt’s land.' },
  { key: 'maxPtsNeeded', label: 'Points it took last year', dir: 'max', unit: '', sub: 'The lowest points that drew.' },
];
// The animals a trophy report is about, for the sliders shown before Pro figures are loaded.
const TROPHY_ANIMALS = { deer4: 'deer', deer5: 'deer', muleBuck: 'deer', whitetailBuck: 'deer', elk6: 'elk', spike: 'elk', beam50: 'elk', elkPoints: 'elk', spread: 'moose', horn15: 'pronghorn', hornLength: 'bighorn sheep, mountain goat', hornBase: 'bighorn sheep, mountain goat', score: 'bighorn sheep', age: 'bighorn sheep', ratio: 'deer, elk, pronghorn' };
const isTrophy = (k) => REPORTS[k].group === 'size' || k === 'ratio';
const ANIMAL_BUTTONS = 8;
/** "Youth only, ages 12 to 17", with only the ages the agency prints, or "Youth days". */
function youthPill(F) {
  const [a, b] = F.ages || [null, null];
  const ages = a !== null && b !== null ? `, ages ${a} to ${b}` : b !== null ? `, ${b} or younger` : '';
  return F.youthKind === 'only' ? `<span class="pill">Youth only${ages}</span>` : F.youthKind === 'days' ? '<span class="pill">Has youth days</span>' : '';
}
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
  // Picked by default (no states in the link): every state, so picking an animal searches them all.
  const defaultStates = slugs;
  const mq = window.matchMedia('(min-width: 1024px)');
  const today = todayISO();

  const params = new URLSearchParams(location.search);
  // /youth/hunts/ is this page with every youth hunt picked to start with, and only the choices that keep to youth hunts.
  const youthPage = root.hasAttribute('data-youth');
  const youthBase = youthPage ? 'any' : '';
  const f = parseFilters(params, slugs);
  if (youthPage && !YOUTH_VIEWS.includes(f.youth)) f.youth = youthBase;
  if (!f.states.length) f.states = [...defaultStates];
  let sortPicked = params.has('sort'); // the hunter's own order is never changed for them
  let selectedId = params.get('hunt') || '';
  const pageCount = (v) => Math.max(PAGE, Math.ceil((Number(v) || 0) / PAGE) * PAGE);
  // Home state and points come from the link, else from what this hunter entered before (here or in the planner).
  const store = createHunterStore();
  // A link from the calendar (`ym`) or a draw-odds bar (`drew`) shows exactly the hunts counted there, so what is saved here stays out of it.
  const linked = !!(f.home || f.pts !== '' || Object.keys(f.held).length || f.ym || f.drew) && !((f.home || f.pts !== '' || Object.keys(f.held).length) && store.isOurs(f, slugs.map((s) => bySlug[s].abbr)));
  let ptsBad = pointsProblem(params.get('pts')); // points in the link that can't be used are said, never dropped
  // A link that names a residency and no home (from /search/) keeps it: the saved home state would override it.
  const mine = (who) => (params.has('res') ? { ...who, home: '' } : who);
  if (!linked) Object.assign(f, mine(store.read()));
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
  const chipset = (name, legend, options, hint) => `<fieldset class="hf-group" data-group="${name}"><legend>${legend} <span class="hf-hint">${hint}</span></legend>
      <div class="hp-checks">${options.map(([v, label]) => `<label class="hp-check"><input type="radio" name="${name}" value="${esc(v)}"> ${esc(label)}</label>`).join('')}</div></fieldset>`;
  const stepper = (attrs, label, value) => `<span class="hf-step"><button type="button" data-step="-1" aria-label="One point fewer: ${esc(label)}">−</button><input ${attrs} type="number" min="0" max="${POINTS_MAX}" step="any" inputmode="decimal" placeholder="–" value="${esc(value)}" aria-label="${esc(label)}"><button type="button" data-step="1" aria-label="One point more: ${esc(label)}">+</button></span>`;
  const numberField = (name, label, { max = 100000, hint = '', unit = '' } = {}) => `<label>${label}<input name="${name}" type="number" min="0" max="${max}" inputmode="numeric"${hint ? ` aria-describedby="hf-${name}-hint"` : ''}>${hint ? `<span id="hf-${name}-hint" class="hf-hint">${hint}</span>` : ''}${unit ? `<span class="visually-hidden"> ${unit}</span>` : ''}</label>`;

  // The youth choice and the young hunter’s age: first on the youth page, after the states on the Hunt Explorer.
  const kidsHTML = `<div class="hf-kids">
      ${youthPage
        ? `<label>Which youth hunts?<select name="youth">${YOUTH_VIEWS.map((v) => `<option value="${v}">${esc(YOUTH_OPTIONS[v])}</option>`).join('')}</select></label>`
        : select('youth', 'Youth hunts', YOUTH_OPTIONS, 'Youth-only hunts hidden')}
      <label class="hf-age" hidden>Young hunter’s age<input name="age" type="number" min="0" max="17" inputmode="numeric" placeholder="Any age" aria-describedby="hf-age-hint"></label>
      <p class="hf-hint" id="hf-age-hint" hidden>Leaves out youth hunts whose printed ages don’t fit. Hunter education and other rules still apply.</p>
      ${youthPage ? '' : '<p class="hf-hint"><a href="/youth/hunts/">See only youth hunts, in every state</a></p>'}
    </div>`;

  root.innerHTML = `
  <div class="hf">
    <a class="hf-skip" href="#hf-results">Skip the filters to the hunts</a>
    <form class="hf-filters" role="search" aria-label="Hunt search" novalidate>
      <section class="hf-me" aria-labelledby="hf-me-h">
        <h2 id="hf-me-h">What do you want to hunt?</h2>
        ${youthPage ? kidsHTML : ''}
        <div class="hf-animals" role="group" aria-label="Animal"></div>
        <label class="hf-every">Or pick from every animal<select name="species"><option value="">Any animal</option></select></label>
        <fieldset class="hf-group" data-group="weapons">
          <legend>With what weapon? <span class="hf-hint">Pick one or more. Matched from each agency’s own words, so a hunt open to several weapons is under each.</span></legend>
          <div class="hp-checks">${HUNT_WEAPONS.map((w) => `<label class="hp-check"><input type="checkbox" name="weapons" value="${w}"> ${esc(cap(HUNT_WEAPON_WORDS[w]))} <span class="hf-hint" data-weapon-n="${w}"></span></label>`).join('')}</div>
        </fieldset>
      <fieldset class="hf-group" data-group="states">
        <legend>In which states? <span class="hf-hint">All ${states.length} are searched unless you untick some.</span></legend>
        <div class="hp-checks">${states.map((s) => `<label class="hp-check"><input type="checkbox" name="states" value="${esc(s.slug)}"> ${esc(s.name)}${s.count ? ` <span class="hf-hint">(${fmtNum(s.count)})</span>` : ''}</label>`).join('')}</div>
        <div class="hf-group-actions"><button type="button" class="hp-link-btn" data-states-all>Pick all ${states.length} states</button><button type="button" class="hp-link-btn" data-states-none>Untick all</button></div>
      </fieldset>
        ${youthPage ? '' : kidsHTML}
        <div class="hf-me-top">
          <label>Where do you live?<select name="home"><option value="">Pick your state</option>${US_STATES.map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('')}</select></label>
          <div class="hf-me-pts"><span class="hf-lab" aria-hidden="true">Your points</span>${stepper('name="pts"', 'Your points', '')}<span data-get-yours></span></div>
        </div>
        <p class="hf-notice hf-notice-error hf-pts-bad" role="alert" hidden></p>
        <p class="hf-hint hf-me-note"></p>
        <details class="hf-held" hidden><summary>Different points in each state? Set them here <span class="hf-held-n"></span></summary><div class="hf-held-grid"></div></details>
      </section>
      <section class="hf-me hf-narrow" aria-labelledby="hf-narrow-h">
        <h2 id="hf-narrow-h">Narrow it down</h2>
        <div class="hf-pro-lock" tabindex="-1"></div>
        <div class="hf-fits" role="group" aria-label="Likelihood of drawing" hidden></div>
        <div class="hf-slides hf-slides-main"></div>
        <h3 class="hf-slides-h">Trophy potential</h3>
        <div class="hf-slides hf-slides-trophy"></div>
        <details class="hf-more-slides"><summary>More figures to slide by <span class="hf-more-n"></span></summary><div class="hf-slides hf-slides-more"></div></details>
        <div class="hf-pro-fields hf-me-pro">
          ${chipset('strategy', 'Draw strategy', [['', 'Any'], ...Object.entries(STRATEGIES)], 'Counted from last year’s draw. The points a hunt takes can go up.')}
        </div>
      </section>
      <label class="hf-code-field">Hunt code, name or words
        <input type="search" name="code" autocomplete="off" spellcheck="false" placeholder="e.g. 2128 or elk muzzleloader" aria-describedby="hf-code-hint">
        <span id="hf-code-hint" class="hf-hint">Exact codes match first, then codes that start with what you type, then names, then hunts whose animal, weapon, state or unit fits every word.</span>
      </label>
      ${select('bag', 'What do you want to take?', BAG_OPTIONS, 'Anything')}
      <details class="hf-group hf-adv">
        <summary>More filters <span class="hf-adv-n"></span></summary>
        <div class="hf-adv-grid">
          <label>Unit<input name="unit" list="hf-units" autocomplete="off" placeholder="Any unit"><datalist id="hf-units"></datalist></label>
          ${select('kind', 'Kind of hunt', KIND_OPTIONS, 'Any kind')}
          ${select('res', 'Open to', RES_OPTIONS, 'Residents and nonresidents')}
          ${select('deadline', 'Deadline', DEADLINE_OPTIONS, 'Any deadline')}
          ${numberField('minTags', 'At least this many tags')}
          ${numberField('maxTags', 'At most this many tags')}
          ${numberField('minNRTags', 'At least this many nonresident tags')}
        </div>
      <div class="hf-adv-grid">
          ${select('land', 'Private land', LAND_OPTIONS, 'Any hunt')}
          ${select('wait', 'Waiting period after a hunt', WAIT_OPTIONS, 'Any wait')}
          ${numberField('minDays', 'Season open at least this many days', { max: 366 })}
          <label>Agency hunt type<select name="cat"><option value="">Any type</option></select></label>
        </div>
      ${checks('months', MONTH_LABELS.map((m, i) => [String(i + 1), m]), 'Season months', 'Hunts with a season day in any month you pick.')}
      <fieldset class="hf-group hf-pro" data-group="pro">
        <legend>Pro filters <span class="hf-hint">Agency figures only. A worked-out percent is labelled.</span></legend>
        <div class="hf-pro-fields">
          ${select('trophy', 'Trophy indicators', TROPHY_OPTIONS, 'Any hunt')}
          <label>Agency rating<select name="grade"><option value="">Any rating</option></select></label>
        </div>
      </fieldset>
      <fieldset class="hf-group" data-group="pressure"><legend>Pressure and dates</legend><div class="hp-checks">
        <label class="hp-check"><input type="checkbox" name="alone"> No overlapping hunts</label>
        <label class="hp-check"><input type="checkbox" name="apart"> Skip hunts that overlap my saved hunts</label></div>
        <p class="hf-hint">“No overlapping hunts” hides a hunt that shares a unit and dates with another drawn hunt for the same animal.</p>
      </fieldset>
      </details>
      <details class="hf-group hf-adv hf-rep">
        <summary>Type exact numbers for any report <span class="hf-rep-n"></span></summary>
        <p class="hf-hint">The same figures as the sliders, with both a lowest and a highest. Fill in either box. The numbers inside are the lowest and highest in your hunts.</p>
        <div class="hf-rep-body"></div>
      </details>
      <label class="hp-check hf-unpublished"><input type="checkbox" name="unpublished"> Also show hunts where a filtered figure isn’t published (marked “Not published by …”)</label>
      <div class="hf-go"><button type="button" class="btn hp-btn-forest" data-go>Loading hunts…</button></div>
    </form>
    <div class="hf-head"><p class="hf-count" id="hf-results" tabindex="-1" role="status" aria-live="polite"></p><div class="hf-chips"></div></div>
    <section class="hf-dates" aria-labelledby="hf-dates-h" hidden></section>
    <div class="hf-notices"></div>
    <section class="hf-glance" aria-labelledby="hf-glance-h" hidden><h2 class="visually-hidden" id="hf-glance-h">These hunts at a glance</h2><div class="hf-charts"></div></section>
    <div class="hf-tools" hidden>
      <div class="hf-sorts" role="group" aria-label="Sort hunts"></div>
      <div class="hf-switch hf-views" role="group" aria-label="Show hunts as"><button type="button" data-view="table">Table</button><button type="button" data-view="cards">Cards</button></div>
      <button type="button" class="hf-pill" data-save-search>Save this search</button>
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
  const datesBox = root.querySelector('.hf-dates');
  const detail = root.querySelector('.hf-detail');
  const bar = root.querySelector('.hf-comparebar');
  const more = root.querySelector('.hf-more');
  const proLock = root.querySelector('.hf-pro-lock');
  const el = (n) => form.elements.namedItem(n);
  const SCALARS = ['home', 'species', 'bag', 'strategy', 'code', 'res', 'unit', 'kind', 'youth', 'age', 'deadline', 'minTags', 'maxTags', 'minNRTags', 'pts', 'trophy', 'cat', 'land', 'wait', 'minDays', 'grade'];
  const FLAGS = ['unpublished', 'alone', 'apart'];
  const HIDDEN_FLAGS = ['nodraw']; // carried by a link from Search, shown as a chip
  const LISTS = ['states', 'weapons', 'months'];

  function setField(k) {
    const x = el(k);
    if (!x) return;
    // A radio group can't be set to '' through its value ("Any"), so its button is checked by hand.
    if (x instanceof RadioNodeList) x.forEach((r) => { r.checked = r.value === f[k]; });
    else x.value = f[k];
  }
  /** The age box shows beside a youth choice only: no other hunt here says its ages. */
  function showAge() {
    const on = YOUTH_VIEWS.includes(f.youth);
    form.querySelector('.hf-age').hidden = !on;
    form.querySelector('#hf-age-hint').hidden = !on;
  }
  function writeForm() {
    showAge();
    for (const k of SCALARS) setField(k);
    for (const k of LISTS) for (const cb of form.querySelectorAll(`input[name="${k}"]`)) cb.checked = f[k].map(String).includes(cb.value);
    for (const k of FLAGS) el(k).checked = !!f[k];
    for (const i of form.querySelectorAll('[data-rep-end]')) i.value = (f.rep[i.closest('[data-rep]').dataset.rep] || ['', ''])[Number(i.dataset.repEnd)];
  }
  writeForm();
  /** Filters set inside "More filters" (the points box alone filters nothing). */
  const advanced = () => ['unit', 'kind', 'res', 'deadline', 'minNRTags', 'trophy', 'cat', 'land', 'wait', 'minDays', 'grade'].filter((k) => f[k] !== '').length + (f.minTags !== '' || f.maxTags !== '' ? 1 : 0) + (f.months.length ? 1 : 0) + FLAGS.filter((k) => k !== 'unpublished' && f[k]).length;
  adv.open = advanced() > (f.months.length ? 1 : 0); // months show in the chart, so they alone don't open it
  const repBox = root.querySelector('.hf-rep');
  const repBody = root.querySelector('.hf-rep-body');
  repBox.open = Object.keys(f.rep).length > 0;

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
        let paid = null;
        if (w.access === 'included') {
          let pr = await loadWesternFinderPaid(slug);
          if (!pr.ok) pr = await loadWesternFinderPaid(slug); // one state of twelve can miss on a weak signal
          if (pr.ok) paid = pr.hunts;
        }
        return { kind: 'ok', index: w.index, info, entitled: !!paid, paid, paidMissed: w.access === 'included' && !paid };
      }
      const r = await loadStateList(slug);
      if (r.kind !== 'ok') return { kind: r.kind, records: [], error: r.error, r };
      const info = { slug, name: s.name, agency: s.agency, hasPoints: s.hasPoints };
      return { kind: 'ok', records: r.hunts.map((h) => Object.assign(fromAppHunt(h, info), { r })), r, info, entitled: !!r.entitled };
    })();
    loadedBy.set(slug, p);
    const v = await p;
    if (v.kind === 'unavailable' || v.paidMissed) loadedBy.delete(slug); // "Try again" reloads it
    return v;
  }

  /** A loaded state's hunts for these filters: this season's list, or for a calendar month or a draw result the hunts counted there. */
  function withRecords(st) {
    if (st.kind !== 'ok' || !st.index) return { ...st, older: 0 };
    const mode = f.drew ? 'drew' : f.ym ? 'past' : 'now';
    st.pools ||= {};
    if (!st.pools[mode]) {
      st.pools[mode] = f.drew
        ? { records: seasonRows(st.index.hunts, st.paid).list.map((row) => fromWesternRow(row, st.index, st.info)), older: 0 }
        : statePool(st.index, st.info, { today, past: !!f.ym });
    }
    return { ...st, ...st.pools[mode] };
  }
  let poolMode = '';
  const modeNow = () => (f.drew ? 'drew' : f.ym ? 'past' : 'now');
  /** The hunts of the states that are in. */
  function gather(results) {
    poolMode = modeNow();
    picked = f.states.map((slug, i) => ({ slug, abbr: abbrOf(slug), ...(results[i] ? withRecords(results[i]) : { kind: 'loading', records: [] }) }));
    paidViews.clear();
    bars.clear();
    if (f.drew) fits.clear(); // last season's rows share their keys with the ones the plain list marks as over
    flat = picked.flatMap((r) => r.records);
    byId = new Map(flat.filter((F) => F.source === 'app').map((F) => [F.id, { F, h: F.raw, r: F.r }]));
    units = new Set(flat.flatMap((F) => F.units.map(bareUnit)));
    loadedN++;
  }

  let arrived = []; // results of the states picked, in order; a hole is a state still on its way
  let settled = false; // every picked state is in
  let loadedN = 0; // goes up each time hunts are added, for the parts that redraw only when the hunts change
  let lastDraw = 0;
  let drawTimer = 0;

  let drawApp = null; // draw-odds-app.js, loaded only for a link from a draw-odds bar
  async function load() {
    const seq = ++loadSeq;
    clearTimeout(drawTimer);
    drawTimer = 0;
    ready = false; // until the first state is in there is nothing to draw
    settled = false;
    arrived = f.states.map(() => null);
    if (!f.states.length) {
      gather([]);
      ready = true;
      settled = true;
      refreshOptions();
      render();
      return;
    }
    root.setAttribute('aria-busy', 'true');
    root.querySelector('[data-go]').textContent = 'Loading hunts…';
    setStatus(count, `Loading ${f.states.length === 1 ? stateName(f.states[0]) : `${f.states.length} states’`} hunts…`);
    // The hunter's own state first, then the short lists, so there is something to look at early.
    const size = (slug) => (abbrOf(slug) === f.home ? 0 : (bySlug[slug] && bySlug[slug].count) || 1e6);
    if (f.drew && !drawApp) drawApp = await import('./draw-odds-app.js');
    if (seq !== loadSeq) return;
    const queue = [...f.states].sort((a, b) => size(a) - size(b));
    const next = async () => {
      while (queue.length && seq === loadSeq) {
        const slug = queue.shift();
        const r = await loadState(slug);
        if (f.drew && r.kind === 'ok' && r.r && r.entitled && r.info.hasPoints) await drawApp.appApplicants(Object.assign(r, { slug, abbr: abbrOf(slug), year: r.records.length ? r.records[0].raw.year : null })); // its bars need who applied
        if (seq !== loadSeq) return; // a newer pick is loading
        arrived[f.states.indexOf(slug)] = r;
        drawPart(seq);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
    if (seq !== loadSeq) return;
    clearTimeout(drawTimer);
    drawTimer = 0;
    gather(arrived);
    root.removeAttribute('aria-busy');
    ready = true;
    settled = true;
    await readSaved();
    if (seq !== loadSeq) return;
    refreshOptions();
    if (f.home || f.pts !== '' || Object.keys(f.held).length) bestFirst();
    render();
  }
  /** Draw what is in so far: at once for the first state, then now and then, so a slow phone is not redrawing all the time. */
  function drawPart(seq) {
    if (drawTimer || !arrived.some((r) => r && r.kind === 'ok') || arrived.every(Boolean)) return;
    drawTimer = setTimeout(() => {
      drawTimer = 0;
      if (seq !== loadSeq || settled || arrived.every(Boolean)) return;
      gather(arrived);
      ready = true;
      refreshOptions();
      if (f.home || f.pts !== '' || Object.keys(f.held).length) bestFirst();
      render();
      lastDraw = performance.now();
    }, lastDraw ? Math.max(0, REDRAW - (performance.now() - lastDraw)) : 0);
  }

  // The hunts that crowd this hunter: drawn, open to them, and not a youth-only one they can't enter.
  let overlapKey = null;
  let overlapOf = () => null;
  function overlaps(F) {
    const key = `${loadedN}|${f.home}|${f.res}|${f.youth}`;
    if (key !== overlapKey) {
      overlapKey = key;
      overlapOf = overlapCounter(flat, (G) => {
        const res = resOf(G);
        const how = G.how[res === 'nonresident' ? 'NR' : 'R'];
        return !closedTo(G, res) && (how ? how === 'draw' : G.source === 'app' && G.kind !== 'general') && (G.youth !== true || !!f.youth);
      });
    }
    return overlapOf(F);
  }
  let ready = false;
  let units = new Set(); // every unit name in the loaded hunts, bare ("GMU 124" is "124")
  let savedRanges = []; // season dates of the hunter's saved hunts among the loaded ones: [{ key, ranges }]
  let groupCounts = {};

  const abbrOf = (slug) => (bySlug[slug] && bySlug[slug].abbr) || '';
  const resOf = (F) => residencyIn(f, abbrOf(F.slug));
  const ptsOf = (F) => pointsFor(F, f, resOf(F));
  const bars = new Map(); // F.key → the /draw-odds/ bar the hunt stands in, with the filters below
  const fits = new Map(); // F.key|residency|points → fit (finder-fit.js)
  /** How a hunt fits this hunter, or null while its state's Pro figures are locked. */
  function fitOf(F) {
    const st = picked.find((x) => x.slug === F.slug);
    if (!st || !st.entitled) return null;
    const residency = resOf(F);
    const pts = ptsOf(F);
    const key = `${F.key}|${residency}|${pts}`;
    if (!fits.has(key)) {
      fits.set(key, F.source === 'western'
        ? fitWestern(F, st.paid && st.paid[F.urlCode], st.info, residency, pts)
        : fitApp(F, appOddsFor(F.slug, F.raw, residency, pts || 0), st.info, residency, pts));
    }
    return withParty(fits.get(key), F, f, residency);
  }
  /** The bar a hunt stands in on /draw-odds/, by that page's own code; null when it isn't a drawn hunt open to this hunter. */
  function barOf(F) {
    const who = JSON.stringify([f.home, f.res, f.pts, f.held, f.party && f.party.key]);
    if (bars.get('who') !== who) { bars.clear(); bars.set('who', who); }
    if (!bars.has(F.key)) {
      const st = picked.find((x) => x.slug === F.slug);
      const [row] = drawApp.drawRows({ ...st, records: [F] }, { ...f, species: '' });
      bars.set(F.key, row ? row.band : null);
    }
    return bars.get(F.key);
  }
  function filterCtx() {
    return {
      today, isUnit: (u) => units.has(u), entitled: entitledFor, paid: paidFor, fit: fitOf, res: resOf, overlaps, drew: barOf,
      strategy: (F, v) => matchesStrategy(v, fitOf(F)),
      savedClash: savedRanges.length ? (F) => savedRanges.some((s) => s.key !== F.key && rangesMeet(F.ranges, s.ranges)) : null,
    };
  }
  /** The filters as applied: youth-only hunts stay hidden (as in the app) until asked for or typed by code. */
  const applied = () => ({ ...f, youth: f.youth || (f.code.trim() ? '' : 'quiet') });

  let picked = []; // loaded results for the picked states, in order: [{ slug, ...result }]

  const entitledFor = (slug) => !!(picked.find((x) => x.slug === slug) || {}).entitled;

  /** Pro figures for one hunt (western: its paid row; Oregon / Idaho: the paid rows /api/hunts merged in). */
  function paidFor(F) {
    if (paidViews.has(F.key)) return paidViews.get(F.key);
    let view = null;
    const st = picked.find((x) => x.slug === F.slug);
    if (st && st.entitled && !F.twin) { // the figures under a number used again are for its later season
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
        return p && isNum(p.min) ? { value: p.min, year: h.drawYear ?? h.year } : { skip: `${agency} prints no lowest point level drawn for this hunt` };
      },
      harvest: isNum(h.harvestSuccess) ? { value: Math.round(h.harvestSuccess * 1000) / 10, year: h.harvestYear ?? null } : { skip: notPublishedBy(agency) },
      publicLand: isNum(D.publicLandPercent) ? { value: D.publicLandPercent, label: D.publicLandText || null }
        : h.publicShare ? { value: h.publicShare.value, label: h.publicShare.label } : { skip: notPublishedBy(agency) },
      report: (key, res) => (key === 'applicants' ? h.applicants && h.applicants[res] : (h.reports || {})[key]),
      grades: [],
      trophy: [D.bullCowRatio, D.buckDoeRatio].some((v) => v !== null && v !== undefined && v !== '' && v !== 'N/A')
        ? { designation: null, figures: [['Bull:cow ratio', D.bullCowRatio], ['Buck:doe ratio', D.buckDoeRatio]].filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== 'N/A').map(([kind, value]) => ({ kind, value })) }
        : { skip: notPublishedBy(agency) },
    };
  }

  function refreshOptions() {
    const opts = speciesOptions(countable());
    const sp = el('species');
    const vals = f.species && !opts.some((o) => o.value === f.species) ? [...opts, { value: f.species, count: 0 }] : opts;
    sp.innerHTML = '<option value="">Any animal</option>' + vals.map((o) => `<option value="${esc(o.value)}">${esc(titleCase(o.value))}</option>`).join('');
    sp.value = f.species;
    root.querySelector('#hf-units').innerHTML = uniq(flat.flatMap((F) => F.units)).slice(0, 2000).map((u) => `<option value="${esc(u)}">`).join('');
    fillKinds('cat', 'Any type', (F) => (F.category ? [F.category] : []));
    fillKinds('grade', 'Any rating', (F) => { const P = entitledFor(F.slug) ? paidFor(F) : null; return P ? P.grades : []; });
    drawReports();
    renderSortOptions();
    renderProLock();
  }

  /** A list of the agencies' own words, by state, with how many hunts carry each: value "utah|CWMU". */
  function fillKinds(name, any, wordsOf) {
    const by = new Map();
    for (const F of flat) for (const w of wordsOf(F)) { const m = by.get(F.slug) || by.set(F.slug, new Map()).get(F.slug); m.set(w, (m.get(w) || 0) + 1); }
    if (f[name] && settled && !(by.get(f[name].split('|')[0]) || new Map()).has(f[name].slice(f[name].indexOf('|') + 1))) f[name] = ''; // its state isn't picked any more
    const x = el(name);
    x.innerHTML = `<option value="">${any}</option>` + [...by].map(([slug, m]) => `<optgroup label="${esc(stateName(slug))}">${[...m].sort((a, b) => b[1] - a[1]).map(([w, n]) => `<option value="${esc(`${slug}|${w}`)}">${esc(w)} (${fmtNum(n)})</option>`).join('')}</optgroup>`).join('');
    x.closest('label').hidden = !by.size;
    x.value = f[name];
  }

  /** The reports the picked states print, each with two boxes and the lowest and highest figure in these hunts. */
  let repKey = null;
  function drawReports() {
    const open = f.states.filter(entitledFor);
    const pool = f.species ? flat.filter((F) => F.group === f.species) : flat;
    const key = `${f.states.join()}|${open.join()}|${f.species}|${f.home}|${f.res}|${loadedN}`;
    if (key === repKey) return;
    repKey = key;
    const seen = {};
    for (const F of pool) {
      const P = open.includes(F.slug) ? paidFor(F) : null;
      if (!P) continue;
      for (const k of Object.keys(REPORTS)) {
        const v = figures(P.report(k, resOf(F)));
        if (!v.length) continue;
        const s = (seen[k] ||= { n: 0, lo: Infinity, hi: -Infinity, states: new Set() });
        s.n++;
        s.lo = Math.min(s.lo, ...v);
        s.hi = Math.max(s.hi, ...v);
        s.states.add(F.slug);
      }
    }
    const back = repBody.contains(document.activeElement) && document.activeElement.id;
    const shows = (k) => seen[k] || f.rep[k] || (!open.length && REPORTS[k].in.some((x) => f.states.includes(x)));
    const box = (k, i, s) => {
      const end = i ? 'most' : 'least';
      return `<label>At ${end}<input id="hf-rep-${k}-${i}" data-rep-end="${i}" type="number" min="0" step="any" inputmode="decimal" aria-label="${esc(`${REPORTS[k].label}, at ${end}`)}" placeholder="${s ? esc(fmtNum(i ? s.hi : s.lo)) : ''}" value="${esc((f.rep[k] || ['', ''])[i])}"${open.length ? '' : ' disabled'}></label>`;
    };
    repBody.innerHTML = Object.entries(REPORT_GROUPS).map(([g, title]) => {
      const items = Object.keys(REPORTS).filter((k) => REPORTS[k].group === g && shows(k));
      return items.length ? `<fieldset class="hf-group"><legend>${title}</legend><div class="hf-rep-grid">${items.map((k) => {
        const s = seen[k];
        const where = s ? `${[...s.states].map(stateName).join(', ')} · ${fmtNum(s.n)} ${s.n === 1 ? 'hunt' : 'hunts'}` : REPORTS[k].in.filter((x) => f.states.includes(x)).map(stateName).join(', ') || 'Not reported by the states picked';
        return `<div class="hf-rep-one" data-rep="${k}"><p><strong>${esc(REPORTS[k].label)}</strong><span class="hf-hint">${esc(where)}${REPORTS[k].hint ? `. ${esc(REPORTS[k].hint)}` : ''}</span></p>
          <div class="hf-rep-ends">${box(k, 0, s)}${box(k, 1, s)}${s ? `<button type="button" class="hp-link-btn" data-sort="rep:${k}" aria-label="Sort hunts by ${esc(REPORTS[k].label)}">Sort</button>` : ''}</div></div>`;
      }).join('')}</div></fieldset>` : '';
    }).join('') || '<p class="hf-hint">The states you picked report none of these for this animal.</p>';
    if (!open.length) repBody.insertAdjacentHTML('afterbegin', '<p class="hf-hint">These filters are part of Pro.</p>');
    if (back) { const x = document.getElementById(back); if (x) x.focus({ preventScroll: true }); }
  }
  /* ---------------------------------------------------------- sliders -- */

  const animals = root.querySelector('.hf-animals');
  /** The hunts the animals are counted from: on the youth page, the youth hunts picked. */
  const countable = () => (youthPage ? flat.filter((F) => youthFits(F, f.youth)) : flat);
  /** The animals with the most hunts in the states picked, as buttons. */
  function drawAnimals() {
    const back = animals.contains(document.activeElement) && document.activeElement.dataset.animal;
    const opts = speciesOptions(countable()).sort((a, b) => b.count - a.count);
    const top = opts.slice(0, ANIMAL_BUTTONS);
    const own = f.species && !top.some((o) => o.value === f.species) ? opts.find((o) => o.value === f.species) || { value: f.species, count: 0 } : null;
    animals.innerHTML = [...top, ...(own ? [own] : [])].map((o) => `<button type="button" class="hf-animal" data-animal="${esc(o.value)}" aria-pressed="${o.value === f.species}"><strong>${esc(cap(o.value))}</strong><span>${fmtNum(o.count)} ${o.count === 1 ? 'hunt' : 'hunts'}</span></button>`).join('');
    if (typeof back === 'string') { const b = animals.querySelector(`[data-animal="${CSS.escape(back)}"]`); if (b) b.focus({ preventScroll: true }); }
  }

  let moving = false;
  const sliders = new Map(); // key → { key, label, dir, unit, stops, … }, as drawn
  const slideValue = (k) => (k.startsWith('rep:') ? (f.rep[k.slice(4)] || ['', ''])[sliders.get(k).dir === 'max' ? 1 : 0] : f[k]);
  let slideKey = null;
  /** Every slider these hunts can use. Built again only when the hunts under them change, never while one moves. */
  function drawSliders() {
    const open = f.states.filter(entitledFor);
    const key = `${f.states.join()}|${open.join()}|${f.species}|${f.home}|${f.res}|${f.youth}|${loadedN}`;
    if (key !== slideKey) {
      slideKey = key;
      const pool = (f.species ? flat.filter((F) => F.group === f.species) : flat).filter((F) => !(f.home && closedTo(F, resOf(F))) && youthFits(F, f.youth || 'quiet') !== false);
      const had = new Map(); // key → { values, hunts, states }
      const add = (k, v, F) => {
        if (!v.length) return;
        const x = had.get(k) || had.set(k, { values: [], hunts: 0, states: new Set() }).get(k);
        x.values.push(...v);
        x.hunts++;
        x.states.add(F.slug);
      };
      for (const F of pool) {
        const P = open.includes(F.slug) ? paidFor(F) : null;
        if (!P) continue;
        if (!P.harvest.skip) add('minHarvest', [P.harvest.value], F);
        if (!P.publicLand.skip) add('minPublic', [P.publicLand.value], F);
        const low = P.low(resOf(F));
        if (!low.skip && isNum(low.value)) add('maxPtsNeeded', [low.value], F);
        for (const k of Object.keys(REPORTS)) add(`rep:${k}`, figures(P.report(k, resOf(F))), F);
      }
      const who = (x) => `${fmtNum(x.hunts)} of ${fmtNum(pool.length)} hunts have it: ${x.states.size > 5 ? `${x.states.size} states` : [...x.states].map(stateName).join(', ')}.`;
      const reports = (want) => Object.keys(REPORTS).filter((k) => want(k) && (had.has(`rep:${k}`) || (!open.length && REPORTS[k].in.some((x) => f.states.includes(x)) && (!TROPHY_ANIMALS[k] || TROPHY_ANIMALS[k].split(', ').includes(f.species))))).map((k) => {
        const x = had.get(`rep:${k}`);
        const pct = REPORTS[k].unit.startsWith('%');
        return { key: `rep:${k}`, label: REPORTS[k].label, dir: REPORTS[k].low ? 'max' : 'min', unit: pct ? '%' : '', stops: pct ? PERCENT_STOPS : x ? stopsFrom(x.values) : [0, 1], spread: pct && x ? spread(x.values) : null, sub: [x && who(x), REPORTS[k].hint].filter(Boolean).join(' ') };
      }).filter((x) => x.stops.length > 1);
      const main = MAIN_SLIDERS.filter((x) => x.key !== 'maxPtsNeeded' || pointStates().length).map((x) => {
        const seen = had.get(x.key);
        const stops = x.key === 'maxPtsNeeded' ? [...new Set([0, ...(seen ? stopsFrom(seen.values) : [1])])] : PERCENT_STOPS;
        return { ...x, stops, spread: seen && x.unit ? spread(seen.values) : null, sub: seen ? `${x.sub} ${who(seen)}` : open.length && x.key !== 'minChance' ? `${x.sub} None of these hunts has it.` : x.sub };
      });
      const trophy = f.species ? reports(isTrophy) : [];
      const more = reports((k) => !isTrophy(k));
      sliders.clear();
      for (const x of [...main, ...trophy, ...more]) sliders.set(x.key, { ...x, locked: !open.length });
      const html = (list) => list.map((x) => sliderHTML({ ...sliders.get(x.key), value: slideValue(x.key) })).join('');
      root.querySelector('.hf-slides-main').innerHTML = html(main);
      root.querySelector('.hf-slides-trophy').innerHTML = html(trophy) || `<p class="hf-hint">${f.species ? `The states you picked print no antler, horn, age or herd figures for ${esc(f.species)}.` : 'Pick an animal above to slide by its antlers, horns, age or herd counts.'}</p>`;
      root.querySelector('.hf-slides-more').innerHTML = html(more) || '<p class="hf-hint">No other figures for these hunts.</p>';
    }
    let on = 0;
    root.querySelectorAll('[data-slide]').forEach((box) => {
      const s = sliders.get(box.dataset.slide);
      const v = slideValue(s.key);
      if (v !== '' && box.closest('.hf-more-slides')) on++;
      showSlide(box, s, v);
      const input = box.querySelector('input');
      if (input !== document.activeElement || valueAt(s.stops, s.dir, input.value) !== v) input.value = placeOf(s.stops, s.dir, v);
    });
    root.querySelector('.hf-more-n').textContent = on ? `(${on} on)` : '';
  }
  function showSlide(box, s, v) {
    const words = sliderWords(s, v);
    box.classList.toggle('is-on', v !== '');
    box.querySelector('output').textContent = words;
    const input = box.querySelector('input');
    input.setAttribute('aria-valuetext', words);
    input.style.setProperty('--at', `${(placeOf(s.stops, s.dir, v) / Math.max(1, s.stops.length - 1)) * 100}%`);
  }
  // While a slider moves only the count and the hunts follow it; the charts catch up when it rests.
  const settle = debounce(() => render(), 350);
  const renderSoon = debounce(() => { shown = PAGE; moving = true; render(); moving = false; settle(); }, 60);
  function onSlide(input) {
    const box = input.closest('[data-slide]');
    const s = sliders.get(box.dataset.slide);
    if (s.locked) { input.value = placeOf(s.stops, s.dir, ''); sayLocked(s.label); return; }
    const v = valueAt(s.stops, s.dir, input.value);
    if (s.key.startsWith('rep:')) {
      const k = s.key.slice(4);
      const r = [...(f.rep[k] || ['', ''])];
      r[s.dir === 'max' ? 1 : 0] = v;
      if (r.some((x) => x !== '')) f.rep[k] = r; else delete f.rep[k];
      for (const i of repBody.querySelectorAll(`[data-rep="${k}"] [data-rep-end]`)) i.value = r[Number(i.dataset.repEnd)];
    } else {
      f[s.key] = v;
      if (s.key === 'minChance') f.fit = '';
    }
    showSlide(box, s, v);
    renderSoon();
  }
  /** A Pro control pressed without Pro: say what it is and where to get it, so it never looks broken. */
  let lockedAt = 0;
  const sayLocked = debounce((what) => {
    if (Date.now() - lockedAt < 5000) return; // one message for a whole drag
    lockedAt = Date.now();
    toast(`${what.replace(/, %$/, '')} is part of Pro.`, 'error');
    proLock.classList.remove('is-flash');
    void proLock.offsetWidth;
    proLock.classList.add('is-flash');
  }, 60);

  function setReport(input) {
    if (!input.validity.valid) { input.reportValidity(); return; }
    const k = input.closest('[data-rep]').dataset.rep;
    const r = [...(f.rep[k] || ['', ''])];
    r[Number(input.dataset.repEnd)] = input.value;
    if (r.some((x) => x !== '')) f.rep[k] = r; else delete f.rep[k];
    shown = PAGE;
    render();
  }

  const pointStates = () => f.states.filter((x) => bySlug[x] && bySlug[x].hasPoints);
  let sortKeys = Object.keys(SORTS);
  function renderSortOptions() {
    const anyDeadline = flat.some((F) => F.deadlines.length);
    const anyPaid = f.states.some(entitledFor);
    sortKeys = Object.keys(SORTS).filter((k) => (k !== 'deadline' || anyDeadline) && (!PRO_SORTS.includes(k) || anyPaid) && (k !== 'points' || pointStates().length) && (k !== 'nrtags' || flat.some((F) => F.tags.NR !== null)));
    if (settled && !sortKeys.includes(f.sort) && !(anyPaid && reportSort(f.sort))) { f.sort = 'code'; f.dir = ''; }
  }

  /** Pro filters: usable when this user's access loads Pro figures for at least one picked state. */
  let lockKey = null;
  function renderProLock() {
    if (!f.states.length) { lockKey = null; proLock.innerHTML = ''; return; } // nothing picked says nothing about the plan
    const open = f.states.filter(entitledFor);
    if (!settled && !open.length) return; // a state still loading may be in the plan
    const key = `${f.states.join()}|${open.join()}|${settled}`;
    if (key === lockKey) return;
    lockKey = key;
    const fields = root.querySelectorAll('.hf-pro-fields input, .hf-pro-fields select');
    fields.forEach((x) => { x.disabled = !open.length && x.type !== 'radio'; }); // a locked chip answers with "part of Pro" (onFilter)
    if (!open.length) {
      for (const k of PAID_FILTERS) { f[k] = k === 'rep' ? {} : ''; setField(k); }
      f.nodraw = false;
      proLock.innerHTML = lockHTML('', { compact: true }).replace('<strong>Subscription required</strong>', '<strong>These sliders are part of Pro</strong><span>You can pick the animal, states, weapon, dates and tags for free. Pro turns on draw chance, harvest success, trophy figures, public land and every other report.</span>');
    } else {
      const locked = settled ? f.states.filter((s) => !entitledFor(s)) : [];
      proLock.innerHTML = locked.length ? `<p class="hf-hint">Pro filters read ${esc(open.map(stateName).join(', '))}. ${esc(locked.map(stateName).join(', '))} ${locked.length === 1 ? 'is' : 'are'} not in your plan, so ${locked.length === 1 ? 'its' : 'their'} hunts are left out while a Pro filter is on.</p>` : '';
    }
  }

  /* ------------------------------------------------------- filtering -- */

  function results() {
    const ctx = filterCtx();
    const all = applyFilters(flat, applied(), ctx);
    groupCounts = {};
    for (const { F } of searchRows(all.rows, f.code)) { const x = fitOf(F); if (x) groupCounts[x.group] = (groupCounts[x.group] || 0) + 1; }
    const out = f.fit ? { ...all, rows: all.rows.filter(({ F }) => { const x = fitOf(F); return x && x.group === f.fit; }) } : all;
    outcome = out;
    if (!moving) { drawWeapons(ctx, out.rows); drawGlance(ctx, out.rows); }
    return searchRows(out.rows, f.code, sorterFor(f, ctx));
  }

  /** One chart's rows: every filter but its own, and the picked chance group. */
  const chartRows = (keys, ctx, kept) => {
    const rows = facetRows(flat, applied(), ctx, keys, kept);
    return f.fit ? rows.filter(({ F }) => { const x = fitOf(F); return x && x.group === f.fit; }) : rows;
  };

  /** How many hunts each weapon would show, with every other filter as it is. A weapon this animal has no hunts for is hidden. */
  function drawWeapons(ctx, kept) {
    const all = new Set((f.species ? flat.filter((F) => F.group === f.species) : flat).flatMap((F) => F.weapons));
    const n = {};
    for (const { F } of chartRows(['weapons'], ctx, kept)) for (const w of F.weapons) n[w] = (n[w] || 0) + 1;
    for (const x of root.querySelectorAll('[data-weapon-n]')) {
      const w = x.dataset.weaponN;
      x.textContent = settled || n[w] ? `(${fmtNum(n[w] || 0)})` : '';
      x.closest('label').hidden = !all.has(w) && !f.weapons.includes(w) && settled;
    }
  }

  /** The live charts: redrawn from the same rows on every change. */
  function drawGlance(ctx, kept) {
    glance.hidden = !flat.length;
    if (!flat.length) { charts.innerHTML = ''; return; }
    const bySpecies = tally(chartRows(['species'], ctx, kept), (F) => F.group).map((x) => ({ ...x, name: cap(x.key) }));
    const loaded = picked.filter((r) => r.kind === 'ok').map((r) => r.slug);
    const n = new Map(tally(searchRows(kept, f.code), (F) => F.slug).map((x) => [x.key, x.value]));
    const byState = loaded.map((slug) => ({ key: slug, name: stateName(slug), value: n.get(slug) || 0 })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
    drawCharts(charts, monthsCard(monthTally(chartRows(['months'], ctx, kept)), f.months)
      + tagsCard(tagFigures(chartRows(['minTags', 'maxTags'], ctx, kept)), f.minTags, f.maxTags)
      + splitCard({ species: bySpecies, states: byState, by: splitBy, all: splitAll, pickedSpecies: f.species }));
  }

  /* ---------------------------------------------------------- render -- */

  function render() {
    if (!ready) return; // load() draws once a state is in
    if (poolMode !== modeNow()) { load(); return; } // a calendar month or a draw result reads another list
    renderProLock();
    renderMe();
    drawReports();
    drawAnimals();
    drawSliders();
    inCompare = new Set(getCompare().map((x) => x.id));
    rows = results();
    renderDates();
    renderNotices();
    const total = flat.length;
    if (settled && selectedId && !byId.has(selectedId)) selectedId = '';
    if (!f.states.length) {
      list.innerHTML = `<li class="hf-none">${emptyHTML('Pick a state', 'Tick one or more states above to search their hunts.')}</li>`;
      setStatus(count, 'No states picked');
    } else if (!total) {
      list.innerHTML = '';
      setStatus(count, picked.every((r) => r.kind === 'unavailable') ? 'Data unavailable' : 'Data Coming Soon');
    } else if (!rows.length && !settled) {
      list.innerHTML = '';
      setStatus(count, countText());
    } else if (!rows.length) {
      const others = states.filter((s) => !f.states.includes(s.slug));
      const hint = others.length && f.code ? ` <button type="button" class="hp-link-btn" data-states-all>Search all ${states.length} states</button>` : '';
      list.innerHTML = `<li class="hf-none">${emptyHTML('No hunts match these filters', `Try a shorter hunt code, a different unit or clear a filter.${hint}`)}</li>`;
      setStatus(count, 'No hunts match these filters');
    } else {
      list.innerHTML = isTable() ? '' : rows.slice(0, shown).map(itemFor).join('');
      setStatus(count, countText());
    }
    root.querySelector('[data-go]').textContent = rows.length ? `See ${fmtNum(rows.length)} ${rows.length === 1 ? 'hunt' : 'hunts'}` : settled ? 'No hunts match' : 'Loading hunts…';
    renderFits();
    renderTable();
    renderTools();
    renderMore();
    if (!selectedId && mq.matches && rows.length && f.code && rows[0].F.source === 'app' && normCode(rows[0].F.code) === normCode(f.code)) selectedId = rows[0].F.id;
    renderDetail(false);
    renderBar();
    syncURL();
  }

  /** The line under the points box and the "points by state" boxes, for the states and animal picked. */
  let heldKey = null;
  function renderMe() {
    const note = root.querySelector('.hf-me-note');
    const noPts = f.states.filter((x) => bySlug[x] && !bySlug[x].hasPoints).map(stateName);
    const parts = [];
    if (!f.home) parts.push(`Every state is read for ${f.res === 'nonresident' || f.res === 'closed-nr' ? 'nonresidents' : 'residents'} until you pick where you live.`);
    else {
      const mine = f.states.find((x) => abbrOf(x) === f.home);
      parts.push(mine ? `You are a resident in ${stateName(mine)}${f.states.length > 1 ? ' and a nonresident everywhere else' : ''}.` : 'You are a nonresident in every state picked.');
    }
    if (noPts.length) parts.push(`${noPts.join(', ')} ${noPts.length === 1 ? 'draws' : 'draw'} without points.`);
    note.textContent = parts.join(' ');
    const yours = root.querySelector('[data-get-yours]');
    const link = getYoursFor(f.states);
    if (yours.dataset.getYours !== link) { yours.dataset.getYours = link; yours.innerHTML = link; }
    const bad = root.querySelector('.hf-pts-bad');
    bad.hidden = !ptsBad;
    bad.textContent = ptsBad;

    const box = root.querySelector('.hf-held');
    const systems = systemsIn(f.species ? flat.filter((F) => F.group === f.species) : flat, f, abbrOf);
    systems.sort((a, b) => stateName(a.slug).localeCompare(stateName(b.slug)) || b.count - a.count);
    box.hidden = !systems.length || (systems.length < 2 && f.states.length < 2 && !Object.keys(f.held).length);
    const n = systems.filter((x) => f.held[x.key] !== undefined).length;
    root.querySelector('.hf-held-n').textContent = n ? `(${n} set)` : '';
    const key = `${systems.map((x) => x.key).join()}`;
    const grid = root.querySelector('.hf-held-grid');
    if (key !== heldKey) {
      heldKey = key;
      grid.innerHTML = systems.map((x, i) => {
        const link = i && systems[i - 1].slug === x.slug ? '' : getYours(x.slug); // once per state: its boxes are listed together
        const label = `${stateName(x.slug)}: ${licenseLabel(x.id, x.species) || x.species || ((sharedBalance(x.id) || {}).label || f.species || 'all animals')}`;
        return `<div class="hf-held-one" data-held="${esc(x.key)}"><span><strong>${esc(label)}</strong><span class="hf-hint">${esc(x.kind === 'weighted' && x.slug === 'colorado' ? 'preference plus weighted points together (3 + 4 = 7)' : x.hunts || x.name)} · ${fmtNum(x.count)} ${x.count === 1 ? 'hunt' : 'hunts'}</span>${link}</span>${stepper('data-held-input', `${label}, ${x.hunts || x.name}`, f.held[x.key] ?? '')}</div>`;
      }).join('');
    }
    grid.querySelectorAll('[data-held-input]').forEach((i) => {
      i.placeholder = f.pts === '' ? '–' : f.pts;
      if (i !== document.activeElement) i.value = f.held[i.closest('[data-held]').dataset.held] ?? '';
    });
  }

  /** The app's groups as buttons, with how many hunts each holds. */
  const fitsBox = root.querySelector('.hf-fits');
  function renderFits() {
    const total = Object.values(groupCounts).reduce((a, n) => a + n, 0);
    fitsBox.hidden = !total && !f.fit;
    if (fitsBox.hidden) { fitsBox.innerHTML = ''; return; }
    const back = fitsBox.contains(document.activeElement) && document.activeElement.dataset.fit;
    fitsBox.innerHTML = [{ key: '', label: 'All', n: total }, ...FIT_GROUPS.map((g) => ({ ...g, n: groupCounts[g.key] || 0 })).filter((g) => g.n || g.key === f.fit)]
      .map((g) => `<button type="button" class="hf-fit" data-fit="${g.key}" aria-pressed="${f.fit === g.key}"><span class="hf-dot is-${g.key || 'all'}" aria-hidden="true"></span><strong>${fmtNum(g.n)}</strong> ${esc(g.label)}${g.hint ? `<span class="hf-hint">${esc(g.hint)}</span>` : ''}</button>`).join('');
    if (typeof back === 'string') { const b = fitsBox.querySelector(`[data-fit="${back}"]`); if (b) b.focus({ preventScroll: true }); }
  }

  /** "62%" / "No drawing" / "Good chance", for a table cell or a card. */
  const groupLabel = (x) => FIT_GROUPS.find((g) => g.key === x.group).label;
  const fitFigure = (x) => (x.under ? 'Under 1%' : isNum(x.pct) ? `${esc(x.pct)}%` : esc(x.group === 'ask' ? 'Enter your points' : groupLabel(x)));
  function fitCardHTML(F) {
    const x = fitOf(F);
    if (!x) return '';
    const need = needWords(x);
    return `<div class="hf-fitline is-${x.group}"><p><span class="hf-dot is-${x.group}" aria-hidden="true"></span><strong>${fitFigure(x)}</strong>${isNum(x.pct) ? ` ${esc(groupLabel(x))}` : ''}${x.points !== null && !x.random && x.group !== 'general' ? ` <span class="small">at ${esc(x.points)} pt${x.points === 1 ? '' : 's'}, ${resOf(F)}</span>` : ''}</p>
      ${need ? `<p class="hf-need">${esc(need)}</p>` : ''}<p class="hf-hint">${esc(x.words)}${x.label ? ` ${esc(x.label)}` : ''}</p></div>`;
  }

  /* The table: one line a hunt, every column sortable, the season drawn on one July-to-June line. */
  function renderTable() {
    const on = rows.length > 0 && isTable();
    tableWrap.hidden = !on;
    list.hidden = on;
    if (!on) { tableWrap.innerHTML = ''; return; }
    const back = tableWrap.contains(document.activeElement) && document.activeElement.dataset.sort;
    const cols = [['code', 'Hunt number'], ['name', 'Hunt'], ...(sortKeys.includes('chance') ? [['chance', 'Draw chance', 'hf-c-chance']] : []), ...(f.states.length > 1 ? [['state', 'State']] : []), ['species', 'Species and weapon', 'hf-opt'], ['season', 'Season'], ['tags', 'Tags', 'hf-num'],
      ...(sortKeys.includes('nrtags') ? [['nrtags', 'Nonresident tags', 'hf-num hf-opt']] : []), ...(sortKeys.includes('deadline') ? [['deadline', 'Next deadline', 'hf-opt']] : [])];
    const DOWN = ['tags', 'nrtags', ...PRO_SORTS]; // these start with the largest
    const th = ([k, label, cls = '']) => {
      const active = f.sort === k;
      const down = DOWN.includes(k) !== (f.dir === 'rev');
      return `<th scope="col" class="${cls}"${active ? ` aria-sort="${down ? 'descending' : 'ascending'}"` : ''}><button type="button" data-sort="${k}">${label}<span class="hf-arrow" aria-hidden="true">${active ? (down ? '↓' : '↑') : '↕'}</span></button>${k === 'season' ? stripAxis(true) : ''}</th>`;
    };
    tableWrap.innerHTML = `<table class="hf-table"><caption class="visually-hidden">Hunts that match your filters. The column buttons sort.</caption><thead><tr>${cols.map(th).join('')}<th scope="col">${user ? 'Compare, save' : 'Compare'}</th></tr></thead><tbody>${rows.slice(0, shown).map(rowFor).join('')}</tbody></table>`;
    if (back) { const b = tableWrap.querySelector(`[data-sort="${back}"]`); if (b) b.focus({ preventScroll: true }); }
  }

  /** Who may use the tag beyond residency, from the agency's own words. */
  const limitsHTML = (F) => (F.seasonYear ? `<span class="pill">${esc(F.seasonYear)}</span>` : '') + (F.limits || []).map((t) => `<span class="pill hf-limit">${esc(t)}</span>`).join('');
  /** The reported figures a filter or the sort is reading, on the hunt itself. */
  const reportsHTML = (F) => activeReportWords(F, f, { res: resOf, paid: paidFor }).map((t) => `<span class="hf-sub hf-figure">${esc(t)}</span>`).join('');
  /** "Last season: 134 hunters, 47 animals taken, 5.2 days per hunter" on a card. */
  function seasonReportHTML(F) {
    const P = entitledFor(F.slug) ? paidFor(F) : null;
    if (!P) return '';
    const on = new Set([...Object.keys(f.rep), reportSort(f.sort)]);
    const list = ['hunters', 'sold', 'taken', 'days', 'happy'].filter((k) => !on.has(k)).map((k) => reportWords(k, P.report(k, resOf(F)))).filter(Boolean);
    return `${reportsHTML(F)}${list.length ? `<p class="hf-meta">Last season: ${esc(list.join(', '))}</p>` : ''}`;
  }
  const codeHTML = (F) => (F.no ? `<span class="hp-code${F.no.length > 12 ? ' is-long' : ''}">${esc(F.no)}</span>` : `<span class="hf-no-code">${numberText(F)}</span>`);
  const none = (text) => `<span class="hp-locked-cell">${text}</span>`;
  const mapLink = (F, cls) => (F.units.length ? unitMapLink(F.slug, F.urlCode || F.code, { name: F.name, ...(cls === undefined ? {} : { cls }) }) : '');
  const figureOf = (F) => { const t = sortFigure(entitledFor(F.slug) ? paidFor(F) : null, f.sort, resOf(F)); return t ? `<span class="hf-sub hf-figure">${esc(t)}</span>` : ''; };
  function rowFor({ F, notes }) {
    const western = F.source === 'western';
    const name = western
      ? `<a class="hf-open" href="${esc(F.href)}">${esc(F.name)}</a>`
      : `<button type="button" class="hf-open" data-open="${esc(F.id)}">${esc(F.name)}</button>`;
    const tags = western ? tagCell(F.tags.total, F, 0, true) : (tagsText(F.raw) === '—' ? none('Not listed') : tagsText(F.raw));
    const nr = F.open.NR === false ? none('Not open') : western ? tagCell(F.tags.NR, F, 2, true) : isNum(F.tags.NR) ? fmtNum(F.tags.NR) : none('Not listed');
    const units = F.units.length ? `Unit${F.units.length > 1 ? 's' : ''} ${F.units.slice(0, 4).join(', ')}${F.units.length > 4 ? ` and ${F.units.length - 4} more` : ''}` : '';
    const chance = () => {
      const x = fitOf(F);
      if (!x) return none('Pro');
      const need = needWords(x);
      return `<span class="hf-dot is-${x.group}" aria-hidden="true"></span><span title="${esc(`${x.words}${x.label ? ` ${x.label}` : ''}`)}">${isNum(x.pct) ? fitFigure(x) : `<span class="hf-word">${fitFigure(x)}</span>`}</span>${isNum(x.drawn) && isNum(x.applicants) ? `<span class="hf-sub">${fmtNum(x.drawn)} of ${fmtNum(x.applicants)} drew</span>` : x.group === 'unknown' && x.words ? `<span class="hf-sub hf-why">${esc(shortWords(x.words))}</span>` : ''}${need ? `<span class="hf-sub">${esc(need)}</span>` : ''}`;
    };
    return `<tr class="hf-row${F.id === selectedId ? ' is-selected' : ''}" data-id="${esc(F.id)}">
      <td>${codeHTML(F)}</td>
      <th scope="row">${name}${units ? `<span class="hf-sub">${esc(units)} · ${mapLink(F, '')}</span>` : ''}${youthPill(F)}${limitsHTML(F)}${reportsHTML(F)}${figureOf(F)}${notesHTML(notes)}</th>
      ${sortKeys.includes('chance') ? `<td class="hf-c-chance">${chance()}</td>` : ''}
      ${f.states.length > 1 ? `<td>${esc(stateName(F.slug))}</td>` : ''}
      <td class="hf-opt">${esc(titleCase(F.species))}${sexWords(F) ? `<span class="hf-sub hf-sex">${esc(cap(sexWords(F)))}</span>` : ''}<span class="hf-sub">${F.weaponText ? esc(brief(titleCase(F.weaponText), 60)) : 'Weapon not published'}</span></td>
      <td class="hf-c-season">${strip(F.ranges)}<span class="hf-sub">${esc(western ? westernSeason(F) : seasonText(F.raw))}</span></td>
      <td class="hf-num">${tags}</td>
      ${sortKeys.includes('nrtags') ? `<td class="hf-num hf-opt">${nr}</td>` : ''}
      ${sortKeys.includes('deadline') ? `<td class="hf-opt">${western ? deadlineText(F, true) : '<a href="/deadlines/">See calendar</a>'}</td>` : ''}
      <td>${F.twin ? '' : `${compareBox(F.id, F.slug, F.name, true)}<span class="hp-save-slot" data-save-slot="${esc(F.id)}">${user ? saveInner({ id: F.id }) : ''}</span>`}</td>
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
    sorts.innerHTML = SORT_PILLS.filter((k) => sortKeys.includes(k) && (!table || ['points', 'harvest', 'public'].includes(k) || k === 'chance')).map((k) => {
        const on = f.sort === k;
        return `<button type="button" class="hf-pill" data-sort="${k}" aria-pressed="${on}">${esc(on && f.dir === 'rev' ? SORT_TURNED[k] : SORTS[k])}${on ? ' <span aria-hidden="true">⇅</span>' : ''}</button>`;
      }).join('') + [...new Set([...Object.keys(f.rep), reportSort(f.sort)].filter(Boolean))].map((k) => {
        const on = reportSort(f.sort) === k;
        const lowFirst = !!REPORTS[k].low !== (on && f.dir === 'rev');
        return `<button type="button" class="hf-pill" data-sort="rep:${k}" aria-pressed="${on}">${esc(REPORTS[k].label)}, ${lowFirst ? 'lowest' : 'highest'} first${on ? ' <span aria-hidden="true">⇅</span>' : ''}</button>`;
      }).join('');
    if (back) { const b = sorts.querySelector(`[data-sort="${back}"]`); if (b) b.focus({ preventScroll: true }); }
    root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.view === 'table') === table)));

    const chip = (key, text, value = '') => `<button type="button" class="hf-chip" data-unset="${key}" data-value="${esc(value)}"><span class="visually-hidden">Remove filter: </span>${esc(text)} <span aria-hidden="true">×</span></button>`;
    const tagWords = f.minTags !== '' && f.maxTags !== '' ? `${f.minTags} to ${f.maxTags} tags` : f.minTags !== '' ? `${f.minTags} or more tags` : f.maxTags !== '' ? `${f.maxTags} or fewer tags` : '';
    const items = [
      f.code.trim() && chip('code', `“${f.code.trim()}”`), f.species && chip('species', cap(f.species)), f.strategy && chip('strategy', STRATEGIES[f.strategy]), f.bag && chip('bag', BAG_OPTIONS[f.bag]), f.alone && chip('alone', 'No overlapping hunts'), f.apart && chip('apart', 'Clear of my saved hunts'), f.res && chip('res', RES_OPTIONS[f.res]),
      ...f.weapons.map((w) => chip('weapons', cap(HUNT_WEAPON_WORDS[w]), w)), ...f.months.map((m) => chip('months', MONTH_LABELS[m - 1], String(m))),
      f.unit.trim() && chip('unit', `Unit ${f.unit.trim()}`), f.kind && chip('kind', KIND_OPTIONS[f.kind]), f.youth !== youthBase && chip('youth', YOUTH_OPTIONS[f.youth]), f.age !== '' && YOUTH_VIEWS.includes(f.youth) && chip('age', `Age ${f.age}`), f.deadline && chip('deadline', DEADLINE_OPTIONS[f.deadline]), f.ym && chip('ym', `Open in ${ymWords(f.ym)}`), f.drew && chip('drew', DREW_OPTIONS[f.drew]), f.nodraw && chip('nodraw', 'With hunts that need no drawing'),
      tagWords && chip('tags', tagWords), f.minNRTags !== '' && chip('minNRTags', `${f.minNRTags} or more nonresident tags`),
      f.minChance !== '' && chip('minChance', `Draw chance ${f.minChance}% or better`), f.maxPtsNeeded !== '' && chip('maxPtsNeeded', `${f.maxPtsNeeded} points or fewer needed`),
      f.minHarvest !== '' && chip('minHarvest', `Harvest success ${f.minHarvest}% or better`), f.minPublic !== '' && chip('minPublic', `Public land ${f.minPublic}% or more`), f.trophy && chip('trophy', TROPHY_OPTIONS[f.trophy]),
      f.cat && chip('cat', f.cat.split('|')[1]), f.land && chip('land', LAND_OPTIONS[f.land]), f.wait && chip('wait', `Waiting period: ${WAIT_OPTIONS[f.wait].toLowerCase()}`), f.minDays !== '' && chip('minDays', `Season of ${f.minDays} days or more`), f.grade && chip('grade', f.grade.split('|')[1]),
      ...Object.entries(f.rep).map(([k, r]) => chip('rep', rangeWords(k, r), k)),
    ].filter(Boolean);
    chips.innerHTML = items.length ? `${items.join('')}<button type="button" class="hp-link-btn" data-clear-filters>Clear filters</button>` : '';
    const n = advanced();
    root.querySelector('.hf-adv-n').textContent = n ? `(${n} on)` : '';
    const reps = Object.keys(f.rep).length;
    root.querySelector('.hf-rep-n').textContent = reps ? `(${reps} on)` : '';
    const locked = settled ? f.states.filter((x) => !entitledFor(x)) : [];
    proStrip.innerHTML = rows.length && locked.length ? `<p>Every figure shown here is free. ${locked.length === f.states.length ? 'Draw odds, applicants and draw history' : `${esc(locked.map(stateName).join(', '))} draw odds, applicants and draw history`} come with Pro. <a href="/pricing/">See plans</a></p>` : '';
  }

  /** True when any hunt of a western state has a draw figure loaded. */
  const hasFigures = (paid) => Object.values(paid).some((p) => (p.o || []).some((x) => isNum(x.a) || isNum(x.pub) || (x.lv || []).length));
  /** Deadlines for the animal being searched, one line per picked state, soonest first (/data/w/draw-dates.json). */
  let drawDates = null; // null until asked for; {} when it could not be read
  function renderDates() {
    datesBox.hidden = true;
    if (!f.species || !f.states.length) return;
    if (!drawDates) {
      drawDates = {};
      fetch('/data/w/draw-dates.json').then((r) => (r.ok ? r.json() : {})).then((d) => { drawDates = d.states || {}; renderDates(); }).catch(() => {});
      return;
    }
    const now = new Date();
    const open = [...datesBox.querySelectorAll('details[open]')].map((d) => d.dataset.state);
    const lines = f.states.filter((slug) => drawDates[slug]).map((slug) => {
      const x = drawDates[slug];
      if (x.lines) { // Oregon's app prints sentences, for controlled big game hunts
        if (!BIG_GAME_GROUPS.includes(f.species) || (flat.length && !flat.some((F) => F.source === 'app' && F.slug === slug && F.group === f.species))) return null;
        const [first, ...more] = x.lines;
        return { sort: sortDay(first.title, todayIn(slug, now)), html: `<li><strong class="hf-dates-st">${esc(stateName(slug))}</strong><div class="hf-dates-when"><strong>${esc(first.title)}</strong><span>${esc(first.text)}</span></div>${more.length ? `<details data-state="${esc(slug)}"${open.includes(slug) ? ' open' : ''}><summary>${more.length} more</summary><ul>${more.map((m) => `<li>${esc(m.text)}</li>`).join('')}</ul></details>` : ''}</li>` };
      }
      const today = todayIn(slug, now);
      const res = f.home ? (abbrOf(slug) === f.home ? 'R' : 'NR') : f.res === 'resident' ? 'R' : f.res ? 'NR' : '';
      const rows = nextDates(x.draws, { species: f.species, res, today, now: new Date() });
      const main = rows.filter((r) => !r.special && r.status !== 'none');
      const list = main.length ? main : rows.filter((r) => r.status !== 'none');
      const first = list.find((r) => r.kind !== 'points only') || list[0]; // a tag's own deadline before a point's
      if (!first) return null;
      const more = list.filter((r) => r !== first);
      const line = (r) => `<div class="hf-dates-when">${whenHTML(r, today)}<span class="hf-dates-n">${esc(r.name)}</span></div>`;
      return { sort: first.sort, html: `<li><a class="hf-dates-st" href="/${esc(slug)}/draws/">${esc(stateName(slug))}</a>${line(first)}${more.length ? `<details data-state="${esc(slug)}"${open.includes(slug) ? ' open' : ''}><summary>${more.length} more</summary>${more.map(line).join('')}</details>` : ''}</li>` };
    }).filter(Boolean).sort((a, b) => a.sort.localeCompare(b.sort));
    if (!lines.length) return;
    const body = `<ul>${lines.map((l) => l.html).join('')}</ul><p><a href="/deadlines/?species=${encodeURIComponent(f.species)}">Every ${esc(f.species)} date</a> · <a href="/plan/">Prices and a plan for the years ahead</a></p>`;
    const title = `<h2 id="hf-dates-h">${esc(cap(f.species))} deadlines</h2>`;
    // Many states make a long list, so it stays folded and the hunts come first.
    datesBox.innerHTML = lines.length > 3
      ? `<details class="hf-dates-all" data-state="all"${open.includes('all') ? ' open' : ''}><summary>${title}<span>${lines.length} states</span></summary>${body}</details>`
      : `${title}${body}`;
    datesBox.hidden = false;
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
      if (r.kind === 'ok' && r.paid && !hasFigures(r.paid)) parts.push(`<div class="hf-notice"><strong>${esc(s.name)}</strong> <span>Draw results are not loaded in HuntPlan yet, so no ${esc(s.name)} hunt has a chance at your points. Seasons, permits and deadlines are here.</span></div>`);
      if (r.kept && !f.ym) parts.push(`<div class="hf-notice"><strong>${esc(s.name)}</strong> <span>Two seasons are listed: the newest one, and ${fmtNum(r.kept)} ${r.kept === 1 ? 'hunt' : 'hunts'} from the season before that ${r.kept === 1 ? 'is' : 'are'} not over yet. Each hunt says its season.</span></div>`);
      if (r.older) parts.push(`<div class="hf-notice"><strong>${esc(s.name)}</strong> <span>${fmtNum(r.older)} ${esc(s.name)} hunts whose season is over (kept for their draw history) are not searched here. They are on the ${esc(s.name)} hunt list.</span></div>`);
    }
    const hidden = !f.youth && !f.code.trim() && !f.drew ? flat.filter((F) => F.youth === true && (!f.species || F.group === f.species)).length : 0;
    if (hidden) parts.push(`<div class="hf-notice"><span>${fmtNum(hidden)} youth-only ${hidden === 1 ? 'hunt is' : 'hunts are'} hidden.</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-youth-all>Show them</button></div>`);
    for (const x of f.species ? notListed([f.species], f.states) : []) parts.push(`<div class="hf-notice"><span>${esc(x.text)} <a href="${esc(x.href)}" rel="noopener">${esc(x.link)}</a></span></div>`);
    if (f.apart && !savedRanges.length) parts.push('<div class="hf-notice"><span>None of your saved hunts has season dates, so nothing is skipped. Save a hunt first.</span></div>');
    const missed = picked.filter((r) => r.paidMissed).map((r) => r.slug);
    if (missed.length) parts.push(`<div class="hf-notice hf-notice-error"><strong>Pro figures didn’t load for ${esc(missed.map(stateName).join(', '))}.</strong> <span>You have access. Until they load, Pro filters leave these hunts out.</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-retry>Try again</button></div>`);
    const locked = Object.entries(outcome.locked).filter(([slug]) => !missed.includes(slug));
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
      parts.push(`<div class="hf-notice"><details class="hf-left"><summary>${f.unpublished ? `${fmtNum(n)} hunts shown without a figure a filter reads` : `${fmtNum(n)} ${n === 1 ? 'hunt' : 'hunts'} left out: the figure a filter reads isn’t available`}</summary><ul>${items.join('')}</ul></details>
        <button type="button" class="btn btn-sm hp-btn-quiet" data-unpublished>${f.unpublished ? 'Hide them' : 'Show them too'}</button></div>`);
    }
    const note = partyNote(f.party, f.states);
    if (note) parts.unshift(note);
    notices.innerHTML = parts.join('');
  }

  function countText() {
    const n = rows.length;
    const inN = arrived.filter(Boolean).length;
    if (!settled && !n) return `Loading hunts… ${inN} of ${f.states.length} states searched`;
    const where = f.states.length === 1 ? ` in ${stateName(f.states[0])}` : settled ? ` · ${f.states.length} states searched` : ` so far · ${inN} of ${f.states.length} states searched, more loading`;
    // The count and the youth-only hunts left out of it add up to the number on the home page.
    const kids = onlyYouthHidden() ? flat.filter((F) => F.youth === true).length : 0;
    const old = kids ? flat.filter((F) => F.drawOver).length : 0;
    const base = `${n.toLocaleString('en-US')} ${n === 1 ? 'hunt' : 'hunts'}${where}${f.code.trim() ? ` for “${f.code.trim()}”` : ''}${kids && settled ? ` · ${fmtNum(kids)} youth-only ${kids === 1 ? 'hunt' : 'hunts'} hidden (${fmtNum(flat.length - old)} ${old ? `in the newest lists and ${fmtNum(old)} still open from the season before` : 'in all'})` : ''}`;
    return n > shown ? `${base} · showing ${Math.min(shown, n).toLocaleString('en-US')}` : base;
  }

  /** True when nothing narrows the list but the youth-only rule: then shown + hidden is every hunt. */
  const onlyYouthHidden = () => { const q = filtersToParams(applied()); for (const k of ['states', 'sort', 'dir', 'pts', 'held', 'youth']) q.delete(k); return !f.youth && !String(q) && !f.fit; };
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

  const notPublished = (agency) => notPublishedBy(agency).replace(/^N/, 'n');
  const brief = (t, n) => (t.length > n ? `${t.slice(0, n).replace(/[\s;,/]+\S*$/, '')}…` : t);
  const shortWords = (t) => { const x = String(t).split(/(?<=\.)\s/)[0]; return x.length > 90 ? `${x.slice(0, 87).replace(/\s+\S*$/, '')}…` : x; };
  const resKey = () => (f.res === 'closed-nr' ? 'nonresident' : f.res);
  const itemFor = ({ F, notes }) => (F.source === 'western' ? westernItemHTML(F, notes) : itemHTML(F, notes));

  const notesHTML = (notes) => (notes && notes.length ? `<ul class="hf-flags">${notes.map((n) => `<li><strong>${esc(n.label)}:</strong> ${esc(n.reason)}</li>`).join('')}</ul>` : '');

  function westernSeason(F) {
    const s = F.raw.season || [];
    const dated = s.filter((x) => x.open || x.close);
    const each = [...new Set(dated.map((x) => fmtSeason(x.open, x.close)))]; // a hunt with many lines repeats its dates
    return each.length ? `${each.slice(0, 4).join('; ')}${each.length > 4 ? ` and ${each.length - 4} more (see the hunt page)` : ''}` : F.seasonWords ? F.seasonWords : `Season dates ${notPublished(F.agency)}`;
  }
  // A hunt's tag figure; else the agency's word ("Unlimited"); else each line's own figure when the lines differ.
  const tagCell = (v, F, i = 0, short = false) => {
    if (isNum(v)) return fmtNum(v);
    if (i === 0 && F.tags.printed) return esc(/^unl\.?$/i.test(F.tags.printed) ? 'Unlimited' : F.tags.printed);
    const by = [...new Set(((F.tags && F.tags.lines) || []).map((l) => l[i]).filter(isNum))];
    if (by.length) return `${by.map(fmtNum).join(' / ')} <span class="small">(differs by line)</span>`;
    return `<span class="hp-locked-cell">${esc(short ? 'Not published' : notPublishedBy(F.agency))}</span>`;
  };

  function deadlineText(F, short = false) {
    const res = f.home ? resOf(F) : f.res === 'resident' ? 'resident' : f.res ? 'nonresident' : '';
    if (res && ((F.how && F.how[res === 'nonresident' ? 'NR' : 'R'] === 'otc') || F.noDraw === (res === 'nonresident' ? 'NR' : 'R'))) return '<span class="hp-locked-cell">No application</span>';
    const next = nextDeadline(F, res, today);
    if (next) return `${esc(fmtDate(next.close))}${[next.closeTime, laterWords(next, F)].filter(Boolean).length ? ` <span class="small">${esc([next.closeTime, laterWords(next, F)].filter(Boolean).join(', '))}</span>` : ''}`;
    const dated = deadlinesFor(F, res);
    if (dated.length) return `<span class="hp-locked-cell">Closed ${esc(fmtDate(dated.map((d) => d.close).sort().pop()))}</span>`;
    return `<span class="hp-locked-cell">${esc(F.deadlines.length ? (short ? 'Not published' : notPublishedBy(F.agency)) : 'No application')}</span>`;
  }

  const kindLabel = (k) => KIND_WORDS[k] || (k ? titleCase(k) : 'Kind not stated');

  function westernPaidHTML(F) {
    const s = bySlug[F.slug] || {};
    if (!entitledFor(F.slug)) return '';
    if (F.twin) return fitCardHTML(F);
    const P = paidFor(F);
    if (!P) return `<p class="small">${esc(notPublishedBy(F.agency))}</p>`;
    const low = P.low(resOf(F));
    const hs = P.harvest;
    const pl = P.publicLand;
    const miss = `<span class="hp-locked-cell">${esc(notPublishedBy(F.agency))}</span>`;
    return `${fitCardHTML(F)}<dl class="hf-stats">
      ${s.hasPoints ? `<div><dt>Lowest points drawn last year</dt><dd>${low.printed ? esc(low.printed) : low.skip ? miss : esc(low.value)}</dd></div>` : ''}
      <div><dt>Harvest success</dt><dd>${hs.skip ? miss : `${esc(hs.value)}%${hs.year ? ` <span class="small">(${esc(hs.year)})</span>` : ''}${hs.note ? `<span class="hf-hint">${esc(hs.note)}</span>` : ''}`}</dd></div>
      <div><dt>Public land</dt><dd>${pl.skip ? miss : `${esc(pl.value)}%${pl.measured ? ' <span class="small">(measured by HuntPlan)</span>' : ''}`}</dd></div>
    </dl>`;
  }

  function westernItemHTML(F, notes) {
    const s = bySlug[F.slug] || {};
    const nrClosed = F.open.NR === false;
    return `<li class="hf-item" data-id="${esc(F.id)}">
      <div class="hf-item-top">
        ${codeHTML(F)}
        <span class="hf-state">${esc(stateName(F.slug))}</span>
        <span class="pill">${esc(kindLabel(F.kind))}</span>
        ${s.hasPoints === false ? '<span class="pill pill-random">No Preference Point System</span>' : ''}
        ${youthPill(F)}${limitsHTML(F)}
      </div>
      <h3 class="hf-name"><a class="hf-open" href="${esc(F.href)}">${esc(F.name)}</a></h3>
      <p class="hf-meta">${[titleCase(F.species), cap(sexWords(F)), F.weaponText ? titleCase(F.weaponText) : `Weapon ${notPublished(F.agency)}`, F.units.length ? `Unit${F.units.length > 1 ? 's' : ''} ${F.units.slice(0, 12).join(', ')}${F.units.length > 12 ? ` and ${F.units.length - 12} more` : ''}` : ''].filter(Boolean).map(esc).join(' · ')}</p>
      ${strip(F.ranges)}<p class="hf-season">${esc(westernSeason(F))}</p>
      <dl class="hf-stats">
        <div><dt>Tags</dt><dd>${tagCell(F.tags.total, F)}</dd></div>
        <div><dt>Nonresident tags</dt><dd>${nrClosed ? (F.closedNR === true ? 'Closed to nonresidents' : 'Not open to nonresidents') : tagCell(F.tags.NR, F, 2)}</dd></div>
        <div><dt>Next deadline</dt><dd>${deadlineText(F)}</dd></div>
      </dl>
      ${westernPaidHTML(F)}${seasonReportHTML(F)}
      ${notesHTML(notes)}
      <p class="hp-prov">Data year ${esc(F.year || '—')} · Source: ${esc(F.agency)} · <a href="${esc(F.href)}">Hunt page with the agency’s lines</a></p>
      ${F.twin ? '<p class="hf-hint">This hunt number is used again for the next season, so the hunt page starts with that one. This season is under “Other years”.</p>' : `<div class="hf-actions">${compareBox(F.id, F.slug, F.name)}${saveButton({ id: F.id })}${mapLink(F)}</div>`}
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
    const tp = s.hasPoints ? targetPointsFor(h, resOf(F)) : null;
    return `<li class="hf-item${h.id === selectedId ? ' is-selected' : ''}" data-id="${esc(h.id)}">
      <div class="hf-item-top">
        <span class="hp-code">${esc(h.huntCode)}</span>
        <span class="hf-state">${esc(stateName(r.state))}</span>
        ${s.hasPoints === false ? '<span class="pill pill-random">No Preference Point System</span>' : ''}${youthPill(F)}${limitsHTML(F)}
      </div>
      <h3 class="hf-name"><button type="button" class="hf-open" data-open="${esc(h.id)}">${esc(h.name || h.huntCode)}</button></h3>
      <p class="hf-meta">${[titleCase(h.species), titleCase(h.weapon), fmtResidency(h.residency), unitsText(h)].filter(Boolean).map(esc).join(' · ')}</p>
      ${strip(F.ranges)}<p class="hf-season">${esc(seasonText(h))}</p>
      ${fitCardHTML(F)}${seasonReportHTML(F)}
      ${paid ? `<dl class="hf-stats">
          <div><dt>Tags</dt><dd>${tagsText(h)}</dd></div>
          ${s.hasPoints ? `<div><dt>Target points</dt><dd>${tp === null ? esc((h.appOdds && h.appOdds.targetLabel) || '—') : tp}</dd></div>` : `<div><dt>Applicants${resKey() ? ` (${fmtResidency(resKey()).toLowerCase()})` : ''}</dt><dd>${fmtNum(h.applicants && h.applicants[resKey() || 'total'])}</dd></div>`}
        </dl>` : `${isNum(h.tags) || tagsText(h) !== '—' ? `<dl class="hf-stats"><div><dt>Tags</dt><dd>${tagsText(h)}</dd></div></dl>` : ''}`}
      ${notesHTML(notes)}
      <p class="hp-prov">Data year ${esc(h.year || r.year || '—')} · Source: ${sourceShortHTML(h, r.sources)}</p>
      <div class="hf-actions">
        ${compareBox(h.id, r.state, h.name || h.huntCode)}
        ${saveButton(h)}
        ${mapLink(F)}
      </div>
    </li>`;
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
    const pts = (byId.get(h0.id) && ptsOf(byId.get(h0.id).F)) || 0;
    const d = details.get(h0.id) || { status: 'loading' };
    // The full record from /api/hunt (public fields always; paid when entitled) over the list row.
    const h = d.status === 'ok' && d.hunt ? { ...h0, ...d.hunt, appOdds: d.hunt.appOdds || h0.appOdds } : h0;
    const paid = hasPaid(h);
    const D = h.details || {};
    const facts = [
      /^GEN-/.test(h.huntCode) ? ['Hunt number', 'None. The agency prints no number for this general season'] : [/^\d|^[A-Z]{2}\d/.test(h.huntCode) ? 'Official hunt number' : 'Tag name', `<span class="hp-code">${esc(h.huntCode)}</span>`],
      ['State', esc(s.name || titleCase(r.state))],
      ['Data year', esc(h.year || r.year || '—')],
      ['Species', esc(titleCase(h.species))],
      ['Weapon', esc(titleCase(h.weapon))],
      ['Residency', esc(fmtResidency(h.residency))],
      ['Unit(s)', `${esc((h.units || []).join(', ') || '—')}${(h.units || []).length ? ` · ${unitMapLink(r.state, h.huntCode, { cls: '' })}` : ''}`],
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
      paidHTML = `${oddsSectionHTML(h, r, s, d, pts)}<h3 class="hf-detail-sub">Draw results (${esc(h.drawYear || h.year || '')})</h3><dl class="hp-facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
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
  function oddsSectionHTML(h, r, s, d, held) {
    const adapter = getAdapter(r.state);
    const app = (adapter && adapter.appRules) || {};
    const full = hasPaidDetail(h);
    const pts = s.hasPoints ? Math.max(0, Math.floor(held)) : 0;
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
        const t = app.targetPointsDisplay(D, residencyIn(f, abbrOf(r.state)) === 'nonresident' ? 'Nonresident' : 'Resident');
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
        const R = residencyIn(f, abbrOf(r.state)) === 'nonresident' ? 'Nonresident' : 'Resident';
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
      <a class="btn btn-sm btn-accent" href="${esc(`${compareHref(c)}${whoQuery(f)}`)}"${c.length < 2 ? ' aria-disabled="true"' : ''}>Compare${c.length < 2 ? ' (pick 2+)' : ''}</a>
      <button type="button" class="btn btn-sm hp-btn-quiet hp-on-dark" data-clear-compare>Clear</button></div>`;
  }

  function syncURL() {
    const q = filtersToParams(f);
    // The default pick (the app states) stays out of the link, so old links and the plain /hunts/ look the same.
    if (f.states.length === defaultStates.length && f.states.every((s) => defaultStates.includes(s))) q.delete('states');
    if (f.youth === youthBase) q.delete('youth');
    if (sortPicked) q.set('sort', f.sort);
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

  /** Once a hunter says who they are, the best chance comes first (the app's order) unless they picked another. */
  function bestFirst() {
    if (!sortPicked && f.sort === 'code' && !f.dir && f.states.some(entitledFor)) f.sort = 'chance';
  }
  function setHeld(input) {
    ptsBad = input.validity.badInput ? pointsProblem('x').replace('“x”', 'That') : pointsProblem(input.value);
    if (ptsBad) { renderMe(); return; }
    const key = input.closest('[data-held]').dataset.held;
    if (input.value === '') delete f.held[key]; else f.held[key] = input.value;
    readParty(store.save({ held: { [key]: input.value } }));
    shown = PAGE;
    f.fit = '';
    bestFirst();
    render();
  }

  const onFilter = (e) => {
    const t = e.target;
    if (!t.name) return;
    shown = PAGE;
    if (LISTS.includes(t.name)) {
      const vals = readList(t.name);
      if (t.name === 'states') {
        f.states = slugs.filter((s) => vals.includes(s));
        f.fit = '';
        selectedId = '';
        load();
        return;
      }
      f[t.name] = t.name === 'months' ? vals.map(Number) : HUNT_WEAPONS.filter((w) => vals.includes(w));
      render();
      return;
    }
    if (t.name === 'apart') { f.apart = t.checked; savedChanged().then(render); return; }
    if (FLAGS.includes(t.name)) { f[t.name] = t.checked; render(); return; }
    if (!(t.name in f)) return;
    if (t.name === 'strategy' && t.value && !f.states.some(entitledFor)) { setField('strategy'); sayLocked('Draw strategy'); return; }
    if (t.name === 'pts') { ptsBad = t.validity.badInput ? pointsProblem('x').replace('“x”', 'That') : pointsProblem(t.value); if (ptsBad) { renderMe(); return; } }
    if (t.type === 'number' && !t.validity.valid) { t.reportValidity(); return; } // the browser says what fits
    f[t.name] = t.value;
    if (t.name === 'youth') { if (!YOUTH_VIEWS.includes(f.youth)) { f.age = ''; setField('age'); } showAge(); if (youthPage) refreshOptions(); }
    if (['strategy', 'minChance', 'pts', 'home', 'res', 'species'].includes(t.name)) f.fit = ''; // the group picked belongs to the old answer
    if (t.name === 'pts') { store.save({ pts: f.pts }); bestFirst(); }
    if (t.name === 'home') { readParty(store.save({ home: f.home })); bestFirst(); }
    render();
  };
  const debounced = debounce(onFilter, 180);
  const heldSoon = debounce(setHeld, 180);
  const reportSoon = debounce(setReport, 180);
  form.addEventListener('input', (e) => (e.target.type === 'range' ? onSlide(e.target) : e.target.matches('[data-held-input]') ? heldSoon(e.target) : e.target.matches('[data-rep-end]') ? reportSoon(e.target) : e.target.matches('input[type=search], input[name=unit], input[type=number]') ? debounced(e) : null));
  form.addEventListener('change', (e) => (e.target.tagName === 'SELECT' || ['checkbox', 'radio'].includes(e.target.type) ? onFilter(e) : null));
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
      Object.assign(f, emptyFilters(), { states: keep, youth: youthBase, home: f.home, pts: f.pts, held: f.held, party: f.party, sort: f.sort, dir: f.dir }); // who you are and your order stay
      selectedId = '';
      shown = PAGE;
      writeForm();
      refreshOptions();
      render();
    });
  });

  const pickStates = (list, focusCount = false) => {
    f.fit = '';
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
    const step = e.target.closest('[data-step]');
    if (step) {
      const input = step.parentElement.querySelector('input');
      const from = input.value === '' ? (input.matches('[data-held-input]') && f.pts !== '' ? Number(f.pts) : null) : Number(input.value);
      input.value = String(from === null ? 0 : Math.min(POINTS_MAX, Math.max(0, from + Number(step.dataset.step))));
      if (input.name === 'pts') onFilter({ target: input }); else setHeld(input);
      return;
    }
    const animal = e.target.closest('[data-animal]');
    if (animal) { f.species = f.species === animal.dataset.animal ? '' : animal.dataset.animal; f.fit = ''; changed(); return; }
    const fit = e.target.closest('[data-fit]');
    if (fit) { f.fit = f.fit === fit.dataset.fit ? '' : fit.dataset.fit; shown = PAGE; render(); return; }
    if (e.target.closest('[data-youth-all]')) { f.youth = 'all'; changed(); focusEl(count, { preventScroll: true }); return; }
    const bar = e.target.closest('[data-act]');
    if (bar) { onChart(bar); return; }
    const sort = e.target.closest('[data-sort]');
    if (sort) {
      f.dir = f.sort === sort.dataset.sort && !f.dir ? 'rev' : '';
      f.sort = sort.dataset.sort;
      sortPicked = true;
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
      if (k === 'rep') delete f.rep[off.dataset.value];
      else if (k === 'tags') Object.assign(f, { minTags: '', maxTags: '' });
      else if (Array.isArray(f[k])) f[k] = f[k].filter((x) => String(x) !== off.dataset.value);
      else f[k] = FLAGS.includes(k) || HIDDEN_FLAGS.includes(k) ? false : k === 'youth' ? youthBase : '';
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
    if (e.target.closest('[data-states-none]')) { pickStates([]); return; }
    if (e.target.closest('[data-unpublished]')) { f.unpublished = !f.unpublished; writeForm(); render(); return; }
    if (e.target.closest('[data-go]')) { count.focus({ preventScroll: true }); count.scrollIntoView({ block: 'start' }); return; }
    if (e.target.closest('[data-more]')) { showMore(); return; }
    if (e.target.closest('[data-close]')) { closeDetail(); return; }
    if (e.target.closest('[data-retry]')) { load(); return; }
    if (e.target.closest('[data-save-search]')) {
      const name = [...chips.querySelectorAll('.hf-chip')].map((c) => c.childNodes[1].textContent.trim()).join(', ') || (youthPage ? 'Youth hunts' : 'All hunts');
      const r = saveSearch({ name: f.states.length < slugs.length && f.states.length < 4 ? `${name}, ${f.states.map(stateName).join(', ')}` : name, url: location.pathname + location.search, n: rows.length, today });
      toast(r.ok ? 'Search saved in this browser. Find it on Search and your dashboard.' : r.error, r.ok ? 'success' : 'error');
      return;
    }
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
    savedChanged();
    toast(on ? 'Removed from saved hunts' : 'Hunt saved to your account', 'success');
    rerenderButtons();
  }

  /** Season dates of the saved hunts, in every state: a state that isn't picked is read only while the filter is on. */
  async function readSaved() {
    const at = (id) => (parseWesternSavedId(id) || {}).state || slugs.find((s) => id.startsWith(`${s}-`));
    const from = f.apart ? [...new Set([...saved].map(at))].filter((s) => bySlug[s] && !f.states.includes(s)) : [];
    const more = (await Promise.all(from.map((s) => loadState(s)))).flatMap((r) => r.records);
    savedRanges = [...flat, ...more].filter((F) => saved.has(F.id) && F.ranges.length).map((F) => ({ key: F.key, ranges: F.ranges }));
  }
  async function savedChanged() {
    await readSaved();
    if (f.apart) render();
  }

  function rerenderButtons() {
    root.querySelectorAll('[data-save-slot]').forEach((slot) => {
      const had = slot.contains(document.activeElement);
      slot.innerHTML = saveInner({ id: slot.dataset.saveSlot });
      if (had && slot.firstElementChild) slot.firstElementChild.focus();
    });
  }

  /* ------------------------------------------------------------ start -- */

  /** The party whose rules are on for the person shown. A link with its own hunter in it stays that one hunter's. */
  async function readParty(after = null) {
    if (linked) return;
    await after;
    const party = await activeParty(store.profile());
    if ((party && party.key) === (f.party && f.party.key)) return;
    f.party = party;
    f.fit = '';
    bestFirst();
    if (ready) render();
  }

  load();
  readParty();
  const me = await getMe();
  if (me) {
    user = me.user;
    const kept = await store.account(); // the planner profile in the account, when there is one
    if (kept && !linked) { Object.assign(f, mine(kept)); writeForm(); render(); readParty(); }
    const r = await api('/api/saved-hunts');
    if (r.ok) for (const s of listFrom(r.data, 'savedHunts', 'saved', 'items', 'hunts')) if (s && (s.huntId || s.id)) saved.add(s.huntId || s.id);
    savedChanged();
    rerenderButtons();
  }
}

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : ''; }

function uniq(arr) {
  const seen = new Map();
  for (const v of arr) {
    if (v === null || v === undefined || v === '') continue;
    const k = String(v).toLowerCase();
    if (!seen.has(k)) seen.set(k, String(v));
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
