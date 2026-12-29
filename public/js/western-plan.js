// Western planner: mounts on #western-plan (data-states='[{slug, st, name, ready}]').
//
// The app repo's planner engine (/engine/western/, copied unchanged by scripts/sync-western-planner.mjs) runs here
// on each state's inputs (src/plan-emit.mjs): /data/w/<slug>/planner/meta.json and pub-<group>-<n>.json for
// everyone, and for subscribers the paid parts from /api/w/planner (odds, draw history, paid hunt features).
// engine/western/adapter.js joinBundle puts them back together. Without the paid parts the engine sees no odds
// and no history, so every chance, years-until and earlier year is shown locked (never "not published").
// Every label the engine returns (computed_label, costLabel, RANK_LABEL, not_a_forecast) is shown as it is.
//
// The profile (hunters, home states, weapons, points in every state's own point systems, party, preferences) is
// the engine's WHP-PROFILE. It is kept in this browser (localStorage) for everyone, and in the account
// (PUT /api/profile { western }) when signed in. Import and export as a WHP-PROFILE text code.

import { api, esc, unitMapLink, getMe, initHeader, setStatus, toast, focusEl, signInHref } from './lib.js';
import * as E from '/engine/western/index.js';
import { joinBundle, groupOf, groupsForProfile } from '/engine/western/adapter.js';
import {
  LOCAL_PROFILE, LOCAL_SETTINGS, KIND_WORDS, MAX_HUNTERS, LONG_YEARS, US_STATES,
  stateAccess, partUrls, mergeParts, huntHref, reasonsShown, splitLong, pointInputs, sameNames, withPoint, readPointValue,
  PARTY_METHOD, partyRuleWords, partySizes, partySizeWords, readAge, startStates, upcomingFirst,
} from './western-plan-lib.js';
import { drawCalendar, drawWindows, huntCostChart, planPreview, pointFeeChart, stateCostChart, timelineChart, timelineRows } from './planner-charts.js';
import { compactDraw, nextDates, seriesOf, whenHTML } from './species-dates.js';
import { shortDate } from './deadlines-core.js';
import { plainGaps, plainText } from './plain-text.js';
import { withoutPerson } from './people.js';
import { UNSENT_PROFILE, createSync, mergeProfile, sharePerson } from './two-devices.js';
import { openParty } from './people-ui.js';
import { publicFile, savedIdOf } from './hunt-picker.js';
import { loadSaved, toggleSaved } from './hunt-saves.js';
import { getYours } from './points-links.js';
import { licenseBundle, licenseProfile } from './point-types.js';
import { antlerlessOnly, hasTagPrice, insteadOf, mixSuggestions, pricesByDraw, readyBundle } from './western-plan-lib.js';

const readLocal = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
const writeLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const STYLE_WORDS = { trophy: 'Trophy', opportunity: 'Opportunity', balanced: 'Balanced' };
const RES_WORDS = { R: 'Resident', NR: 'Nonresident' };
const jsonCache = new Map();

async function getJson(url) {
  if (!jsonCache.has(url)) {
    jsonCache.set(url, fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(async (res) => {
      const type = res.headers.get('content-type') || '';
      if (!res.ok || !type.includes('json')) return { ok: false, status: res.status, data: null };
      return { ok: true, status: res.status, data: await res.json() };
    }).catch(() => ({ ok: false, status: 0, data: null })));
  }
  const r = await jsonCache.get(url);
  if (!r.ok) jsonCache.delete(url);
  return r;
}

