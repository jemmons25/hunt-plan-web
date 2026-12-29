// Small things every page has (loaded by header.js): search suggestions, the scroll line under the header, back to top,
// share and print, hunts looked at lately, the cookie notice and the offline notice. All of it is added by script, so
// a page without JavaScript shows none of it. Styles: /site-tools.css.
import { RECENT_KEY, addRecent, isHuntPath, readRecent, readShare, suggest } from './site-search-core.js';
import { toast } from './lib.js';

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch { return false; } };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const header = document.querySelector('.site-header');

/* ------------------------------------------------------ search suggestions -- */

let index = null;
const loadIndex = () => {
  index ||= fetch('/data/site-search.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).catch(() => { index = null; return []; });
  return index;
};
let boxes = 0;

/** Suggestions under one .searchbox. Enter without picking one searches every hunt, as before. */
function suggestions(form) {
  const input = form.querySelector('input[type="search"]');
  if (!input) return;
  const id = `ss-${boxes += 1}`;
  const list = el('ul', { id, className: 'ss-list' });
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Suggestions');
  const clear = el('button', { type: 'button', className: 'ss-clear', textContent: 'Clear recent hunts' });
  const box = el('div', { className: 'ss-box', hidden: true }, list, clear);
  form.append(box);
  for (const [k, v] of [['role', 'combobox'], ['aria-autocomplete', 'list'], ['aria-expanded', 'false'], ['aria-controls', id]]) input.setAttribute(k, v);
  let at = -1;
  let turn = 0;
  const options = () => [...list.children];
  const close = () => { turn += 1; box.hidden = true; at = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const mark = (i) => {
    at = i;
    options().forEach((o, j) => o.setAttribute('aria-selected', String(j === i)));
    if (i < 0) input.removeAttribute('aria-activedescendant');
    else { input.setAttribute('aria-activedescendant', options()[i].id); options()[i].scrollIntoView({ block: 'nearest' }); }
  };
  const draw = async () => {
    const mine = turn += 1;
    const q = input.value.trim();
    let rows;
    if (q) {
      const found = suggest(await loadIndex(), q);
      if (mine !== turn) return;
      rows = [{ href: `/search/?q=${encodeURIComponent(q)}`, title: `Search every hunt for “${q}”`, kind: 'Hunts' }, ...found.map((x) => ({ ...x, kind: 'Page' }))];
    } else rows = readRecent(read(RECENT_KEY)).map((x) => ({ ...x, kind: 'Looked at' }));
    if (!rows.length) { close(); return; }
    list.replaceChildren(...rows.map((r, i) => {
      const o = el('li', { id: `${id}-${i}` }, el('span', { textContent: r.title }), el('small', { textContent: r.kind }));
      o.setAttribute('role', 'option');
      o.dataset.href = r.href;
      return o;
    }));
    clear.hidden = !!q;
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark(-1);
  };
  input.addEventListener('focus', () => { loadIndex(); draw(); });
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'Enter' && !box.hidden && at >= 0) { e.preventDefault(); location.href = options()[at].dataset.href; return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (box.hidden) { draw(); return; }
    const n = options().length;
    mark(e.key === 'ArrowDown' ? (at + 1) % n : (at <= 0 ? n : at) - 1);
  });
  box.addEventListener('mousedown', (e) => e.preventDefault()); // keep the cursor in the box
  list.addEventListener('click', (e) => { const o = e.target.closest('[data-href]'); if (o) location.href = o.dataset.href; });
  clear.addEventListener('click', () => { write(RECENT_KEY, null); close(); input.focus(); });
  form.addEventListener('focusout', (e) => { if (!form.contains(e.relatedTarget)) close(); });
}
document.querySelectorAll('form.searchbox').forEach(suggestions);

/* The magnifier opens the box under the header; the link itself still goes to /search/. "/" does the same. */
const icon = header && header.querySelector('.nav-icon');
const panel = document.getElementById('head-search');
if (icon && panel) {
  const input = panel.querySelector('input');
  const show = (on) => { panel.hidden = !on; icon.setAttribute('aria-expanded', String(on)); if (on) input.focus(); };
  const open = () => { const q = document.getElementById('sr-q'); /* the page /search/ has its own box */ if (q) q.focus(); else show(true); };
  icon.setAttribute('role', 'button');
  icon.setAttribute('aria-expanded', 'false');
  icon.setAttribute('aria-controls', panel.id);
  icon.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (header.classList.contains('menu-open')) header.querySelector('.menu-btn').click();
    if (panel.hidden) open(); else show(false);
  });
  icon.addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); icon.click(); } });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { show(false); icon.focus(); } });
  document.addEventListener('click', (e) => { if (!panel.hidden && !panel.contains(e.target) && !icon.contains(e.target)) show(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (e.target.closest('input, textarea, select, [contenteditable], [role="dialog"], dialog')) return;
    e.preventDefault();
    open();
  });
}

/* ------------------------------------------- scroll line and back to top -- */

