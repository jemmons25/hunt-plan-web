// /calendar/: draws the month grid, the list and the season chart from /data/calendar.json, and writes .ics files in the
// browser. All rules (filters, zones, "not released", iCalendar) are in calendar-core.js.
import {
  STATUS, addMonths, byDay, clockNote, emptyReason, eventFinder, finderHref, huntingYear, icsCalendar, isFirm, isMine, longDay, matches,
  mineOf, monthName, monthOf, monthWeeks, oregonRanges, savedEvents, seasonWords, shortDate, timeWords, todayIn, typeLabel, typeShort, unreleased,
  FAMILIES, KIND_WORDS, RES_WORDS, coversSpecies, isFamily,
} from './calendar-core.js';
import { api, esc, getMe, listFrom, maybeSignedIn } from './lib.js';
import { localSaved } from './hunt-saves.js';
import { activeHunter, isFor } from './people.js';
import { localParty } from './people-ui.js';

const $ = (id) => document.getElementById(id);
const NOW = new Date();
const pad = (n) => String(n).padStart(2, '0');
const HERE = `${NOW.getFullYear()}-${pad(NOW.getMonth() + 1)}-${pad(NOW.getDate())}`;
const days = new Map();
const todayOf = (s) => days.get(s) || days.set(s, todayIn(s, NOW)).get(s);
const num = (n) => n.toLocaleString('en-US');
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const phone = matchMedia('(max-width: 759px)');
const readLocal = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

const form = $('cal-filters');
const view = $('cal-view');
let D = null;
const groups = new Map(); // key → group, for the lines drawn now
let mine = null; // { m: mineOf(), events: saved hunts' own dates, info }
const PAGE = 40; // days in the list before "Show more"
const S = { view: 'month', month: HERE.slice(0, 7), day: '', mine: false, past: false, more: 1, year: huntingYear(HERE.slice(0, 7)) };

/* ----------------------------------------------------------- the filters -- */

const picked = (name) => [...form.querySelectorAll(`[name=${name}]:checked`)].map((x) => x.value);
const filters = (past = S.past) => ({ states: picked('state'), species: form.elements.species.value, types: picked('type'), res: form.elements.res.value, past });

