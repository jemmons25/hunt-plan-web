// Account app — mounts on #account-app (/account/) and #reset-app (/account/reset/).
// Signed out: sign in / create account / forgot password.
// Signed in: My Access, apps linked, hunter profiles, saved hunts, sign out, delete account.

import {
  api, esc, getMe, clearMe, initHeader, statesFrom, listFrom, titleCase, setStatus, toast, focusEl,
  safeNext, residencyFor, stateFromId, emptyHTML, fmtDate,
} from './lib.js';
import { parseWesternSavedId, fromWesternRow, nextDeadline, deadlinesFor } from './finder-core.js';
import { importOffer, loadSaved, localSaved } from './hunt-saves.js';
import { initStatePicks } from './state-picks.js';
import { initPromo, initPromoOwner, promoFromUrl, promoLine } from './promo.js';
import { hunterFromMyPoints, readWholePoints } from './my-hunter.js';
import { readAge } from './western-plan-lib.js';
import { getYours } from './points-links.js';
import { forgetAccountParty } from './people-ui.js';
import { forgetAccountPlan } from './party-plan-store.js';

const accountRoot = document.getElementById('account-app');
const resetRoot = document.getElementById('reset-app');
const PASSWORD_MIN = 8;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
const ACCESS_LABEL = { included: 'Included', locked: 'Locked', 'coming-soon': 'Coming Soon' };

// Start only after the constants above exist: initReset() uses PASSWORD_MIN at once.
initHeader();
if (accountRoot) initAccount(accountRoot);
if (resetRoot) initReset(resetRoot);

/* ================================================================ auth == */

async function initAccount(root) {
  const states = statesFrom(root);
  const params = new URLSearchParams(location.search);
  root.setAttribute('aria-busy', 'true');
  const me = await getMe();
  root.removeAttribute('aria-busy');
  if (me) renderSignedIn(root, me, states);
  else renderSignedOut(root, states, params.get('tab') === 'signup' || promoFromUrl() ? 'up' : 'in');
}

