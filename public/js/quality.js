// The record list on /data-quality/: ?state=utah&missing=tags&page=2 (src/data-quality-pages.mjs writes the files).
import { pageOf, pick } from '/js/quality-core.js';

const form = document.getElementById('dq-form');
const box = document.getElementById('dq-records');
const files = new Map();
const load = (slug) => {
  if (!files.has(slug)) {
    files.set(slug, fetch(`/data/quality/${slug}.json`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }));
    files.get(slug).catch(() => files.delete(slug));
  }
  return files.get(slug);
};
const el = (tag, text, attrs = {}) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const slugs = [...form.elements.state.options].map((o) => o.value).filter((v) => v !== 'all');
const has = (select, v) => [...select.options].some((o) => o.value === v);
const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
let turn = 0;

async function show(page, { focus = false } = {}) {
  const mine = ++turn;
  const state = form.elements.state.value;
  const field = form.elements.missing.value;
  box.replaceChildren(el('p', 'Loading the records…'));
  let docs;
  try {
    docs = await Promise.all((state === 'all' ? slugs : [state]).map(load));
  } catch {
    if (mine !== turn) return;
    const again = el('button', 'Try again', { type: 'button', class: 'btn btn-ghost btn-ghost-dark' });
    again.addEventListener('click', () => show(page, { focus: true }));
    box.replaceChildren(el('p', 'The records did not load. Check your connection.'), again);
    return;
  }
  if (mine !== turn) return; // a newer choice was made while this one loaded
  const p = pageOf(pick(docs, field), page);
  const what = form.elements.missing.selectedOptions[0].textContent.toLowerCase();
  const where = state === 'all' ? 'all states' : form.elements.state.selectedOptions[0].textContent;
  const head = el('p', p.total ? `${p.total.toLocaleString('en-US')} ${p.total === 1 ? 'hunt' : 'hunts'} in ${where} missing ${what}. Showing ${p.from.toLocaleString('en-US')} to ${p.to.toLocaleString('en-US')}.` : `No hunts in ${where} are missing ${what}.`, { tabindex: '-1', class: 'dq-count' });
  if (!p.total) return void box.replaceChildren(head);
  const table = el('table', null, { class: 'table dq-recs' });
  const tr = table.createTHead().insertRow();
  for (const t of ['Hunt', 'Species', 'Name', 'Missing']) tr.append(el('th', t, { scope: 'col' }));
  const body = table.createTBody();
  for (const r of p.rows) {
    const row = body.insertRow();
    const td = row.insertCell();
    td.append(el('a', r.id || r.code, { href: `/${r.slug}/hunts/${encodeURIComponent(r.code)}/` }));
    if (state === 'all') td.append(el('span', r.state, { class: 'dq-sub' }));
    row.insertCell().textContent = cap(r.species);
    row.insertCell().textContent = r.name;
    row.insertCell().textContent = r.missing.join(', ');
  }
  const wrap = el('div', null, { class: 'dq-scroll', role: 'region', 'aria-label': 'Records', tabindex: '0' });
  wrap.append(table);
  const nav = el('nav', null, { class: 'dq-pages', 'aria-label': 'Record pages' });
  for (const [label, to, on] of [['Previous', p.page - 1, p.page > 1], ['Next', p.page + 1, p.page < p.pages]]) {
    const b = el('button', label, { type: 'button', class: 'btn btn-ghost btn-ghost-dark' });
    b.disabled = !on;
    b.addEventListener('click', () => { save(to); show(to, { focus: true }); });
    nav.append(b);
  }
  nav.insertBefore(el('span', `Page ${p.page} of ${p.pages}`), nav.lastChild);
  box.replaceChildren(head, wrap, ...(p.pages > 1 ? [nav] : []));
  if (focus) head.focus();
}

const save = (page) => history.pushState(null, '', `?state=${form.elements.state.value}&missing=${form.elements.missing.value}${page > 1 ? `&page=${page}` : ''}#records`);
function fromAddress(opts) {
  const q = new URLSearchParams(location.search);
  form.elements.state.value = has(form.elements.state, q.get('state')) ? q.get('state') : 'all';
  form.elements.missing.value = has(form.elements.missing, q.get('missing')) ? q.get('missing') : 'any';
  show(q.get('page') || 1, opts);
}
const openTarget = () => {
  const t = location.hash.startsWith('#updates-') && document.getElementById(location.hash.slice(1));
  if (t) t.open = true;
};

form.hidden = false;
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('change', () => { save(1); show(1); });
// A number or bar on this page changes the list without loading the page again.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/data-quality/?"]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  history.pushState(null, '', a.getAttribute('href'));
  document.getElementById('records').scrollIntoView();
  fromAddress({ focus: true });
});
addEventListener('popstate', () => { openTarget(); fromAddress(); });
addEventListener('hashchange', openTarget);
openTarget();
fromAddress();
