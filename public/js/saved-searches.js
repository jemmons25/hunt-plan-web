// Named searches kept in this browser (localStorage hp.searches), from /search/ and the Hunt Explorer. A search is its
// address, so running it again is opening the link. Nothing is sent anywhere.
export const SEARCHES = 'hp.searches';
export const SEARCHES_MAX = 30;
const NAME_MAX = 80;
const isCount = (n) => Number.isInteger(n) && n >= 0;
/** Only this site's own search pages: a changed entry in storage can never become another link. */
const goodUrl = (u) => typeof u === 'string' && u.length <= 2000 && /^\/(?:search|hunts|youth\/hunts)\/(?:\?[^\s<>"']*)?$/.test(u);
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

/** [{ id, name, url, n, at, last }]: `n` hunts on the day it was saved (`at`), `last` when it was run again. */
export function readSearches() {
  try {
    const v = JSON.parse(localStorage.getItem(SEARCHES) || '[]');
    return (Array.isArray(v) ? v : []).filter((s) => s && typeof s.id === 'string' && goodUrl(s.url) && clean(s.name))
      .map((s) => ({ id: s.id.slice(0, 40), name: clean(s.name), url: s.url, n: isCount(s.n) ? s.n : null, at: /^\d{4}-\d{2}-\d{2}$/.test(s.at) ? s.at : null, last: isCount(s.last) ? s.last : null })).slice(0, SEARCHES_MAX);
  } catch { return []; }
}
function write(list) {
  try { if (list.length) localStorage.setItem(SEARCHES, JSON.stringify(list)); else localStorage.removeItem(SEARCHES); return true; } catch { return false; }
}
/** Save under a name: { ok, id, again (this address was saved before, now renamed), error }. */
export function saveSearch({ name, url, n, today }) {
  const list = readSearches();
  if (!goodUrl(url) || !clean(name)) return { ok: false, error: 'This search could not be saved.' };
  const had = list.find((s) => s.url === url);
  if (had) Object.assign(had, { name: clean(name), n: isCount(n) ? n : null, at: today, last: null });
  else {
    if (list.length >= SEARCHES_MAX) return { ok: false, error: `This browser keeps up to ${SEARCHES_MAX} searches. Delete one first.` };
    list.unshift({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: clean(name), url, n: isCount(n) ? n : null, at: today, last: null });
  }
  return write(list) ? { ok: true, id: (had || list[0]).id, again: !!had } : { ok: false, error: 'This browser is blocking storage, so the search could not be saved.' };
}
export const removeSearch = (id) => write(readSearches().filter((s) => s.id !== id));
export function renameSearch(id, name) {
  const list = readSearches();
  const s = list.find((x) => x.id === id);
  if (!s || !clean(name)) return false;
  s.name = clean(name);
  return write(list);
}
/** The number of hunts a saved address finds now. */
export function noteCount(url, n) {
  const list = readSearches();
  const s = list.find((x) => x.url === url);
  if (s && isCount(n) && s.last !== n) { s.last = n; write(list); }
  return s || null;
}
const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const hunts = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'hunt' : 'hunts'}`;
/** "214 hunts when saved on Dec 25, 2026. 220 hunts the last time you ran it." */
export function countWords(s) {
  if (s.n === null) return s.at ? `Saved ${day(s.at)}` : '';
  return `${hunts(s.n)} when saved${s.at ? ` on ${day(s.at)}` : ''}${s.last === null ? '' : `, ${s.last === s.n ? 'the same' : hunts(s.last)} the last time you ran it`}`;
}
