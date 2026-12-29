// Planning tools on the web (/tools/<key>/). Mount: <div id="tool-app" data-tool="<key>" data-states='[...]'>.
// The math is engine/tools/ (verbatim copies of the app's functions, parity-tested against the apps); this file
// is only the screen. Data:
//   subscriber ("included" in /api/me)  GET /api/hunts?state=&view=tools → every hunt's tool record (paid)
//   everyone else                        the Pro lock (link to /pricing/); Overlapping Hunt Pressure runs on the
//                                        public hunt list (season dates, units and tag counts are free)
// Hunters, target hunts, plan choices and rejected hunts are kept in localStorage on this device only.
// Residents and nonresidents read their own tables (engine/tools/index.js); tools whose app model is
// resident-only say so for nonresidents. Idaho has no points: points-only tools show the Idaho app's wording.

import { api, esc } from './lib.js';
import { accessFor, loadStateHunts } from './hunt-data.js';
import { overlapChart } from './tools-charts.js';
import { getYours } from './points-links.js';
import { hunterFromMyPoints, readStored } from './my-hunter.js';
import { LOCAL_PROFILE } from './western-plan-lib.js';
import { createTools, toolByKey, toolAppliesTo } from '/engine/tools/index.js';

const mount = document.getElementById('tool-app');
if (mount) init(mount);

/* ------------------------------------------------------------ storage -- */
const store = {
  get(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(`hp.tools.${key}`)); return v ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`hp.tools.${key}`, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  },
};

const slugify = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const huntHref = (slug, code) => `/${slug}/hunts/${slugify(code)}/`;
const NA = 'N/A';
const show = (v) => (v === undefined || v === null || v === '' ? NA : String(v));
const field = (label, value, cls = '') => `<div class="${cls}"><dt>${esc(label)}</dt><dd>${esc(show(value))}</dd></div>`;
const facts = (rows) => `<dl class="facts facts-tight tool-facts">${rows.join('')}</dl>`;
const PAID_DETAIL_KEYS = ['projected2027ByResidency', 'modeledDrawOddsByPoint', 'pointDrawRows', 'firstChoiceApplicants2025', 'firstChoiceApplicants2026', 'secondChoiceDrawOdds2026', 'modeledRandomOddsPct'];

/* --------------------------------------------------------------- data -- */
const dataCache = new Map();

/** Tool records for a subscriber: { records } | { error }. */
async function loadPaidRecords(slug) {
  const key = `paid:${slug}`;
  if (!dataCache.has(key)) {
    dataCache.set(key, (async () => {
      const r = await api(`/api/hunts?${new URLSearchParams({ state: slug, view: 'tools' })}`);
      if (!r.ok || !r.data) return { error: r.error || 'Data unavailable' };
      if (!r.data.paid) return { locked: true };
      const rows = Array.isArray(r.data.hunts) ? r.data.hunts : [];
      const records = rows.map((h) => h && h.details).filter((d) => d && d.huntNumber !== undefined);
      const full = records.some((d) => PAID_DETAIL_KEYS.some((k) => k in d));
      if (!records.length || !full) return { error: 'The full planning data is not available from the server yet. Please try again later.' };
      return { records, year: r.data.year || null };
    })());
  }
  return dataCache.get(key);
}

/** Public hunt list (free fields only) as app records. */
async function loadPublicRecords(slug) {
  const key = `pub:${slug}`;
  if (!dataCache.has(key)) {
    dataCache.set(key, loadStateHunts(slug).then((d) => (d.kind === 'ok' ? { records: d.hunts.map((h) => h.details).filter((x) => x && x.huntNumber !== undefined), year: d.year } : { error: d.kind === 'coming-soon' ? 'Data coming soon for this state.' : 'Hunt data is unavailable right now.' })));
  }
  return dataCache.get(key);
}

const toolsCache = new Map();
function toolsFor(slug, mode, records) {
  const key = `${slug}:${mode}`;
  if (!toolsCache.has(key)) toolsCache.set(key, createTools(slug, records));
  return toolsCache.get(key);
}

/* --------------------------------------------------- the plan worker -- */
let worker = null;
let workerSlug = null;
let msgId = 0;
const pending = new Map();
function planInWorker(slug, records, tools, args) {
  if (typeof Worker === 'undefined') return Promise.resolve(tools.myHuntPlan(args));
  try {
    if (!worker || workerSlug !== slug) {
      if (worker) worker.terminate();
      worker = new Worker('/engine/tools/worker.js', { type: 'module' });
      workerSlug = slug;
      worker.onmessage = (e) => { const p = pending.get(e.data.id); if (p) { pending.delete(e.data.id); p(e.data); } };
      worker.onerror = () => { for (const p of pending.values()) p({ ok: false, error: 'worker failed' }); pending.clear(); worker = null; };
      const id = ++msgId;
      pending.set(id, () => {});
      worker.postMessage({ id, type: 'init', slug, records });
    }
    const id = ++msgId;
    return new Promise((resolve) => {
      pending.set(id, (m) => resolve(m.ok ? m.result : tools.myHuntPlan(args)));
      worker.postMessage({ id, type: 'plan', args });
    });
  } catch {
    return Promise.resolve(tools.myHuntPlan(args));
  }
}

/* ---------------------------------------------------------------- app -- */
async function init(el) {
  const tool = toolByKey(el.dataset.tool);
  if (!tool) return;
  let states = [];
  try { states = JSON.parse(el.dataset.states || '[]'); } catch { states = []; }
  const lockHtml = el.innerHTML;
  const q = new URLSearchParams(location.search);
  const wanted = q.get('state');
  const first = states.find((s) => s.slug === wanted) || states.find((s) => s.applies) || states[0];
  const ui = { el, tool, states, lockHtml, slug: first ? first.slug : null };
  await showState(ui);
}

/** The controls were drawn again: focus goes back to the button that was pressed. */
function refocus(box, pressed) {
  const same = (b) => Object.keys(pressed.dataset).length > 0 && Object.entries(pressed.dataset).every(([k, v]) => b.dataset[k] === v);
  [...box.querySelectorAll('button')].find(same)?.focus({ preventScroll: true });
}

function stateTabs(ui) {
  if (ui.states.length < 2) return '';
  return `<div class="tool-tabs" role="tablist" aria-label="State">${ui.states.map((s) => `<button type="button" role="tab" class="tool-tab${s.slug === ui.slug ? ' is-on' : ''}" aria-selected="${s.slug === ui.slug}" data-state="${esc(s.slug)}">${esc(s.name)}</button>`).join('')}</div>`;
}

function bindTabs(ui) {
  ui.el.querySelectorAll('.tool-tab').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.state === ui.slug) return;
    ui.slug = b.dataset.state;
    const u = new URL(location.href); u.searchParams.set('state', ui.slug); history.replaceState(null, '', u);
    showState(ui).then(() => ui.el.querySelector('.tool-tab.is-on')?.focus({ preventScroll: true }));
  }));
}

