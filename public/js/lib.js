// HuntPlan shared browser helpers. Vanilla ES module, no dependencies.
// Contract: docs/ARCHITECTURE.md ("Shared client helpers").

/* ------------------------------------------------------------------ API -- */

/**
 * Call the HuntPlan API. Never throws.
 * Resolves to { ok, status, data, error, unauthorized, offline }.
 *  - ok:true          → data is the parsed JSON body
 *  - unauthorized     → 401 (no or expired session)
 *  - offline          → network failure / API not reachable
 *  - error            → human-readable message (from the API's {error} when given)
 */
export async function api(path, { method = 'GET', body, signal, keepalive = false } = {}) {
  const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json' }, signal, keepalive };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, init);
  } catch (err) {
    if (err && err.name === 'AbortError') return { ok: false, aborted: true, status: 0, data: null, error: 'Cancelled' };
    return { ok: false, offline: true, status: 0, data: null, error: 'HuntPlan could not be reached. Check your connection and try again.' };
  }
  let data = null;
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    try { data = await res.json(); } catch { data = null; }
  }
  if (res.ok && type.includes('application/json')) return { ok: true, status: res.status, data, error: null };
  if (res.ok) {
    // A non-JSON 200 usually means the API is not deployed (static fallback page).
    return { ok: false, offline: true, status: res.status, data: null, error: 'Data unavailable' };
  }
  const message = (data && (data.error || data.message)) || defaultError(res.status);
  return {
    ok: false,
    status: res.status,
    data,
    error: typeof message === 'string' ? message : defaultError(res.status),
    unauthorized: res.status === 401,
    offline: res.status === 404 && !type.includes('application/json'),
  };
}

function defaultError(status) {
  if (status === 401) return 'Please sign in to continue.';
  if (status === 403) return 'Subscription required';
  if (status === 404) return 'Not found';
  if (status === 429) return 'Too many attempts. Please wait a moment and try again.';
  if (status >= 500) return 'Something went wrong on our side. Please try again shortly.';
  return 'Request failed. Please try again.';
}

// "This browser signed in here": lets pages with no account features ask for the session only when there may be
// one (public/js/header.js). It is a hint for the header label, never a check of access.
const SESSION_HINT = 'hp_signed_in';
function rememberSession(on) {
  try { if (on) localStorage.setItem(SESSION_HINT, '1'); else localStorage.removeItem(SESSION_HINT); } catch { /* storage blocked */ }
}
export function maybeSignedIn() {
  try { return localStorage.getItem(SESSION_HINT) === '1'; } catch { return false; }
}

let mePromise = null;
/** Current session: resolves to { user, access } or null when signed out / unavailable. */
export function getMe({ force = false } = {}) {
  if (force || !mePromise) {
    mePromise = api('/api/me').then((r) => {
      const me = r.ok && r.data && r.data.user ? r.data : null;
      if (me || r.unauthorized) rememberSession(!!me);
      return me;
    });
  }
  return mePromise;
}
export function clearMe() { mePromise = null; }

/** Collect a list from an API body that may be an array or { <key>: [] }. */
export function listFrom(data, ...keys) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  for (const k of keys) if (Array.isArray(data[k])) return data[k];
  return [];
}

/* ------------------------------------------------------------- escaping -- */

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** A link that opens a hunt's units on the state map over the page (js/unit-viewer.js, opened by header.js). */
export const unitMapLink = (slug, code, { cls = 'btn btn-sm hp-btn-quiet', name = '' } = {}) => `<a class="${cls}" href="/${esc(slug)}/map/" data-unit-map="${esc(slug)}" data-hunt="${esc(code)}">Unit map${name ? `<span class="visually-hidden">: ${esc(name)}</span>` : ''}</a>`;

/* ----------------------------------------------------------- formatters -- */

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
export { isNum };

