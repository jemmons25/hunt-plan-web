// /search/ (src/search-pages.mjs): the box, what was understood, and the hunts. Reading the words is search-core.js,
// loading and figures are search-data.js; both use the Hunt Explorer's own code, so the same filters find the same hunts.
import {
  COMPARE_MAX, compareHref, debounce, esc, fmtDate, fmtNum, fmtSeason, getCompare, initHeader, isNum, lockHTML, readJSONAttr, setCompare, titleCase, toast,
} from './lib.js';
import { POINTS_MAX, deadlinesFor, laterWords, nextDeadline, numberText, pointsProblem, searchRows, sexWords, sortFigure, sorterFor } from './finder-core.js';
import { FIT_GROUPS, whoQuery } from './finder-fit.js';
import { strip } from './finder-charts.js';
import { activeParty, partyNote } from './people-ui.js';
import { createHunterStore } from './finder-hunter.js';
import { seasonText } from './hunt-data.js';
import { loadSaved, toggleSaved } from './hunt-saves.js';
import { dollars } from './costs.js';
import { todayIso } from './my-hunter-ui.js';
import { US_STATES } from './western-plan-lib.js';
import { getYoursFor } from './points-links.js';
import { COVERED, EXAMPLES, MAX_QUERY, buildLex, explorerLink, parseQuery, relaxations, runSearch, setAsidePro, withWho, withoutChip } from './search-core.js';
import { answerFor, maybeQuestion } from './search-answers.js';
import { hrefOf, loadCosts, loadState, searchCtx } from './search-data.js';
import { SEARCHES_MAX, countWords, noteCount, readSearches, removeSearch, renameSearch, saveSearch } from './saved-searches.js';

