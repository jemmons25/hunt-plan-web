// Hunt comparison — mounts on #compare (data-states='[{slug,name,hasPoints,source,agency}]').
// Hunts come from ?ids=a,b,c or the Hunt Finder's sessionStorage selection (max 4), from any state: Oregon and Idaho
// ids (<state>-<year>-<code>) and western ids (w:<state>:<code>, finder-core.js westernSavedId).
// Free first: seasons on one calendar, tag numbers and land on one scale (finder-charts.js), then every field side by
// side. Pro rows are one marked group: filled from /api only for a subscriber, otherwise each cell says Pro.
// Oregon and Idaho odds are the app's own labels (engine/oregon.js, engine/idaho.js); ?pts= and ?res= as given.

import {
  esc, initHeader, statesFrom, hasPaid, fmtNum, fmtPct, fmtResidency, fmtSeason, fmtDate, titleCase, toast,
  getCompare, setCompare, compareHref, COMPARE_MAX, stateFromId, sourceHTML, emptyHTML, focusEl, isNum,
} from './lib.js';
import { loadStateHunts, seasonText, appOddsFor, targetPointsFor, loadWesternIndex, loadWesternFinderPaid } from './hunt-data.js';
import { fromAppHunt, fromWesternRow, parseFilters, parseWesternSavedId, westernPaidView, nextDeadline, sharedDays, lineTags } from './finder-core.js';
import { pointsFor, residencyIn, whoQuery } from './finder-fit.js';
import { compareBadge, compareBars, compareSeasons, dayWords } from './finder-charts.js';
import { splitBar } from './charts.js';

const root = document.getElementById('compare');
if (root) init(root);

const PRO = '<span class="cmp-pro">Pro</span>';
const NOT = (F) => `Not published by ${F.agency || 'the agency'}`;
const muted = (text) => `<span class="hp-locked-cell">${esc(text)}</span>`;

/** IDFG's printed land-manager percents as bar parts; the small managers share one block, named. */
function idahoLand(land) {
  if (!land || land.usable === false || !Array.isArray(land.managers)) return [];
  const KINDS = [['U.S. Forest Service', 'c-usfs', /forest service/i], ['BLM', 'c-blm', /land management/i], ['State of Idaho', 'c-state', /^state of idaho/i], ['Private', 'c-private', /^private/i]];
  const list = land.managers.filter((m) => isNum(m.pct));
  const used = new Set();
  const parts = KINDS.map(([label, cls, re]) => {
    const m = list.find((x) => re.test(x.manager));
    if (m) used.add(m);
    return m && { label, cls, value: m.pct, printed: m.printed };
  }).filter(Boolean);
  const rest = list.filter((m) => !used.has(m) && m.pct > 0);
  return [...parts, ...rest.map((m) => ({ label: m.manager, cls: 'c-other', value: m.pct, printed: m.printed }))];
}

