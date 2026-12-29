// The top of a hunt page: the cost card's choices and the Save / Compare / Add to plan buttons.
// Residency: localStorage hp.residency ('R' | 'NR'), unless the hunter's home state is known from the planner
// (hp_western_profile): then it is worked out for this state, because a resident of one state is a nonresident here.
import { api, compareHref, COMPARE_MAX, getCompare, getMe, setCompare, toast } from './lib.js';
import { activeHunter } from './people.js';
import { LOCAL_PROFILE, LOCAL_SETTINGS } from './western-plan-lib.js';
import { costCard } from './cost-view.js';
import { loadSaved, toggleSaved } from './hunt-saves.js';

export const RESIDENCY = 'hp.residency';
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const readJson = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };

/** 'R' | 'NR' for one state ("MT"), or null when the visitor hasn't said. */
export function residencyHere(st, profile, choice) {
  const h = activeHunter(profile);
  if (h && h.nonresident_alien) return 'NR';
  const home = h ? h.home_state : null;
  if (home && st) return home === st ? 'R' : 'NR';
  return choice === 'R' || choice === 'NR' ? choice : null;
}

function initCost(card, st) {
  const state = { residency: residencyHere(st, readJson(LOCAL_PROFILE), read(RESIDENCY)) || (card.querySelector('[data-res][aria-pressed="true"]') || { dataset: { res: 'R' } }).dataset.res, age: 'adult', owned: false };
  const show = () => {
    card.querySelectorAll('[data-res]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.res === state.residency)));
    card.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== state.residency; });
    document.querySelectorAll('[data-res-tile]').forEach((p) => { p.hidden = p.dataset.resTile !== state.residency; });
  };
  const ready = () => { const set = card.querySelector('.cost-set'); if (set) set.hidden = false; };
  let doc = null;
  async function redraw(focus) {
    const { costState: slug, costCode: code, agency } = card.dataset;
    if (!doc) {
      try { const r = await fetch(`/data/w/${slug}/costs.json`); doc = r.ok ? await r.json() : null; } catch { doc = null; }
    }
    if (!doc || !doc.hunts[code]) {
      const box = card.querySelector(focus);
      if (box) box.checked = !box.checked;
      state.age = 'adult'; state.owned = false;
      const msg = card.querySelector('.cost-msg');
      if (msg) msg.textContent = 'The prices could not be loaded. Try again in a moment.';
      return;
    }
    const open = !!card.querySelector('.cost-panel:not([hidden]) .cost-more[open]');
    const t = document.createElement('template');
    t.innerHTML = costCard(doc, code, { slug, agency, ...state, open });
    card.replaceChildren(...t.content.firstElementChild.childNodes);
    ready();
    const el = card.querySelector(focus);
    if (el) el.focus();
  }
  card.addEventListener('click', (e) => {
    const b = e.target.closest('[data-res]');
    if (!b) return;
    state.residency = b.dataset.res;
    write(RESIDENCY, state.residency);
    show();
  });
  card.addEventListener('change', (e) => {
    if (e.target.matches('[data-cost-youth]')) { state.age = e.target.checked ? 'youth' : 'adult'; redraw('[data-cost-youth]'); }
    if (e.target.matches('[data-cost-owned]')) { state.owned = e.target.checked; redraw('[data-cost-owned]'); }
  });
  show();
  ready();
}

