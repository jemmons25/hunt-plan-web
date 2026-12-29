// /dashboard/ (src/dashboard-pages.mjs). Works from this browser when signed out, and from the account when signed in.
// Each card loads and fails on its own, so one missing file never blanks the page.
import { api, esc, listFrom, signInHref, titleCase } from './lib.js';
import { shortDate } from './deadlines-core.js';
import { whenHTML } from './species-dates.js';
import { ANIMALS, LOCAL_STATES, boxesFor, isSetUp, pointsHeld, statesToFollow } from './my-hunter.js';
import { animalChips, boxesHtml, homeSelect, loadFacts, openStore, readJson, saveStates, savedWords, speciesMatches, todayIso, wireBoxes, words } from './my-hunter-ui.js';
import { LOCAL_SETTINGS, US_STATES } from './western-plan-lib.js';
import { getYours } from './points-links.js';
import { countWords, readSearches } from './saved-searches.js';
import { deadlineRows, lookRows, planLines, savedHunt } from './dashboard-lib.js';
import { importOffer, loadSaved, localNote, localSaved, SAVED_EVENT } from './hunt-saves.js';
import { initDashBudget } from './budget-view.js';
import { activeHunter, isFor, membersOf, partyOn, peopleOf } from './people.js';
import { openParty } from './people-ui.js';
import { publicFile } from './hunt-picker.js';

const $ = (id) => document.getElementById(id);
const setup = $('dash-setup');
const body = (id) => { const s = $(id); s.hidden = false; return s.querySelector('[data-body]'); };
const today = todayIso();
const animal = (k) => (ANIMALS.find(([x]) => x === k) || [k, words(k)])[1];
const retry = (what) => `<p>${what} could not be loaded.</p><p><button type="button" class="btn btn-sm hp-btn-quiet" data-reload>Try again</button></p>`;

const kept = readSearches();
if (setup && kept.length) {
  body('dash-searches').innerHTML = `<ul class="dash-list">${kept.slice(0, 6).map((s) => `<li><a href="${esc(s.url)}"><b>${esc(s.name)}</b></a> <span class="small">${esc(countWords(s))}</span></li>`).join('')}</ul>${kept.length > 6 ? `<p class="small"><a href="/search/#saved">All ${kept.length} saved searches</a></p>` : ''}`;
}

