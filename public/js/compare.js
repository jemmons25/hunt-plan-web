// Hunt comparison — mounts on #compare (optional data-states='[{slug,name,hasPoints}]').
// Hunts come from ?ids=a,b,c or the Hunt Finder's sessionStorage selection (max 4).
// Desktop: side-by-side table. Phone: stacked cards.
// Public fields come from /data/<state>/<year>.json; paid rows (subscribers) from /api/hunts. Odds are the app's
// own labels (engine/oregon.js, engine/idaho.js); points-state odds use ?pts= and ?res= when given (default 0, resident).

import {
  esc, initHeader, statesFrom, hasPaid, fmtNum, fmtPct, fmtResidency,
  titleCase, getCompare, setCompare, COMPARE_MAX, stateFromId, sourceHTML, lockHTML, emptyHTML, focusEl, isNum,
} from './lib.js';
import { loadStateHunts, seasonText, appOddsFor, targetPointsFor } from './hunt-data.js';


const root = document.getElementById('compare');
if (root) init(root);

async function init(root) {
  initHeader();
  const states = statesFrom(root);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const slugs = states.map((s) => s.slug);

  const q = new URLSearchParams(location.search);
  const pts = Math.max(0, Math.floor(Number(q.get('pts')) || 0));
  const res = q.get('res') === 'nonresident' ? 'nonresident' : 'resident';
  const fromUrl = (q.get('ids') || '').split(',').map((s) => s.trim()).filter(Boolean);
  let picks = fromUrl.length
    ? fromUrl.slice(0, COMPARE_MAX).map((id) => ({ id, state: stateFromId(id, slugs) })).filter((x) => x.state)
    : getCompare();
  if (fromUrl.length) setCompare(picks);

  root.innerHTML = '<p class="hf-count" role="status" aria-live="polite">Loading hunts…</p><div class="cmp-body"></div>';
  const status = root.querySelector('[role=status]');
  const body = root.querySelector('.cmp-body');

  async function render(focusTarget) {
    if (!picks.length) {
      status.textContent = '';
      body.innerHTML = `${emptyHTML('No hunts selected', 'Pick up to four hunts in the Hunt Finder with the “Compare” checkbox, then come back here.')}
        <p class="cmp-back"><a class="btn btn-accent" href="/hunts/">Open the Hunt Finder</a></p>`;
      history.replaceState(null, '', location.pathname);
      return;
    }
    const results = await Promise.all([...new Set(picks.map((p) => p.state))].map((s) => loadStateHunts(s)));
    const byState = Object.fromEntries(results.map((r) => [r.state, r]));
    const cols = picks.map((p) => {
      const r = byState[p.state];
      const h = r && r.hunts.find((x) => x.id === p.id);
      return { p, r, h, s: bySlug[p.state] || { name: titleCase(p.state) } };
    });
    const extraQ = `${pts ? `&pts=${pts}` : ''}${res === 'nonresident' ? '&res=nonresident' : ''}`;
    history.replaceState(null, '', `${location.pathname}?ids=${picks.map((p) => encodeURIComponent(p.id)).join(',')}${extraQ}`);

    const missing = cols.filter((c) => !c.h);
    status.textContent = `Comparing ${cols.length - missing.length} ${cols.length - missing.length === 1 ? 'hunt' : 'hunts'}`;

    const rows = [
      ['Hunt code', (c) => `<span class="hp-code">${esc(c.h.huntCode)}</span>`],
      ['State', (c) => esc(c.s.name) + (c.s.hasPoints === false ? '<br><span class="pill pill-random">No Preference Point System</span>' : '')],
      ['Data year', (c) => esc(c.h.year || c.r.year || '—')],
      ['Species', (c) => esc(titleCase(c.h.species))],
      ['Weapon', (c) => esc(titleCase(c.h.weapon))],
      ['Residency', (c) => esc(fmtResidency(c.h.residency))],
      ['Unit(s)', (c) => esc((c.h.units || []).join(', ') || '—')],
      ['Season', (c) => esc(seasonText(c.h))],
      ['Bag limit', (c) => esc(c.h.bagLimit || '—')],
      ['Tags (quota)', paid((c) => fmtNum(c.h.tags))],
      ['First-choice applicants', paid((c) => residencyLines(c.h.applicants, fmtNum))],
      [`Draw odds (${fmtResidency(res).toLowerCase()})`, paid((c) => {
        const p = c.s.hasPoints ? pts : 0;
        const o = appOddsFor(c.p.state, c.h, res, p);
        if (!o) return 'Data unavailable';
        return `${esc(o.label)}${c.s.hasPoints ? ` <span class="small">at ${p} point${p === 1 ? '' : 's'}</span>` : ''}`;
      })],
      ['Target points', paid((c) => {
        if (c.s.hasPoints === false) return 'No Preference Point System';
        const t = targetPointsFor(c.h, res);
        return t === null ? esc((c.h.appOdds && c.h.appOdds.targetLabel) || 'Data unavailable') : `${t} <span class="small">(HuntPlan 2027 projection)</span>`;
      })],
      ['Harvest success', paid((c) => (isNum(c.h.harvestSuccess) ? fmtPct(c.h.harvestSuccess) : 'Data unavailable'))],
      ['Official source', (c) => sourceHTML(c.h, c.r.sources)],
    ];

    const head = (c, i) => `<div class="cmp-head">
        <span class="cmp-title">${c.h ? esc(c.h.name || c.h.huntCode) : esc(c.p.id)}</span>
        <button type="button" class="btn btn-sm hp-btn-quiet" data-remove="${i}" aria-label="Remove ${esc(c.h ? c.h.name || c.h.huntCode : c.p.id)} from comparison">Remove</button>
      </div>`;
    const cell = (c, fn) => {
      if (!c.h) return c.r && c.r.kind === 'unavailable' ? 'Data unavailable' : 'Hunt not found in current data';
      return fn(c);
    };

    const table = `<div class="cmp-table-wrap"><table class="table cmp-table">
      <caption class="visually-hidden">Hunt comparison</caption>
      <thead><tr><th scope="col">Field</th>${cols.map((c, i) => `<th scope="col">${head(c, i)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([label, fn]) => `<tr><th scope="row">${label}</th>${cols.map((c) => `<td>${cell(c, fn)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;

    const cards = `<div class="cmp-cards">${cols.map((c, i) => `<article class="cmp-card" aria-label="${esc(c.h ? c.h.name || c.h.huntCode : c.p.id)}">
        ${head(c, i)}
        <dl class="hp-facts">${c.h ? rows.map(([label, fn]) => `<div><dt>${label}</dt><dd>${cell(c, fn)}</dd></div>`).join('') : `<div><dt>Status</dt><dd>${cell(c)}</dd></div>`}</dl>
      </article>`).join('')}</div>`;

    const locked = cols.some((c) => c.h && !hasPaid(c.h));
    body.innerHTML = `${locked ? lockHTML('') : ''}${table}${cards}
      <p class="small">Draw odds are the HuntPlan app’s odds for the data year shown, from the agency’s draw results — history, not a guarantee. Target points are HuntPlan projections, not published numbers. Confirm everything with the agency.</p>
      <p class="cmp-back"><a href="/hunts/">← Back to the Hunt Finder</a></p>`;
    if (focusTarget !== undefined) {
      const btns = [...body.querySelectorAll('[data-remove]')].filter((x) => x.offsetParent !== null);
      focusEl(btns[Math.min(focusTarget, btns.length - 1)] || status);
    }
  }

  function paid(fn) {
    return (c) => (hasPaid(c.h) ? fn(c) : '<span class="hp-locked-cell">Subscription required</span>');
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    const i = Number(b.dataset.remove);
    picks = picks.filter((_, j) => j !== i);
    setCompare(picks);
    render(i);
  });

  render();
}

function residencyLines(o, fmt) {
  if (!o) return 'Data unavailable';
  const v = [['Resident', o.resident], ['Nonresident', o.nonresident], ['Total', o.total]].filter(([, x]) => isNum(x));
  return v.length ? v.map(([k, x]) => `${k} ${fmt(x)}`).join('<br>') : 'Data unavailable';
}
