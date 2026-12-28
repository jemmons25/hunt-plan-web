// /points/: everyone the visitor plans for, their points in every state's own system, and what they keep for each state
// (state-keeps.js). Points are saved to the planner's profile; the rest is people.js's record.
import { esc, setStatus, signInHref } from './lib.js';
import { loadSaved } from './hunt-saves.js';
import { MAX_HUNTERS } from './western-plan-lib.js';
import { balanceBoxes, boxesFor } from './my-hunter.js';
import { LICENSE_POINTS } from './point-types.js';
import { animalChips, boxesHtml, homeSelect, loadFacts, openStore, savedWords, speciesMatches, todayIso, wireBoxes } from './my-hunter-ui.js';
import { activeHunter, activeIndex, peopleOf, withoutPerson } from './people.js';
import { drawPersonBar, loadPartyRules, openParty, setPerson } from './people-ui.js';
import { stateKeeps } from './state-keeps.js';

const root = document.getElementById('points');
const status = document.getElementById('pts-status');

async function init() {
  setStatus(status, 'Loading your points…');
  const [facts, { store, me, problem }, party, saved, rules] = await Promise.all([loadFacts('/data/w/dash.json'), openStore(), openParty({ ask: true }), loadSaved(), loadPartyRules()]);
  if (!facts) { setStatus(status, 'The point boxes could not be loaded. Check your connection and reload the page.', 'error'); return; }
  const today = todayIso();
  const form = document.getElementById('pts-form');
  const say = (r) => setStatus(status, savedWords(r, store.signedIn()), r.ok ? 'success' : 'error');
  let asking = ''; // '' | 'add' | 'remove'

  /* ----------------------------------------------------------- people -- */

  // Nobody is written to the profile until something is entered, so before that the page shows one unnamed person.
  const people = () => { const l = peopleOf(store.profile()); return l.length ? l : [{ id: '', name: 'Me', home: '' }]; };
  const active = () => (activeHunter(store.profile()) || { id: '' }).id;

  function drawForm() {
    const c = store.choices();
    const all = people();
    const now = all[activeIndex(store.profile())] || all[0];
    form.innerHTML = `<div class="who-tabs"><div class="keep-who" role="group" aria-label="Show"><span class="dash-label">People</span>${all.map((p) => `<button type="button" class="keep-chip" data-show="${esc(p.id)}" aria-pressed="${p.id === now.id}">${esc(p.name)}</button>`).join('')}</div>
        ${asking === 'add' || all.length >= MAX_HUNTERS ? '' : '<button type="button" class="btn btn-sm hp-btn-quiet" data-ask="add">Add a person</button>'}</div>
      ${asking === 'add' ? `<div class="who-new"><label>Name<input type="text" data-new-name maxlength="60" autocomplete="off"></label>${homeSelect('').replace('data-home', 'data-new-home')}<div class="hp-row"><button type="button" class="btn btn-sm btn-accent" data-add>Add</button><button type="button" class="btn btn-sm hp-btn-quiet" data-ask="">Cancel</button></div><p class="pts-bad" role="alert" hidden></p></div>` : ''}
      <div class="pts-who"><div class="who-me"><label>Name<input type="text" data-name maxlength="60" autocomplete="off" value="${esc(now.name)}"></label>${homeSelect(c.home)}</div><div><p class="dash-label">Animals you hunt <span class="small">(pick none to see every box)</span></p>${animalChips(c.species)}</div></div>
      ${all.length > 1 ? `<p class="small">${esc(now.name)}’s points, home state and hunts are shown on every page. Switch people here or at the top of any page.</p>
      ${asking === 'remove' ? `<div class="callout"><p>Remove ${esc(now.name)} and their points? Hunts and units kept only for ${esc(now.name)} stay, for everyone.</p><p class="hp-row"><button type="button" class="btn btn-sm btn-accent" data-remove-person>Remove ${esc(now.name)}</button><button type="button" class="btn btn-sm hp-btn-quiet" data-ask="">Keep</button></p></div>` : `<p><button type="button" class="hp-link-btn" data-ask="remove">Remove ${esc(now.name)}</button></p>`}` : ''}
      ${me ? '' : `<p class="small">Saved in this browser only. <a href="${esc(signInHref())}">Sign in</a> to keep this on every device.</p>`}
      <p class="small">Leave a box empty if you don’t know it. Empty means “not entered”, not zero.</p>`;
  }
  const ask = (what) => { asking = what; drawForm(); const el = form.querySelector(what === 'add' ? '[data-new-name]' : what === 'remove' ? '[data-remove-person]' : '[data-show][aria-pressed="true"]'); if (el) el.focus(); };

  function balances(s, c) {
    const list = balanceBoxes(s, c, c.species, speciesMatches);
    if (!list.length) return '';
    const held = list.filter((b) => b.value !== null).length;
    return `<details class="dash-more"${held ? ' open' : ''}><summary>Different points in each category? (${list.length})</summary>
      <p class="small">${esc(s.agency)} keeps separate points for these. Fill in only the ones that differ from the boxes above. The Hunt Explorer uses them; the planner uses the boxes above.</p>${boxesHtml(s, list, 'c')}</details>`;
  }

  const keeps = [];
  function drawPoints() {
    const c = store.choices();
    for (const card of root.querySelectorAll('[data-slug]')) {
      const slot = card.querySelector('[data-boxes]');
      const s = facts.states.find((x) => x.slug === card.dataset.slug);
      if (!slot || !s) continue;
      const boxes = boxesFor(s, c, c.species, speciesMatches, today);
      const help = (LICENSE_POINTS[s.st] || {}).help;
      slot.innerHTML = boxes.length ? (help ? `<p class="small">${esc(help)}</p>` : '') + boxesHtml(s, boxes) + balances(s, c)
        : `<p class="small">${boxesFor(s, c, [], speciesMatches, today).length ? 'No points for the animals you picked.' : `${esc(s.name)} has no points for you as a ${c.home === s.st ? 'resident' : 'nonresident'}.`}</p>`;
    }
  }
  const drawKeeps = () => keeps.forEach((k) => k.draw());
  const bar = () => { const h = document.querySelector('.site-header'); if (h) drawPersonBar(h, store.profile()); };
  const drawAll = () => { drawForm(); drawPoints(); drawKeeps(); bar(); };

  form.hidden = false;
  form.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-name]')) {
      const name = t.value.trim().slice(0, 60);
      if (!name) { t.value = people()[activeIndex(store.profile())].name; return; }
      if (store.change({ name }, say)) { drawForm(); drawKeeps(); bar(); }
    } else if (t.matches('[data-home], [data-animal]')) {
      const species = [...form.querySelectorAll('[data-animal]:checked')].map((x) => x.value);
      if (store.change({ home: form.querySelector('[data-home]').value, species }, say)) { drawPoints(); drawKeeps(); }
    }
  });
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-new-name]')) { e.preventDefault(); form.querySelector('[data-add]').click(); } });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ask !== undefined) ask(b.dataset.ask);
    else if (b.dataset.show) { setPerson(b.dataset.show); asking = ''; drawAll(); form.querySelector('[data-show][aria-pressed="true"]').focus(); }
    else if (b.matches('[data-add]')) {
      const name = form.querySelector('[data-new-name]').value.trim().slice(0, 60);
      const bad = form.querySelector('.who-new .pts-bad');
      const wrong = !name ? 'Type a name.' : people().some((p) => p.name.toLowerCase() === name.toLowerCase()) ? 'Someone here already has that name.' : '';
      bad.hidden = !wrong; bad.textContent = wrong;
      if (wrong) { form.querySelector('[data-new-name]').focus(); return; }
      const id = `h-${crypto.getRandomValues(new Uint32Array(2)).join('')}`;
      // The people entered so far stay as they are; the page moves to the new one so their points can be typed in.
      if (!store.change({ add: { id, name, home_state: form.querySelector('[data-new-home]').value || null } }, say)) return;
      setPerson(id);
      asking = '';
      drawAll();
      form.querySelector('[data-show][aria-pressed="true"]').focus();
    } else if (b.matches('[data-remove-person]')) {
      const id = active();
      if (!store.change({ remove: id }, say)) return;
      party.change((doc) => withoutPerson(doc, id), say);
      setPerson(people()[0].id);
      asking = '';
      drawAll();
      form.querySelector('[data-show][aria-pressed="true"]').focus();
    }
  });
  wireBoxes(root, (point) => { if (store.change({ point }, say)) drawKeeps(); });

  drawForm();
  drawPoints();
  for (const card of root.querySelectorAll('[data-slug]')) {
    const s = facts.states.find((x) => x.slug === card.dataset.slug);
    if (s) keeps.push(Object.assign(stateKeeps(card.querySelector('[data-keep]'), { facts: s, states: facts.states, store, party, saved, rules, say, today, active, addPerson: () => { ask('add'); form.scrollIntoView({ block: 'start' }); } }), { slug: s.slug }));
  }
  bar();
  setStatus(status, '');
  const trouble = problem || party.problem;
  if (trouble) setStatus(status, `${trouble} Your entries will be kept in this browser for now.`, 'error');
  else if (store.status() === 'newer') setStatus(status, 'Your saved profile was made by a newer version of HuntPlan. Reload the page to update.', 'error');
  if (location.hash) {
    const el = document.getElementById(location.hash.slice(1));
    if (el && root.contains(el)) { const k = keeps.find((x) => x.slug === el.id); if (k) k.open(); el.scrollIntoView(); }
  }
}
if (root) init();
