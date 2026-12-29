// /start/ (src/start-pages.mjs): the questions, then short, medium and long plans. Sorting and sums are start-core.js,
// hunts, prices and Pro figures load as on /search/ (search-data.js). The answers live in the address, so Back, a reload
// and a shared link all work; only the home state is kept, with the planner's hunter.
import { esc, fmtDate, fmtNum, initHeader, readJSONAttr } from './lib.js';
import { BIG_GAME_GROUPS, emptyFilters, filtersToParams, nextDeadline, numberText, pointsProblem, sexWords } from './finder-core.js';
import { createHunterStore } from './finder-hunter.js';
import { LOCAL_SETTINGS, US_STATES } from './western-plan-lib.js';
import { LOCAL_STATES } from './my-hunter.js';
import { dollars } from './costs.js';
import { todayIso } from './my-hunter-ui.js';
import { hrefOf, loadCosts, loadState, searchCtx } from './search-data.js';
import { AREAS, RATES, SEXES, WANTS, animalOf, candidates, emptyWants, fittingHunts, levelWords, nearHunts, publicOf, readWants, successOf, trophyOf } from './start-picks.js';
import { licenseLabel, sharedBalance } from './point-types.js';
import { closedTo, pointsFor, systemOf } from './finder-fit.js';
import { getYoursFor } from './points-links.js';
import { planYears } from './start-years.js';
import { drawYearChart, glanceChart, yearCostChart, yearParts } from './start-charts.js';
import { SPANS, addOn, bandOf, forAnyone, needsCombination, affords, answersQuery, emptyAnswers, lifetime, plansIn, readAnswers, sortHunts } from './start-core.js';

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
const PICKS = 8;
const PLAN_YEARS = 20;
const EVERY = { 1: 'Every year', 2: 'Every 2 years', 3: 'Every 3 years', 5: 'Every 5 years' };
/** The states followed, for the planner and the dashboard, which each keep their own list in this browser. */
function keepStates(slugs) {
  try {
    const was = JSON.parse(localStorage.getItem(LOCAL_SETTINGS) || 'null');
    localStorage.setItem(LOCAL_SETTINGS, JSON.stringify({ ...(was || {}), states: slugs }));
    localStorage.setItem(LOCAL_STATES, JSON.stringify(slugs));
  } catch { /* storage blocked: the answers stay in the address */ }
}
const K_PASS = 'hp_start_passed'; // hunts this visitor passed on: { key: code }
const K_SEED = 'hp_start_seed'; // this browser's own number, so two hunters alike aren't both sent to the same hunts

if (root) init();