function readUrl() {
  const q = new URLSearchParams(location.search);
  const many = (k) => (q.get(k) || '').split(',');
  for (const name of ['state', 'type']) for (const box of form.querySelectorAll(`[name=${name}]`)) box.checked = many(name).includes(box.value);
  for (const name of ['species', 'res']) { const el = form.elements[name]; const v = q.get(name) || ''; el.value = [...el.options].some((o) => o.value === v) ? v : ''; }
  S.view = ['month', 'list', 'seasons'].includes(q.get('view')) ? q.get('view') : 'month';
  S.month = /^20\d\d-(0[1-9]|1[0-2])$/.test(q.get('month') || '') ? q.get('month') : HERE.slice(0, 7);
  S.mine = q.get('mine') === '1';
  S.past = q.get('past') === '1';
}
function writeUrl() {
  const f = filters();
  const q = new URLSearchParams();
  if (f.states.length) q.set('state', f.states.join(','));
  if (f.species) q.set('species', f.species);
  if (f.types.length) q.set('type', f.types.join(','));
  if (f.res) q.set('res', f.res);
  if (S.view !== 'month') q.set('view', S.view);
  else if (S.month !== HERE.slice(0, 7)) q.set('month', S.month);
  if (S.mine) q.set('mine', '1');
  if (S.past) q.set('past', '1');
  history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}${location.hash}`);
}
function labels() {
  const f = filters();
  $('cal-states-v').textContent = !f.states.length ? `All ${Object.keys(D.states).length} states` : f.states.length > 2 ? `${f.states.length} states` : f.states.map((s) => D.states[s].name).join(', ');
  $('cal-types-v').textContent = !f.types.length ? 'All kinds' : f.types.length > 1 ? `${f.types.length} kinds` : typeLabel(f.types[0]);
}

/** Every event the filters and My calendar let through. past: also the days that are over. */
function pick(past) {
  const f = filters(past);
  if (!S.mine) return D.events.filter((e) => matches(e, f, todayOf));
  if (!mine) return [];
  return [...mine.events, ...D.events.filter((e) => isMine(e, mine.m))].filter((e) => matches(e, f, todayOf));
}

/* ------------------------------------------------------------- the lines -- */

const soft = (st) => (st === 'confirmed' ? '' : ` <span class="cal-st">${esc(STATUS[st][0])}</span>`);
const groupStatus = (g) => (g.events.every((e) => e.st === g.events[0].st) ? g.events[0].st : g.events.find((e) => !isFirm(e)).st);
function countWords(g) {
  const e = g.events[0];
  if (e.mine) return esc(e.n);
  if (e.se) return g.events.length === 1 ? `${esc(cap(e.se.g))}, ${KIND_WORDS[e.se.k]}` : speciesWords([...new Set(g.events.map((x) => x.se.g))]);
  return g.events.length === 1 ? esc(e.n) : plural(g.events.length, { sale: 'sale', otc: 'tag', harvest: 'report' }[g.t] || 'draw');
}
const speciesWords = (list) => esc(cap(list.length > 4 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more species` : list.join(', ')));
function groupHTML(g, open = false) {
  groups.set(g.key, g);
  const e = g.events[0];
  const st = groupStatus(g);
  const over = g.d < todayOf(g.s);
  return `<details class="cal-g t-${g.t}${st === 'confirmed' ? '' : ' is-soft'}${over ? ' is-over' : ''}" data-key="${esc(g.key)}"${open ? ' open' : ''}><summary><span class="cal-chip t-${g.t}">${esc(typeShort(g.t))}</span><span class="cal-sum"><strong>${esc(D.states[g.s].name)}: ${esc(g.l.toLowerCase())}</strong> <span>${countWords(g)}</span>${e.tm ? ` <span class="cal-time">${esc(timeWords(e))}</span>` : ''}${soft(st)}${over ? ' <span class="cal-st is-past">Past</span>' : ''}</span></summary>${open ? bodyHTML(g) : ''}</details>`;
}
const OTHER = [['apply_open', 'Opens'], ['apply_close', 'Closes'], ['results', 'Results'], ['buy_by', 'Pay by']];
function siblings(e) {
  if (!e.a || e.lp || !['apply-open', 'apply-close', 'points', 'results'].includes(e.t)) return '';
  const all = D.events.filter((x) => x.s === e.s && x.a === e.a && !x.lp);
  const skip = (f) => f === e.f || (f === 'buy_by' && !all.some((x) => x.f === f));
  if (all.some((x) => x.f === 'period' || x.f === 'deadline')) return '';
  return `<p class="cal-more">${OTHER.filter(([f]) => !skip(f)).map(([f, l]) => { const x = all.find((y) => y.f === f); return `${l}: ${x ? esc(shortDate(x.d)) : 'no full date printed'}`; }).join(' · ')}</p>`;
}
function bodyHTML(g) {
  return `<ul class="cal-ev">${g.events.map((e) => {
    const st = D.states[e.s];
    const src = e.src && D.sources[e.src[0]];
    const big = e.sp.length === 1 && e.sp[0] !== 'all' && e.sp[0] !== 'big game' ? e.sp[0] : '';
    const title = e.a ? `<a href="/${e.s}/draws/#${esc(e.a)}">${esc(e.n)}</a>` : e.href ? `<a href="${esc(e.href)}">${esc(e.n)}</a>` : esc(cap(e.n));
    const mid = /midnight/.test(e.tm || '');
    const links = [
      e.se ? `<a href="${esc(eventFinder(e))}">See these hunts in the Hunt Explorer</a>` : '',
      !e.se && !e.mine && e.t !== 'harvest' ? `<a href="${esc(finderHref({ s: e.s, g: big }))}">${big ? `${esc(st.name)} ${esc(big)} hunts` : `${esc(st.name)} hunts`}</a>` : '',
      src ? `<a href="${esc(src.url)}" rel="noopener">${esc(src.title)}${e.src[1] != null ? `, p. ${esc(e.src[1])}` : ''}</a>` : '',
    ].filter(Boolean);
    return `<li><p class="cal-t"><strong>${title}</strong></p>
<p class="cal-w">${esc(longDay(e.d))}${e.tm ? `, <b>${esc(timeWords(e))}</b>${mid ? ' (the end of this day)' : ''}` : e.se || e.mine ? '' : ', no time printed'}. ${e.se ? '' : `${esc(RES_WORDS[e.r])}.${e.y ? ` ${esc(e.y)} season.` : ''}`}${e.lp ? ' From last season’s dates.' : ''}</p>
${e.se ? `<p class="cal-w">${esc(seasonWords(e, st.agency))}${e.r === 'both' ? '' : ` ${esc(RES_WORDS[e.r])} only: the dates differ for ${e.r === 'R' ? 'nonresidents' : 'residents'}.`}</p>` : ''}
${isFirm(e) ? '' : `<p class="cal-w"><span class="cal-st">${esc(STATUS[e.st][0])}</span> ${esc(STATUS[e.st][1])}</p>`}
${siblings(e)}
${e.q ? `<p class="cal-w">${esc(st.agency)} prints: <q data-verbatim>${esc(e.q)}</q></p>` : ''}
${[...(e.nt || []), clockNote(e)].filter(Boolean).map((x) => `<p class="cal-n" data-verbatim>${esc(x)}</p>`).join('')}
<p class="cal-links">${links.join('')}<button type="button" class="cal-link" data-one="${esc(e.u)}">Add this date to my calendar<span class="visually-hidden">: ${esc(e.n)}</span></button></p></li>`;
  }).join('')}</ul>`;
}
const dayBlock = ([d, gs], h = 'h3') => `<section class="cal-day${d < HERE ? ' is-over' : ''}" id="day-${d}"><${h} class="cal-dh">${esc(longDay(d))}${d === HERE ? ' <span class="cal-now">Today</span>' : ''}</${h}>${gs.map((g) => groupHTML(g)).join('')}</section>`;