function renderSignedOut(root, states, tab = 'in') {
  const next = safeNext(new URLSearchParams(location.search).get('next'), '');
  const here = localSaved().length;
  const promo = promoFromUrl();
  root.innerHTML = `
  ${promo ? `<p class="callout"><strong>You have promo code ${esc(promo)}.</strong> Create a free account or sign in, then select “Use code” to open every state.</p>` : ''}
  ${here ? `<p class="callout"><strong>${here} saved ${here === 1 ? 'hunt is' : 'hunts are'} in this browser.</strong> Sign in or create an account and you can add ${here === 1 ? 'it' : 'them'} to it. <a href="/dashboard/">See ${here === 1 ? 'it' : 'them'} on your dashboard</a></p>` : ''}
  <div class="acct-auth">
    <div class="acct-tabs" role="tablist" aria-label="Sign in or create an account">
      <button type="button" role="tab" id="acct-tab-in" aria-controls="acct-panel-in">Sign in</button>
      <button type="button" role="tab" id="acct-tab-up" aria-controls="acct-panel-up">Create account</button>
    </div>
    <div role="tabpanel" id="acct-panel-in" aria-labelledby="acct-tab-in" class="acct-panel">
      <form class="hp-form" data-form="login" novalidate>
        <h2 class="acct-h">Sign in to HuntPlan</h2>
        <label>Email<input type="email" name="email" autocomplete="email" required></label>
        <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
        <p class="hp-status" role="alert" hidden></p>
        <div class="hp-row"><button class="btn btn-accent" type="submit">Sign in</button>
        <button type="button" class="hp-link-btn" data-forgot>Forgot password?</button></div>
      </form>
    </div>
    <div role="tabpanel" id="acct-panel-up" aria-labelledby="acct-tab-up" class="acct-panel" hidden>
      <form class="hp-form" data-form="signup" novalidate>
        <h2 class="acct-h">Create your HuntPlan account</h2>
        <p class="small">One account works on the website and in every HuntPlan app.</p>
        <label>Email<input type="email" name="email" autocomplete="email" required></label>
        <label>Password<input type="password" name="password" autocomplete="new-password" minlength="${PASSWORD_MIN}" required aria-describedby="acct-pw-hint">
          <span id="acct-pw-hint" class="hf-hint">At least ${PASSWORD_MIN} characters.</span></label>
        <label class="hp-check hp-consent"><input type="checkbox" name="agree" required>
          <span>I agree to the <a href="/terms/" target="_blank" rel="noopener">Terms of Use</a> and have read the <a href="/privacy/" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>
        <p class="hp-status" role="alert" hidden></p>
        <button class="btn btn-accent" type="submit">Create account</button>
      </form>
    </div>
    <div id="acct-panel-forgot" class="acct-panel" hidden>
      <form class="hp-form" data-form="forgot" novalidate>
        <h2 class="acct-h" tabindex="-1">Reset your password</h2>
        <p class="small">Enter the email on your account. If it matches an account, we’ll send a link to choose a new password.</p>
        <label>Email<input type="email" name="email" autocomplete="email" required></label>
        <p class="hp-status" role="alert" hidden></p>
        <div class="hp-row"><button class="btn btn-accent" type="submit">Send reset link</button>
        <button type="button" class="hp-link-btn" data-back>Back to sign in</button></div>
      </form>
    </div>
  </div>`;

  const tabs = [...root.querySelectorAll('[role=tab]')];
  const panels = { in: root.querySelector('#acct-panel-in'), up: root.querySelector('#acct-panel-up'), forgot: root.querySelector('#acct-panel-forgot') };
  const show = (which, focus) => {
    for (const [k, p] of Object.entries(panels)) p.hidden = k !== which;
    tabs.forEach((t) => {
      const on = t.id === `acct-tab-${which}`;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on || (which === 'forgot' && t.id === 'acct-tab-in') ? 0 : -1;
    });
    if (focus === 'tab') root.querySelector(`#acct-tab-${which}`).focus();
    else if (focus === 'field') focusEl(panels[which].querySelector('h2'));
  };
  show(tab);

  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(t.id.endsWith('up') ? 'up' : 'in'));
    t.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      show(tabs[j].id.endsWith('up') ? 'up' : 'in', 'tab');
    });
  });
  root.querySelector('[data-forgot]').addEventListener('click', () => {
    const email = panels.in.querySelector('[name=email]').value;
    panels.forgot.querySelector('[name=email]').value = email;
    show('forgot', 'field');
  });
  root.querySelector('[data-back]').addEventListener('click', () => show('in', 'tab'));

  // On the auth block, not on root: root stays in the page after signing in and holds the hunter form then.
  root.querySelector('.acct-auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const kind = form.dataset.form;
    const status = form.querySelector('.hp-status');
    const fd = new FormData(form);
    const email = String(fd.get('email') || '').trim();
    const password = String(fd.get('password') || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(status, 'Enter a valid email address.', form.querySelector('[name=email]'));
    if (kind !== 'forgot' && !password) return fail(status, 'Enter your password.', form.querySelector('[name=password]'));
    if (kind === 'signup' && password.length < PASSWORD_MIN) return fail(status, `Use at least ${PASSWORD_MIN} characters for your password.`, form.querySelector('[name=password]'));
    if (kind === 'signup' && !fd.get('agree')) return fail(status, 'Please agree to the Terms of Use to create an account.', form.querySelector('[name=agree]'));

    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    setStatus(status, kind === 'forgot' ? 'Sending…' : 'Please wait…');
    const path = { login: '/api/auth/login', signup: '/api/auth/signup', forgot: '/api/auth/reset-request' }[kind];
    const r = await api(path, { method: 'POST', body: kind === 'forgot' ? { email } : { email, password } });
    btn.disabled = false;
    if (kind === 'forgot') {
      if (r.offline) return fail(status, r.error);
      setStatus(status, 'If an account exists for that email, a reset link is on its way. Check your spam folder if it hasn’t arrived in a few minutes.', 'success');
      return;
    }
    if (!r.ok) {
      const msg = r.status === 401 ? 'That email and password don’t match an account.' : r.status === 409 ? 'An account already exists for that email. Sign in instead.' : r.error;
      return fail(status, msg);
    }
    clearMe();
    if (next) { location.href = next; return; }
    const me = await getMe({ force: true });
    if (me) {
      renderSignedIn(root, me, states);
      toast(kind === 'signup' ? 'Account created. Welcome to HuntPlan.' : 'Signed in', 'success');
      initHeader();
    } else {
      fail(status, 'Signed in, but your account could not be loaded. Please refresh the page.');
    }
  });
}

function fail(status, message, field) {
  setStatus(status, message, 'error');
  if (field) field.focus();
}

/* =========================================================== signed in == */

