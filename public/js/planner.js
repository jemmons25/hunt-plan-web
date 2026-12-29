// Five-Year Planner — mounts on #planner (data-states='[{slug,name,hasPoints,species}]').
// Hunters come from /api/profile (signed in) or this browser's localStorage (signed out).
// Hunts come from /data/<state>/<year>.json plus /api/hunts for subscribers (public/js/hunt-data.js); the plan is built by the engine's buildMultiStatePlan
// (/engine/plan.js) and rendered as a year-by-year timeline. Nothing is estimated here.

import {
  api, esc, unitMapLink, getMe, initHeader, statesFrom, listFrom, hasPaid, fmtPct, fmtDate,
  titleCase, setStatus, toast, focusEl, emptyHTML, lockHTML, signInHref, isNum, residencyFor,
} from './lib.js';
import { loadStateHunts, seasonText } from './hunt-data.js';
import { pointsHeldChart } from './planner-charts.js';
import { LOCAL_PROFILE } from './western-plan-lib.js';
import { getYours } from './points-links.js';
import { hunterFromMyPoints, readStored, readWholePoints } from './my-hunter.js';

const LOCAL_HUNTERS = 'hp_local_hunters';
const LOCAL_PLAN = 'hp_local_plan';
const ACTION = { build: 'Build a point', burn: 'Use points — projected draw', apply: 'Apply', random: 'Random draw' };
const CHOICE = { first: '1st choice', second: '2nd choice', third: '3rd choice', 'long-shot': 'Long shot', point: 'Point only' };
const CATEGORY = {
  likely: 'Likely', realistic: 'Realistic', possible: 'Possible', 'annual-opportunity': 'Annual opportunity',
  'long-shot': 'Long shot', 'build-points': 'Build points', unknown: 'Insufficient data',
};

const root = document.getElementById('planner');
if (root) init(root);

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
const readLocal = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
const writeLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

