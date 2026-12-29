// /deadlines/ and /<state>/draws/: days left, what is open, the window timeline and the filters. The static page holds
// every published date; this adds what depends on today. "Today" is the agency's own local day (deadlines-core.js).
import { VIEWS, cards, daysBetween, inText, leftText, matches, monthColumns, pick, shortDate, timeline, todayIn } from './deadlines-core.js';

const $ = (id) => document.getElementById(id);
const NOW = new Date();
const days = new Map();
const todayOf = (slug) => days.get(slug) || days.set(slug, todayIn(slug, NOW)).get(slug);
const pad = (n) => String(n).padStart(2, '0');
const here = `${NOW.getFullYear()}-${pad(NOW.getMonth() + 1)}-${pad(NOW.getDate())}`;
const KEYS = ['state', 'species', 'res', 'type'];
const num = (n) => n.toLocaleString('en-US');

const form = $('dl-filters');
const filters = () => (form ? Object.fromEntries(KEYS.map((k) => [k, form.elements[k].value])) : {});
if (form) {
  const params = new URLSearchParams(location.search);
  for (const k of KEYS) {
    const v = params.get(k);
    const el = form.elements[k];
    if (v && [...el.options].some((o) => o.value === v)) el.value = v;
  }
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', () => {
    const q = new URLSearchParams(Object.entries(filters()).filter(([, v]) => v));
    history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}${location.hash}`);
    drawTop();
    drawList();
  });
}

/* ------------------------------------------------ cards and timeline -- */

const glance = $('dl-glance');
const wins = glance ? JSON.parse(glance.dataset.w) : [];
const base = glance ? glance.dataset.base : '';
let view = 'closing';

function drawCards(list) {
  for (const b of glance.querySelectorAll('[data-view]')) {
    b.setAttribute('aria-pressed', String(b.dataset.view === view));
    b.querySelector('.dl-n').textContent = num(pick(b.dataset.view, list, todayOf, NOW).length);
  }
  $('dl-cards').innerHTML = cards(view, pick(view, list, todayOf, NOW), { todayOf, base });
}
function drawTop() {
  if (!glance) return;
  const list = wins.filter((w) => matches(w, filters()));
  drawCards(list);
  const t = timeline(list, { from: here, todayOf, base });
  $('dl-tl').innerHTML = t.html;
  $('dl-timeline').classList.toggle('is-all', t.rows <= 14 || $('dl-tl-all').getAttribute('aria-expanded') === 'true');
  $('dl-tl-all').querySelector('span').textContent = num(t.rows);
}
if (glance) {
  glance.classList.add('is-live');
  $('dl-asof').textContent = `Days left are counted from today, ${shortDate(here)}, on each agency’s own calendar.`;
  glance.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.view) {
      view = b.dataset.view;
      drawCards(wins.filter((w) => matches(w, filters())));
    } else if (b.id === 'dl-tl-all') {
      b.setAttribute('aria-expanded', 'true');
      $('dl-timeline').classList.add('is-all');
      // The button goes away, so focus moves to the first window it showed.
      $('dl-tl').querySelector('li.dl-tl-more a')?.focus();
    }
  });
  drawTop();
}
// A drawing that has closed has nothing left to apply for.
for (const p of document.querySelectorAll('.dl-apply')) if (p.dataset.close < here) p.hidden = true;

/* ----------------------------------------------------------- the list -- */

let rows = [];
let showEarlier = false;
let showAll = false; // the list starts with the next FIRST lines; #dl-rest shows the others
const FIRST = 25;
const table = () => $('dl-dated');

function setUpList() {
  const t = table();
  if (!t) return;
  document.body.classList.add('dl-js');
  rows = [...document.querySelectorAll('#dl-dated tr.dl-row, #dl-undated tr.dl-row')].map((el) => {
    const { state, date, last, open, close } = el.dataset;
    const today = todayOf(state);
    const r = { el, w: { s: state, sp: el.dataset.species.split('|'), rc: el.dataset.res }, type: el.dataset.type, date, close, past: !!date && last < today };
    let note = '';
    if (close && close >= today) note = leftText(daysBetween(today, close));
    else if (close) note = 'Closed';
    else if (open && open > today) note = inText(daysBetween(today, open));
    else if (open) note = 'No closing date printed';
    if (note) {
      const s = document.createElement('span');
      s.className = `dl-left${close >= today && daysBetween(today, close) <= 7 ? ' is-soon' : ''}`;
      s.textContent = note;
      el.querySelector('.dl-when').append(s);
    }
    el.classList.toggle('dl-past', r.past);
    // A line shows its dates (on a phone, its date and name); this opens the agency's words, fees and sources.
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dl-more';
    b.setAttribute('aria-expanded', 'false');
    b.textContent = 'All dates, fees and sources';
    el.cells[2].append(b);
    return r;
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.dl-more');
    if (b) b.setAttribute('aria-expanded', String(b.closest('tr').classList.toggle('is-open')));
  });
  $('dl-earlier').addEventListener('click', () => {
    showEarlier = !showEarlier;
    drawList();
  });
  // Today's line sits above the first line that is still ahead.
  const next = rows.find((r) => r.date && r.date >= todayOf(r.w.s));
  const tr = document.createElement('tr');
  tr.className = 'dl-today';
  tr.id = 'today';
  const td = document.createElement('td');
  td.colSpan = 9;
  td.textContent = `Today, ${shortDate(here)}${next ? '' : '. No later dates published yet'}`;
  tr.append(td);
  if (next) {
    const head = next.el.previousElementSibling;
    const at = head && head.classList.contains('dl-month') && head.dataset.month > here.slice(0, 7) ? head : next.el;
    at.before(tr);
  } else t.tBodies[0].append(tr);
  $('dl-rest').addEventListener('click', () => {
    const first = rows.find((r) => r.date && !r.past && r.el.hidden && matches(r.w, { ...filters(), type: '' }) && (!filters().type || r.type === filters().type));
    showAll = true;
    drawList();
    first?.el.querySelector('.dl-more')?.focus({ preventScroll: true }); // the button goes away
  });
  // A month's link from the chart opens the whole list, so its lines are there to land on.
  const toHash = () => {
    if (!/^#(m-|dated|undated|today)/.test(location.hash)) return;
    if (location.hash.startsWith('#m-') && !showAll) { showAll = true; drawList(); }
    $(location.hash.slice(1))?.scrollIntoView();
  };
  drawList();
  toHash();
  addEventListener('hashchange', toHash);
}

function drawList() {
  if (!rows.length) return;
  const f = filters();
  let shown = 0;
  let rest = 0;
  let folded = 0;
  let later = 0;
  const closes = [];
  for (const r of rows) {
    const ok = matches(r.w, { ...f, type: '' }) && (!f.type || r.type === f.type);
    r.el.hidden = !ok || (r.past && !showEarlier);
    if (!ok) continue;
    if (r.type !== 'sale' && r.close >= todayOf(r.w.s)) closes.push(r.close);
    if (!r.date) later++;
    else if (r.past) folded++;
    else if (++shown > FIRST && !showAll) { r.el.hidden = true; rest++; }
  }
  // A month heading with no line left under it goes too.
  for (const m of document.querySelectorAll('#dl-dated tr.dl-month')) {
    let n = m.nextElementSibling;
    while (n && !n.classList.contains('dl-month') && (n.hidden || !n.classList.contains('dl-row'))) n = n.nextElementSibling;
    m.hidden = !n || n.classList.contains('dl-month');
  }
  $('dl-count').textContent = `${num(shown)} ${shown === 1 ? 'line has' : 'lines have'} a date still ahead.`;
  $('dl-later-n').textContent = num(later);
  // Nothing dated fits these choices: the lines without a date are the answer, so they open.
  if (!shown && later) $('dl-later').open = true;
  const b = $('dl-earlier');
  b.hidden = !folded;
  b.setAttribute('aria-expanded', String(showEarlier));
  b.textContent = `${showEarlier ? 'Hide' : 'Show'} ${num(folded)} with only earlier dates`;
  const more = $('dl-rest');
  more.hidden = !rest;
  more.textContent = `Show ${num(rest)} later ${rest === 1 ? 'line' : 'lines'}`;
  const months = $('dl-months');
  if (months) {
    const html = monthColumns(closes, here) || '<p class="dl-empty">No application deadline in the next 12 months is published for this yet.</p>';
    const old = months.querySelector('.ch-cols, .dl-empty');
    if (old) old.outerHTML = html;
  }
}

if (table()) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setUpList);
  else setUpList();
}