async function init(root) {
  initHeader();
  const states = statesFrom(root);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const slugs = states.map((s) => s.slug);
  const stateOf = (id) => {
    const w = parseWesternSavedId(id);
    return w ? (bySlug[w.state] ? w.state : null) : stateFromId(id, slugs);
  };

  const q = new URLSearchParams(location.search);
  // Who is hunting: home state or residency, and points for each state's system (finder-fit.js whoQuery).
  const who = parseFilters(q, slugs);
  if (who.res !== 'nonresident') who.res = 'resident';
  const resFor = (c) => residencyIn(who, c.s.abbr || '');
  const ptsFor = (c) => pointsFor(c.F, who, resFor(c));
  const fromUrl = (q.get('ids') || '').split(',').map((s) => s.trim()).filter(Boolean);
  let picks = fromUrl.length
    ? [...new Set(fromUrl)].slice(0, COMPARE_MAX).map((id) => ({ id, state: stateOf(id) })).filter((x) => x.state)
    : getCompare();
  if (fromUrl.length) setCompare(picks);
  let only = false; // show only the rows that differ

  root.innerHTML = '<div class="cmp-bar-top"><p class="hf-count" role="status" aria-live="polite">Loading hunts…</p><button type="button" class="btn btn-sm hp-btn-quiet" data-share hidden>Copy link</button></div><div class="cmp-body"></div>';
  const status = root.querySelector('[role=status]');
  const share = root.querySelector('[data-share]');
  const body = root.querySelector('.cmp-body');

  /** One picked hunt: { p, s, F (finder-core record) | null, h (app row), r (app result), P (western Pro view), bad }. */
  async function column(p) {
    const s = bySlug[p.state] || { slug: p.state, name: titleCase(p.state) };
    const w = parseWesternSavedId(p.id);
    if (!w) {
      const r = await loadStateHunts(p.state);
      const h = r.hunts.find((x) => x.id === p.id);
      return { p, s, r, h, F: h ? fromAppHunt(h, s) : null, bad: r.kind === 'unavailable' };
    }
    const r = await loadWesternIndex(p.state);
    const row = r.index && r.index.hunts.find((x) => x.code === w.code);
    const F = row ? fromWesternRow(row, r.index, s) : null;
    let P = null;
    if (F && r.access === 'included') {
      const paid = await loadWesternFinderPaid(p.state);
      if (paid.ok && paid.hunts[w.code]) P = westernPaidView(paid.hunts[w.code], { agency: F.agency, hasPoints: s.hasPoints });
    }
    return { p, s, r, F, P, bad: r.kind === 'unavailable' };
  }

  const title = (c) => (c.F ? c.F.name || c.F.code : c.p.id.replace(/^w:[^:]*:/, ''));
  const season = (c) => {
    if (c.h) return seasonText(c.h);
    const dated = (c.F.raw.season || []).filter((x) => x.open || x.close);
    return dated.length ? dated.map((x) => fmtSeason(x.open, x.close)).join('; ') : '';
  };
  /** A tag figure as { value, text }: i = 0 whole hunt, 1 resident, 2 nonresident. Never added up or worked out. */
  const tagOf = (c, i) => {
    const F = c.F;
    const v = [F.tags.total, F.tags.R, F.tags.NR][i];
    if (i === 2 && F.open.NR === false) return { value: null, text: F.closedNR === true ? 'Closed to nonresidents' : 'Not open to nonresidents' };
    if (i === 1 && F.open.R === false) return { value: null, text: 'Not open to residents' };
    if (isNum(v)) return { value: v, text: fmtNum(v) };
    const by = [...new Set(lineTags(F, i))];
    if (by.length) return { value: null, text: `${by.map(fmtNum).join(' / ')} (differs by line)` };
    if (i === 0 && F.tags.printed) return { value: null, text: F.tags.printed };
    if (i === 0 && c.h && c.h.details) {
      const k = Object.keys(c.h.details).filter((x) => /^tagsAuthorized\d{4}$/.test(x)).sort().pop();
      if (k && c.h.details[k] && c.h.details[k] !== 'N/A') return { value: null, text: String(c.h.details[k]) };
    }
    return { value: null, text: c.h && i ? 'Not listed' : NOT(F) };
  };
  const tagCell = (i) => (c) => { const t = tagOf(c, i); return isNum(t.value) ? `<strong>${esc(t.text)}</strong>` : muted(t.text); };
  const publicPct = (c) => (c.P && isNum(c.P.publicLand.value) ? c.P.publicLand.value : c.h && c.h.details && isNum(c.h.details.publicLandPercent) ? c.h.details.publicLandPercent : null);

  function landCell(c) {
    if (!c.h) {
      if (!c.P) return PRO;
      const x = c.P.publicLand;
      return x.skip ? muted(x.skip) : `${esc(x.value)}% public${x.label ? ` <span class="small">${esc(x.label)}</span>` : ''}`;
    }
    const parts = idahoLand(c.h.details && c.h.details.idfgLandByManager);
    if (parts.length) return `<div class="cmp-land">${splitBar(parts, { label: 'Percent of the hunt area' })}</div>`;
    const text = c.h.details && c.h.details.publicLandText;
    return text && text !== 'N/A' ? esc(text) : muted(NOT(c.F));
  }
  const residency = (c) => {
    const { R, NR } = c.F.open;
    if (R === false) return 'Nonresidents only';
    return NR === false ? 'Residents only' : NR === true ? 'Residents and nonresidents' : `Residents. ${muted('The agency files do not say whether nonresidents may hunt it.')}`;
  };
  function deadline(c) {
    if (c.h) return '<a href="/deadlines/">See the deadline calendar</a>';
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const line = (who, label) => {
      const n = nextDeadline(c.F, who, today);
      return n ? `${label}${esc(fmtDate(n.close))}${n.closeTime ? ` <span class="small">${esc(n.closeTime)}</span>` : ''}` : '';
    };
    const r = line('resident', '');
    const nr = c.F.open.NR === false ? '' : line('nonresident', '');
    if (r && nr && r !== nr) return `Residents ${r}<br>Nonresidents ${nr}`;
    if (r && nr) return r;
    if (r) return c.F.open.NR === false ? r : `Residents ${r}`;
    if (nr) return `Nonresidents ${nr}`;
    const closes = c.F.deadlines.filter((x) => x.close).map((x) => x.close).sort();
    // A tag that is bought, not applied for: its later dates are the end of the sale.
    if (closes.some((x) => x >= today)) return muted('No application: the tag is bought');
    return muted(closes.length ? `Closed ${fmtDate(closes.pop())}` : c.F.deadlines.length ? NOT(c.F) : 'No application');
  }

  const FREE = [
    ['Hunt code', (c) => `<span class="hp-code">${esc(c.F.code)}</span>`],
    ['State', (c) => esc(c.s.name) + (c.s.hasPoints === false ? '<br><span class="pill pill-random">No Preference Point System</span>' : '')],
    ['Species', (c) => esc(titleCase(c.F.species))],
    ['Weapon', (c) => (c.F.weaponText ? esc(titleCase(c.F.weaponText)) : muted(NOT(c.F)))],
    ['Season', (c) => (season(c) ? esc(season(c)) : muted(NOT(c.F)))],
    ['Who can hunt it', residency],
    ['Units', (c) => (c.F.units.length ? esc(c.F.units.slice(0, 12).join(', ') + (c.F.units.length > 12 ? ` and ${c.F.units.length - 12} more` : '')) : muted('Not listed'))],
    ['Tags', tagCell(0)],
    ['Resident tags', tagCell(1)],
    ['Nonresident tags', tagCell(2)],
    ['Next deadline', deadline],
    ['Land', landCell],
    ['Bag limit', (c) => (c.h ? esc(c.h.bagLimit || '—') : `<a href="${esc(c.F.href)}">On the hunt page</a>`)],
    ['Data year', (c) => esc(c.F.year || (c.r && c.r.year) || '—')],
    ['Source', (c) => (c.h ? sourceHTML(c.h, c.r.sources) : `${esc(c.F.agency)}<br><a href="${esc(c.F.href)}">Hunt page with the agency’s lines</a>`)],
  ];

  const pro = (app, western) => (c) => {
    if (c.h) return hasPaid(c.h) ? app(c) : PRO;
    return c.P ? western(c) : PRO;
  };
  /** The year of a result that is older than the hunt's own season. */
  const pastYear = (y, own) => (y && y !== own ? ` <span class="small">(${esc(y)})</span>` : '');
  const onPage = (c) => `<a href="${esc(c.F.href)}">On the hunt page</a>`;
  const PAID = [
    ['First-choice applicants', pro((c) => `${residencyLines(c.h.applicants, fmtNum)}${c.h.applicants ? pastYear(c.h.drawYear, c.h.year) : ''}`, onPage)],
    [who.home ? 'Draw odds (your residency in each state)' : `Draw odds (${fmtResidency(who.res).toLowerCase()})`, pro((c) => {
      const p = c.s.hasPoints ? Math.floor(ptsFor(c) || 0) : 0;
      const o = appOddsFor(c.p.state, c.h, resFor(c), p);
      if (!o) return 'Data unavailable';
      return `${esc(o.label)}${c.s.hasPoints ? ` <span class="small">at ${p} point${p === 1 ? '' : 's'}</span>` : ''}`;
    }, (c) => {
      const x = c.P.chance(resFor(c), ptsFor(c) ?? '');
      if (!x) return muted(NOT(c.F));
      return `${isNum(x.pct) ? `<strong>${esc(x.pct)}%</strong> ` : ''}<span class="small">${esc(x.words || '')}${x.label ? ` ${esc(x.label)}` : ''}</span>`;
    })],
    ['Points', pro((c) => {
      if (c.s.hasPoints === false) return 'No Preference Point System';
      const t = targetPointsFor(c.h, resFor(c));
      return t === null ? esc((c.h.appOdds && c.h.appOdds.targetLabel) || 'Data unavailable') : `Target ${t} <span class="small">(HuntPlan 2027 projection)</span>`;
    }, (c) => {
      const l = c.P.low(resFor(c));
      return l.skip && !l.printed ? muted(l.skip) : `Lowest level drawn: ${esc(l.printed || l.value)}${l.year ? ` <span class="small">(${esc(l.year)})</span>` : ''}`;
    })],
    ['Harvest success', pro((c) => (isNum(c.h.harvestSuccess) ? `${fmtPct(c.h.harvestSuccess)}${pastYear(c.h.harvestYear, c.h.year)}` : 'Data unavailable'), (c) => (c.P.harvest.skip ? muted(c.P.harvest.skip) : `${esc(c.P.harvest.value)}%${c.P.harvest.year ? ` <span class="small">(${esc(c.P.harvest.year)})</span>` : ''}${c.P.harvest.note ? `<br><span class="small">${esc(c.P.harvest.note)}</span>` : ''}`))],
  ];
  /** The days each pair is open at once, from the printed dates (only hunts of the same data year). */
  function overlapNote(cols) {
    const lines = [];
    cols.forEach((a, i) => cols.slice(i + 1).forEach((b, k) => {
      if (!a.F || !b.F || !a.F.ranges.length || !b.F.ranges.length || String(a.F.year) !== String(b.F.year)) return;
      const j = i + 1 + k;
      const days = sharedDays(a.F.ranges, b.F.ranges);
      lines.push(`${'ABCD'[i]} and ${'ABCD'[j]}: ${days.length ? `both open ${days.slice(0, 3).map(dayWords).join(', ')}${days.length > 3 ? ' and other days' : ''}` : 'no days in common'}.`);
    }));
    return lines.map(esc).join(' ');
  }

  async function render(focusTarget) {
    share.hidden = !picks.length;
    if (!picks.length) {
      status.textContent = '';
      body.innerHTML = `${emptyHTML('No hunts selected', 'Tick “Compare” on up to four hunts in the Hunt Finder, from any state, then come back here.')}
        <p class="cmp-back"><a class="btn btn-accent" href="/hunts/">Open the Hunt Finder</a></p>`;
      history.replaceState(null, '', location.pathname);
      if (focusTarget !== undefined) focusEl(body.querySelector('a'));
      return;
    }
    const cols = await Promise.all(picks.map(column));
    history.replaceState(null, '', `${compareHref(picks)}${whoQuery(who)}`);

    const found = cols.filter((c) => c.F).length;
    status.textContent = `Comparing ${found} ${found === 1 ? 'hunt' : 'hunts'}`;
    const cell = (c, fn) => (c.F ? fn(c) : muted(c.bad ? 'Data unavailable' : 'Hunt not found in current data'));
    const html = (rows) => rows.map(([label, fn]) => {
      const cells = cols.map((c) => cell(c, fn));
      return { label, cells, same: cols.length > 1 && new Set(cells).size === 1 };
    });
    const free = html(FREE);
    const paid = html(PAID);
    const locked = cols.some((c) => c.F && !(c.h ? hasPaid(c.h) : c.P));

    const head = `<ul class="cmp-picks" aria-label="Hunts compared">${cols.map((c, i) => `<li class="cmp-pick cmp-k${i}"><h2>${compareBadge(i)}<span>${c.F && c.F.href ? `<a href="${esc(c.F.href)}">${esc(title(c))}</a>` : esc(title(c))}</span></h2>
        <p>${c.F ? `${esc(c.s.name)} · ${esc(c.F.code)} · ${esc(titleCase(c.F.species))}` : cell(c)}</p>
        <button type="button" class="hp-link-btn" data-remove="${i}">Remove<span class="visually-hidden"> ${esc(title(c))} from comparison</span></button></li>`).join('')}</ul>`;

    const live = cols.map((c) => ({ c, name: title(c) }));
    const bars = (i, t, sub, note) => compareBars(t, sub, live.map(({ c, name }) => ({ name, ...(c.F ? tagOf(c, i) : { value: null, text: 'Not found' }) })), { note, least: i ? 2 : 1 });
    const charts = [
      compareSeasons(live.map(({ c, name }) => ({ name, ranges: c.F ? c.F.ranges : [], none: c.F ? season(c) || NOT(c.F) : 'Not found' })), overlapNote(cols)),
      bars(0, 'Tags for the whole hunt', 'Each hunt’s own published number, on one scale', 'More tags doesn’t mean easier to draw: that depends on how many people apply.'),
      bars(1, 'Tags for residents', 'Only where the agency prints a resident number', ''),
      bars(2, 'Tags for nonresidents', 'Only where the agency prints a nonresident number', ''),
      compareBars('Public land', 'Percent of the hunt area or unit', live.map(({ c, name }) => ({ name, value: c.F ? publicPct(c) : null, text: c.F ? (c.h ? (c.p.state === 'idaho' ? 'By managing agency below' : NOT(c.F)) : c.P ? c.P.publicLand.skip || '' : 'Pro') : 'Not found' })), { format: (v) => `${v}%`, max: 100 }),
    ].filter(Boolean).join('');

    const tr = (x) => `<tr${x.same ? ' class="is-same"' : ''}><th scope="row">${x.label}</th>${x.cells.map((v) => `<td>${v}</td>`).join('')}</tr>`;
    const field = (x) => `<div class="cmp-field${x.same ? ' is-same' : ''}"><h3>${x.label}</h3><dl>${x.cells.map((v, i) => `<div class="cmp-k${i}"><dt>${compareBadge(i)}<span class="visually-hidden">${esc(title(cols[i]))}</span></dt><dd>${v}</dd></div>`).join('')}</dl></div>`;
    const proLine = `Pro figures${locked ? ' <a href="/pricing/">See plans</a>' : ''}`;
    body.innerHTML = `${head}
      <h2 class="visually-hidden">Side by side in charts</h2><div class="chart-grid">${charts}</div>
      <div class="cmp-tools"><h2 class="h-sub">Every field</h2>${cols.length > 1 ? `<label class="hp-check"><input type="checkbox" data-only${only ? ' checked' : ''}> Show only what differs</label>` : ''}</div>
      <div class="cmp-all${only ? ' cmp-only' : ''}">
      <div class="cmp-table-wrap" tabindex="0" role="region" aria-label="Every field, side by side"><table class="table cmp-table">
        <caption class="visually-hidden">Hunt comparison</caption>
        <thead><tr><th scope="col">Field</th>${cols.map((c, i) => `<th scope="col" class="cmp-k${i}"><span class="cmp-head">${compareBadge(i)}<span class="cmp-title">${esc(title(c))}</span></span></th>`).join('')}</tr></thead>
        <tbody>${free.map(tr).join('')}</tbody>
        <tbody><tr class="cmp-group"><th scope="rowgroup" colspan="${cols.length + 1}">${proLine}</th></tr>${paid.map((x) => tr({ ...x, same: x.same && !locked })).join('')}</tbody>
      </table></div>
      <div class="cmp-fields">${free.map(field).join('')}<div class="cmp-field cmp-group"><p>${proLine}</p></div>${paid.map((x) => field({ ...x, same: x.same && !locked })).join('')}</div></div>
      <p class="small">${locked ? '' : 'Oregon and Idaho odds are the HuntPlan app’s, from the agency’s draw results for the data year shown. Target points are HuntPlan projections, not published numbers. '}Past draws are history, not a guarantee. Confirm everything with the agency.</p>
      <p class="cmp-back"><a href="/hunts/">← Back to the Hunt Finder</a></p>`;
    if (focusTarget !== undefined) {
      const btns = [...body.querySelectorAll('[data-remove]')];
      focusEl(btns[Math.min(focusTarget, btns.length - 1)] || status);
    }
  }

  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-share]')) {
      try { await navigator.clipboard.writeText(location.href); toast('Link copied', 'success'); }
      catch { toast('Copy the address from the address bar to share this comparison.'); }
      return;
    }
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    const i = Number(b.dataset.remove);
    picks = picks.filter((_, j) => j !== i);
    setCompare(picks);
    render(i);
  });
  root.addEventListener('change', (e) => {
    if (!e.target.matches('[data-only]')) return;
    only = e.target.checked;
    body.querySelector('.cmp-all').classList.toggle('cmp-only', only);
  });

  render();
}

function residencyLines(o, fmt) {
  if (!o) return 'Data unavailable';
  const v = [['Resident', o.resident], ['Nonresident', o.nonresident], ['Total', o.total]].filter(([, x]) => isNum(x));
  return v.length ? v.map(([k, x]) => `${k} ${fmt(x)}`).join('<br>') : 'Data unavailable';
}