/* ------------------------------------------------------------- the views -- */

const nav = () => `<div class="cal-nav"><button type="button" class="cal-step" data-step="-1" aria-label="Earlier month, ${esc(monthName(addMonths(S.month, -1)))}">‹</button><h2 class="cal-month" id="cal-month" tabindex="-1">${esc(monthName(S.month))}</h2><button type="button" class="cal-step" data-step="1" aria-label="Later month, ${esc(monthName(addMonths(S.month, 1)))}">›</button>${S.month === HERE.slice(0, 7) ? '' : '<button type="button" class="cal-today" data-step="0">Today</button>'}</div>`;

function monthView() {
  const all = pick(true);
  const list = all.filter((e) => monthOf(e.d) === S.month);
  const byD = new Map(byDay(list));
  if (!list.length) return nav() + emptyHTML(all, `Nothing in ${monthName(S.month)}.`);
  if (phone.matches) {
    // This month opens at today; the days gone by are one press away.
    const old = [...byD].filter(([d]) => d < HERE);
    const cut = S.month === monthOf(HERE) && !S.early && old.length > 0 && old.length < byD.size;
    return `${nav()}${cut ? `<p class="cal-morerow"><button type="button" class="btn btn-ghost btn-ghost-dark" id="cal-early">Show ${plural(old.length, 'earlier day')}</button></p>` : ''}${[...byD].filter(([d]) => !cut || d >= HERE).map((x) => dayBlock(x)).join('')}`;
  }
  if (!byD.has(S.day)) S.day = [...byD.keys()].find((d) => d >= HERE) || [...byD.keys()][0];
  const cell = (d) => {
    if (!d) return '<td class="cal-off"></td>';
    const gs = byD.get(d) || [];
    const n = +d.slice(8);
    const now = d === HERE;
    if (!gs.length) return `<td class="${now ? 'is-now' : ''}"><span class="cal-num">${n}${now ? ' <span class="cal-now">Today</span>' : ''}</span></td>`;
    const line = (g) => `<span class="cal-li t-${g.t}${groupStatus(g) === 'confirmed' ? '' : ' is-soft'}"><b>${esc(D.states[g.s].abbr)}</b> ${g.events[0].mine ? '★ ' : ''}${esc(typeShort(g.t))}${groupStatus(g) === 'confirmed' ? '' : `, ${esc(STATUS[groupStatus(g)][0].toLowerCase())}`}</span>`;
    const show = gs.length > 4 ? 3 : 4;
    // No aria-label: the button's name is its own text (the date in full is there for screen readers), so the two agree.
    return `<td class="has${now ? ' is-now' : ''}${d < HERE ? ' is-over' : ''}"><button type="button" data-day="${d}" aria-pressed="${d === S.day}"><span class="cal-num">${n}${now ? ' <span class="cal-now">Today</span>' : ''}</span><span class="visually-hidden"> ${esc(longDay(d))}: ${plural(gs.length, 'line')}. </span>${gs.slice(0, show).map(line).join('')}${gs.length > show ? `<span class="cal-plus">+${gs.length - show} more</span>` : ''}</button></td>`;
  };
  return `${nav()}<table class="cal-grid" aria-labelledby="cal-month"><thead><tr>${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((x) => `<th scope="col" abbr="${x}">${x.slice(0, 3)}</th>`).join('')}</tr></thead><tbody>${monthWeeks(S.month).map((w) => `<tr>${w.map(cell).join('')}</tr>`).join('')}</tbody></table><div id="cal-dayp">${dayBlock([S.day, byD.get(S.day)])}</div>`;
}