export function fmtNum(n) {
  return isNum(n) ? n.toLocaleString('en-US') : '—';
}
export function fmtPct(p, digits = 0) {
  if (!isNum(p)) return '—';
  const v = p * 100;
  if (v > 0 && v < 1 && digits === 0) return '<1%';
  return `${v.toFixed(digits)}%`;
}
export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return esc(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
export function fmtSeason(start, end) {
  if (!start && !end) return 'Season dates not published';
  if (start && end) return `${fmtDate(start)} – ${fmtDate(end)}`;
  return fmtDate(start || end);
}
export const titleCase = (s) =>
  String(s ?? '').replace(/[-_]+/g, ' ').replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (m, a, c) => a + c.toUpperCase());

export const RESIDENCY_LABEL = { resident: 'Resident', nonresident: 'Nonresident', both: 'Resident & nonresident' };
export const fmtResidency = (r) => RESIDENCY_LABEL[r] || (r ? titleCase(r) : '—');

/** Normalize a hunt code for search: case-, space- and punctuation-insensitive. */
export const normCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/* --------------------------------------------------------- state config -- */

/** Read a JSON data attribute (e.g. data-states) without throwing. */
export function readJSONAttr(el, name, fallback) {
  const raw = el && el.getAttribute(name);
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

/** Infer the state slug from a hunt id `<state>-<year>-<code>` using known slugs. */
export function stateFromId(id, slugs) {
  const s = String(id || '');
  return [...slugs].sort((a, b) => b.length - a.length).find((slug) => s.startsWith(`${slug}-`)) || null;
}

/** Residency of a hunter profile for one state (home state wins when set). */
export function residencyFor(profile, state) {
  if (profile && profile.homeState) return profile.homeState === state ? 'resident' : 'nonresident';
  return (profile && profile.residency) || 'nonresident';
}

/** Points a hunter holds in one state: profiles store `{ [state]: { [species]: n } }`. */
export function pointsFor(profile, state) {
  const p = profile && profile.points && profile.points[state];
  return p && typeof p === 'object' ? { ...p } : {};
}

/* -------------------------------------------------------- paid fields -- */

// `tags` (how many tags a hunt has) is free (Joe, 2026-12) and is in the public /data JSON, so it never marks a
// hunt as paid.
const PAID_KEYS = ['applicants', 'successful', 'drawType', 'pointsDrawn', 'harvestSuccess', 'appOdds'];
/** True when the API sent paid fields for this hunt (never inferred from UI state). */
export const hasPaid = (h) => !!h && PAID_KEYS.some((k) => Object.prototype.hasOwnProperty.call(h, k) && h[k] !== undefined);

/** Normalize a GET /api/hunts body → { hunts, year, status, sources, entitled }. */
export function normalizeHunts(data) {
  const hunts = listFrom(data, 'hunts', 'items', 'results');
  const sources = {};
  const src = data && (data.sources || data.sourceRegistry);
  if (Array.isArray(src)) {
    for (const s of src) if (s && s.id) sources[s.id] = s;
  } else if (src && typeof src === 'object') {
    Object.assign(sources, src);
  }
  return {
    hunts,
    year: (data && (data.year || data.dataYear)) || (hunts[0] && hunts[0].year) || null,
    status: (data && data.status) || null,
    verifiedAt: (data && data.verifiedAt) || null,
    sources,
    entitled: data && typeof data.entitled === 'boolean' ? data.entitled : data && typeof data.paid === 'boolean' ? data.paid : null,
  };
}

/** Historical draw rate (successful ÷ applicants) for a residency, from real numbers only. */
export function drawRate(h, residency) {
  if (!hasPaid(h)) return null;
  const key = residency === 'resident' || residency === 'nonresident' ? residency : 'total';
  const a = h.applicants && h.applicants[key];
  const s = h.successful && h.successful[key];
  if (!isNum(a) || !isNum(s) || a <= 0) return null;
  return Math.min(1, s / a);
}

/* ------------------------------------------------------ status & toast -- */

/** Write a message into an aria-live status element. kind: info | success | error */
export function setStatus(el, message, kind = 'info') {
  if (!el) return;
  el.textContent = message || '';
  el.dataset.kind = kind;
  el.hidden = !message;
}

let toastRegion = null;
/** Short, polite, auto-dismissing notification. */
export function toast(message, kind = 'info') {
  if (!toastRegion) {
    toastRegion = document.createElement('div');
    toastRegion.className = 'hp-toasts';
    toastRegion.setAttribute('role', 'status');
    toastRegion.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastRegion);
  }
  const t = document.createElement('div');
  t.className = `hp-toast hp-toast-${kind}`;
  t.textContent = message;
  toastRegion.appendChild(t);
  setTimeout(() => t.remove(), 5000);
}