async function init(root) {
  initHeader();
  const states = statesFrom(root);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const params = new URLSearchParams(location.search);
  const now = new Date();
  const defaultStart = now.getFullYear() + (now.getMonth() >= 9 ? 1 : 0);

  root.setAttribute('aria-busy', 'true');
  root.innerHTML = '<p class="small" role="status">Loading planner…</p>';
  const me = await getMe();
  const signedIn = !!me;

  let profiles = [];
  let savedHuntIds = [];
  let storedPlan = null;
  let loadError = '';
  if (signedIn) {
    const [pr, sr, plr] = await Promise.all([api('/api/profile'), api('/api/saved-hunts'), api('/api/plans')]);
    if (pr.ok) profiles = listFrom(pr.data, 'profiles', 'hunters');
    else loadError = pr.error || 'Hunter profiles could not be loaded.';
    if (sr.ok) savedHuntIds = listFrom(sr.data, 'savedHunts', 'saved', 'items', 'hunts').map((x) => x.huntId || x.id).filter(Boolean);
    if (plr.ok) {
      const list = listFrom(plr.data, 'plans', 'items');
      storedPlan = (list.length ? list : plr.data && plr.data.plan ? [plr.data] : [])
        .map((p) => p.plan || p).filter((p) => p && p.settings)
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0] || null;
    }
  } else {
    profiles = readLocal(LOCAL_HUNTERS, []);
    storedPlan = readLocal(LOCAL_PLAN, null);
  }
  root.removeAttribute('aria-busy');

  const urlState = bySlug[params.get('state')] ? params.get('state') : null;
  const urlHunt = params.get('hunt');
  const settings = {
    name: 'My Five-Year Plan',
    hunterIds: profiles.map((p) => p.id),
    states: urlState ? [urlState] : states.map((s) => s.slug),
    species: [],
    longShots: 1,
    preferLongShot: false,
    useSaved: savedHuntIds.length > 0,
    startYear: defaultStart,
    actions: {}, // { [hunterId]: { [state]: { [year]: action } } }
    ...(storedPlan && storedPlan.settings ? storedPlan.settings : {}),
  };
  if (urlState && !settings.states.includes(urlState)) settings.states.push(urlState);
  settings.states = settings.states.filter((s) => bySlug[s]); // a plan saved when this page listed more states
  if (!settings.states.length) settings.states = states.map((s) => s.slug);
  settings.hunterIds = settings.hunterIds.filter((id) => profiles.some((p) => p.id === id));
  if (!settings.hunterIds.length && profiles[0]) settings.hunterIds = [profiles[0].id];
  let lastPlan = null;

  render();

  /* ------------------------------------------------------------ setup -- */

  function render() {
    const speciesAll = [...new Set(settings.states.flatMap((s) => (bySlug[s] && bySlug[s].species) || []))];
    root.innerHTML = `
    <div class="pl">
      ${signedIn ? '' : `<div class="callout pl-local" role="note"><strong>Saved in this browser.</strong> <a href="${esc(signInHref())}">Sign in or create an account</a> to keep plans across devices and use your subscription.</div>`}
      ${loadError ? `<div class="callout hp-warn" role="alert">${esc(loadError)}</div>` : ''}
      <form class="pl-setup" novalidate>
        <fieldset class="pl-box"><legend>Hunters</legend>
          ${huntersHTML()}
        </fieldset>
        <fieldset class="pl-box"><legend>States</legend>
          <div class="hp-checks">${states.map((s) => `<label class="hp-check"><input type="checkbox" name="state" value="${esc(s.slug)}"${settings.states.includes(s.slug) ? ' checked' : ''}> ${esc(s.name)}
            ${s.hasPoints ? '<span class="pill pill-points">Preference points</span>' : '<span class="pill pill-random">No Preference Point System</span>'}</label>`).join('')}</div>
        </fieldset>
        <fieldset class="pl-box"><legend>Goals</legend>
          <p class="hf-hint" id="pl-sp-hint">Leave species unchecked to consider every species.</p>
          <div class="hp-checks" aria-describedby="pl-sp-hint">${speciesAll.map((sp) => `<label class="hp-check"><input type="checkbox" name="species" value="${esc(sp)}"${settings.species.some((x) => x.toLowerCase() === sp.toLowerCase()) ? ' checked' : ''}> ${esc(sp)}</label>`).join('') || '<span class="small">Choose a state first.</span>'}</div>
          <div class="hp-grid">
            <label>Long-shot applications per state<select name="longShots">${[0, 1, 2, 3].map((n) => `<option value="${n}"${settings.longShots === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
            <label>First plan year<select name="startYear">${[defaultStart - 1, defaultStart, defaultStart + 1].map((y) => `<option${settings.startYear === y ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
            <label>Plan name<input name="name" value="${esc(settings.name)}" maxlength="80"></label>
          </div>
          <label class="hp-check"><input type="checkbox" name="preferLongShot"${settings.preferLongShot ? ' checked' : ''}> Prefer a long-shot first choice in random-draw states</label>
          ${signedIn ? `<label class="hp-check"><input type="checkbox" name="useSaved"${settings.useSaved ? ' checked' : ''}${savedHuntIds.length ? '' : ' disabled'}> Target my saved hunts${savedHuntIds.length ? ` (${savedHuntIds.length})` : ' (none saved yet)'}</label>` : ''}
          ${urlHunt ? `<p class="hf-hint">Including the hunt you added from the Hunt Explorer as a target.</p>` : ''}
        </fieldset>
        <div class="hp-row">
          <button type="submit" class="btn btn-accent">Build my plan</button>
          ${signedIn ? '<button type="button" class="btn hp-btn-quiet" data-save-plan hidden>Save plan</button>' : '<button type="button" class="btn hp-btn-quiet" data-save-plan hidden>Save in this browser</button>'}
        </div>
      </form>
      <p class="pl-status hp-status" role="status" aria-live="polite" hidden></p>
      <div class="pl-out" aria-labelledby="pl-out-h"></div>
    </div>`;
    if (lastPlan) renderPlan(lastPlan);
    const saveBtn = root.querySelector('[data-save-plan]');
    if (saveBtn) saveBtn.hidden = !(lastPlan && lastPlan.plan);
  }

  function huntersHTML() {
    if (signedIn && !profiles.length && !loadError) {
      return `<p class="small">No hunters on your account yet. <a href="/account/#hunters">Add hunters in your account</a> — name, home state and points — then come back.</p>`;
    }
    const picks = profiles.length
      ? `<div class="hp-checks">${profiles.map((p) => `<label class="hp-check"><input type="checkbox" name="hunter" value="${esc(p.id)}"${settings.hunterIds.includes(p.id) ? ' checked' : ''}> ${esc(p.name || 'Unnamed hunter')}
          <span class="small">${esc(residencySummary(p))}</span></label>`).join('')}</div>`
      : '';
    if (signedIn) return `${picks}<p class="hf-hint"><a href="/account/#hunters">Edit hunters, residency and points</a></p>`;
    return `${picks}${localEditorHTML()}`;
  }

  function residencySummary(p) {
    if (!p.homeState) return `(${titleCase(p.residency || 'residency not set')})`;
    const home = bySlug[p.homeState];
    return home ? `(${home.name} resident)` : '(nonresident in all listed states)';
  }

  function localEditorHTML() {
    const pointStates = states.filter((s) => s.hasPoints);
    // The first hunter starts with the home state and points already kept on My Points; nothing is saved until "Add hunter".
    let stored = null;
    try { stored = readStored(localStorage.getItem(LOCAL_PROFILE)).profile; } catch { /* storage blocked */ }
    const mine = profiles.length ? null : hunterFromMyPoints(stored, states);
    const homeIs = (v) => (mine && mine.homeState === v ? ' selected' : '');
    const has = (s, sp) => (mine && mine.points[s.slug] && mine.points[s.slug][sp] !== undefined ? mine.points[s.slug][sp] : '');
    return `<details class="pl-local-editor"${profiles.length ? '' : ' open'}>
      <summary>${profiles.length ? 'Add another hunter' : 'Add a hunter to start'}</summary>
      ${mine ? '<p class="hf-hint">Filled in from <a href="/points/">My Points</a>. Check it, then select “Add hunter”. Changes here do not change My Points.</p>' : ''}
      <div class="hp-grid">
        <label>Name<input data-new="name" autocomplete="off" value="${esc(mine ? mine.name : '')}"></label>
        <label>Home state<select data-new="homeState"><option value="">Choose…</option>${states.map((s) => `<option value="${esc(s.slug)}"${homeIs(s.slug)}>${esc(s.name)}</option>`).join('')}<option value="other"${homeIs('other')}>Another state</option></select></label>
      </div>
      ${pointStates.map((s) => `<fieldset class="acct-points"><legend>${esc(s.name)} preference points ${getYours(s.slug)}</legend><div class="hp-grid hp-grid-points">
        ${(s.species || []).map((sp) => `<label>${esc(sp)}<input type="number" min="0" max="99" step="1" inputmode="numeric" data-new-points="${esc(s.slug)}" data-species="${esc(sp)}" value="${esc(has(s, sp))}"></label>`).join('')}</div></fieldset>`).join('')}
      <div class="hp-row"><button type="button" class="btn btn-sm hp-btn-forest" data-add-local>Add hunter</button>
      ${profiles.length ? '<button type="button" class="hp-link-btn hp-danger-link" data-clear-local>Remove all local hunters</button>' : ''}</div>
    </details>`;
  }

  function readForm() {
    const form = root.querySelector('.pl-setup');
    const fd = new FormData(form);
    settings.hunterIds = fd.getAll('hunter').map(String);
    settings.states = fd.getAll('state').map(String);
    settings.species = fd.getAll('species').map(String);
    settings.longShots = Number(fd.get('longShots') || 0);
    settings.startYear = Number(fd.get('startYear') || defaultStart);
    settings.name = String(fd.get('name') || '').trim() || 'My Five-Year Plan';
    settings.preferLongShot = !!fd.get('preferLongShot');
    settings.useSaved = !!fd.get('useSaved');
  }

  /* ------------------------------------------------------------ build -- */

  async function build() {
    readForm();
    const status = root.querySelector('.pl-status');
    const out = root.querySelector('.pl-out');
    const hunters = profiles.filter((p) => settings.hunterIds.includes(p.id));
    if (!hunters.length) { setStatus(status, 'Choose at least one hunter.', 'error'); focusEl(root.querySelector('[name=hunter], [data-new=name], .pl-box a')); return; }
    if (!settings.states.length) { setStatus(status, 'Choose at least one state.', 'error'); focusEl(root.querySelector('[name=state]')); return; }

    setStatus(status, 'Loading hunt data and building your plan…');
    out.setAttribute('aria-busy', 'true');

    let engine;
    try { engine = await import('/engine/plan.js'); } catch { engine = null; }
    const results = await Promise.all(settings.states.map((s) => loadStateHunts(s)));
    out.removeAttribute('aria-busy');
    if (!engine || typeof engine.buildMultiStatePlan !== 'function') {
      out.innerHTML = emptyHTML('Data unavailable', 'The planning engine could not be loaded. Refresh the page to try again.');
      setStatus(status, 'Data unavailable', 'error');
      return;
    }

    const stateStatus = {};
    const huntsByState = {};
    for (const r of results) {
      if (r.kind === 'coming-soon') stateStatus[r.state] = 'coming-soon';
      else if (r.kind === 'unavailable') stateStatus[r.state] = 'unavailable';
      else if (!r.hunts.some(hasPaid)) stateStatus[r.state] = 'locked';
      else { stateStatus[r.state] = 'ok'; huntsByState[r.state] = r.hunts; }
    }
    // The page's "needs a paid plan" box is for hunters without one.
    if (Object.values(stateStatus).includes('ok')) { const box = document.querySelector('.fy-pro'); if (box) box.hidden = true; }
    const huntIndex = new Map(results.flatMap((r) => r.hunts.map((h) => [h.id, h])));

    // A saved id holds the year it was saved in. The hunts here are the newest list, so an older one is found by its number.
    const yearOf = new Map(results.filter((r) => r.hunts.length).map((r) => [r.state, r.hunts[0].id.match(/-(20\d\d)-/)]).filter(([, m]) => m).map(([s, m]) => [s, m[1]]));
    const newest = (id) => { const m = huntIndex.has(id) ? null : /^([a-z-]+)-(20\d\d)-(.+)$/.exec(id); const now = m && yearOf.has(m[1]) ? `${m[1]}-${yearOf.get(m[1])}-${m[3]}` : id; return huntIndex.has(now) ? now : id; };
    const targets = [...(settings.useSaved ? savedHuntIds : []), ...(urlHunt ? [urlHunt] : [])].map(newest);
    const byHunter = {};
    for (const h of hunters) {
      const a = settings.actions[h.id];
      if (a && Object.keys(a).length) byHunter[h.id] = { actions: a };
    }
    const goals = {
      states: Object.keys(huntsByState),
      species: settings.species,
      longShots: settings.longShots,
      preferLongShot: settings.preferLongShot,
      targetHuntIds: targets,
      byHunter,
    };

    let plan = null;
    if (Object.keys(huntsByState).length) {
      try {
        plan = engine.buildMultiStatePlan(hunters, huntsByState, goals, settings.startYear, 5);
      } catch (err) {
        console.error(err);
        out.innerHTML = emptyHTML('Data unavailable', 'Your plan could not be built from the current data. Please try again or report the problem to support.');
        setStatus(status, 'Data unavailable', 'error');
        return;
      }
    }
    lastPlan = { plan, stateStatus, huntIndex, hunters, settings: JSON.parse(JSON.stringify(settings)), builtAt: new Date().toISOString() };
    renderPlan(lastPlan, true);
    const saveBtn = root.querySelector('[data-save-plan]');
    if (saveBtn) saveBtn.hidden = !plan;
    setStatus(status, plan ? `Plan built for ${hunters.length} ${hunters.length === 1 ? 'hunter' : 'hunters'}, ${settings.startYear}–${settings.startYear + 4}.` : Object.values(stateStatus).includes('locked') ? 'Your plan is ready to build, but the years are part of Pro.' : 'No state in this plan has data you can use yet.', plan ? 'success' : 'info');
  }

  /* ----------------------------------------------------------- render -- */

  function renderPlan({ plan, stateStatus, huntIndex, hunters }, focus) {
    const out = root.querySelector('.pl-out');
    const years = plan ? plan.years : Array.from({ length: 5 }, (_, i) => settings.startYear + i);
    const stateRows = settings.states.filter((s) => stateStatus[s]);
    const notice = stateRows.filter((s) => stateStatus[s] !== 'ok').map((s) => stateNotice(s, stateStatus[s])).join('');

    const huntersOut = plan ? plan.hunters : hunters.map((h) => ({ hunterId: h.id, name: h.name, years: years.map((year) => ({ year, applications: [], overlaps: [], undated: [] })), states: {}, notes: [] }));

    out.innerHTML = `<h2 id="pl-out-h" class="pl-h" tabindex="-1">${esc(settings.name)} · ${years[0]}–${years[years.length - 1]}</h2>
      ${notice}
      ${(plan && plan.warnings || []).filter((w) => w.type === 'no-hunters' || w.type === 'unsupported-state').map((w) => `<p class="callout hp-warn">${esc(w.message)}</p>`).join('')}
      ${huntersOut.map((h) => hunterHTML(h, years, stateRows, stateStatus, huntIndex)).join('')}
      ${plan && plan.party ? `<section class="pl-party" aria-label="Party notes"><h3>Hunting as a party</h3><ul>${plan.party.notes.map((n) => `<li>${esc(prettyStates(n))}</li>`).join('')}</ul>
        ${plan.party.sharedHunts.length ? `<p class="small">Recommended to more than one hunter: ${plan.party.sharedHunts.map((s) => esc(codeOf(s.huntId, huntIndex))).join(', ')}.</p>` : ''}</section>` : ''}
      <p class="disclaimer" role="note">${esc((plan && plan.disclaimer) || 'HuntPlan projections are based only on published historical draw data. They are not guarantees. Confirm hunt codes, dates, rules and deadlines with the state wildlife agency before applying.')}</p>`;
    if (focus) focusEl(out.querySelector('#pl-out-h'));
  }

  function stateNotice(slug, st) {
    const name = (bySlug[slug] || {}).name || titleCase(slug);
    if (st === 'coming-soon') return `<div class="hf-notice"><span class="pill pill-soon">Data Coming Soon</span> <strong>${esc(name)}</strong> <span>Verified hunt data isn’t loaded yet, so ${esc(name)} is left out of this plan.</span></div>`;
    if (st === 'unavailable') return `<div class="hf-notice hf-notice-error"><strong>${esc(name)}: Data unavailable.</strong> <span>Try building the plan again in a moment.</span></div>`;
    if (st === 'locked') return `<div class="hf-notice">${lockHTML(name)}</div>`;
    return '';
  }

  function hunterHTML(h, years, stateRows, stateStatus, huntIndex) {
    const profile = profiles.find((p) => p.id === h.hunterId) || {};
    const okStates = stateRows.filter((s) => stateStatus[s] === 'ok');
    const cellApps = (y, s) => (h.years.find((x) => x.year === y) || { applications: [] }).applications.filter((a) => a.state === s);
    const statusCell = (s) => ({ 'coming-soon': 'Data Coming Soon', unavailable: 'Data unavailable', locked: 'Subscription required' }[stateStatus[s]] || '');

    const table = `<div class="pl-grid-wrap"><table class="table pl-grid">
      <caption class="visually-hidden">${esc(h.name || 'Hunter')} — plan by state and year</caption>
      <thead><tr><th scope="col">State</th>${years.map((y) => `<th scope="col">${y}</th>`).join('')}</tr></thead>
      <tbody>${stateRows.map((s) => `<tr><th scope="row">${esc((bySlug[s] || {}).name || titleCase(s))}<br><span class="small">${esc(residencyFor(profile, s) === 'resident' ? 'Resident' : 'Nonresident')}</span></th>
        ${stateStatus[s] === 'ok'
          ? years.map((y) => `<td>${appsHTML(cellApps(y, s), huntIndex)}</td>`).join('')
          : `<td colspan="${years.length}" class="pl-na">${statusCell(s)}</td>`}</tr>`).join('')}</tbody>
    </table></div>`;

    const cards = `<div class="pl-years">${years.map((y) => {
      const yr = h.years.find((x) => x.year === y) || { overlaps: [] };
      return `<article class="pl-year" aria-labelledby="pl-y-${esc(h.hunterId)}-${y}">
        <h4 id="pl-y-${esc(h.hunterId)}-${y}">${y}</h4>
        ${stateRows.map((s) => `<div class="pl-year-state"><h5>${esc((bySlug[s] || {}).name || titleCase(s))}</h5>
          ${stateStatus[s] === 'ok' ? appsHTML(cellApps(y, s), huntIndex) : `<p class="pl-na">${statusCell(s)}</p>`}</div>`).join('')}
        ${overlapHTML(yr, huntIndex)}
      </article>`;
    }).join('')}</div>`;

    // Same pair every year → one line listing the years.
    const pairs = new Map();
    for (const yr of h.years) for (const o of yr.overlaps || []) {
      const k = `${o.a}|${o.b}`;
      if (!pairs.has(k)) pairs.set(k, { o, years: [] });
      pairs.get(k).years.push(yr.year);
    }
    const undated = [...new Set(h.years.flatMap((yr) => yr.undated || []))];
    const overlaps = [...pairs.values()].map(({ o, years: ys }) => overlapHTML({ year: ys.length > 1 ? ys.join(', ') : ys[0], overlaps: [o], undated: [] }, huntIndex, true)).join('')
      + (undated.length ? `<p class="small">Season dates unknown for ${undated.map((id) => esc(codeOf(id, huntIndex))).join(', ')} — conflicts can’t be checked.</p>` : '');
    const reasons = okStates.map((s) => {
      const st = h.states && h.states[s];
      if (!st) return '';
      const ch = st.recommendation.choices;
      return `<div class="pl-why-state"><h5>${esc((bySlug[s] || {}).name || titleCase(s))}</h5>
        ${ch.length ? `<ul>${ch.map((c) => `<li><strong>${esc(CHOICE[c.role] || titleCase(c.role))}: ${esc(codeOf(c.huntId, huntIndex))}</strong> — ${esc(c.reason)}</li>`).join('')}</ul>` : '<p class="small">No hunts with usable data matched these goals — insufficient data.</p>'}
        ${st.recommendation.notes.length ? `<ul class="small">${st.recommendation.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div>`;
    }).join('');

    const adjust = okStates.filter((s) => (bySlug[s] || {}).hasPoints).map((s) => `<fieldset class="pl-adjust"><legend>Adjust ${esc((bySlug[s] || {}).name)} years</legend>
      <div class="hp-grid hp-grid-points">${years.map((y) => {
        const cur = (((settings.actions[h.hunterId] || {})[s]) || {})[y] || '';
        return `<label>${y}<select data-action-hunter="${esc(h.hunterId)}" data-action-state="${esc(s)}" data-action-year="${y}">
          <option value="">Recommended</option><option value="build"${cur === 'build' ? ' selected' : ''}>Build a point</option><option value="apply"${cur === 'apply' ? ' selected' : ''}>Apply</option><option value="burn"${cur === 'burn' ? ' selected' : ''}>Use points</option></select></label>`;
      }).join('')}</div><p class="hf-hint">Changes rebuild the plan. Point projections assume one point per unsuccessful year and do not model point creep.</p></fieldset>`).join('');

    return `<section class="pl-hunter" aria-labelledby="pl-h-${esc(h.hunterId)}">
      <h3 id="pl-h-${esc(h.hunterId)}">${esc(h.name || 'Hunter')}</h3>
      ${h.notes.length ? `<ul class="small">${h.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      ${okStates.map((s) => pointsHeldChart(h.years, { state: s, name: (bySlug[s] || {}).name || titleCase(s) })).join('')}
      ${table}${cards}
      ${overlaps ? `<div class="pl-overlaps" role="note"><h4>Season conflicts</h4>${overlaps}</div>` : ''}
      ${reasons ? `<details class="pl-why"><summary>Why these hunts</summary>${reasons}</details>` : ''}
      ${adjust}
    </section>`;
  }

  function appsHTML(apps, huntIndex) {
    if (!apps.length) return '<p class="pl-na">No application planned</p>';
    return `<ul class="pl-apps">${apps.map((a) => {
      const h = huntIndex.get(a.huntId);
      const odds = a.huntId
        ? (a.oddsLabel ? `Odds ${a.oddsLabel}${a.dataYear ? ` (${a.dataYear} data)` : ''}` : isNum(a.odds) ? `Historical odds ${fmtPct(a.odds, 1)}${a.dataYear ? ` (${a.dataYear} data)` : ''}` : 'Odds: insufficient data')
        : '';
      return `<li class="pl-app pl-act-${esc(a.action)}">
        <span class="pl-choice">${esc(CHOICE[a.choice] || titleCase(a.choice))} · ${esc(ACTION[a.action] || titleCase(a.action))}</span>
        ${a.huntId ? `<a class="hp-code" href="/hunts/?${new URLSearchParams({ state: a.state, hunt: a.huntId })}">${esc(a.huntCode || codeOf(a.huntId, huntIndex))}</a> <span class="pl-hunt-name">${esc(a.huntName || (h && h.name) || '')}</span> ${unitMapLink(a.state, a.huntCode || codeOf(a.huntId, huntIndex), { name: a.huntName || '' })}` : ''}
        ${isNum(a.points) ? `<span class="pl-points">${a.points} point${a.points === 1 ? '' : 's'} held</span>` : ''}
        ${odds ? `<span class="pl-odds">${esc(odds)}</span>` : ''}
        <span class="pl-cat pl-cat-${esc(a.category)}">${esc(CATEGORY[a.category] || titleCase(a.category))}</span>
        ${a.note ? `<span class="pl-note">${esc(a.note)}</span>` : ''}
      </li>`;
    }).join('')}</ul>`;
  }

  function overlapHTML(yr, huntIndex, withYear) {
    const parts = (yr.overlaps || []).map((o) => {
      const A = huntIndex.get(o.a); const B = huntIndex.get(o.b);
      return `<p class="pl-overlap">⚠︎ ${withYear ? `<strong>${yr.year}:</strong> ` : ''}${esc(codeOf(o.a, huntIndex))} (${esc(A ? seasonText(A) : '')}) and ${esc(codeOf(o.b, huntIndex))} (${esc(B ? seasonText(B) : '')}) overlap by ${o.days} day${o.days === 1 ? '' : 's'} if both are drawn. Dates are from the data year — confirm current dates.</p>`;
    });
    if ((yr.undated || []).length && withYear) parts.push(`<p class="small">${yr.year}: season dates unknown for ${yr.undated.map((id) => esc(codeOf(id, huntIndex))).join(', ')} — conflicts can’t be checked.</p>`);
    return parts.join('');
  }

  const codeOf = (id, idx) => { const h = idx.get(id); return h ? h.huntCode : id; };
  const prettyStates = (text) => states.reduce((t, s) => t.replace(new RegExp(`\\b${s.slug}\\b`, 'g'), s.name), String(text));

  /* ------------------------------------------------------------- save -- */

  async function save() {
    if (!lastPlan || !lastPlan.plan) return;
    const status = root.querySelector('.pl-status');
    const record = { name: settings.name, version: lastPlan.plan.version, settings: lastPlan.settings, result: lastPlan.plan, updatedAt: new Date().toISOString() };
    if (!signedIn) {
      writeLocal(LOCAL_PLAN, { settings: lastPlan.settings, updatedAt: record.updatedAt });
      setStatus(status, 'Plan settings saved in this browser.', 'success');
      return;
    }
    setStatus(status, 'Saving plan…');
    const ids = lastPlan.hunters.map((h) => h.id);
    const res = await Promise.all(ids.map((profileId) => api('/api/plans', { method: 'PUT', body: { profileId, name: settings.name, plan: record } })));
    const bad = res.find((r) => !r.ok);
    if (bad) { setStatus(status, bad.unauthorized ? 'Your session ended. Sign in again to save.' : bad.error, 'error'); return; }
    setStatus(status, `Plan saved to your account · ${fmtDate(record.updatedAt)}.`, 'success');
  }

  /* ----------------------------------------------------------- events -- */

  root.addEventListener('submit', (e) => { e.preventDefault(); build(); });
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'state') { readForm(); const had = t.value; render(); const el = root.querySelector(`[name=state][value="${CSS.escape(had)}"]`); if (el) el.focus(); return; }
    if (t.dataset.actionHunter) {
      const { actionHunter: hid, actionState: st, actionYear: y } = t.dataset;
      settings.actions[hid] ||= {};
      settings.actions[hid][st] ||= {};
      if (t.value) settings.actions[hid][st][y] = t.value; else delete settings.actions[hid][st][y];
      const sel = `[data-action-hunter="${CSS.escape(hid)}"][data-action-state="${CSS.escape(st)}"][data-action-year="${y}"]`;
      build().then(() => { const el = root.querySelector(sel); if (el) el.focus(); });
    }
  });
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-save-plan]')) { save(); return; }
    if (e.target.closest('[data-add-local]')) {
      readForm();
      const box = root.querySelector('.pl-local-editor');
      const name = box.querySelector('[data-new=name]').value.trim();
      const homeState = box.querySelector('[data-new=homeState]').value || null;
      if (!name) { toast('Give the hunter a name.', 'error'); box.querySelector('[data-new=name]').focus(); return; }
      if (!homeState) { toast('Choose a home state so residency is correct.', 'error'); box.querySelector('[data-new=homeState]').focus(); return; }
      const points = {};
      for (const inp of box.querySelectorAll('[data-new-points]')) {
        const v = readWholePoints(inp.value, inp.validity.badInput);
        if (!v.ok) { const st = root.querySelector('.pl-status'); setStatus(st, `${inp.dataset.species}: ${v.error}`, 'error'); toast(`${inp.dataset.species}: ${v.error}`, 'error'); inp.setAttribute('aria-invalid', 'true'); inp.focus(); return; }
        inp.removeAttribute('aria-invalid');
        if (v.value !== null) (points[inp.dataset.newPoints] ||= {})[inp.dataset.species] = v.value;
      }
      const p = { id: uid(), name, homeState, residency: homeState !== 'other' ? 'resident' : 'nonresident', points };
      profiles.push(p);
      settings.hunterIds.push(p.id);
      writeLocal(LOCAL_HUNTERS, profiles);
      render();
      toast(`${name} added (saved in this browser)`, 'success');
      focusEl(root.querySelector(`[name=hunter][value="${CSS.escape(p.id)}"]`));
      return;
    }
    if (e.target.closest('[data-clear-local]')) {
      if (!confirm('Remove all hunters saved in this browser?')) return;
      profiles = [];
      settings.hunterIds = [];
      lastPlan = null;
      writeLocal(LOCAL_HUNTERS, []);
      render();
    }
  });

  if (settings.hunterIds.length && ((storedPlan && storedPlan.settings) || urlHunt)) build();
}