async function showState(ui) {
  const { el, tool } = ui;
  const st = ui.states.find((s) => s.slug === ui.slug);
  if (!st) { el.innerHTML = '<p>No state is available for this tool yet.</p>'; return; }
  // The page already shows a worked example (src/tools-pages.mjs): it stays until the tool itself is ready.
  if (!el.querySelector('.tool-example')) el.innerHTML = `${stateTabs(ui)}<p class="small">Loading ${esc(st.name)}…</p>`;
  bindTabs(ui);
  if (!toolAppliesTo(tool, st.slug)) {
    el.innerHTML = `${stateTabs(ui)}<div class="callout tool-na"><p><strong>${esc(tool.title)} does not apply to ${esc(st.name)}.</strong></p><p>${esc(notApplicableText(tool, st))}</p></div>`;
    bindTabs(ui);
    return;
  }
  const access = await accessFor(st.slug);
  let data = null;
  let mode = 'locked';
  if (access === 'included') {
    data = await loadPaidRecords(st.slug);
    mode = data.records ? 'paid' : data.locked ? 'locked' : 'error';
  }
  if (mode !== 'paid' && tool.key === 'overlap-pressure') {
    const pub = await loadPublicRecords(st.slug);
    if (pub.records) { data = pub; mode = 'free'; }
  }
  if (mode === 'locked' || (mode === 'error' && tool.key !== 'overlap-pressure')) {
    const note = mode === 'error'
      ? `<p class="hp-warn">${esc(data.error)}</p>`
      : access === null
        ? `<p class="small">Subscribers: <a href="/account/">sign in</a> to use this tool.</p>`
        : `<p class="small">Your account does not include ${esc(st.name)} yet. <a href="/pricing/">See plans</a>.</p>`;
    // Overlapping Hunt Pressure is free: when its hunt list can't load, say so and keep the example, never a Pro lock.
    el.innerHTML = tool.key === 'overlap-pressure'
      ? `${stateTabs(ui)}<p class="hp-warn">The hunt list couldn’t be loaded. Check your connection and reload the page.</p>${ui.lockHtml}`
      : `${stateTabs(ui)}${ui.lockHtml.includes('pro-lock') ? ui.lockHtml : lockFallback(tool)}${note}`;
    bindTabs(ui);
    return;
  }
  if (!data || !data.records) {
    el.innerHTML = `${stateTabs(ui)}<p class="hp-warn">${esc((data && data.error) || 'Hunt data is unavailable right now.')}</p>`;
    bindTabs(ui);
    return;
  }
  const tools = toolsFor(st.slug, mode, data.records);
  const view = { ui, st, tools, mode, records: data.records, paid: mode === 'paid' };
  renderTool(view);
}

function lockFallback(tool) {
  return `<section class="pro-lock"><div class="pro-lock-head"><span class="pill pill-pro">Pro</span><h2>${esc(tool.title)}</h2></div><p class="pro-lock-cta"><a class="btn btn-accent btn-sm" href="/pricing/">See plans</a> <a class="btn btn-ghost btn-ghost-dark btn-sm" href="/account/">Sign in</a></p></section>`;
}

function notApplicableText(tool, st) {
  if (st.slug === 'idaho' && tool.key === 'seed-calculator') return 'Not available in Idaho: IDFG publishes no draw seed and no applicant random numbers.';
  if (st.slug === 'idaho' && tool.key === 'target-hunts') return 'Not used in Idaho: no points. Every Idaho controlled hunt is one random drawing, so there is no draw level, point creep or years-to-draw.';
  return `${st.name} has no preference points, so this points-only tool does not apply.`;
}

/* ------------------------------------------------------ shared pieces -- */
const POINT_SPECIES = ['Buck Deer', 'Elk', 'Pronghorn', 'Antlerless Deer', 'Spring Bear'];
/** The person shown on My Points as a tools hunter ({ name, homeState, residency, points }), or null. */
function myPoints(view) {
  let text = null;
  try { text = localStorage.getItem(LOCAL_PROFILE); } catch { /* blocked */ }
  const { status, profile } = readStored(text);
  return status === 'ok' ? hunterFromMyPoints(profile, [{ slug: view.st.slug, hasPoints: view.st.slug === 'oregon', species: POINT_SPECIES }]) : null;
}
function residencyOf(view) {
  const picked = store.get(`residency.${view.st.slug}`, null);
  if (picked) return picked === 'Nonresident' ? 'Nonresident' : 'Resident';
  const mine = myPoints(view);
  return mine && mine.homeState && mine.homeState !== view.st.slug ? 'Nonresident' : 'Resident';
}

function loadHunters(view) {
  const list = store.get(`hunters.${view.st.slug}`, null);
  if (Array.isArray(list) && list.length) return list.map((h) => ({ ...view.tools.makeHunter(1), ...h, points: { ...view.tools.makeHunter(1).points, ...(h.points || {}) } }));
  const h = view.tools.makeHunter(1);
  // Nothing typed here yet: start from the person shown on My Points.
  const mine = myPoints(view);
  const points = { ...h.points };
  for (const [sp, n] of Object.entries((mine && mine.points[view.st.slug]) || {})) { const k = Object.keys(points).find((x) => x.toLowerCase() === sp.toLowerCase().replace(/[^a-z]/g, '')); if (k) points[k] = String(n); }
  return [{ ...h, id: 'h1', name: mine && mine.name !== 'Me' ? mine.name : 'Hunter 1', selected: true, points }];
}
function saveHunters(view) { store.set(`hunters.${view.st.slug}`, view.hunters); }

function residencyControl(view) {
  const r = residencyOf(view);
  return `<fieldset class="tool-seg"><legend>Residency</legend>${['Resident', 'Nonresident'].map((x) => `<label><input type="radio" name="tool-res" value="${x}"${x === r ? ' checked' : ''}> ${x === 'Resident' ? `${esc(view.st.name)} resident` : 'Nonresident'}</label>`).join('')}</fieldset>`;
}

function partyEditor(view, { weapons = false } = {}) {
  const { tools, st } = view;
  const pts = tools.hasPoints;
  const species = tools.pack.SPECIES;
  const keys = tools.pack.POINT_KEYS;
  const rows = view.hunters.map((h, i) => `<fieldset class="tool-hunter" data-i="${i}">
    <legend class="visually-hidden">Hunter ${i + 1}</legend>
    <div class="tool-hunter-top">
      <label class="tool-inline"><input type="checkbox" data-h="selected"${h.selected ? ' checked' : ''}> Apply</label>
      <label class="tool-name"><span class="visually-hidden">Name</span><input type="text" data-h="name" value="${esc(h.name)}" maxlength="40" aria-label="Hunter ${i + 1} name"></label>
      ${view.hunters.length > 1 ? `<button type="button" class="hp-link-btn" data-remove="${i}">Remove</button>` : ''}
    </div>
    ${pts ? `<div class="tool-points">${species.map((sp) => `<label><span>${esc(sp)}</span><input type="number" inputmode="numeric" min="0" max="40" step="1" data-p="${esc(keys[sp])}" value="${esc(h.points?.[keys[sp]] ?? '')}" aria-label="${esc(h.name)} ${esc(sp)} points"></label>`).join('')}</div>` : ''}
    ${pts ? `<div class="tool-youth"><label class="tool-inline"><input type="checkbox" data-h="youthHunter"${h.youthHunter ? ' checked' : ''}> Youth hunter</label>
      <label>Age <input type="number" min="0" max="99" data-h="age" value="${esc(h.age ?? '')}" aria-label="${esc(h.name)} age"></label>
      <label>Mentor points <input type="number" min="0" max="7" data-h="mentorPoints" value="${esc(h.mentorPoints ?? '')}" aria-label="${esc(h.name)} mentor points"></label></div>` : ''}
    ${weapons ? `<div class="tool-weapons" role="group" aria-label="${esc(h.name)} weapons">${['Rifle', 'Archery', 'Muzzleloader'].map((w) => `<label class="tool-inline"><input type="checkbox" data-w="${w}"${(h.weaponPreferences || []).includes(w) ? ' checked' : ''}> ${w}</label>`).join('')}</div>` : ''}
  </fieldset>`).join('');
  return `<details class="tool-party" open><summary>Hunter party (${view.hunters.filter((h) => h.selected).length} applying)</summary>
    ${pts ? `<p class="small">Points you hold today for each species. Party points are the average, rounded the way the agency rounds (.5 rounds down). ${getYours(st.slug)}</p>` : `<p class="small">${esc(st.name)} has no points; choose who applies.</p>`}
    ${rows}
    <button type="button" class="btn btn-ghost btn-sm" data-add-hunter>Add hunter</button>
  </details>`;
}

/** Target hunts keep their hunters by name, as the app does: a new name follows, a removed hunter leaves (to = null). */
function renameInTargets(view, from, to) {
  const key = `targets.${view.st.slug}`;
  const list = store.get(key, []);
  if (!list.some((t) => (t.selectedHunters || []).includes(from))) return;
  store.set(key, list.map((t) => ({ ...t, selectedHunters: (t.selectedHunters || []).map((n) => (n === from ? to : n)).filter(Boolean) })));
}

