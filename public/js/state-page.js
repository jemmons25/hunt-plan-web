// State pages (/<slug>/). The dates are in the HTML exactly as the agency publishes them; "today" is the agency's own
// day (deadlines-core.js), so the static page never carries a date of its own. This file greys out the published dates already past, marks
// the next one, folds the long table and fills the next-deadline tile from it. Without JS every date is listed.
// It also plays the featured unit tour in place (without JS the poster links to the unit's page).
import { todayIn } from './deadlines-core.js';

const SHOW = 8; // coming dates shown before "Show all"
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const table = document.getElementById('sp-deadlines');
if (table) {
  const today = todayIn(location.pathname.split('/')[1], new Date());
  const rows = [...table.querySelectorAll('tr.dl-row[data-date]')];
  const past = rows.filter((r) => r.dataset.date < today);
  const coming = rows.filter((r) => r.dataset.date >= today);
  for (const r of past) r.classList.add('dl-past');
  const button = (list, text, place) => {
    if (!list.length) return;
    for (const r of list) r.hidden = true;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm btn-ghost btn-ghost-dark sp-show';
    btn.textContent = text;
    btn.setAttribute('aria-controls', 'sp-deadlines');
    btn.addEventListener('click', () => {
      for (const r of list) r.hidden = false;
      const link = list[0].querySelector('a');
      if (link) link.focus();
      btn.remove();
    });
    table.parentNode[place](btn);
  };
  if (coming.length) {
    coming[0].classList.add('dl-next');
    button(past, `Show ${count(past.length, 'past date')}`, 'before');
    button(coming.slice(SHOW), `Show ${count(coming.length - SHOW, 'later date')}`, 'after');
  } else document.getElementById('sp-deadlines-note')?.append(' All of these dates have passed. The next ones are not published yet.');

  const tile = document.getElementById('sp-next');
  if (tile) {
    const set = (cls, text) => { tile.querySelector(cls).textContent = text; };
    const next = coming.find((r) => 'apply' in r.dataset);
    if (next) {
      const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
      const left = day(next.dataset.date) - day(today);
      const same = coming.filter((r) => 'apply' in r.dataset && r.dataset.date === next.dataset.date).length - 1;
      const link = next.querySelector('td a');
      const time = next.querySelector('.dl-when .small');
      const when = left === 0 ? 'Today' : left === 1 ? 'Tomorrow' : `In ${left} days`;
      set('.sp-next-date', next.querySelector('time').textContent);
      set('.sp-next-text', `${when}${time && time.textContent.length <= 40 ? `, ${time.textContent}` : ''}: ${link.textContent}${same ? `, and ${count(same, 'more deadline')} the same day` : ''}`);
    } else {
      set('.sp-next-date', 'Not published yet');
      set('.sp-next-text', coming.length ? 'The dates out now are for sales, raffles or opening days.' : 'Every date in this data has passed.');
    }
  }
}

const tour = document.getElementById('sp-tour');
if (tour) {
  tour.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab still gets the unit's page
    e.preventDefault();
    const box = document.createElement('div');
    box.className = 'sp-poster';
    const v = document.createElement('video');
    v.controls = true;
    v.playsInline = true;
    v.src = tour.dataset.src;
    v.setAttribute('aria-label', tour.dataset.title);
    box.append(v);
    tour.replaceWith(box);
    v.focus();
    v.play().catch(() => {}); // the controls stay if the browser won't start it
  });
}
