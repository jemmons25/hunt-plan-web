// /link/ — "Use my Pro on the website" (docs/APP-LINK.md).
// The app opens /link/#rc=<RevenueCat app user ID>&s=<state>. The fragment never reaches the server or a Referer;
// it is removed from the address bar before anything else happens. If the visitor has to sign in first, the ID waits
// in sessionStorage (this tab only, 30 minutes) and is removed as soon as it is sent.

import { api, esc, getMe, clearMe, initHeader, focusEl, readJSONAttr } from './lib.js';

const KEY = 'hp_app_link';
const TTL_MS = 30 * 60 * 1000;
const ID_RE = /^\$RCAnonymousID:[0-9a-f]{32}$/;

/** The app's link data from the fragment (then removed from the address bar), or null when there is none. */
function takeFromFragment() {
  if (!location.hash || location.hash.length < 2) return null;
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.has('rc')) return null; // an ordinary in-page anchor (e.g. the skip link)
  history.replaceState(null, '', location.pathname + location.search);
  const rc = (params.get('rc') || '').trim().slice(0, 100);
  const s = (params.get('s') || '').trim().slice(0, 40);
  return { rc, s, at: Date.now() };
}

function stored() {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (v && typeof v.rc === 'string' && Date.now() - Number(v.at) < TTL_MS) return v;
  } catch { /* ignore */ }
  forget();
  return null;
}
function remember(v) { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode: in memory only */ } }
function forget() { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } }

let fromUrl = takeFromFragment();
if (fromUrl) { if (ID_RE.test(fromUrl.rc)) remember(fromUrl); else forget(); }

const root = document.getElementById('link-app');
initHeader();
if (root) start(root);
// The app can open a new link while this page is already open in the tab: only the fragment changes then.
addEventListener('hashchange', () => {
  const v = takeFromFragment();
  if (!v || !root) return;
  fromUrl = v;
  if (ID_RE.test(v.rc)) remember(v); else forget();
  start(root);
});

function appsFrom(el) {
  const v = readJSONAttr(el, 'data-apps', []);
  return Array.isArray(v) ? v : [];
}

function stateInfo(apps, s) {
  const v = String(s || '').toLowerCase();
  return apps.find((a) => a.slug === v || String(a.abbr || '').toLowerCase() === v) || null;
}

function card(title, html, kind = '') {
  return `<div class="empty-state hp-empty link-card${kind ? ` link-${kind}` : ''}"><h2 tabindex="-1">${esc(title)}</h2>${html}</div>`;
}

function show(html) {
  root.innerHTML = html;
  focusEl(root.querySelector('h2'));
}

async function start(el) {
  const apps = appsFrom(el);
  const pending = fromUrl || stored();
  fromUrl = null;
  if (!pending) {
    show(card('Open this page from the app', `<p>To use an app subscription here, open the app and tap <strong>Use my Pro on the website</strong> (needs an app version with that button). It opens this page with the code for your purchase.</p>
      <p><a class="btn btn-accent" href="/account/">Go to your account</a></p>`));
    return;
  }
  if (!ID_RE.test(pending.rc)) {
    forget();
    show(card('This link isn’t complete', '<p>The code from the app is missing or damaged. Open the app and tap <strong>Use my Pro on the website</strong> again.</p>', 'error'));
    return;
  }
  const info = stateInfo(apps, pending.s);
  const what = info ? `your ${esc(info.app)} subscription` : 'your app subscription';

  root.setAttribute('aria-busy', 'true');
  const me = await getMe();
  root.removeAttribute('aria-busy');
  if (!me) {
    const next = encodeURIComponent('/link/');
    show(card('Sign in to finish', `<p>Sign in to your HuntPlan website account, or create a free one, to use ${what} here. You’ll come straight back to this page.</p>
      <div class="hp-row" style="justify-content:center"><a class="btn btn-accent" href="/account/?next=${next}">Sign in</a>
      <a class="btn hp-btn-quiet" href="/account/?tab=signup&amp;next=${next}">Create a free account</a></div>
      <p class="small">The code from the app is kept in this browser tab for 30 minutes, then forgotten.</p>`));
    return;
  }
  await submit(pending, me, info, what);
}

async function submit(pending, me, info, what) {
  show(card('Checking your app subscription…', `<p>Linking ${what} to <strong>${esc(me.user.email)}</strong>.</p>`));
  root.setAttribute('aria-busy', 'true');
  forget(); // sent once; kept in memory only for "Try again"
  const r = await api('/api/link-app', { method: 'POST', body: { appUserId: pending.rc, state: pending.s || undefined } });
  root.removeAttribute('aria-busy');

  if (r.ok) {
    clearMe();
    const link = r.data.link || {};
    const states = Object.entries((r.data.access && r.data.access.states) || {}).filter(([, v]) => v === 'included').map(([k]) => k);
    const main = info || stateInfo(appsFrom(root), link.state);
    const unlocked = main && states.includes(main.slug) ? main : null;
    show(card(unlocked ? `${unlocked.name} is unlocked on the website` : 'Your app subscription is linked', `
      <p>${link.appName ? esc(link.appName) : 'Your app'}${link.store ? ` (${esc(link.store)})` : ''} is now linked to <strong>${esc(me.user.email)}</strong>.${r.data.moved ? ' It was linked to a different HuntPlan account before; it now belongs to this one.' : ''} Renewals carry over automatically.</p>
      <div class="hp-row" style="justify-content:center">
        ${unlocked ? `<a class="btn btn-accent" href="/${esc(unlocked.slug)}/hunts/">Browse ${esc(unlocked.name)} hunts</a>` : ''}
        <a class="btn hp-btn-quiet" href="/hunts/">Open the Hunt Explorer</a>
        <a class="btn hp-btn-quiet" href="/account/#apps">See linked apps</a>
      </div>`, 'success'));
    initHeader();
    return;
  }

  const code = r.data && r.data.code;
  const retry = '<p><button type="button" class="btn btn-accent" data-retry>Try again</button></p>';
  let html;
  if (r.unauthorized) {
    remember(pending);
    show(card('Your session ended', `<p>Sign in again to finish linking.</p><p><a class="btn btn-accent" href="/account/?next=${encodeURIComponent('/link/')}">Sign in</a></p>`, 'error'));
    return;
  }
  if (code === 'not_active') {
    html = card('No active subscription found', `<p>We couldn’t find an active subscription for this app purchase. If you subscribed, open the app and tap <strong>Restore Purchases</strong>, then tap <strong>Use my Pro on the website</strong> again.</p>
      <p class="small">Just subscribed? It can take a minute for the purchase to reach us.</p>${retry}`, 'error');
  } else if (code === 'invalid_id') {
    html = card('This link isn’t complete', '<p>Open the app and tap <strong>Use my Pro on the website</strong> again.</p>', 'error');
  } else if (code === 'too_many') {
    html = card('Too many linked apps', `<p>${esc(r.error)}</p><p><a class="btn btn-accent" href="/account/#apps">Manage linked apps</a></p>`, 'error');
  } else {
    html = card('We couldn’t link your app right now', `<p>${esc(r.error || 'Please try again.')}</p>${r.status === 429 ? '' : retry}`, 'error');
  }
  show(html);
  const b = root.querySelector('[data-retry]');
  if (b) b.addEventListener('click', () => submit(pending, me, info, what));
}