function bindParty(view, onChange) {
  const root = view.ui.el.querySelector('.tool-party:not(.tool-plan-q)');
  if (!root) return;
  root.addEventListener('change', (e) => {
    const fs = e.target.closest('.tool-hunter');
    if (!fs) return;
    const h = view.hunters[Number(fs.dataset.i)];
    const t = e.target;
    const before = view.hunters.map((x) => x.name);
    if (t.dataset.h === 'selected' || t.dataset.h === 'youthHunter') h[t.dataset.h] = t.checked;
    else if (t.dataset.h) h[t.dataset.h] = t.dataset.h === 'name' ? (t.value.trim() || `Hunter ${Number(fs.dataset.i) + 1}`) : t.value;
    else if (t.dataset.p) h.points = { ...(h.points || {}), [t.dataset.p]: t.value === '' ? '' : String(Math.max(0, Math.floor(Number(t.value) || 0))) };
    else if (t.dataset.w) {
      const set = new Set(h.weaponPreferences || []);
      if (t.checked) set.add(t.dataset.w); else set.delete(t.dataset.w);
      h.weaponPreferences = [...set];
    }
    // names must be unique: the app matches hunters by name
    const seen = new Set();
    view.hunters.forEach((x, i) => { while (seen.has(x.name)) x.name = `${x.name} ${i + 1}`; seen.add(x.name); });
    view.hunters.forEach((x, i) => { if (before[i] !== x.name) renameInTargets(view, before[i], x.name); });
    saveHunters(view);
    const sum = root.querySelector('summary');
    if (sum) sum.textContent = `Hunter party (${view.hunters.filter((x) => x.selected).length} applying)`;
    onChange();
  });
  root.addEventListener('click', (e) => {
    if (e.target.matches('[data-add-hunter]')) {
      const n = view.hunters.length + 1;
      const base = view.tools.makeHunter(n);
      let name = `Hunter ${n}`;
      for (let k = n; view.hunters.some((x) => x.name === name); k++) name = `Hunter ${k + 1}`;
      view.hunters.push({ ...base, id: `h${Date.now()}`, name, selected: false });
      saveHunters(view);
      renderTool(view);
    } else if (e.target.dataset.remove !== undefined) {
      const [gone] = view.hunters.splice(Number(e.target.dataset.remove), 1);
      renameInTargets(view, gone.name, null);
      if (!view.hunters.some((x) => x.selected)) view.hunters[0].selected = true;
      saveHunters(view);
      renderTool(view);
    }
  });
}

function codeInput(view, id, value, placeholder) {
  return `<label class="tool-code" for="${id}"><span>Hunt code</span>
    <input id="${id}" type="text" list="${id}-list" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
    <datalist id="${id}-list">${view.tools.HUNTS.map((h) => `<option value="${esc(h.huntNumber)}">${esc(h.huntName || '')}</option>`).join('')}</datalist>`;
}

function yearSelect(view, value) {
  const years = view.tools.core.PLAN_YEARS.slice(0, 5);
  return `<label class="tool-year">Plan year <select data-year>${years.map((y) => `<option${String(y) === String(value) ? ' selected' : ''}>${y}</option>`).join('')}</select></label>`;
}

function huntTitle(view, hunt) {
  return `<a href="${esc(huntHref(view.st.slug, hunt.huntNumber))}"><strong>${esc(hunt.huntNumber)}</strong> · ${esc(hunt.huntName || '')}</a>`;
}

function shell(view, controls, { party = false, weapons = false, residency = true } = {}) {
  view.hunters = view.hunters || loadHunters(view);
  view.ui.el.innerHTML = `${stateTabs(view.ui)}
    ${view.mode === 'free' ? '<p class="small tool-free-note">Free: seasons, units and tag counts. <a href="/pricing/">Subscribers</a> also see odds for each overlapping hunt.</p>' : ''}
    <div class="tool-controls">${residency ? residencyControl(view) : ''}${controls}</div>
    ${party ? partyEditor(view, { weapons }) : ''}
    <div class="tool-results" aria-live="polite"></div>`;
  bindTabs(view.ui);
  view.ui.el.querySelectorAll('input[name="tool-res"]').forEach((r) => r.addEventListener('change', () => { store.set(`residency.${view.st.slug}`, r.value); view.update(); }));
  if (party) bindParty(view, () => view.update());
  return view.ui.el.querySelector('.tool-results');
}

function renderTool(view) {
  const k = view.ui.tool.key;
  if (k === 'draw-odds') return drawOddsView(view);
  if (k === 'seed-calculator') return seedView(view);
  if (k === 'target-hunts') return targetView(view);
  if (k === 'overlap-pressure') return overlapView(view);
  if (k === 'second-choice') return secondChoiceView(view);
  if (k === 'my-hunt-plan') return planView(view);
  return null;
}

function onCode(view, inputId, key, fn) {
  const input = view.ui.el.querySelector(`#${inputId}`);
  let t = null;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { store.set(key, input.value.trim().toUpperCase()); fn(); }, 250); });
  input.addEventListener('change', () => { store.set(key, input.value.trim().toUpperCase()); fn(); });
}

/* ------------------------------------------- First / Second / Combined -- */
function drawOddsView(view) {
  const ck = `code.${view.st.slug}`;
  const yk = `year.${view.st.slug}`;
  const out = shell(view, `${codeInput(view, 'tool-code', store.get(ck, ''), 'Example 237X or 259Y')}${view.tools.hasPoints ? yearSelect(view, store.get(yk, '2027')) : ''}`, { party: true });
  view.update = () => {
    const code = store.get(ck, '');
    if (!code) { out.innerHTML = '<p class="small">Enter a hunt code.</p>'; return; }
    const r = view.tools.drawOdds({ code, hunters: view.hunters, year: store.get(yk, '2027'), residency: residencyOf(view) });
    if (!r.found) { out.innerHTML = `<p class="hp-warn">No hunt found for ${esc(code)}. Try the code without spaces or dashes.</p>`; return; }
    const nr = r.residency === 'Nonresident';
    out.innerHTML = `<div class="paid-panel tool-card-out">
      <p class="tool-hunt">${huntTitle(view, r.hunt)}<br><span class="small">${esc(r.hunt.species)} · ${esc(view.tools.core.displayWeaponType(r.hunt.weaponType))}</span></p>
      ${facts([
        view.tools.hasPoints ? field('Selected Hunter / Party Points', r.points) : '',
        field(nr ? 'Nonresident First Choice Draw Chance' : 'First Choice Draw Chance', r.firstText, 'tool-big'),
        field('First Choice Draw Path', r.path.summary),
        field('Second Choice Draw Odds', r.secondText),
        field('Combined Odds To Draw A Hunt', r.combinedText, 'tool-big'),
      ])}
      ${r.firstLabel && r.firstLabel.detail ? `<p class="small">${esc(r.firstLabel.detail)}</p>` : ''}
      ${view.tools.hasPoints && r.hunterPoints.length ? `<p class="small">Points used: ${esc(r.hunterPoints.join(' • '))}</p>` : ''}
      <p class="small">Combined odds are an estimate: first choice chance plus the backup chance of a valid second-choice leftover hunt. Second choice does not burn points.</p>
    </div>`;
  };
  onCode(view, 'tool-code', ck, view.update);
  const ys = view.ui.el.querySelector('[data-year]');
  if (ys) ys.addEventListener('change', () => { store.set(yk, ys.value); view.update(); });
  view.update();
}

