// Sort and filter for the static hunt lists (src/charts-huntlists.mjs). The list is complete without this file; it adds
// sort buttons to the column heads, runs the filter bar, and draws each hunt's season under its dates.
//
// One sort and one filter run over every table on the page. A hunt with no published figure for the column is always
// last, in both directions, and is never read as zero. Season order runs July to June (day 0 = July 1).

/** First and last hunting-year day of each month, July first. */
const M_END = [30, 61, 91, 122, 152, 183, 214, 242, 273, 303, 334, 364];
const hits = (a, b, i) => a <= M_END[i] && b >= (i ? M_END[i - 1] + 1 : 0);
/** True when a season [from, to] (to < from runs over July 1) has a day in month i (0 = July). */
export const monthSpan = ([a, b], i) => (b >= a ? hits(a, b, i) : hits(a, 364, i) || hits(0, b, i));

/** "63-91,100-110~" → { spans: [[63, 91], [100, 110]], partial: true } */
export function parseSpans(s) {
  if (!s) return { spans: [], partial: false };
  const partial = s.endsWith('~');
  return { spans: (partial ? s.slice(0, -1) : s).split(',').map((x) => x.split('-').map(Number)), partial };
}
/** Season sort key: the first opening day, then its closing day. null without a calendar date. */
export function seasonKey(spans) {
  const keys = spans.map(([a, b]) => a * 1000 + (b < a ? b + 365 : b));
  return keys.length ? Math.min(...keys) : null;
}
/** Tag sort key from the cell: data-t ("u" = unlimited, above every number), else the printed whole number, else null. */
export function tagKey(data, text) {
  if (data === 'u') return Infinity;
  const t = data || String(text).trim();
  return /^\d[\d,]*$/.test(t) ? Number(t.replace(/,/g, '')) : null;
}
/** Comparison for two sort keys; null is last whichever way the list runs, ties keep the agency order (i). */
export function compareRows(a, b, dir) {
  const x = a.key;
  const y = b.key;
  if (x === null || y === null) return (x === null) - (y === null) || a.i - b.i;
  const d = typeof x === 'string' ? x.localeCompare(y, 'en', { numeric: true }) : x === y ? 0 : x < y ? -1 : 1;
  return d * dir || a.i - b.i;
}
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const unitKey = (u) => u.toLowerCase().replace(/^(?:gmu|unit|hd|zone|area)s?\s+/, '').replace(/^0+(?=\d)/, '');
/**
 * Every word of the search is somewhere in the row; a hunt number matches with or without its dashes. "unit 61",
 * "gmu 061" and "61" also find the hunts of that unit (`units`: the row's data-u).
 */
export function matchesText(hay, id, query, units = '') {
  const q = query.trim().toLowerCase().replace(/\b(?:units?|gmus?|hd|zones?|areas?)\s+(?=[a-z]?\d)/g, 'unit:');
  if (!q) return true;
  const mine = new Set(units.split('|').filter(Boolean).map(unitKey));
  return q.split(/\s+/).every((w) => (w.startsWith('unit:') ? mine.has(unitKey(w.slice(5))) || (!mine.size && hay.includes(w.slice(5))) : hay.includes(w) || mine.has(unitKey(w)))) || (squash(q).length > 1 && id.includes(squash(q)));
}
/** "0:63-91,1:100-110" → [[0, [63, 91]], [1, [100, 110]]]: the seasons of a hunt by weapon. */
export const parseWeaponSpans = (s) => (s ? s.split(',').map((x) => { const [w, span] = x.split(':'); return [w, span.split('-').map(Number)]; }) : null);

const TRACK = '#e9e1d0';
const HOT = '#c07a24';
const pct = (n) => `${Math.round(n / 0.365) / 10}%`;
/** The season drawn as one CSS gradient over a July-to-June line. */
export function stripGradient(spans) {
  const parts = spans.flatMap(([a, b]) => (b >= a ? [[a, b]] : [[0, b], [a, 364]])).sort((x, y) => x[0] - y[0]);
  let at = 0;
  let out = '';
  for (const [a, b] of parts) {
    const from = Math.max(a, at);
    // A short season still gets four days of width, so it can be seen.
    const to = Math.min(365, Math.max(b + 1, from + 4));
    if (b + 1 <= at) continue;
    out += `${TRACK} ${pct(at)} ${pct(from)},${HOT} ${pct(from)} ${pct(to)},`;
    at = to;
  }
  return `linear-gradient(90deg,${out}${TRACK} ${pct(at)} 100%)`;
}

