// Hunt Finder — mounts on #hunt-finder (data-states='[{slug,name,hasPoints,species}]').
// Search by official hunt code (exact + prefix, normalized), filter, view details,
// save and compare. Public lists come from /data/<state>/<year>.json; paid fields only when the API sent them
// (/api/hunts summary for the list, /api/hunt for one hunt's full app record). Odds are the app's own
// (engine/oregon.js, engine/idaho.js ported from the apps).
// Rendering: results are shown PAGE at a time ("Show more", count announced in the live region); the number shown
// is kept in ?show= so a refresh or a shared link comes back to the same place. Search input is debounced and the
// normalized hunt codes/names are worked out once per load, not on every keystroke.

import {
  api, esc, getMe, initHeader, readJSONAttr, hasPaid, fmtNum, fmtPct,
  fmtResidency, fmtDate, normCode, titleCase, debounce, setStatus, toast, focusEl, trapFocus,
  getCompare, setCompare, compareHref, COMPARE_MAX, sourceHTML, lockHTML, emptyHTML, signInHref, listFrom, isNum,
} from './lib.js';
import { loadStateHunts, loadHuntDetail, seasonText, appOddsFor, hasPaidDetail, targetPointsFor } from './hunt-data.js';
import { getAdapter } from '/engine/index.js';
import { appFormatPercent } from '/engine/common.js';

const PAGE = 50;
const root = document.getElementById('hunt-finder');
if (root) init(root);

