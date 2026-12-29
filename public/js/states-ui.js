// /states/ and /draw-systems/: the state picker map, the split-bar filters and the draw-number slider.
// Everything it shows is already in the page (data attributes written by src/state-pages.mjs and
// src/charts-states.mjs); without JS the page shows every state and every drawing.

/** Draw numbers an application holds at a point total, by the agency's printed formula. Shared with the build. */
export const drawNumbers = (f, points) => (f.square ? (points + f.add) ** 2 : (points + f.add) * f.per) + f.plus;

/** The first { date, species } on or after `today` in a sorted list, or null. */
export const nextDate = (list, today) => list.find((d) => d.date >= today) || null;

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDate = (iso) => `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
export const longDate = (iso) => `${shortDate(iso)}, ${iso.slice(0, 4)}`;
/** A card's deadline: "Jan 25, 2027 (wild turkey)". */
export const deadlineText = (d) => (d ? `${longDate(d.date)}${d.species ? ` (${d.species})` : ''}` : 'Not published yet');
/** "2027-01-25|wild turkey;2027-02-15|elk" from a data-dates attribute. */
export const readDates = (text) => (text || '').split(';').filter(Boolean).map((x) => ({ date: x.split('|')[0], species: x.split('|')[1] || '' }));

/** Shade 1 to 4 by rank among the states that have any. */
export const tileShade = (n, max) => (!n ? 0 : 1 + [0.1, 0.35, 0.7].filter((c) => n / max >= c).length);

const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const press = (btns, on) => btns.forEach((b) => b.setAttribute('aria-pressed', String(b === on)));
const names = (list) => (list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

function picker(root) {
  const tiles = $$('.tile', root);
  const btns = $$('.st-chip', root);
  const status = root.querySelector('#pick-status');
  const more = root.querySelector('#pick-more');
  const start = { status: status.textContent, vals: tiles.map((t) => t.querySelector('.tile-val').textContent), cls: tiles.map((t) => t.className) };
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const next = (el) => nextDate(readDates(el.dataset.dates), today);

  // The cards' "next deadline" was written on the day of the build.
  for (const el of $$('.st-next[data-dates]')) {
    el.textContent = deadlineText(next(el));
  }

  const show = (btn) => {
    press(btns, btn);
    const lens = btn.dataset.lens;
    root.dataset.lens = lens;
    more.hidden = lens === 'points';
    if (lens === 'points') {
      tiles.forEach((t, i) => {
        t.className = start.cls[i];
        t.querySelector('.tile-val').textContent = start.vals[i];
      });
      status.textContent = start.status;
      return;
    }
    if (lens === 'deadline') {
      const list = tiles.map((t) => next(t));
      const first = list.filter(Boolean).map((x) => x.date).sort()[0];
      tiles.forEach((t, i) => {
        t.className = `tile ${list[i] ? (list[i].date === first ? 'tile-4' : 'tile-2') : t.dataset.fixed ? 'tile-1' : 'tile-0'}`;
        t.querySelector('.tile-val').textContent = list[i] ? shortDate(list[i].date) : t.dataset.fixed || 'No date yet';
      });
      const at = tiles.filter((t) => next(t)?.date === first).map((t) => `${t.dataset.name}${next(t).species ? ` (${next(t).species})` : ''}`);
      status.textContent = first ? `Next up: ${names(at)}, ${longDate(first)}. Each square shows the state’s next draw deadline open to nonresidents. The cards below name the species.` : 'No later draw deadline is published yet.';
      more.innerHTML = '<a href="/deadlines/">See every deadline</a>';
      return;
    }
    const g = btn.dataset.group;
    const counts = tiles.map((t) => JSON.parse(t.dataset.counts)[g] || 0);
    const max = Math.max(...counts);
    tiles.forEach((t, i) => {
      t.className = `tile tile-${tileShade(counts[i], max)}`;
      t.querySelector('.tile-val').textContent = counts[i] ? `${counts[i].toLocaleString('en-US')} ${counts[i] === 1 ? 'hunt' : 'hunts'}` : 'None here';
    });
    const n = counts.filter(Boolean).length;
    status.textContent = `${btn.textContent}: ${n} of ${tiles.length} states have hunts in this data. Darker squares have more hunt numbers, which isn’t the same as more tags.`;
    const a = document.createElement('a');
    a.href = `/hunts/?${new URLSearchParams({ species: g, states: tiles.filter((t, i) => counts[i]).map((t) => t.getAttribute('href').split('/')[1]).join(','), youth: 'all' })}`;
    a.textContent = `See every ${g} hunt in the Hunt Explorer`;
    more.replaceChildren(a);
  };
  for (const b of btns) b.addEventListener('click', () => show(b));
}

function board(root) {
  const f = { species: '', who: '' };
  const status = document.getElementById('split-status');
  const apply = () => {
    let shown = 0;
    const gone = [];
    const states = $$('.dw-state', root);
    for (const st of states) {
      let n = 0;
      for (const r of $$('.dw-row', st)) {
        const ok = (!f.species || r.dataset.groups.split('|').includes(f.species)) && (!f.who || r.dataset.who === 'both' || r.dataset.who === f.who);
        r.hidden = !ok;
        if (ok) n++;
      }
      st.hidden = !n;
      if (n) shown += n;
      else gone.push(st.dataset.name);
    }
    const left = states.length - gone.length;
    status.textContent = `${left} ${left === 1 ? 'state' : 'states'}, ${shown} ${shown === 1 ? 'drawing' : 'drawings'}.${gone.length ? ` No matching drawing in this data for ${names(gone)}.` : ''}`;
  };
  for (const k of ['species', 'who']) {
    const btns = $$(`.st-chip[data-${k}]`, root);
    for (const b of btns)
      b.addEventListener('click', () => {
        press(btns, b);
        f[k] = b.dataset[k];
        apply();
      });
  }
}

function entries(root) {
  const input = root.querySelector('#entries-points');
  const out = root.querySelector('#entries-out');
  const rows = $$('li[data-f]', root).map((li) => ({ f: JSON.parse(li.dataset.f), bar: li.querySelector('.ch-bar'), val: li.querySelector('.ch-val') }));
  const draw = () => {
    const vals = rows.map((r) => drawNumbers(r.f, Number(input.value)));
    const top = Math.max(...vals);
    out.textContent = input.value;
    rows.forEach((r, i) => {
      r.bar.style.width = `${(vals[i] / top) * 100}%`;
      r.val.textContent = vals[i].toLocaleString('en-US');
    });
  };
  input.addEventListener('input', draw);
  draw(); // a reload can keep the slider where it was
}

if (typeof document !== 'undefined') {
  const on = (id, fn) => {
    const el = document.getElementById(id);
    if (el) fn(el);
  };
  on('state-picker', picker);
  on('split-board', board);
  on('entries', entries);
}