const PAGE = 25;
const SORTS = { deadline: 'Next deadline', season: 'Season start', tags: 'Most tags', cost: 'Lowest cost', state: 'State', chance: 'Best draw chance', points: 'Best use of my points', harvest: 'Highest harvest success', public: 'Most public land' };
const PRO_SORTS = ['chance', 'points', 'harvest', 'public'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const root = document.getElementById('hunt-search');
const plural = (n, one, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;


if (root) init();

function init() {
  initHeader();
  const states = readJSONAttr(root, 'data-states', []).filter((s) => s && s.slug);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const nameOf = (slug) => (bySlug[slug] ? bySlug[slug].name : titleCase(slug));
  const abbrOf = (slug) => (bySlug[slug] && bySlug[slug].abbr) || '';
  const today = todayIso();
  const table = window.matchMedia('(min-width: 1024px)');
  const store = createHunterStore();
  let who = store.read();

  root.innerHTML = `
    <form class="sr-form" role="search">
      <label for="sr-q">What do you want to hunt?</label>
      <div class="sr-box"><input id="sr-q" type="search" name="q" maxlength="${MAX_QUERY}" autocomplete="off" autocapitalize="sentences" enterkeyhint="search" placeholder="Example: cow elk in Idaho in October" aria-describedby="sr-help"><button type="submit" class="btn btn-accent">Search</button></div>
      <p id="sr-help" class="small">Animal, state, weapon, dates, cost, points, deadline, unit or hunt number, in any order.</p>
      <details class="sr-you"><summary>Your home state, points and dates <span class="sr-you-now"></span></summary>
        <div class="sr-you-grid">
          <label>Where do you live?<select name="home"><option value="">Not set</option>${US_STATES.map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('')}</select></label>
          <label>Your points<input name="pts" type="number" min="0" max="${POINTS_MAX}" step="any" inputmode="decimal" placeholder="None"></label>
          <label>Hunt from<input name="from" type="date"></label>
          <label>Hunt until<input name="to" type="date"></label>
        </div>
        <p class="small">Your points: ${getYoursFor()}. Points can differ by state and animal: set them on <a href="/points/">My Points</a>. Everything here stays in this browser unless you sign in.</p>
        <p class="sr-bad" role="alert" hidden></p>
      </details>
    </form>
    <section class="sr-start" aria-labelledby="sr-ex-h"><h2 id="sr-ex-h">Try one of these</h2><ul class="sr-examples">${EXAMPLES.map((t) => `<li><a href="/search/?q=${encodeURIComponent(t)}" data-ask="${esc(t)}">${esc(t)}</a></li>`).join('')}</ul></section>
    <section class="sr-out" aria-labelledby="sr-count" hidden>
      <div class="sr-read"><div class="sr-chips" role="group" aria-label="What was understood. Press one to take it out."></div><div class="sr-notes"></div></div>
      <div class="sr-head"><h2 id="sr-count" tabindex="-1" role="status" aria-live="polite"></h2>
        <div class="sr-tools"><label class="sr-sort">Sort by<select name="sort"></select></label><button type="button" class="btn btn-sm hp-btn-quiet" data-save-search>Save this search</button><a class="btn btn-sm hp-btn-quiet" data-refine href="/hunts/">Refine in Hunt Explorer</a></div></div>
      <div class="sr-say hf-notices"></div>
      <div class="sr-list"></div>
      <div class="sr-more" hidden><button type="button" class="btn hp-btn-forest" data-more></button></div>
    </section>
    <section class="sr-kept" id="saved" aria-labelledby="sr-kept-h" hidden><h2 id="sr-kept-h">Saved searches</h2><p class="small">Kept in this browser, up to ${SEARCHES_MAX}.</p><ul class="sr-saved"></ul></section>
    <div class="hf-comparebar" hidden></div>`;

  const $ = (s) => root.querySelector(s);
  const form = $('.sr-form');
  const box = form.elements.namedItem('q');
  const you = $('.sr-you');
  const [out, start, chipsEl, notesEl, count, say, listEl, more, sortEl, keptEl, bar] = ['.sr-out', '.sr-start', '.sr-chips', '.sr-notes', '#sr-count', '.sr-say', '.sr-list', '.sr-more', '[name="sort"]', '.sr-kept', '.hf-comparebar'].map($);

  // What this page is showing: the words, and the few choices words can't carry. All of it is in the address.
  const st = { q: '', from: '', to: '', youth: false, unp: false, strict: false, sort: '', dir: '', nohome: false, hunts: false, shown: PAGE };
  const loaded = new Map(); // slug → loadState() result
  const pending = new Map(); // slug → its promise
  const fees = new Map(); // slug → costs.json, or null when it failed
  let feesWanted = new Set();
  let lex = null;
  let lexKey = '';
  let units = new Set();
  let memo = new Map(); // figures worked out from the loaded data
  let last = null; // { p, locked, rows, ctx, found } as drawn
  let saved = { ids: new Set(), account: false };

  /* ---------------------------------------------------------- address -- */

  function read() {
    const p = new URLSearchParams(location.search);
    const flag = (k) => p.get(k) === '1';
    Object.assign(st, {
      q: (p.get('q') || '').slice(0, MAX_QUERY * 2), from: ISO.test(p.get('from') || '') ? p.get('from') : '', to: ISO.test(p.get('to') || '') ? p.get('to') : '',
      youth: flag('youth'), unp: flag('unpublished'), strict: flag('named'), nohome: flag('nohome'), hunts: flag('hunts'), sort: SORTS[p.get('sort')] ? p.get('sort') : '', dir: p.get('dir') === 'rev' ? 'rev' : '', shown: PAGE,
    });
    box.value = st.q;
    form.elements.namedItem('from').value = st.from;
    form.elements.namedItem('to').value = st.to;
  }
  function address() {
    const p = new URLSearchParams();
    if (st.q.trim()) p.set('q', st.q.trim());
    for (const k of ['from', 'to', 'sort', 'dir']) if (st[k]) p.set(k, st[k]);
    for (const [k, name] of [['youth', 'youth'], ['unp', 'unpublished'], ['strict', 'named'], ['nohome', 'nohome'], ['hunts', 'hunts']]) if (st[k]) p.set(name, '1');
    return `/search/${String(p) ? `?${p}` : ''}`;
  }
  const mark = (push) => { const u = address(); if (u !== location.pathname + location.search) history[push ? 'pushState' : 'replaceState'](null, '', u); };
  const asked = () => !!(st.q.trim() || (st.from && st.to));

  /** A new question starts clean: choices made for the last one don't carry over. */
  function ask(q, { focus = false } = {}) {
    if (q !== st.q) Object.assign(st, { youth: false, unp: false, strict: false, sort: '', dir: '', hunts: false });
    st.q = q.replace(/\s+/g, ' ').trim();
    st.shown = PAGE;
    box.value = st.q;
    mark(true);
    go();
    if (focus && !out.hidden) { count.focus({ preventScroll: true }); if (out.getBoundingClientRect().top < 0) form.scrollIntoView({ block: 'start' }); }
  }

  /* ----------------------------------------------------------- reading -- */

  const anyPro = () => [...loaded.values()].some((s) => s.entitled);
  /** Words → what to run. `skip` = a chip that isn't words ('dates' from the boxes, 'who' from the saved home). */
  function compile(q, skip = '') {
    const dates = skip !== 'dates' && st.from && st.to ? { from: st.from, to: st.to } : null;
    const p0 = parseQuery(q, { today, lex, dates });
    const p1 = withWho(p0, { ...who, home: st.nohome || skip === 'who' ? '' : who.home });
    if (p1.f.home && !p0.f.home) p1.chips = [...p1.chips, { id: 'who', label: `You live in ${(US_STATES.find(([c]) => c === p1.f.home) || [])[1]} (saved)`, spans: [], boxes: true }];
    // Words about another hunter ("nonresident", "with 4 points") are about one hunter, so the party's rules wait.
    const own = !p0.f.home && !p0.f.res && p0.f.pts === '' && !st.nohome && skip !== 'who';
    const { p, locked } = setAsidePro(p1, anyPro() || waiting(p1));
    p.f = { ...p.f, youth: p.f.youth || (st.youth ? 'all' : ''), unpublished: st.unp, party: own ? who.party : null };
    p.x = { ...p.x, strictKind: st.strict };
    return { p, locked };
  }
  /** While no state is in yet, nobody has been found to be without Pro. */
  const waiting = () => loaded.size === 0;
  const wanted = (p) => (p.f.states.length ? p.f.states : states.map((s) => s.slug)).filter((s) => bySlug[s]);

  function readLex(slugs) {
    const have = slugs.filter((s) => (loaded.get(s) || {}).kind === 'ok');
    const settled = slugs.every((s) => loaded.has(s));
    const key = `${have.join()}|${settled}`;
    if (key === lexKey) return;
    lexKey = key;
    lex = have.length ? buildLex(have.flatMap((s) => loaded.get(s).records), { complete: settled }) : null;
    units = new Set(lex ? lex.units.keys() : []);
  }

  /* ----------------------------------------------------------- loading -- */

  function fetchState(slug) {
    if (loaded.has(slug) || pending.has(slug)) return;
    pending.set(slug, loadState(bySlug[slug], today).catch(() => ({ slug, kind: 'unavailable', records: [], error: '' })).then((r) => {
      pending.delete(slug);
      loaded.set(slug, r);
      drawSoon();
    }));
  }
  function fetchFees(slugs) {
    for (const slug of slugs) {
      if (feesWanted.has(slug)) continue;
      feesWanted.add(slug);
      loadCosts(slug).then((d) => { fees.set(slug, d); memo.delete(`fees|${slug}`); drawSoon(); });
    }
  }
  let timer = 0;
  function drawSoon() { if (!timer) timer = setTimeout(() => { timer = 0; if (asked()) draw(); }, 40); }

  function go() {
    start.hidden = asked();
    out.hidden = !asked();
    drawKept();
    drawYou();
    if (!asked()) { last = null; bar.hidden = true; return; }
    count.textContent = 'Reading the hunts…';
    draw();
  }

  /* ----------------------------------------------------------- results -- */

  /* A question about a word ("what is a preference point"), answered with the pages that explain it. */
  const covered = new Map(Object.entries(COVERED).map(([slug, [name]]) => [name.toLowerCase(), { slug, name }]));
  let terms = null; // the glossary's index, read once a question is asked
  let termsAsked = false;
  function questionOf() {
    if (!maybeQuestion(st.q)) return null;
    if (!termsAsked) {
      termsAsked = true;
      fetch('/data/glossary-terms.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => { terms = d; drawSoon(); });
    }
    return answerFor(st.q, { states: covered, terms });
  }
  const answerHTML = (a) => `<div class="sr-empty sr-answer"><h3>${esc(a.title)}: read about it here</h3><ul>${a.links.map(([href, text]) => `<li><a href="${esc(href)}">${esc(text)}</a></li>`).join('')}</ul></div>`;
  /** Something to say instead of a list of hunts. */
  function instead(title, html) {
    last = null;
    count.textContent = title;
    out.removeAttribute('aria-busy');
    for (const x of [chipsEl, notesEl, say]) x.innerHTML = '';
    $('.sr-tools').hidden = true;
    listEl.innerHTML = html;
    more.hidden = true;
    bar.hidden = true;
  }
  const askLink = (t) => `<a href="/search/?q=${encodeURIComponent(t)}" data-ask="${esc(t)}">${esc(t)}</a>`;
  const noteHTML = (n) => (typeof n === 'string' ? `<p>${esc(n)}</p>` : `<p>${esc(n.text)} <a href="${esc(n.href)}" rel="noopener">${esc(n.link)}</a></p>`);

  function draw() {
    const answer = questionOf();
    if (answer && answer.only && !st.hunts) {
      instead(answer.title, `${answerHTML(answer)}<p><button type="button" class="hp-link-btn" data-hunts>Look for these words in the hunts instead</button></p>`);
      return;
    }
    const first = parseQuery(st.q, { today }); // the states named in the words settle what to load
    if (first.outside.length) {
      const place = first.outside.join(' and ');
      instead(`HuntPlan doesn’t cover ${place}`, `<div class="sr-empty"><p>HuntPlan has the hunts of 12 western states: ${Object.values(COVERED).map(([n]) => esc(n)).join(', ')}. For ${esc(place)}, ask the wildlife agency there.</p>${first.inside && !parseQuery(first.inside, { today }).nothing ? `<p>In the 12 states: ${askLink(first.inside)}</p>` : ''}<p><button type="button" class="hp-link-btn" data-clear>Start a new search</button></p></div>`);
      return;
    }
    const need = wanted(first);
    need.forEach(fetchState);
    readLex(need);
    const { p, locked } = compile(st.q);
    const ready = need.filter((s) => loaded.has(s));
    if (p.nothing) {
      const failed = ready.filter((s) => loaded.get(s).kind !== 'ok');
      if (ready.length < need.length) instead(`Reading the hunts… ${need.length - ready.length} of ${need.length} states to go`, '');
      else {
        instead(p.unknown.length ? 'We didn’t understand that' : 'HuntPlan has no list for that', `<div class="sr-empty">${p.unknown.length ? `<p>None of these words name an animal, a place, a date or a hunt HuntPlan knows: ${p.unknown.map((u) => `<b>${esc(u)}</b>`).join(', ')}.</p>` : ''}${p.notes.map(noteHTML).join('')}${failed.length ? `<p>${esc(failed.map(nameOf).join(', '))} could not load, so a name there would not be found. <button type="button" class="hp-link-btn" data-retry>Try again</button></p>` : ''}<p>Try an animal and a state, or a hunt number:</p><ul>${['Elk in Colorado', 'Deer hunts in October', 'What is a preference point?'].map((t) => `<li>${askLink(t)}</li>`).join('')}</ul></div>`);
      }
      return;
    }
    $('.sr-tools').hidden = false;
    const ok = ready.filter((s) => loaded.get(s).kind === 'ok');
    const costly = !!p.x.cost || st.sort === 'cost' || (!st.sort && p.sort === 'cost');
    if (costly || ready.length === need.length) fetchFees(ok);
    // A cost can't be judged before that state's fees are in, so its hunts wait for them.
    const run = costly ? ok.filter((s) => fees.has(s)) : ok;
    const records = run.flatMap((s) => loaded.get(s).records);
    const ctx = searchCtx({ f: p.f, age: p.x.age, today, loaded, fees, units, abbrOf, memo });
    const needDates = p.x.needDates;
    const found = runSearch(records, p, ctx);
    const finished = run.length + (ready.length - ok.length) === need.length;
    const sort = st.sort && (anyPro() || !PRO_SORTS.includes(st.sort)) ? st.sort : p.sort || (anyPro() && (p.f.strategy || p.f.minChance !== '' || (p.f.pts !== '' && p.chips.some((c) => c.id === 'pts'))) ? 'chance' : p.f.code && !p.x.exact ? '' : 'deadline');
    const rows = found.rows.length > 1 && sort ? sortRows(found.rows, { ...p.f, sort, dir: st.dir }, ctx, sort) : found.rows;
    last = { p, locked, rows, ctx, found, sort, records, finished };

    if (p.fixed && p.fixed !== box.value && document.activeElement !== box) box.value = p.fixed;
    drawChips(p, locked);
    const nStates = new Set(rows.map((r) => r.F.slug)).size;
    const left = need.length - (run.length + ready.length - ok.length);
    const failed = ready.filter((s) => loaded.get(s).kind !== 'ok');
    count.textContent = needDates ? 'Pick your dates'
      : !finished && !rows.length ? `Reading the hunts… ${left} of ${need.length} states to go`
        : rows.length ? `${plural(rows.length, 'hunt')}${nStates > 1 ? ` in ${nStates} states` : ` in ${nameOf(rows[0].F.slug)}`}${finished ? '' : `, ${plural(left, 'state')} still loading`}`
          : failed.length === need.length ? 'The hunts could not load' : p.notes.some((n) => n.href) && p.f.states.length === 1 ? 'Not in HuntPlan’s list yet' : 'No hunts match all of this';
    out.toggleAttribute('aria-busy', !finished);
    if (answer) notesEl.insertAdjacentHTML('afterbegin', answerHTML(answer));
    drawSort(sort);
    drawSay(p, locked, need, finished);
    if (needDates) {
      you.open = true;
      listEl.innerHTML = '<div class="sr-empty"><p>Choose “Hunt from” and “Hunt until” in the box above, and every hunt open on any of those days is listed here.</p><button type="button" class="btn btn-sm hp-btn-forest" data-dates>Choose dates</button></div>';
    } else if (rows.length) listEl.innerHTML = (table.matches ? tableHTML : cardsHTML)(rows.slice(0, st.shown));
    else listEl.innerHTML = finished && failed.length < need.length ? emptyHTML(p, records, ctx, found) : '';
    drawMore(needDates ? [] : rows);
    drawBar();
    const link = explorerLink(p);
    $('[data-refine]').href = link.href;
    if (finished && !needDates && !failed.length) noteCount(address(), rows.length);
  }

  function sortRows(rows, f, ctx, sort) {
    if (sort !== 'cost') return searchRows(rows, f.code, sorterFor(f, ctx));
    const at = new Map(rows.map((r) => { const c = ctx.cost(r.F); return [r, c ? c.total : null]; }));
    const turn = f.dir === 'rev' ? -1 : 1;
    return [...rows].sort((a, b) => { const [m, n] = [at.get(a), at.get(b)]; return isNum(m) && isNum(n) ? (m - n) * turn : isNum(n) - isNum(m); });
  }

  /* ------------------------------------------------ what was understood -- */

  function drawChips(p, locked) {
    const back = chipsEl.contains(document.activeElement) && document.activeElement.dataset.off;
    chipsEl.innerHTML = p.chips.length
      ? `<span class="sr-lab">Looking for:</span>${p.chips.map((c) => `<button type="button" class="sr-chip${locked.includes(c.label) && c.pro ? ' is-off' : ''}" data-off="${esc(c.id)}"><span class="visually-hidden">Take out: </span>${esc(c.label)}${locked.includes(c.label) && c.pro ? ' <span class="pill pill-pro">Pro</span>' : ''} <span aria-hidden="true">×</span></button>`).join('')}`
      : '<span class="sr-lab">No filter was found in these words, so every hunt is listed.</span>';
    if (back) { const b = chipsEl.querySelector('.sr-chip'); if (b) b.focus({ preventScroll: true }); }
    const link = explorerLink(p);
    const parts = [
      p.fixed ? `<p>Spelling read as “${esc(p.fixed)}”.</p>` : '',
      p.unknown.length && (!lex || lex.complete) ? `<p class="sr-unknown">Not understood, so not used: ${p.unknown.map((u) => `<b>${esc(u)}</b>`).join(', ')}</p>` : '',
      ...p.notes.map(noteHTML),
      link.missing.length ? `<p>The Hunt Explorer has no filter for ${esc(link.missing.join(', '))}. Opened there, this search shows more hunts.</p>` : '',
    ];
    notesEl.innerHTML = parts.join('');
  }

  function drawYou() {
    const f = form.elements;
    f.namedItem('home').value = who.home || '';
    f.namedItem('pts').value = who.pts || '';
    const held = Object.keys(who.held || {}).length;
    const words = [who.home && (US_STATES.find(([c]) => c === who.home) || [])[1], who.pts !== '' && plural(Number(who.pts), 'point'), held && 'points from My Points', st.from && st.to && `${fmtDate(st.from)} to ${fmtDate(st.to)}`].filter(Boolean);
    $('.sr-you-now').textContent = words.length ? `(${words.join(', ')})` : '';
  }

  function drawSort(sort) {
    const keys = Object.keys(SORTS).filter((k) => anyPro() || !PRO_SORTS.includes(k));
    sortEl.innerHTML = `${sort ? '' : '<option value="">Closest number</option>'}${keys.map((k) => `<option value="${k}">${SORTS[k]}</option>`).join('')}`;
    sortEl.value = sort;
  }

  /* -------------------------------------------------- what is left out -- */

  function drawSay(p, locked, need, finished) {
    const parts = [partyNote(p.f.party, need)];
    const failed = need.filter((s) => loaded.has(s) && loaded.get(s).kind !== 'ok');
    if (failed.length) parts.push(`<div class="hf-notice hf-notice-error"><strong>${esc(failed.map(nameOf).join(', '))} could not load.</strong> <span>${failed.length === 1 ? 'Its' : 'Their'} hunts are not in this list.</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-retry>Try again</button></div>`);
    const missed = need.filter((s) => (loaded.get(s) || {}).paidMissed);
    if (missed.length) parts.push(`<div class="hf-notice hf-notice-error"><strong>Pro figures didn’t load for ${esc(missed.map(nameOf).join(', '))}.</strong> <span>You have access.</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-retry>Try again</button></div>`);
    if (locked.length && loaded.size) parts.push(`<div class="hf-notice sr-pro">${lockHTML('', { compact: true }).replace('<strong>Subscription required</strong>', `<strong>${esc(locked.join(' and '))}: part of Pro</strong><span>${p.x.guaranteed ? 'Shown here for free: hunts with no drawing. Pro adds the hunts where everyone drew last year.' : 'This list uses everything else you asked for.'}</span>`)}</div>`);
    const lockedStates = Object.entries(last.found.locked);
    if (lockedStates.length) parts.push(`<div class="hf-notice"><strong>Not in your plan:</strong> <span>${lockedStates.map(([s, n]) => `${fmtNum(n)} ${esc(nameOf(s))}`).join(', ')} hunts are left out, because this search reads Pro figures.</span></div>`);
    if (p.f.pts === '' && !Object.keys(p.f.held).length && (p.f.strategy || p.f.minChance !== '') && anyPro()) parts.push('<div class="hf-notice"><strong>How many points do you have?</strong> <span>Hunts drawn by points can’t be judged until you say, so they may be left out.</span> <button type="button" class="btn btn-sm hp-btn-forest" data-you="pts">Add my points</button></div>');
    if ((p.x.cost || last.sort === 'cost') && !p.f.home && !p.f.res) parts.push('<div class="hf-notice"><strong>These are resident prices.</strong> <span>Nonresidents often pay much more.</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-add="nonresident">Show nonresident prices</button> <button type="button" class="btn btn-sm hp-btn-quiet" data-you="home">Set my home state</button></div>');
    if (p.x.cost || last.sort === 'cost') parts.push('<div class="hf-notice"><span>Cost is the agency’s license, application and tag for one adult (youth prices on youth hunts). It leaves out travel, and extras you may choose to buy. Each hunt page lists every fee.</span></div>');
    if (!p.f.youth && !p.f.code.trim() && finished) {
      const n = runSearch(last.records, { ...p, f: { ...p.f, youth: 'only' } }, last.ctx).rows.length;
      if (n) parts.push(`<div class="hf-notice"><span>${plural(n, 'youth-only hunt')} also ${n === 1 ? 'fits' : 'fit'}.</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-toggle="youth">Show ${n === 1 ? 'it' : 'them'}</button></div>`);
    }
    if (st.youth) parts.push('<div class="hf-notice"><span>Youth-only hunts are in this list.</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-toggle="youth">Hide them</button></div>');
    const loose = last.rows.filter((r) => r.notes.some((n) => n.key === 'kind')).length;
    if (loose && !st.unp) parts.push(`<div class="hf-notice"><span>For ${plural(loose, 'of these hunts', 'of these hunts')} the agency names the animal but not which kind, so check the hunt page.</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-toggle="strict">Leave them out</button></div>`);
    const left = last.found.left;
    if (left.length) {
      const by = new Map();
      for (const x of left) { const k = `${x.key}|${x.slug}`; const g = by.get(k) || by.set(k, { slug: x.slug, label: x.label, n: 0, why: [] }).get(k); g.n += x.count; g.why.push(x); }
      const n = left.reduce((a, x) => a + x.count, 0);
      const names = [...new Set(left.map((x) => x.slug))];
      const what = [...new Set(left.map((x) => x.label.toLowerCase()))];
      parts.push(`<div class="hf-notice"><details class="hf-left"><summary>${st.unp ? `${plural(n, 'hunt')} shown with no published figure for ${esc(what.join(' or '))}` : `${plural(n, 'hunt')} left out: no published figure for ${esc(what.join(' or '))} (${names.length > 3 ? `${names.length} states` : esc(names.map(nameOf).join(', '))})`}</summary><ul>${[...by.values()].sort((a, b) => b.n - a.n).map((g) => `<li>${esc(nameOf(g.slug))}, ${plural(g.n, 'hunt')}: ${g.why.sort((a, b) => b.count - a.count).slice(0, 2).map((x) => esc(x.reason)).join('; ')}</li>`).join('')}</ul></details> <button type="button" class="btn btn-sm hp-btn-quiet" data-toggle="unp">${st.unp ? 'Leave them out' : 'Show them'}</button></div>`);
    }
    const kept = readSearches().find((s) => s.url === address());
    if (kept && kept.n !== null && finished && !p.x.needDates && kept.n !== last.rows.length) parts.push(`<div class="hf-notice"><span>Saved as “${esc(kept.name)}”: ${plural(kept.n, 'hunt')} then, ${plural(last.rows.length, 'hunt')} now.</span></div>`);
    const open = say.querySelector('details[open]');
    say.innerHTML = parts.join('');
    if (open) { const d = say.querySelector('details'); if (d) d.open = true; }
  }

  function emptyHTML(p, records, ctx, found) {
    const parse = (q, c) => compile(q, c.id).p;
    const ways = relaxations(records, p, ctx, parse).slice(0, 4);
    const left = found.left.reduce((a, x) => a + x.count, 0);
    const one = p.chips.length === 1;
    return `<div class="sr-empty"><p>${one ? 'Nothing in these hunts fits that.' : !ways.length ? 'Taking out one or two parts still finds nothing. Try fewer words.' : ways[0].chips.length > 1 ? 'No hunt fits even with one part taken out. Take out two:' : `${ways.length > 1 ? `“${esc(ways[0].chips[0].label)}” rules out the most hunts. ` : ''}Take one part out:`}</p>
      ${ways.length ? `<ul class="sr-relax">${ways.map((w, i) => `<li><button type="button" class="btn btn-sm ${i ? 'hp-btn-quiet' : 'hp-btn-forest'}" data-off="${esc(w.chips.map((c) => c.id).join(' '))}">Without ${w.chips.map((c) => `“${esc(c.label)}”`).join(' and ')}: ${plural(w.count, 'hunt')}</button></li>`).join('')}</ul>` : ''}
      ${left ? `<p>${plural(left, 'hunt')} could not be checked, because the agency published no figure. <button type="button" class="hp-link-btn" data-toggle="unp">Show them</button></p>` : ''}
      <p><button type="button" class="hp-link-btn" data-clear>Start a new search</button></p></div>`;
  }

  /* --------------------------------------------------------- one hunt -- */

  const quiet = (t) => `<span class="hp-locked-cell">${t}</span>`;
  const unitsOf = (F) => (F.units.length ? `Unit${F.units.length > 1 ? 's' : ''} ${F.units.slice(0, 6).join(', ')}${F.units.length > 6 ? ` and ${F.units.length - 6} more` : ''}` : '');
  function seasonOf(F) {
    if (F.source === 'app') return seasonText(F.raw);
    const each = [...new Set((F.raw.season || []).filter((x) => x.open || x.close).map((x) => fmtSeason(x.open, x.close)))];
    return each.length ? `${each.slice(0, 3).join('; ')}${each.length > 3 ? ` and ${each.length - 3} more` : ''}` : F.seasonWords || 'Season dates not published';
  }
  function tagsOf(F, i = 0) {
    const v = i ? F.tags.NR : F.tags.total;
    if (isNum(v)) return fmtNum(v);
    if (!i && F.tags.printed) return esc(/^unl\.?$/i.test(F.tags.printed) ? 'Unlimited' : F.tags.printed);
    const by = [...new Set((F.tags.lines || []).map((l) => l[i ? 2 : 0]).filter(isNum))];
    if (by.length) return `${by.map(fmtNum).join(' / ')} <span class="small">(by line)</span>`;
    return quiet('Not published');
  }
  function deadlineOf(F) {
    const { f } = last.p;
    const res = f.home || f.res ? last.ctx.res(F) : '';
    if (F.source === 'app') return F.kind === 'general' ? quiet('See the hunt page') : `<a href="/deadlines/?state=${esc(F.slug)}">See deadlines</a>`;
    if (res && (F.how[res === 'nonresident' ? 'NR' : 'R'] === 'otc' || F.noDraw === (res === 'nonresident' ? 'NR' : 'R'))) return quiet('No application');
    const next = nextDeadline(F, res, today);
    if (next) return `${esc(fmtDate(next.close))}${[next.closeTime, laterWords(next, F)].filter(Boolean).length ? ` <span class="small">${esc([next.closeTime, laterWords(next, F)].filter(Boolean).join(', '))}</span>` : ''}`;
    const dated = deadlinesFor(F, res).map((d) => d.close).sort();
    return quiet(dated.length ? `Closed ${esc(fmtDate(dated.at(-1)))}` : F.deadlines.length ? 'Not published' : 'No application');
  }
  function costOf(F) {
    if (!fees.has(F.slug)) return quiet(feesWanted.has(F.slug) ? 'Loading…' : '—');
    const c = last.ctx.cost(F);
    if (!c) return quiet('Could not load');
    const side = last.ctx.res(F);
    if (isNum(c.total)) return `<strong>${dollars(c.total)}</strong> <span class="small">${side}</span>`;
    return quiet(/isn’t open/.test(c.why || '') ? `Not open to ${side}s` : isNum(c.listed) && c.listed > 0 ? `${dollars(c.listed)} plus fees not listed` : 'Not published');
  }
  function chanceOf(F) {
    const x = last.ctx.fit(F);
    if (!x) return quiet('Not in your plan');
    const label = FIT_GROUPS.find((g) => g.key === x.group).label;
    const sorted = last.ctx.paid ? sortFigure(last.ctx.paid(F), last.sort, last.ctx.res(F)) : '';
    return `${sorted ? `<span class="hf-sub hf-figure">${esc(sorted)}</span>` : ''}<span class="hf-dot is-${x.group}" aria-hidden="true"></span><span>${x.under ? 'Under 1%' : isNum(x.pct) ? `${esc(x.pct)}% <span class="small">${esc(label.toLowerCase())}</span>` : esc(x.group === 'ask' ? 'Add your points' : label)}</span>${x.group !== 'general' && x.group !== 'ask' && x.words ? `<span class="hf-sub">${esc(String(x.words).split(/(?<=\.)\s/)[0])}</span>` : ''}`;
  }
  const flags = (F, notes) => `${F.seasonYear ? `<span class="pill">${esc(F.seasonYear)}</span>` : ''}${F.youth ? '<span class="pill">Youth only</span>' : ''}${(F.limits || []).map((t) => `<span class="pill hf-limit">${esc(t)}</span>`).join('')}${notes.length ? `<ul class="hf-flags">${notes.map((n) => `<li>${esc(n.reason)}</li>`).join('')}</ul>` : ''}`;
  const kindOf = (F) => (F.kind === 'general' ? 'General season' : F.kind === 'draw' ? 'Drawn' : F.kind ? titleCase(F.kind) : '');
  const actions = (F) => {
    if (F.twin) return `<span class="small">On the hunt page, look under “Other years”: this number is used again for the next season.</span>`;
    const on = saved.ids.has(F.id);
    const cmp = getCompare().some((x) => x.id === F.id);
    return `<button type="button" class="btn btn-sm hp-btn-quiet" data-save="${esc(F.id)}" aria-pressed="${on}">${on ? 'Saved' : 'Save'}<span class="visually-hidden"> ${esc(nameOf(F.slug))} hunt ${esc(numberText(F))}</span></button><button type="button" class="btn btn-sm hp-btn-quiet" data-cmp="${esc(F.id)}" data-state="${esc(F.slug)}" aria-pressed="${cmp}">${cmp ? 'Comparing' : 'Compare'}<span class="visually-hidden"> ${esc(nameOf(F.slug))} hunt ${esc(numberText(F))}</span></button>`;
  };
  const weaponOf = (F) => (F.weaponText ? titleCase(F.weaponText) : 'Weapon not published');
  /** A hunt whose name is only its number shows the number once. */
  const titleOf = (F) => (F.name && F.name !== F.code ? F.name : `${titleCase(F.species)} hunt ${F.code}`);
  const codeHTML = (F) => (F.no ? `<span class="hp-code">${esc(F.no)}</span>` : `<span class="hf-no-code">${numberText(F)}</span>`);

  const rowHTML = ({ F, notes }) => `<tr data-id="${esc(F.id)}">
      <th scope="row"><a href="${esc(hrefOf(F))}">${esc(titleOf(F))}</a><span class="hf-sub">${codeHTML(F)} ${esc(nameOf(F.slug))}${kindOf(F) ? `, ${esc(kindOf(F).toLowerCase())}` : ''}</span>${flags(F, notes)}</th>
      <td>${esc([titleCase(F.species), sexWords(F)].filter(Boolean).join(', '))}<span class="hf-sub">${esc(weaponOf(F))}</span><span class="hf-sub">${esc(unitsOf(F))}</span></td>
      <td class="sr-when">${strip(F.ranges)}<span class="hf-sub">${esc(seasonOf(F))}</span></td>
      <td class="hf-num">${F.open.NR === false && last.p.f.res === 'nonresident' ? quiet('Not open') : tagsOf(F)}${isNum(F.tags.NR) && F.open.NR !== false ? `<span class="hf-sub">${fmtNum(F.tags.NR)} nonresident</span>` : ''}</td>
      <td>${deadlineOf(F)}</td><td>${costOf(F)}</td>${anyPro() ? `<td class="sr-chance">${chanceOf(F)}</td>` : ''}
      <td class="sr-acts">${actions(F)}</td></tr>`;
  function tableHTML(rows) {
    const cols = [['', 'Hunt'], ['', 'Animal and weapon'], ['season', 'Season'], ['tags', 'Tags', 'hf-num'], ['deadline', 'Next deadline'], ['cost', 'Cost'], ...(anyPro() ? [['chance', 'Draw chance']] : [])];
    const down = (k) => ['tags', 'chance'].includes(k) !== (st.dir === 'rev');
    return `<div class="hf-tablewrap"><table class="hf-table sr-table"><caption class="visually-hidden">Hunts found. The column buttons sort.</caption><thead><tr>${cols.map(([k, label, cls = '']) => {
      const on = k && last.sort === k;
      return `<th scope="col" class="${cls}"${on ? ` aria-sort="${down(k) ? 'descending' : 'ascending'}"` : ''}>${k ? `<button type="button" data-sort="${k}">${label}<span class="hf-arrow" aria-hidden="true">${on ? (down(k) ? '↓' : '↑') : '↕'}</span></button>` : label}</th>`;
    }).join('')}<th scope="col">Save or compare</th></tr></thead><tbody>${rows.map(rowHTML).join('')}</tbody></table></div>`;
  }
  const cardHTML = ({ F, notes }) => `<li class="hf-item" data-id="${esc(F.id)}">
      <div class="hf-item-top">${codeHTML(F)}<span class="hf-state">${esc(nameOf(F.slug))}</span>${kindOf(F) ? `<span class="pill">${esc(kindOf(F))}</span>` : ''}</div>
      <h3 class="hf-name"><a href="${esc(hrefOf(F))}">${esc(titleOf(F))}</a></h3>
      <p class="hf-meta">${[[titleCase(F.species), sexWords(F)].filter(Boolean).join(', '), weaponOf(F), unitsOf(F)].filter(Boolean).map(esc).join(' · ')}</p>
      ${strip(F.ranges)}<p class="hf-season">${esc(seasonOf(F))}</p>
      <dl class="hf-stats"><div><dt>Tags</dt><dd>${tagsOf(F)}</dd></div><div><dt>Next deadline</dt><dd>${deadlineOf(F)}</dd></div><div><dt>Cost</dt><dd>${costOf(F)}</dd></div>${anyPro() ? `<div class="sr-wide"><dt>Draw chance last year</dt><dd>${chanceOf(F)}</dd></div>` : ''}</dl>
      ${flags(F, notes)}<div class="hf-actions sr-acts">${actions(F)}</div></li>`;
  const cardsHTML = (rows) => `<ul class="hf-list">${rows.map(cardHTML).join('')}</ul>`;

  function drawMore(rows) {
    const left = rows.length - st.shown;
    more.hidden = left <= 0;
    if (left > 0) more.firstElementChild.textContent = `Show ${Math.min(PAGE, left)} more (${fmtNum(left)} not shown)`;
  }
  function drawBar() {
    const c = getCompare();
    bar.hidden = !c.length || !last;
    bar.innerHTML = c.length ? `<div class="wrap hf-bar-inner"><span>${c.length} of ${COMPARE_MAX} hunts selected</span><a class="btn btn-sm btn-accent" href="${esc(`${compareHref(c)}${last ? whoQuery(last.p.f) : ''}`)}"${c.length < 2 ? ' aria-disabled="true"' : ''}>Compare${c.length < 2 ? ' (pick 2+)' : ''}</a><button type="button" class="btn btn-sm hp-btn-quiet hp-on-dark" data-clear-compare>Clear</button></div>` : '';
  }

  /* --------------------------------------------------- saved searches -- */

  function drawKept(edit = '') {
    const list = readSearches();
    keptEl.hidden = !list.length;
    keptEl.querySelector('ul').innerHTML = list.map((s) => (s.id === edit
      ? `<li><form data-rename="${esc(s.id)}"><label class="visually-hidden" for="sr-name">Name</label><input id="sr-name" name="name" maxlength="80" value="${esc(s.name)}" required><button type="submit" class="btn btn-sm hp-btn-forest">Keep name</button></form></li>`
      : `<li><div><a href="${esc(s.url)}"><b>${esc(s.name)}</b></a><span class="small">${esc(countWords(s))}</span></div><span class="sr-saved-acts"><a class="btn btn-sm hp-btn-forest" href="${esc(s.url)}">Run<span class="visually-hidden"> ${esc(s.name)}</span></a><button type="button" class="btn btn-sm hp-btn-quiet" data-edit="${esc(s.id)}">Rename<span class="visually-hidden"> ${esc(s.name)}</span></button><button type="button" class="btn btn-sm hp-btn-quiet" data-drop="${esc(s.id)}">Delete<span class="visually-hidden"> ${esc(s.name)}</span></button></span></li>`)).join('');
    if (edit) { const i = $('#sr-name'); if (i) { i.focus(); i.select(); } }
  }

  /* ----------------------------------------------------------- events -- */

  function takeOut(id) {
    const { p } = last;
    const c = p.chips.find((x) => x.id === id);
    if (!c) return;
    if (id === 'who') st.nohome = true;
    if (c.boxes && id === 'dates') { st.from = ''; st.to = ''; form.elements.namedItem('from').value = ''; form.elements.namedItem('to').value = ''; }
    st.shown = PAGE;
    st.q = withoutChip(p, id);
    box.value = st.q;
    mark(true);
    go();
    if (out.hidden) box.focus(); else count.focus({ preventScroll: true });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!box.value.trim() && !(st.from && st.to)) { box.focus(); return; }
    ask(box.value, { focus: true });
  });
  async function readParty(after = null) {
    await after;
    const party = await activeParty(store.profile());
    if ((party && party.key) === (who.party && who.party.key)) return;
    who = { ...who, party };
    if (last) draw();
  }
  const saveWho = debounce(() => {
    const [h, n] = [form.elements.namedItem('home').value, form.elements.namedItem('pts')];
    const wrong = n.validity.badInput ? pointsProblem('x').replace('“x”', 'That') : pointsProblem(n.value);
    const bad = $('.sr-bad');
    bad.hidden = !wrong;
    bad.textContent = wrong;
    if (wrong) return;
    const change = {};
    if (h !== who.home) change.home = h;
    if (n.value !== who.pts) change.pts = n.value;
    if (!Object.keys(change).length) return;
    readParty(store.save(change));
    who = { ...who, ...change };
    if (change.home !== undefined) st.nohome = false;
    mark(false);
    drawYou();
    if (asked()) draw();
  }, 250);
  you.addEventListener('input', (e) => { if (['home', 'pts'].includes(e.target.name)) saveWho(); });
  you.addEventListener('change', (e) => {
    if (!['from', 'to'].includes(e.target.name)) return;
    const [a, b] = ['from', 'to'].map((k) => form.elements.namedItem(k).value);
    const bad = $('.sr-bad');
    const wrong = a && b && b < a ? '“Hunt until” is before “Hunt from”.' : a && b && Date.parse(b) - Date.parse(a) > 366 * 86400000 ? 'Pick a range of one year or less.' : '';
    bad.hidden = !wrong;
    bad.textContent = wrong;
    st.from = wrong ? '' : a;
    st.to = wrong ? '' : b;
    if (!wrong && !!a !== !!b) return; // the other one is still to come
    mark(false);
    go();
    const words = last && last.p.chips.find((c) => c.id === 'dates' && !c.boxes);
    if (a && b && !wrong && (words || (last && last.p.f.months.length))) { bad.hidden = false; bad.textContent = 'The dates in your words are being used. Take them out of the search to use these.'; }
  });
  sortEl.addEventListener('change', () => { st.sort = sortEl.value; st.dir = ''; st.shown = PAGE; mark(false); draw(); });

  root.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-rename]');
    if (!f) return;
    e.preventDefault();
    renameSearch(f.dataset.rename, f.elements.namedItem('name').value);
    drawKept();
    toast('Name changed', 'success');
  });
  root.addEventListener('click', async (e) => {
    const hit = (s) => e.target.closest(s);
    let b;
    if ((b = hit('[data-ask]'))) { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); ask(b.dataset.ask, { focus: true }); return; }
    if ((b = hit('[data-off]'))) { b.dataset.off.split(' ').forEach(takeOut); return; }
    if (hit('[data-hunts]')) { st.hunts = true; mark(true); go(); return; }
    if ((b = hit('[data-add]'))) { ask(`${last.p.fixed || last.p.q} ${b.dataset.add}`, { focus: true }); return; }
    if ((b = hit('[data-toggle]'))) { st[b.dataset.toggle] = !st[b.dataset.toggle]; st.shown = PAGE; mark(false); draw(); count.focus({ preventScroll: true }); return; }
    if ((b = hit('[data-you]'))) { you.open = true; form.elements.namedItem(b.dataset.you).focus(); return; }
    if (hit('[data-dates]')) { you.open = true; form.elements.namedItem('from').focus(); return; }
    if (hit('[data-clear]')) { st.from = ''; st.to = ''; ask(''); box.focus(); return; }
    if ((b = hit('[data-sort]'))) { st.dir = last.sort === b.dataset.sort && !st.dir ? 'rev' : ''; st.sort = b.dataset.sort; st.shown = PAGE; mark(false); draw(); const n = listEl.querySelector(`[data-sort="${st.sort}"]`); if (n) n.focus({ preventScroll: true }); return; }
    if (hit('[data-retry]')) {
      for (const [slug, s] of loaded) if (s.kind !== 'ok' || s.paidMissed) loaded.delete(slug);
      for (const [slug, d] of fees) if (!d) { fees.delete(slug); feesWanted.delete(slug); }
      memo = new Map();
      lexKey = '';
      go();
      return;
    }
    if (hit('[data-more]')) {
      const from = st.shown;
      st.shown += PAGE;
      const next = last.rows.slice(from, st.shown);
      const home = listEl.querySelector('tbody, .hf-list');
      home.insertAdjacentHTML('beforeend', next.map(table.matches ? rowHTML : cardHTML).join(''));
      drawMore(last.rows);
      const a = home.children[from] && home.children[from].querySelector('a');
      if (a) a.focus();
      return;
    }
    if (hit('[data-save-search]')) {
      const { p } = last;
      const name = (p.chips.map((c) => c.label).join(', ') || 'All hunts').slice(0, 80);
      const r = saveSearch({ name, url: address(), n: last.finished && !p.x.needDates ? last.rows.length : null, today });
      if (!r.ok) { toast(r.error, 'error'); return; }
      toast('Search saved in this browser', 'success');
      drawKept(r.id);
      keptEl.scrollIntoView({ block: 'nearest' });
      return;
    }
    if ((b = hit('[data-edit]'))) { drawKept(b.dataset.edit); return; }
    if ((b = hit('[data-drop]'))) { removeSearch(b.dataset.drop); drawKept(); toast('Search deleted'); if (keptEl.hidden) box.focus(); else keptEl.querySelector('a').focus(); return; }
    if (hit('[data-clear-compare]')) { setCompare([]); drawBar(); root.querySelectorAll('[data-cmp]').forEach((x) => { x.setAttribute('aria-pressed', 'false'); x.firstChild.textContent = 'Compare'; }); toast('Comparison cleared'); return; }
    if (hit('.hf-comparebar a[aria-disabled="true"]')) { e.preventDefault(); toast('Pick at least two hunts to compare'); return; }
    if ((b = hit('[data-cmp]'))) {
      const id = b.dataset.cmp;
      const c = getCompare();
      const on = !c.some((x) => x.id === id);
      if (on && c.length >= COMPARE_MAX) { toast(`You can compare up to ${COMPARE_MAX} hunts. Remove one first.`, 'error'); return; }
      setCompare(on ? [...c, { id, state: b.dataset.state }] : c.filter((x) => x.id !== id));
      b.setAttribute('aria-pressed', String(on));
      b.firstChild.textContent = on ? 'Comparing' : 'Compare';
      drawBar();
      return;
    }
    if ((b = hit('[data-save]'))) {
      b.disabled = true;
      const r = await toggleSaved(saved, b.dataset.save);
      b.disabled = false;
      if (!r.ok) { toast(r.error, 'error'); return; }
      b.setAttribute('aria-pressed', String(r.on));
      b.firstChild.textContent = r.on ? 'Saved' : 'Save';
      toast(r.on ? (r.account ? 'Hunt saved to your account' : 'Hunt saved in this browser') : 'Removed from saved hunts', 'success');
      b.focus();
    }
  });
  table.addEventListener('change', () => { if (last) draw(); });
  window.addEventListener('popstate', () => { read(); go(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) { who = { ...store.read(), party: who.party }; drawBar(); if (last) draw(); readParty(); } });

  read();
  go();
  if (!asked() && !window.matchMedia('(pointer: coarse)').matches && !location.hash) box.focus({ preventScroll: true });
  loadSaved().then((s) => { saved = s; if (last && s.ids.size) draw(); });
  readParty();
  store.account().then((k) => { if (k) { who = { ...who, ...k }; drawYou(); if (last) draw(); readParty(); } });
}
