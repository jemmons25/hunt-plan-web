// /points/: everyone the visitor plans for, their points in every state's own system, and what they keep for each state
// (state-keeps.js). Points are saved to the planner's profile; the rest is people.js's record.
import { esc, setStatus, signInHref, toast } from './lib.js';
import { loadSaved } from './hunt-saves.js';
import { MAX_HUNTERS } from './western-plan-lib.js';
import { boxesFor } from './my-hunter.js';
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
  // The status line can be far above the box that was changed, so it is said over the page too.
  const say = (r) => { const words = savedWords(r, store.signedIn()); setStatus(status, words, r.ok ? 'success' : 'error'); toast(r.ok ? 'Saved' : words, r.ok ? 'success' : 'error'); };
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
      ${all.length > 1 ? '<p><b>Hunting together?</b> Make one 20-year plan for all of you. <a href="/party-plan/">Make our party plan</a></p>' : ''}
      ${me ? '' : `<p class="small">Saved in this browser only. <a href="${esc(signInHref())}">Sign in</a> to keep this on every device.</p>`}
      <p class="small">Leave a box empty if you don’t know it. Empty means “not entered”. No points yet? Type 0. Then <a href="/draw-odds/">see what drew at your points</a>.</p>`;
  }
  const ask = (what) => { asking = what; drawForm(); const el = form.querySelector(what === 'add' ? '[data-new-name]' : what === 'remove' ? '[data-remove-person]' : '[data-show][aria-pressed="true"]'); if (el) el.focus(); };

  const keeps = [];
  function drawPoints() {
    const c = store.choices();
    for (const card of root.querySelectorAll('[data-slug]')) {
      const slot = card.querySelector('[data-boxes]');
      const s = facts.states.find((x) => x.slug === card.dataset.slug);
      if (!slot || !s) continue;
      const boxes = boxesFor(s, c, c.species, speciesMatches, today);
      const help = (LICENSE_POINTS[s.st] || {}).help;
      slot.innerHTML = boxes.length ? (help ? `<p class="small">${esc(help)}</p>` : '') + boxesHtml(s, boxes)
        : `<p class="small">${boxesFor(s, c, [], speciesMatches, today).length ? 'No points for the animals you picked.' : `${esc(s.name)} has no points for you as a ${c.home === s.st ? 'resident' : 'nonresident'}.`}</p>`;
    }
  }
  // One state at a time: a card opens by itself when it holds something of this person's or is their home state.
  // One the visitor opened or closed stays that way until they show someone else.
  const cards = [...root.querySelectorAll('[data-slug]')].map((el) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm btn-ghost btn-ghost-dark pts-toggle';
    btn.setAttribute('aria-controls', `pts-${el.dataset.slug}`);
    el.querySelector('.pts-head').append(btn);
    const card = { el, btn, body: el.querySelector('.pts-body'), name: el.querySelector('h2').textContent, chosen: null };
    btn.addEventListener('click', () => { card.chosen = card.body.hidden; fold(card, card.chosen); });
    return card;
  });
  const all = document.getElementById('pts-all');
  function fold(card, open) {
    card.body.hidden = !open;
    card.btn.setAttribute('aria-expanded', String(open));
    card.btn.innerHTML = `${open ? 'Close' : 'Open'}<span class="visually-hidden"> ${esc(card.name)}</span>`;
    all.textContent = cards.every((x) => !x.body.hidden) ? 'Close every state' : 'Open every state';
  }
  function drawFolds() {
    const { home } = store.choices();
    for (const card of cards) {
      const s = facts.states.find((x) => x.slug === card.el.dataset.slug);
      const holds = [...card.el.querySelectorAll('[data-boxes] input')].some((x) => x.value !== '') || !!card.el.querySelector('[data-sum]')?.textContent.trim();
      fold(card, card.chosen ?? (holds || !!(home && s && s.st === home)));
    }
  }
  all.addEventListener('click', () => {
    const open = cards.some((x) => x.body.hidden);
    for (const card of cards) { card.chosen = open; fold(card, open); }
  });
  const openCard = (slug) => { const card = cards.find((x) => x.el.id === slug); if (card) { card.chosen = true; fold(card, true); } };

  const drawKeeps = () => keeps.forEach((k) => k.draw());
  const bar = () => { const h = document.querySelector('.site-header'); if (h) drawPersonBar(h, store.profile()); };
  const drawAll = () => { cards.forEach((x) => { x.chosen = null; }); drawForm(); drawPoints(); drawKeeps(); drawFolds(); bar(); };

  form.hidden = false;
  form.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-name]')) {
      const name = t.value.trim().slice(0, 60);
      if (!name) { t.value = people()[activeIndex(store.profile())].name; return; }
      if (store.change({ name }, say)) { drawForm(); drawKeeps(); bar(); }
    } else if (t.matches('[data-home], [data-animal]')) {
      const species = [...form.querySelectorAll('[data-animal]:checked')].map((x) => x.value);
      if (store.change({ home: form.querySelector('[data-home]').value, species }, say)) { drawPoints(); drawKeeps(); drawFolds(); }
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
  drawFolds();
  document.getElementById('pts-open').hidden = false;
  const toHash = () => {
    if (!location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    if (el && root.contains(el)) { openCard(el.id); const k = keeps.find((x) => x.slug === el.id); if (k) k.open(); el.scrollIntoView(); }
  };
  toHash();
  addEventListener('hashchange', toHash);
}
if (root) init();