if (header) {
  const line = el('div', { className: 'read-line', hidden: true });
  line.setAttribute('aria-hidden', 'true');
  header.append(line);
  const top = el('button', { type: 'button', className: 'to-top', hidden: true });
  top.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg><span>Top</span>';
  top.setAttribute('aria-label', 'Back to top');
  top.addEventListener('click', () => {
    scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
    const main = document.getElementById('main');
    if (main) { main.setAttribute('tabindex', '-1'); main.focus({ preventScroll: true }); }
  });
  (document.getElementById('footer') || document.body).before(top);
  let waiting = false;
  const draw = () => {
    waiting = false;
    const share = readShare(scrollY, document.documentElement.scrollHeight, innerHeight);
    line.hidden = share === null;
    if (share !== null) line.style.transform = `scaleX(${share})`;
    top.hidden = scrollY < innerHeight * 1.5;
  };
  const ask = () => { if (!waiting) { waiting = true; requestAnimationFrame(draw); } };
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask);
  if ('ResizeObserver' in window) new ResizeObserver(ask).observe(document.body); // lists that load later make the page longer
  draw();
}

/* ------------------------------------------------------- share and print -- */

const crumbs = document.querySelector('nav.crumbs');
// Not on private pages (account, a password-reset link): their address is not for sharing.
if (crumbs && !document.querySelector('meta[name="robots"][content*="noindex"]')) {
  const SHARE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 7.5 12 3.5l4 4M6 11H5v9h14v-9h-1"/></svg><span>Share</span>';
  const PRINT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z"/></svg><span>Print</span>';
  const share = el('button', { type: 'button', innerHTML: SHARE });
  const print = el('button', { type: 'button', className: 'pt-print', innerHTML: PRINT });
  share.setAttribute('aria-label', 'Share this page');
  const row = el('div', { className: 'page-tools' }, share, print);
  crumbs.replaceWith(row);
  row.prepend(crumbs);
  row.classList.add('wrap');
  crumbs.classList.remove('wrap');
  share.addEventListener('click', async () => {
    // The page's own address, with the filters in it but not the part after "#", which can carry private details.
    const url = location.origin + location.pathname + location.search;
    const title = document.title;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast('Link copied', 'success'); } catch { toast('This browser would not copy the link. Copy it from the address bar.', 'error'); }
  });
  print.addEventListener('click', () => window.print());
}
// On paper: folded parts are open and the colors are the light ones (paper is white). Both go back after.
let opened = [];
let theme = null;
const rootEl = document.documentElement;
addEventListener('beforeprint', () => {
  theme = rootEl.getAttribute('data-theme');
  rootEl.setAttribute('data-theme', 'light');
  opened = [...document.querySelectorAll('main details:not([open])')];
  opened.forEach((d) => { d.open = true; });
});
addEventListener('afterprint', () => {
  if (theme) rootEl.setAttribute('data-theme', theme); else rootEl.removeAttribute('data-theme');
  opened.forEach((d) => { d.open = false; });
  opened = [];
});

/* ----------------------------------------------------- hunts looked at -- */

if (isHuntPath(location.pathname)) {
  const h1 = document.querySelector('main h1');
  const state = crumbs && [...crumbs.querySelectorAll('a')].find((a) => a.getAttribute('href') === `/${location.pathname.split('/')[1]}/`);
  const name = h1 && h1.textContent.replace(/\s+/g, ' ').trim();
  if (name && crumbs) write(RECENT_KEY, JSON.stringify(addRecent(readRecent(read(RECENT_KEY)), { href: location.pathname, title: state && !name.includes(state.textContent) ? `${state.textContent}: ${name}` : name })));
}

/* ------------------------------------------------------- cookie notice -- */

// HuntPlan sets one cookie, for signing in (functions/_lib/session.js), so there is nothing to accept or refuse: the
// notice says so and goes away. If tracking or advertising cookies are ever added, this must become a real yes or no.
const COOKIE_KEY = 'hp.cookie-note';
if (read(COOKIE_KEY) !== '1') {
  const ok = el('button', { type: 'button', className: 'btn btn-sm btn-accent', textContent: 'Got it' });
  const note = el('section', { className: 'cookie-note' },
    el('p', {}, el('b', { textContent: 'One cookie, no tracking.' }), ' HuntPlan uses a cookie only to keep you signed in. Your points and saved hunts can also be kept in this browser. ', el('a', { href: '/privacy-choices/', textContent: 'Privacy choices' })), ok);
  note.setAttribute('aria-label', 'Cookies');
  ok.addEventListener('click', () => { write(COOKIE_KEY, '1'); note.remove(); });
  (document.getElementById('footer') || document.body).before(note);
}

/* ------------------------------------------------------------- offline -- */

const off = el('p', { className: 'offline-note', hidden: true });
off.setAttribute('role', 'status');
if (header) header.append(off);
const tell = () => { off.hidden = navigator.onLine !== false; off.textContent = off.hidden ? '' : 'You’re offline. New results and saving to your account need a connection.'; };
addEventListener('offline', tell);
addEventListener('online', tell);
tell();