/* ------------------------------------------------------ Seed Calculator -- */
function seedView(view) {
  const s = view.st.slug;
  const keys = ['code', 'pts', 'seed', 'app', 'dist'];
  const v = Object.fromEntries(keys.map((k) => [k, store.get(`seed.${k}.${s}`, '')]));
  const num = (k, label, ph) => `<label class="tool-field">${label}<input type="text" inputmode="numeric" data-seed="${k}" value="${esc(v[k])}" placeholder="${esc(ph)}"></label>`;
  const out = shell(view, `${codeInput(view, 'tool-code', v.code, 'Example TC101 or 256Y1')}${num('pts', 'Points applied with', 'Example 18')}
    <fieldset class="tool-seedpos"><legend>My seed position (after the draw)</legend>${num('seed', 'Seed number', 'Example 5418307')}${num('app', 'Application number', 'Example 5472612')}${num('dist', 'Optional: distance <span class="above">ABOVE</span> seed', 'Only if you already know it')}</fieldset>`);
  const P = view.tools.pack;
  const n = (x) => P.formatSeedNumber(x);
  const pool = (title, stats, description, showDistance) => {
    if (!stats) return '';
    return `<div class="tool-pool"><h3>${esc(title)}</h3>${description ? `<p class="small">${esc(description)}</p>` : ''}${facts([
      field('Tags in This Seed Pool', n(stats.tags)),
      field('Applicants in This Seed Pool', n(stats.applicants)),
      field('Average Applicant Spacing', `${n(stats.averageSpacing)} numbers`),
      field('Estimated Cutoff ABOVE Seed', `${n(stats.cutoffAboveSeed)} numbers`),
      field('Base Pool Odds', `${P.formatSeedPercent(stats.baseOdds, 3)} / about 1 in ${Math.max(1, Math.round(100 / stats.baseOdds)).toLocaleString()}`),
      ...(showDistance ? [
        field('Your Distance ABOVE Seed', `${n(showDistance)} numbers`),
        field('Average Estimated Position', `About ${n(stats.positionEstimate)} applicant(s) after the seed`),
        field('Average-Spacing Result', stats.distanceStatus),
        field('Estimated Draw Odds From This Position', P.formatSeedPercent(stats.conditionalChance, 1), 'tool-big'),
      ] : []),
    ])}</div>`;
  };
  view.update = () => {
    const cur = Object.fromEntries(keys.map((k) => [k, store.get(`seed.${k}.${s}`, '')]));
    if (!cur.code) { out.innerHTML = '<p class="small">Start by entering a hunt code. This tool is for fun and planning only, not an official ODFW draw prediction.</p>'; return; }
    const { found, hunt, result } = view.tools.seed({ code: cur.code, pointsAppliedWith: cur.pts, seedNumber: cur.seed, applicationNumber: cur.app, distanceAbove: cur.dist });
    if (!found) { out.innerHTML = `<p class="hp-warn">No hunt found for ${esc(cur.code)}. Try the code without spaces or dashes.</p>`; return; }
    const nr = residencyOf(view) === 'Nonresident';
    const d = result.distanceAbove;
    const showD = d !== null && d !== undefined ? d : null;
    let html = `<div class="paid-panel"><p class="tool-hunt">${huntTitle(view, hunt)}</p>${facts([
      field('Species', hunt.species),
      field('Total Tags', result.totalTags ? n(result.totalTags) : NA),
      field('First-Choice Applicants', result.applicants ? n(result.applicants) : NA),
    ])}<p class="small">${esc(result.applicantNote)}</p>`;
    if (result.incomplete) {
      html += '<p class="hp-warn">This hunt is missing total tags or applicant data, so the seed estimate cannot be calculated yet.</p></div>';
      out.innerHTML = html;
      return;
    }
    html += result.allRandom
      ? `<p>${esc(hunt.species)} tags are all drawn at random. Points are not used, so there is no point pool.</p>${facts([field('Random Tags', n(result.randomTags))])}`
      : facts([field('Estimated 75% Point-Pool Tags', n(result.pointTags)), field('Estimated 25% Random Tags', n(result.randomTags))]);
    if (result.allFirstChoiceDraw) html += '<p class="tool-good">First-choice applicants are fewer than total tags. First choice is estimated at 100%, and leftover tags may move to second choice.</p>';
    html += '</div>';
    if (result.allRandom) { /* no point pool to show */ } else if (nr) {
      html += '<div class="callout"><p><strong>Preference point pool: resident point rows.</strong> The app’s seed model reads the agency’s resident point-level applicant rows, so the point-pool cutoff and your point-pool chance are not shown for nonresidents. The random pool and second-choice pool below use all first-choice applicants.</p></div>';
    } else {
      const p = result.preference;
      html += `<div class="tool-pool"><h3>Preference Point Pool</h3><p>${esc(p.status)}</p>${facts([
        field('Point-Pool Tags', n(p.pointTags)),
        field('Cutoff Point Group', p.cutoffPoint === null ? NA : p.cutoffPoint),
        field('Your Point-Pool Chance', p.yourPointPoolChance === null ? 'Enter points above' : P.formatSeedPercent(p.yourPointPoolChance, 1), 'tool-big'),
        field('Random Pool Applicants After Point Draw', n(p.randomPoolApplicants)),
      ])}<p class="small">All unsuccessful first-choice applicants move into the 25% random pool, including applicants below the cutoff and cutoff-group applicants who did not draw in the point pool.</p></div>`;
      html += pool('Cutoff Point Group Seed Estimate', p.pointPoolStats, 'This only applies if your point level is the partial cutoff group in the 75% point-pool allocation.', showD);
    }
    html += result.allRandom
      ? pool('Random Draw', result.randomPool, 'Every first-choice applicant has the same chance at every tag.', showD)
      : pool('25% Random Pool', result.randomPool, 'This is the random pool for all first-choice applicants who did not already draw in the preference-point section.', showD);
    html += pool('Second-Choice Leftover Pool', result.secondChoicePool, 'This only applies when all first-choice applicants draw and tags are still left for second-choice applicants. Preference points do not apply to second through fifth choices.', showD);
    if (result.allFirstChoiceDraw && !result.secondChoicePool) html += '<p class="small">Leftover tags appear possible, but second-choice applicant data is not loaded for this hunt yet.</p>';
    html += showD !== null
      ? `<div class="tool-pool">${facts([field('Calculated Distance ABOVE Seed', `${n(showD)} numbers`)])}<p class="small">The app only uses distance ABOVE the seed. If your application number wraps past 10,000,000, the app still calculates the forward distance ABOVE the seed.</p></div>`
      : '<p class="small">Enter the seed number and your application number to calculate your distance ABOVE the seed automatically. You can also enter distance ABOVE seed manually.</p>';
    html += '<p class="small"><strong>Important:</strong> Fun estimate only. Actual draw results depend on final ODFW applicant data, party applications, nonresident caps, tag rounding, real random-number spacing, and official ODFW rules.</p>';
    out.innerHTML = html;
  };
  onCode(view, 'tool-code', `seed.code.${s}`, view.update);
  view.ui.el.querySelectorAll('[data-seed]').forEach((inp) => inp.addEventListener('input', () => { store.set(`seed.${inp.dataset.seed}.${s}`, inp.value.replace(/[^\d,]/g, '')); view.update(); }));
  view.update();
}