function listView() {
  const list = pick(S.past);
  const ds = byDay(list);
  if (!ds.length) return emptyHTML(list);
  const show = ds.slice(0, S.more * PAGE);
  let m = '';
  return `${show.map((x) => { const h = monthOf(x[0]) !== m ? `<h2 class="cal-mh">${esc(monthName(m = monthOf(x[0])))}</h2>` : ''; return h + dayBlock(x); }).join('')}${ds.length > show.length ? `<p class="cal-morerow"><button type="button" class="btn btn-ghost btn-ghost-dark" id="cal-more">Show more days (${num(ds.length - show.length)} left)</button></p>` : ''}`;
}

/** Hunts open in each month: one row per state and kind of hunt, for one species at a time. */
function seasonsView() {
  const f = filters();
  const mySp = S.mine && mine ? mine.m.species : [];
  const sp = f.species || mySp[0] || 'elk';
  const fam = isFamily(sp);
  const what = fam ? FAMILIES.find((x) => x[0] === sp)[1].toLowerCase() : sp;
  const col = f.res === 'R' ? 1 : f.res === 'NR' ? 2 : 0;
  const months = Array.from({ length: 12 }, (_, i) => addMonths(S.year, i));
  const rows = D.months.filter((x) => coversSpecies([x.g], sp) && (!f.states.length || f.states.includes(x.s)) && (!S.mine || (mine && x.s in mine.m.states)));
  const live = rows.map((x) => ({ ...x, c: months.map((m) => (x.m[m] ? x.m[m][col] : 0)) })).filter((x) => x.c.some(Boolean));
  const head = `<h2 class="h-sub">${esc(cap(what))} seasons by month</h2><p>How many ${fam ? '' : `${esc(sp)} `}hunts have an open day in each month${f.res ? `, ${RES_WORDS[f.res].toLowerCase()}` : ''}. Pick a number to see those hunts. ${f.species ? '' : 'Pick another species above.'}</p><div class="cal-nav"><button type="button" class="cal-step" data-year="-12" aria-label="A year earlier">‹</button><h3 class="cal-month">${esc(monthName(months[0]))} to ${esc(monthName(months[11]))}</h3><button type="button" class="cal-step" data-year="12" aria-label="A year later">›</button></div>`;
  const undated = Object.entries(D.undated).filter(([s]) => (!f.states.length || f.states.includes(s)));
  const note = undated.length ? `<p class="small">Hunts with no full season dates printed are not counted here or in the calendar: ${undated.map(([s, n]) => `${esc(D.states[s].name)} ${num(n)}`).join(', ')} (all species). An empty month means no dated season. The next season’s dates may not be out yet.</p>` : '<p class="small">An empty month means no dated season. The next season’s dates may not be out yet.</p>';
  if (!live.length) return `${head}<div class="cal-empty"><p>No dated season for ${esc(what)} in these 12 months is in the agency records for this pick.</p></div>${note}`;
  const max = Math.max(...live.flatMap((x) => x.c));
  live.sort((a, b) => D.states[a.s].name.localeCompare(D.states[b.s].name) || a.g.localeCompare(b.g) || a.k.localeCompare(b.k));
  return `${head}<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(cap(what))} hunts open by month"><table class="cal-heat"><thead><tr><th scope="col">State</th>${months.map((m, i) => `<th scope="col" abbr="${esc(monthName(m))}"${m === HERE.slice(0, 7) ? ' class="is-now"' : ''}>${esc(monthName(m).slice(0, 3))}${!i || m.endsWith('-01') ? `<span>${m.slice(0, 4)}</span>` : ''}</th>`).join('')}</tr></thead><tbody>${live.map((x) => `<tr><th scope="row">${esc(D.states[x.s].name)}${fam ? ` ${esc(x.g)}` : ''}<span>${esc(cap(KIND_WORDS[x.k]))}</span></th>${x.c.map((n, i) => (n ? `<td class="h${Math.min(4, Math.ceil((n / max) * 4))}"><a href="${esc(finderHref({ s: x.s, g: x.g, k: x.k, r: f.res, ym: months[i] }))}" aria-label="${esc(`${D.states[x.s].name}, ${x.g}, ${KIND_WORDS[x.k]}, ${monthName(months[i])}: ${plural(n, 'hunt')}`)}">${num(n)}</a></td>` : '<td></td>')).join('')}</tr>`).join('')}</tbody></table></div><p class="small">Youth-only hunts are counted. Tap a number for a list of exactly those hunts.</p>${note}`;
}