function init() {
  initHeader();
  const states = readJSONAttr(root, 'data-states', []);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  // The home state answered on this page, an empty one included: the store writes it a moment later.
  let homeSaid = null;
  const savedHome = () => homeSaid ?? (store.read().home || '');
  const known = { states: states.map((s) => s.slug), homes: US_STATES.map(([c]) => c) };
  const store = createHunterStore();
  const today = todayIso();
  const loaded = new Map();
  const docs = new Map();
  let table = null;
  let climb = null; // how fast levels climbed (point-climb.json)
  let a = emptyAnswers();
  let step = 0;
  let run = 0; // the latest load; an older one that ends later is dropped
  let model = null;
  let years = {};
  let open = new Set(); // rows left open while a slider redraws them
  let price = {}; // the hunt price picked in a plan
  let w = emptyWants(); // what matters most
  let more = {}; // how many suggestions each list shows
  let picks = null; // the hunts to suggest from
  let yearPicks = null; // the same with the home state's hunts, for the 20 years
  let linesOf = null; // a hunt's cost lines
  let every = 1; // hunt every so many years, in the 20-year plan
  const kept = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: kept for this page only */ } };
  let passed = new Map(Object.entries(kept(K_PASS) || {}));
  let seed = Number.isInteger(kept(K_SEED)) ? kept(K_SEED) : Math.floor(Math.random() * 1e9);
  keep(K_SEED, seed);
  let all = {}; // sections that show what is over the budget

  const homeSlug = () => (states.find((s) => s.abbr === a.home) || {}).slug || '';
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
      read: (f) => { a.home = f.get('home') || ''; if (a.home !== savedHome()) store.save({ home: a.home }); homeSaid = a.home; } },
    { title: 'How many points do you have?', help: 'Fill in what you have and leave the rest empty. No points yet? Press Next.', wait: true,
      html: () => pointBoxes(),
      read: (f) => {
        const held = {};
        const was = store.read().held;
        for (const [k, v] of f.entries()) {
          if (!k.includes('~')) continue;
          const t = String(v).trim();
          const bad = pointsProblem(t);
          if (bad) return bad;
          if (t !== (was[k] || '')) held[k] = t;
        }
        if (Object.keys(held).length) store.save({ held });
        return '';
      } },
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

  /** One box for each point system of the animals picked, in this hunter's states. */
  function pointBoxes() {
    const who = store.read();
    const f = { held: who.held, pts: '' };
    const by = new Map();
    for (const slug of pickedStates()) {
      const st = loaded.get(slug);
      if (!st || st.kind !== 'ok') continue;
      for (const F of st.records) {
        const res = residency(slug);
        const sys = systemOf(F, res);
        if (!sys || F.drawOver || F.youth === true || closedTo(F, res) || !BIG_GAME_GROUPS.includes(F.group) || (a.species.length && !a.species.includes(F.group)) || !forAnyone(sys)) continue;
        if (!by.has(slug)) by.set(slug, new Map());
        const at = by.get(slug);
        if (!at.has(sys.key)) at.set(sys.key, { sys, groups: new Set(), v: pointsFor(F, f, res) });
        at.get(sys.key).groups.add(F.group);
      }
    }
    if (!by.size) return '<p class="st-none">These states have no points for the animals you picked. Press Next.</p>';
    const label = ({ sys, groups }) => (sharedBalance(sys.id) || {}).label || licenseLabel(sys.id, sys.species) || (sys.species ? cap(sys.species) : cap([...groups].join(', ')));
    return `${[...by].map(([slug, at]) => {
      const names = [...at.values()].map(label);
      return `<details class="st-pts"${by.size < 4 || [...at.values()].some((x) => x.v !== null) ? ' open' : ''}><summary>${esc(bySlug[slug].name)}</summary><div class="st-grid">${[...at].map(([key, x], i) => `<label class="st-pt"><span>${esc(names.indexOf(names[i]) === names.lastIndexOf(names[i]) ? names[i] : `${names[i]}: ${bySlug[slug].kinds?.[x.sys.id] || x.sys.name}`)}</span><input type="text" inputmode="decimal" maxlength="5" name="${esc(key)}" value="${x.v ?? ''}" placeholder="0"></label>`).join('')}</div></details>`;
    }).join('')}<p class="small">Not sure? ${getYoursFor()} These are kept with <a href="/points/">My Points</a>.</p>`;
  }

  const query = (extra) => { const q = answersQuery(a); for (const [k, v] of Object.entries(extra)) q.set(k, v); return `?${q}`; };
  // What matters and how often stay in the address while an answer is changed.
  const wants = () => Object.fromEntries(Object.entries({ ...w, every: every > 1 ? String(every) : '' }).filter(([, v]) => v));
  const go = (extra, replace = false) => { history[replace ? 'replaceState' : 'pushState'](null, '', query(extra)); route(true); };

  // The address left behind keeps the answers just given, so the browser's own Back finds them.
  const stay = () => history.replaceState(null, '', query({ ...wants(), step: String(step + 1) }));
  /** The answers the other steps ask for too, kept where My Points, the planner, the budget and the dashboard look. */
  const keepAnswers = (done) => {
    const prefs = {};
    if (a.species.length) prefs.species = a.species;
    if (a.states.length) prefs.states = a.states.map((s) => bySlug[s].abbr);
    if (a.budget || done) prefs.budget = a.budget;
    if (a.states.length) keepStates(a.states);
    return store.save(Object.keys(prefs).length ? { prefs } : {});
  };

  async function drawStep(focus) {
    document.body.classList.add('st-asking');
    const s = STEPS[step];
    if (s.wait) {
      const mine = run;
      root.innerHTML = '<p class="st-wait" role="status">Loading the point systems in your states…</p>';
      await load(pickedStates());
      if (mine !== run) return;
    }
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
      if (bad) (form.elements.namedItem('own') || [...form.querySelectorAll('.st-pt input')].find((x) => pointsProblem(x.value.trim())) || form).focus();
      return !bad;
    };
    // The points are kept before the plans are worked out from them.
    const leave = async (extra) => { if (!read()) return; const mine = run; stay(); await keepAnswers(step === STEPS.length - 1); if (mine === run) go({ ...wants(), ...extra }); };
    form.addEventListener('submit', (e) => { e.preventDefault(); leave(step === STEPS.length - 1 ? { show: '1' } : { step: String(step + 2) }); });
    form.querySelector('[data-skip]').addEventListener('click', () => leave({ show: '1' }));
    if (step) form.querySelector('[data-back]').addEventListener('click', () => go({ ...wants(), step: String(step) }));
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
    [3, pointsSaid()],
    [4, a.budget ? `Up to ${dollars(a.budget)} a year` : 'No spending limit'],
    [5, a.when ? WHEN[a.when][0] : 'All three plans'],
  ];

  /** "Points in Colorado and Utah": the states with a point of this hunter's, not how many boxes were filled. */
  const pointsSaid = () => {
    const who = store.read();
    if (!pickedStates().some((s) => bySlug[s].hasPoints)) return 'No points in these states';
    const st = new Set(Object.entries(who.held).filter(([, v]) => Number(v) > 0).map(([k]) => k.split('~')[0].toUpperCase()));
    const mine = pickedStates().filter((s) => st.has(bySlug[s].abbr)).map((s) => bySlug[s].name);
    if (mine.length) return mine.length > 3 ? `Points in ${mine.length} states` : `Points in ${mine.join(', ')}`;
    return Number(who.pts) > 0 ? `${plural(Number(who.pts), 'point')} in every state` : 'No points entered';
  };

  /** The hunts and prices of these states, kept for the page's life. */
  const load = (slugs) => Promise.all(slugs.map(async (s) => {
    const at = loaded.get(s);
    if (!at || at.kind !== 'ok') loaded.set(s, await loadState(bySlug[s], today).catch(() => ({ slug: s, kind: 'unavailable', records: [] })));
    if (!docs.get(s)) docs.set(s, await loadCosts(s));
  }));

  async function drawResults(focus) {
    document.body.classList.remove('st-asking');
    const mine = ++run;
    root.innerHTML = `<div class="st-said"><h2 tabindex="-1">Your plans</h2><div class="st-chips">${said().map(([i, t]) => `<button type="button" class="st-chip" data-step="${i}"><span class="visually-hidden">Change: </span>${esc(t)}</button>`).join('')}</div><p class="small">Press an answer to change it.</p></div>
      <div class="st-out" aria-live="polite"><p class="st-wait">Loading ${plural(pickedStates().length, 'state')}…</p></div>`;
    root.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => go({ ...wants(), step: String(Number(b.dataset.step) + 1) })));
    if (focus) { root.querySelector('h2').focus({ preventScroll: true }); root.scrollIntoView({ block: 'start' }); }
    const slugs = pickedStates();
    // The home state is the short-term option of the 20 years, picked or not.
    const wide = homeSlug() && !slugs.includes(homeSlug()) ? [...slugs, homeSlug()] : slugs;
    await Promise.all([
      load(wide),
      climb ? null : fetch('/data/w/point-climb.json').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((t) => { climb = t; }),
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
    // Points are what was entered; an empty box is "not entered" here, though the plans below count it from 0.
    const heldOf = (F) => pointsFor(F, { held: who.held, pts: who.pts }, residency(F.slug));
    picks = candidates(model, { fit: ctx.fit, paid: ctx.paid, held: heldOf, cost: model.costOf });
    yearPicks = picks;
    let costOf = model.costOf;
    if (wide !== slugs && loaded.get(homeSlug()).kind === 'ok' && docs.get(homeSlug())) {
      const all12 = new Map(wide.map((s) => [s, loaded.get(s)]));
      const ctx2 = searchCtx({ f, today, loaded: all12, fees: docs, units: new Set(), abbrOf: (s) => bySlug[s].abbr, memo: new Map() });
      const more12 = sortHunts({ loaded: all12, docs, table, species: a.species, residency, fit: ctx2.fit, entitled: ctx2.entitled, today });
      costOf = more12.costOf;
      yearPicks = candidates(more12, { fit: ctx2.fit, paid: ctx2.paid, held: heldOf, cost: costOf });
    }
    linesOf = (F, res) => (costOf(F, res) || {}).lines;
    more = { near: PICKS, fit: PICKS };
    years = { medium: SPANS.medium.start, long: SPANS.long.start };
    open = new Set(); price = {}; all = {};
    root.querySelector('.st-out').innerHTML = `
      ${model.failed.length ? `<p class="hf-notice hf-notice-error">Could not load ${esc(model.failed.map((s) => bySlug[s].name).join(', '))}. <button type="button" class="hp-link-btn" data-again>Try again</button></p>` : ''}
      ${!table ? '<p class="hf-notice hf-notice-error">The yearly point prices could not be loaded, so points plans have no cost below. Reload the page to try again.</p>' : ''}
      <section class="st-picks" aria-labelledby="st-picks-h"></section>
      <section class="st-picks st-twenty" aria-labelledby="st-twenty-h"></section>
      <h3 class="st-plans-h">${model.plans.length ? 'Your short, medium and long plans' : 'Every hunt you can go for now'}</h3>
      ${['short', 'medium', 'long'].filter((b) => b === 'short' || model.plans.length).map((b) => `<details class="st-band" data-band="${b}"${!a.when || a.when === b ? ' open' : ''}><summary><h3>${esc(HEAD[b][0])}</h3><p>${esc(HEAD[b][1])}</p></summary><div class="st-body"></div></details>`).join('')}
      <div class="st-notes">${notes()}</div>`;
    const again = root.querySelector('[data-again]');
    if (again) again.addEventListener('click', () => drawResults(true));
    drawPicks();
    drawYears();
    for (const b of ['short', 'medium', 'long']) if (root.querySelector(`[data-band="${b}"]`)) drawBand(b);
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
      + (reach.length ? `<h4>Points hunts within 4 years</h4><p class="small">${reachWords()}</p><ul class="st-rows">${reach.map((p) => `<li><div class="st-main"><b>${esc(nameOf(p))}</b>${reachList(p, 'short')}</div></li>`).join('')}</ul>` : '');
    return (body || '<p class="st-none">No hunts without points match your answers.</p>') + (!reach.length && !model.pro.length && model.plans.length ? lock('which points hunts you could reach in 4 years') : '') + overNote('short', model.now.length - ok.length);
  }

  /* ----------------------------------------------------- suggestions -- */

  const units = (F) => (F.units.length ? (F.units.length < 5 ? `${/^\d/.test(F.units[0]) ? 'Unit ' : ''}${F.units.join(', ')}` : `${F.units.length} units`) : '');
  /** Older results say whose they are: another season's, and the hunt's number then. */
  const lastTime = (fit) => (fit.older && fit.older.hunt ? `in ${fit.older.year} under its old number, ${fit.older.hunt}` : 'last time');
  const shotOdds = (fit) => (fit && fit.overall ? `${plural(fit.overall.permits, 'permit')} for ${plural(fit.overall.applications, 'application')} in ${fit.overall.year}` : fit && fit.pct !== null && fit.pct !== undefined ? `${fit.pct}% drew ${lastTime(fit)}` : 'Random draw, odds not available');
  /** What the last draw means for this hunter, in a few words. */
  function drawWords(r) {
    if (r.way === 'open') return 'No drawing';
    if (r.way === 'random') return r.fit && r.fit.pct !== null ? `Random draw: ${r.fit.pct}% drew ${lastTime(r.fit)}` : 'Random draw, no points';
    if (!r.fit) return 'Drawn by points';
    if (r.fit.overall) return `Drawn by points: ${shotOdds(r.fit)}. WDFW doesn’t print the points it took`;
    const said = levelWords(r.fit, r.held) + (needsCombination(r.F, r.res, r.plan && r.plan.sys) ? '. Nonresidents must draw the combination license first, in a drawing with its own points' : '');
    return said ? `${said}${r.fit.years ? `. ${plural(r.fit.years, 'more year')} of points` : ''}` : r.fit.pct !== null && r.held !== null ? `${r.fit.pct}% drew at ${plural(r.held, 'point')} last time` : 'HuntPlan has no draw result that shows the points this takes';
  }
  /** A hunt's place in a list: the agency's own number when it prints one, then the state, the animal, buck or doe, and the name. */
  const headOf = (F) => {
    const words = `${bySlug[F.slug].name} ${F.group}${sexWords(F) ? `, ${sexWords(F)}` : ''}${!F.name || F.name === F.code ? '' : `: ${F.name}`}`;
    return F.no ? `<a class="hp-code" href="${esc(hrefOf(F))}">${esc(F.no)}</a> <b>${esc(words)}</b>` : `<a class="st-name" href="${esc(hrefOf(F))}">${esc(words)}</a> <span class="st-row-no">${esc(numberText(F))}</span>`;
  };
  const sayOf = (F) => F.no || F.name;
  function pickRow(r) {
    const { F } = r;
    const t = r.trophy || trophyOf(F, r.P, r.res);
    const next = nextDeadline(F, r.res, today);
    const facts = [successOf(r.P) !== null ? `<b>${successOf(r.P)}%</b> success` : '', t ? esc(t.words) : '', publicOf(r.P) !== null ? `<b>${publicOf(r.P)}%</b> public land` : '', F.tags.total !== null ? plural(F.tags.total, 'tag') : '', next ? `Apply by ${esc(fmtDate(next.close))}` : ''].filter(Boolean);
    return `<li><div class="st-main">${headOf(F)}<span class="st-sub">${esc([units(F), F.weaponText && cap(F.weaponText)].filter(Boolean).join('. '))}</span><span class="st-why">${esc(drawWords(r))}.</span><span class="st-figs">${facts.map((x) => `<span>${x}</span>`).join('')}</span></div><div class="st-cost"><b>${r.total === null ? 'Price not listed' : esc(dollars(r.total))}</b><span>${r.total === null ? '' : 'the year you hunt'}</span>${passButton(F)}</div></li>`;
  }
  const passButton = (F) => `<button type="button" class="hp-link-btn st-pass" data-pass="${esc(F.key)}" data-code="${esc(F.code)}">Not for me<span class="visually-hidden">: ${esc(sayOf(F))}</span></button>`;
  /** The hunts not passed on. */
  const left = () => picks.filter((r) => !passed.has(r.F.key));
  const pickList = (key, found) => `<ul class="st-rows">${found.rows.slice(0, more[key]).map(pickRow).join('')}</ul>${found.rows.length > more[key] ? `<p class="st-over"><button type="button" class="btn btn-sm hp-btn-quiet" data-more="${key}">Show ${Math.min(PICKS, found.rows.length - more[key])} more of ${fmtNum(found.rows.length)}</button></p>` : ''}${found.over ? `<p class="small">${plural(found.over, 'hunt is', 'hunts are')} left out because the year you hunt costs more than ${esc(dollars(a.budget))}.</p>` : ''}`;

  /** The questions about what matters. A Pro answer is shown and marked, but can't be picked without it. */
  function wantForm() {
    const pro = model.pro.length > 0;
    const opt = (name, v, [t, sub, needs], on) => { const off = needs && !pro; return dot(name, v, t, on && !off, off ? 'Pro' : sub).replace('<input ', off ? '<input disabled ' : '<input '); };
    const ask = (name, title, list) => `<fieldset><legend>${title}</legend><div class="st-grid">${list}</div></fieldset>`;
    return `<form class="st-want" novalidate>
      ${ask('want', 'What matters most?', Object.entries(WANTS).map(([v, o]) => opt('want', v, o, (w.want || (pro ? 'success' : 'tags')) === v)).join(''))}
      ${ask('area', 'What kind of area?', opt('area', '', ['Any area', '', false], !w.area) + Object.entries(AREAS).map(([v, o]) => opt('area', v, o, w.area === v)).join(''))}
      ${ask('rate', 'Success rate at least?', opt('rate', '', ['Any', '', false], !w.rate) + Object.entries(RATES).map(([v, t]) => opt('rate', v, [t, 'of hunters filled their tag', true], w.rate === v)).join(''))}
      ${ask('bag', 'What do you want to take?', opt('bag', '', ['Either', '', false], !w.bag) + Object.entries(SEXES).map(([v, t]) => opt('bag', v, [t, '', false], w.bag === v)).join(''))}
      <button type="submit" class="btn btn-accent">Suggest hunts</button>
      ${pro ? '' : lock('success rates, trophy figures, public land and draw chances')}</form>`;
  }

  function drawPicks(focus = false) {
    const el = root.querySelector('.st-picks');
    const picks = left();
    // An answer that needs Pro, in a link opened without it.
    if (!model.pro.length) w = { want: w.want && !WANTS[w.want][2] ? w.want : '', bag: w.bag, area: '', rate: '' };
    const near = nearHunts(picks, { budget: a.budget });
    const some = near.rows.length > 0;
    const entered = picks.some((r) => r.held > 0);
    const locked = pickedStates().filter((s) => bySlug[s].hasPoints && !model.pro.includes(s) && picks.some((r) => r.F.slug === s && r.held > 0));
    let out = '<h3 id="st-picks-h">Hunts for you</h3>';
    if (some) out += `<h4>Near your points</h4><p class="small">These came down to within a few points of yours in the last draw. Press a hunt to check it out. The next draw can take more.</p>${pickList('near', near)}`;
    if (locked.length) out += lock(`which ${esc(locked.map((s) => bySlug[s].name).join(', '))} hunts are near your points`);
    let found = null;
    if (w.want) {
      const opt = { budget: a.budget, when: a.when, bandOf };
      found = fittingHunts(picks, w, opt);
      if (!found.rows.length && a.when) { found = { ...fittingHunts(picks, w, { ...opt, when: '' }), wide: true }; }
    }
    const intro = some ? '' : `<p>${!model.plans.length ? 'These hunts are not drawn by points' : !entered ? 'You have no points entered for these hunts' : locked.length && !model.pro.length ? 'Tell us what matters to you' : near.over ? 'The hunts near your points are over your budget' : 'No hunt here came down close to your points in the last draw'}. Answer these and get hunts that fit.</p>`;
    const head = found ? `<h4 tabindex="-1" data-fit>Hunts that fit: ${esc(WANTS[w.want][0].toLowerCase())}</h4>` : '';
    const states2 = model.pro.length && model.pro.length < pickedStates().length && WANTS[w.want || 'success'][2] ? `<p class="small">Uses the states in your Pro plan: ${esc(model.pro.map((s) => bySlug[s].name).join(', '))}.</p>` : '';
    const list = !found ? '' : found.rows.length ? `${found.wide ? '<p class="small">Nothing fits in the years you picked, so these are from every plan.</p>' : ''}${w.want === 'trophy' ? '<p class="small">Agencies report this in different ways: antler or horn size, males per 100 females, or a quality label. So each hunt is ranked inside its own state.</p>' : ''}${pickList('fit', found)}` : `<p class="st-none">${found.blank && !found.over ? 'No hunt here has the figures you asked for. Pick something else that matters, or more states.' : `No hunts fit all of that.${w.area || w.rate ? ` Try ${[w.area && '“Any area”', w.rate && '“Any” success rate'].filter(Boolean).join(' or ')}.` : ''}`}${found.over ? ` ${plural(found.over, 'hunt fits', 'hunts fit')} but cost more than ${esc(dollars(a.budget))}.` : ''}</p>`;
    const blank = found && found.blank ? `<p class="small">${plural(found.blank, 'more hunt has', 'more hunts have')} no figure for this from the agency, or too few hunters to go by.</p>` : '';
    out += `${intro}<details class="st-ask"${some || found ? '' : ' open'}><summary>${found ? 'Change what matters to you' : some ? 'Want something else? Tell us what matters to you' : 'What matters to you'}</summary>${wantForm()}</details>${head}${found ? states2 : ''}${list}${blank}`;
    el.innerHTML = out;
    el.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      w = readWants(new URLSearchParams([...new FormData(e.target)]));
      history.pushState(null, '', query({ show: '1', ...wants() }));
      more.fit = PICKS;
      drawPicks(true);
      drawYears();
    });
    if (focus) { const h = el.querySelector('[data-fit]'); if (h) { h.focus({ preventScroll: true }); h.scrollIntoView({ block: 'start' }); } }
  }

  /* ---------------------------------------------- the next 20 years -- */

  /** Why no year has a hunt, and what would change it. */
  const noYears = (Y) => {
    const tips = [a.budget && 'a higher budget', a.states.length && 'more states', w.area && '“Any area”', w.rate && '“Any” success rate'].filter(Boolean);
    const why = Y.rows.some((y) => y.shot) ? 'No hunt here is sure enough to plan a year on. Fewer than half drew in each random draw, and any hunt with no drawing is on private land or over your budget.' : 'No hunt here is sure enough to plan a year on.';
    return `${why}${tips.length ? ` Try ${tips.join(', or ')}.` : ''}`;
  };

  function drawYears(focus = '') {
    const el = root.querySelector('.st-twenty');
    const first = Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) > 7 ? 1 : 0); // most big game draws close by summer
    const Y = planYears(yearPicks.filter((r) => !passed.has(r.F.key)), { home: new Set(homeSlug() ? [homeSlug()] : []), years: PLAN_YEARS, every, budget: a.budget, w, seed, picked: a.species, climb, linesOf });
    const pro = model.pro.length > 0;
    const why = (y) => {
      const r = y.hunt;
      if (r.way === 'open') return 'No drawing: buy the license and tag';
      if (r.way === 'random') return `Random draw: ${r.fit.pct}% drew ${lastTime(r.fit)}`;
      const x = r.fit;
      const up = y.need - (x.needKind === 'lowest' ? x.need + 1 : x.need);
      return `You would have ${plural(y.points, 'point')}. ${levelWords(x, null)}${up >= 1 ? `, and could take about ${fmtNum(y.need)} by ${first + y.t} (estimate)` : ''}`;
    };
    const figs = (r) => [successOf(r.P) !== null ? `<b>${successOf(r.P)}%</b> success` : '', w.want === 'trophy' && r.trophyFig ? esc(r.trophyFig.words) : '', publicOf(r.P) !== null ? `<b>${publicOf(r.P)}%</b> public land` : ''].filter(Boolean);
    let before = '';
    const build = (ps) => {
      const names = ps.map(nameOf).join(', ');
      const same = names && names === before;
      before = names;
      return names ? `<span class="st-sub">${same ? 'Buy the same points as the year before' : `Buy points: ${esc(names)}`}</span>` : '';
    };
    const shot = (r, cost) => (r ? `<span class="st-sub">Long shot to add: <a href="${esc(hrefOf(r.F))}">${esc(sayOf(r.F))}</a> ${esc(bySlug[r.F.slug].name)} ${esc([r.F.group, sexWords(r.F)].filter(Boolean).join(', '))}. ${esc(shotOdds(r.fit))}. ${esc(dollars(cost))} if you don’t draw${r.F.slug === 'washington' ? '. WDFW prints no refund' : ''}</span>` : '');
    const row = (y) => {
      const r = y.hunt;
      const main = r ? `${headOf(r.F)}<span class="st-sub">${[`<b>${esc(animalOf(r.F) || 'The agency’s list doesn’t say which sex')}</b>`, ...[units(r.F), r.F.weaponText && cap(r.F.weaponText)].filter(Boolean).map(esc)].join('. ')}</span>${y.again === null ? '' : `<span class="st-sub">Same hunt as ${first + y.again}. Nothing new fits this year.</span>`}<span class="st-why">${esc(why(y))}.</span><span class="st-figs">${figs(r).map((x) => `<span>${x}</span>`).join('')}</span>` : `<b>${y.build.length ? 'Build points' : every > 1 && y.t % every ? 'Year off' : 'Open year'}</b>${y.build.length || (every > 1 && y.t % every) ? '' : `<span class="st-sub">${pro ? 'No hunt that fits your answers is open to you this year. Add a state, or raise the yearly amount.' : 'No hunt without a drawing fits this year. See the random draws below, or add a state.'}</span>`}`;
      const part = yearParts(y);
      return `<li id="yr-${first + y.t}" tabindex="-1"><div class="st-yr"><b>${first + y.t}</b><span>Year ${y.t + 1}</span></div><div class="st-main">${main}${build(y.build)}${shot(y.shot, y.shotCost)}</div><div class="st-cost"><b>${esc(dollars(y.cost))}</b><span>${part.hunt && part.points ? `${esc(dollars(part.hunt))} hunt + ${esc(dollars(part.points))} points` : `in ${first + y.t}`}</span>${r ? passButton(r.F) : ''}</div></li>`;
    };
    const head = `<h3 id="st-twenty-h" tabindex="-1">Your next ${PLAN_YEARS} years</h3><p>Made from your points, budget, home state and what matters to you. It moves through different states, and your home state fills the years between. A hunt comes up again only in a year when nothing new fits, and says so. Planning for more than one person? <a href="/party-plan/">Make a party plan</a>.</p>
      <div class="st-tools"><label for="st-every">How often do you want to hunt?</label><select id="st-every">${Object.entries(EVERY).map(([v, t]) => `<option value="${v}"${Number(v) === every ? ' selected' : ''}>${t}</option>`).join('')}</select><button type="button" class="btn btn-sm hp-btn-quiet" data-mix>Show me a different plan</button></div>`;
    const back = passed.size ? `<p class="small">You passed on ${plural(passed.size, 'hunt')}. <button type="button" class="hp-link-btn" data-restore>Bring ${passed.size === 1 ? 'it' : 'them'} back</button></p>` : '';
    const some = pro && model.pro.length < pickedStates().length ? `<p class="small">Points hunts come from the states in your Pro plan: ${esc(model.pro.map((s) => bySlug[s].name).join(', '))}.</p>` : '';
    const montana = pro && a.home !== 'MT' && model.plans.some((p) => p.slug === 'montana' && needsCombination(p.hunts[0], p.res, p.sys)) ? '<p class="small">Montana’s deer and elk permits aren’t placed in a year for nonresidents: the combination license has to be drawn first, and that uses its own points.</p>' : '';
    const colorado = Y.rows.some((y) => first + y.t >= 2028 && y.points !== null && y.hunt.F.slug === 'colorado') ? '<p class="small"><b>Colorado changes its draw in 2028:</b> part of the licenses will no longer go by preference points alone, so its years after that are the least certain here.</p>' : '';
    const none = pickedStates().includes('washington') && model.pro.includes('washington') ? '<p class="small">Washington prints last year’s permits and applications, not the points each hunt took. So its points hunts are only long shots here.</p>' : '';
    el.innerHTML = `${head}${pro ? '' : lock(model.plans.length ? 'points hunts in your plan, placed in the year your points reach them' : 'draw chances, so random draws can go in your plan')}${pro ? '' : '<p class="small">Without Pro, this plan uses hunts with no drawing.</p>'}${some}${none}${montana}${colorado}
      ${Y.hunts ? `<p class="st-total"><b>${plural(Y.hunts, 'hunt')}</b> in <b>${plural(Y.states, 'state')}</b> for <b>${esc(dollars(Y.total))}</b> over ${PLAN_YEARS} years, long shots not counted.</p>${glanceChart(Y.rows, { first, nameOf: (s) => bySlug[s].name })}${yearCostChart(Y.rows, { first, budget: a.budget })}<h4>Year by year</h4><ol class="st-rows st-year-list">${Y.rows.map(row).join('')}</ol>` : `<p class="st-none">${noYears(Y)}</p>${Y.rows.some((y) => y.shot) ? `<h4>Long shots to try</h4><ul class="st-hits">${Y.rows.filter((y) => y.shot).slice(0, PICKS).map((y) => `<li>${shot(y.shot).replace('Long shot to add: ', '')}</li>`).join('')}</ul>` : ''}`}${back}
      <p class="small">This is a plan, not a promise. Prices are today’s. ${climb ? `<b>Points are an estimate:</b> each hunt starts at its last draw and rises by how fast that state’s levels climbed from ${climb.from} to ${climb.to}. When HuntPlan tested this on ${fmtNum(climb.test.climb[1].hunts + climb.test.climb[2].hunts)} past hunts that took 7 points or more, it was off by about ${((climb.test.climb[1].off * climb.test.climb[1].hunts + climb.test.climb[2].off * climb.test.climb[2].hunts) / (climb.test.climb[1].hunts + climb.test.climb[2].hunts)).toFixed(1)} points after two years, so a far-off year can move a lot.` : 'It uses the last draw, and many hunts take more points over time.'} Come back after each year’s draw, update your points and it is worked out again. Private-land-only hunts are left out. Check each year in the <a href="/plan/">Application Planner</a> before you apply.</p>`;
    if (focus) (el.querySelector(focus) || el.querySelector('h3')).focus({ preventScroll: focus !== 'h3' });
  }

  function pass(b) {
    const inYears = !!b.closest('.st-twenty');
    const list = b.closest('ul, ol');
    const at = [...list.children].indexOf(b.closest('li'));
    const nth = [...root.querySelectorAll('.st-picks ul.st-rows')].indexOf(list);
    passed.set(b.dataset.pass, b.dataset.code);
    keep(K_PASS, Object.fromEntries(passed));
    drawPicks();
    drawYears();
    const now = inYears ? root.querySelector('.st-year-list') : root.querySelectorAll('.st-picks ul.st-rows')[nth];
    const next = now && now.children[at] && now.children[at].querySelector('a, button');
    (next || root.querySelector('#st-twenty-h')).focus();
  }

  /** "Arizona elk", with the agency's category where the state keeps points by category. */
  function nameOf(p) {
    const label = (sharedBalance(p.sys.id) || {}).label || licenseLabel(p.sys.id, p.sys.species) || (model.plans.filter((x) => x.slug === p.slug && x.group === p.group).length > 1 ? cap(p.sys.species && p.sys.species !== p.group ? `${p.sys.species}, ${p.sys.name}` : p.sys.name) : '');
    return `${bySlug[p.slug].name} ${p.group}${label ? ` (${label})` : ''}`;
  }
  const reachWords = () => `Years until ${model.held ? 'your points on <a href="/points/">My Points</a>' : 'a hunter starting with no points'} would match the last draw. Next year’s draw can take more.`;
  const lock = (what) => `<p class="st-lock"><span class="pill pill-pro">Pro</span> See ${what}. <a href="/pricing/">What Pro includes</a></p>`;
  function reachList(p, band) {
    const hits = p.bands[band];
    if (!hits.length) return p.bands.unknown.length === p.hunts.length ? '' : '<span class="st-sub">None of the hunts with a year fall here.</span>';
    return `<span class="st-sub">${plural(hits.length, 'hunt')} of ${fmtNum(p.hunts.length)}${hits.length > TOP ? `, starting with these` : ''}:</span><ul class="st-hits">${hits.slice(0, TOP).map((x) => `<li><a href="${esc(hrefOf(x.F))}">${esc(x.F.name)}, ${esc([sexWords(x.F), x.F.units.length && x.F.units.length < 4 && !x.F.name.includes(x.F.units.join(', ')) ? `unit ${x.F.units.join(', ')}` : '', x.F.no && x.F.no !== x.F.name ? `hunt ${x.F.no}` : ''].filter(Boolean).join(', '))}</a> ${x.years === 0 ? 'now' : `in ${plural(x.years, 'year')}`}</li>`).join('')}</ul>`;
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
        ${steps.length ? drawYearChart(steps.map((y) => [y, L.draw === null ? null : lifetime(p.waiting, final, y).total])) : ''}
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
    return `<div class="st-years"><label for="st-y-${band}">Draw in year: <output>${n}</output></label><p class="small">Year 1 is the first year you apply, so a draw in year ${S.min} means ${S.min - 1} years of points first.</p><input id="st-y-${band}" data-years="${band}" type="range" min="${S.min}" max="${S.max}" step="1" value="${n}"></div>
      ${model.pro.length ? `<p class="small">${reachWords()}</p>` : ''}
      ${ok.length ? `<ul class="st-plans">${sorted.map((p) => planRow(p, band, n)).join('')}</ul>` : ''}${overNote(band, list.length - ok.length)}`;
  }

  function drawBand(band) {
    root.querySelector(`[data-band="${band}"] .st-body`).innerHTML = band === 'short' ? drawShort() : drawPlans(band);
  }

  root.addEventListener('toggle', (e) => { const k = e.target.dataset && e.target.dataset.row; if (k) open[e.target.open ? 'add' : 'delete'](k); }, true);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-more]');
    if (!b) return;
    const key = b.dataset.more;
    const at = more[key];
    more[key] += PICKS;
    drawPicks();
    const lists = root.querySelectorAll('.st-picks .st-rows');
    const link = (key === 'near' ? lists[0] : lists[lists.length - 1]).children[at];
    if (link) link.querySelector('a').focus();
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pass], [data-mix], [data-restore]');
    if (!b) return;
    if (b.dataset.pass) { pass(b); return; }
    if ('mix' in b.dataset) { seed = (seed + 7919) % 1e9; keep(K_SEED, seed); drawYears('[data-mix]'); return; }
    passed = new Map();
    keep(K_PASS, {});
    drawPicks();
    drawYears('h3');
  });
  root.addEventListener('change', (e) => { if (e.target.id === 'st-every') { every = Number(e.target.value); history.replaceState(null, '', query({ show: '1', ...wants() })); drawYears('#st-every'); } });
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

  /** A fresh visit starts with what this hunter answered before, here or on another page. Every answer can be changed. */
  function prefill() {
    const prefs = (store.profile() || {}).preferences || {};
    const st = ((prefs.travel || {}).states || []);
    a.states = states.filter((s) => st.includes(s.abbr)).map((s) => s.slug);
    a.species = (Array.isArray(prefs.species) ? prefs.species : []).filter((g) => animals().includes(g));
    a.budget = Number.isInteger(prefs.budget_per_year) && prefs.budget_per_year > 0 ? prefs.budget_per_year : null;
  }

  function route(focus) {
    const q = new URLSearchParams(location.search);
    a = readAnswers(q, known);
    if (!q.toString()) prefill();
    w = readWants(q);
    every = Object.hasOwn(EVERY, q.get('every') || '') ? Number(q.get('every')) : 1;
    if (!a.home && !q.get('step')) a.home = known.homes.includes(savedHome()) ? savedHome() : '';
    run += 1;
    if (q.get('show') === '1') { drawResults(focus); return; }
    const n = Number(q.get('step'));
    step = Number.isInteger(n) && n >= 1 && n <= STEPS.length ? n - 1 : 0;
    if (step === 2 && !a.home) a.home = savedHome();
    drawStep(focus);
  }
  window.addEventListener('popstate', () => route(false));
  route(false);
  // Signed in: the account's home state and points are the newer ones.
  store.account().then((who) => { const q = new URLSearchParams(location.search); if (who && (q.get('show') === '1' || !q.toString())) route(false); });
  root.addEventListener('click', (e) => {
    const mark = e.target.closest('.gl-hunt');
    if (!mark) return;
    e.preventDefault(); // the address keeps the answers
    const li = root.querySelector(mark.getAttribute('href'));
    root.querySelectorAll('.is-here').forEach((x) => x.classList.remove('is-here'));
    li.classList.add('is-here');
    li.focus({ preventScroll: true });
    li.scrollIntoView({ block: 'start' });
  });
}