/* --------------------------------------------------------- Target Hunts -- */
function targetView(view) {
  const s = view.st.slug;
  const tk = `targets.${s}`;
  const yk = `year.${s}`;
  const out = shell(view, `${codeInput(view, 'tool-code', '', 'Add a target hunt, example 259Y')}<button type="button" class="btn btn-accent btn-sm" data-add-target>Mark as Target Hunt</button>${yearSelect(view, store.get(yk, '2027'))}`, { party: true });
  const names = () => view.hunters.filter((h) => h.selected).map((h) => h.name || 'Unnamed Hunter');
  view.update = () => {
    const targets = store.get(tk, []);
    if (residencyOf(view) === 'Nonresident') {
      out.innerHTML = '<div class="callout"><p><strong>Years to draw is a resident model.</strong> The app works out the draw year from the resident 2027 target level and point creep. It is not shown for nonresidents, so no resident figure is presented as a nonresident’s. Use the draw odds tool for the nonresident table.</p></div>';
      return;
    }
    if (!targets.length) { out.innerHTML = '<p class="small">No target hunts yet. Enter a hunt code above and choose Mark as Target Hunt. Draw year uses each hunt code’s own point creep when loaded. Missing creep values show N/A.</p>'; return; }
    const year = store.get(yk, '2027');
    out.innerHTML = targets.map((target, i) => {
      const r = view.tools.targetHunt({ target, hunters: view.hunters, year });
      if (!r || !r.found) return `<div class="paid-panel"><p>${esc(target.huntNumber)} is not in the current hunt list.</p><button type="button" class="hp-link-btn" data-del="${i}">Remove</button></div>`;
      const c = r.calc;
      return `<div class="paid-panel tool-target">
        <p class="tool-hunt">${huntTitle(view, r.hunt)}<br><span class="small">${esc(r.hunt.bagLimit || '')}</span></p>
        ${facts([
          field('Species', r.hunt.species), field('Weapon', view.tools.core.displayWeaponType(r.hunt.weaponType)),
          field('Selected Hunters', (target.selectedHunters || []).join(', ') || NA),
          field((target.selectedHunters || []).length > 1 ? 'Average Points' : 'Hunter Points', c.effectivePoints),
          field('% Chance to Draw', r.chanceLabel, 'tool-big'),
          field('Current Draw Level', c.currentDrawLevel), field('Point Creep', c.pointCreep), field('Net Gain Per Year', c.netGain),
          field('Estimated Draw Year', c.estimatedDrawYear, 'tool-big'), field('Years Until Draw', c.yearsToDraw),
          field('Projected Points That Year', c.targetYearPoints), field('Hunter Age That Year', c.hunterAges),
          field('Youth Preference Point Tag', c.youthNotes), field('Status', c.status), field('Draw History', r.drawHistory),
        ])}
        <label class="tool-field">Priority <select data-prio="${i}">${['High', 'Medium', 'Low'].map((p) => `<option${(target.priority || 'Medium') === p ? ' selected' : ''}>${p}</option>`).join('')}</select></label>
        <label class="tool-field">Notes <input type="text" maxlength="200" data-notes="${i}" value="${esc(target.notes || '')}" placeholder="Target hunt notes"></label>
        <h3>Better Path Options</h3>
        ${r.better.length ? `<ul class="tool-list">${r.better.map((b) => `<li>${huntTitle(view, b.hunt)}<br><span class="small">${esc(b.hunt.weaponType || '')} | ${esc(b.hunt.bagLimit || '')}<br>Current draw: ${esc(show(b.calc.currentDrawLevel))} | Creep: ${esc(show(b.calc.pointCreep))} | Est: ${esc(show(b.calc.estimatedDrawYear))}<br>Why this may be better: ${esc(b.reason)}</span></li>`).join('')}</ul>` : `<p class="small">${NA}</p>`}
        <p><button type="button" class="hp-link-btn" data-use="${i}">Use the current party for this hunt</button> · <button type="button" class="hp-link-btn" data-del="${i}">Remove</button></p>
      </div>`;
    }).join('');
  };
  view.ui.el.querySelector('[data-add-target]').addEventListener('click', () => {
    const code = view.ui.el.querySelector('#tool-code').value.trim();
    const hunt = view.tools.findHunt(code);
    out.querySelector('[data-target-error]')?.remove();
    if (!hunt) { out.insertAdjacentHTML('afterbegin', `<p class="hp-warn" role="alert" data-target-error>${code ? `No hunt found for ${esc(code)}.` : 'Enter a hunt code first.'}</p>`); return; }
    const list = store.get(tk, []);
    if (!list.some((t) => String(t.huntNumber) === String(hunt.huntNumber))) list.unshift({ huntNumber: hunt.huntNumber, selectedHunters: names(), priority: 'Medium', notes: '', addedAt: new Date().toISOString() });
    store.set(tk, list);
    view.update();
  });
  out.addEventListener('click', (e) => {
    const list = store.get(tk, []);
    if (e.target.dataset.del !== undefined) { list.splice(Number(e.target.dataset.del), 1); store.set(tk, list); view.update(); }
    if (e.target.dataset.use !== undefined) { list[Number(e.target.dataset.use)].selectedHunters = names(); store.set(tk, list); view.update(); }
  });
  out.addEventListener('change', (e) => {
    const list = store.get(tk, []);
    if (e.target.dataset.prio !== undefined) { list[Number(e.target.dataset.prio)].priority = e.target.value; store.set(tk, list); }
    if (e.target.dataset.notes !== undefined) { list[Number(e.target.dataset.notes)].notes = e.target.value; store.set(tk, list); }
  });
  const ys = view.ui.el.querySelector('[data-year]');
  ys.addEventListener('change', () => { store.set(yk, ys.value); view.update(); });
  view.update();
}

/* ------------------------------------------------ Overlapping pressure -- */
function overlapView(view) {
  const ck = `overlap.${view.st.slug}`;
  // A first visit starts on the hunt of the page's worked example, so the tool opens with a result.
  const example = view.st.slug === view.ui.el.dataset.exampleState ? view.ui.el.dataset.example : '';
  const saved = () => store.get(ck, example);
  const out = shell(view, codeInput(view, 'tool-code', saved(), 'Example 246R or JT102'), { residency: view.paid });
  let selected = null;
  const core = view.tools.core;
  // The app's date reader misses some agencies' date style ("Nov 1 - Nov 24"): then no overlap found proves nothing.
  const datesReadable = view.tools.HUNTS.filter((h) => core.parseSeasonRange(h.seasonDatesText)).length * 2 > view.tools.HUNTS.length;
  view.update = () => {
    const code = saved();
    if (!code) { out.innerHTML = '<p class="small">Enter a hunt code.</p>'; return; }
    const r = view.tools.overlapPressure({ code, residency: residencyOf(view) });
    if (!r.found) { out.innerHTML = `<p class="hp-warn">No hunt found for ${esc(code)}.</p>`; return; }
    if (!r.rows.length && !datesReadable) {
      out.innerHTML = `<p class="tool-hunt">${huntTitle(view, r.hunt)}<br><span class="small">${esc(r.hunt.seasonDatesText || '')}</span></p><div class="callout"><p><strong>This tool can’t read ${esc(view.st.name)}’s season dates yet.</strong> So it can’t tell which hunts overlap this one. That doesn’t mean there are none. Compare seasons in the <a href="/hunts/?states=${esc(view.st.slug)}">Hunt Explorer</a>.</p></div>`;
      return;
    }
    if (!r.rows.length) {
      out.innerHTML = `<p class="tool-hunt">${huntTitle(view, r.hunt)}</p><p>No confirmed date-overlap hunts for this same area.</p><p class="small">Deer-to-deer pressure is kept inside the same 2026 deer area. Deer-to-elk and other species can still use the WMU bridge.</p>`;
      return;
    }
    const sel = selected && r.visibleRows.find((row) => row.hunt.huntNumber === selected) || null;
    const pv = sel && view.paid ? r.preview(sel) : null;
    out.innerHTML = `<p class="tool-hunt">${huntTitle(view, r.hunt)}<br><span class="small">${esc(r.hunt.seasonDatesText || '')}</span></p>
      <p class="tool-pill"><span>Extra overlapping tags</span> <strong>${esc(r.totalTags.toLocaleString())}</strong></p>
      ${overlapChart({ slug: view.st.slug, hunt: r.hunt, rows: r.visibleRows, hidden: r.hiddenCount, level: 'h2' })}
      <p class="tool-label">Choose a hunt for a quick pressure preview.</p>
      <div class="tool-chips">${r.visibleRows.map((row) => {
        const item = row.hunt;
        const on = sel && sel.hunt.huntNumber === item.huntNumber;
        return `<button type="button" class="tool-chip${on ? ' is-on' : ''}" aria-pressed="${!!on}" data-ov="${esc(item.huntNumber)}"><strong>${esc(item.huntNumber)}</strong><span>${esc(item.species || 'Species')} · ${esc(item.bagLimit || 'Bag N/A')}</span><span>${esc(core.displayWeaponType(item.weaponType))} · ${esc(core.currentTags(item) || NA)} tags · ${esc(row.overlapDays ? `${row.overlapDays}d` : 'date match')}</span></button>`;
      }).join('')}</div>
      ${r.hiddenCount ? `<p class="small">+${r.hiddenCount} more lower-priority overlaps hidden to keep this section clean.</p>` : ''}
      ${sel ? `<div class="paid-panel tool-preview"><p class="tool-hunt">${huntTitle(view, sel.hunt)}</p>${facts([
        field('Why it shows', sel.matchType || 'Season / area overlap'),
        field('Season overlap', sel.overlapDays ? `${sel.overlapDays} day${sel.overlapDays === 1 ? '' : 's'}` : NA),
        field(`${core.currentTagsYear(sel.hunt)} tags`, core.currentTags(sel.hunt) || NA),
        field('Bag limit', sel.hunt.bagLimit || NA),
        field('Weapon', core.displayWeaponType(sel.hunt.weaponType)),
        field('Season', sel.hunt.seasonDatesText || NA),
        ...(pv ? [field(pv.target?.label || 'Target', pv.target?.value || NA), field('Random pool', pv.random?.label || NA), field('2nd choice', pv.secondChoice || NA)] : []),
      ])}${pv ? '' : '<p class="small"><span class="pill pill-pro">Pro</span> Target, random-pool odds and second-choice outlook: <a href="/pricing/">see plans</a>.</p>'}</div>` : ''}
      <p class="small">This is potential tag pressure, not a hunter-density guarantee.</p>`;
  };
  out.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ov]');
    if (!b) return;
    selected = selected === b.dataset.ov ? null : b.dataset.ov;
    view.update();
  });
  onCode(view, 'tool-code', ck, () => { selected = null; view.update(); });
  view.update();
}