async function init(root) {
  initHeader();
  const states = readJSONAttr(root, 'data-states', []).filter((s) => s && s.slug);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const mq = window.matchMedia('(min-width: 1024px)');

  const params = new URLSearchParams(location.search);
  const f = {
    code: params.get('code') || '',
    state: bySlug[params.get('state')] ? params.get('state') : '',
    species: params.get('species') || '',
    weapon: params.get('weapon') || '',
    res: ['resident', 'nonresident'].includes(params.get('res')) ? params.get('res') : '',
    unit: params.get('unit') || '',
    pts: params.get('pts') || '',
    sort: params.get('sort') || 'code',
  };
  let selectedId = params.get('hunt') || '';
  const pageCount = (v) => Math.max(PAGE, Math.ceil((Number(v) || 0) / PAGE) * PAGE);
  let shown = pageCount(params.get('show'));
  let loaded = []; // [{ state, kind, hunts, sources, year, ... }]
  let flat = []; // [{ h, r, c: normCode(huntCode), n: lower-case name }] for every loaded hunt
  let byId = new Map(); // hunt id → flat entry
  let rows = []; // current filtered + sorted results
  let user = null;
  const saved = new Set();
  let lastTrigger = null;
  let releaseTrap = null;
  const details = new Map(); // hunt id → { status: 'loading'|'ok'|'error', hunt, paid, sources, error }

  root.innerHTML = `
  <div class="hf">
    <form class="hf-filters" role="search" aria-label="Hunt search" novalidate>
      <label class="hf-code-field">Hunt code or name
        <input type="search" name="code" autocomplete="off" spellcheck="false" placeholder="e.g. a hunt code from the regulations" aria-describedby="hf-code-hint">
        <span id="hf-code-hint" class="hf-hint">Exact codes match first, then codes that start with what you type. Spaces and dashes are ignored.</span>
      </label>
      <label>State<select name="state"><option value="">All states</option>${states.map((s) => `<option value="${esc(s.slug)}">${esc(s.name)}</option>`).join('')}</select></label>
      <label>Species<select name="species"><option value="">All species</option></select></label>
      <label>Weapon<select name="weapon"><option value="">All weapons</option></select></label>
      <label>Residency<select name="res"><option value="">Any residency</option><option value="resident">Resident</option><option value="nonresident">Nonresident</option></select></label>
      <label>Unit<input name="unit" list="hf-units" autocomplete="off" placeholder="Any unit"><datalist id="hf-units"></datalist></label>
      <label class="hf-pts" hidden>Points I hold<input name="pts" type="number" min="0" max="40" inputmode="numeric" aria-describedby="hf-pts-hint"><span id="hf-pts-hint" class="hf-hint">Odds on each hunt are the app’s odds at this many points.</span></label>
      <label>Sort by<select name="sort"><option value="code">Hunt code</option><option value="name">Hunt name</option><option value="season">Season start</option></select></label>
      <div class="hf-filter-actions"><button type="reset" class="btn btn-sm hp-btn-quiet">Clear filters</button></div>
    </form>
    <div class="hf-notices"></div>
    <p class="hf-count" role="status" aria-live="polite"></p>
    <div class="hf-layout">
      <div class="hf-results"><h2 class="visually-hidden">Hunts</h2><ul class="hf-list" aria-label="Hunts"></ul>
        <div class="hf-more" hidden><button type="button" class="btn btn-sm hp-btn-forest" data-more></button></div></div>
      <aside class="hf-detail" aria-labelledby="hf-detail-title"></aside>
    </div>
    <div class="hf-comparebar" hidden></div>
  </div>`;

  const form = root.querySelector('.hf-filters');
  const list = root.querySelector('.hf-list');
  const count = root.querySelector('.hf-count');
  const notices = root.querySelector('.hf-notices');
  const detail = root.querySelector('.hf-detail');
  const bar = root.querySelector('.hf-comparebar');
  const more = root.querySelector('.hf-more');
  const el = (n) => form.elements.namedItem(n);

  for (const k of ['code', 'state', 'res', 'unit', 'pts']) el(k).value = f[k];

  /* ---------------------------------------------------------- loading -- */

  async function load() {
    const slugs = f.state ? [f.state] : states.map((s) => s.slug);
    if (!slugs.length) {
      list.innerHTML = '';
      notices.innerHTML = emptyHTML('Data Coming Soon', 'No states are available in the Hunt Finder yet.', 'Data Coming Soon');
      setStatus(count, '');
      return;
    }
    root.setAttribute('aria-busy', 'true');
    setStatus(count, 'Loading hunts…');
    loaded = await Promise.all(slugs.map((s) => loadStateHunts(s)));
    flat = loaded.flatMap((r) => r.hunts.map((h) => ({ h, r, c: normCode(h.huntCode), n: String(h.name || '').toLowerCase() })));
    byId = new Map(flat.map((x) => [x.h.id, x]));
    root.removeAttribute('aria-busy');
    refreshOptions();
    render();
  }

  const allHunts = () => flat;

  function refreshOptions() {
    const hunts = allHunts().map((x) => x.h);
    const stateList = f.state ? [bySlug[f.state]] : states;
    const species = uniq([...stateList.flatMap((s) => s.species || []), ...hunts.map((h) => h.species)]);
    fill(el('species'), 'All species', species, f.species);
    fill(el('weapon'), 'All weapons', uniq(hunts.map((h) => h.weapon)), f.weapon);
    root.querySelector('#hf-units').innerHTML = uniq(hunts.flatMap((h) => h.units || [])).map((u) => `<option value="${esc(u)}">`).join('');
    const anyPaid = hunts.some(hasPaid);
    const anyTags = hunts.some((h) => tagNum(h) !== null); // tag counts are free
    const sort = el('sort');
    const extra = (anyTags || anyPaid ? '<option value="tags">Tags (most first)</option>' : '') + (anyPaid ? '<option value="rate">Draw odds (best first)</option>' : '');
    sort.innerHTML = '<option value="code">Hunt code</option><option value="name">Hunt name</option><option value="season">Season start</option>' + extra;
    if (![...sort.options].some((o) => o.value === f.sort)) f.sort = 'code';
    sort.value = f.sort;
    const ptsState = (f.state ? bySlug[f.state].hasPoints : states.some((x) => x.hasPoints)) && anyPaid;
    root.querySelector('.hf-pts').hidden = !ptsState;
    if (!ptsState) f.pts = '';
  }

  function fill(select, anyLabel, values, current) {
    const vals = current && !values.some((v) => v.toLowerCase() === current.toLowerCase()) ? [...values, current] : values;
    select.innerHTML = `<option value="">${anyLabel}</option>` + vals.map((v) => `<option value="${esc(v)}">${esc(titleCase(v))}</option>`).join('');
    const match = vals.find((v) => v.toLowerCase() === current.toLowerCase());
    select.value = match || '';
  }

  /* -------------------------------------------------------- filtering -- */

  function results() {
    const q = normCode(f.code);
    const qText = f.code.trim().toLowerCase();
    const unit = f.unit.trim().toLowerCase();
    let out = allHunts().filter(({ h }) => {
      if (f.species && String(h.species).toLowerCase() !== f.species.toLowerCase()) return false;
      if (f.weapon && String(h.weapon).toLowerCase() !== f.weapon.toLowerCase()) return false;
      if (f.res && h.residency !== 'both' && h.residency !== f.res) return false;
      if (unit && !(h.units || []).some((u) => String(u).toLowerCase() === unit || String(u).toLowerCase().startsWith(unit))) return false;
      return true;
    });
    if (q || qText) {
      const exact = [], prefix = [], name = [];
      for (const x of out) {
        if (q && x.c === q) exact.push(x);
        else if (q && x.c.startsWith(q)) prefix.push(x);
        else if (qText.length >= 3 && x.n.includes(qText)) name.push(x);
      }
      return [...exact, ...prefix.sort(sorter), ...name.sort(sorter)];
    }
    return out.sort(sorter);
  }

  function sorter(a, b) {
    const A = a.h, B = b.h;
    if (f.sort === 'name') return String(A.name || '').localeCompare(String(B.name || ''));
    if (f.sort === 'season') return String(A.seasonStart || '9999').localeCompare(String(B.seasonStart || '9999')) || String(A.huntCode).localeCompare(String(B.huntCode), 'en', { numeric: true });
    if (f.sort === 'tags') return (tagNum(B) ?? -1) - (tagNum(A) ?? -1) || String(A.huntCode).localeCompare(String(B.huntCode), 'en', { numeric: true });
    if (f.sort === 'rate') return (oddsOf(b.r.state, B)?.odds ?? -1) - (oddsOf(a.r.state, A)?.odds ?? -1);
    return String(A.huntCode).localeCompare(String(B.huntCode), 'en', { numeric: true });
  }

  /* ---------------------------------------------------------- render -- */

  function render() {
    renderNotices();
    rows = results();
    const total = allHunts().length;
    if (selectedId && !byId.has(selectedId)) selectedId = '';
    if (!total) {
      list.innerHTML = '';
      setStatus(count, loaded.every((r) => r.kind === 'unavailable') ? 'Data unavailable' : 'Data Coming Soon');
    } else if (!rows.length) {
      list.innerHTML = `<li class="hf-none">${emptyHTML('No hunts match these filters', 'Try a shorter hunt code, a different unit or clear a filter.')}</li>`;
      setStatus(count, 'No hunts match these filters');
    } else {
      list.innerHTML = rows.slice(0, shown).map(({ h, r }) => itemHTML(h, r)).join('');
      setStatus(count, countText());
    }
    renderMore();
    if (!selectedId && mq.matches && rows.length && f.code && normCode(rows[0].h.huntCode) === normCode(f.code)) selectedId = rows[0].h.id;
    renderDetail(false);
    renderBar();
    syncURL();
  }

  function renderNotices() {
    const parts = [];
    for (const r of loaded) {
      const s = bySlug[r.state];
      if (!s) continue;
      const badge = s.hasPoints ? '' : '<span class="pill pill-random">No Preference Point System</span>';
      if (r.kind === 'coming-soon') parts.push(`<div class="hf-notice"><span class="pill pill-soon">Data Coming Soon</span> <strong>${esc(s.name)}</strong> ${badge}<span>Hunts appear once the data year is verified against official ${esc(s.name)} sources.</span></div>`);
      else if (r.kind === 'unavailable') parts.push(`<div class="hf-notice hf-notice-error"><strong>${esc(s.name)}: Data unavailable.</strong> <span>${esc(r.error || '')}</span> <button type="button" class="btn btn-sm hp-btn-quiet" data-retry>Try again</button></div>`);
      else if (f.state && !s.hasPoints) parts.push(`<div class="hf-notice"><span class="pill pill-random">No Preference Point System</span> <span>${esc(s.name)} controlled hunts are a random draw. HuntPlan never shows points for ${esc(s.name)}.</span></div>`);
    }
    notices.innerHTML = parts.join('');
  }

  function countText() {
    const n = rows.length;
    const base = `${n.toLocaleString('en-US')} ${n === 1 ? 'hunt' : 'hunts'}${f.code ? ` for “${f.code.trim()}”` : ''}`;
    return n > shown ? `${base} · showing ${Math.min(shown, n).toLocaleString('en-US')}` : base;
  }

  function renderMore() {
    const left = rows.length - Math.min(shown, rows.length);
    more.hidden = left <= 0;
    if (left > 0) more.firstElementChild.textContent = `Show ${Math.min(PAGE, left)} more (${left.toLocaleString('en-US')} not shown)`;
  }

  /** Append the next page without re-rendering what is already on screen; focus moves to the first new hunt. */
  function showMore() {
    const from = list.querySelectorAll('.hf-item').length;
    shown = pageCount(from + PAGE);
    const next = rows.slice(from, shown);
    if (!next.length) return;
    list.insertAdjacentHTML('beforeend', next.map(({ h, r }) => itemHTML(h, r)).join(''));
    setStatus(count, countText());
    renderMore();
    syncURL();
    const first = list.children[from] && list.children[from].querySelector('.hf-open');
    if (first) first.focus({ preventScroll: false });
  }

  const stateName = (slug) => (bySlug[slug] && bySlug[slug].name) || titleCase(slug);

  function itemHTML(h, r) {
    const s = bySlug[r.state] || {};
    const inCompare = getCompare().some((x) => x.id === h.id);
    const paid = hasPaid(h);
    const o = oddsOf(r.state, h);
    const tp = s.hasPoints ? targetPointsFor(h, f.res || 'resident') : null;
    return `<li class="hf-item${h.id === selectedId ? ' is-selected' : ''}" data-id="${esc(h.id)}">
      <div class="hf-item-top">
        <span class="hp-code">${esc(h.huntCode)}</span>
        <span class="hf-state">${esc(stateName(r.state))}</span>
        ${s.hasPoints === false ? '<span class="pill pill-random">No Preference Point System</span>' : ''}
      </div>
      <h3 class="hf-name"><button type="button" class="hf-open" data-open="${esc(h.id)}">${esc(h.name || h.huntCode)}</button></h3>
      <p class="hf-meta">${[titleCase(h.species), titleCase(h.weapon), fmtResidency(h.residency), unitsText(h)].filter(Boolean).map(esc).join(' · ')}</p>
      <p class="hf-season">${esc(seasonText(h))}</p>
      ${paid ? `<dl class="hf-stats">
          <div><dt>Tags</dt><dd>${tagsText(h)}</dd></div>
          <div><dt>${esc(oddsHeading(s))}</dt><dd>${o ? esc(o.label) : 'Data unavailable'}</dd></div>
          ${s.hasPoints ? `<div><dt>Target points</dt><dd>${tp === null ? esc((h.appOdds && h.appOdds.targetLabel) || '—') : tp}</dd></div>` : `<div><dt>Applicants${f.res ? ` (${fmtResidency(f.res).toLowerCase()})` : ''}</dt><dd>${fmtNum(h.applicants && h.applicants[f.res || 'total'])}</dd></div>`}
        </dl>` : `${isNum(h.tags) || tagsText(h) !== '—' ? `<dl class="hf-stats"><div><dt>Tags</dt><dd>${tagsText(h)}</dd></div></dl>` : ''}${lockHTML(s.name, { compact: true })}`}
      <p class="hp-prov">Data year ${esc(h.year || r.year || '—')} · Source: ${sourceHTML(h, r.sources)}</p>
      <div class="hf-actions">
        <label class="hp-check"><input type="checkbox" data-compare="${esc(h.id)}" data-state="${esc(r.state)}"${inCompare ? ' checked' : ''}> Compare</label>
        ${saveButton(h)}
      </div>
    </li>`;
  }

  /** The app's odds for this hunt at the filter's residency and points (null when no paid data is loaded). */
  function oddsOf(slug, h) {
    const st = bySlug[slug] || {};
    return appOddsFor(slug, h, f.res || 'resident', st.hasPoints ? f.pts : 0);
  }
  function oddsHeading(s) {
    const who = f.res === 'nonresident' ? 'NR ' : '';
    return s.hasPoints ? `${who}Odds at ${Number(f.pts) || 0} pt${Number(f.pts) === 1 ? '' : 's'}` : `${who}Draw odds`;
  }
  /** The newest tagsAuthorized<year> key in the app record (tag counts are free). */
  const tagKey = (d) => Object.keys(d).filter((k) => /^tagsAuthorized\d{4}$/.test(k)).sort().pop();
  /** The hunt's tag count as a number (free data), or null when the agency figure isn't a plain number. */
  function tagNum(h) {
    if (isNum(h.tags)) return h.tags;
    const d = h.details || {};
    const key = tagKey(d);
    const v = key && d[key] !== null && d[key] !== '' ? Number(d[key]) : NaN;
    return Number.isFinite(v) ? v : null;
  }
  function tagsText(h) {
    if (isNum(h.tags)) return fmtNum(h.tags);
    const d = h.details || {};
    const key = tagKey(d);
    return key && d[key] !== null && d[key] !== undefined && d[key] !== '' ? esc(d[key]) : '—';
  }

  const unitsText = (h) => (h.units && h.units.length ? `Unit${h.units.length > 1 ? 's' : ''} ${h.units.join(', ')}` : '');

  function saveButton(h) {
    return `<span class="hp-save-slot" data-save-slot="${esc(h.id)}">${saveInner(h)}</span>`;
  }
  function saveInner(h) {
    if (!user) return `<a class="hp-link-btn" href="${esc(signInHref())}">Sign in to save</a>`;
    const on = saved.has(h.id);
    return `<button type="button" class="btn btn-sm ${on ? 'hp-btn-quiet' : 'hp-btn-forest'}" data-save="${esc(h.id)}" aria-pressed="${on}">${on ? 'Saved' : 'Save hunt'}</button>`;
  }

  function findHunt(id) {
    return byId.get(id);
  }

  function renderDetail(moveFocus) {
    const modal = !mq.matches;
    const found = selectedId && findHunt(selectedId);
    if (!found) {
      detail.classList.remove('is-open');
      detail.removeAttribute('role');
      detail.removeAttribute('aria-modal');
      document.body.classList.remove('hp-noscroll');
      if (releaseTrap) { releaseTrap(); releaseTrap = null; }
      const showHint = mq.matches && allHunts().length > 0;
      detail.hidden = !showHint;
      detail.innerHTML = showHint
        ? '<div class="hf-detail-empty"><h2 id="hf-detail-title" class="hf-detail-h">Hunt details</h2><p>Select a hunt to see its season, quota, draw history and official source.</p></div>'
        : '';
      return;
    }
    const { h, r } = found;
    const s = bySlug[r.state] || {};
    if (!details.has(h.id)) {
      details.set(h.id, { status: 'loading' });
      loadHuntDetail(r.state, h).then((d) => {
        details.set(h.id, d.ok ? { status: 'ok', ...d } : { status: 'error', error: d.error });
        if (selectedId === h.id) {
          const had = detail.contains(document.activeElement);
          detail.innerHTML = detailHTML(h, r, s, !mq.matches);
          if (had) focusEl(detail.querySelector('#hf-detail-title'), { preventScroll: true });
        }
      });
    }
    detail.hidden = false;
    detail.innerHTML = detailHTML(h, r, s, modal);
    detail.classList.add('is-open');
    if (modal) {
      detail.setAttribute('role', 'dialog');
      detail.setAttribute('aria-modal', 'true');
      document.body.classList.add('hp-noscroll');
      if (!releaseTrap) releaseTrap = trapFocus(detail);
    } else {
      detail.removeAttribute('role');
      detail.removeAttribute('aria-modal');
      document.body.classList.remove('hp-noscroll');
      if (releaseTrap) { releaseTrap(); releaseTrap = null; }
    }
    if (moveFocus) focusEl(detail.querySelector('#hf-detail-title'), { preventScroll: !modal });
  }

  function detailHTML(h0, r, s, modal) {
    const d = details.get(h0.id) || { status: 'loading' };
    // The full record from /api/hunt (public fields always; paid when entitled) over the list row.
    const h = d.status === 'ok' && d.hunt ? { ...h0, ...d.hunt, appOdds: d.hunt.appOdds || h0.appOdds } : h0;
    const paid = hasPaid(h);
    const D = h.details || {};
    const facts = [
      ['Official hunt code', `<span class="hp-code">${esc(h.huntCode)}</span>`],
      ['State', esc(s.name || titleCase(r.state))],
      ['Data year', esc(h.year || r.year || '—')],
      ['Species', esc(titleCase(h.species))],
      ['Weapon', esc(titleCase(h.weapon))],
      ['Residency', esc(fmtResidency(h.residency))],
      ['Unit(s)', esc((h.units || []).join(', ') || '—')],
      ['Season', esc(seasonText(h))],
      ['Bag limit', esc(h.bagLimit || D.bagLimit || '—')],
      ['Tags', tagsText(h)],
    ];
    if (D.regulationPage) facts.push(['Regulations page', esc(D.regulationPage)]);
    if (s.hasPoints === false) facts.push(['Points', 'No Preference Point System']);
    const factsHTML = facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    let paidHTML;
    if (paid) {
      const rows = [
        ['Draw type', esc(titleCase(h.drawType || '—'))],
        ['Tags (quota)', fmtNum(h.tags)],
        ['First-choice applicants', triple(h.applicants)],
        ['Drew', triple(h.successful)],
      ];
      rows.push(['Harvest success', D.successRateLabel ? `${esc(D.successRateLabel)}${D.successRateSource ? ` <span class="small">(${esc(D.successRateSource)})</span>` : ''}` : isNum(h.harvestSuccess) ? fmtPct(h.harvestSuccess) : 'Data unavailable']);
      paidHTML = `${oddsSectionHTML(h, r, s, d)}<h3 class="hf-detail-sub">Draw results (${esc(h.year || '')})</h3><dl class="hp-facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        ${historyHTML(D)}`;
    } else if (d.status === 'loading' && r.entitled) {
      paidHTML = '<p class="small" role="status">Loading draw odds…</p>';
    } else {
      paidHTML = lockHTML(s.name);
    }
    paidHTML = publicDetailHTML(D) + paidHTML;
    const conflicts = Array.isArray(h.conflicts) && h.conflicts.length
      ? `<div class="callout hp-warn"><strong>Sources disagree.</strong><ul>${h.conflicts.map((c) => `<li>${esc(titleCase(c.field))}: ${esc(c.note || 'Values differ between sources — confirm with the agency.')}</li>`).join('')}</ul></div>` : '';
    const notes = paid && h.notes ? `<p class="hf-notes">${esc(h.notes)}</p>` : '';
    const inCompare = getCompare().some((x) => x.id === h.id);
    const reportQ = new URLSearchParams({ state: r.state, huntCode: h.huntCode, year: h.year || '' });
    const planQ = new URLSearchParams({ state: r.state, hunt: h.id });
    return `<div class="hf-detail-inner">
      <div class="hf-detail-head">
        <div><p class="eyebrow">${esc(s.name || titleCase(r.state))} · ${esc(h.year || '')}</p>
        <h2 id="hf-detail-title" class="hf-detail-h">${esc(h.name || h.huntCode)}</h2></div>
        <button type="button" class="hf-close" data-close aria-label="Close hunt details">${modal ? 'Close' : '×'}</button>
      </div>
      ${s.hasPoints === false ? '<p><span class="pill pill-random">No Preference Point System</span></p>' : ''}
      <dl class="hp-facts">${factsHTML}</dl>
      ${paidHTML}
      ${conflicts}${notes}
      <p class="hp-prov">Data year ${esc(h.year || r.year || '—')}${r.verifiedAt ? ` · Last verified ${esc(fmtDate(r.verifiedAt))}` : ''} · Official source: ${sourceHTML(h, { ...r.sources, ...Object.fromEntries((d.sources || []).map((x) => [x.id, x])) })}</p>
      <div class="hf-detail-actions">
        ${saveButton(h)}
        <label class="hp-check"><input type="checkbox" data-compare="${esc(h.id)}" data-state="${esc(r.state)}"${inCompare ? ' checked' : ''}> Compare</label>
        <a class="btn btn-sm hp-btn-quiet" href="/five-year-plan/?${planQ}">Add to plan</a>
        <a class="hp-link-btn" href="/report-data/?${reportQ}">Report incorrect data</a>
      </div>
      <p class="small">Confirm seasons, codes and rules with the agency before applying.</p>
    </div>`;
  }

  /** The app's odds lines for this hunt (exact app wording when the full record is loaded). */
  function oddsSectionHTML(h, r, s, d) {
    const adapter = getAdapter(r.state);
    const app = (adapter && adapter.appRules) || {};
    const full = hasPaidDetail(h);
    const pts = s.hasPoints ? Math.max(0, Math.floor(Number(f.pts) || 0)) : 0;
    const line = (res) => {
      const o = appOddsFor(r.state, h, res, pts);
      if (!o) return 'Data unavailable';
      return `<strong>${esc(o.label)}</strong>${o.basis ? ` <span class="small">${esc(o.basis)}</span>` : ''}`;
    };
    const rows = [
      [s.hasPoints ? `Resident odds at ${pts} pt${pts === 1 ? '' : 's'}` : 'Resident draw odds', line('resident')],
      [s.hasPoints ? `Nonresident odds at ${pts} pt${pts === 1 ? '' : 's'}` : 'Nonresident draw odds', line('nonresident')],
    ];
    let extra = '';
    if (full) {
      const D = h.details;
      if (s.hasPoints && app.targetPointsDisplay) {
        const t = app.targetPointsDisplay(D, f.res === 'nonresident' ? 'Nonresident' : 'Resident');
        rows.push(['Target (HuntPlan 2027 projection)', esc(t.value)]);
      }
      const second = app.secondChoiceChanceNumber ? app.secondChoiceChanceNumber(D) : null;
      if (s.hasPoints) {
        // Oregon: the app works this out from 2026 tags, 2025 first- and second-choice applicants. Without those
        // counts the app falls back to a flat figure; show its status text instead.
        const counts = [D.tagsAuthorized2026, D.firstChoiceApplicants2025, D.secondChoiceApplicants2025].every((v) => v !== null && v !== '' && Number.isFinite(Number(v))) && Number(D.secondChoiceApplicants2025) > 0;
        if (isNum(second) && second > 0 && counts) rows.push(['Second choice', `${esc(second)}% <span class="small">(worked out by the app: leftover tags ÷ second-choice applicants)</span>`]);
        else if (D.secondChoiceStatus) rows.push(['Second choice', esc(D.secondChoiceStatus)]);
      } else if (isNum(second)) rows.push(['Second choice', `IDFG ${esc(second)}% <span class="small">(residents and nonresidents combined)</span>`]);
      if (!s.hasPoints && app.agencyOddsSummary) extra += `<p class="small">${esc(app.agencyOddsSummary(D))}</p>`;
      if (s.hasPoints && app.pointRowsForDrawTable) {
        const R = f.res === 'nonresident' ? 'Nonresident' : 'Resident';
        const pr = app.pointRowsForDrawTable(D, R);
        if (pr.length) {
          extra += `<details class="hf-points-table"><summary>${esc(R)} odds by point level</summary>
            <div class="table-wrap"><table class="table"><caption class="visually-hidden">${esc(R)} odds by point level</caption>
            <thead><tr><th scope="col">Points</th><th scope="col">Applicants</th><th scope="col">Drew</th><th scope="col">Odds</th><th scope="col">2027 projection</th></tr></thead>
            <tbody>${pr.map((x) => `<tr${x.points === pts ? ' class="is-current"' : ''}><th scope="row">${x.points}</th><td>${fmtNum(x.applicants)}</td><td>${fmtNum(x.drawn)}</td><td>${isNum(x.oddsPct) ? esc(appFormatPercent(x.oddsPct)) : '—'}</td><td>${esc(x.projected || '—')}</td></tr>`).join('')}</tbody></table></div>
            <p class="hf-hint">2027 figures are HuntPlan projections, not published numbers.</p></details>`;
        }
      }
    } else if (d.status === 'loading') {
      extra = '<p class="small" role="status">Loading the full odds lines…</p>';
    }
    return `<h3 class="hf-detail-sub">Draw odds</h3><dl class="hp-facts">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>${extra}`;
  }

  /** Five-year draw history the app holds (Oregon 2021–2026). */
  function historyHTML(D) {
    const t = Array.isArray(D.historicDrawTrend) ? D.historicDrawTrend : [];
    if (!t.length) return '';
    return `<details class="hf-history"><summary>Draw history ${esc(t[0].year)}–${esc(t[t.length - 1].year)}</summary>
      <div class="table-wrap"><table class="table"><caption class="visually-hidden">Draw history</caption>
      <thead><tr><th scope="col">Year</th><th scope="col">Tags</th><th scope="col">Resident apps</th><th scope="col">Resident odds</th><th scope="col">Nonresident apps</th><th scope="col">Nonresident odds</th></tr></thead>
      <tbody>${t.map((y) => `<tr><th scope="row">${esc(y.year)}</th><td>${fmtNum(y.tags)}</td><td>${fmtNum(y.residentApps)}</td><td>${isNum(y.residentOverallOddsPct) ? `${y.residentOverallOddsPct}%` : '—'}</td><td>${fmtNum(y.nonresidentApps)}</td><td>${isNum(y.nonresidentOverallOddsPct) ? `${y.nonresidentOverallOddsPct}%` : '—'}</td></tr>`).join('')}</tbody></table></div></details>`;
  }

  /** Free information the app shows on every hunt page. */
  function publicDetailHTML(D) {
    const parts = [];
    const add = (label, v) => { if (v !== null && v !== undefined && v !== '' && v !== 'N/A') parts.push(`<div><dt>${label}</dt><dd>${esc(v)}</dd></div>`); };
    add('Public land', D.publicLandText);
    add('Access', D.accessNotes);
    add('Restrictions', D.restrictionNotes);
    add('Special requirement', D.specialRequirement);
    add('Travel management', D.tmaDetails || D.travelManagementArea);
    const desc = D.officialDescriptionFull || D.boundaryDescription;
    const map = D.mapSourceUrl && /^https:\/\//.test(D.mapSourceUrl) ? `<p class="small"><a href="${esc(D.mapSourceUrl)}" rel="noopener" target="_blank">Official map<span class="visually-hidden"> (opens in a new tab)</span></a></p>` : '';
    return (parts.length ? `<dl class="hp-facts">${parts.join('')}</dl>` : '')
      + (desc ? `<details class="hf-desc"><summary>${esc(D.officialDescriptionTitle || 'Hunt boundary')}</summary><p class="small">${esc(desc)}</p></details>` : '') + map;
  }

  const triple = (o) => {
    if (!o) return 'Data unavailable';
    const parts = [['Resident', o.resident], ['Nonresident', o.nonresident], ['Total', o.total]].filter(([, v]) => isNum(v));
    return parts.length ? parts.map(([k, v]) => `${k} ${fmtNum(v)}`).join(' · ') : 'Data unavailable';
  };

  function renderBar() {
    const c = getCompare();
    bar.hidden = !c.length;
    if (!c.length) { bar.innerHTML = ''; return; }
    bar.innerHTML = `<div class="wrap hf-bar-inner"><span>${c.length} of ${COMPARE_MAX} hunts selected</span>
      <a class="btn btn-sm btn-accent" href="${compareHref(c)}${f.pts ? `&pts=${encodeURIComponent(f.pts)}` : ''}${f.res === 'nonresident' ? '&res=nonresident' : ''}"${c.length < 2 ? ' aria-disabled="true"' : ''}>Compare${c.length < 2 ? ' (pick 2+)' : ''}</a>
      <button type="button" class="btn btn-sm hp-btn-quiet hp-on-dark" data-clear-compare>Clear</button></div>`;
  }

  function syncURL() {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v && !(k === 'sort' && v === 'code')) q.set(k, v);
    if (selectedId) q.set('hunt', selectedId);
    if (shown > PAGE && rows.length > PAGE) q.set('show', String(shown));
    const next = `${location.pathname}${q.toString() ? `?${q}` : ''}`;
    if (next !== location.pathname + location.search) history.replaceState(null, '', next);
  }

  /* ---------------------------------------------------------- events -- */

  const onFilter = (e) => {
    const t = e.target;
    if (!t.name || !(t.name in f)) return;
    const prevState = f.state;
    f[t.name] = t.value;
    shown = PAGE;
    if (t.name === 'state' && t.value !== prevState) { f.species = ''; f.weapon = ''; f.unit = ''; el('unit').value = ''; f.pts = ''; el('pts').value = ''; load(); return; }
    render();
  };
  const debounced = debounce(onFilter, 180);
  form.addEventListener('input', (e) => (e.target.matches('input[type=search], input[name=unit], input[name=pts]') ? debounced(e) : null));
  form.addEventListener('change', (e) => (e.target.tagName === 'SELECT' ? onFilter(e) : null));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    f.code = el('code').value;
    shown = PAGE;
    render();
    const first = list.querySelector('.hf-open');
    if (first && normCode(f.code) && list.querySelectorAll('.hf-item').length === 1) first.click();
  });
  form.addEventListener('reset', () => {
    setTimeout(() => {
      const reload = !!f.state;
      Object.assign(f, { code: '', state: '', species: '', weapon: '', res: '', unit: '', pts: '', sort: 'code' });
      selectedId = '';
      shown = PAGE;
      if (reload) load(); else { refreshOptions(); render(); }
    });
  });

  root.addEventListener('click', async (e) => {
    const open = e.target.closest('[data-open]');
    if (open) {
      lastTrigger = open;
      selectedId = open.dataset.open;
      list.querySelectorAll('.hf-item').forEach((li) => li.classList.toggle('is-selected', li.dataset.id === selectedId));
      renderDetail(true);
      syncURL();
      return;
    }
    if (e.target.closest('[data-more]')) { showMore(); return; }
    if (e.target.closest('[data-close]')) { closeDetail(); return; }
    if (e.target.closest('[data-retry]')) { load(); return; }
    if (e.target.closest('[data-clear-compare]')) {
      setCompare([]);
      root.querySelectorAll('[data-compare]').forEach((cb) => { cb.checked = false; });
      renderBar();
      toast('Comparison cleared');
      return;
    }
    const cmpLink = e.target.closest('.hf-comparebar a[aria-disabled="true"]');
    if (cmpLink) { e.preventDefault(); toast('Pick at least two hunts to compare'); return; }
    const save = e.target.closest('[data-save]');
    if (save) toggleSave(save.dataset.save);
  });

  root.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-compare]');
    if (!cb) return;
    let c = getCompare().filter((x) => x.id !== cb.dataset.compare);
    if (cb.checked) {
      if (c.length >= COMPARE_MAX) {
        cb.checked = false;
        toast(`You can compare up to ${COMPARE_MAX} hunts. Remove one first.`, 'error');
        return;
      }
      c.push({ id: cb.dataset.compare, state: cb.dataset.state });
    }
    setCompare(c);
    root.querySelectorAll(`[data-compare="${CSS.escape(cb.dataset.compare)}"]`).forEach((x) => { x.checked = cb.checked; });
    renderBar();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && detail.classList.contains('is-open') && !mq.matches) closeDetail();
  });
  mq.addEventListener('change', () => renderDetail(false));

  function closeDetail() {
    selectedId = '';
    list.querySelectorAll('.hf-item.is-selected').forEach((li) => li.classList.remove('is-selected'));
    renderDetail(false);
    syncURL();
    const back = lastTrigger && document.contains(lastTrigger) ? lastTrigger : list.querySelector('.hf-open');
    if (back) back.focus();
  }

  async function toggleSave(id) {
    if (!user) { location.href = signInHref(); return; }
    const on = saved.has(id);
    const r = on
      ? await api(`/api/saved-hunts?huntId=${encodeURIComponent(id)}`, { method: 'DELETE', body: { huntId: id } })
      : await api('/api/saved-hunts', { method: 'POST', body: { huntId: id, note: '' } });
    if (r.unauthorized) { user = null; toast('Your session ended. Sign in to save hunts.', 'error'); rerenderButtons(); return; }
    if (!r.ok) { toast(r.error || 'Could not update saved hunts.', 'error'); return; }
    if (on) saved.delete(id); else saved.add(id);
    toast(on ? 'Removed from saved hunts' : 'Hunt saved to your account', 'success');
    rerenderButtons();
  }

  function rerenderButtons() {
    root.querySelectorAll('[data-save-slot]').forEach((slot) => {
      const had = slot.contains(document.activeElement);
      slot.innerHTML = saveInner({ id: slot.dataset.saveSlot });
      if (had && slot.firstElementChild) slot.firstElementChild.focus();
    });
  }

  /* ------------------------------------------------------------ start -- */

  load();
  const me = await getMe();
  if (me) {
    user = me.user;
    const r = await api('/api/saved-hunts');
    if (r.ok) for (const s of listFrom(r.data, 'savedHunts', 'saved', 'items', 'hunts')) if (s && (s.huntId || s.id)) saved.add(s.huntId || s.id);
    if (loaded.length) rerenderButtons();
  }
}

function uniq(arr) {
  const seen = new Map();
  for (const v of arr) {
    if (v === null || v === undefined || v === '') continue;
    const k = String(v).toLowerCase();
    if (!seen.has(k)) seen.set(k, String(v));
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