function initActions(row) {
  const { huntId: id, state: slug, st, record } = row.dataset;
  const press = (b, on, words) => { b.setAttribute('aria-pressed', String(on)); b.querySelector('span').textContent = words[on ? 1 : 0]; };

  const save = row.querySelector('[data-do="save"]');
  if (save) {
    let saved = null;
    const busy = loadSaved().then((s) => { saved = s; press(save, s.ids.has(id), ['Save', 'Saved']); save.hidden = false; });
    save.addEventListener('click', async () => {
      await busy;
      save.disabled = true;
      const r = await toggleSaved(saved, id);
      save.disabled = false;
      save.focus();
      if (!r.ok) { toast(r.error, 'error'); return; }
      press(save, r.on, ['Save', 'Saved']);
      toast(!r.on ? 'Removed from saved hunts' : r.account ? 'Hunt saved to your account' : 'Saved in this browser. Sign in to keep it on every device.', 'success');
    });
  }

  const cmp = row.querySelector('[data-do="compare"]');
  if (cmp) {
    const go = row.querySelector('[data-go="compare"]');
    const draw = () => {
      const list = getCompare();
      press(cmp, list.some((x) => x.id === id), ['Compare', 'Comparing']);
      go.hidden = !list.length;
      go.href = compareHref(list);
      go.textContent = `See ${list.length === 1 ? 'the hunt' : `the ${list.length} hunts`} you’re comparing`;
    };
    cmp.addEventListener('click', () => {
      const list = getCompare();
      const on = !list.some((x) => x.id === id);
      if (on && list.length >= COMPARE_MAX) { toast(`You can compare up to ${COMPARE_MAX} hunts. Remove one first.`, 'error'); return; }
      setCompare(on ? [...list, { id, state: slug }] : list.filter((x) => x.id !== id));
      draw();
    });
    window.addEventListener('hp:compare', draw);
    cmp.hidden = false;
    draw();
  }

  // The western planner keeps the hunts to plan around in its own profile (the engine's saved_hunts).
  const plan = row.querySelector('[data-do="plan"]');
  if (plan && record) {
    const go = row.querySelector('[data-go="plan"]');
    const inPlan = (p) => !!(p && Array.isArray(p.saved_hunts) && p.saved_hunts.some((x) => x.record_id === record));
    const draw = (on) => { press(plan, on, ['Add to plan', 'In your plan']); go.hidden = !on; };
    draw(inPlan(readJson(LOCAL_PROFILE)));
    plan.hidden = false;
    plan.addEventListener('click', async () => {
      plan.disabled = true;
      try {
        const E = await import('/engine/western/index.js');
        let account = false;
        let version;
        let profile = readJson(LOCAL_PROFILE);
        if (await getMe()) {
          const r = await api('/api/profile');
          if (!r.ok) throw new Error(r.error || 'Your planner profile could not be loaded.');
          account = true;
          version = r.data ? r.data.westernUpdatedAt : undefined;
          if (r.data && r.data.western) profile = r.data.western;
        }
        if (!profile || !Array.isArray(profile.hunters) || !profile.hunters.length) {
          profile = E.createProfile();
          E.addHunter(profile, { name: 'Me', home_state: null, weapons: ['rifle'] });
        }
        const on = !inPlan(profile);
        const make = (p) => {
          if (!Array.isArray(p.saved_hunts)) p.saved_hunts = [];
          if (!on) { E.unsaveHunt(p, record); return p; }
          if (!inPlan(p)) E.saveHunt(p, { record_id: record });
          // The planner opens with this hunt's state and species picked, so the plan it builds includes the hunt.
          const group = E.speciesGroup(record.split(':').slice(2).join(':'));
          const picked = (p.preferences && p.preferences.species) || [];
          if (group && !picked.includes(group)) E.setPreferences(p, { species: [...picked, group] });
          return p;
        };
        make(profile);
        if (on) {
          const settings = readJson(LOCAL_SETTINGS) || {};
          const states = Array.isArray(settings.states) ? settings.states : [];
          if (!states.includes(slug)) write(LOCAL_SETTINGS, JSON.stringify({ ...settings, states: [...states, slug] }));
        }
        const kept = write(LOCAL_PROFILE, JSON.stringify(profile));
        if (account) {
          const save = () => api('/api/profile', { method: 'PUT', body: { western: profile, baseVersion: version } });
          let r = await save();
          // Another device saved in between: the hunt is put in (or taken out of) the newer profile.
          if (r.status === 409 && r.data && r.data.code === 'changed_elsewhere') {
            if (r.data.western) profile = make(r.data.western);
            version = r.data.westernUpdatedAt;
            write(LOCAL_PROFILE, JSON.stringify(profile));
            r = await save();
          }
          if (!r.ok) throw new Error(r.error || 'Your plan could not be saved to your account.');
        } else if (!kept) throw new Error('This browser is blocking storage, so the hunt was not added.');
        draw(on);
        toast(on ? 'Added. Open the planner to build your plan.' : 'Removed from your plan', 'success');
      } catch (err) {
        toast((err && err.message) || 'The hunt could not be added to your plan.', 'error');
      }
      plan.disabled = false;
      plan.focus();
    });
  }
}

if (typeof document !== 'undefined') {
  const row = document.querySelector('.hunt-actions');
  const card = document.querySelector('.cost-card[data-cost-code]');
  if (card && card.querySelector('[data-panel]')) initCost(card, row && row.dataset.st);
  if (row) initActions(row);
}