/* ------------------------------------------------------- Second choice -- */
function secondChoiceView(view) {
  const s = view.st.slug;
  const P = view.tools.pack;
  const core = view.tools.core;
  const st = { species: store.get(`sc.species.${s}`, P.SPECIES[0]), weapon: store.get(`sc.weapon.${s}`, ['All']), query: store.get(`sc.query.${s}`, '') };
  if (!P.SPECIES.includes(st.species)) st.species = P.SPECIES[0];
  const chips = (name, options, isOn) => `<div class="tool-chiprow" role="group" aria-label="${esc(name)}">${options.map((o) => `<button type="button" class="tool-opt${isOn(o) ? ' is-on' : ''}" aria-pressed="${isOn(o)}" data-${name}="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
  const controls = () => `<p class="tool-label">Species</p>${chips('species', P.SPECIES, (o) => o === st.species)}<p class="tool-label">Weapon Type</p>${chips('weapon', P.WEAPONS, (o) => core.asWeaponList(st.weapon).includes(o))}
    <label class="tool-field">Search <input type="search" data-q value="${esc(st.query)}" placeholder="Search hunt code, unit, location, or TMA"></label>`;
  const out = shell(view, `<div class="tool-sc">${controls()}</div>`, { residency: false, party: true });
  const save = () => { store.set(`sc.species.${s}`, st.species); store.set(`sc.weapon.${s}`, st.weapon); store.set(`sc.query.${s}`, st.query); };
  view.update = () => {
    const rows = view.tools.secondChoiceSearch({ species: st.species, weapon: st.weapon, query: st.query, hunters: view.hunters });
    out.innerHTML = `<p class="small">Second-choice hunts are not part of the random pool. Your random chance is tied to your first choice. A second choice is only a backup if that hunt has leftover tags after all first-choice applicants are processed.</p>
      ${rows.length ? `<ul class="tool-list">${rows.map((r) => `<li>${`<a href="${esc(huntHref(s, r.hunt.huntNumber))}"><strong>${esc(r.hunt.huntNumber)}</strong> – ${esc(r.hunt.unitName || r.hunt.huntArea || r.hunt.huntName || '')}</a>`}<br><span class="small">${esc(r.hunt.species)} • ${esc(r.weapon)} • ${esc(r.hunt.bagLimit || 'Bag N/A')} • ${esc(r.hunt.seasonDatesText || 'Dates N/A')}</span><br>Second Choice Odds: <strong>${esc(r.chanceText)}</strong></li>`).join('')}</ul>` : '<p class="small">No loaded second-choice hunts found for this species.</p>'}`;
  };
  const box = view.ui.el.querySelector('.tool-sc');
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.species) st.species = b.dataset.species;
    if (b.dataset.weapon) st.weapon = core.toggleWeaponSelection(st.weapon, b.dataset.weapon);
    save();
    box.innerHTML = controls();
    refocus(box, b);
    bindQuery();
    view.update();
  });
  const bindQuery = () => { const qi = box.querySelector('[data-q]'); let t; qi.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.query = qi.value; save(); view.update(); }, 200); }); };
  bindQuery();
  view.update();
}