/* ----------------------------------------------------------- focus ------ */

/** Move focus to an element (adds tabindex=-1 to non-focusable targets). */
export function focusEl(el, { preventScroll = false } = {}) {
  if (!el) return;
  if (!el.matches('a[href],button,input,select,textarea,[tabindex]')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll });
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
export function focusFirst(root) {
  const el = root && root.querySelector(FOCUSABLE);
  if (el) el.focus();
}

/** Keep Tab inside `root` (for modal panels). Returns a function that removes the trap. */
export function trapFocus(root) {
  const onKey = (e) => {
    if (e.key !== 'Tab') return;
    const items = [...root.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !items.includes(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  root.addEventListener('keydown', onKey);
  return () => root.removeEventListener('keydown', onKey);
}

/* ---------------------------------------------------------- misc -------- */

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** A same-site path from ?next= (rejects absolute and protocol-relative URLs). */
export function safeNext(value, fallback = '/account/') {
  const v = String(value || '');
  // Browsers drop tabs and line breaks from an address, so "/<tab>/other.site" would leave this site.
  if (!/^\/(?![/\\])[^\u0000-\u001f\u007f]*$/.test(v)) return fallback;
  try { return new URL(v, location.origin).origin === location.origin ? v : fallback; } catch { return fallback; }
}

/** Sign-in link that returns to the current page. */
export const signInHref = () => `/account/?next=${encodeURIComponent(location.pathname + location.search)}`;

/** Reflect the session in the header button ("Sign in" → "Account"). */
export async function initHeader() {
  const cta = document.querySelector('.header-cta');
  if (!cta) return;
  const me = await getMe();
  if (me) {
    cta.textContent = 'Account';
    cta.setAttribute('href', '/account/');
  }
}

/** Lock message for paid data (never shows or hides real data with CSS). */
export function lockHTML(stateName, { compact = false } = {}) {
  const what = stateName ? `${esc(stateName)} draw odds, applicants and draw history` : 'Draw odds, applicants and draw history';
  return `<div class="hp-lock${compact ? ' hp-lock-compact' : ''}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>
    <div><strong>Subscription required</strong>${compact ? '' : `<span>${what} are included with a state subscription.</span>`}
    <a href="/pricing/">See plans</a></div>
  </div>`;
}

/** Shared empty / error state block. */
export function emptyHTML(title, text = '', pill = '') {
  return `<div class="empty-state hp-empty">${pill ? `<span class="pill pill-soon">${esc(pill)}</span>` : ''}<h2>${esc(title)}</h2>${text ? `<p>${text}</p>` : ''}</div>`;
}

/* ---------------------------------------------------- hunt data loader -- */

const huntCache = new Map();
/**
 * Load one state's hunts (cached per page view).
 * Resolves to { state, kind, hunts, year, sources, entitled, error }, where kind is
 *  'ok' | 'coming-soon' (no verified data) | 'unavailable' (API error / offline).
 */
export function loadHunts(state, year) {
  const key = `${state}|${year || ''}`;
  if (!huntCache.has(key)) {
    const qs = new URLSearchParams({ state });
    if (year) qs.set('year', year);
    huntCache.set(key, api(`/api/hunts?${qs}`).then((r) => {
      if (r.ok) {
        const n = normalizeHunts(r.data);
        const soon = !n.hunts.length || n.status === 'coming-soon';
        return { state, kind: soon ? 'coming-soon' : 'ok', ...n, error: null };
      }
      if (r.status === 404 && r.data) return { state, kind: 'coming-soon', hunts: [], sources: {}, year: null, entitled: null, error: null };
      huntCache.delete(key); // allow a retry later
      return { state, kind: 'unavailable', hunts: [], sources: {}, year: null, entitled: null, error: r.error };
    }));
  }
  return huntCache.get(key);
}

/* ------------------------------------------------------ compare store -- */

const COMPARE_KEY = 'hp_compare';
export const COMPARE_MAX = 4;
const compareList = (text) => {
  try { const v = JSON.parse(text || '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && x.id).slice(0, COMPARE_MAX) : []; } catch { return []; }
};
/** Hunts picked for comparison: [{ id, state }], kept in localStorage. A list from before (sessionStorage) is moved once. */
export function getCompare() {
  try {
    const old = sessionStorage.getItem(COMPARE_KEY);
    if (old !== null) {
      if (localStorage.getItem(COMPARE_KEY) === null) localStorage.setItem(COMPARE_KEY, JSON.stringify(compareList(old)));
      sessionStorage.removeItem(COMPARE_KEY);
    }
    return compareList(localStorage.getItem(COMPARE_KEY));
  } catch { return []; }
}
export function setCompare(list) {
  try { localStorage.setItem(COMPARE_KEY, JSON.stringify(list.slice(0, COMPARE_MAX))); sessionStorage.removeItem(COMPARE_KEY); } catch { /* storage blocked */ }
  if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('hp:compare'));
}
/** "slug/code" of a hunt in a link: { id: "w:montana:410-21" } or { id: "idaho-2026-1001" } → "montana/410-21", "idaho/1001". */
export function compareRef({ id, state }) {
  const s = String(id);
  const m = /^w:([a-z-]+):(.+)$/.exec(s) || /^([a-z-]+?)-\d{4}-(.+)$/.exec(s);
  return m ? `${m[1]}/${m[2]}` : `${state || ''}/${s}`;
}
export const compareHref = (list) => (list.length ? `/compare/?h=${list.map((x) => compareRef(x).split('/').map(encodeURIComponent).join('/')).join(',')}` : '/compare/');

/** Source label + link for a hunt, from the API's source registry when provided. */
export function sourceHTML(h, sources = {}) {
  const ids = Array.isArray(h.sourceIds) ? h.sourceIds : [];
  if (!ids.length) return '<span>Source unavailable</span>';
  return ids.map((id) => {
    const s = sources[id];
    if (s && s.url) return `<a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.title || s.publisher || id)}<span class="visually-hidden"> (opens in a new tab)</span></a>`;
    return `<a href="/sources/">${esc((s && s.title) || id)}</a>`;
  }).join(', ');
}

/* ------------------------------------------------------ state fallback -- */

/** Used only when a page did not render data-states (pages pass it from src/states.mjs). */
export const DEFAULT_STATES = [
  { slug: 'oregon', name: 'Oregon', hasPoints: true, species: ['Deer', 'Elk', 'Pronghorn', 'Bighorn sheep', 'Mountain goat'] },
  { slug: 'idaho', name: 'Idaho', hasPoints: false, species: ['Deer', 'Elk', 'Pronghorn', 'Moose', 'Bighorn sheep', 'Mountain goat'] },
  { slug: 'new-mexico', name: 'New Mexico', hasPoints: false, species: ['Elk', 'Deer', 'Pronghorn', 'Oryx', 'Bighorn sheep', 'Ibex', 'Barbary sheep'] },
];
export const statesFrom = (el) => {
  const v = readJSONAttr(el, 'data-states', null);
  return Array.isArray(v) && v.length ? v.filter((s) => s && s.slug) : DEFAULT_STATES;
};
