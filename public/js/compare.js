// /compare/: up to four hunts from any state side by side. Mounts on #compare (data-states='[{slug,name,abbr,hasPoints,
// source,agency}]'). Hunts come from the link (?h=montana/410-21,idaho/1001 or the older ?ids=) or the compare list in
// this browser (lib.js getCompare). Pictures first, then every field in a table (cards on a phone).
//
// Who is hunting (home state, age, points) starts from the hunter's own profile and changes this page only. It is kept
// for the visit (sessionStorage), never put in the address: a link shares the hunts, not the hunter.
// Pro figures come only from the paid API and only for a subscriber; everyone else sees where they would be.

import {
  esc, initHeader, statesFrom, hasPaid, fmtNum, fmtPct, fmtDate, titleCase, toast, getMe, getCompare, setCompare,
  compareHref, COMPARE_MAX, focusEl, isNum,
} from './lib.js';
import { loadStateHunts, seasonText, appOddsFor, loadWesternIndex, loadWesternFinderPaid } from './hunt-data.js';
import { fromAppHunt, fromWesternRow, isoRanges, levelOf, lineTags, parseFilters, poolsFor, westernPaidView } from './finder-core.js';
import { closedTo, fitApp, fitWestern, needWords, pointsFor, residencyIn, systemOf, withParty } from './finder-fit.js';
import { activeParty, partyNote } from './people-ui.js';
import { createHunterStore } from './finder-hunter.js';
import { compareBadge, compareBars } from './finder-charts.js';
import { splitBar } from './charts.js';
import { US_STATES, readPointValue } from './western-plan-lib.js';
import { costForHunt, dollars } from './costs.js';
import { costPanel } from './cost-view.js';
import { huntPicker, publicFile } from './hunt-picker.js';
import { loadSaved, toggleSaved } from './hunt-saves.js';
import { costParts, heldIn, levelRows, NAMED_KEY, picksFrom, pointBoxes, readNamed, refOf, seasonRanges, timeline, withNamed, codeKey } from './compare-core.js';
import { deadlineTile, huntDraws } from './hunt-deadline.js';
import { privateLandWords } from './hunt-terms.js';
import { getYours } from './points-links.js';
import { costChart, levelCharts, seasonChart } from './compare-view.js';

const WHO_KEY = 'hp_compare_who';
const PRO = '<span class="cmp-pro">Pro</span>';
const NOT = (F) => `Not published by ${(F && F.agency) || 'the agency'}`;
const muted = (text) => `<span class="hp-locked-cell">${esc(text)}</span>`;
const store = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const keep = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
const session = (v) => { try { if (v === undefined) return JSON.parse(sessionStorage.getItem(WHO_KEY)); sessionStorage.setItem(WHO_KEY, JSON.stringify(v)); } catch { /* blocked */ } return null; };

/** IDFG's printed land-manager percents as bar parts. */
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
  return [...parts, ...list.filter((m) => !used.has(m) && m.pct > 0).map((m) => ({ label: m.manager, cls: 'c-other', value: m.pct, printed: m.printed }))];
}

/** The year of a result that is older than the hunt's own season. */
const pastYear = (y, own) => (y && y !== own ? ` <span class="small">(${esc(y)})</span>` : '');

