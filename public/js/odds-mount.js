// Puts the draw charts (odds-panel.js) into a hunt page's Pro panel and joins them to the page: the residency switch
// of the cost card, the points kept in My Points, and the year rows of the tables below the charts.
import { esc } from './lib.js';
import { allPointsKey } from './finder-hunter.js';
import { residencyHere, RESIDENCY } from './hunt-top.js';
import { LOCAL_PROFILE } from './western-plan-lib.js';
import { speciesGroup } from './finder-core.js';
import { heldPoints } from './odds-model.js';
import { mountOdds } from './odds-panel.js';
import { activeHunter, partyResult, residencyOf } from './people.js';
import { licenseSet } from './point-types.js';
import { activeParty, partyNote } from './people-ui.js';

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const json = (k) => { try { return JSON.parse(read(k)); } catch { return null; } };

/** { points, pointsFrom } for this state and animal: My Points, else the one number set for every state. */
function savedPoints(profile, st, species, license) {
  const group = speciesGroup(species);
  const own = heldPoints(profile, st, (s) => s === species || speciesGroup(s) === group, license);
  if (own !== null) return { points: own, pointsFrom: 'From <a href="/points/">My Points</a>' };
  const all = json(allPointsKey(profile));
  if (all && /^\d{1,2}(\.\d{1,3})?$/.test(String(all.pts))) return { points: Number(all.pts), pointsFrom: 'From the Hunt Explorer, for every state' };
  return { points: null, pointsFrom: '' };
}

/**
 * What the party's rules say about this hunt: { words, points }, or null when the state's party rules are off. An animal
 * with two kinds of points here (Utah's bonus and preference) has a party figure only when both give the same one.
 */
export function partyHere(party, st, { species, name = '', tags = null, license = null }) {
  const in_ = party && party.states[st];
  if (!in_) return null;
  const { state, members } = in_;
  const res = members.map((h) => residencyOf(h, st));
  const mine = state.systems.filter((s) => s.kind !== 'none' && (!s.species.length || s.species.some((x) => party.E.speciesMatches(x, species))) && (s.res === 'both' || res.includes(s.res === 'resident' ? 'R' : 'NR')));
  const own = (s) => { const x = license && licenseSet(st, s.system_id); return x && x.types.some((t) => t.key === license) ? [x.id, license] : [s.system_id, species]; };
  const ask = (s) => partyResult(state, members, { system: s && s.system_id, species, tags, words: `${species} ${name}`, refs: s ? [own(s), [s.system_id, null]] : [] }, party.E);
  const all = mine.length ? mine.map(ask) : [ask(null)];
  const [first] = all;
  if (all.some((r) => r.ok !== first.ok || r.points !== first.points)) return { words: 'This animal has more than one kind of points here, so the party’s points can’t be told from this page.', points: null };
  return { words: partyWords(first), points: first.ok ? first.points : null };
}

const partyWords = (r) => (!r.ok ? r.reason : r.points === null ? 'This drawing takes your party.' : `Your party applies with ${r.points} ${r.points === 1 ? 'point' : 'points'}.${r.note ? ` ${r.note}` : ''}`);
/** The same from the hunt's own row in the state's list, which names its point system: what the Hunt Explorer says. */
async function partyByRow(party, st, slug, code, home) {
  const [{ loadWesternIndex }, { fromWesternRow }, { partyFor, residencyIn }] = await Promise.all([import('./hunt-data.js'), import('./finder-core.js'), import('./finder-fit.js')]);
  const w = await loadWesternIndex(slug);
  const row = w.kind === 'ok' && w.index.hunts.find((h) => String(h.code).toLowerCase() === String(code).toLowerCase());
  if (!row) return null;
  const r = partyFor(fromWesternRow(row, w.index, { slug, name: '', agency: '' }), { party }, residencyIn({ home }, st));
  return r && { words: partyWords(r), points: r.ok ? r.points : null };
}

/** The charts' place in the panel, above the full record, which folds away when there are charts. */
export function panelBody(hasCharts, full, warnings = '') {
  if (!hasCharts || !full) return warnings + full;
  return `${warnings}<section class="paid-block ox" data-odds aria-label="Draw odds charts"></section><details class="ox-all"><summary>Every figure and agency line</summary>${full}</details>`;
}

export function mountCharts(el, model, { harvest = null, harvestYears = null, species = model.species, name = '', tags = null } = {}) {
  const root = el.querySelector ? el.querySelector('[data-odds]') : null;
  if (!root) return null;
  const profile = json(LOCAL_PROFILE);
  const actions = (document.querySelector('.hunt-actions[data-st]') || { dataset: {} }).dataset;
  const st = actions.st || model.st;
  const card = document.querySelector('.cost-card');
  const panel = mountOdds(root, model, {
    res: residencyHere(st, profile, read(RESIDENCY)) || 'R',
    ...savedPoints(profile, st, species, actions.license), harvest, harvestYears,
    onRes(res) {
      const b = card && card.querySelector(`[data-res="${esc(res)}"]`);
      if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
    },
    onYear(year) { el.querySelectorAll('tr[data-yr]').forEach((r) => r.classList.toggle('is-target', r.dataset.yr === String(year))); },
  });
  activeParty(profile).then(async (party) => {
    const { state: slug, huntCode } = el.dataset || {};
    const byRow = party && party.states[st] && huntCode && !['oregon', 'idaho'].includes(slug);
    const here = (byRow && await partyByRow(party, st, slug, huntCode, (activeHunter(profile) || {}).home_state).catch(() => null)) || partyHere(party, st, { species, name, tags, license: actions.license });
    if (!here && !(party && party.failed)) return;
    root.insertAdjacentHTML('beforebegin', partyNote(party, party.bySlug ? Object.keys(party.bySlug).filter((s) => party.bySlug[s] === st) : null) + (here ? `<p class="small">${esc(here.words)}</p>` : ''));
    if (here && here.points !== null) panel.setPoints(here.points, 'Your party’s, from <a href="/points/">My Points</a>');
  });
  if (card) card.addEventListener('click', (e) => { const b = e.target.closest('[data-res]'); if (b) panel.setRes(b.dataset.res); });
  return panel;
}
