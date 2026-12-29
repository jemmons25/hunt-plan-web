// What the header's search box suggests while someone types (js/site-tools.js): pages of this site by title, from
// /data/site-search.json (src/site-search.mjs). Hunts are not listed here: "Search every hunt" hands the words to
// /search/. Also the list of hunts looked at in this browser. No DOM. Tests: tests/site-tools.test.mjs.

export const RECENT_KEY = 'hp.recent';
export const RECENT_MAX = 6;

const words = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const SMALL = new Set(['the', 'a', 'an', 'in', 'of', 'for', 'to', 'and', 'my', 'is', 'on']);
// A letter may end a unit's name (3, 3A), so a number has to match as typed and 1 never finds 10.
const fits = (typed, word) => (/^\d+$/.test(typed) ? word === typed || (word.startsWith(typed) && /^[a-z]$/.test(word.slice(typed.length))) : word.startsWith(typed));

/** rows: [[path, title, more words]]. The best `max` pages for what was typed, as [{ href, title }]. */
export function suggest(rows, typed, max = 6) {
  const all = words(typed);
  const want = all.filter((w, i) => !SMALL.has(w) || (i === all.length - 1 && all.length === 1));
  if (!want.length) return [];
  const out = [];
  for (const [path, title, more = ''] of rows) {
    const t = words(title);
    const m = words(more);
    let score = 0;
    for (const w of want) {
      if (t.includes(w)) score += 6;
      else if (t.some((x) => fits(w, x))) score += 4;
      else if (m.some((x) => fits(w, x))) score += 2;
      else { score = -1; break; }
    }
    if (score < 0) continue;
    if (t[0] && fits(want[0], t[0])) score += 2;
    // A page near the top of the site comes before one deep in a rule book; a short title before a long one.
    score -= path.split('/').filter(Boolean).length * 1.5 + Math.min(t.length, 14) * 0.1;
    out.push({ href: path, title, score });
  }
  return out.sort((a, b) => b.score - a.score || a.title.length - b.title.length || (a.href < b.href ? -1 : 1)).slice(0, max).map(({ href, title }) => ({ href, title }));
}

const HUNT = /^\/[a-z-]+\/hunts\/[^/]+\/$/;
export const isHuntPath = (p) => HUNT.test(p);

/** The stored list, with anything that is not a hunt page of this site left out. */
export function readRecent(text) {
  let v;
  try { v = JSON.parse(text || '[]'); } catch { return []; }
  return Array.isArray(v) ? v.filter((x) => x && typeof x.href === 'string' && isHuntPath(x.href) && typeof x.title === 'string' && x.title).slice(0, RECENT_MAX).map((x) => ({ href: x.href, title: x.title.slice(0, 120) })) : [];
}
export const addRecent = (list, item) => [item, ...list.filter((x) => x.href !== item.href)].slice(0, RECENT_MAX);

/** How far down the page someone is, 0 to 1. A page that barely scrolls has no bar (null). */
export function readShare(y, pageHeight, viewHeight) {
  const room = pageHeight - viewHeight;
  if (!(room > viewHeight * 0.5)) return null;
  return Math.min(1, Math.max(0, y / room));
}
