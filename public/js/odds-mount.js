// Puts the draw charts (odds-panel.js) into a hunt page's Pro panel and joins them to the page: the residency switch
// of the cost card, the points kept in My Points, and the year rows of the tables below the charts.
import { esc } from './lib.js';
import { residencyHere, RESIDENCY } from './hunt-top.js';
import { LOCAL_PROFILE } from './western-plan-lib.js';
import { speciesGroup } from './finder-core.js';
import { heldPoints } from './odds-model.js';
import { mountOdds } from './odds-panel.js';

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const json = (k) => { try { return JSON.parse(read(k)); } catch { return null; } };

/** { points, pointsFrom } for this state and animal: My Points, else the one number set for every state. */
function savedPoints(profile, st, species, license) {
  const group = speciesGroup(species);
  const own = heldPoints(profile, st, (s) => s === species || speciesGroup(s) === group, license);
  if (own !== null) return { points: own, pointsFrom: 'From <a href="/points/">My Points</a>' };
  const all = json('hp_finder_points');
  if (all && /^\d{1,2}(\.\d{1,3})?$/.test(String(all.pts))) return { points: Number(all.pts), pointsFrom: 'From the Hunt Explorer, for every state' };
  return { points: null, pointsFrom: '' };
}

/** The charts' place in the panel, above the full record, which folds away when there are charts. */
export function panelBody(hasCharts, full, warnings = '') {
  if (!hasCharts || !full) return warnings + full;
  return `${warnings}<section class="paid-block ox" data-odds aria-label="Draw odds charts"></section><details class="ox-all"><summary>Every figure and agency line</summary>${full}</details>`;
}

export function mountCharts(el, model, { harvest = null, species = model.species } = {}) {
  const root = el.querySelector ? el.querySelector('[data-odds]') : null;
  if (!root) return null;
  const profile = json(LOCAL_PROFILE);
  const actions = (document.querySelector('.hunt-actions[data-st]') || { dataset: {} }).dataset;
  const st = actions.st || model.st;
  const card = document.querySelector('.cost-card');
  const panel = mountOdds(root, model, {
    res: residencyHere(st, profile, read(RESIDENCY)) || 'R',
    ...savedPoints(profile, st, species, actions.license), harvest,
    onRes(res) {
      const b = card && card.querySelector(`[data-res="${esc(res)}"]`);
      if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
    },
    onYear(year) { el.querySelectorAll('tr[data-yr]').forEach((r) => r.classList.toggle('is-target', r.dataset.yr === String(year))); },
  });
  if (card) card.addEventListener('click', (e) => { const b = e.target.closest('[data-res]'); if (b) panel.setRes(b.dataset.res); });
  return panel;
}