function emptyHTML(all, lead = '') {
  const f = filters();
  if (S.mine && mine && !mine.m.any) return `<div class="cal-empty"><h3>My calendar is empty</h3><p>Choose your states and species in the <a href="/plan/">Application Planner</a>, or save hunts in the <a href="/hunts/">Hunt Explorer</a>. Their dates show up here.</p></div>`;
  const ahead = all.map((e) => e.d).filter((d) => d >= HERE && monthOf(d) !== S.month).sort();
  const jump = S.view === 'month' && ahead.length ? ` <button type="button" class="cal-link" data-goto="${monthOf(ahead[0])}">Go to the next date, ${esc(shortDate(ahead[0]))}</button>` : '';
  if (all.length) return `<div class="cal-empty"><p>${esc(lead)}${jump}</p></div>`;
  const why = S.mine ? 'no-match' : emptyReason(D.events, f, todayOf);
  const where = f.states.length ? f.states.map((s) => D.states[s].name).join(', ') : 'any state';
  const kinds = f.types.length ? f.types.map((t) => typeLabel(t).toLowerCase()).join(', ') : 'dates';
  const words = {
    'none-held': `HuntPlan holds no agency record of ${kinds} for ${where}. There may still be a deadline, so ask the agency. <a href="#states">See what each state publishes.</a>`,
    'past-only': 'Every date the agency has published for this is over. The next ones are <a href="#not-released">not released yet</a>.',
    'no-match': 'No published date fits these filters. Take one off to see more.',
  }[why];
  return `<div class="cal-empty"><p>${why === 'none-held' ? words.replace(kinds, esc(kinds)).replace(where, esc(where)) : words}</p></div>`;
}