function renderSignedIn(root, me, states) {
  const { user, access = {} } = me;
  const owner = access.source === 'owner';
  root.innerHTML = `
  <div class="acct">
    <div class="acct-top">
      <div><p class="eyebrow">Signed in</p><h2 class="acct-h">${esc(user.email)}</h2>
      ${user.createdAt ? `<p class="small">Member since ${esc(fmtDate(user.createdAt))}</p>` : ''}</div>
      <button type="button" class="btn btn-sm hp-btn-quiet" data-signout>Sign out</button>
    </div>
    <nav class="acct-nav" aria-label="Account sections">
      <a href="#my-access">My Access</a><a href="#promo">${owner ? 'Promo codes' : 'Promo code'}</a><a href="#apps">Apps linked</a><a href="#hunters">Hunters</a><a href="#saved">Saved hunts</a><a href="/five-year-plan/">Five-Year Plan</a><a href="#delete">Delete account</a>
    </nav>
    <section id="my-access" class="acct-section" aria-labelledby="my-access-h">
      <h2 id="my-access-h" class="acct-h2">My Access</h2>
      <div class="acct-access-box">${accessHTML(access, states)}</div>
    </section>
    <section id="my-states" class="acct-section" aria-labelledby="my-states-h"${access.picks ? '' : ' hidden'}>
      <h2 id="my-states-h" class="acct-h2">Choose your states</h2>
      <div class="acct-picks-box" aria-live="polite"></div>
    </section>
    <section id="promo" class="acct-section" aria-labelledby="promo-h">
      <h2 id="promo-h" class="acct-h2">${owner ? 'Promo codes for testers' : 'Promo code'}</h2>
      <div class="acct-promo"></div>
    </section>
    <section id="apps" class="acct-section" aria-labelledby="apps-h">
      <h2 id="apps-h" class="acct-h2">Apps linked</h2>
      <div class="acct-apps" aria-live="polite"><p class="small">Loading linked apps…</p></div>
    </section>
    <section id="hunters" class="acct-section" aria-labelledby="hunters-h">
      <h2 id="hunters-h" class="acct-h2">Hunters</h2>
      <p class="small">Add yourself, family members and hunting partners. Each hunter has their own residency and points. Points are what you enter — HuntPlan does not access agency accounts.</p>
      <div class="acct-hunters" aria-live="polite"><p class="small">Loading hunters…</p></div>
    </section>
    <section id="saved" class="acct-section" aria-labelledby="saved-h">
      <h2 id="saved-h" class="acct-h2">Saved hunts</h2>
      <div class="acct-import" hidden></div>
      <div class="acct-saved" aria-live="polite"><p class="small">Loading saved hunts…</p></div>
    </section>
    <section id="delete" class="acct-section acct-danger" aria-labelledby="delete-h">
      <h2 id="delete-h" class="acct-h2">Delete account</h2>
      ${deleteHTML()}
    </section>
  </div>`;

  root.querySelector('[data-signout]').addEventListener('click', async (e) => {
    e.target.disabled = true;
    const r = await api('/api/auth/logout', { method: 'POST' });
    if (!r.ok && !r.unauthorized) { e.target.disabled = false; toast(r.error || 'Could not sign out. Try again.', 'error'); return; }
    clearMe();
    forgetAccountParty();
    forgetAccountPlan();
    location.href = '/account/';
  });

  initApps(root.querySelector('.acct-apps'), root.querySelector('.acct-access-box'), states, me.appLinks);
  const promoBox = root.querySelector('.acct-promo');
  if (owner) initPromoOwner(promoBox);
  else {
    initPromo(promoBox, access, (a) => { root.querySelector('.acct-access-box').innerHTML = accessHTML(a, states); });
    if (promoFromUrl()) focusEl(promoBox.querySelector('input'));
  }
  if (access.picks) {
    initStatePicks(root.querySelector('.acct-picks-box'), (a) => {
      const box = root.querySelector('.acct-access-box');
      if (box) box.innerHTML = accessHTML(a, states);
    });
  }
  // Hunters feed the Five-Year Plan, so their point boxes use its states and the animals its points are kept by.
  let planStates = states;
  try { planStates = JSON.parse(root.dataset.hunterStates || 'null') || states; } catch { /* the usual list */ }
  initHunters(root.querySelector('.acct-hunters'), planStates);
  initSaved(root.querySelector('.acct-saved'), states);
  loadSaved().then((s) => importOffer(root.querySelector('.acct-import'), s, () => {
    const old = root.querySelector('.acct-saved');
    const box = old.cloneNode(false); // a fresh box, so the list's own listeners are not added twice
    old.replaceWith(box);
    initSaved(box, states);
  }));
  initDelete(root.querySelector('#delete'));
  if (location.hash) focusEl(root.querySelector(location.hash.replace(/[^#\w-]/g, '')), { preventScroll: false });
}

function accessHTML(access, states) {
  // Western states: their access is Access.western (all-states, their own state plan, or a 3-state pick).
  const western = access.western || {};
  const map = { ...(access.states || {}), ...western };
  for (const s of states) if (!(s.slug in map)) map[s.slug] = 'locked';
  const name = (slug) => (states.find((s) => s.slug === slug) || {}).name || titleCase(slug);
  const order = { included: 0, locked: 1, 'coming-soon': 2 };
  const rows = Object.entries(map).sort((a, b) => (order[a[1]] ?? 3) - (order[b[1]] ?? 3) || name(a[0]).localeCompare(name(b[0])));
  const unpaid = access.source === 'owner' || access.source === 'promo'; // nothing to manage in a store
  const anyLocked = rows.some(([, v]) => v === 'locked');
  return `<table class="table acct-access">
    <caption class="visually-hidden">State access for your account</caption>
    <thead><tr><th scope="col">State</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
    <tbody>${rows.map(([slug, v]) => `<tr>
      <th scope="row">${esc(name(slug))}</th>
      <td><span class="hp-access hp-access-${esc(v)}">${v === 'included' ? '✓ ' : v === 'locked' ? '🔒︎ ' : ''}${esc(ACCESS_LABEL[v] || titleCase(v))}</span></td>
      <td>${v === 'included' ? (unpaid ? `<span class="small">${access.promo ? 'Promo code' : 'Owner access'}</span>` : '<a href="/billing-help/">Manage subscription</a>') : v === 'locked' && slug in western ? '<a href="/pricing/">See plans</a>' : v === 'locked' ? `<a class="btn btn-sm btn-accent" href="/pricing/?state=${encodeURIComponent(slug)}">Unlock ${esc(name(slug))}</a>` : '<span class="small">Not yet available</span>'}</td>
    </tr>`).join('')}</tbody></table>
    <p class="small">${access.source === 'owner' ? 'This is a site owner account: every state is open without a subscription. ' : `${promoLine(access)} ${access.plan ? `Current plan: <strong>${esc(access.plan)}</strong>. ` : 'No active subscription. '}`}${anyLocked ? 'Locked states can be unlocked from <a href="/pricing/">Pricing &amp; plans</a>. Already subscribed in the app? <a href="#apps">Link your app subscription</a>. ' : ''}Subscriptions bought in the App Store or Google Play are managed there; see <a href="/billing-help/">Subscription &amp; billing help</a>. Access can take a minute to update after a purchase.</p>`;
}

/* --------------------------------------------------------- apps linked -- */
// App purchases linked with "Use my Pro on the website" (docs/APP-LINK.md). The full RevenueCat ID never reaches
// this page: each link has a short `ref` for unlinking and the last 6 characters of the ID for telling them apart.

async function initApps(box, accessBox, states, initial) {
  let links = Array.isArray(initial) ? initial : null;
  if (!links) {
    const r = await api('/api/link-app');
    if (!r.ok) { box.innerHTML = emptyHTML('Data unavailable', esc(r.error || 'Linked apps could not be loaded.')); return; }
    links = listFrom(r.data, 'links');
  }
  const howTo = 'In the app, tap <strong>Use my Pro on the website</strong> (needs an app version with that button). The same state unlocks here with no second subscription.';

  function render() {
    if (!links.length) {
      box.innerHTML = `<p class="small">No app subscriptions are linked to this account. Subscribed in the app? ${howTo}</p>`;
      return;
    }
    box.innerHTML = `<ul class="acct-saved-list">${links.map((l) => {
      const name = l.appName || (l.stateName ? `${l.stateName} app` : 'HuntPlan app');
      const label = `${name}${l.store ? ` · ${l.store}` : ''}`;
      return `<li><div><strong>${esc(label)}</strong>
        <span class="hp-access hp-access-${l.active ? 'included' : 'locked'}">${l.active ? '✓ Active' : 'Not active'}</span>
        <p class="small">Linked ${esc(fmtDate(l.linkedAt))}${l.lastCheckedAt ? ` · checked ${esc(fmtDate(l.lastCheckedAt))}` : ''} · app ID ending ${esc(l.idEnding || '')}${l.active ? '' : ' · unlocks again automatically if the subscription renews'}</p></div>
        <button type="button" class="btn btn-sm hp-btn-quiet" data-unlink="${esc(l.ref)}" aria-label="Unlink ${esc(label)}, app ID ending ${esc(l.idEnding || '')}">Unlink</button></li>`;
    }).join('')}</ul>
    <p class="small">Unlinking only removes access on this website; your subscription in the app is not changed. To link another phone, ${howTo.charAt(0).toLowerCase()}${howTo.slice(1)}</p>`;
  }

  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-unlink]');
    if (!b) return;
    if (!confirm('Unlink this app subscription? The states it unlocks on the website lock again. Your subscription in the app is not changed.')) return;
    b.disabled = true;
    const r = await api('/api/link-app', { method: 'DELETE', body: { ref: b.dataset.unlink } });
    if (!r.ok) { b.disabled = false; toast(r.unauthorized ? 'Your session ended. Sign in again.' : r.error || 'Could not unlink that app.', 'error'); return; }
    links = links.filter((l) => l.ref !== b.dataset.unlink);
    clearMe();
    if (r.data && r.data.access && accessBox) accessBox.innerHTML = accessHTML(r.data.access, states);
    render();
    toast('App unlinked', 'success');
    focusEl(box.querySelector('[data-unlink]') || box.closest('section').querySelector('h2'));
  });
  render();
}

/* ------------------------------------------------------------- hunters -- */

async function initHunters(box, states) {
  const r = await api('/api/profile');
  if (!r.ok) {
    box.innerHTML = emptyHTML('Data unavailable', esc(r.error || 'Hunter profiles could not be loaded.'));
    return;
  }
  let profiles = listFrom(r.data, 'profiles', 'hunters').map((p) => ({ points: {}, ...p }));
  let savedCount = profiles.length; // hunters stored on the account: removing the last one still needs a save
  // Home state and points kept on My Points: offered as the first hunter, saved only when the person says so.
  const mine = profiles.length ? null : hunterFromMyPoints(r.data && r.data.western, states);
  const pointStates = states.filter((s) => s.hasPoints);
  const noPointStates = states.filter((s) => !s.hasPoints);

  function render(focusIndex) {
    box.innerHTML = `
      <form class="acct-hunter-form" novalidate>
        ${profiles.length ? profiles.map((p, i) => hunterHTML(p, i)).join('') : noHuntersHTML()}
        <p class="hp-status" role="status" hidden></p>
        <div class="hp-row">
          <button type="button" class="btn btn-sm hp-btn-quiet" data-add>Add hunter</button>
          <button type="submit" class="btn btn-sm btn-accent"${profiles.length || savedCount ? '' : ' hidden'}>Save hunters</button>
        </div>
      </form>`;
    if (focusIndex !== undefined) {
      const fs = box.querySelectorAll('fieldset.acct-hunter');
      const target = fs[focusIndex] ? fs[focusIndex].querySelector('input') : box.querySelector('[data-add]');
      if (target) target.focus();
    }
  }

  function noHuntersHTML() {
    if (!mine) return '<p class="small">No hunters yet. Add yourself to get started.</p>';
    return `<p class="small">Your home state and points from <a href="/points/">My Points</a> are saved in your account. The Five-Year Plan uses its own list of hunters: add yourself with the same details, check them, then select “Save hunters”.</p>
      <div class="hp-row"><button type="button" class="btn btn-sm hp-btn-forest" data-add-mine>Add me from My Points</button></div>`;
  }

  function hunterHTML(p, i) {
    const id = `h${i}`;
    const home = p.homeState || '';
    const resText = states.map((s) => `${esc(s.name)}: ${residencyFor({ ...p, homeState: home || null, residency: p.residency }, s.slug) === 'resident' ? 'resident' : 'nonresident'}`).join(' · ');
    return `<fieldset class="acct-hunter" data-i="${i}">
      <legend>${esc(p.name || `Hunter ${i + 1}`)}</legend>
      <div class="hp-grid">
        <label>Name<input name="name" value="${esc(p.name || '')}" required autocomplete="off"></label>
        <label>Home state<select name="homeState">
          <option value="">Choose…</option>
          ${states.map((s) => `<option value="${esc(s.slug)}"${home === s.slug ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
          <option value="other"${home === 'other' ? ' selected' : ''}>Another state</option>
        </select></label>
        <label>Age (optional)<input name="age" type="number" min="0" max="120" inputmode="numeric" value="${esc(p.age ?? '')}"></label>
      </div>
      <p class="hf-hint" id="${id}-res">${home ? `Residency used for planning — ${resText}.` : 'Choose a home state so HuntPlan applies resident or nonresident rules in each state.'} Confirm residency rules with each agency.</p>
      ${pointStates.map((s) => `<fieldset class="acct-points"><legend>${esc(s.name)} preference points ${getYours(s.slug)}</legend>
        <div class="hp-grid hp-grid-points">${(s.species || []).map((sp) => {
          const key = `${s.slug}:${sp}`;
          const v = (p.points[s.slug] && typeof p.points[s.slug] === 'object' ? p.points[s.slug][sp] : undefined) ?? '';
          return `<label>${esc(sp)}<input type="number" min="0" max="99" step="1" inputmode="numeric" data-points="${esc(key)}" value="${esc(v)}"></label>`;
        }).join('')}</div></fieldset>`).join('')}
      ${noPointStates.length ? `<p class="hf-hint">${esc(noPointStates.map((s) => s.name).join(' and '))} ${noPointStates.length > 1 ? 'have' : 'has'} No Preference Point System, so there are no points to enter.</p>` : ''}
      <button type="button" class="hp-link-btn hp-danger-link" data-remove="${i}">Remove ${esc(p.name || 'this hunter')}</button>
    </fieldset>`;
  }

  /** The first box with an age or points that can't be right: { input, error }. Nothing is changed for the hunter. */
  function wrongBox() {
    for (const input of box.querySelectorAll('[name=age], [data-points]')) {
      const v = (input.name === 'age' ? readAge : readWholePoints)(input.value, input.validity.badInput);
      input.toggleAttribute('aria-invalid', false);
      if (!v.ok) { input.setAttribute('aria-invalid', 'true'); return { input, error: v.error }; }
    }
    return null;
  }

  function collect() {
    box.querySelectorAll('fieldset.acct-hunter').forEach((fs) => {
      const p = profiles[Number(fs.dataset.i)];
      p.name = fs.querySelector('[name=name]').value.trim();
      p.homeState = fs.querySelector('[name=homeState]').value || null;
      p.residency = p.homeState && p.homeState !== 'other' ? 'resident' : 'nonresident';
      const age = fs.querySelector('[name=age]').value;
      if (age === '') delete p.age; else p.age = Number(age);
      // Points are stored per state: { oregon: { Elk: 3 } } (engine contract).
      const pts = {};
      for (const [k, v] of Object.entries(p.points || {})) if (v && typeof v === 'object') pts[k] = { ...v };
      fs.querySelectorAll('[data-points]').forEach((inp) => {
        const [st, ...rest] = inp.dataset.points.split(':');
        const sp = rest.join(':');
        pts[st] ||= {};
        if (inp.value === '') delete pts[st][sp];
        else pts[st][sp] = Number(inp.value);
      });
      p.points = pts;
    });
  }

  box.addEventListener('change', (e) => {
    if (e.target.name === 'homeState') { collect(); const i = Number(e.target.closest('fieldset').dataset.i); render(); box.querySelectorAll('fieldset.acct-hunter')[i].querySelector('[name=homeState]').focus(); }
  });
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-add-mine]')) {
      profiles.push({ id: uid(), ...mine });
      render(0);
      return;
    }
    if (e.target.closest('[data-add]')) {
      collect();
      profiles.push({ id: uid(), name: '', residency: 'nonresident', homeState: null, points: {} });
      render(profiles.length - 1);
    }
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      collect();
      const i = Number(rm.dataset.remove);
      const name = profiles[i].name || 'this hunter';
      if (!confirm(`Remove ${name}? Their points and plans are removed when you save.`)) return;
      profiles.splice(i, 1);
      render(Math.max(0, i - 1));
      toast(`${name} removed — select “Save hunters” to keep this change.`);
    }
  });
  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = box.querySelector('.hp-status');
    const wrong = wrongBox();
    if (wrong) { setStatus(status, wrong.error, 'error'); wrong.input.focus(); return; }
    collect();
    const blank = profiles.findIndex((p) => !p.name);
    if (blank !== -1) { setStatus(status, 'Every hunter needs a name.', 'error'); box.querySelectorAll('fieldset.acct-hunter')[blank].querySelector('[name=name]').focus(); return; }
    setStatus(status, 'Saving…');
    const r = await api('/api/profile', { method: 'PUT', body: { profiles } });
    if (!r.ok) { setStatus(status, r.unauthorized ? 'Your session ended. Sign in again to save.' : r.error, 'error'); return; }
    const back = listFrom(r.data, 'profiles', 'hunters');
    if (back.length || !profiles.length) profiles = back.map((p) => ({ points: {}, ...p }));
    savedCount = profiles.length;
    render();
    setStatus(box.querySelector('.hp-status'), 'Hunters saved.', 'success');
  });

  render();
}

/* --------------------------------------------------------- saved hunts -- */

async function initSaved(box, states) {
  const r = await api('/api/saved-hunts');
  if (!r.ok) { box.innerHTML = emptyHTML('Data unavailable', esc(r.error || 'Saved hunts could not be loaded.')); return; }
  let items = listFrom(r.data, 'savedHunts', 'saved', 'items', 'hunts');
  const slugs = states.map((s) => s.slug);
  const name = (slug) => (states.find((s) => s.slug === slug) || {}).name || titleCase(slug || 'Other');

  // Oregon and Idaho hunts: the name from that year's public list.
  // Western hunts (w:<slug>:<code>): name, season and next deadline from that state's public Hunt Explorer list,
  // loaded once per state that has a saved hunt.
  const loadApp = async () => {
    const files = new Map(); // "<state>/<year>" → ids
    for (const it of items) {
      const id = String(it.huntId || it.id);
      const st = stateFromId(id, slugs);
      const m = !westernOf(it) && st && id.startsWith(`${st}-`) ? /^(\d{4})-/.exec(id.slice(st.length + 1)) : null;
      if (m) files.set(`${st}/${m[1]}`, true);
    }
    await Promise.all([...files.keys()].map(async (key) => {
      const doc = await publicList(`/data/${key}.json`);
      if (!doc) return; // list unavailable: the saved hunt shows its number and link only
      const rows = new Map(doc.hunts.map((h) => [h.id, h]));
      for (const it of items) it.hunt = rows.get(it.huntId || it.id) || it.hunt;
    }));
  };
  const western = new Map(); // id → finder-core record, or null when the hunt is not in the list
  const westernOf = (it) => {
    const id = it.huntId || it.id;
    return it.state && it.code ? { state: it.state, code: it.code } : parseWesternSavedId(id);
  };
  async function loadWestern() {
    const bySlug = new Map();
    for (const it of items) {
      const w = westernOf(it);
      if (w) (bySlug.get(w.state) || bySlug.set(w.state, []).get(w.state)).push([it.huntId || it.id, w.code]);
    }
    await Promise.all([...bySlug].map(async ([slug, ids]) => {
      const r = { index: await westernList(slug) };
      if (!r.index) return; // list unavailable: the saved hunt shows its code and link only
      const rows = r.index ? new Map(r.index.hunts.map((h) => [h.code, h])) : new Map();
      for (const [id, code] of ids) {
        const row = rows.get(code);
        western.set(id, row ? fromWesternRow(row, r.index, { slug, name: name(slug), agency: r.index.agency }) : null);
      }
    }));
  }
  const today = new Date().toISOString().slice(0, 10);
  const westernList = (slug) => publicList(`/data/w/${encodeURIComponent(slug)}/index.json`);
  async function publicList(path) {
    try {
      const res = await fetch(path, { headers: { Accept: 'application/json' } });
      const doc = res.ok ? await res.json() : null;
      return doc && Array.isArray(doc.hunts) ? doc : null;
    } catch { return null; }
  }
  function westernItem(it, st, w) {
    const id = it.huntId || it.id;
    const F = western.get(id);
    const href = `/${st}/hunts/${encodeURIComponent(w.code)}/`;
    const label = F ? `${F.code} — ${F.name}` : `Hunt ${w.code}`;
    let deadline = '';
    if (F) {
      const next = nextDeadline(F, '', today);
      const past = deadlinesFor(F, '').map((d) => d.close).pop();
      deadline = next ? ` · Apply by ${esc(fmtDate(next.close))}${next.closeTime ? ` ${esc(next.closeTime)}` : ''}${next.name ? ` (${esc(next.name)})` : ''}`
        : past ? ` · Last deadline ${esc(fmtDate(past))}` : ' · No application deadline printed';
    } else if (western.has(id)) deadline = ' · No longer in this year’s list';
    return `<li><div><a href="${esc(href)}">${esc(label)}</a>
      <span class="small">${F && F.year ? ` · Data year ${esc(F.year)}` : ''}${deadline}</span>${it.note ? `<p class="small">${esc(it.note)}</p>` : ''}</div>
      <button type="button" class="btn btn-sm hp-btn-quiet" data-unsave="${esc(id)}" aria-label="Remove ${esc(label)} from saved hunts">Remove</button></li>`;
  }

  function render() {
    if (!items.length) {
      box.innerHTML = `<p class="small">No saved hunts yet. Use “Save hunt” in the <a href="/hunts/">Hunt Explorer</a> and they’ll appear here and in your Five-Year Plan.</p>`;
      return;
    }
    const groups = {};
    for (const it of items) {
      const id = it.huntId || it.id;
      const w = westernOf(it);
      const st = (w && w.state) || it.state || (it.hunt && it.hunt.state) || stateFromId(id, slugs) || '';
      (groups[st] ||= []).push(it);
    }
    box.innerHTML = Object.entries(groups).map(([st, list]) => `<h3 class="acct-h3">${esc(name(st))}</h3>
      <ul class="acct-saved-list">${list.map((it) => {
        const id = it.huntId || it.id;
        const w = westernOf(it);
        if (w) return westernItem(it, st, w);
        const h = it.hunt || {};
        const m = !h.name && st && String(id).startsWith(`${st}-`) ? String(id).slice(st.length + 1).match(/^(\d{4})-(.+)$/) : null;
        const label = h.name ? `${h.huntCode ? `${h.huntCode} — ` : ''}${h.name}` : m ? `Hunt ${m[2]} (${m[1]} data)` : id;
        return `<li><div><a href="/hunts/?${new URLSearchParams({ state: st, hunt: id })}">${esc(label)}</a>
          ${h.year ? `<span class="small"> · Data year ${esc(h.year)}</span>` : ''}${it.note ? `<p class="small">${esc(it.note)}</p>` : ''}</div>
          <button type="button" class="btn btn-sm hp-btn-quiet" data-unsave="${esc(id)}" aria-label="Remove ${esc(label)} from saved hunts">Remove</button></li>`;
      }).join('')}</ul>`).join('');
  }
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-unsave]');
    if (!b) return;
    const id = b.dataset.unsave;
    b.disabled = true;
    const res = await api(`/api/saved-hunts?huntId=${encodeURIComponent(id)}`, { method: 'DELETE', body: { huntId: id } });
    if (!res.ok) { b.disabled = false; toast(res.error || 'Could not remove that hunt.', 'error'); return; }
    items = items.filter((x) => (x.huntId || x.id) !== id);
    render();
    toast('Removed from saved hunts', 'success');
    focusEl(box.querySelector('[data-unsave]') || box.closest('section').querySelector('h2'));
  });
  render();
  if (items.length) { await Promise.all([loadWestern(), loadApp()]); render(); }
}

/* -------------------------------------------------------------- delete -- */

function deleteHTML() {
  return `<div class="acct-delete">
    <p><strong>Deleting your account is permanent.</strong> It removes your HuntPlan account, hunter profiles, points you entered, saved hunts and plans. This cannot be undone.</p>
    <div class="callout"><strong>Deleting your account does not cancel a subscription.</strong> If you subscribed in the App Store or Google Play, cancel there first so you are not charged again. Cancelling a subscription keeps your account; deleting your account removes your data. See <a href="/billing-help/">Subscription &amp; billing help</a> and <a href="/delete-account/">how account deletion works</a>.</div>
    <form class="hp-form" data-delete novalidate>
      <label><span>Type <span class="hp-code">DELETE</span> to confirm</span><input name="confirm" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="acct-del-hint"></label>
      <span id="acct-del-hint" class="hf-hint">This deletes your account immediately on all devices.</span>
      <p class="hp-status" role="alert" hidden></p>
      <button type="submit" class="btn hp-btn-danger" disabled>Delete my account</button>
    </form>
  </div>`;
}

function initDelete(section) {
  const form = section.querySelector('[data-delete]');
  const input = form.querySelector('[name=confirm]');
  const btn = form.querySelector('[type=submit]');
  input.addEventListener('input', () => { btn.disabled = input.value.trim() !== 'DELETE'; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = form.querySelector('.hp-status');
    if (input.value.trim() !== 'DELETE') { setStatus(status, 'Type DELETE in capital letters to confirm.', 'error'); input.focus(); return; }
    btn.disabled = true;
    setStatus(status, 'Deleting your account…');
    const r = await api('/api/account/delete', { method: 'POST', body: { confirm: 'DELETE' } });
    if (!r.ok) {
      btn.disabled = false;
      setStatus(status, r.unauthorized ? 'Your session ended. Sign in again, then delete your account.' : `${r.error} If this keeps happening, email support from the address on your account.`, 'error');
      return;
    }
    clearMe();
    const app = section.closest('#account-app') || section;
    app.innerHTML = `<div class="empty-state hp-empty" role="status">
      <h2 tabindex="-1">Your account has been deleted</h2>
      <p>Your HuntPlan account, hunter profiles, saved hunts and plans were deleted and you have been signed out. Remember: a subscription bought in the App Store or Google Play continues until you cancel it there.</p>
      <p><a class="btn btn-accent" href="/">Return to HuntPlan</a></p>
    </div>`;
    focusEl(app.querySelector('h2'));
    const cta = document.querySelector('.header-cta');
    if (cta) cta.textContent = 'Sign in';
  });
}

/* =============================================================== reset == */

function initReset(root) {
  const token = new URLSearchParams(location.search).get('token');
  if (!token) {
    root.innerHTML = `<form class="hp-form" data-req novalidate>
      <h2 class="acct-h">Reset your password</h2>
      <p class="small">Enter the email on your account and we’ll send a reset link.</p>
      <label>Email<input type="email" name="email" autocomplete="email" required></label>
      <p class="hp-status" role="alert" hidden></p>
      <button class="btn btn-accent" type="submit">Send reset link</button>
      <p class="small"><a href="/account/">Back to sign in</a></p>
    </form>`;
    root.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const status = form.querySelector('.hp-status');
      const email = form.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(status, 'Enter a valid email address.', form.email);
      const r = await api('/api/auth/reset-request', { method: 'POST', body: { email } });
      if (r.offline) return fail(status, r.error);
      setStatus(status, 'If an account exists for that email, a reset link is on its way.', 'success');
    });
    return;
  }
  root.innerHTML = `<form class="hp-form" novalidate>
    <h2 class="acct-h">Choose a new password</h2>
    <label>New password<input type="password" name="password" autocomplete="new-password" minlength="${PASSWORD_MIN}" required aria-describedby="rs-hint"><span id="rs-hint" class="hf-hint">At least ${PASSWORD_MIN} characters.</span></label>
    <label>Confirm new password<input type="password" name="confirm" autocomplete="new-password" required></label>
    <p class="hp-status" role="alert" hidden></p>
    <button class="btn btn-accent" type="submit">Save new password</button>
  </form>`;
  const form = root.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = form.querySelector('.hp-status');
    const password = form.password.value;
    if (password.length < PASSWORD_MIN) return fail(status, `Use at least ${PASSWORD_MIN} characters.`, form.password);
    if (password !== form.confirm.value) return fail(status, 'The passwords don’t match.', form.confirm);
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    const r = await api('/api/auth/reset', { method: 'POST', body: { token, password } });
    btn.disabled = false;
    if (!r.ok) {
      return fail(status, r.status === 400 || r.status === 410 || r.status === 404 ? 'This reset link is invalid or has expired. Request a new one from the sign-in page.' : r.error);
    }
    history.replaceState(null, '', location.pathname);
    root.innerHTML = `<div class="empty-state hp-empty" role="status"><h2 tabindex="-1">Password updated</h2><p>You can now sign in with your new password.</p><p><a class="btn btn-accent" href="/account/">Sign in</a></p></div>`;
    focusEl(root.querySelector('h2'));
  });
}
