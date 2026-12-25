// Saved hunts for signed-in and signed-out visitors. Signed in: the account (/api/saved-hunts). Signed out: this
// browser (localStorage hp.saved, a JSON list of the same hunt ids: "<state>-<year>-<code>" or "w:<state>:<code>").
// Signed in with hunts still in this browser: both lists are shown together, and the dashboard and account pages offer to
// add the browser's hunts to the account (importOffer). Nothing is moved without that press.
import { api, esc, getMe, listFrom, signInHref } from './lib.js';

export const LOCAL_SAVED = 'hp.saved';
export const SAVED_EVENT = 'hp:saved';
const MAX = 200;

export function localSaved() {
  try { const v = JSON.parse(localStorage.getItem(LOCAL_SAVED) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, MAX) : []; } catch { return []; }
}
/** False when the browser blocks storage, so the page never says "saved" when it isn't. */
function writeLocal(list) {
  try { if (list.length) localStorage.setItem(LOCAL_SAVED, JSON.stringify(list.slice(0, MAX))); else localStorage.removeItem(LOCAL_SAVED); return true; } catch { return false; }
}
const tell = () => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SAVED_EVENT)); };

const idsOf = (data) => listFrom(data, 'savedHunts', 'saved', 'items', 'hunts').map((x) => x && (x.huntId || x.id)).filter(Boolean);

/** { ids: Set of every saved hunt, account: signed in and read, local: ids only in this browser }. */
export async function loadSaved() {
  const mine = localSaved();
  if (!(await getMe())) return { ids: new Set(mine), account: false, local: mine };
  const r = await api('/api/saved-hunts');
  if (!r.ok) return { ids: new Set(mine), account: false, local: mine };
  const there = new Set(idsOf(r.data));
  return { ids: new Set([...there, ...mine]), account: true, local: mine.filter((x) => !there.has(x)) };
}

/** Add this browser's hunts to the account. One the account already has is left as it is (its note stays). → { added, left } */
export async function importLocal() {
  const mine = localSaved();
  const r = await api('/api/saved-hunts');
  if (!r.ok) return { added: 0, left: mine.length, error: r.error };
  const there = new Set(idsOf(r.data));
  const left = [];
  let added = 0;
  let error = null;
  for (const id of mine) {
    if (there.has(id)) continue;
    const up = await api('/api/saved-hunts', { method: 'POST', body: { huntId: id, note: '' } });
    if (up.ok) { there.add(id); added += 1; } else { left.push(id); error = up.error; }
  }
  writeLocal(left);
  tell();
  return { added, left: left.length, error };
}

const LATER = 'hp.saved.later';
const plural = (n) => `${n} ${n === 1 ? 'hunt' : 'hunts'}`;
/** The offer to add this browser's hunts to the account, drawn into `box`. saved = loadSaved(). onDone runs after hunts are added. */
export function importOffer(box, saved, onDone = () => {}) {
  let later = false;
  try { later = sessionStorage.getItem(LATER) === '1'; } catch { /* blocked */ }
  if (!saved.local.length || !saved.account || later) { box.hidden = true; box.innerHTML = ''; return; }
  const n = saved.local.length;
  box.hidden = false;
  box.innerHTML = `<div class="callout"><p><strong>You saved ${plural(n)} in this browser before you signed in.</strong> Add ${n === 1 ? 'it' : 'them'} to your account to see ${n === 1 ? 'it' : 'them'} on every device? Hunts already there are not added twice.</p>
    <p class="hp-row"><button type="button" class="btn btn-sm btn-accent" data-import>Add to my account</button> <button type="button" class="btn btn-sm hp-btn-quiet" data-later>Not now</button> <span class="small" role="status"></span></p></div>`;
  const say = box.querySelector('[role=status]');
  box.querySelector('[data-later]').addEventListener('click', () => { try { sessionStorage.setItem(LATER, '1'); } catch { /* blocked */ } box.hidden = true; });
  box.querySelector('[data-import]').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    say.textContent = 'Adding…';
    const r = await importLocal();
    if (r.left) { say.textContent = `${r.added ? `${plural(r.added)} added. ` : ''}${plural(r.left)} could not be added: ${r.error || 'try again later'}`; b.disabled = false; } else box.innerHTML = `<p class="callout" role="status">${plural(n)} added to your account.</p>`;
    if (r.added) onDone();
  });
}
/** Signed out with hunts saved here: one line saying where they are kept. '' when there are none. */
export const localNote = (n = localSaved().length) => (n ? `<p class="small">${plural(n)} saved in this browser only. <a href="${esc(signInHref())}">Sign in</a> to keep ${n === 1 ? 'it' : 'them'} on every device.</p>` : '');

/** Save or remove one hunt: { ok, on, account, error }. */
export async function toggleSaved(state, id) {
  const on = !state.ids.has(id);
  const here = localSaved();
  if (state.account) {
    // A hunt that is only in this browser has nothing to delete in the account.
    const r = !on && (state.local || []).includes(id) ? { ok: true } : on ? await api('/api/saved-hunts', { method: 'POST', body: { huntId: id, note: '' } }) : await api(`/api/saved-hunts?huntId=${encodeURIComponent(id)}`, { method: 'DELETE', body: { huntId: id } });
    if (!r.ok) return { ok: false, on: !on, account: true, error: r.unauthorized ? 'Your session ended. Sign in again to save hunts.' : r.error || 'Saved hunts could not be changed.' };
    if (here.includes(id)) writeLocal(here.filter((x) => x !== id));
    state.local = (state.local || []).filter((x) => x !== id);
  } else {
    const list = here.filter((x) => x !== id);
    if (on && list.length >= MAX) return { ok: false, on: false, account: false, error: `This browser keeps up to ${MAX} hunts. Sign in to save more.` };
    if (!writeLocal(on ? [...list, id] : list)) return { ok: false, on: !on, account: false, error: 'This browser is blocking storage. Sign in to save hunts.' };
  }
  if (on) state.ids.add(id); else state.ids.delete(id);
  tell();
  return { ok: true, on, account: state.account };
}