function laterView() {
  const f = filters();
  const rows = unreleased(D.draws, D.events, todayOf).filter((r) => (!f.states.length || f.states.includes(r.s)) && (!f.res || r.r === 'both' || r.r === f.res)
    && (!f.species || matches({ s: r.s, sp: r.sp, r: 'both', t: '', d: '' }, { species: f.species })) && (!S.mine || (mine && isMine({ s: r.s, sp: r.sp, r: r.r }, mine.m))));
  const or = D.yearless.filter((x) => (!f.states.length || f.states.includes(x.s)) && (!S.mine || (mine && x.s in mine.m.states)));
  if (!rows.length && !or.length) { $('cal-later').innerHTML = '<p class="cal-none">Nothing is waiting for a date with these filters.</p>'; return; }
  const by = new Map();
  for (const x of or) by.set(x.s, [`<li><strong>${esc(x.n)}</strong><span>Printed without a year, so it is not in the calendar: <q>${esc(x.text)}</q>${x.src ? ` <a href="${esc(D.sources[x.src[0]].url)}" rel="noopener">Check it here</a>` : ''}</span></li>`]
    .concat(by.get(x.s) || []));
  for (const r of rows) by.set(r.s, [...(by.get(r.s) || []), `<li><strong><a href="/${r.s}/draws/#${esc(r.a)}">${esc(r.n)}</a></strong><span>${r.y ? `${esc(r.y)} ` : 'Next '}${esc(r.what.toLowerCase())}: <b>not released yet</b>.${r.says ? ` The record says: <q data-verbatim>${esc(r.says)}</q>` : ''}${r.last ? ` Last deadline: ${esc(shortDate(r.last))}.` : ''}</span></li>`]);
  const names = [...by].sort((a, b) => D.states[a[0]].name.localeCompare(D.states[b[0]].name));
  $('cal-later').innerHTML = names.map(([s, li]) => `<details class="cal-later"${names.length === 1 ? ' open' : ''}><summary>${esc(D.states[s].name)} <span class="small">(${num(li.length)})</span></summary><ul>${li.join('')}</ul></details>`).join('');
}

/* ----------------------------------------------------------- my calendar -- */