async function init(root) {
  initHeader();
  const states = JSON.parse(root.dataset.states || '[]');
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const bySt = Object.fromEntries(states.map((s) => [s.st, s]));
  root.setAttribute('aria-busy', 'true');
  root.innerHTML = '<p class="small" role="status">Loading the planner…</p>';

  const [me, indexRes] = await Promise.all([getMe(), getJson('/data/w/planner.json')]);
  const index = indexRes.ok ? indexRes.data : { states: {} };
  const ready = states.filter((s) => index.states && index.states[s.slug]);
  const signedIn = !!me;

  // Profile: the account's copy when signed in, else this browser's.
  let profile = null;
  let accountNote = '';
  let read = null;
  if (signedIn) {
    const r = await api('/api/profile');
    read = r;
    if (r.ok && r.data && r.data.western) profile = r.data.western;
    else if (!r.ok) accountNote = r.error || 'Your saved planner profile could not be loaded.';
  }
  if (!profile) profile = readLocal(LOCAL_PROFILE, null);
  const checked = profile ? E.validateProfile(profile) : { profile: null, problems: [] };
  profile = checked.profile && !checked.problems.length ? checked.profile : E.createProfile();
  if (!profile.hunters.length) E.addHunter(profile, { name: 'Me', home_state: null, weapons: ['rifle'] });
  // This page changes the profile in place, so what it changed since the last read is worked out by comparing (mergeProfile).
  // Not readable just now: saved only if the account has none, else only this page's changes are made on the one it has.
  let merged = false;
  const sync = createSync({
    put: (western, baseVersion, leaving) => api('/api/profile', { method: 'PUT', body: { western, baseVersion }, keepalive: !!leaving }),
    from: (d) => ({ record: d.western, version: d.westernUpdatedAt }),
    get: () => profile,
    set: (p) => { profile = E.validateProfile(p).profile; writeLocal(LOCAL_PROFILE, profile); merged = true; },
    merge: mergeProfile,
    kept: { key: UNSENT_PROFILE, read: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, write: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } }, ours: (box, there) => sharePerson(box.base, there) },
  });
  if (signedIn) {
    const none = read.ok && !(read.data && read.data.western);
    profile = sync.open(none ? null : profile, read.ok ? (read.data || {}).westernUpdatedAt : null) || profile;
  }
  // Nothing is ticked that nobody chose: only the home state and the states with points (My Points).
  const settings = { states: startStates(ready, profile.hunters), party: profile.parties.length > 0, ...readLocal(LOCAL_SETTINGS, {}) };
  // On a new browser the states come from the account, where the last plan left them.
  if (!readLocal(LOCAL_SETTINGS, null)) {
    const saved = ((profile.preferences || {}).travel || {}).states || [];
    if (saved.length) settings.states = ready.filter((s) => saved.includes(s.st)).map((s) => s.slug);
  }
  settings.states = (settings.states || []).filter((s) => index.states && index.states[s]);
  root.removeAttribute('aria-busy');

  const metas = new Map();
  async function meta(slug) {
    if (!metas.has(slug)) {
      const r = await getJson(`/data/w/${slug}/planner/meta.json`);
      if (r.ok) metas.set(slug, r.data);
      else return null;
    }
    return metas.get(slug);
  }
  await Promise.all(settings.states.map(meta));

  // Open and closed boxes stay as the hunter left them when the form is drawn again.
  const boxes = {};
  function kept(key, open) { return (boxes[key] ?? open) ? ' open' : ''; }
  root.addEventListener('toggle', (e) => { const k = e.target.dataset && e.target.dataset.keep; if (k) boxes[k] = e.target.open; }, true);

  let last = null;
  render();

  /* ------------------------------------------------------------------ setup -- */

  function speciesChoices() {
    const counts = new Map();
    for (const slug of settings.states) {
      const s = index.states[slug];
      for (const [g, x] of Object.entries((s && s.groups) || {})) counts.set(g, (counts.get(g) || 0) + (x.hunts || 0));
    }
    const order = E.BIG_GAME_GROUPS;
    return [...counts.entries()].sort((a, b) => {
      const ia = order.indexOf(a[0]); const ib = order.indexOf(b[0]);
      if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      return a[0].localeCompare(b[0]);
    });
  }

  function render() {
    const prefs = profile.preferences;
    root.innerHTML = `
    <div class="pl wp">
      ${signedIn ? '' : `<div class="callout pl-local" role="note"><strong>Saved in this browser.</strong> Your hunters and points stay on this device. <a href="${esc(signInHref())}">Sign in or create an account</a> to keep them in your account too.</div>`}
      ${accountNote ? `<div class="callout hp-warn" role="alert">${esc(accountNote)}</div>` : ''}
      <div class="wp-start${last ? ' is-built' : ''}">
      <details class="wp-edit" data-keep="form"${kept('form', true)}><summary>Edit your states, hunters and choices</summary>
      <form class="pl-setup" novalidate>
        <fieldset class="pl-box"><legend>1. Where do you want to hunt?</legend>
          <div class="hp-checks wp-chips">${states.map((s) => {
            const on = index.states && index.states[s.slug];
            return `<label class="hp-check"><input type="checkbox" name="state" value="${esc(s.slug)}"${settings.states.includes(s.slug) ? ' checked' : ''}${on ? '' : ' disabled'}> ${esc(s.name)}${on ? '' : ' <span class="pill pill-soon">Data Coming Soon</span>'}</label>`;
          }).join('')}</div>
          <p class="hf-hint">Oregon has its own planner: <a href="/five-year-plan/">plan Oregon in the Five-Year Plan</a>.</p>
        </fieldset>
        <fieldset class="pl-box"><legend>2. What do you want to hunt?</legend>
          <p class="hf-hint" id="wp-sp-hint">Pick at least one. The number is how many hunts your states list.</p>
          ${speciesHTML()}
          <details class="wp-more" data-keep="more"${kept('more', false)}><summary>Months, budget and plan style</summary>
          <p class="wp-sub" id="wp-months-h">Months you can hunt</p>
          <div class="hp-checks wp-chips wp-months" role="group" aria-labelledby="wp-months-h">${E.MONTH_LABELS.map((m, i) => `<label class="hp-check"><input type="checkbox" name="month" value="${i + 1}"${prefs.months.includes(i + 1) ? ' checked' : ''}> ${esc(m)}</label>`).join('')}</div>
          <div class="hp-grid">
            <label>Trophy or opportunity<select name="style">${E.HUNT_STYLES.map((s) => `<option value="${esc(s)}"${prefs.style === s ? ' selected' : ''}>${esc(STYLE_WORDS[s] || s)}</option>`).join('')}</select></label>
            <label>How sure you want to be<select name="certainty">${E.CERTAINTY_STYLES.map((c) => `<option${prefs.certainty === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
            <label>Yearly budget, all states ($)<input name="budget" type="number" min="0" max="1000000" step="1" inputmode="numeric" value="${prefs.budget_per_year ?? ''}"></label>
          </div>
          <label class="wp-strategy">Plan style<select name="strategy">${E.STRATEGIES.map((s) => `<option value="${esc(s.key)}"${prefs.strategy === s.key ? ' selected' : ''}>${esc(s.title)}: ${esc(s.text)}</option>`).join('')}</select></label>
          </details>
        </fieldset>
        <fieldset class="pl-box"><legend>3. Who is hunting?</legend>
          ${profile.hunters.map((h, i) => hunterHTML(h, i)).join('')}
          <div class="hp-row">
            ${profile.hunters.length < MAX_HUNTERS ? '<button type="button" class="btn btn-sm hp-btn-quiet" data-add-hunter>Add a hunter</button>' : ''}
            ${profile.hunters.length > 1 ? `<label class="hp-check"><input type="checkbox" name="party"${settings.party ? ' checked' : ''}> Plan us as one party (apply together where the state allows it)</label>` : ''}
          </div>
          ${profile.hunters.length > 1 ? `<div class="wp-party" role="status">${settings.party ? partySizeHTML() : ''}</div>` : ''}
        </fieldset>
        <div class="hp-row">
          <button type="submit" class="btn btn-accent">Build my plan</button>
          <button type="button" class="hp-link-btn" data-export>Copy my profile code</button>
          <button type="button" class="hp-link-btn" data-import-open>Import a code</button>
        </div>
        <div class="wp-code" data-code-box hidden>
          <label>Profile code<textarea rows="4" data-code spellcheck="false" autocomplete="off"></textarea></label>
          <p class="hf-hint">Paste a Western HuntPlan code (WHP-PROFILE) or an OR HuntPlan points code (ORHP-POINTS), then import it.</p>
          <div class="hp-row"><button type="button" class="btn btn-sm hp-btn-forest" data-import>Import</button><button type="button" class="hp-link-btn" data-code-close>Close</button></div>
        </div>
      </form></details>
      ${last ? '' : planPreview()}
      </div>
      <p class="pl-status hp-status" role="status" aria-live="polite" hidden></p>
      <div class="pl-out wp-out"></div>
    </div>`;
    if (last) renderPlan(last);
  }

  /** Big game first; birds, furbearers and small game behind one tap, open when one of them is picked. */
  function speciesHTML() {
    const picked = profile.preferences.species;
    const all = speciesChoices();
    if (!all.length) return '<span class="small">Choose a state first.</span>';
    const chip = ([g, n]) => `<label class="hp-check"><input type="checkbox" name="species" value="${esc(g)}"${picked.includes(g) ? ' checked' : ''}> ${esc(g)} <span class="small">(${n.toLocaleString('en-US')})</span></label>`;
    const big = all.filter(([g]) => E.BIG_GAME_GROUPS.includes(g));
    const rest = all.filter(([g]) => !E.BIG_GAME_GROUPS.includes(g));
    return `<div class="hp-checks wp-chips" role="group" aria-label="Big game and turkey" aria-describedby="wp-sp-hint">${big.map(chip).join('')}</div>
      ${rest.length ? `<details class="wp-more" data-keep="species"${kept('species', rest.some(([g]) => picked.includes(g)))}><summary>Birds, small game and other species (${rest.length})</summary><div class="hp-checks wp-chips">${rest.map(chip).join('')}</div></details>` : ''}`;
  }

  function hunterHTML(h, i) {
    const id = esc(h.id);
    const wanted = profile.preferences.species;
    const held = Object.values(h.points || {}).flatMap(Object.values).reduce((n, v) => n + (v && typeof v === 'object' ? Object.keys(v).length : 1), 0);
    const pointsHTML = settings.states.map((slug) => {
      const m = metas.get(slug);
      if (!m) return '';
      const res = E.residencyFor(h, m.st);
      const inputs = sameNames(pointInputs(m, h, res, wanted, E.speciesMatches, todayIso()));
      const kinds = [...new Set(((m.planner && m.planner.point_systems) || []).map((s) => s.kind))];
      const none = kinds.every((k) => k === 'none');
      return `<fieldset class="acct-points wp-points"><legend>${esc(bySlug[slug].name)} <span class="small">(${esc(RES_WORDS[res] || res)})</span>${inputs.length ? ` ${getYours(slug)}` : ''}</legend>
        ${inputs.length ? `<div class="hp-grid hp-grid-points">${inputs.map((x) => `<label>${x.label ? esc(x.label) : `${esc(x.system.agency_name || x.system.system_id)}${x.sameName ? ` (${esc(x.sameName)})` : ''}${x.species ? `: ${esc(x.species)}` : ''}`}
          <span class="hf-hint">${esc(KIND_WORDS[x.system.kind] || x.system.kind)}</span>
          <input type="text" inputmode="decimal" autocomplete="off" value="${x.value ?? ''}" placeholder="Not entered" data-points data-hunter="${id}" data-st="${esc(m.st)}" data-sys="${esc(x.system.system_id)}" data-sp="${esc(x.species || '')}"></label>`).join('')}</div>`
          : `<p class="small">${none ? `${esc(m.agency)} draws without points.` : 'No point system here for the species you picked.'}</p>`}
      </fieldset>`;
    }).join('');
    return `<div class="wp-hunter" data-hunter-box="${id}">
      <div class="hp-grid">
        <label>Name<input name="h-name" data-hunter="${id}" value="${esc(h.name)}" maxlength="60" autocomplete="off"></label>
        <label>Home state<select name="h-home" data-hunter="${id}"><option value="">Choose…</option>${US_STATES.map(([c, n]) => `<option value="${c}"${h.home_state === c ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <label>Age (optional)<input name="h-age" data-hunter="${id}" type="number" min="0" max="120" step="1" inputmode="numeric" value="${h.age ?? ''}"></label>
      </div>
      <div class="hp-checks wp-chips" role="group" aria-label="Weapons">
        ${E.WEAPONS.map((w) => `<label class="hp-check"><input type="checkbox" name="h-weapon" data-hunter="${id}" value="${esc(w)}"${h.weapons.includes(w) ? ' checked' : ''}> ${esc(w)}</label>`).join('')}
      </div>
      <div class="hp-checks">
        <label class="hp-check"><input type="checkbox" name="h-youth" data-hunter="${id}"${h.youth ? ' checked' : ''}> Youth hunter</label>
        <label class="hp-check"><input type="checkbox" name="h-alien" data-hunter="${id}"${h.nonresident_alien ? ' checked' : ''}> Not a U.S. citizen</label>
        ${profile.hunters.length > 1 ? `<button type="button" class="hp-link-btn hp-danger-link" data-remove-hunter="${id}">Remove ${esc(h.name || `hunter ${i + 1}`)}</button>` : ''}
      </div>
      ${h.home_state ? '' : '<p class="hf-hint">Choose a home state so each state reads you as a resident or a nonresident.</p>'}
      <details class="wp-points-box" data-keep="points-${id}"${kept(`points-${h.id}`, i === 0 && wanted.length > 0 && !matchMedia('(max-width: 700px)').matches)}><summary>Points held: ${esc(h.name || 'Hunter')} <span class="small">(${held ? `${held} entered` : 'none entered yet'})</span></summary>
        <p class="hf-hint">Leave a box blank if you don’t know it. Blank is “not entered”, never zero.</p>
        ${pointsHTML || '<p class="small">Choose a state to enter points.</p>'}
      </details>
    </div>`;
  }

  /** Each state's party limit for the animals picked, with a warning where this party is too big. Free. */
  function partyLimits() {
    const size = profile.hunters.length;
    return settings.states.map((slug) => ({ name: bySlug[slug].name, slug, rows: metas.get(slug) ? partySizes(metas.get(slug), profile.preferences.species, size, E) : [] })).filter((x) => x.rows.length);
  }
  function partySizeHTML() {
    const size = profile.hunters.length;
    const all = partyLimits();
    if (!all.length) return '<p class="hf-hint">Pick your states and animals to see how many hunters each state lets apply together.</p>';
    const over = all.map((x) => ({ ...x, rows: x.rows.filter((r) => r.over) })).filter((x) => x.rows.length);
    const line = (x) => `<li><strong>${esc(x.name)}:</strong> ${esc(partySizeWords(x.rows))}. <a href="/${esc(x.slug)}/draws/">Draw rules</a></li>`;
    return `${over.length ? `<div class="callout hp-warn"><strong>Your party of ${size} is too big for ${esc(over.map((x) => x.name).join(', '))}.</strong> Split into smaller groups or apply alone there.</div>` : ''}
      <p class="wp-sub">Most hunters on one application</p><ul class="small wp-party-list">${all.map(line).join('')}</ul>`;
  }

  function hunterOf(id) { return profile.hunters.find((h) => h.id === id); }

  function update(id, changes) {
    try { E.updateHunter(profile, id, changes); } catch (err) { toast(err.message, 'error'); return false; }
    persist();
    return true;
  }

  /** A message right under the box, which stays as typed until it is put right. Nothing wrong is ever saved. */
  function fieldError(input, text) {
    const label = input.closest('label');
    let p = label.querySelector('.wp-field-error');
    if (!text) { if (p) p.remove(); input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); return; }
    if (!p) { p = document.createElement('span'); p.className = 'wp-field-error'; p.id = `wp-err-${Math.random().toString(36).slice(2, 8)}`; p.setAttribute('role', 'alert'); label.append(p); }
    p.textContent = text;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', p.id);
  }

  function readPrefs() {
    const form = root.querySelector('.pl-setup');
    const fd = new FormData(form);
    const budget = String(fd.get('budget') || '').replace(/[$,\s]/g, '');
    if (budget !== '' && !/^\d+(\.\d+)?$/.test(budget)) { toast('Enter the budget as a dollar amount, such as 500, or leave it empty.', 'error'); return false; }
    try {
      E.setPreferences(profile, {
        // No boxes are drawn until a state is picked: the animals already saved stay.
        species: form.querySelector('[name=species]') ? fd.getAll('species').map(String) : (profile.preferences || {}).species || [],
        travel: { ...((profile.preferences || {}).travel || {}), states: ready.filter((s) => settings.states.includes(s.slug)).map((s) => s.st) },
        months: fd.getAll('month').map(Number),
        style: String(fd.get('style') || 'balanced'),
        certainty: String(fd.get('certainty') || 'Moderate 75%+'),
        strategy: String(fd.get('strategy') || 'Balanced 5-Year'),
        budget_per_year: budget === '' ? null : Number(budget),
      });
    } catch (err) { toast(err.message, 'error'); return false; }
    settings.party = !!fd.get('party');
    syncParty();
    persist();
    return true;
  }

  function syncParty() {
    const ids = profile.hunters.map((h) => h.id);
    if (settings.party && ids.length > 1) profile.parties = [{ id: (profile.parties[0] && profile.parties[0].id) || 'party-1', name: 'My party', hunter_ids: ids, note: null }];
    else profile.parties = [];
  }

  let saveTimer = null;
  function persist() {
    profile.updated_utc = new Date().toISOString();
    writeLocal(LOCAL_PROFILE, profile);
    writeLocal(LOCAL_SETTINGS, settings);
    if (!signedIn) return;
    sync.add((there) => mergeProfile(sync.base(), profile, there));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveAccount, 1200);
  }

  async function saveAccount() {
    merged = false;
    const before = profile.hunters.map((h) => h.id);
    const r = await sync.push();
    if (merged && !root.querySelector('.pl-out[aria-busy="true"]')) {
      // The boxes on the page still show what was there before: drawn again, keeping the one being typed in.
      const boxesNow = () => [...root.querySelector('.pl-setup').elements];
      const i = boxesNow().indexOf(document.activeElement);
      const was = i < 0 ? null : boxesNow()[i];
      if (before.some((id) => !hunterOf(id))) last = null; // the plan on the page was built with them
      render();
      const el = was && boxesNow()[i];
      if (el && el.name === was.name && el.dataset.hunter === was.dataset.hunter) { if (/^(text|number)$/.test(el.type)) el.value = was.value; el.focus(); }
      toast('Changes made on another device were added here.', 'info');
    }
    const status = root.querySelector('.pl-status');
    if (!r.ok) setStatus(status, r.unauthorized ? 'Your session ended. Sign in again to save to your account; your entries are kept in this browser.' : `Not saved to your account: ${r.error}`, 'error');
  }

  /* ------------------------------------------------------------------ build -- */

  async function build() {
    if (!readPrefs()) return;
    const status = root.querySelector('.pl-status');
    const out = root.querySelector('.pl-out');
    const wrong = root.querySelector('.pl-setup [aria-invalid="true"]');
    if (wrong) { setStatus(status, 'Fix the box marked in red first.', 'error'); wrong.closest('details:not([open])')?.setAttribute('open', ''); focusEl(wrong); return; }
    // The status line is far below the box that gets the focus, so the message is shown over the page too.
    const stop = (text, box) => { setStatus(status, text, 'error'); toast(text, 'error'); if (box) focusEl(box); };
    const { problems } = E.validateProfile(profile);
    if (problems.length) { setStatus(status, problems.join(' '), 'error'); return; }
    if (!settings.states.length) { stop('Choose at least one state.', root.querySelector('[name=state]')); return; }
    if (!profile.preferences.species.length) { stop('Pick at least one species.', root.querySelector('[name=species]')); return; }
    const noHome = profile.hunters.find((h) => !h.home_state);
    if (noHome) { stop(`Choose a home state for ${noHome.name}.`, root.querySelector(`[name=h-home][data-hunter="${CSS.escape(noHome.id)}"]`)); return; }

    out.setAttribute('aria-busy', 'true');
    setStatus(status, 'Loading hunt data…');
    const bundles = {};
    const access = {};
    const empty = [];
    const failed = [];
    for (const slug of settings.states) {
      const m = await meta(slug);
      if (!m) { failed.push(bySlug[slug].name); continue; }
      const groups = groupsForProfile(profile, m);
      if (!groups.length) { empty.push(bySlug[slug].name); continue; }
      access[m.st] = stateAccess(me, slug);
      const plan = partUrls(slug, m, groups, access[m.st]);
      const files = plan.reduce((n, p) => n + p.pub.length + p.paid.length, 0);
      setStatus(status, `Loading ${bySlug[slug].name}: ${groups.join(', ')} (${files} file${files === 1 ? '' : 's'})…`);
      const parts = [];
      let lockedNow = false;
      for (const p of plan) {
        const [pubDocs, paidDocs] = await Promise.all([
          Promise.all(p.pub.map((u) => getJson(u).then((r) => (r.ok ? r.data : null)))),
          Promise.all(p.paid.map((u) => getJson(u).then((r) => (r.ok ? r.data : (r.status === 403 ? (lockedNow = true, null) : null))))),
        ]);
        if (pubDocs.some((d) => !d)) { failed.push(`${bySlug[slug].name} ${p.group}`); continue; }
        parts.push(mergeParts(p.group, pubDocs, access[m.st] === 'included' ? paidDocs : null));
      }
      if (lockedNow) access[m.st] = 'locked';
      if (!parts.length) continue;
      bundles[m.st] = licenseBundle(readyBundle(joinBundle(m, parts)), E.pointSystemFor);
      if (!bundles[m.st].paid) access[m.st] = 'locked';
    }
    if (!Object.keys(bundles).length) {
      out.removeAttribute('aria-busy');
      out.innerHTML = `<div class="empty-state hp-empty"><h2>No hunts to plan</h2><p>${esc(empty.length ? `No ${profile.preferences.species.join(', ')} hunts in ${empty.join(', ')}.` : 'The hunt data could not be loaded. Check your connection and try again.')}</p></div>`;
      setStatus(status, failed.length ? `Could not load: ${failed.join(', ')}.` : '', failed.length ? 'error' : 'info');
      return;
    }
    setStatus(status, 'Building your plan…');
    await new Promise((r) => setTimeout(r, 0));
    const today = todayIso();
    let plan;
    let suggestions;
    try {
      const own = licenseProfile(profile); // each license's or category's own points
      plan = E.buildPlan(bundles, own, { today });
      // The engine names a point fee by the data's own id ("AZ-BONUS point"); the page says the agency's name for it.
      for (const H of plan.hunters) for (const x of [...(H.short_term.cost.items || []), ...(H.short_term.cost.to_apply_includes || [])]) {
        const sys = x.kind === 'point fee' && ((bundles[x.state].planner || {}).point_systems || []).find((p) => `${p.system_id} point` === x.name);
        if (sys && sys.agency_name) x.name = sys.agency_name;
      }
      const cow = (x) => antlerlessOnly(bundles[x.state].huntsById.get(x.record_id));
      suggestions = profile.hunters.map((h) => {
        const all = E.suggestHunts(bundles, own, { hunterId: h.id, today, limit: Infinity, perGroup: Infinity });
        return { ...all, suggestions: mixSuggestions(all.suggestions, cow, { groupOf: E.speciesGroup }) };
      });
    } catch (err) {
      console.error(err);
      out.removeAttribute('aria-busy');
      setStatus(status, 'The plan could not be built from this data. Please report it on the Report data page.', 'error');
      return;
    }
    await nameLines([plan, suggestions]);
    last = { plan, suggestions, bundles, access, empty, failed, today, species: [...profile.preferences.species] };
    out.removeAttribute('aria-busy');
    renderPlan(last);
    showBuilt();
    setStatus(status, [failed.length ? `Could not load: ${failed.join(', ')}.` : '', `Plan built. Your hunters, points and choices are kept ${signedIn ? 'in your account' : 'in this browser'}. The plan itself is not: next time, press “Build my plan” again.`].filter(Boolean).join(' '), failed.length ? 'error' : 'success');
    if (signedIn) { clearTimeout(saveTimer); saveAccount(); }
    focusEl(root.querySelector('#wp-out-h'));
  }

  /** Each line's `shown`: the number the agency prints, else the hunt's name. HuntPlan's own ids are never shown as numbers. */
  async function nameLines(tree) {
    const lists = {};
    await Promise.all(settings.states.map(async (s) => { lists[bySlug[s].st] = await publicFile(`/data/compare/${s}.json`); }));
    const seen = new Set();
    const walk = (x) => {
      if (!x || typeof x !== 'object' || seen.has(x)) return;
      seen.add(x);
      if (typeof x.record_id === 'string' && x.hunt_id && x.state && lists[x.state]) {
        const m = metas.get(bySt[x.state].slug);
        const f = lists[x.state].hunts[(m && (m.codes || {})[x.record_id]) || ''];
        if (f) x.shown = f[1] === 2 ? f[2] : String(f[0]);
      }
      for (const v of Object.values(x)) walk(v);
    };
    walk(tree);
  }

  /* ----------------------------------------------------------------- render -- */

  /** After a plan is built the form folds away and the plan takes the page. */
  function showBuilt() {
    const start = root.querySelector('.wp-start');
    start.classList.add('is-built');
    start.querySelector('.wp-preview')?.remove();
    start.querySelector('.wp-edit').open = false;
  }

  const stName = (st) => (bySt[st] ? bySt[st].name : st);
  /** The agency's name for the points a plan line buys, never the data's own id for them. */
  const pointName = (p) => { const b = last.bundles[p.state]; const s = ((b && b.planner && b.planner.point_systems) || []).find((x) => x.system_id === p.system_id); return (s && s.agency_name) || p.system_id; };
  const isLocked = (st) => !last || last.access[st] !== 'included';
  const lockBox = (title, items, level = 'h6') => `<section class="pro-lock wp-lock"><div class="pro-lock-head"><span class="pill pill-pro">Pro</span><${level}>${esc(title)}</${level}></div>
    ${items && items.length ? `<ul class="checks">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <p class="pro-lock-cta"><span>Draw chances and draw history come with a subscription that covers the state.</span> <a class="btn btn-accent btn-sm" href="/pricing/">See plans</a>${signedIn ? '' : ` <a class="btn btn-ghost btn-ghost-dark btn-sm" href="${esc(signInHref())}">Sign in</a>`}</p></section>`;
  const lockInline = (what) => `<span class="wp-locked"><span class="pill pill-pro">Pro</span> ${esc(what)}</span>`;
  const list = (items, cls = '') => (items && items.length ? `<ul class="${cls}">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');

  function huntLink(l) {
    const st = bySt[l.state];
    const href = st ? huntHref(st.slug, metas.get(st.slug), l.record_id) : null;
    const code = `${l.state} ${l.shown || l.hunt_id}`;
    return href ? `<a class="hp-code" href="${esc(href)}">${esc(code)}</a>` : `<span class="hp-code">${esc(code)}</span>`;
  }

  /** The line's units on the state map. Idaho's hunts carry the agency's number there, the others the website's code. */
  function mapLink(l) {
    const st = bySt[l.state];
    const meta = st && metas.get(st.slug);
    const h = huntOf(l);
    if (!meta || !h || !(h.units || []).length) return '';
    return unitMapLink(st.slug, meta.huntPages === false ? l.hunt_id : (meta.codes || {})[l.record_id] || '', { name: l.name || '' });
  }

  /** A drawing's name and dates in one line, passed dates said to be passed. */
  function deadlineText(d) {
    if (!d) return '';
    const today = last ? last.today : todayIso();
    const day = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(x || '') ? shortDate(x) : x || '');
    const lp = d.last_published;
    const lastDay = lp ? day(typeof lp === 'object' ? lp.apply_close : lp) : '';
    const past = d.apply_close && d.apply_close < today;
    let when = '';
    if (past) when = `closed ${day(d.apply_close)}; the next dates aren’t listed yet`;
    else if (d.apply_close) when = `apply ${d.apply_open && d.apply_open > today ? `${day(d.apply_open)} to` : 'by'} ${day(d.apply_close)}`;
    else if (d.apply_open) when = `${d.apply_open > today ? 'opens' : 'opened'} ${day(d.apply_open)}`;
    else when = d.as_printed ? plainText(d.as_printed) : /over the counter/.test(d.status || '') ? 'sold over the counter, no deadline printed' : lastDay ? 'new dates aren’t out yet' : 'no deadline printed';
    return [d.name || 'Drawing', when, lastDay ? `last deadline ${lastDay}` : ''].filter(Boolean).join(' · ');
  }

  function chanceHTML(l, locked) {
    if (locked) return `<p class="wp-chance">${lockInline('Draw chance at your points')}</p>`;
    const c = l.chance || {};
    return `<p class="wp-chance"><strong>Chance:</strong> ${esc(c.words || 'No draw figures recorded.')}${c.computed_label ? ` <span class="wp-label">${esc(c.computed_label)}</span>` : ''}</p>`;
  }

  function yearsHTML(y, locked, planYear) {
    if (locked) return `<p class="wp-years">${lockInline('Years until your points reach it')}</p>`;
    if (!y) return '';
    if (y.years === null || y.years === undefined) return y.reason ? `<p class="wp-years small">${esc(y.reason)}</p>` : '';
    return `<p class="wp-years"><strong>${y.years === 0 ? 'Your points reach it now' : `${y.years} more year${y.years === 1 ? '' : 's'} of points${planYear ? ` (about ${planYear + y.years})` : ''}`}</strong>
      <span class="wp-forecast">Not a forecast. ${esc(y.not_a_forecast || '')}</span>${y.computed_label ? ` <span class="wp-label">${esc(y.computed_label)}</span>` : ''}${y.note ? ` <span class="small">${esc(y.note)}</span>` : ''}</p>`;
  }

  const huntOf = (l) => last.bundles[l.state] && last.bundles[l.state].huntsById.get(l.record_id);
  const isCow = (l) => { const h = huntOf(l); return !!h && antlerlessOnly(h); };

  function costHTML({ cost, species }) {
    if (!cost) return '';
    if (!cost.known) return `<p class="small"><strong>Cost:</strong> not recorded${cost.reason ? ` (${esc(cost.reason)})` : ''}.</p>`;
    const tag = cost.if_drawn.total ? `${esc(cost.if_drawn.words)}` : (hasTagPrice(cost, species) ? 'included' : 'price not recorded');
    const instead = insteadOf(cost).map((x) => `<span class="small">Or with ${esc(x.name)} (${esc(money(x.amount))}): ${esc(money(x.total))} in all.</span>`).join(' ');
    return `<p class="wp-cost"><strong>To apply:</strong> ${esc(cost.to_apply.words)} · <strong>Tag:</strong> ${tag} ${instead} <span class="wp-label">${esc(cost.computed_label)}</span></p>`;
  }

  function earlierHTML(rows, locked) {
    if (locked || !rows || !rows.length) return '';
    return `<details class="wp-earlier"><summary>Earlier years (${rows.length})</summary><div class="pl-grid-wrap"><table class="table"><thead><tr><th scope="col">Year</th><th scope="col">Pool</th><th scope="col">Applicants</th><th scope="col">Drawn</th><th scope="col">Lowest level drawn</th><th scope="col">Match</th></tr></thead>
      <tbody>${rows.map((y) => `<tr><td>${esc(y.year)}</td><td>${esc(y.pool || '')}</td><td>${esc(y.applicants ?? '')}</td><td>${esc(y.drawn ?? '')}</td><td>${esc(y.lowest_point_level_drawn ?? '')}</td><td>${esc(y.description_words || y.match || '')}</td></tr>`).join('')}</tbody></table></div></details>`;
  }

  /** A note is plain words, or the agency's line with its sources. */
  const noteText = (n) => (n && typeof n === 'object' ? n.line || n.words || '' : n || '');

  const placeHTML = (l) => {
    const text = [l.name, l.area_text].filter(Boolean).join(' · ');
    return text.length > 120 ? `<details class="wp-place"><summary>${esc(text.slice(0, 60))}…</summary><span class="small">${esc(text)}</span></details>` : `<span class="pl-hunt-name">${esc(text)}</span>`;
  };

  function lineHTML(l, { planYear, extra = '' } = {}) {
    const locked = isLocked(l.state);
    const reasons = reasonsShown(l, locked);
    // Over-the-counter lines have no drawing: nothing is locked on them.
    const otc = l.action === 'buy over the counter';
    return `<li class="pl-app wp-line pl-act-${l.action === 'apply' ? 'apply' : (/build/.test(l.action || '') ? 'build' : 'random')}">
      <span class="pl-choice">${esc(stName(l.state))} · ${esc(l.action || '')}${l.choice ? ` · ${esc(l.choice)} choice` : ''}</span>
      <span>${huntLink(l)} <span class="small">${esc(l.species || '')} · ${esc(RES_WORDS[l.residency] || l.residency || '')}</span></span>
      ${placeHTML(l)}
      ${mapLink(l)}
      ${isCow(l) ? '<span class="wp-cow">Antlerless only</span>' : ''}
      ${l.weapon && l.weapon.flag ? `<span class="wp-flag">${esc(l.weapon.flag)}</span>` : (l.weapon && l.weapon.words ? `<span class="small">${esc(l.weapon.words)}</span>` : '')}
      ${l.why_chosen ? `<span class="wp-why"><strong>Why:</strong> ${esc(l.why_chosen)}</span>` : ''}
      ${extra}
      ${otc && locked ? '' : chanceHTML(l, locked)}
      ${otc && locked ? '' : yearsHTML(l.years_until, locked, planYear)}
      ${l.season && l.season.length ? `<span class="small"><strong>Season:</strong> ${esc([...new Set(l.season)].join('; '))}</span>` : ''}
      ${costHTML(l)}
      ${(l.deadlines || []).length ? `<span class="small"><strong>Deadline:</strong> ${esc(l.deadlines.map(deadlineText).join(' | '))}</span>` : ''}
      ${(l.steps || []).length ? `<details><summary>Steps first (${l.steps.length})</summary>${list(l.steps)}${noteText(l.steps_note) ? `<p class="small">${esc(noteText(l.steps_note))}</p>` : ''}</details>` : (noteText(l.steps_note) ? `<span class="small">${esc(noteText(l.steps_note))}</span>` : '')}
      ${(l.step_draws || []).length ? `<div class="small">${l.step_draws.map((d) => `<p><strong>Drawn first: ${esc(d.name || d.draw_id)}.</strong> ${locked ? lockInline('Chance') : esc(typeof d.chance === 'string' ? d.chance : (d.chance && d.chance.words) || '')} ${d.deadline ? esc(deadlineText(d.deadline)) : ''} ${esc(d.not_combined || '')}</p>`).join('')}</div>` : ''}
      ${l.point_system && l.point_system.describe ? `<details><summary>How ${esc(stName(l.state))} draws this hunt</summary><p class="small">${esc(l.point_system.describe)}</p></details>` : (l.point_system && l.point_system.reason ? `<span class="small">${esc(l.point_system.reason)}</span>` : '')}
      ${reasons.length ? `<details><summary>Why it fits</summary>${list(reasons)}</details>` : ''}
      ${(l.also_consider || []).length ? `<details><summary>Also consider (${l.also_consider.length})</summary><ul>${l.also_consider.map((a) => `<li>${huntLink({ ...a, state: l.state })} ${esc(a.name || '')} ${locked ? lockInline('Chance') : esc(a.chance || '')}</li>`).join('')}</ul></details>` : ''}
      ${earlierHTML(l.earlier_years, locked)}
    </li>`;
  }

  const section = (title, body, { note = '' } = {}) => (body ? `<div class="wp-section"><h6>${esc(title)}</h6>${note ? `<p class="small">${note}</p>` : ''}${body}</div>` : '');
  const lines = (ls, opts) => (ls && ls.length ? `<ul class="pl-apps">${ls.map((l) => lineHTML(l, opts)).join('')}</ul>` : '');

  function costSummaryHTML(cost, anyLocked) {
    if (!cost) return '';
    const inc = (rows) => (rows && rows.length ? `<div class="pl-grid-wrap"><table class="table"><thead><tr><th scope="col">State</th><th scope="col">Item</th><th scope="col">Amount</th><th scope="col">Counted</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.state)}</td><td>${esc(r.name || r.kind)}${r.note ? ` <span class="small">${esc(r.note)}</span>` : ''}</td><td>${esc(r.amount_words || '')}</td><td>${esc(r.counted || '')}</td></tr>`).join('')}</tbody></table></div>` : '');
    // Over-the-counter lines are listed apart from the draw totals; say so beside the totals, not only under "What is counted".
    // (No summed figure here: a license shared by two over-the-counter lines would be counted twice.)
    const otc = cost.over_the_counter_total ? '<p class="small">The over-the-counter tags in this plan are not in these totals. Each shows its own cost above; you pay it only for the ones you buy.</p>' : '';
    // With nothing counted, a $0 total would read as "free": say why there is no total instead.
    if (!(cost.to_apply_includes || []).length && !(cost.if_all_drawn_includes || []).length) {
      return `<p>No application is counted yet, so there is no total to show.${anyLocked ? ' Picking what to apply for uses draw results, which are part of Pro.' : ''}</p>${otc}${list(cost.not_included, 'small')}`;
    }
    return `<p><strong>To apply this year:</strong> ${esc(cost.to_apply_words)} · <strong>If every tag is drawn:</strong> ${esc(cost.if_all_drawn_words)}</p>${otc}
      <p class="wp-label">${esc(cost.computed_label)}</p>
      <ul class="small">${Object.entries(cost.by_state || {}).map(([st, x]) => `<li>${esc(stName(st))}: to apply ${esc(x.to_apply_words)}, if drawn ${esc(x.if_all_drawn_words)}. ${esc(x.computed_label)}</li>`).join('')}</ul>
      <details><summary>What is counted</summary><p class="small">${esc(cost.to_apply_means)}</p>${inc(cost.to_apply_includes)}<p class="small">${esc(cost.if_all_drawn_means)}</p>${inc(cost.if_all_drawn_includes)}${list(cost.not_included, 'small')}</details>`;
  }

  // The year a medium- or long-term line is reached, and the chance then, each marked as not a forecast.
  function reachHTML(l) {
    if (isLocked(l.state)) return '';
    const ct = l.chance_then;
    return `<span class="wp-reach">${l.year_reached ? `<strong>Reached about ${esc(l.year_reached)}.</strong> <span class="wp-forecast">Not a forecast.</span> ` : ''}${l.hard_because ? `${esc(l.hard_because)} ` : ''}${ct ? `${esc(ct.words || '')} ${ct.computed_label ? `<span class="wp-label">${esc(ct.computed_label)}</span>` : ''} <span class="wp-forecast">Not a forecast. ${esc(ct.not_a_forecast || '')}</span>` : ''}</span>`;
  }
  const longLines = (ls, py) => `<ul class="pl-apps">${ls.map((l) => lineHTML(l, { planYear: py, extra: reachHTML(l) })).join('')}</ul>`;

  function hunterPlanHTML(H, sug, plan, calendar = '') {
    const py = plan.plan_year;
    const st = H.short_term;
    const lockedAll = Object.keys(last.bundles).every(isLocked);
    const anyLocked = Object.keys(last.bundles).some(isLocked);
    const long = splitLong(H.long_term.lines, py);
    const lockedStates = Object.keys(last.bundles).filter(isLocked).map(stName);
    const shortBody = [
      section('Apply for', lines(st.apply, { planYear: py })),
      anyLocked && !st.apply.length ? lockBox(`What to apply for in ${lockedStates.join(', ')}`, ['Your first choice per state and species, picked from the agency’s draw results at your points', 'Draw chances at your points and the lowest level drawn', 'Earlier years beside the latest']) : '',
      section('Closed until the next drawing', (st.closed || []).length ? `<p class="small">The application period for this season has ended, so nothing here is in this year’s costs.</p><ul class="pl-apps">${st.closed.map((l) => `<li class="pl-app"><span>${huntLink(l)} ${esc(l.name || l.area_text || '')}</span><span class="small">${esc(stName(l.state))} · ${esc(l.species || '')}${l.deadlines[0] ? ` · ${esc(deadlineText(l.deadlines[0]))}` : ''}</span></li>`).join('')}</ul>` : ''),
      section('Over the counter', lines(st.over_the_counter, { planYear: py })),
      section('Buy a point only', st.points_only.length ? `<ul class="pl-apps">${st.points_only.map((p) => `<li class="pl-app pl-act-build"><span class="pl-choice">${esc(stName(p.state))} · ${esc(p.action)}</span><span>${esc(pointName(p))} · ${esc(p.species || '')}</span><span>${esc(p.fee_words ?? 'Fee not recorded')}${p.deadline ? ` · ${esc(deadlineText(p.deadline))}` : ''}</span>${p.words ? `<span class="small">${esc(p.words)}</span>` : ''}${list(p.reason, 'small')}</li>`).join('')}</ul>` : ''),
      section('Enter your points', st.enter_points.length ? `<ul class="pl-apps">${st.enter_points.map((l) => `<li class="pl-app"><span>${huntLink(l)} ${esc(l.name || l.area_text || '')}</span><span class="small">${esc(l.points_prompt || '')}</span></li>`).join('')}</ul>` : ''),
      section('Left out by a same-year rule', st.blocked.length ? `<ul class="pl-apps">${st.blocked.map((b) => `<li class="pl-app"><span>${huntLink(b)} ${esc(b.name || b.area_text || '')}</span><span class="small">${esc(b.blocked_by.words || '')}</span></li>`).join('')}</ul>` : ''),
      section('Choices to make', st.choices.length ? list(st.choices.map((c) => c.words)) : ''),
      section('Same-year rules', st.same_year_rules_in_words.length ? list(st.same_year_rules_in_words.map((r) => r.words).filter(Boolean)) : ''),
      section('Application limits', st.application_limits.length ? list(st.application_limits.map((r) => [r.words, r.applies_to].filter(Boolean).join(' '))) : ''),
      section('Deadlines, soonest first', st.deadlines.length ? `<ol class="wp-deadlines">${upcomingFirst(st.deadlines, last.today).map((d) => `<li><strong>${esc(stName(d.state))}</strong> ${esc(deadlineText(d))}</li>`).join('')}</ol>` : ''),
      section('What it costs', costSummaryHTML(st.cost, anyLocked) + (st.apply.length ? '<p><button type="button" class="btn btn-sm btn-accent" data-to-budget>Add these hunts to my budget</button> <span class="small" role="status" data-budget-note></span></p>' : '')),
      section('Over your budget', st.over_budget.length ? list(st.over_budget.map((o) => o.words)) : ''),
    ].join('');

    const medBody = lockedAll ? lockBox('Your next 2 to 5 years', ['Hunts your points reach in 2 to 5 years, and the year', 'The chance then, read from the latest table at your future points (not a forecast)'])
      : (H.medium_term.lines.length ? `<ul class="pl-apps">${H.medium_term.lines.map((l) => lineHTML(l, { planYear: py, extra: reachHTML(l) })).join('')}</ul>` : '<p class="pl-na">No hunts in this window for your choices.</p>');

    const ppRows = H.long_term.point_purchases_by_year || [];
    const longBody = [
      lockedAll ? lockBox('Your long-term hunts', ['Hard-to-draw hunts (under 10% drew in the agency’s figures)', 'The year your points reach each one (not a forecast)', 'Points to buy each year towards them']) : '',
      long.within.length ? section(`Reached within ${LONG_YEARS} years`, longLines(long.within, py)) : '',
      long.noYear.length ? section('Apply each year (no point level to count from)', longLines(long.noYear, py)) : '',
      long.later.length ? section(`More than ${LONG_YEARS} years out`, longLines(long.later, py)) : '',
      ppRows.length ? section('Points to buy, year by year', `<div class="pl-grid-wrap"><table class="table"><thead><tr><th scope="col">Year</th><th scope="col">State</th><th scope="col">Point system</th><th scope="col">Species</th><th scope="col">Fee</th><th scope="col">How</th></tr></thead><tbody>${ppRows.filter((r) => r.year < py + LONG_YEARS).map((r) => `<tr><td>${esc(r.year)}</td><td>${esc(stName(r.state))}</td><td>${esc(pointName(r))}</td><td>${esc(r.species || '')}</td><td>${esc(r.fee_words ?? 'not recorded')}</td><td>${esc(r.how || '')}</td></tr>`).join('')}</tbody></table></div>`) : '',
      (H.long_term.yearly_cost || []).length ? section('Point fees by year', `<ul class="small">${H.long_term.yearly_cost.filter((y) => y.year > py && y.year < py + LONG_YEARS).map((y) => `<li><strong>${esc(y.year)}:</strong> ${esc(y.point_fees_words)} in point fees${y.unknown_fees ? ` (${esc(y.unknown_fees)} fee${y.unknown_fees === 1 ? '' : 's'} not recorded)` : ''}${y.plus_this_years_applications ? `, plus ${esc(y.plus_this_years_applications)} to apply this year` : ''}. ${esc(y.computed_label)}</li>`).join('')}</ul>`) : '',
      (H.long_term.waiting_periods || []).length ? section('Waiting periods and steps', list(H.long_term.waiting_periods.map((w) => [w.words, w.when, w.your_history].filter(Boolean).join(' · ')))) : '',
    ].join('') || '<p class="pl-na">No long-term hunts for your choices.</p>';

    const s = sug ? sug.suggestions : [];
    const sugBody = s.length ? `<p class="wp-label">${esc((s[0].ranking && s[0].ranking.computed_label) || E.RANK_LABEL)}</p><ul class="pl-apps">${s.map((x) => lineHTML({ ...x, action: 'suggested', reason: x.why, weapon: { flag: x.weapon_flag, words: x.weapon_words } })).join('')}</ul>` : '<p class="pl-na">No other hunts matched your choices.</p>';

    return `<section class="pl-hunter wp-hunter-plan" aria-labelledby="wp-h-${esc(H.hunter_id)}">
      <h3 id="wp-h-${esc(H.hunter_id)}">${esc(H.hunter_name)}</h3>
      <p class="small">${esc(H.strategy.title)}: ${esc(H.strategy.text)} Certainty: ${esc(H.threshold_pct)}%.</p>
      ${last.species.map((g) => datesHTML(H, g)).join('')}
      ${glanceHTML(H, s, plan)}
      ${calendar}
      <h4 class="wp-detail-h">The details</h4>
      <details class="wp-term" open><summary><h5 class="wp-term-h">This year (${esc(py)})</h5></summary>${shortBody || '<p class="pl-na">Nothing to apply for this year with your choices.</p>'}</details>
      <details class="wp-term"><summary><h5 class="wp-term-h">2 to 5 years (${esc(H.medium_term ? `${py + 1} to ${py + 4}` : '')})</h5></summary>${medBody}</details>
      <details class="wp-term"><summary><h5 class="wp-term-h">6 years and longer (${esc(H.long_term.from_year)} to ${esc(py + LONG_YEARS - 1)})</h5></summary>${longBody}</details>
      <details class="wp-term"><summary><h5 class="wp-term-h">Other hunts that fit you</h5></summary>${anyLocked ? '<p class="small">Ranked from your weapons, months, species and costs only: draw chances are not used where they are locked.</p>' : ''}${sugBody}</details>
      ${H.notes.length ? `<details class="pl-why"><summary>Notes</summary>${list(H.notes, 'small')}</details>` : ''}
    </section>`;
  }

  /* What the hunter came for: the dates and full price of the animal picked, before anything else. */
  const money = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
  const MALE_WORDS = { elk: 'Bull or either-sex', moose: 'Bull or either-sex', deer: 'Buck or either-sex', pronghorn: 'Buck or either-sex' };

  function priceHTML(p, species, both) {
    const who = p.antlerless ? 'Antlerless only' : (both ? MALE_WORDS[species] || 'Other hunts' : '');
    const label = who ? `<span class="${p.antlerless ? 'wp-cow' : 'wp-sex'}">${esc(who)}</span> ` : '';
    const range = p.high > p.low ? `${money(p.low)} to ${money(p.high)}` : money(p.low);
    if (!p.complete) return `<div class="sd-price">${label}<strong>Tag price not recorded</strong><span>${esc(range)} in licenses and fees, plus the tag.</span></div>`;
    const small = p.items.slice(3).reduce((n, x) => n + x.amount, 0);
    const items = [...p.items.slice(0, 3), ...(small ? [{ name: 'other fees', amount: small }] : [])].map((x) => `${esc(x.name.length > 70 ? `${x.name.slice(0, 67)}…` : x.name)} ${esc(money(x.amount))}`).join(' + ');
    return `<div class="sd-price">${label}<strong>${esc(range)}</strong><span>${p.high > p.low ? 'Lowest: ' : ''}${items}</span>${p.instead.map((x) => `<span>Or <b>${esc(money(x.total))}</b> with the ${esc(x.name)} at ${esc(money(x.amount))}</span>`).join('')}</div>`;
  }

  function pointPriceHTML(m, row, res) {
    const fees = ((m.planner && m.planner.point_systems) || []).map((x) => x.buy_without_applying).filter((b) => b && b.allowed && b.draw_id && seriesOf(b.draw_id) === row.key)
      .map((b) => E.toNumber(res === 'R' ? b.fee_resident : b.fee_nonresident)).filter((n) => n !== null);
    return fees.length ? `<div class="sd-price"><strong>${esc(money(Math.min(...fees)))}</strong><span>For a point. No hunt this year.</span></div>` : '<div class="sd-price"><span>A point only, no hunt this year.</span></div>';
  }

  function datesHTML(H, species) {
    const hunter = hunterOf(H.hunter_id);
    if (!hunter) return '';
    const rows = [];
    for (const b of Object.values(last.bundles)) {
      const m = metas.get(bySt[b.state].slug);
      const res = E.residencyFor(hunter, b.state) || 'NR';
      const prices = pricesByDraw(b, hunter, species, last.today, { evaluateHunt: E.evaluateHunt, speciesMatches: E.speciesMatches, seriesOf });
      for (const row of nextDates(m.draws.map((d) => compactDraw(d, E.speciesGroup)), { species, res, today: last.today, now: new Date() })) {
        // A second application period is for the same tags as the first (Idaho), so it has the first one's prices.
        const price = prices.get(row.key) || (row.kind === 'second draw' && prices.get(row.key.replace(/-2$/, '-1'))) || null;
        const sold = row.special === 1 && /over the counter|first-come/.test(row.kind) && price && price.prices.some((p) => p.complete);
        rows.push({ ...row, st: b.state, res, m, price, main: !row.special || sold });
      }
    }
    if (!rows.length) return '';
    // A drawing whose next date isn't out (only a passed one is known) comes after every date still ahead.
    const passed = (x) => (x.status === 'last' || x.status === 'none' ? 1 : 0);
    rows.sort((a, b) => passed(a) - passed(b) || a.sort.localeCompare(b.sort) || stName(a.st).localeCompare(stName(b.st)) || (b.price ? b.price.hunts : 0) - (a.price ? a.price.hunts : 0));
    const cell = (x) => (x.kind === 'points only' ? pointPriceHTML(x.m, x, x.res)
      : x.price && x.price.prices.length ? x.price.prices.map((p) => priceHTML(p, species, x.price.prices.length > 1)).join('') : '<div class="sd-price"><span>No price recorded for this one.</span></div>');
    // Montana's fee page adds an application fee its combination line does not include.
    const extra = (x) => (x.key === 'MT-NR-COMBO' ? '<span class="sd-note">Nonresidents get a general elk or deer license only with this. The agency also lists a $5 application fee.</span>' : '');
    const tr = (x) => `<tr><td class="sd-when">${whenHTML(x, last.today)}</td><th scope="row"><span class="sd-state">${esc(stName(x.st))}</span> <a href="/${esc(bySt[x.st].slug)}/draws/">${esc(x.name)}</a>${x.price ? `<span class="small">${x.price.hunts.toLocaleString('en-US')} hunt${x.price.hunts === 1 ? '' : 's'} for ${esc(RES_WORDS[x.res].toLowerCase())}s</span>` : ''}${extra(x)}</th><td>${cell(x)}</td></tr>`;
    const table = (list, caption) => `<table class="table sd-table"><caption class="visually-hidden">${esc(caption)}</caption><thead><tr><th scope="col">Apply by</th><th scope="col">Where</th><th scope="col">Full price</th></tr></thead><tbody>${list.map(tr).join('')}</tbody></table>`;
    const main = rows.filter((x) => x.main);
    const rest = rows.filter((x) => !x.main);
    const cap = species.charAt(0).toUpperCase() + species.slice(1);
    return `<section class="sd" aria-label="${esc(cap)} deadlines and prices"><h4>${esc(cap)}: deadlines and prices</h4>
      <p class="small">Soonest first; drawings with no new date yet are at the end. Prices add the licenses, fees and tag from each agency’s latest printed fees.</p>
      ${main.length ? table(main, `${cap} deadlines and prices`) : '<p class="pl-na">No main drawing for this animal in your states.</p>'}
      ${rest.length ? `<details class="wp-more"><summary>Raffles, landowner, leftover and other special ${esc(species)} tags (${rest.length})</summary>${table(rest, `Special ${species} tags`)}</details>` : ''}
    </section>`;
  }

  const planStates = () => Object.values(last.bundles).map((b) => ({
    st: b.state, name: stName(b.state), locked: isLocked(b.state),
    groups: last.species.filter((g) => (metas.get(bySt[b.state].slug).groups || {})[g]),
  }));

  /** The hunter's plan as pictures: the 20-year timeline, then what it costs. */
  function glanceHTML(H, suggested, plan) {
    const py = plan.plan_year;
    const cost = H.short_term.cost;
    const rows = timelineRows(H, { py, states: planStates(), groupOf: E.speciesGroup });
    const notes = [
      rows.some((r) => r.reach.length) ? esc(plan.rules.not_a_forecast) : '',
      rows.some((r) => r.buy.length) ? `Point years follow your plan style, which looks ${esc(E.strategyFor(H.strategy.key).horizon_years)} years ahead.` : '',
    ].filter(Boolean).join(' ');
    const costs = [stateCostChart(cost, { py, nameOf: stName }), pointFeeChart(H.long_term.yearly_cost, { py })].filter(Boolean);
    if (!costs.length) costs.push(huntCostChart([...H.short_term.over_the_counter, ...suggested].map((l) => (isCow(l) ? { ...l, species: `${l.species}, antlerless only` } : l)), { nameOf: stName, resWords: RES_WORDS, labelOf: E.costLabel }));
    return `${timelineChart(rows, { py, note: notes })}${costs.filter(Boolean).length > 1 ? `<div class="chart-grid">${costs.join('')}</div>` : costs.join('')}`;
  }

  /** The next deadline of every drawing these hunts use (the engine's nextDraw), one per draw id. */
  function drawsOf(b) {
    const draws = new Map();
    for (const h of b.hunts) if (!h.stub) for (const d of h.draws || []) if (d.draw_id && !draws.has(d.draw_id)) draws.set(d.draw_id, E.nextDraw(b, d.draw_id, last.today));
    return [...new Map([...draws.values()].filter(Boolean).map((d) => [d.draw_id, d])).values()];
  }

  function statesPanelHTML() {
    return Object.values(last.bundles).map((b) => {
      const m = metas.get(bySt[b.state].slug);
      const systems = ((m && m.planner && m.planner.point_systems) || []);
      const dl = upcomingFirst(drawsOf(b), last.today);
      const limits = [...((m.planner && m.planner.same_year_limits) || []), ...((m.planner && m.planner.application_limits) || [])].map((l) => l.agency_words || (l.source && l.source.quote) || l.words).filter(Boolean);
      const gaps = plainGaps(m.planner && m.planner.gaps);
      const sizes = partySizes(m, last.species, profile.hunters.length, E);
      return `<details class="wp-state"><summary><strong>${esc(stName(b.state))}</strong> <span class="small">${esc(b.agency)}</span></summary>
        <h3>Point systems</h3>
        <ul class="wp-systems">${systems.map((s) => {
          const bw = s.buy_without_applying;
          return `<li><strong>${esc(s.agency_name || s.system_id)}</strong> <span class="small">(${esc(KIND_WORDS[s.kind] || s.kind)}${s.applies_to && s.applies_to.residency !== 'both' ? `, ${esc(s.applies_to.residency)}s` : ''})</span>
            <p class="small">${esc(E.modelFor(s).describe(s, b.agency))}</p>
            ${bw && bw.allowed ? `<p class="small"><strong>Buy a point without applying:</strong> ${esc(bw.words || 'allowed')}${bw.fee_resident != null ? ` · resident fee ${esc(bw.fee_resident)}` : ''}${bw.fee_nonresident != null ? ` · nonresident fee ${esc(bw.fee_nonresident)}` : ''}</p>` : ''}
            ${s.waiting_period_years ? `<p class="small"><strong>Waiting period:</strong> ${esc(s.waiting_period_years)} years after drawing.</p>` : ''}
            ${partyRuleWords(s.party_rule, plainText) ? `<p class="small"><strong>Party applications:</strong> ${esc(partyRuleWords(s.party_rule, plainText))}</p>` : ''}
          </li>`;
        }).join('')}</ul>
        ${sizes.length ? `<h3>Applying as a party</h3><p class="small">${esc(partySizeWords(sizes).replace(/^./, (c) => c.toUpperCase()))}.</p>` : ''}
        ${dl.length ? `<h3>Draw deadlines for these hunts</h3><ol class="wp-deadlines">${dl.map((d) => `<li>${esc(deadlineText(d))}</li>`).join('')}</ol>` : ''}
        ${limits.length ? `<h3>Same-year rules</h3>${list(limits.map((w) => `${b.agency}: "${w}"`), 'small')}` : ''}
        ${gaps.length ? `<h3>What ${esc(b.agency)} does not publish</h3>${list(gaps, 'small')}` : ''}
      </details>`;
    }).join('');
  }

  function renderPlan({ plan, suggestions, empty }) {
    const out = root.querySelector('.pl-out');
    if (!out) return;
    const locked = Object.keys(last.bundles).filter(isLocked).map(stName);
    const calendar = drawCalendar(Object.values(last.bundles).map((b) => ({ name: stName(b.state), windows: drawWindows(drawsOf(b), last.today) })), { species: last.species.join(', '), level: 'h4' });
    out.innerHTML = `<h2 class="pl-h" id="wp-out-h" tabindex="-1">Your plan</h2>
      <p>Planning the <strong>${esc(plan.plan_year)}</strong> season.</p>
      ${locked.length ? `<div class="callout" role="note"><span class="pill pill-pro">Pro</span> Draw chances, years until your points reach a hunt and earlier years are locked for ${esc(locked.join(', '))}. Deadlines, costs, point systems and rules are free. <a href="/pricing/">See plans</a></div>` : ''}
      ${Object.values(plan.hunts_year_notes || {}).length ? list(Object.values(plan.hunts_year_notes), 'small') : ''}
      ${empty.length ? `<p class="small">No ${esc(last.species.join(', '))} hunts in ${esc(empty.join(', '))}.</p>` : ''}
      ${plan.hunters.map((H, i) => hunterPlanHTML(H, suggestions[i], plan, i === 0 ? calendar : '')).join('')}
      ${plan.parties.map((p) => `<section class="pl-party"><h3>${esc(p.name)}: applying together</h3>${isLockedAll() ? lockBox('Party plan', ['Hunts the whole party can draw this year, with party points by each state’s rule'], 'h4') + partySizeHTML() : (p.short_term.length ? `<ul class="pl-apps">${p.short_term.map((l) => lineHTML(l, { planYear: plan.plan_year, extra: `<span class="small">${esc(l.party_points && l.party_points.points !== null && l.party_points.points !== undefined ? `Party points: ${l.party_points.points} (${PARTY_METHOD[l.party_points.rule] || 'by the state’s rule'})` : (l.party_points && l.party_points.reason) || '')}${l.weapon_note ? ` · ${esc(l.weapon_note)}` : ''}</span>` })).join('')}</ul>` : '<p class="pl-na">No hunt the whole party can draw this year with these choices.</p>')}</section>`).join('')}
      <h2 class="h-sub">Your states</h2>
      ${statesPanelHTML()}
      <details class="pl-why"><summary>How HuntPlan works these out</summary>${list(Object.values(plan.rules || {}), 'small')}</details>`;
    plainNodes(out);
  }
  /** The last guard: no code word, "undefined" or "null" from a record or the engine ever reaches the page as it is. */
  function plainNodes(el) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) { const n = walk.currentNode; const t = plainText(n.data); if (t !== n.data) n.data = t; }
  }
  const isLockedAll = () => Object.keys(last.bundles).every(isLocked);

  /* ----------------------------------------------------------------- events -- */

  root.addEventListener('submit', (e) => { e.preventDefault(); build(); });
  root.addEventListener('change', async (e) => {
    const t = e.target;
    const hid = t.dataset.hunter;
    if (t.name === 'state') {
      const sel = [...root.querySelectorAll('[name=state]:checked')].map((x) => x.value);
      settings.states = sel;
      readPrefs();
      await Promise.all(sel.map(meta));
      render();
      focusEl(root.querySelector(`[name=state][value="${CSS.escape(t.value)}"]`));
      return;
    }
    if (t.name === 'species') { readPrefs(); const v = t.value; render(); focusEl(root.querySelector(`[name=species][value="${CSS.escape(v)}"]`)); return; }
    if (t.dataset.points !== undefined) {
      const v = readPointValue(t.value);
      if (!v.ok) { fieldError(t, v.error); return; }
      fieldError(t, '');
      t.defaultValue = t.value;
      const h = hunterOf(hid);
      update(hid, { points: withPoint(h.points, t.dataset.st, t.dataset.sys, t.dataset.sp || null, v.value) });
      return;
    }
    if (!hid) { if (['month', 'style', 'certainty', 'strategy', 'budget', 'party'].includes(t.name)) readPrefs(); if (t.name === 'party') root.querySelector('.wp-party').innerHTML = settings.party ? partySizeHTML() : ''; return; }
    const h = hunterOf(hid);
    if (!h) return;
    if (t.name === 'h-name') update(hid, { name: t.value });
    else if (t.name === 'h-home') { update(hid, { home_state: t.value || null }); render(); focusEl(root.querySelector(`[name=h-home][data-hunter="${CSS.escape(hid)}"]`)); }
    else if (t.name === 'h-age') {
      const a = readAge(t.value, t.validity.badInput);
      if (!a.ok) { fieldError(t, a.error); return; }
      fieldError(t, '');
      t.defaultValue = t.value;
      update(hid, { age: a.value });
    }
    else if (t.name === 'h-weapon') update(hid, { weapons: [...root.querySelectorAll(`[name=h-weapon][data-hunter="${CSS.escape(hid)}"]:checked`)].map((x) => x.value) });
    else if (t.name === 'h-youth') update(hid, { youth: t.checked });
    else if (t.name === 'h-alien') update(hid, { nonresident_alien: t.checked });
  });
  // The hunts to apply for, saved with the hunter's others: My Budget and the Dashboard read that list.
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-to-budget]');
    if (!b) return;
    const note = b.parentElement.querySelector('[data-budget-note]');
    b.disabled = true;
    const saved = await loadSaved();
    let error = '';
    const seen = new Set();
    const lines = (last.plan ? last.plan.hunters : []).flatMap((H) => H.short_term.apply);
    for (const l of lines) {
      const slug = bySt[l.state].slug;
      const code = ((metas.get(slug) || {}).codes || {})[l.record_id] || (metas.get(slug) || {}).huntPages === false && l.hunt_id;
      const id = code ? await savedIdOf(slug, code) : null;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      if (saved.ids.has(id)) continue;
      const r = await toggleSaved(saved, id);
      if (!r.ok) { error = r.error; break; }
    }
    b.disabled = false;
    note.innerHTML = error ? esc(error) : seen.size ? `Saved ${seen.size} ${seen.size === 1 ? 'hunt' : 'hunts'}. <a href="/budget/">Open My Budget</a>` : 'These hunts could not be saved. Open one and press Save.';
  });
  root.addEventListener('click', async (e) => {
    const box = root.querySelector('[data-code-box]');
    if (e.target.closest('[data-add-hunter]')) {
      readPrefs();
      const h = E.addHunter(profile, { name: `Hunter ${profile.hunters.length + 1}`, home_state: profile.hunters[0] ? profile.hunters[0].home_state : null, weapons: ['rifle'] });
      syncParty();
      persist();
      render();
      focusEl(root.querySelector(`[name=h-name][data-hunter="${CSS.escape(h.id)}"]`));
      return;
    }
    const rm = e.target.closest('[data-remove-hunter]');
    if (rm) {
      const h = hunterOf(rm.dataset.removeHunter);
      if (!h || !confirm(`Remove ${h.name} and their points?`)) return;
      profile.hunters = profile.hunters.filter((x) => x.id !== h.id);
      last = null; // the plan on the page was built with them
      syncParty();
      openParty().then((party) => party.change((doc) => withoutPerson(doc, h.id))).catch(() => {}); // and off the hunts, units and state parties on My Points
      persist();
      render();
      return;
    }
    if (e.target.closest('[data-export]')) {
      readPrefs();
      let code;
      try { code = E.exportProfileCode(profile, { appName: 'Western HuntPlan' }); } catch (err) { toast(err.message, 'error'); return; }
      box.hidden = false;
      const ta = box.querySelector('[data-code]');
      ta.value = code;
      ta.select();
      try { await navigator.clipboard.writeText(code); toast('Profile code copied.', 'success'); } catch { toast('Select the code and copy it.', 'info'); }
      return;
    }
    if (e.target.closest('[data-import-open]')) { box.hidden = false; const ta = box.querySelector('[data-code]'); ta.value = ''; ta.focus(); return; }
    if (e.target.closest('[data-code-close]')) { box.hidden = true; return; }
    if (e.target.closest('[data-import]')) {
      const text = box.querySelector('[data-code]').value;
      try {
        if (/ORHP-POINTS:/.test(text) && !/WHP-PROFILE:/.test(text)) {
          const hunters = E.importOregonPointsCode(text);
          for (const h of hunters) if (profile.hunters.length < MAX_HUNTERS) E.addHunter(profile, { ...h, id: undefined, home_state: h.home_state || 'OR' });
          toast(`${hunters.length} hunter${hunters.length === 1 ? '' : 's'} added from the Oregon code. Their Oregon points are kept for Oregon; this planner covers the other western states.`, 'success');
        } else {
          const imported = E.importProfileCode(text);
          if (!confirm('Replace your hunters, points and choices with the imported profile?')) return;
          profile = imported;
          settings.party = profile.parties.length > 0;
          toast('Profile imported.', 'success');
        }
      } catch (err) { toast(err.message, 'error'); return; }
      persist();
      last = null;
      render();
    }
  });
}

const mount = document.getElementById('western-plan');
if (mount) init(mount).catch((err) => {
  console.error(err);
  mount.innerHTML = '<div class="empty-state hp-empty"><h2>Data unavailable</h2><p>The planner could not start. Refresh the page to try again.</p></div>';
});
