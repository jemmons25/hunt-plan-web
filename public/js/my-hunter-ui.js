// Shared by /dashboard/ and /points/: the browser side of my-hunter.js (storage, account, form pieces).
import { api, esc, getMe, initHeader } from './lib.js';
import { ANIMALS, LOCAL_STATES, createStore } from './my-hunter.js';
import { pointGroups } from './point-types.js';
import { KIND_WORDS, US_STATES, readPointValue } from './western-plan-lib.js';
import { addHunter, createProfile } from '/engine/western/profile.js';
import { speciesMatches } from '/engine/western/normalize.js';

export { speciesMatches };
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const words = (s) => String(s || '').replace(/^./, (c) => c.toUpperCase());

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
export const readJson = (k) => { try { return JSON.parse(get(k)); } catch { return null; } };
export const saveStates = (slugs) => set(LOCAL_STATES, JSON.stringify(slugs));

const blank = () => { const p = createProfile(); addHunter(p, { name: 'Me', home_state: null, weapons: ['rifle'] }); return p; };

/** The public facts both pages use, or null when they can't be loaded. */
export async function loadFacts(path) {
  try {
    const r = await fetch(path, { headers: { Accept: 'application/json' } });
    return r.ok && (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
  } catch { return null; }
}

/** { store, me, problem }: the store, joined to the account when someone is signed in. */
export async function openStore() {
  initHeader();
  const me = await getMe();
  const store = createStore({
    get, set, blank,
    account: me ? {
      load: async () => { const r = await api('/api/profile'); return { ok: r.ok, error: r.error, western: r.data && r.data.western }; },
      // Leaving the page: keepalive lets the request finish after the page is gone.
      save: async (western, leaving) => {
        if (!leaving) return api('/api/profile', { method: 'PUT', body: { western } });
        fetch('/api/profile', { method: 'PUT', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ western }) }).catch(() => {});
        return { ok: true };
      },
    } : null,
  });
  const r = await store.connect();
  addEventListener('pagehide', () => store.flush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') store.flush(); });
  return { store, me, problem: r.ok ? null : r.error || 'Your account could not be read.' };
}

export const homeSelect = (home) => `<label>Home state<select data-home><option value="">Choose…</option>${US_STATES.map(([c, n]) => `<option value="${c}"${home === c ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;

export const animalChips = (picked) => `<div class="hp-checks dash-chips" role="group" aria-label="Animals">${ANIMALS.map(([k, label]) => `<label class="hp-check"><input type="checkbox" value="${esc(k)}" data-animal${picked.includes(k) ? ' checked' : ''}> ${esc(label)}</label>`).join('')}</div>`;

/** One state's point boxes. `value` blank means "not entered", never zero. */
export function boxesHtml(state, boxes, key = '') {
  if (!boxes.length) return '';
  const twice = (b) => boxes.filter((x) => x.species === b.species).length > 1;
  const one = (b, i, grouped) => {
    const id = `p-${state.st}${key}-${i}`;
    const label = b.label || (b.species ? words(b.species) : b.system.label || words(b.system.agency_name));
    // Two boxes for one animal need the agency's name for each system; one box needs only the kind of point.
    const sub = grouped ? b.system.about || '' : twice(b) ? b.system.label || `${words(b.system.agency_name)}${b.sameName ? `: ${b.sameName}` : ''}` : (b.species && KIND_WORDS[b.system.kind]) || '';
    return `<div class="pts-box"><label for="${id}">${esc(label)}${sub ? `<span>${esc(sub)}</span>` : ''}</label>
      <div class="pts-step"><button type="button" data-step="-1" aria-label="One less, ${esc(state.name)} ${esc(label)}">−</button><input id="${id}" type="text" inputmode="decimal" autocomplete="off" maxlength="6" placeholder="–" value="${b.value ?? ''}" data-st="${esc(state.st)}" data-sys="${esc(b.system.system_id)}" data-sp="${esc(b.species || '')}"><button type="button" data-step="1" aria-label="One more, ${esc(state.name)} ${esc(label)}">+</button></div>
      <p class="pts-bad" hidden></p></div>`;
  };
  return pointGroups(state.st, boxes).map(({ title, list, fold }) => {
    const html = `${title ? `<h3 class="pts-kind">${title}</h3>` : ''}<div class="pts-boxes">${list.map((b) => one(b, boxes.indexOf(b), !!title)).join('')}</div>`;
    return fold ? `<details class="dash-more"${list.some((b) => b.value !== null) ? ' open' : ''}><summary>${esc(fold)} (${list.length})</summary>${html}</details>` : html;
  }).join('');
}

/** Wires every point box inside `root`: typing, the − and + buttons, and the message under a value that isn't one. */
export function wireBoxes(root, onPoint) {
  const commit = (input) => {
    const r = readPointValue(input.value);
    const bad = input.closest('.pts-box').querySelector('.pts-bad');
    bad.hidden = r.ok;
    bad.textContent = r.ok ? '' : r.error;
    if (r.ok) input.removeAttribute('aria-invalid'); else input.setAttribute('aria-invalid', 'true');
    if (r.ok) onPoint({ st: input.dataset.st, system: input.dataset.sys, species: input.dataset.sp || null, value: r.value });
  };
  root.addEventListener('change', (e) => { if (e.target.matches('[data-sys]')) commit(e.target); });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const input = b.parentElement.querySelector('input');
    const now = readPointValue(input.value);
    const n = (now.ok && now.value !== null ? now.value : 0) + Number(b.dataset.step);
    input.value = n < 0 ? '' : String(Math.min(99, n)); // below zero is "not entered"
    commit(input);
  });
}

/** What a save should say. */
export const savedWords = (r, account) => (!r.ok ? (r.where === 'account' ? `Saved in this browser, but not in your account: ${r.error}` : r.error)
  : r.where === 'account' ? 'Saved in your account.' : account ? 'Saving…' : 'Saved in this browser.');