async function loadMine() {
  let profile = readLocal('hp_western_profile');
  const settings = readLocal('hp_western_settings') || {};
  const ids = [];
  let note = '';
  const me = maybeSignedIn() ? await getMe() : null;
  if (me) {
    const [p, h] = await Promise.all([api('/api/profile'), api('/api/saved-hunts')]);
    if (p.ok && p.data && p.data.western) profile = p.data.western;
    if (h.ok) ids.push(...listFrom(h.data, 'savedHunts').map((x) => x.huntId));
    else note = 'The hunts saved in your account could not be read. Try again later.';
  }
  // The hunts saved in this browser are part of the calendar too, signed in or not; each hunt once.
  const doc = localParty();
  const person = activeHunter(profile);
  const saved = await savedHunts([...new Set([...ids, ...localSaved()])].filter((id) => isFor(doc.hunts[id], person && person.id)));
  const abbr = Object.fromEntries(Object.entries(D.states).map(([s, x]) => [x.abbr, s]));
  const m = mineOf(profile, (Array.isArray(settings.states) ? settings.states : []).filter((s) => D.states[s]), abbr, saved);
  mine = { m, saved, note, me, events: saved.flatMap(savedEvents) };
}
/** The season dates and draws of saved hunts, read from the site's own public hunt lists. */
async function savedHunts(ids) {
  const { parseWesternSavedId, speciesGroup } = await import('./finder-core.js');
  const by = new Map();
  for (const id of ids) {
    const w = parseWesternSavedId(id);
    const m = w ? null : /^(oregon|idaho)-(20\d\d)-(.+)$/.exec(id);
    // The id holds the year it was saved in; the list on the site is the newest one, and the hunt is found by its number.
    const now = m && ((D.states[m[1]] || {}).year || m[2]);
    const url = w && D.states[w.state] ? `/data/w/${w.state}/index.json` : m ? `/data/${m[1]}/${now}.json` : null;
    if (url) by.set(url, [...(by.get(url) || []), { id: m ? `${m[1]}-${now}-${m[3]}` : id, slug: w ? w.state : m[1], code: w && w.code, from: m && String(now) !== m[2] ? m[2] : null }]);
  }
  const out = await Promise.all([...by].map(async ([url, want]) => {
    const r = await api(url);
    if (!r.ok) return [];
    return want.flatMap((x) => {
      const h = r.data.hunts.find((y) => (x.code ? y.code === x.code : y.id === x.id));
      if (!h) return [];
      const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
      const det = h.details || {};
      const listed = det.season_windows || det.seasonWindows;
      const seasons = x.code ? h.season : Array.isArray(listed) && listed.length ? listed.map((w) => ({ open: w.start, close: w.end })) : x.slug === 'oregon' ? oregonRanges(det.seasonDatesText, h.year).map((y) => ({ open: iso(y.start), close: iso(y.end) })) : det.seasonDates && det.seasonDates.length ? det.seasonDates : [{ open: h.seasonStart, close: h.seasonEnd }];
      return [{ s: x.slug, id: `${x.slug}-${x.code || h.huntCode}`, n: `${x.code ? h.hunt_id || h.code : h.huntCode}: ${h.name}${x.from ? ` (saved from the ${x.from} list, so check it is still the hunt you want)` : ''}`, g: speciesGroup(h.species), year: h.year, st: x.slug === 'oregon' ? 'yearly' : 'confirmed', draws: h.draws || [], seasons: (seasons || []).map((y) => [y.open, y.close]), href: x.code ? `/${x.slug}/hunts/${encodeURIComponent(x.code)}/` : `/hunts/?hunt=${encodeURIComponent(x.id)}` }];
    });
  }));
  return out.flat();
}
function mineBox() {
  const box = $('cal-mybox');
  if (!S.mine || !mine) { box.innerHTML = S.mine ? '<p class="cal-none">Reading your states and hunts…</p>' : ''; return; }
  const st = Object.entries(mine.m.states).map(([s, r]) => `${D.states[s].name}${r ? ` (${r === 'R' ? 'resident' : 'nonresident'})` : ''}`);
  const undated = mine.saved.filter((h) => !h.seasons.some(([a, b]) => a && b)).length;
  box.innerHTML = `<div class="callout cal-mybox"><p><strong>My calendar</strong> shows ${st.length ? `${esc(st.join(', '))}, ${mine.m.species.length ? esc(mine.m.species.join(', ')) : 'every species'}` : 'no states yet'}${mine.saved.length ? `, and the dates of ${plural(mine.saved.length, 'saved hunt')}` : ''}. <a href="/plan/">Change states and species</a></p>${undated ? `<p class="small">${plural(undated, 'saved hunt has', 'saved hunts have')} no full season dates printed.</p>` : ''}${mine.me ? (mine.note ? `<p class="small">${esc(mine.note)}</p>` : '') : `<p class="small">${mine.saved.length ? 'Your saved hunts are in this browser only.' : 'Save a hunt on its page to see its dates here.'} <a href="/account/?next=/calendar/%3Fmine%3D1">Sign in</a> to ${mine.saved.length ? 'keep them on every device' : 'add the hunts in your account'}.</p>`}</div>`;
}

/* --------------------------------------------------------------- drawing -- */

