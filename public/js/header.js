// Every page: the header's menus, the color choice, and "Sign in" → "Account" when this browser has a session.
// Pages without account features skip the session request when nobody has signed in on this browser.
import { api, initHeader, maybeSignedIn } from './lib.js';
import { readStored } from './my-hunter.js';
import { LOCAL_PROFILE } from './western-plan-lib.js';
import { drawPersonBar } from './people-ui.js';
import './site-tools.js';

if (maybeSignedIn()) initHeader();

const header = document.querySelector('.site-header');
if (header) drawPersonBar(header);

// A new browser: the hunt pages, the header and the tools read this browser's copy of the people, so it is fetched once.
if (maybeSignedIn()) {
  let empty = false;
  try { empty = !localStorage.getItem(LOCAL_PROFILE) && sessionStorage.getItem('hp.people.read') !== '1'; } catch { /* blocked */ }
  if (empty) {
    api('/api/profile').then((r) => {
      if (!r.ok) return;
      try {
        sessionStorage.setItem('hp.people.read', '1');
        const { western } = r.data || {};
        if (readStored(western).status !== 'ok' || localStorage.getItem(LOCAL_PROFILE)) return;
        localStorage.setItem(LOCAL_PROFILE, JSON.stringify(western));
      } catch { return; }
      if (header) drawPersonBar(header);
    });
  }
}

/** The menus are links to /menu/ in the page; with JavaScript each becomes a button that opens its panel. */
function toButton(a, controls) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = a.className;
  b.append(...a.childNodes);
  b.setAttribute('aria-expanded', 'false');
  b.setAttribute('aria-controls', controls);
  a.replaceWith(b);
  return b;
}

if (header) {
  const phone = matchMedia('(max-width: 940px)');
  const groups = [...header.querySelectorAll('[data-nav]')].map((a) => {
    const panel = document.getElementById(a.dataset.nav);
    return { box: a.parentElement, panel, btn: toButton(a, panel.id) };
  });
  const menuLink = header.querySelector('[data-menu]');
  const nav = document.getElementById('site-nav');
  const menu = menuLink && nav ? toButton(menuLink, nav.id) : null;

  const setGroup = (g, on) => { g.box.classList.toggle('is-open', on); g.btn.setAttribute('aria-expanded', String(on)); };
  const closeGroups = (but) => groups.forEach((g) => { if (g !== but) setGroup(g, false); });
  const setMenu = (on) => {
    if (!menu) return;
    header.classList.toggle('menu-open', on);
    document.documentElement.classList.toggle('menu-lock', on);
    menu.setAttribute('aria-expanded', String(on));
  };
  const linksOf = (g) => [...g.panel.querySelectorAll('a[href]')];

  groups.forEach((g) => {
    g.btn.addEventListener('click', () => { const on = !g.box.classList.contains('is-open'); closeGroups(g); setGroup(g, on); });
    g.box.addEventListener('keydown', (e) => {
      if (phone.matches || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || e.target.closest('[data-theme-pick]')) return;
      e.preventDefault();
      const open = g.box.classList.contains('is-open');
      if (!open) { closeGroups(g); setGroup(g, true); }
      const links = linksOf(g);
      const at = links.indexOf(document.activeElement);
      const to = e.key === 'Home' ? 0 : e.key === 'End' ? links.length - 1
        : e.key === 'ArrowDown' ? (at + 1) % links.length : (at <= 0 ? links.length : at) - 1;
      links[to].focus();
    });
    // Tab past the last link, or a click elsewhere, closes the panel.
    g.box.addEventListener('focusout', (e) => { if (!phone.matches && e.relatedTarget && !g.box.contains(e.relatedTarget)) setGroup(g, false); });
  });
  if (menu) menu.addEventListener('click', () => setMenu(!header.classList.contains('menu-open')));

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const g = groups.find((x) => x.box.classList.contains('is-open'));
    if (g) { setGroup(g, false); g.btn.focus(); } else if (menu && header.classList.contains('menu-open')) { setMenu(false); menu.focus(); }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.nav-group')) closeGroups();
    if (header.classList.contains('menu-open') && !header.contains(e.target)) setMenu(false);
  });
  // Phone menu: focus leaving the header (Tab past the end) closes it, so focus is never behind the panel.
  header.addEventListener('focusout', (e) => { if (header.classList.contains('menu-open') && e.relatedTarget && !header.contains(e.relatedTarget)) setMenu(false); });
  phone.addEventListener('change', () => { closeGroups(); setMenu(false); });
}

const theme = window.hpTheme;
if (theme) {
  const picks = [...document.querySelectorAll('[data-theme-pick]')];
  const show = () => picks.forEach((p) => {
    p.hidden = false;
    p.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme.get())));
  });
  picks.forEach((p) => p.addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-set]');
    if (b) { theme.set(b.dataset.themeSet); show(); }
  }));
  show();
}

// "Open the unit map" on any page: the map opens over the page (js/unit-viewer.js). The link's own page is the
// fallback, and what a new tab opens.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-unit-map]');
  if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  import('./unit-viewer.js').then((m) => m.openUnitMap({ ...a.dataset, opener: a })).catch(() => { location.href = a.href; });
});
