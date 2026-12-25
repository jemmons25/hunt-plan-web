// Saved hunts for signed-in and signed-out visitors. Signed in: the account (/api/saved-hunts). Signed out: this
// browser (localStorage hp.saved, a JSON list of the same hunt ids: "<state>-<year>-<code>" or "w:<state>:<code>").
// Hunts saved here before signing in are moved to the account the next time a hunt page is opened signed in.
import { api, getMe, listFrom } from './lib.js';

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

/** { ids: Set, account: boolean }. */
export async function loadSaved() {
  const mine = localSaved();
  if (!(await getMe())) return { ids: new Set(mine), account: false };
  const r = await api('/api/saved-hunts');
  if (!r.ok) return { ids: new Set(mine), account: false };
  const ids = new Set(listFrom(r.data, 'savedHunts', 'saved', 'items', 'hunts').map((x) => x && (x.huntId || x.id)).filter(Boolean));
  const left = [];
  for (const id of mine) {
    if (ids.has(id)) continue;
    const up = await api('/api/saved-hunts', { method: 'POST', body: { huntId: id, note: '' } });
    if (up.ok) ids.add(id); else left.push(id);
  }
  if (mine.length) writeLocal(left);
  return { ids, account: true };
}

/** Save or remove one hunt: { ok, on, account, error }. */
export async function toggleSaved(state, id) {
  const on = !state.ids.has(id);
  if (state.account) {
    const r = on ? await api('/api/saved-hunts', { method: 'POST', body: { huntId: id, note: '' } }) : await api(`/api/saved-hunts?huntId=${encodeURIComponent(id)}`, { method: 'DELETE', body: { huntId: id } });
    if (!r.ok) return { ok: false, on: !on, account: true, error: r.unauthorized ? 'Your session ended. Sign in again to save hunts.' : r.error || 'Saved hunts could not be changed.' };
  } else {
    const list = localSaved().filter((x) => x !== id);
    if (on && list.length >= MAX) return { ok: false, on: false, account: false, error: `This browser keeps up to ${MAX} hunts. Sign in to save more.` };
    if (!writeLocal(on ? [...list, id] : list)) return { ok: false, on: !on, account: false, error: 'This browser is blocking storage. Sign in to save hunts.' };
  }
  if (on) state.ids.add(id); else state.ids.delete(id);
  tell();
  return { ok: true, on, account: state.account };
}