const exported = () => pick(S.past);
function draw() {
  groups.clear();
  labels();
  for (const b of document.querySelectorAll('.cal-views [data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === S.view));
  $('cal-mine').setAttribute('aria-pressed', String(S.mine));
  $('cal-past').checked = S.past;
  $('cal-past-l').hidden = S.view !== 'list';
  view.innerHTML = S.view === 'seasons' ? seasonsView() : S.view === 'list' ? listView() : monthView();
  const list = exported();
  const ahead = list.filter((e) => e.d >= todayOf(e.s)).length;
  $('cal-count').textContent = `${plural(ahead, 'date')} still ahead${S.mine ? ' in My calendar' : ''}. Today is ${shortDate(HERE)}.`;
  $('cal-export').hidden = !list.length;
  $('cal-export-w').textContent = `${plural(list.length, 'date')} from ${S.mine ? 'My calendar' : 'the filters above'}, ${S.past ? 'past ones too' : 'from today on'}. ${list.length > 150 ? 'That is a lot for one calendar. Pick a state or species first.' : ''}`;
  $('cal-download').textContent = `Download ${plural(list.length, 'date')} (.ics)`;
  mineBox();
  laterView();
  writeUrl();
}

function download(events, name, file) {
  const text = icsCalendar(events, D, { days: Number($('cal-remind').value) || 0, name });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  a.download = `${file}.ics`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

async function setMine(on) {
  S.mine = on;
  draw();
  if (on && !mine) { await loadMine(); draw(); }
}

function listen() {
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', () => { S.more = 1; draw(); });
  for (const p of form.querySelectorAll('.cal-pick')) p.addEventListener('keydown', (e) => { if (e.key === 'Escape' && p.open) { p.open = false; p.querySelector('summary').focus(); } });
  phone.addEventListener('change', draw);
  $('cal-past').addEventListener('change', (e) => { S.past = e.target.checked; S.more = 1; draw(); });
  $('cal-mine').addEventListener('click', () => setMine(!S.mine));
  $('cal-download').addEventListener('click', () => download(exported(), S.mine ? 'HuntPlan: My calendar' : 'HuntPlan calendar', S.mine ? 'huntplan-my-calendar' : 'huntplan-calendar'));
  // A line's details are written when it is opened: the list can hold a thousand of them.
  view.addEventListener('toggle', (e) => { const t = e.target; if (t.matches('.cal-g') && t.open && !t.querySelector('.cal-ev')) t.insertAdjacentHTML('beforeend', bodyHTML(groups.get(t.dataset.key))); }, true);
  document.addEventListener('click', (e) => {
    for (const p of form.querySelectorAll('.cal-pick[open]')) if (!p.contains(e.target)) p.open = false;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.clear) { for (const x of form.querySelectorAll(`[name=${b.dataset.clear}]`)) x.checked = false; draw(); }
    else if (b.dataset.view) { S.view = b.dataset.view; S.more = 1; draw(); }
    else if (b.dataset.step) { S.month = b.dataset.step === '0' ? HERE.slice(0, 7) : addMonths(S.month, Number(b.dataset.step)); S.day = ''; draw(); (view.querySelector(`[data-step="${b.dataset.step}"]`) || $('cal-month')).focus(); }
    else if (b.id === 'cal-early') { S.early = true; draw(); (view.querySelector('.cal-day summary') || $('cal-month')).focus(); }
    else if (b.dataset.year) { S.year = addMonths(S.year, Number(b.dataset.year)); draw(); view.querySelector(`[data-year="${b.dataset.year}"]`).focus(); }
    else if (b.dataset.goto) { S.month = b.dataset.goto; S.day = ''; draw(); $('cal-month').focus(); }
    else if (b.dataset.day) {
      S.day = b.dataset.day;
      for (const x of view.querySelectorAll('[data-day]')) x.setAttribute('aria-pressed', String(x === b));
      const gs = byDay(pick(true).filter((x) => x.d === S.day))[0];
      $('cal-dayp').innerHTML = dayBlock(gs);
      const h = $('cal-dayp').querySelector('.cal-dh');
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
      h.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    } else if (b.id === 'cal-more') { const n = view.querySelectorAll('.cal-day').length; S.more++; draw(); view.querySelectorAll('.cal-day')[n]?.querySelector('summary')?.focus(); }
    else if (b.dataset.one) {
      const ev = [...(mine ? mine.events : []), ...D.events].find((x) => x.u === b.dataset.one);
      if (ev) download([ev], `HuntPlan: ${ev.n}`, `huntplan-${ev.u}`.slice(0, 80));
    }
  });
}

(async () => {
  readUrl();
  const r = await api($('cal').dataset.src);
  if (!r.ok) {
    $('cal-count').textContent = '';
    view.innerHTML = '<div class="cal-empty"><h3>The dates could not be loaded</h3><p>Check your connection and reload the page. The draw dates are also on <a href="/deadlines/">Draw deadlines</a>.</p></div>';
    $('cal-later').innerHTML = '';
    return;
  }
  D = r.data;
  listen();
  draw();
  if (S.mine) setMine(true);
})();