const NONE = 'Not published';
const FIRST_DIR = { t: -1 };
const NO_KEY = { s: 'with no plain calendar dates', t: 'with no published tag number', w: 'with no weapon published' };
const hunts = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'hunt' : 'hunts'}`;

function start(form) {
  const $ = (id) => document.getElementById(`hl-${id}`);
  const status = $('status');
  const clear = form.querySelector('.hl-clear');
  const tables = [...document.querySelectorAll('table.hl')].map((el) => {
    const heads = [...el.tHead.rows[0].cells];
    const at = Object.fromEntries(heads.map((th, i) => [th.dataset.k, i]));
    const box = el.parentElement;
    const title = document.getElementById(box.dataset.for);
    return { el, heads, at, box, title, count: title && title.querySelector('.count'), body: el.tBodies[0], rows: null };
  });

  // Sort buttons in the column heads.
  for (const t of tables)
    for (const th of t.heads) {
      if (!'hnwst'.includes(th.dataset.k)) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.append(...th.childNodes);
      th.append(b);
    }
  document.addEventListener('click', (e) => {
    const th = e.target instanceof Element && e.target.closest('table.hl thead button') && e.target.closest('th');
    if (!th) return;
    const k = th.dataset.k;
    const [on, dir] = sortNow();
    $('o').value = k + (on === k ? -dir : FIRST_DIR[k] || 1);
    update();
  });

  // Season lines, a screenful at a time so a long list stays quick to open.
  const io = new IntersectionObserver((list) => {
    for (const x of list) {
      if (!x.isIntersecting) continue;
      io.unobserve(x.target);
      const { spans, partial } = parseSpans(x.target.dataset.s);
      if (!partial) x.target.style.backgroundImage = stripGradient(spans);
    }
  }, { rootMargin: '600px' });

  const species = [...document.querySelectorAll('.hl-species')];
  const split = document.querySelector('table.hl td[data-t]:not([data-t="u"])');

  // Rows are read once, on first use.
  const read = () => {
    let i = 0;
    for (const t of tables)
      t.rows ||= [...t.body.rows].map((tr) => {
        const text = (k) => tr.cells[t.at[k]].textContent;
        const { spans } = parseSpans(tr.cells[t.at.s].dataset.s);
        const w = text('w');
        return {
          tr, i: i++, spans, w, hide: false,
          sw: parseWeaponSpans(tr.cells[t.at.s].dataset.sw), units: tr.cells[t.at.n].dataset.u || '',
          // Dates and tag counts are not searched: "61" is a unit, not a number of tags.
          hay: ['h', 'n', 'w'].map(text).join(' ').toLowerCase(),
          id: squash(text('h')),
          keys: { h: i, n: text('n'), s: seasonKey(spans), t: tagKey(tr.cells[t.at.t].dataset.t, text('t')), w: w === NONE ? null : w },
        };
      });
  };
  const sortNow = () => [$('o').value[0], Number($('o').value.slice(1))];

  let sorted = 'h1';
  function update() {
    read();
    const [k, dir] = sortNow();
    const resort = sorted !== $('o').value;
    sorted = $('o').value;
    const opt = $('w').selectedOptions[0];
    const weapons = opt && opt.dataset.w ? new Set(opt.dataset.w.split('|')) : null;
    const wclass = opt && opt.dataset.c;
    const month = Number($('m').value) - 1;
    const q = $('q').value;
    let total = 0, shown = 0, undated = 0, noKey = 0;
    for (const t of tables) {
      let n = 0;
      for (const r of t.rows) {
        const mine = weapons && wclass && r.sw ? r.sw.filter(([w]) => w === wclass).map((x) => x[1]) : null;
        const base = matchesText(r.hay, r.id, q, r.units) && (!weapons || weapons.has(r.w) || (mine && mine.length > 0));
        const ok = base && (month < 0 || (mine || r.spans).some((s) => monthSpan(s, month)));
        if (base && !ok && !r.spans.length) undated++;
        if (r.hide === ok) r.tr.hidden = r.hide = !ok;
        if (!ok) continue;
        n++;
        if (r.keys[k] === null) noKey++;
      }
      total += t.rows.length;
      shown += n;
      if (resort) {
        const list = t.rows.map((r) => ({ key: r.keys[k], i: r.i, tr: r.tr })).sort((a, b) => compareRows(a, b, dir));
        t.body.append(...list.map((x) => x.tr));
      }
      for (const th of t.heads) if (th.dataset.k === k) th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending'); else th.removeAttribute('aria-sort');
      t.box.hidden = !n;
      if (t.title) t.title.classList.toggle('hl-off', !n);
      if (t.count) t.count.textContent = n === t.rows.length ? hunts(n) : `${n.toLocaleString('en-US')} of ${hunts(t.rows.length)}`;
    }
    for (const s of species) s.hidden = !s.querySelector('.hl-box:not([hidden])');
    const all = shown === total;
    clear.hidden = all && sorted === 'h1' && !q && !weapons && month < 0;
    const say = [all ? `${hunts(total)}.` : shown ? `Showing ${shown.toLocaleString('en-US')} of ${hunts(total)}.` : 'No hunts match. Try fewer words or another month.'];
    if (undated) say.push(`${hunts(undated)} with no plain calendar dates ${undated === 1 ? 'is' : 'are'} left out.`);
    if (noKey) say.push(`${hunts(noKey)} ${NO_KEY[k]} ${noKey === 1 ? 'is' : 'are'} at the end.`);
    if (k === 't' && split && shown) say.push('Where the agency prints separate numbers, the hunt sorts by the largest one.');
    status.textContent = say.join(' ');
  }

  let timer = 0;
  form.addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(update, e.target.id === 'hl-q' ? 120 : 0);
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); update(); });
  form.addEventListener('reset', () => setTimeout(() => { update(); $('q').focus(); }));

  for (const t of tables) for (const th of t.heads) if (th.dataset.k === 'h') th.setAttribute('aria-sort', 'ascending');
  for (const td of document.querySelectorAll('table.hl td[data-s]')) io.observe(td);
  // A species link to a section the filters hide shows the whole list again.
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element && e.target.closest('.hl-index a[href^="#"]');
    const to = a && document.getElementById(a.hash.slice(1));
    if (!to || !(to.closest('.hl-species[hidden]') || to.classList.contains('hl-off'))) return;
    $('q').value = $('w').value = $('m').value = '';
    update();
  });
  // The browser puts typed filters back after Back or a reload, some only once the page has loaded.
  const restore = () => { if ($('q').value || $('w').value || $('m').value || $('o').value !== sorted) update(); };
  restore();
  addEventListener('pageshow', restore);
}

if (typeof document !== 'undefined') {
  const form = document.getElementById('hl-tools');
  if (form) start(form);
}
