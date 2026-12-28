// /start/ (src/start-pages.mjs): the questions, then short, medium and long plans. Sorting and sums are start-core.js,
// hunts, prices and Pro figures load as on /search/ (search-data.js). The answers live in the address, so Back, a reload
// and a shared link all work; only the home state is kept, with the planner's hunter.
import { esc, fmtDate, fmtNum, initHeader, readJSONAttr } from './lib.js';
import { BIG_GAME_GROUPS, emptyFilters, filtersToParams } from './finder-core.js';
import { createHunterStore } from './finder-hunter.js';
import { licenseLabel } from './point-types.js';
import { US_STATES } from './western-plan-lib.js';
import { dollars } from './costs.js';
import { todayIso } from './my-hunter-ui.js';
import { hrefOf, loadCosts, loadState, searchCtx } from './search-data.js';
import { SPANS, addOn, affords, answersQuery, emptyAnswers, lifetime, plansIn, readAnswers, sortHunts } from './start-core.js';

const root = document.getElementById('start');
const plural = (n, one, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const WHO = { resident: 'R', nonresident: 'NR' };
const BUDGETS = [250, 500, 1000, 2000];
const WHEN = { short: ['As soon as I can', 'Hunts with no points'], medium: ['In 5 to 10 years', 'Build points for a better tag'], long: ['I can wait for a big one', '11 years or more'], '': ['Show me all three', ''] };
const HEAD = {
  short: ['Short plan: now to 4 years', 'Hunts where nobody has points. Buy the tag, or enter a draw where everyone has the same chance.'],
  medium: ['Medium plan: 5 to 10 years', 'Apply or buy a point every year, then draw. Each price is the whole plan, first year to tag.'],
  long: ['Long plan: 11 years and up', 'The same sum over a long wait: every license, every point and the tag.'],
};
const TOP = 5;

if (root) init();

function init() {
  initHeader();
  const states = readJSONAttr(root, 'data-states', []);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const known = { states: states.map((s) => s.slug), homes: US_STATES.map(([c]) => c) };
  const store = createHunterStore();
  const today = todayIso();
  const loaded = new Map();
  const docs = new Map();
  let table = null;
  let a = emptyAnswers();
  let step = 0;
  let run = 0; // the latest load; an older one that ends later is dropped
  let model = null;
  let years = {};
  let open = new Set(); // rows left open while a slider redraws them
  let price = {}; // the hunt price picked in a plan
  let all = {}; // sections that show what is over the budget

  const pickedStates = () => (a.states.length ? a.states : known.states);
  const animals = () => { const has = new Set(pickedStates().flatMap((s) => bySlug[s].animals)); return BIG_GAME_GROUPS.filter((g) => has.has(g)); };

  /* ------------------------------------------------------- questions -- */

  const box = (name, value, label, on, sub = '') => `<label class="st-pick"><input type="checkbox" name="${name}" value="${esc(value)}"${on ? ' checked' : ''}><span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></label>`;
  const dot = (name, value, label, on, sub = '') => box(name, value, label, on, sub).replace('type="checkbox"', 'type="radio"');
  const STEPS = [
    { title: 'What states do you want to explore?', help: 'Pick as many as you like. Pick none to see all of them.',
      html: () => `<div class="st-grid">${states.map((s) => box('states', s.slug, s.name, a.states.includes(s.slug), s.hasPoints ? '' : 'No points')).join('')}</div>`,
      read: (f) => { a.states = f.getAll('states'); a.species = a.species.filter((g) => animals().includes(g)); } },
    { title: 'What animals do you want to hunt?', help: 'Pick as many as you like. Pick none to see all of them.',
      html: () => `<div class="st-grid">${animals().map((g) => box('species', g, cap(g), a.species.includes(g))).join('')}</div>`,
      read: (f) => { a.species = f.getAll('species'); } },
    { title: 'Where do you live?', help: 'Prices and tags are different for residents and nonresidents.',
      html: () => `<label class="st-field" for="st-home">Home state</label><select id="st-home" name="home"><option value="">Outside these states, or not listed</option>${US_STATES.map(([c, n]) => `<option value="${c}"${c === a.home ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`,
      read: (f) => { a.home = f.get('home') || ''; if (a.home) store.save({ home: a.home }); } },
    { title: 'What can you spend in a year?', help: 'Count licenses, applications and tags, not travel.',
      html: () => `<div class="st-grid">${BUDGETS.map((n) => dot('budget', n, `Up to ${dollars(n)}`, a.budget === n)).join('')}${dot('budget', 'own', 'Another amount', !!a.budget && !BUDGETS.includes(a.budget))}${dot('budget', '', 'No limit', !a.budget)}</div>
        <label class="st-field" for="st-own">Another amount, in dollars</label><input id="st-own" name="own" type="text" inputmode="numeric" maxlength="8" placeholder="1500" value="${a.budget && !BUDGETS.includes(a.budget) ? a.budget : ''}">`,
      read: (f) => {
        if (f.get('budget') !== 'own') { a.budget = Number(f.get('budget')) || null; return ''; }
        const t = String(f.get('own') || '').replace(/[$,\s]/g, '');
        if (!/^\d{1,6}$/.test(t) || !Number(t)) return 'Type a whole number of dollars, like 1500, or pick “No limit”.';
        a.budget = Number(t);
        return '';
      } },
    { title: 'How soon do you want to hunt?', help: 'You will see all three plans. This one opens first.',
      html: () => `<div class="st-grid st-wide">${Object.entries(WHEN).map(([v, [t, s]]) => dot('when', v, t, a.when === v, s)).join('')}</div>`,
      read: (f) => { a.when = f.get('when') || ''; } },
  ];

  const query = (extra) => { const q = answersQuery(a); for (const [k, v] of Object.entries(extra)) q.set(k, v); return `?${q}`; };
  const go = (extra, replace = false) => { history[replace ? 'replaceState' : 'pushState'](null, '', query(extra)); route(true); };

  function drawStep(focus) {
    const s = STEPS[step];
    root.innerHTML = `<form class="st-form" novalidate>
      <p class="st-count">Question ${step + 1} of ${STEPS.length}</p>
      <div class="st-bar" aria-hidden="true"><i style="width:${((step + 1) / STEPS.length) * 100}%"></i></div>
      <fieldset><legend><h2 tabindex="-1">${esc(s.title)}</h2></legend><p class="st-help">${esc(s.help)}</p>${s.html()}</fieldset>
      <p class="sr-bad st-bad" role="alert" hidden></p>
      <div class="st-go">${step ? '<button type="button" class="btn btn-ghost btn-ghost-dark" data-back>Back</button>' : ''}<button type="submit" class="btn btn-accent">${step === STEPS.length - 1 ? 'Show my plans' : 'Next'}</button><button type="button" class="hp-link-btn" data-skip>Skip to my plans</button></div>
    </form>`;
    const form = root.querySelector('form');
    const read = () => {
      const bad = s.read(new FormData(form));
      const say = form.querySelector('.st-bad');
      say.hidden = !bad;
      say.textContent = bad || '';
      if (bad) form.elements.namedItem('own').focus();
      return !bad;
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); if (read()) go(step === STEPS.length - 1 ? { show: '1' } : { step: String(step + 2) }); });
    form.querySelector('[data-skip]').addEventListener('click', () => { if (read()) go({ show: '1' }); });
    if (step) form.querySelector('[data-back]').addEventListener('click', () => go({ step: String(step) }));
    const own = form.elements.namedItem('own');
    if (own) own.addEventListener('input', () => { form.querySelector('[value="own"]').checked = true; });
    if (focus) { root.querySelector('h2').focus({ preventScroll: true }); root.scrollIntoView({ block: 'start' }); }
  }

  /* --------------------------------------------------------- results -- */

  const residency = (slug) => (a.home && a.home === bySlug[slug].abbr ? 'resident' : 'nonresident');
  const said = () => [
    [0, a.states.length ? a.states.map((s) => bySlug[s].name).join(', ') : `All ${states.length} states`],
    [1, a.species.length ? a.species.map(cap).join(', ') : 'All big game'],
    [2, a.home ? `Live in ${(US_STATES.find(([c]) => c === a.home) || [])[1]}` : 'Nonresident everywhere'],
    [3, a.budget ? `Up to ${dollars(a.budget)} a year` : 'No spending limit'],
  ];

  async function drawResults(focus) {
    const mine = ++run;
    root.innerHTML = `<div class="st-said"><h2 tabindex="-1">Your plans</h2><div class="st-chips">${said().map(([i, t]) => `<button type="button" class="st-chip" data-step="${i}"><span class="visually-hidden">Change: </span>${esc(t)}</button>`).join('')}</div><p class="small">Press an answer to change it.</p></div>
      <div class="st-out" aria-live="polite"><p class="st-wait">Loading ${plural(pickedStates().length, 'state')}…</p></div>`;
    root.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => go({ step: String(Number(b.dataset.step) + 1) })));
    if (focus) { root.querySelector('h2').focus({ preventScroll: true }); root.scrollIntoView({ block: 'start' }); }
    const slugs = pickedStates();
    await Promise.all([
      ...slugs.map(async (s) => {
        const at = loaded.get(s);
        if (!at || at.kind !== 'ok') loaded.set(s, await loadState(bySlug[s], today).catch(() => ({ slug: s, kind: 'unavailable', records: [] })));
        if (!docs.get(s)) docs.set(s, await loadCosts(s));
      }),
      table ? null : fetch('/data/w/point-costs.json').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((t) => { table = t; }),
    ]);
    if (mine !== run) return;
    const who = store.read();
    const f = { ...emptyFilters(), home: a.home, res: 'nonresident', held: who.held, pts: who.pts || '0' };
    const mineLoaded = new Map(slugs.map((s) => [s, loaded.get(s)]));
    const ctx = searchCtx({ f, today, loaded: mineLoaded, fees: docs, units: new Set(), abbrOf: (s) => bySlug[s].abbr, memo: new Map() });
    model = sortHunts({ loaded: mineLoaded, docs, table, species: a.species, residency, fit: ctx.fit, entitled: ctx.entitled, today });
    model.failed = slugs.filter((s) => loaded.get(s).kind !== 'ok' || !docs.get(s));
    model.pro = slugs.filter((s) => ctx.entitled(s));
    model.held = Object.keys(who.held).length > 0 || !!who.pts;
    years = { medium: SPANS.medium.start, long: SPANS.long.start };
    open = new Set(); price = {}; all = {};
    root.querySelector('.st-out').innerHTML = `
      ${model.failed.length ? `<p class="hf-notice hf-notice-error">Could not load ${esc(model.failed.map((s) => bySlug[s].name).join(', '))}. <button type="button" class="hp-link-btn" data-again>Try again</button></p>` : ''}
      ${!table ? '<p class="hf-notice hf-notice-error">The yearly point prices could not be loaded, so points plans have no cost below. Reload the page to try again.</p>' : ''}
      ${['short', 'medium', 'long'].map((b) => `<details class="st-band" data-band="${b}"${!a.when || a.when === b ? ' open' : ''}><summary><h3>${esc(HEAD[b][0])}</h3><p>${esc(HEAD[b][1])}</p></summary><div class="st-body"></div></details>`).join('')}
      <div class="st-notes">${notes()}</div>`;
    const again = root.querySelector('[data-again]');
    if (again) again.addEventListener('click', () => drawResults(true));
    for (const b of ['short', 'medium', 'long']) drawBand(b);
    if (a.when) { const d = root.querySelector(`[data-band="${a.when}"]`); if (d && a.when !== 'short') d.scrollIntoView({ block: 'start' }); }
  }

  const notes = () => `<h3>How these are worked out</h3><ul>
    <li>Prices are today’s, from each agency’s own list, for an adult. Agencies raise prices, so a long plan will likely cost more. HuntPlan doesn’t guess how much.</li>
    <li>In the waiting years a plan buys the point only. The last year is the full price of the hunt: license, application and tag.</li>
    <li>Applying for a hunt while you wait gives you a chance to draw each year. It can cost more up front, and some states hold the tag price until the draw.</li>
    <li>Youth-only hunts are on <a href="/youth/hunts/">Youth Hunts</a>.${model.left.other ? ` ${plural(model.left.other, 'more hunt is', 'more hunts are')} sold or drawn another way, such as leftover tags, raffles, landowner permits and tags for hunters 65 and over. Find them in the <a href="/hunts/">Hunt Explorer</a>.` : ''}</li>
    <li>Ready to pick? Put your points on <a href="/points/">My Points</a> and build the years in the <a href="/plan/">Application Planner</a>.</li></ul>`;

  const huntsLink = (g, extra = {}) => { const q = filtersToParams({ ...emptyFilters(), states: [g.slug], species: g.group, res: g.res, home: a.home, ...extra }); return `/hunts/?${q}`; };
  const priceWords = (prices) => { const t = prices.map((p) => p.total).filter((n) => n !== null); if (!t.length) return 'Price not listed'; const [lo, hi] = [Math.min(...t), Math.max(...t)]; return lo === hi ? dollars(lo) : `${dollars(lo)} to ${dollars(hi)}`; };
  const overNote = (band, n) => (n ? `<p class="st-over">${plural(n, 'row is', 'rows are')} over your ${esc(dollars(a.budget))} a year. <button type="button" class="hp-link-btn" data-all="${band}">Show ${n === 1 ? 'it' : 'them'}</button></p>` : '');

  // ADF&G: nonresidents need a guide for brown bear, Dall sheep and mountain goat (src/draw-systems/alaska.mjs).
  const guide = (g) => (g.slug === 'alaska' && g.res === 'nonresident' && ['bear', 'bighorn sheep', 'mountain goat'].includes(g.group) ? `. Nonresidents need a licensed guide or a close relative who lives in Alaska${g.group === 'bear' ? ' for brown bear' : ''}. A guide’s fee isn’t in this price` : '');

  function drawShort() {
    const cheap = (g) => { const t = g.prices.map((p) => p.total).filter((n) => n !== null); return t.length ? Math.min(...t) : null; };
    const ok = all.short ? model.now : model.now.filter((g) => affords(cheap(g), a.budget));
    const row = (g) => `<li><div class="st-main"><a href="${esc(huntsLink(g, g.way === 'random' && g.hunts.every((F) => F.kinds ? !F.kinds.includes('general') : F.kind === 'draw') ? { kind: 'draw' } : g.way === 'open' && g.hunts.every((F) => F.kind === 'general') ? { kind: 'general' } : {}))}"><b>${esc(bySlug[g.slug].name)} ${esc(g.group)}</b></a>${bySlug[g.slug].hasPoints ? '' : ' <span class="pill pill-random">No-points state</span>'}<span class="st-sub">${plural(g.hunts.length, 'hunt')}${g.next ? `. Next deadline ${esc(fmtDate(g.next.close))}` : ''}${g.likely ? `. At least half drew in ${fmtNum(g.likely)} of them last time` : ''}${guide(g)}</span></div><div class="st-cost"><b>${esc(priceWords(g.prices))}</b><span>license${g.way === 'random' ? ', application' : ''} and tag</span></div></li>`;
    const part = (way, title, text) => { const rows = ok.filter((g) => g.way === way); return rows.length ? `<h4>${title}</h4><p class="small">${text}</p><ul class="st-rows">${rows.map(row).join('')}</ul>` : ''; };
    const soon = plansIn(model.plans, 'short');
    const reach = model.plans.filter((p) => p.bands && p.bands.short.length);
    const body = part('open', 'No drawing', 'Buy the license and tag and go. Some have a limited number of tags or a sale date, so check the hunt page.')
      + part('random', 'Random draw, no points', 'Everyone has the same chance every year, so you could draw the first time or wait a long time.')
      + (soon.length ? `<h4>Points that fill up fast</h4><p class="small">The state caps these points, so there is no long wait to plan for.</p><ul class="st-plans">${soon.map((p) => planRow(p, 'short', p.cap + 1)).join('')}</ul>` : '')
      + (reach.length ? `<h4>Points hunts within 4 years</h4><p class="small">${reachWords()}</p><ul class="st-rows">${reach.map((p) => `<li><div class="st-main"><b>${esc(nameOf(p))}</b>${reachList(p, 'short')}</div></li>`).join('')}</ul>` : model.pro.length ? '' : lock('which points hunts you could reach in 4 years'));
    return (body || '<p class="st-none">No hunts without points match your answers.</p>') + overNote('short', model.now.length - ok.length);
  }

  /** "Arizona elk", with the agency's category where the state keeps points by category. */
  function nameOf(p) {
    const label = licenseLabel(p.sys.id, p.sys.species) || (model.plans.filter((x) => x.slug === p.slug && x.group === p.group).length > 1 ? cap(p.sys.species && p.sys.species !== p.group ? `${p.sys.species}, ${p.sys.name}` : p.sys.name) : '');
    return `${bySlug[p.slug].name} ${p.group}${label ? ` (${label})` : ''}`;
  }
  const reachWords = () => `Years until ${model.held ? 'your points on <a href="/points/">My Points</a>' : 'a hunter starting with no points'} would match the last draw. Next year’s draw can take more.`;
  const lock = (what) => `<p class="st-lock"><span class="pill pill-pro">Pro</span> See ${what}. <a href="/pricing/">What Pro includes</a></p>`;
  function reachList(p, band) {
    const hits = p.bands[band];
    if (!hits.length) return p.bands.unknown.length === p.hunts.length ? '' : '<span class="st-sub">None of the hunts with a year fall here.</span>';
    return `<span class="st-sub">${plural(hits.length, 'hunt')} of ${fmtNum(p.hunts.length)}${hits.length > TOP ? `, starting with these` : ''}:</span><ul class="st-hits">${hits.slice(0, TOP).map((x) => `<li><a href="${esc(hrefOf(x.F))}">${esc(x.F.name)}, ${x.F.units.length && x.F.units.length < 4 ? `unit ${esc(x.F.units.join(', '))}` : esc(x.F.code)}</a> ${x.years === 0 ? 'now' : `in ${plural(x.years, 'year')}`}</li>`).join('')}</ul>`;
  }

  function planRow(p, band, n) {
    const id = `${band}|${p.key}`;
    const at = p.prices[Math.min(price[id] || 0, p.prices.length - 1)];
    const final = at.F ? model.costOf(at.F, p.res) : null;
    if (!p.waiting) return `<li class="st-plan st-flat"><b>${esc(nameOf(p))}</b><span class="st-sub">HuntPlan has no yearly point price from the agency for this one. The hunt itself: ${esc(priceWords(p.prices))}.</span></li>`;
    const L = lifetime(p.waiting, final, n);
    const add = p.cap ? null : addOn(p.waiting); // Montana's combination licenses share one balance
    const rule = p.rule || {};
    const luck = p.sys.kind === 'preference' ? 'The points a hunt takes can go up while you wait.' : 'No number of points promises this tag. You could draw it sooner, later or never.';
    const steps = band === 'long' ? [10, 15, 20, 25, 30] : band === 'medium' ? [5, 6, 7, 8, 9, 10] : [];
    const src = [...new Map(L.rows.filter((r) => r.source && (r.source.url || r.source.title)).map((r) => [`${r.source.url || r.source.title}|${r.source.page}`, r.source])).values()];
    return `<li><details class="st-plan" data-row="${esc(id)}"${open.has(id) ? ' open' : ''}><summary><span class="st-main"><b>${esc(nameOf(p))}</b><span class="st-sub">${esc(dollars(L.yearly))} each year you wait${p.res === 'resident' ? ', resident price' : ''}${a.budget && L.draw > a.budget ? `. The year you draw costs ${esc(dollars(L.draw))}, over your ${esc(dollars(a.budget))}` : ''}</span></span><span class="st-cost"><b>${L.total === null ? `${esc(dollars(L.waited))} + tag` : esc(dollars(L.total))}</b><span>if you draw in year ${n}</span></span></summary>
      <div class="st-sum">
        ${p.prices.length > 1 ? `<label class="st-which">Which hunt price?<select data-price="${esc(id)}">${p.prices.map((x, i) => `<option value="${i}"${x === at ? ' selected' : ''}>${x.total === null ? 'Price not listed' : `${esc(dollars(x.total))} in the year you draw`} (${plural(x.n, 'hunt')})</option>`).join('')}</select></label>` : ''}
        <table class="cost-table"><caption class="visually-hidden">${esc(nameOf(p))}: cost over ${n} years</caption><thead><tr><th scope="col">What you pay</th><th scope="col">Times</th><th scope="col">Total</th></tr></thead><tbody>${L.rows.map((r) => `<tr><th scope="row">${esc(r.name)}<span class="cost-sub">${r.each === null ? 'Price not known' : `${esc(dollars(r.each))} each`}</span></th><td>${r.times}</td><td>${r.sum === null ? 'Not known' : esc(dollars(r.sum))}</td></tr>`).join('')}<tr class="cost-sum"><th scope="row">All ${n} years</th><td></td><td>${L.total === null ? 'Not known' : esc(dollars(L.total))}</td></tr></tbody></table>
        ${L.missing ? `<p class="small">${esc(L.missing)}</p>` : ''}
        ${steps.length ? `<p class="st-steps"><span>Draw in year:</span>${steps.map((y) => `<span><b>${y}</b> ${esc(L.draw === null ? 'not known' : dollars(lifetime(p.waiting, final, y).total))}</span>`).join('')}</p>` : ''}
        ${band === 'short' ? '' : p.bands ? `<div class="st-reach"><b>${band === 'long' ? 'Hunts that took 11 years or more' : 'Hunts that took 5 to 10 years'}</b>${reachList(p, band)}${p.bands.unknown.length ? `<span class="st-sub">No year can be given for ${plural(p.bands.unknown.length, 'hunt')}: HuntPlan has no draw result that shows a point level where half drew.</span>` : ''}</div>` : lock('which hunts your points reach, and in how many years')}
        <ul class="st-facts"><li>${esc(bySlug[p.slug].rule)} ${luck}</li>${rule.lose ? `<li>${esc(rule.lose)}</li>` : ''}${p.cap ? `<li>You can hold ${p.cap} of these points at most.</li>` : ''}${add !== null ? `<li>Already paying for another animal in ${esc(bySlug[p.slug].name)}? This one adds ${esc(dollars(add))} a year, because the license is shared.</li>` : ''}${rule.note ? `<li>${esc(rule.note)}</li>` : ''}</ul>
        ${src.length ? `<details class="cost-src"><summary>Where these prices are printed</summary><ul class="source-list">${src.map((s) => `<li>${/^https?:/.test(s.url || '') ? `<a href="${esc(s.url)}" rel="noopener">${esc(s.title || s.url)}</a>` : esc(s.title || '')}${s.page != null ? ` · page ${esc(s.page)}` : ''}<br><span class="small">“${esc(s.quote || '')}”</span></li>`).join('')}</ul></details>` : ''}
        <p class="st-more"><a href="${esc(huntsLink(p, { kind: 'draw' }))}">See ${esc(bySlug[p.slug].name)} ${esc(p.group)} hunts</a></p>
      </div></details></li>`;
  }

  function drawPlans(band) {
    const list = plansIn(model.plans, band);
    if (!list.length) return '<p class="st-none">No points plans match your answers. The hunts above need no points.</p>';
    const n = years[band];
    const yearly = (p) => (p.waiting ? p.waiting.reduce((t, l) => t + l.amount, 0) : null);
    const ok = all[band] ? list : list.filter((p) => affords(yearly(p), a.budget));
    const cost = (p) => { const L = p.waiting && lifetime(p.waiting, model.costOf(p.prices[0].F, p.res), n); return L ? L.total ?? Infinity : Infinity; };
    const none = (p) => p.bands && !p.bands[band].length && !p.bands.unknown.length;
    const sorted = [...ok].sort((x, y) => none(x) - none(y) || cost(x) - cost(y));
    const S = SPANS[band];
    return `<div class="st-years"><label for="st-y-${band}">Years until you draw: <output>${n}</output></label><input id="st-y-${band}" data-years="${band}" type="range" min="${S.min}" max="${S.max}" step="1" value="${n}"></div>
      ${model.pro.length ? `<p class="small">${reachWords()}</p>` : ''}
      ${ok.length ? `<ul class="st-plans">${sorted.map((p) => planRow(p, band, n)).join('')}</ul>` : ''}${overNote(band, list.length - ok.length)}`;
  }

  function drawBand(band) {
    root.querySelector(`[data-band="${band}"] .st-body`).innerHTML = band === 'short' ? drawShort() : drawPlans(band);
  }

  root.addEventListener('toggle', (e) => { const k = e.target.dataset && e.target.dataset.row; if (k) open[e.target.open ? 'add' : 'delete'](k); }, true);
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-all]'); if (b) { all[b.dataset.all] = true; drawBand(b.dataset.all); root.querySelector(`[data-band="${b.dataset.all}"] summary`).focus(); } });
  root.addEventListener('input', (e) => {
    const band = e.target.dataset && e.target.dataset.years;
    if (!band) return;
    years[band] = Number(e.target.value);
    // The slider stays in the page while it is dragged: only the rows under it are drawn again.
    const at = root.querySelector(`[data-band="${band}"]`);
    at.querySelector('output').textContent = e.target.value;
    const next = document.createElement('div');
    next.innerHTML = drawPlans(band);
    const rows = at.querySelector('.st-plans');
    if (rows) rows.replaceWith(next.querySelector('.st-plans'));
  });
  root.addEventListener('change', (e) => {
    const id = e.target.dataset && e.target.dataset.price;
    if (!id) return;
    price[id] = Number(e.target.value);
    drawBand(id.split('|')[0]);
    root.querySelector(`[data-price="${CSS.escape(id)}"]`).focus();
  });

  /* --------------------------------------------------------- address -- */

  function route(focus) {
    const q = new URLSearchParams(location.search);
    a = readAnswers(q, known);
    if (!a.home && !q.get('step')) a.home = known.homes.includes(store.read().home) ? store.read().home : '';
    run += 1;
    if (q.get('show') === '1') { drawResults(focus); return; }
    const n = Number(q.get('step'));
    step = Number.isInteger(n) && n >= 1 && n <= STEPS.length ? n - 1 : 0;
    if (step === 2 && !a.home) a.home = store.read().home || '';
    drawStep(focus);
  }
  window.addEventListener('popstate', () => route(false));
  route(false);
}