async function init() {
  const [facts, dates, opened] = await Promise.all([loadFacts('/data/w/dash.json'), loadFacts('/data/w/draw-dates.json'), openStore()]);
  const party = await openParty({ ask: true });
  const { store, me, problem } = opened;
  if (!facts) {
    setup.innerHTML = `<div class="callout">${retry('Your dashboard')}<p>You can still open <a href="/deadlines/">every deadline</a> or <a href="/hunts/">the hunts</a>.</p></div>`;
    return;
  }
  const states = facts.states;
  let editing = !isSetUp(store.choices());
  const first = editing;
  let plans = null;
  let saved = null;
  const follow = () => statesToFollow(store.choices(), states, readJson(LOCAL_STATES), (readJson(LOCAL_SETTINGS) || {}).states);
  const note = (r) => { const el = setup.querySelector('[data-note]'); if (el) { el.textContent = savedWords(r, store.signedIn()); el.classList.toggle('is-bad', !r.ok); } };

  /* ---------------------------------------------------- who is hunting -- */

  const people = () => peopleOf(store.profile());
  const me1 = () => activeHunter(store.profile()) || { id: '', name: 'Me' };
  const partyWords = () => {
    const on = states.filter((s) => partyOn(store.profile(), party.doc(), s.slug));
    return on.length ? `Party rules are on in ${esc(on.map((s) => `${s.name} (${membersOf(store.profile(), party.doc(), s.slug).map((h) => h.name).join(', ')})`).join('; '))}. ` : '';
  };

  function homePoints() {
    const c = store.choices();
    const home = states.find((s) => s.st === c.home);
    if (home && home.hasPoints) {
      const boxes = boxesFor(home, c, c.species, speciesMatches, today);
      return `${boxes.length ? `<p class="small">${esc(home.name)}: ${getYours(home.slug)}</p>${boxesHtml(home, boxes)}` : `<p class="small">${esc(home.name)} keeps no points for these animals.</p>`}<p class="small">Points in other states? Add them on <a href="/points/">My Points</a>.</p>`;
    }
    if (home) return `<p class="small">${esc(home.name)} has no points. Points in other states? Add them on <a href="/points/">My Points</a>.</p>`;
    return `<p class="small">${c.home ? 'Have points in a western state?' : 'Choose your home state first. You can also add points for any state on'} ${c.home ? 'Add them on ' : ''}<a href="/points/">My Points</a>. No points is fine too.</p>`;
  }

  function drawSetup() {
    const c = store.choices();
    if (!editing) {
      const list = follow();
      const home = (US_STATES.find(([k]) => k === c.home) || [])[1];
      const names = states.filter((s) => list.includes(s.slug)).map((s) => s.name);
      setup.innerHTML = `<div class="dash-you"><p>${people().length > 1 ? `<strong>${esc(me1().name)}</strong>, ` : ''}<strong>${esc(home)} resident</strong> hunting ${esc(c.species.map((s) => animal(s).toLowerCase()).join(', '))} in ${names.length === states.length ? `all ${states.length} states` : esc(names.join(', '))}</p>
        <button type="button" class="btn btn-sm hp-btn-quiet" data-edit>Change</button></div>
        <p class="small">${people().length > 1 ? `${partyWords()}<a href="/points/#people">People and parties</a>. <a href="/party-plan/">Our 20-year plan</a>` : '<a href="/points/#people">Add the people you hunt with</a>'}</p>
        ${problem ? `<p class="callout">${esc(problem)} Showing what is saved in this browser.</p>` : me ? '' : `<p class="small">Saved in this browser only. <a href="${esc(signInHref())}">Sign in</a> to see it on every device.</p>`}`;
      return;
    }
    const list = follow();
    setup.innerHTML = `<div class="dash-card dash-setup"><h2>${first ? 'Set up your dashboard' : 'Change your dashboard'}</h2>
      <ol class="dash-steps">
        <li><h3>Where do you live?</h3>${homeSelect(c.home)}</li>
        <li><h3>What do you hunt?</h3>${animalChips(c.species)}</li>
        <li><h3>Your points <span class="small">(if you have any)</span></h3><div data-home-points>${homePoints()}</div></li>
      </ol>
      <details class="dash-more"${first ? '' : ' open'}><summary>States to follow</summary><div class="hp-checks dash-chips" role="group" aria-label="States to follow">${states.map((s) => `<label class="hp-check"><input type="checkbox" value="${esc(s.slug)}" data-follow${list.includes(s.slug) ? ' checked' : ''}> ${esc(s.name)}</label>`).join('')}</div></details>
      <div class="hp-row"><button type="button" class="btn btn-accent" data-done>Show my dashboard</button><span class="small" role="status" data-note></span></div></div>`;
  }

  setup.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-home]')) store.change({ home: t.value }, note);
    else if (t.matches('[data-animal]')) store.change({ species: [...setup.querySelectorAll('[data-animal]:checked')].map((x) => x.value) }, note);
    else if (t.matches('[data-follow]')) { saveStates([...setup.querySelectorAll('[data-follow]:checked')].map((x) => x.value)); return; } else return;
    setup.querySelector('[data-home-points]').innerHTML = homePoints();
    if (readJson(LOCAL_STATES) === null) { const list = follow(); setup.querySelectorAll('[data-follow]').forEach((x) => { x.checked = list.includes(x.value); }); }
  });
  wireBoxes(setup, (point) => store.change({ point }, note));
  setup.addEventListener('click', (e) => {
    if (e.target.closest('[data-edit]')) { editing = true; drawSetup(); setup.querySelector('[data-home]').focus(); }
    if (e.target.closest('[data-done]')) {
      const c = store.choices();
      const el = setup.querySelector('[data-note]');
      if (!isSetUp(c)) { el.textContent = c.home ? 'Pick at least one animal.' : 'Choose your home state.'; el.classList.add('is-bad'); setup.querySelector(c.home ? '[data-animal]' : '[data-home]').focus(); return; }
      editing = false;
      drawAll();
      setup.querySelector('[data-edit]').focus();
    }
  });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-reload]')) location.reload(); });

  /* ------------------------------------------------------------- cards -- */

  function drawDates() {
    const box = body('dash-dates');
    if (!dates) { box.innerHTML = retry('Deadlines'); return; }
    const c = store.choices();
    const { rows, waiting, lastDates } = deadlineRows(dates, states, c, follow(), today);
    const later = waiting ? `<p class="small">${waiting} more drawing${waiting === 1 ? ' has' : 's have'} no new date yet. The agencies post them later. </p>${lastDates.length ? `<ul class="dash-dates">${lastDates.slice(0, 4).map((r) => `<li><div class="dash-when">${whenHTML(r, today)}</div><div><strong>${esc(r.state)}</strong> <span>${esc(r.name)}</span> <span class="small">${esc(r.species.map(animal).join(', '))}</span></div><a class="btn btn-sm hp-btn-quiet" href="/${esc(r.slug)}/draws/" aria-label="Details: ${esc(r.state)} ${esc(r.name)}">Details</a></li>`).join('')}</ul>` : ''}` : '';
    if (!rows.length) { box.innerHTML = `<p>No upcoming deadline is posted for these animals and states.</p>${later}`; return; }
    box.innerHTML = `<ul class="dash-dates">${rows.slice(0, 6).map((r) => `<li><div class="dash-when">${r.line ? '<strong>Every year</strong>' : whenHTML(r, today)}</div><div><strong>${esc(r.state)}</strong> <span>${esc(r.name)}</span>
      <span class="small">${r.line ? esc(r.text) : `${esc(r.species.map(animal).join(', '))}${r.clock ? ` · ${esc(r.clock)}` : ''}`}</span></div>${r.line ? '' : `<a class="btn btn-sm hp-btn-quiet" href="/${esc(r.slug)}/draws/" aria-label="Details: ${esc(r.state)} ${esc(r.name)}">Details</a>`}</li>`).join('')}</ul>
      ${rows.length > 6 ? `<p class="small"><a href="/deadlines/">${rows.length - 6} more upcoming</a></p>` : ''}${later}`;
  }

  function drawPoints() {
    const box = body('dash-points');
    const held = pointsHeld(states, store.choices());
    box.innerHTML = held.length
      ? `<dl class="dash-pts">${held.map((s) => `<div><dt><a href="/points/#${esc(s.slug)}">${esc(s.name)}</a></dt><dd>${s.items.map((i) => `<span>${esc(words(i.label))} <b>${esc(i.value)}</b></span>`).join('')}</dd></div>`).join('')}</dl>`
      : '<p>No points entered yet.</p><p><a class="btn btn-sm hp-btn-quiet" href="/points/">Add my points</a></p>';
  }

  /** The agency's number for a saved hunt, else its name: { slug: file } from the public lists, loaded after the first draw. */
  const lists = {};
  const numberOf = (h) => { const x = lists[h.slug] && lists[h.slug].hunts[h.code.toLowerCase()]; return !x ? h.code : x[1] === 2 ? x[2] : `${x[0]}${x[2] && x[2] !== x[0] ? ` ${x[2]}` : ''}`; };
  function nameHunts(list) {
    const need = [...new Set(list.map((h) => h.slug))].filter((s) => !(s in lists));
    if (!need.length) return;
    for (const s of need) lists[s] = null;
    Promise.all(need.map(async (s) => { lists[s] = await publicFile(`/data/compare/${s}.json`); })).then(() => { drawSaved(); drawPlans(); });
  }
  const huntLi = (h, extra = '') => `<li><a href="${esc(h.href)}"><b>${esc(numberOf(h))}</b></a> <span class="small">${esc(h.state)}${extra}</span></li>`;
  function drawSaved() {
    const box = body('dash-saved');
    if (saved === null) { box.innerHTML = '<p class="small">Loading…</p>'; return; }
    if (saved.error) { box.innerHTML = retry('Saved hunts'); return; }
    const local = ((store.profile() || {}).saved_hunts || []).map((s) => savedHunt(s && s.record_id, states)).filter(Boolean);
    const forMe = (h) => isFor(party.doc().hunts[h.id], me1().id);
    // Saved hunts (account and this browser) first, then the planner's own list; a hunt on both shows once.
    const list = [...saved.list.filter(forMe), ...local].filter((h, i, all) => all.findIndex((x) => x.slug === h.slug && x.code.toLowerCase() === h.code.toLowerCase()) === i);
    if (list.length) { nameHunts(list.slice(0, 6)); box.innerHTML = `<ul class="dash-list">${list.slice(0, 6).map((h) => huntLi(h, h.note ? `: ${esc(h.note.slice(0, 60))}` : '')).join('')}</ul>${me ? `<p class="small"><a href="/account/#saved">${list.length > 6 ? `All ${list.length} saved hunts` : 'Notes and dates in your account'}</a></p>` : `${list.length > 6 ? `<p class="small">And ${list.length - 6} more in your <a href="/budget/">budget</a>.</p>` : ''}${localNote()}`}`; return; }
    box.innerHTML = '<p>No saved hunts yet. Open a hunt and press Save. You don’t need an account.</p>';
  }

  /** The preferred units of /points/, for the person shown. */
  async function drawUnits() {
    const mine = states.map((s) => ({ s, units: ((party.doc().states[s.slug] || {}).units || []).filter((u) => isFor(u.who, me1().id)) })).filter((x) => x.units.length);
    const box = $('dash-saved').querySelector('[data-units]');
    if (!mine.length) { box.innerHTML = ''; return; }
    const names = await Promise.all(mine.map((x) => publicFile(`/data/maps/view/${x.s.slug}/names.json`)));
    const label = (i, u) => { const l = names[i] && names[i].layers.find((x) => x.key === u.layer); const n = l && l.units.find(([id]) => id === u.unit); return n ? n[1] : `Unit ${u.unit}`; };
    box.innerHTML = `<h3>Preferred units</h3><ul class="dash-list">${mine.map((x, i) => `<li><a href="/points/#${esc(x.s.slug)}"><b>${esc(x.s.name)}</b></a> <span class="small">${x.units.map((u) => `<a href="/${esc(x.s.slug)}/map/" data-unit-map="${esc(x.s.slug)}" data-layer="${esc(u.layer)}" data-unit="${esc(u.unit)}">${esc(label(i, u))}</a>`).join(', ')}</span></li>`).join('')}</ul>`;
  }

  /** "elk in Colorado and Utah" once /plan/ has states and animals, else ''. */
  const planReady = () => {
    const slugs = (readJson(LOCAL_SETTINGS) || {}).states;
    const names = states.filter((s) => Array.isArray(slugs) && slugs.includes(s.slug) && s.slug !== 'oregon').map((s) => s.name);
    const sp = store.choices().species.map((x) => animal(x).toLowerCase());
    return names.length && sp.length ? `${sp.join(', ')} in ${names.length > 3 ? `${names.length} states` : names.join(', ')}` : '';
  };
  function drawPlans() {
    const box = body('dash-plan');
    if (me && plans === null) { box.innerHTML = '<p class="small">Loading…</p>'; return; }
    const lines = plans && plans.list ? planLines(plans.list, Number(today.slice(0, 4))) : [];
    if (lines.length) {
      box.innerHTML = `${lines.slice(0, 4).map((p) => `<p class="dash-plan-h"><strong>${esc(p.hunter)}</strong> <span class="small">${esc(p.plan)}${p.year ? `, ${esc(p.year)}` : ''}</span></p>${p.apps.length ? `<ul class="dash-list">${p.apps.slice(0, 4).map((a) => { const h = savedHunt(a.id, states); return h ? huntLi({ ...h, code: a.code || h.code }, a.name ? ` · ${esc(a.name)}` : '') : ''; }).join('')}</ul>` : '<p class="small">No drawing planned for this year.</p>'}`).join('')}<p class="small"><a href="/five-year-plan/">Open the Five-Year Plan</a></p>`;
      return;
    }
    const localPlan = !me && readJson('hp_local_plan');
    box.innerHTML = `${plans && plans.error ? '<p>Your saved plans could not be loaded.</p>' : localPlan ? '<p>You have Five-Year Plan settings saved in this browser. <a href="/five-year-plan/">Open them</a>.</p>' : planReady() ? `<p>Your planner is set up for ${esc(planReady())}.</p>` : '<p>No saved plan yet.</p>'}<p class="small">The planner already knows your home state, animals and points.</p><p><a class="btn btn-sm hp-btn-quiet" href="/plan/">${planReady() ? 'Open my planner' : 'Plan my applications'}</a></p>`;
  }

  function drawLook() {
    const c = store.choices();
    const box = body('dash-look');
    const rows = lookRows(facts.look || {}, states, c, follow());
    $('dash-look').querySelector('[data-look-all]').href = `/hunts/?${new URLSearchParams({ states: follow().join(','), species: c.species[0] || '' })}`;
    if (!rows.length) { box.innerHTML = '<p>No drawing with a printed tag count matches your animals and states.</p>'; return; }
    box.innerHTML = `<p class="small">Tag counts are the agencies’ own. More tags does not mean better odds: more people may apply. Youth-only and other limited hunts are left out.</p>
      <div class="dash-look">${rows.map((r) => `<div><h3>${esc(r.state)} ${esc(animal(r.species).toLowerCase())} <span class="small">open to ${r.res === 'R' ? 'residents' : 'nonresidents'}</span></h3><ol>${r.hunts.map((h) => `<li><a href="/${esc(r.slug)}/hunts/${encodeURIComponent(h.code)}/"><b>${esc(h.id)}</b>${h.name && h.name !== h.id ? ` ${esc(h.name)}` : ''}</a>
        <span class="small">${h.tags.toLocaleString('en-US')} tags, ${esc(h.year)}${h.units ? ` · unit${h.units.length === 1 ? '' : 's'} ${esc(h.units.slice(0, 6).join(', '))}${h.units.length > 6 ? ` and ${h.units.length - 6} more` : ''}` : ''}${h.weapon ? ` · ${esc(titleCase(h.weapon).toLowerCase())}` : ''}${h.close && h.close < today ? ` · ${esc(h.year)} season is over` : h.open ? ` · ${esc(shortDate(h.open))} to ${esc(shortDate(h.close))}` : h.when ? ` · ${esc(h.when)}` : ''}</span></li>`).join('')}</ol></div>`).join('')}</div>`;
  }

  function drawAll() {
    drawSetup();
    const ready = !editing;
    for (const id of ['dash-dates', 'dash-points', 'dash-saved', 'dash-plan', 'dash-look']) $(id).hidden = !ready;
    if (!ready) { $('dash-budget').hidden = true; return; }
    drawDates(); drawPoints(); drawSaved(); drawUnits(); drawPlans(); drawLook();
    document.dispatchEvent(new CustomEvent('dash:ready', { detail: { choices: store.choices(), states: follow() } })); // for the budget slot
  }

  const fromIds = (ids) => ids.map((id) => { const h = savedHunt(id, states); return h && { ...h, id }; }).filter(Boolean);
  if (!me) {
    saved = { list: fromIds(localSaved()) };
    addEventListener('storage', (e) => { if (e.key === 'hp.saved') { saved = { list: fromIds(localSaved()) }; if (!editing) { drawSaved(); window.dispatchEvent(new CustomEvent(SAVED_EVENT)); } } });
  }
  initDashBudget($('dash-budget'), states, opened);
  // Hunts saved in this browser before signing in: offered once, above the list.
  const offer = (mine) => {
    const box = document.createElement('div');
    $('dash-saved').querySelector('.dash-head').after(box);
    importOffer(box, mine, () => window.dispatchEvent(new CustomEvent(SAVED_EVENT)));
  };
  drawAll();
  if (me) {
    const [s, p] = await Promise.all([api('/api/saved-hunts'), api('/api/plans')]);
    saved = s.ok ? { list: listFrom(s.data, 'savedHunts').map((x) => { const h = savedHunt(x.huntId, states); return h && { ...h, id: x.huntId, note: x.note || '' }; }).filter(Boolean) } : { error: s.error };
    if (s.ok) { const mine = await loadSaved(); saved.list.push(...fromIds(mine.local)); offer(mine); }
    plans = p.ok ? { list: listFrom(p.data, 'plans') } : { error: p.error };
    if (!editing) { drawSaved(); drawPlans(); }
  }
}
if (setup) init();
