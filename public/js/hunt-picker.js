// "Add a hunt by its number": used by /compare/ and /budget/. The list of every hunt's number is loaded on the first
// touch. The same number in two states is never guessed at: every hunt that has it is listed with its state.
import { esc, titleCase } from './lib.js';
import { findHunts } from './compare-core.js';

const json = async (path) => { try { const r = await fetch(path, { headers: { Accept: 'application/json' } }); return r.ok && (r.headers.get('content-type') || '').includes('json') ? await r.json() : null; } catch { return null; } };
const kept = new Map();
/** A public JSON file, read once per page; a failed read is tried again the next time. */
export async function publicFile(path) {
  if (!kept.has(path)) kept.set(path, json(path));
  const v = await kept.get(path);
  if (!v) kept.delete(path);
  return v;
}

let ids = 0;
/** A picked hunt's saved id. Oregon's and Idaho's hold the list's year. Null when the list can't be read. */
export async function savedIdOf(state, code) {
  if (state !== 'oregon' && state !== 'idaho') return `w:${state}:${code}`;
  const idx = await publicFile('/data/index.json');
  const years = idx && idx.states && idx.states[state];
  return years && years.length ? `${state}-${Math.max(...years)}-${code}` : null;
}

/** `only` = one state's slug: other states' hunts are not looked at. Draws into `box`. onPick({ state, code, number, name }) may return a message to show. */
export function huntPicker(box, { states, onPick, only = '', example = 'Like 410-21, 1001 or EF-001', label = 'Add a hunt by its number', button = 'Find' }) {
  const n = ids += 1;
  const nameOf = (slug) => (states.find((s) => s.slug === slug) || {}).name || titleCase(slug);
  box.innerHTML = `<form class="hpk" role="search"${only ? ` aria-label="Find a hunt in ${esc(nameOf(only))}"` : ''}><label for="hpk-${n}">${esc(label)}</label>
    <div class="hpk-row"><input id="hpk-${n}" type="text" autocomplete="off" spellcheck="false" maxlength="60" placeholder="${esc(example)}">
    <button type="submit" class="btn btn-sm hp-btn-quiet">${esc(button)}</button></div>
    <p class="small hpk-msg" role="status"></p><ul class="hpk-list" hidden></ul></form>`;
  const form = box.querySelector('form');
  const input = form.querySelector('input');
  const msg = form.querySelector('.hpk-msg');
  const list = form.querySelector('.hpk-list');
  let rows = [];
  let timer = null;
  const clear = () => { rows = []; list.hidden = true; list.innerHTML = ''; };
  async function look() {
    const text = input.value;
    if (!text.trim()) { clear(); msg.textContent = ''; return; }
    const codes = await publicFile('/data/compare/codes.json');
    if (text !== input.value) return;
    if (!codes) { clear(); msg.textContent = 'The list of hunt numbers could not be loaded. Try again.'; return; }
    const r = findHunts(codes, text, { state: only });
    rows = r.rows;
    const inStates = new Set(rows.map((x) => x.state)).size;
    msg.textContent = !rows.length ? 'No hunt has that number this year. Check it against the agency’s list.'
      : r.exact && inStates > 1 ? `${inStates} states use this number. Choose the state you mean.`
        : r.exact && rows.length > 1 ? `${rows.length + r.more} hunts share this number. Choose one.`
          : `${r.exact ? 'Found it. Choose it to add it.' : `${rows.length + r.more} hunts start with this or have it in their name.`}${r.more ? ` Showing ${rows.length}; type more to narrow it.` : ''}`;
    list.hidden = !rows.length;
    list.innerHTML = rows.map((x, i) => `<li><button type="button" data-pick="${i}"><b>${esc(nameOf(x.state))}</b> <span class="hpk-no">${esc(x.number)}</span><span class="small">${esc(titleCase(x.species))}${x.name && x.name !== x.number ? ` · ${esc(x.name)}` : ''}</span></button></li>`).join('');
  }
  input.addEventListener('focus', () => publicFile('/data/compare/codes.json'), { once: true });
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(look, 180); });
  form.addEventListener('submit', async (e) => { e.preventDefault(); clearTimeout(timer); await look(); const b = list.querySelector('button'); if (b) b.focus(); });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    const row = rows[Number(b.dataset.pick)];
    clear();
    input.value = '';
    msg.textContent = (await onPick(row)) || `${nameOf(row.state)} ${row.number} added.`;
    input.focus();
  });
  return input;
}
