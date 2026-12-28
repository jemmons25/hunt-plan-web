// /points/: the hunter's points in every state's own system (src/dashboard-pages.mjs). Saved to the planner's profile.
import { esc, setStatus, signInHref } from './lib.js';
import { balanceBoxes, boxesFor } from './my-hunter.js';
import { LICENSE_POINTS } from './point-types.js';
import { animalChips, boxesHtml, homeSelect, loadFacts, openStore, savedWords, speciesMatches, todayIso, wireBoxes } from './my-hunter-ui.js';

const root = document.getElementById('points');
const status = document.getElementById('pts-status');

async function init() {
  setStatus(status, 'Loading your points…');
  const [facts, { store, me, problem }] = await Promise.all([loadFacts('/data/w/dash.json'), openStore()]);
  if (!facts) { setStatus(status, 'The point boxes could not be loaded. Check your connection and reload the page.', 'error'); return; }
  const today = todayIso();
  const form = document.getElementById('pts-form');
  const say = (r) => setStatus(status, savedWords(r, store.signedIn()), r.ok ? 'success' : 'error');

  form.hidden = false;
  form.innerHTML = `<div class="pts-who">${homeSelect(store.choices().home)}<div><p class="dash-label">Animals you hunt <span class="small">(pick none to see every box)</span></p>${animalChips(store.choices().species)}</div></div>
    ${me ? '' : `<p class="small">Saved in this browser only. <a href="${esc(signInHref())}">Sign in</a> to keep your points on every device.</p>`}
    <p class="small">Leave a box empty if you don’t know it. Empty means “not entered”, not zero.</p>`;

  function balances(s, c) {
    const list = balanceBoxes(s, c, c.species, speciesMatches);
    if (!list.length) return '';
    const held = list.filter((b) => b.value !== null).length;
    return `<details class="dash-more"${held ? ' open' : ''}><summary>Different points in each category? (${list.length})</summary>
      <p class="small">${esc(s.agency)} keeps separate points for these. Fill in only the ones that differ from the boxes above. The Hunt Explorer uses them; the planner uses the boxes above.</p>${boxesHtml(s, list, 'c')}</details>`;
  }

  function draw() {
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
  form.addEventListener('change', () => {
    const species = [...form.querySelectorAll('[data-animal]:checked')].map((x) => x.value);
    if (store.change({ home: form.querySelector('[data-home]').value, species }, say)) draw();
  });
  wireBoxes(root, (point) => store.change({ point }, say));
  draw();
  setStatus(status, '');
  if (problem) setStatus(status, `${problem} Your entries will be kept in this browser for now.`, 'error');
  else if (store.status() === 'newer') setStatus(status, 'Your saved profile was made by a newer version of HuntPlan. Reload the page to update.', 'error');
  if (location.hash) { const el = document.getElementById(location.hash.slice(1)); if (el && root.contains(el)) el.scrollIntoView(); }
}
if (root) init();