/* --------------------------------------------------------- My Hunt Plan -- */
function planView(view) {
  const s = view.st.slug;
  const P = view.tools.pack;
  const core = view.tools.core;
  const k = (x) => `plan.${x}.${s}`;
  const st = {
    planLength: store.get(k('length'), '5 years'),
    year: store.get(k('year'), '2027'),
    speciesView: 'All',
    weapon: store.get(k('weapon'), ['All']),
    bag: store.get(k('bag'), ['All']),
    answers: store.get(k('answers'), {}),
    includeYouth: store.get(k('youth'), false),
    refreshOffsets: store.get(k('refresh'), {}),
    yearHunterSelections: store.get(k('yearHunters'), {}),
    lockedStrategyYears: store.get(k('locked'), {}),
    rejected: store.get(k('rejected'), {}),
    entries: store.get(k('entries'), {}),
  };
  const persist = () => {
    store.set(k('length'), st.planLength); store.set(k('year'), st.year); store.set(k('weapon'), st.weapon); store.set(k('bag'), st.bag);
    store.set(k('answers'), st.answers); store.set(k('youth'), st.includeYouth); store.set(k('refresh'), st.refreshOffsets);
    store.set(k('yearHunters'), st.yearHunterSelections); store.set(k('locked'), st.lockedStrategyYears); store.set(k('rejected'), st.rejected); store.set(k('entries'), st.entries);
  };
  const GROUPS = [
    ['includedSpecies', 'Include These Species in My Plan', P.AI_SPECIES_PLAN_OPTIONS],
    ['hunterType', 'What type of hunter are you?', core.AI_HUNTER_TYPES],
    ['strategy', `What should ${P.APP_NAME} optimize for?`, core.AI_STRATEGIES],
    ['pointStrategy', 'Point Strategy', core.AI_POINT_STRATEGIES],
    ['groupStyle', 'Party Strategy', core.AI_GROUP_STYLES],
    ['huntStyle', 'Hunt Style', core.AI_HUNT_STYLES],
    ['seasonStyle', 'Season Preference', core.AI_SEASON_STYLES],
  ];
  const selected = (group, options) => { const cur = Array.isArray(st.answers[group]) ? st.answers[group].filter((x) => options.includes(x)) : []; return cur.length ? cur : options; };
  // App.js toggleAiOption
  const toggle = (group, option, options) => {
    const current = Array.isArray(st.answers[group]) ? st.answers[group].filter((item) => options.includes(item)) : [];
    const active = current.length ? current : options;
    const allSelected = active.length === options.length;
    let next;
    if (option === 'ALL') next = options;
    else if (allSelected) next = [option];
    else if (active.includes(option)) { next = active.filter((item) => item !== option); if (!next.length) next = options; } else next = [...active, option];
    st.answers = { ...st.answers, [group]: next };
  };
  const multi = (group, options) => {
    const sel = selected(group, options);
    const all = sel.length === options.length;
    return `<div class="tool-chiprow" role="group"><button type="button" class="tool-opt${all ? ' is-on' : ''}" aria-pressed="${all}" data-g="${group}" data-o="ALL">All</button>${options.map((o) => `<button type="button" class="tool-opt${all || sel.includes(o) ? ' is-on' : ''}" aria-pressed="${all || sel.includes(o)}" data-g="${group}" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
  };
  const bags = core.bagFiltersForSpecies('Elk');
  const setup = () => `<div class="tool-plan-setup">
    <p class="tool-label">Plan Length</p><div class="tool-chiprow">${['5 years', '10 years'].map((x) => `<button type="button" class="tool-opt${st.planLength === x ? ' is-on' : ''}" aria-pressed="${st.planLength === x}" data-len="${x}">${x}</button>`).join('')}</div>
    ${GROUPS.slice(0, 1).map(([g, label, opts]) => `<p class="tool-label">${esc(label)}</p>${multi(g, opts)}`).join('')}
    <p class="tool-label">Weapon Type</p><div class="tool-chiprow">${P.WEAPONS.map((w) => `<button type="button" class="tool-opt${core.asWeaponList(st.weapon).includes(w) ? ' is-on' : ''}" aria-pressed="${core.asWeaponList(st.weapon).includes(w)}" data-weapon="${esc(w)}">${esc(w)}</button>`).join('')}</div>
    ${bags.length > 1 ? `<p class="tool-label">Bag Limit</p><div class="tool-chiprow">${bags.map((b) => `<button type="button" class="tool-opt${core.asBagList(st.bag).includes(b) ? ' is-on' : ''}" aria-pressed="${core.asBagList(st.bag).includes(b)}" data-bag="${esc(b)}">${esc(b)}</button>`).join('')}</div>` : ''}
    <h3>Quick Planning Questions</h3>
    ${GROUPS.slice(1).map(([g, label, opts]) => `<p class="tool-label">${esc(label)}</p>${multi(g, opts)}`).join('')}
    <label class="tool-inline"><input type="checkbox" data-youth${st.includeYouth ? ' checked' : ''}> Include Youth Hunts</label>
    <p><button type="button" class="btn btn-accent" data-build>Build My Hunt Plan</button> <button type="button" class="btn btn-ghost btn-sm" data-reset-rejected>Reset Rejected Hunts</button></p>
  </div>`;
  const out = shell(view, `<details class="tool-party tool-plan-q" open><summary>Plan questions</summary>${setup()}</details>`, { party: true, weapons: true });
  let last = null;
  let running = 0;
  const args = () => ({
    hunters: view.hunters, planLength: st.planLength, year: st.year, weapon: st.weapon, bagFilter: st.bag, answers: st.answers,
    refreshOffsets: st.refreshOffsets, yearHunterSelections: st.yearHunterSelections, lockedStrategyYears: st.lockedStrategyYears,
    rejectedHuntKeys: st.rejected, targetHunts: store.get(`targets.${s}`, []), includeYouthHunts: st.includeYouth,
  });
  const keyOf = (y, sp) => `${y}-${sp}`;
  const namesOfRow = (row) => row.selectedHunterNames || String(row.huntersAssigned || '').split(',').map((x) => x.trim()).filter(Boolean);

  const build = async () => {
    if (residencyOf(view) === 'Nonresident') {
      out.innerHTML = '<div class="callout"><p><strong>My Hunt Plan uses the resident draw tables, as the app does.</strong> It is not shown for nonresidents, so no resident chance is presented as a nonresident’s. The First / Second / Combined Draw Odds tool reads the nonresident table.</p></div>';
      out.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (!view.hunters.some((h) => h.selected)) { out.innerHTML = '<p class="hp-warn">Choose at least one hunter to apply.</p>'; return; }
    const ticket = ++running;
    out.innerHTML = '<p class="small" role="status">Building your plan… this scores every eligible hunt for every year.</p>';
    const result = await planInWorker(s, view.records, view.tools, args());
    if (ticket !== running) return;
    last = result;
    drawPlan();
  };

  const drawPlan = () => {
    if (!last) return;
    const rows = last.rows;
    const included = selected('includedSpecies', P.AI_SPECIES_PLAN_OPTIONS);
    const speciesViews = ['All', ...included];
    if (!speciesViews.includes(st.speciesView)) st.speciesView = 'All';
    const yearRows = rows.filter((row) => String(row.year) === String(st.year)).filter((row) => st.speciesView === 'All' || row.species === st.speciesView);
    const summary = yearRows.length
      ? yearRows.map((row) => `${row.huntersAssigned}: ${row.species} ${row.firstChoice ? `${row.firstChoice.huntNumber} ${row.firstChoice.huntName}` : 'Build points'} · ${row.firstChoice ? `${row.firstChance} chance to draw` : 'point-building year'}${row.secondChoice ? ` · second choice ${row.secondChoice.huntNumber}` : ''}`)
      : ['Choose a year and species to see the party plan.'];
    const prefsUsed = `${selected('pointStrategy', core.AI_POINT_STRATEGIES).join(', ')}; ${selected('groupStyle', core.AI_GROUP_STYLES).join(', ')}; ${selected('huntStyle', core.AI_HUNT_STYLES).join(', ')}.`;
    out.innerHTML = `<p class="tool-label">Plan Year</p><div class="tool-chiprow">${last.years.map((y) => `<button type="button" class="tool-opt${String(y) === String(st.year) ? ' is-on' : ''}" aria-pressed="${String(y) === String(st.year)}" data-pyear="${y}">${y}</button>`).join('')}</div>
      <p class="tool-label">View Species</p><div class="tool-chiprow">${speciesViews.map((v) => `<button type="button" class="tool-opt${st.speciesView === v ? ' is-on' : ''}" aria-pressed="${st.speciesView === v}" data-sview="${esc(v)}">${esc(v)}</button>`).join('')}</div>
      <div class="callout"><p><strong>${esc(st.year)} Party Summary</strong></p><ul>${summary.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <p class="small">Point creep assumptions: Normal 0.04, Better 0.085, Premium 0.13, Big 3 elk 0.17 per year. Current-year odds are not adjusted. Private-name hunts and hunts under 15% public land are automatically excluded from recommendations.</p>
      <p class="small">${esc(last.premiumConflict)}</p>
      ${yearRows.map((row) => planRow(row, prefsUsed)).join('') || ''}`;
  };

  const planRow = (row, prefsUsed) => {
    const key = keyOf(row.year, row.species);
    const entry = st.entries[key] || {};
    const sel = view.tools.planSelection({ row, entry, hunters: view.hunters, year: st.year });
    const locked = !!st.lockedStrategyYears[key];
    const activeNames = namesOfRow(row);
    return `<article class="paid-panel tool-plan-row" data-key="${esc(key)}">
      <header class="tool-row-head"><div><h3>${esc(row.year)} · ${esc(row.species)}</h3><p class="small">${esc(row.huntersAssigned)}</p></div>
        <button type="button" class="btn btn-sm ${locked ? 'btn-accent' : 'btn-ghost'}" data-lock="${esc(key)}" aria-pressed="${locked}">${locked ? 'Locked' : 'Lock Year'}</button></header>
      <div class="tool-pool"><h4>Current Application Selection</h4>${facts([
        field('First Choice', sel.first ? `${sel.first.huntNumber} · ${sel.first.huntName}` : (entry.firstChoice === 'POINT ONLY' ? 'Build points / no first-choice draw target' : 'Not selected yet')),
        field('Chance to Draw First Choice', sel.firstChanceText, 'tool-big'),
        field('Second Choice', sel.second ? `${sel.second.huntNumber} · ${sel.second.huntName} · ${sel.secondChanceText}` : 'Not selected yet'),
        field('Combined Chance to Draw Any Hunt', sel.combined),
        field('Point Impact', row.pointImpact),
      ])}
      <p><button type="button" class="hp-link-btn" data-second="${esc(key)}">Add / Change Second Choice</button> · <button type="button" class="hp-link-btn" data-points="${esc(key)}">Build Points This Year</button></p>
      <div class="tool-second-pick" data-second-box="${esc(key)}" hidden></div></div>
      ${view.hunters.length > 1 ? `<p class="tool-label">Select Hunters for ${esc(row.year)}</p><div class="tool-chiprow">${view.hunters.map((h) => {
        const pt = Array.isArray(row.simulatedHunterPoints) ? row.simulatedHunterPoints.find((x) => x.name === h.name) : null;
        const ptsText = pt ? `${pt.points} pts` : core.formatHunterPointsLine(h, row.species, st.year, row.year).replace(`${h.name}: `, '');
        const on = activeNames.includes(h.name);
        return `<button type="button" class="tool-opt${on ? ' is-on' : ''}" aria-pressed="${on}" data-yh="${esc(key)}" data-name="${esc(h.name)}"${locked ? ' disabled' : ''}>${esc(h.name)}${view.tools.hasPoints ? ` · ${esc(ptsText)}` : ''}</button>`;
      }).join('')}</div>` : ''}
      ${Array.isArray(row.choices) && row.choices.length ? `<div class="tool-pool"><div class="tool-row-head"><h4>Five Application Options</h4><button type="button" class="btn btn-ghost btn-sm" data-more="${esc(key)}">Try the next hunt</button></div>
        <ol class="tool-options">${row.choices.map((c) => `<li class="${entry.firstChoice === c.hunt.huntNumber ? 'is-picked' : ''}">${huntTitle(view, c.hunt)}
          <span class="small">Chance to draw first choice: <strong>${esc(c.firstChance)}</strong> · Second choice: ${esc(c.secondChoice ? `${c.secondChoice.huntNumber} ${c.secondChance}` : NA)}</span>
          <span class="small">Description: ${esc(P.plannerHuntPlainDescription(c.hunt))}</span>
          <span class="small">Why this fits: ${esc(c.reason)}</span>
          <span><button type="button" class="hp-link-btn" data-use="${esc(key)}" data-code="${esc(c.hunt.huntNumber)}" data-second-code="${esc(c.secondChoice ? c.secondChoice.huntNumber : '')}">Use as First Choice</button> · <button type="button" class="hp-link-btn" data-reject="${esc(c.hunt.huntNumber)}" data-species="${esc(c.hunt.species)}">Not Interested</button></span></li>`).join('')}</ol></div>`
        : '<p class="small">No eligible options found for this year/species with the current weapon, party, and access filters.</p>'}
      <details class="tool-why"><summary>Why This Year Looks This Way</summary>${facts([
        field('Hunters Assigned', row.huntersAssigned),
        field('Hunter Points Used', sel.hunterPoints.join('  •  ')),
        field('Weapon', row.weapon), field('Strategy Phase', row.strategyPhase), field('Random Path', row.randomPath),
        field('Preference Path', row.preferencePath), field('Preference Beats Random At', row.crossoverPoint), field('Target Point Level', row.targetPointLevel),
        field('Advisor Notes', `${row.reason} Preferences used: ${prefsUsed}`),
        field('Youth Notes', row.youthNotes), field('Second Choice Note', row.alternateNotes),
      ])}</details>
    </article>`;
  };

  // App.js toggleStrategyHunter / toggleStrategyLock
  const baseNames = () => view.hunters.filter((h) => h.selected).map((h) => h.name);
  const toggleYearHunter = (key, name) => {
    if (st.lockedStrategyYears[key]) return;
    const prev = st.yearHunterSelections;
    const base = Array.isArray(prev[key]) && prev[key].length ? prev[key] : baseNames();
    let next = base.includes(name) ? base.filter((n) => n !== name) : [...base, name];
    if (!next.length) next = [name];
    st.yearHunterSelections = { ...prev, [key]: next };
  };
  const toggleLock = (key) => {
    const [planYear, ...rest] = key.split('-');
    const species = rest.join('-');
    const lockingNow = !st.lockedStrategyYears[key];
    const cur = st.yearHunterSelections[key];
    const lockedNames = Array.isArray(cur) && cur.length ? cur : baseNames();
    const next = { ...(st.yearHunterSelections || {}), [key]: lockedNames };
    if (lockingNow) {
      core.PLAN_YEARS.filter((yr) => Number(yr) < Number(planYear)).forEach((yr) => {
        const priorKey = keyOf(yr, species);
        if (st.lockedStrategyYears[priorKey]) return;
        const base = Array.isArray(next[priorKey]) && next[priorKey].length ? next[priorKey] : baseNames();
        const filtered = base.filter((name) => !lockedNames.includes(name));
        if (filtered.length) next[priorKey] = filtered;
      });
    }
    st.yearHunterSelections = next;
    st.lockedStrategyYears = { ...st.lockedStrategyYears, [key]: !st.lockedStrategyYears[key] };
  };

  const setupBox = view.ui.el.querySelector('.tool-plan-q');
  setupBox.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.g) toggle(b.dataset.g, b.dataset.o, GROUPS.find((g) => g[0] === b.dataset.g)[2]);
    else if (b.dataset.len) st.planLength = b.dataset.len;
    else if (b.dataset.weapon) st.weapon = core.toggleWeaponSelection(st.weapon, b.dataset.weapon);
    else if (b.dataset.bag) st.bag = core.toggleBagSelection(st.bag, b.dataset.bag);
    else if (b.matches('[data-reset-rejected]')) { st.rejected = {}; persist(); if (last) build(); return; }
    else if (b.matches('[data-build]')) { persist(); build(); return; }
    else return;
    persist();
    setupBox.querySelector('.tool-plan-setup').outerHTML = setup();
    refocus(setupBox, b);
  });
  setupBox.addEventListener('change', (e) => { if (e.target.matches('[data-youth]')) { st.includeYouth = e.target.checked; persist(); } });

  out.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.pyear) { st.year = d.pyear; persist(); build(); return; } // the app's plan-year chip is also its currentYear
    if (d.sview) { st.speciesView = d.sview; drawPlan(); return; }
    if (d.lock) { toggleLock(d.lock); persist(); build(); return; }
    if (d.yh) { toggleYearHunter(d.yh, d.name); persist(); build(); return; }
    if (d.more) { st.refreshOffsets = { ...st.refreshOffsets, [d.more]: Number(st.refreshOffsets[d.more] || 0) + 1 }; persist(); build(); return; }
    if (d.reject) { st.rejected = { ...st.rejected, [core.huntRejectionKey({ species: d.species, huntNumber: d.reject })]: { reason: 'Not interested from My Hunt Plan', rejectedAt: new Date().toISOString(), huntNumber: d.reject, species: d.species } }; persist(); build(); return; }
    const row = last && last.rows.find((r) => keyOf(r.year, r.species) === (d.use || d.points || d.second || d.pick));
    if (d.use && row) {
      const choice = row.choices.find((c) => c.hunt.huntNumber === d.code);
      const names = (choice && choice.selectedHunterNames) || namesOfRow(row);
      st.entries = { ...st.entries, [d.use]: { firstChoice: String(d.code).toUpperCase(), secondChoice: d.secondCode || '', selectedHunters: names } };
      persist(); drawPlan(); return;
    }
    if (d.points && row) {
      st.entries = { ...st.entries, [d.points]: { firstChoice: 'POINT ONLY', secondChoice: row.secondChoice?.huntNumber || '', selectedHunters: namesOfRow(row) } };
      persist(); drawPlan(); return;
    }
    if (d.second && row) {
      const box = out.querySelector(`[data-second-box="${CSS.escape(d.second)}"]`);
      const list = view.tools.secondChoiceSearch({ species: row.species, weapon: ['All'], query: '', hunters: view.hunters }).slice(0, 30);
      box.hidden = !box.hidden;
      box.innerHTML = list.length ? `<ul class="tool-list">${list.map((r) => `<li><button type="button" class="hp-link-btn" data-pick="${esc(d.second)}" data-code="${esc(r.hunt.huntNumber)}">${esc(r.hunt.huntNumber)} – ${esc(r.hunt.unitName || r.hunt.huntArea || r.hunt.huntName || '')}</button> <span class="small">${esc(r.chanceText)}</span></li>`).join('')}</ul>` : '<p class="small">No loaded second-choice hunts found for this species.</p>';
      return;
    }
    if (d.pick && row) {
      const prev = st.entries[d.pick] || {};
      st.entries = { ...st.entries, [d.pick]: { ...prev, firstChoice: prev.firstChoice || '', secondChoice: d.code, selectedHunters: prev.selectedHunters || namesOfRow(row) } };
      persist(); drawPlan();
    }
  });
  view.update = () => { if (last || residencyOf(view) === 'Nonresident') build(); };
  if (residencyOf(view) === 'Nonresident') build();
  else out.innerHTML = '<p class="small">Answer the quick questions, then choose Build My Hunt Plan. The plan builds a 5- or 10-year plan with first-choice targets, second-choice hunting options, point reset years, and reasons for each recommendation.</p>';
}