async function init(root) {
  initHeader();
  const states = statesFrom(root);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const slugs = states.map((s) => s.slug);

  /* ------------------------------------------------ hunts and hunter -- */

  const fromLink = picksFrom(location.search, slugs, COMPARE_MAX);
  let picks = fromLink.length ? fromLink : getCompare().map((x) => refOf(x.id)).filter((x) => x && bySlug[x.state]);
  const q = new URLSearchParams(location.search);
  const said = parseFilters(q, slugs);
  const hunter = createHunterStore();
  const linkWho = ['home', 'res', 'pts', 'held'].some((k) => q.has(k)) && !hunter.isOurs(said) ? { home: said.home, res: said.res === 'nonresident' ? 'nonresident' : 'resident', pts: said.pts, held: said.held } : null;
  const own = hunter.read();
  const visit = session();
  const who = { home: own.home, res: store('hp.residency') === 'NR' ? 'nonresident' : 'resident', pts: own.pts, held: own.held, age: 'adult', years: '', ...(visit && typeof visit === 'object' ? visit : {}), ...(linkWho || {}) };
  if (!who.held || typeof who.held !== 'object') who.held = {};
  let touched = !!(visit || linkWho);
  let only = false;
  let mark = true;
  let drawing = 0;
  const openCosts = new Set();
  let saves = null;

  const resFor = (c) => residencyIn(who, c.s.abbr || '');
  const code = (c) => (resFor(c) === 'nonresident' ? 'NR' : 'R');
  const ptsFor = (c) => pointsFor(c.F, who, resFor(c));

  root.innerHTML = `<div class="cmp-add"></div>
    <div class="cmp-bar-top"><p class="hf-count" role="status" aria-live="polite">Loading hunts…</p><button type="button" class="btn btn-sm hp-btn-quiet" data-share hidden>Copy link</button></div>
    <div class="cmp-heads"></div>
    <section class="cmp-who" aria-labelledby="cmp-who-h" hidden><h2 id="cmp-who-h">Who is hunting?</h2>
      <div class="cmp-who-row"><label>Home state<select data-home><option value="">Not chosen</option>${US_STATES.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label>
      <label data-res-box>Show prices for<select data-res><option value="resident">Residents</option><option value="nonresident">Nonresidents</option></select></label>
      <label>Hunter<select data-age><option value="adult">Adult</option><option value="youth">Youth</option></select></label>
      <label data-years-box>Age<input data-years type="text" inputmode="numeric" maxlength="2" autocomplete="off" placeholder="–"></label></div>
      <div class="cmp-points"></div><p class="small" data-who-note></p><div data-party-note></div></section>
    <div class="cmp-body"></div>
    <details class="cmp-saved"><summary></summary><form class="cmp-save-row"><label for="cmp-name">Name this comparison</label><div class="hpk-row"><input id="cmp-name" type="text" maxlength="60" autocomplete="off" placeholder="Fall elk ideas"><button type="submit" class="btn btn-sm hp-btn-quiet">Save</button></div><p class="small" role="status" data-name-msg>Saved in this browser, on this device only.</p></form><ul class="cmp-named"></ul></details>`;
  const at = (s) => root.querySelector(s);
  const status = at('.cmp-bar-top [role=status]');
  const share = at('[data-share]');
  const heads = at('.cmp-heads');
  const body = at('.cmp-body');
  const whoBox = at('.cmp-who');

  /** Add one hunt: null when added, else what to say. */
  function add({ state, code: hunt }) {
    if (picks.some((p) => p.state === state && p.code === hunt)) return 'That hunt is already here.';
    if (picks.length >= COMPARE_MAX) return `You can compare up to ${COMPARE_MAX} hunts. Remove one first.`;
    picks = [...picks, { id: ['oregon', 'idaho'].includes(state) ? null : `w:${state}:${hunt}`, state, code: hunt }];
    render();
    return null;
  }
  const addInput = huntPicker(at('.cmp-add'), { states, label: 'Add a hunt by its official number', onPick: add });

  /** One picked hunt with everything the page shows: { p, s, F, h, P, paid, facts, cost, bad, stale }. */
  async function column(p) {
    const s = bySlug[p.state];
    const [facts, costs] = await Promise.all([publicFile(`/data/compare/${p.state}.json`), publicFile(`/data/w/${p.state}/costs.json`)]);
    const fact = facts && Object.hasOwn(facts.hunts, p.code) ? facts.hunts[p.code] : null;
    const extra = { fact, facts, costs };
    if (s.source === 'app') {
      const r = await loadStateHunts(p.state);
      const h = r.hunts.find((x) => codeKey(x.huntCode) === p.code);
      const stale = h && p.id && p.id !== h.id ? p.year : null;
      if (h) p.id = h.id;
      const F = h ? fromAppHunt(h, s) : null;
      if (F) { F.ranges = seasonRanges(F); F.href = `/${p.state}/hunts/${encodeURIComponent(p.code)}/`; }
      return { p, s, r, h, F, bad: r.kind === 'unavailable', stale, ...extra };
    }
    const r = await loadWesternIndex(p.state);
    const row = r.index && r.index.hunts.find((x) => x.code === p.code);
    const F = row ? fromWesternRow(row, r.index, s) : null;
    extra.more = (fact && fact[7]) || {};
    if (F) {
      // The hunt page's own reading of the season and of who may hunt it (src/compare-pages.mjs moreOf).
      if (extra.more.cancelled) F.ranges = [];
      else if (extra.more.ranges) F.ranges = isoRanges(extra.more.ranges.map(([open, close]) => ({ open, close })));
      if (extra.more.closedR) F.open = { ...F.open, R: false };
    }
    let paid = null;
    if (F && r.access === 'included') {
      const x = await loadWesternFinderPaid(p.state);
      if (x.ok && x.hunts[p.code]) paid = x.hunts[p.code];
    }
    return { p, s, r, F, paid, P: paid && westernPaidView(paid, { agency: F.agency, hasPoints: s.hasPoints }), bad: r.kind === 'unavailable', ...extra };
  }

  /* ------------------------------------------------------------- cells -- */

  const hasPro = (c) => (c.h ? hasPaid(c.h) : !!c.paid);
  const number = (c) => (c.fact ? { text: c.fact[0], kind: c.fact[1] } : { text: c.F ? c.F.code : c.p.code, kind: 1 });
  const title = (c) => (c.F ? c.F.name || c.F.code : c.p.code);
  const short = (c) => `${c.s.name} ${number(c).text}`;
  const season = (c) => {
    if (c.h) return seasonText(c.h);
    if (c.more.cancelled) return 'Cancelled';
    if (c.more.season) return c.more.season.join('; ');
    const dated = (c.F.raw.season || []).filter((x) => x.open || x.close);
    return dated.length ? dated.map((x) => [x.open, x.close].filter(Boolean).map((d) => fmtDate(d)).join(' – ')).join('; ') : c.F.seasonWords || '';
  };
  /** i = 0 whole hunt, 1 resident, 2 nonresident. Never added up or worked out. */
  function tagOf(c, i) {
    const F = c.F;
    if (shut(c)) return { value: null, text: 'Closed this year' };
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
    return { value: null, text: NOT(F) };
  }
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
    const only = privateLandWords(c.h.details, c.s.agency || 'the agency');
    if (only) return esc(only);
    const text = c.h.details && c.h.details.publicLandText;
    return text && text !== 'N/A' ? esc(text) : muted(NOT(c.F));
  }
  /** The agency lists it closed to everyone, or called it off. */
  const shut = (c) => !!(c.more && c.more.cancelled) || (c.F.open.R === false && c.F.open.NR === false);
  function eligible(c) {
    const { R, NR } = c.F.open;
    if (c.more && c.more.cancelled) return `<strong class="cmp-no">Cancelled</strong> ${esc(c.more.cancelled)}`;
    if (shut(c)) return '<strong class="cmp-no">Closed this year</strong> to everyone, as the agency lists it';
    const out = [R === false ? 'Nonresidents only. Not open to residents' : NR === false ? 'Residents only. Not open to nonresidents' : NR === true ? 'Residents and nonresidents' : 'Residents. The agency’s files do not say whether nonresidents may hunt it.'];
    if (c.F.youth === true) out.push((c.more && c.more.youth) || 'Youth only');
    for (const x of c.F.limits) out.push(x);
    if (c.F.privateOnly === true && !c.F.limits.some((x) => /private/i.test(x))) out.push('Private land only');
    if (c.F.wait === 999) out.push('Once in a lifetime');
    else if (isNum(c.F.wait) && c.F.wait > 0) out.push(`Waiting period: ${c.F.wait} ${c.F.wait === 1 ? 'year' : 'years'}`);
    const no = closedTo(c.F, resFor(c)) ? `<strong class="cmp-no">Not open to you</strong> as a ${resFor(c)}. ` : '';
    return `${no}${[...new Set(out)].map((x) => esc(x)).join('<br>')}`;
  }
  function deadline(c) {
    if (shut(c)) return muted('Closed this year');
    if (c.h) return `<a href="/deadlines/">${esc(c.s.name)} deadlines</a>`;
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (c.more.obtain && c.more.obtain[code(c)]) return `<strong>${esc(c.more.obtain[code(c)])}</strong><br><span class="small">No drawing</span>`;
    // The same reading as the hunt page: the drawing this hunt belongs to, named, with a passed date marked as passed.
    const all = (c.facts && c.facts.draws) || [];
    const due = c.F.raw.due || {};
    const mine = huntDraws((c.F.raw.draws || []).map((id) => ({ draw_id: id, apply_close: due[id] ? { date: due[id] } : null })), new Map(all.map((x) => [x.draw_id, x]))).filter((x) => (!['R', 'NR'].includes(x.residency) || x.residency === code(c)));
    const last = c.F.ranges.length ? new Date(Math.max(...c.F.ranges.map((r) => r.end)) * 86400000).toISOString().slice(0, 10) : null;
    const t = deadlineTile(mine, today, { all, kind: c.F.kind, year: c.F.year, seasonEnd: last });
    if (t) return `${t.date || t.value ? `${t.date ? '<strong>' : ''}${esc(t.value)}${t.date ? '</strong>' : ''}` : muted('Not published yet')}${t.sub ? `<br><span class="small">${esc(t.sub)}</span>` : ''}`;
    if (c.F.how[code(c)] === 'otc') return 'No application: the tag is bought';
    return muted('No application');
  }
  const bag = (c) => { const t = [...new Set([c.more && c.more.legal, c.fact && c.facts.bags[c.fact[4]]].filter(Boolean))].join('. '); return t ? esc(t) : muted(NOT(c.F)); };
  function rules(c) {
    const src = c.fact && c.facts.sources[c.fact[5]];
    const page = c.fact && c.fact[6];
    const url = src && `${src.url}${/\.pdf$/i.test(src.url) && /^\d+$/.test(String(page ?? '')) ? `#page=${page}` : ''}`;
    return `${src && /^https?:\/\//.test(src.url) ? `<a href="${esc(url)}" rel="noopener">${esc(src.title)}${page ? `, page ${esc(page)}` : ''}</a>` : `${esc(c.F.agency)}${c.h ? `. <a href="${esc(c.F.href)}">Sources are on the hunt page</a>` : ''}`}<br><a href="${esc(c.s.rules || '/rules/')}">${esc(c.s.name)} rules by topic</a>`;
  }
  const money = (pick) => (c) => { const n = c.cost ? pick(c.cost) : null; return isNum(n) ? `<strong>${esc(dollars(n))}</strong>` : muted(!c.cost ? 'No fee list' : c.cost.closed ? 'Not open to you' : 'Not known'); };
  const drawnOnly = (k) => (c) => (c.cost && !c.cost.closed && !c.cost.drawn ? muted('No drawing') : money((x) => x[k])(c));

  const FREE = [
    ['Hunt number', (c) => { const n = number(c); return `<span class="hp-code">${esc(n.text)}</span>${n.kind === 0 ? '' : `<br><span class="small">${n.kind === 2 ? 'HuntPlan’s name: the agency prints no number' : 'As the agency lists it'}</span>`}`; }],
    ['State', (c) => esc(c.s.name)],
    ['Animal', (c) => esc(titleCase(c.F.species))],
    ['Units', (c) => (c.F.units.length ? esc(c.F.units.slice(0, 12).join(', ') + (c.F.units.length > 12 ? ` and ${c.F.units.length - 12} more` : '')) : muted('Not listed'))],
    ['Season', (c) => (shut(c) ? muted('Closed this year') : season(c) ? esc(season(c)) : muted(NOT(c.F)))],
    ['Weapon', (c) => (c.F.weaponText ? esc(titleCase(c.F.weaponText)) : muted(NOT(c.F)))],
    ['What you can take', bag],
    ['Who can hunt it', eligible],
    ['Next deadline', deadline],
    ['Tags', tagCell(0)],
    ['Resident tags', tagCell(1)],
    ['Nonresident tags', tagCell(2)],
    ['Cost to apply', money((x) => x.applyCost)],
    ['Charged up front', drawnOnly('upfront')],
    ['Lost if not drawn', drawnOnly('lostIfNotDrawn')],
    ['More if you draw', drawnOnly('ifDrawn')],
    ['Total with the tag', money((x) => x.total)],
    ['Land', landCell],
    ['Points used', (c) => { const sys = systemOf(c.F, resFor(c)); return sys ? esc(titleCase(sys.name || 'Points')) : c.s.hasPoints === false || c.F.pointsKnown ? 'No points: random or first come' : muted('Not stated'); }],
    ['Rules', rules],
    ['Hunt list year', (c) => esc(c.F.year || (c.r && c.r.year) || '—')],
    ['Hunt page', (c) => `<a href="${esc(c.F.href)}">Open the hunt page</a>`],
  ];
  /** How the hunt fits the hunter, read off last year's official table (finder-fit.js). */
  function fitOf(c) {
    if (!hasPro(c)) return null;
    const pts = ptsFor(c);
    return withParty(c.h ? fitApp(c.F, appOddsFor(c.p.state, c.h, resFor(c), c.s.hasPoints ? Math.floor(pts || 0) : 0), c.s, resFor(c), pts) : fitWestern(c.F, c.paid, c.s, resFor(c), pts), c.F, who, resFor(c));
  }
  const pro = (fn) => (c) => (hasPro(c) ? fn(c) : PRO);
  const PAID = [
    ['Past draw odds', pro((c) => { const f = c.fit; return `${isNum(f.pct) ? `<strong>${esc(f.pct)}%</strong> ` : ''}<span class="small">${esc(f.words)}${f.label ? ` ${esc(f.label)}` : ''}</span>`; })],
    ['Points needed last time', pro((c) => { if (c.fit.group === 'general') return 'None: no drawing'; if (c.fit.random && c.fit.need === null) return 'None: random draw'; if (c.fit.group === 'ask') return muted('Enter your points above'); const w = needWords(c.fit); return w ? esc(w) : muted('No single level published'); })],
    ['Harvest success', pro((c) => {
      if (c.h) return isNum(c.h.harvestSuccess) ? `${fmtPct(c.h.harvestSuccess)}${pastYear(c.h.harvestYear, c.h.year)}` : muted(NOT(c.F));
      const x = c.P.harvest;
      return x.skip ? muted(x.skip) : `<strong>${esc(x.value)}%</strong>${x.year ? ` <span class="small">(${esc(x.year)})</span>` : ''}${x.note ? `<br><span class="small">${esc(x.note)}</span>` : ''}`;
    })],
    ['First-choice applicants', pro((c) => {
      if (c.h) return c.h.applicants ? `${residencyLines(c.h.applicants)}${pastYear(c.h.drawYear, c.h.year)}` : muted(NOT(c.F));
      const n = poolsFor(c.paid, resFor(c)).filter((p) => isNum(p.a));
      return n.length ? n.slice(0, 3).map((p) => `${fmtNum(p.a)}${p.r === 'combined' ? ' (everyone)' : ''}${p.y ? ` <span class="small">(${esc(p.y)})</span>` : ''}${n.length > 1 && (p.n || p.p) ? ` <span class="small">${esc(p.n || p.p)}</span>` : ''}`).join('<br>') : muted(NOT(c.F));
    })],
  ];

  /** The agency's results by point level for one hunt, for the small charts. */
  function levels(c, i) {
    const sys = systemOf(c.F, resFor(c));
    if (!sys || !hasPro(c)) return null;
    const pts = ptsFor(c);
    if (c.h) {
      const t = c.h.appOdds && c.h.appOdds[resFor(c) === 'nonresident' ? 'Nonresident' : 'Resident'];
      if (!Array.isArray(t)) return null;
      const rows = t.map((x, n) => { const m = /^<?(\d+(?:\.\d+)?)%$/.exec(String(x)); return { label: String(n), order: n, pct: m ? Number(m[1]) : null, applied: null, mine: n === Math.floor(pts ?? -1) }; });
      while (rows.length && rows[rows.length - 1].pct === null && !rows[rows.length - 1].mine) rows.pop();
      return { i, name: title(c), rows, note: `HuntPlan app estimate by points, worked out from ${c.F.agency}’s draw results.` };
    }
    const pool = poolsFor(c.paid, resFor(c)).find((p) => !p.yo && !p.sp && (p.lv || []).some((r) => levelOf(r)));
    return pool ? { i, name: title(c), rows: levelRows(pool, pts, levelOf), note: `${c.F.agency}, ${pool.y || 'last drawing'}${pool.r === 'combined' ? ', residents and nonresidents together' : ''}${pool.n ? `, ${pool.n}` : ''}` } : null;
  }

  /* ------------------------------------------------------------ hunter -- */

  let boxKeys = '';
  function drawWho(cols) {
    whoBox.hidden = !cols.some((c) => c.F);
    at('[data-home]').value = who.home;
    at('[data-res]').value = who.res;
    at('[data-res-box]').hidden = !!who.home;
    at('[data-age]').value = who.age;
    at('[data-years-box]').hidden = who.age !== 'youth';
    if (document.activeElement !== at('[data-years]')) at('[data-years]').value = who.years;
    const boxes = pointBoxes(cols.filter((c) => c.F).map((c) => ({ slug: c.p.state, state: c.s.name, sys: systemOf(c.F, resFor(c)), F: c.F })));
    const F = Object.fromEntries(cols.filter((c) => c.F).map((c) => [(systemOf(c.F, resFor(c)) || {}).key, c.F]));
    const sys = Object.fromEntries(cols.filter((c) => c.F).map((c) => systemOf(c.F, resFor(c))).filter(Boolean).map((x) => [x.key, x]));
    const keys = boxes.map((b) => b.key).join();
    if (keys !== boxKeys) {
      boxKeys = keys;
      at('.cmp-points').innerHTML = boxes.length ? `<p class="cmp-points-h">Your points <span class="small">(each state keeps its own)</span></p><div class="cmp-points-row">${boxes.map((b, i) => `<div class="cmp-pt"><label for="cp-${i}">${esc(b.state)}${b.species ? ` ${esc(b.species)}` : ''}<span class="small">${esc(b.name)}</span></label><div class="pts-step"><button type="button" data-step="-1" aria-label="One less, ${esc(b.state)} ${esc(b.species)}">−</button><input id="cp-${i}" data-key="${esc(b.key)}" type="text" inputmode="decimal" maxlength="6" autocomplete="off" placeholder="–"><button type="button" data-step="1" aria-label="One more, ${esc(b.state)} ${esc(b.species)}">+</button></div>${getYours(b.slug)}</div>`).join('')}</div>` : '';
    }
    for (const input of root.querySelectorAll('[data-key]')) if (input !== document.activeElement) input.value = heldIn(who.held, sys[input.dataset.key], F[input.dataset.key]) || who.pts || '';
    const res = [...new Set(cols.filter((c) => c.F).map((c) => `${c.s.name}: ${resFor(c)}`))];
    at('[data-who-note]').textContent = `${who.home ? `You are priced as: ${res.join(', ')}. ` : 'Choose your home state to get the right price in each state. '}Changes here are for this page only. Your saved profile stays as it is.`;
    at('[data-party-note]').innerHTML = partyNote(who.party, cols.filter((c) => c.F).map((c) => c.p.state));
  }
  function changeWho(change) {
    Object.assign(who, change);
    touched = true;
    who.party = null; // tried out here: one hunter
    const { party, ...keepWho } = who;
    session(keepWho);
    render();
  }
  whoBox.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-home]')) changeWho({ home: t.value });
    else if (t.matches('[data-res]')) { keep('hp.residency', t.value === 'nonresident' ? 'NR' : 'R'); changeWho({ res: t.value }); }
    else if (t.matches('[data-age]')) changeWho({ age: t.value, years: t.value === 'youth' ? who.years : '' });
    else if (t.matches('[data-years]')) { t.value = /^\d{1,2}$/.test(t.value.trim()) && Number(t.value) < 18 ? t.value.trim() : ''; changeWho({ years: t.value }); }
    else if (t.matches('[data-key]')) setPoints(t);
  });
  function setPoints(input) {
    const r = readPointValue(input.value);
    if (!r.ok) { input.setAttribute('aria-invalid', 'true'); toast(r.error, 'error'); return; }
    input.removeAttribute('aria-invalid');
    changeWho({ held: { ...who.held, [input.dataset.key]: r.value === null ? '' : String(r.value) } });
  }
  whoBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const input = b.parentElement.querySelector('input');
    const now = readPointValue(input.value);
    const n = (now.ok && now.value !== null ? now.value : 0) + Number(b.dataset.step);
    input.value = n < 0 ? '' : String(Math.min(99, n));
    setPoints(input);
  });

  /* -------------------------------------------------------------- draw -- */

  async function render(focusTarget) {
    const mine = drawing += 1;
    share.hidden = !picks.length;
    if (!picks.length) {
      setCompare([]);
      drawNamed();
      heads.innerHTML = '';
      whoBox.hidden = true;
      status.textContent = 'No hunts picked yet';
      body.innerHTML = '<div class="empty-state hp-empty"><h2>Pick two to four hunts</h2><p>Type a hunt number above, or tick “Compare” on hunts in the Hunt Explorer. Hunts from different states are fine.</p><p><a class="btn btn-accent" href="/hunts/">Open the Hunt Explorer</a></p></div>';
      history.replaceState(null, '', location.pathname);
      if (focusTarget !== undefined) focusEl(addInput);
      return;
    }
    const cols = await Promise.all(picks.map(column));
    if (mine !== drawing) return; // a newer change is being drawn
    // The compare list keeps every hunt that has an id; a number no list has this year can't be kept.
    setCompare(cols.filter((c) => c.p.id).map((c) => ({ id: c.p.id, state: c.p.state })));
    history.replaceState(null, '', compareHref(cols.map((c) => ({ id: c.p.id || `${c.p.state}-0000-${c.p.code}`, state: c.p.state }))));
    for (const c of cols) {
      c.cost = c.F && c.costs ? costForHunt(c.costs, c.p.code, { residency: code(c), age: who.age, ageYears: who.years === '' ? null : Number(who.years) }) : null;
      if (c.cost && closedTo(c.F, resFor(c))) c.cost = { ...c.cost, closed: true };
      c.fit = c.F ? fitOf(c) : null;
    }
    drawWho(cols);
    drawNamed();
    const found = cols.filter((c) => c.F).length;
    status.textContent = found === 1 ? 'One hunt. Add another to compare.' : `Comparing ${found} hunts`;
    drawHeads(cols);

    const cell = (c, fn) => (c.F ? fn(c) : muted(c.bad ? 'Could not be loaded' : 'Not in this year’s list'));
    const html = (rows) => rows.map(([label, fn]) => { const cells = cols.map((c) => cell(c, fn)); return { label, cells, same: cols.length > 1 && new Set(cells).size === 1 }; });
    const free = html(FREE);
    const paid = html(PAID);
    const locked = cols.some((c) => c.F && !hasPro(c));
    const live = cols.map((c) => ({ c, name: title(c) }));

    const t = timeline(cols.map((c) => (c.F ? c.F.ranges : [])));
    const barText = (v, c) => (v.text === NOT(c.F) ? { ...v, text: 'Not published' } : v);
    const bars = (i, name, sub, note) => compareBars(name, sub, live.map((x) => ({ name: x.name, ...(x.c.F ? barText(tagOf(x.c, i), x.c) : { value: null, text: 'Not found' }) })), { note, least: 1 });
    const chance = (list) => list.map(({ c, name }) => ({ name, value: c.fit && isNum(c.fit.pct) ? c.fit.pct : null, text: !c.F ? 'Not found' : !hasPro(c) ? 'Pro' : c.fit.group === 'general' ? 'No drawing' : c.fit.group === 'ask' ? 'Enter your points' : 'No figure at your points' }));
    const harvest = (list) => list.map(({ c, name }) => { const v = c.h ? (isNum(c.h.harvestSuccess) ? Math.round(c.h.harvestSuccess * 1000) / 10 : null) : c.P && isNum(c.P.harvest.value) ? c.P.harvest.value : null; return { name, value: v, text: !c.F ? 'Not found' : !hasPro(c) ? 'Pro' : 'Not published' }; });
    const pct = { format: (v) => `${v}%`, max: 100, least: 1 };
    const residencyBar = cols.some((c) => c.F && resFor(c) === 'nonresident') ? bars(2, 'Tags for nonresidents', 'Only where the agency prints a nonresident number', '') : bars(1, 'Tags for residents', 'Only where the agency prints a resident number', '');
    const lockCard = `<figure class="chart chart-wide cmp-lock"><figcaption><h2 class="chart-title">Past draw odds, points and harvest</h2></figcaption><p>${cols.length > 1 ? 'These hunts’' : 'This hunt’s'} draw odds at your points, points needed last time and harvest success are part of HuntPlan Pro. Everything else on this page is free.</p><ul class="cmp-lock-list">${live.map(({ c, name }, i) => `<li class="cmp-k${i}">${compareBadge(i)}<span>${esc(name)}</span>${hasPro(c) ? '<span class="small">Included</span>' : PRO}</li>`).join('')}</ul><p><a class="btn btn-sm btn-accent" href="/pricing/">See Pro plans</a></p></figure>`;
    const charts = [
      seasonChart(t, live.map(({ c, name }) => ({ name, href: c.F && c.F.href, words: c.F ? season(c) : '', none: c.F ? (season(c) && !/not published/i.test(season(c)) ? season(c) : shut(c) ? 'Closed this year' : 'Not published') : 'Not found', year: c.F && (c.F.year || c.r.year) }))),
      costChart(live.map(({ c, name }) => ({ name, cost: c.cost, parts: c.cost && !c.cost.closed ? costParts(c.cost.lines, () => c.cost.drawn) : [], none: c.F ? 'No fee list' : 'Not found', panel: c.F ? costPanel(c.cost, { agency: c.F.agency, fees: c.costs && c.costs.fees, open: true }) : '' })), { who: who.home ? `Priced for a hunter from ${esc((US_STATES.find(([k]) => k === who.home) || [])[1] || who.home)}${who.age === 'youth' ? ', youth' : ''}.` : `Priced for ${who.res}s of each state${who.age === 'youth' ? ', youth' : ''}.`, open: [...openCosts] }),
      bars(0, 'Tags for the whole hunt', 'Each hunt’s own published number', 'More tags doesn’t mean easier to draw: that depends on how many people apply.'),
      residencyBar,
      compareBars('Public land', 'Percent of the hunt area or unit', live.map(({ c, name }) => ({ name, value: c.F ? publicPct(c) : null, text: !c.F ? 'Not found' : c.h ? (c.p.state === 'idaho' ? 'By agency, in the table' : 'Not published') : c.P ? 'Not published' : 'Pro' })), { ...pct, least: 1 }),
      locked ? lockCard : '',
      hasAny(cols) ? compareBars('Past draw odds at your points', 'Share who drew last time. Not a promise for next time.', chance(live), { ...pct, note: 'Each figure is read from that state’s own official table for your residency and points there.' }) : '',
      hasAny(cols) ? compareBars('Harvest success', 'Percent of hunters who took an animal, as reported', harvest(live), { ...pct, note: 'States count hunters in different ways, so read each state’s note in the table.' }) : '',
      levelCharts(cols.map((c, i) => (c.F ? levels(c, i) : null)).filter(Boolean)),
    ].filter(Boolean).join('');

    const tr = (x) => `<tr class="${x.same ? 'is-same' : 'is-diff'}"><th scope="row">${x.label}${cols.length > 1 && !x.same ? '<span class="visually-hidden"> (differs)</span>' : ''}</th>${x.cells.map((v) => `<td>${v}</td>`).join('')}</tr>`;
    const field = (x) => `<div class="cmp-field ${x.same ? 'is-same' : 'is-diff'}"><h3>${x.label}</h3><dl>${x.same ? `<div class="cmp-all-same"><dt class="small">All the same</dt><dd>${x.cells[0]}</dd></div>` : x.cells.map((v, i) => `<div class="cmp-k${i}"><dt>${compareBadge(i)}<span class="visually-hidden">${esc(title(cols[i]))}</span></dt><dd>${v}</dd></div>`).join('')}</dl></div>`;
    const proLine = `Pro figures${locked ? ' <a href="/pricing/">See plans</a>' : ''}`;
    const paidRows = paid.map((x) => ({ ...x, same: x.same && !locked }));
    body.innerHTML = `<div class="chart-grid">${charts}</div>
      <div class="cmp-tools"><h2 class="h-sub">Every field</h2>${cols.length > 1 ? `<div class="cmp-toggles"><label class="hp-check"><input type="checkbox" data-mark${mark ? ' checked' : ''}> Highlight differences</label><label class="hp-check"><input type="checkbox" data-only${only ? ' checked' : ''}> Hide what is the same</label></div>` : ''}</div>
      <div class="cmp-all${only ? ' cmp-only' : ''}${mark && cols.length > 1 ? ' cmp-hi' : ''}">
      <div class="cmp-table-wrap" tabindex="0" role="region" aria-label="Every field, side by side"><table class="table cmp-table">
        <caption class="visually-hidden">Hunt comparison</caption>
        <thead><tr><th scope="col">Field</th>${cols.map((c, i) => `<th scope="col" class="cmp-k${i}"><span class="cmp-head">${compareBadge(i)}<span class="cmp-title">${esc(title(c))}<span class="small">${esc(short(c))}</span></span></span></th>`).join('')}</tr></thead>
        <tbody>${free.map(tr).join('')}</tbody>
        <tbody><tr class="cmp-group"><th scope="rowgroup" colspan="${cols.length + 1}">${proLine}</th></tr>${paidRows.map(tr).join('')}</tbody>
      </table></div>
      <div class="cmp-fields"><ol class="cmp-legend" aria-label="Which hunt is which">${cols.map((c, i) => `<li class="cmp-k${i}">${compareBadge(i)}${esc(`${c.s.abbr || c.s.name} ${number(c).text}`)}</li>`).join('')}</ol>${free.map(field).join('')}<div class="cmp-field cmp-group"><p>${proLine}</p></div>${paidRows.map(field).join('')}</div></div>
      <p class="small">Past draws are history, not a promise. Always confirm with the agency before you apply.</p>
      <p class="cmp-back"><a href="/hunts/">← Back to the Hunt Explorer</a> <a href="/budget/">Add up a year of hunts →</a></p>`;
    if (focusTarget !== undefined) { const btns = [...heads.querySelectorAll('[data-remove]')]; focusEl(btns[Math.min(focusTarget, btns.length - 1)] || status); }
  }
  const hasAny = (cols) => cols.some((c) => c.F && hasPro(c));

  function drawHeads(cols) {
    heads.innerHTML = `<ul class="cmp-picks" aria-label="Hunts compared">${cols.map((c, i) => {
      const n = number(c);
      const on = !!(saves && c.p.id && saves.ids.has(c.p.id));
      return `<li class="cmp-pick cmp-k${i}"><p class="cmp-pick-no">${compareBadge(i)}<strong>${esc(n.text)}</strong></p><h2>${c.F ? `<a href="${esc(c.F.href)}">${esc(title(c))}</a>` : esc(title(c))}</h2>
        <p>${c.F ? `${esc(c.s.name)} · ${esc(titleCase(c.F.species))}${c.F.units.length ? ` · unit${c.F.units.length === 1 ? '' : 's'} ${esc(c.F.units.slice(0, 4).join(', '))}${c.F.units.length > 4 ? ` and ${c.F.units.length - 4} more` : ''}` : ''}` : `${esc(c.s.name)}: ${c.bad ? 'the list could not be loaded. Try again in a moment.' : 'this number is not in this year’s list.'}`}</p>
        ${c.stale ? `<p class="cmp-stale">You picked this from the ${esc(c.stale)} list. This is the ${esc(c.F.year)} hunt with the same number.</p>` : ''}
        <div class="cmp-pick-do">${c.F && saves ? `<button type="button" class="hp-link-btn" data-save="${i}" aria-pressed="${on}">${on ? '✓ Saved' : 'Save'}<span class="visually-hidden"> ${esc(title(c))}</span></button>` : ''}<button type="button" class="hp-link-btn" data-remove="${i}">Remove<span class="visually-hidden"> ${esc(title(c))} from comparison</span></button></div></li>`;
    }).join('')}</ul>`;
    heads.lastCols = cols;
  }

  /* ------------------------------------------------- named comparisons -- */

  const nameMsg = at('[data-name-msg]');
  function drawNamed() {
    const list = readNamed(store(NAMED_KEY));
    const box = at('.cmp-saved');
    box.querySelector('summary').textContent = `Saved comparisons (${list.length})`;
    box.querySelector('form').hidden = !picks.length;
    at('.cmp-named').innerHTML = list.map((x, i) => `<li><button type="button" class="hp-link-btn" data-open="${i}">${esc(x.name)}</button> <span class="small">${x.hunts.map((h) => { const r = refOf(h); return r && bySlug[r.state] ? esc(`${bySlug[r.state].name} ${r.code.toUpperCase()}`) : ''; }).filter(Boolean).join(', ')}</span> <button type="button" class="hp-link-btn" data-forget="${i}">Delete<span class="visually-hidden"> ${esc(x.name)}</span></button></li>`).join('');
  }
  at('.cmp-save-row').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = at('#cmp-name');
    const ids = picks.map((p) => p.id).filter(Boolean);
    if (!input.value.trim()) { nameMsg.textContent = 'Type a name first.'; input.focus(); return; }
    if (!keep(NAMED_KEY, JSON.stringify(withNamed(readNamed(store(NAMED_KEY)), input.value, ids, new Date().toISOString().slice(0, 10))))) { nameMsg.textContent = 'This browser is blocking storage, so it was not saved. Copy the link instead.'; return; }
    nameMsg.textContent = `“${input.value.trim()}” is saved in this browser, on this device only. To keep it elsewhere, copy the link.`;
    input.value = '';
    drawNamed();
  });

  /* ------------------------------------------------------------ events -- */

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if ('share' in d) {
      try { await navigator.clipboard.writeText(location.href); toast('Link copied. It holds the hunts, not your points or home state.', 'success'); } catch { toast('Copy the address from the address bar to share this comparison.'); }
    } else if (d.remove !== undefined) { const i = Number(d.remove); picks = picks.filter((_, j) => j !== i); openCosts.clear(); render(i); }
    else if (d.save !== undefined) {
      const c = heads.lastCols[Number(d.save)];
      b.disabled = true;
      const r = await toggleSaved(saves, c.p.id);
      if (!r.ok) toast(r.error, 'error');
      else toast(!r.on ? 'Removed from saved hunts' : r.account ? 'Hunt saved to your account' : 'Saved in this browser. Sign in to keep it on every device.', 'success');
      drawHeads(heads.lastCols);
      const again = heads.querySelector(`[data-save="${d.save}"]`);
      if (again) again.focus();
    } else if (d.open !== undefined) {
      const x = readNamed(store(NAMED_KEY))[Number(d.open)];
      picks = x ? x.hunts.map(refOf).filter((r) => r && bySlug[r.state]).slice(0, COMPARE_MAX) : picks;
      openCosts.clear();
      await render();
      root.scrollIntoView({ block: 'start' });
    } else if (d.forget !== undefined) { keep(NAMED_KEY, JSON.stringify(readNamed(store(NAMED_KEY)).filter((_, i) => i !== Number(d.forget)))); drawNamed(); focusEl(at('.cmp-saved summary')); }
  });
  root.addEventListener('change', (e) => {
    const all = body.querySelector('.cmp-all');
    if (e.target.matches('[data-only]')) { only = e.target.checked; all.classList.toggle('cmp-only', only); }
    if (e.target.matches('[data-mark]')) { mark = e.target.checked; all.classList.toggle('cmp-hi', mark); }
  });
  body.addEventListener('toggle', (e) => { const i = e.target.dataset && e.target.dataset.cost; if (i !== undefined) { if (e.target.open) openCosts.add(Number(i)); else openCosts.delete(Number(i)); } }, true);
  // Another tab added or removed a hunt.
  addEventListener('storage', (e) => { if (e.key === 'hp_compare') { picks = getCompare().map((x) => refOf(x.id)).filter((x) => x && bySlug[x.state]); render(); } });

  if (!touched) who.party = await activeParty(hunter.profile());
  await render();
  const me = await getMe();
  saves = await loadSaved();
  if (heads.lastCols && picks.length) drawHeads(heads.lastCols);
  if (me && !touched) { const mineToo = await hunter.account(); if (mineToo && !touched) { who.home = mineToo.home || who.home; who.held = mineToo.held; who.party = await activeParty(hunter.profile()); render(); } }
}

function residencyLines(o) {
  const v = o ? [['Resident', o.resident], ['Nonresident', o.nonresident], ['Total', o.total]].filter(([, x]) => isNum(x)) : [];
  return v.map(([k, x]) => `${k} ${fmtNum(x)}`).join('<br>');
}

const mount = document.getElementById('compare');
if (mount) init(mount);
