// /deadlines/: filters (state, species, residency) and a "today" marker. The full list is in the HTML; this only
// hides rows. Today is the visitor's own date, so the static page never carries a date of its own.

const form = document.getElementById('dl-filters');
const tables = ['dl-dated', 'dl-undated'].map((id) => document.getElementById(id)).filter(Boolean);

function localIso(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function markToday() {
  const t = document.getElementById('dl-dated');
  if (!t) return;
  const today = localIso();
  const label = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const rows = [...t.querySelectorAll('tr.dl-row[data-date]')];
  for (const r of rows) r.classList.toggle('dl-past', r.dataset.date < today);
  const next = rows.find((r) => r.dataset.date >= today);
  const tr = document.createElement('tr');
  tr.className = 'dl-today';
  tr.id = 'today';
  const td = document.createElement('td');
  td.colSpan = 9;
  td.textContent = `Today, ${label}${next ? '' : '. No later dates published yet'}`;
  tr.appendChild(td);
  if (next) {
    // Put the marker above the month heading when the next date starts a month.
    const prev = next.previousElementSibling;
    const at = prev && prev.classList.contains('dl-month') && prev.dataset.month === next.dataset.date.slice(0, 7) && prev.dataset.month > today.slice(0, 7) ? prev : next;
    at.parentNode.insertBefore(tr, at);
  } else t.tBodies[0].appendChild(tr);
}

function apply() {
  const f = new FormData(form);
  const state = f.get('state') || '';
  const species = f.get('species') || '';
  const res = f.get('res') || '';
  let shown = 0;
  let total = 0;
  for (const t of tables) {
    for (const r of t.querySelectorAll('tr.dl-row')) {
      total++;
      const sp = (r.dataset.species || '').split('|');
      const ok =
        (!state || r.dataset.state === state) &&
        (!species || sp.includes(species)) &&
        (!res || r.dataset.res === res || r.dataset.res === 'both');
      r.hidden = !ok;
      if (ok) shown++;
    }
    // Hide a month heading with no rows left under it.
    for (const m of t.querySelectorAll('tr.dl-month')) {
      let n = m.nextElementSibling;
      let any = false;
      while (n && !n.classList.contains('dl-month')) {
        if (n.classList.contains('dl-row') && !n.hidden) any = true;
        n = n.nextElementSibling;
      }
      m.hidden = !any;
    }
  }
  const count = document.getElementById('dl-count');
  if (count) count.textContent = shown === total ? `Showing all ${total.toLocaleString('en-US')} draws and sales` : `Showing ${shown.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} draws and sales`;
}

if (form && tables.length) {
  const params = new URLSearchParams(location.search);
  for (const k of ['state', 'species', 'res']) {
    const v = params.get(k);
    const el = form.elements[k];
    if (v && el && [...el.options].some((o) => o.value === v)) el.value = v;
  }
  form.hidden = false;
  form.addEventListener('change', () => {
    apply();
    const q = new URLSearchParams();
    for (const k of ['state', 'species', 'res']) if (form.elements[k].value) q.set(k, form.elements[k].value);
    history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}${location.hash}`);
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  markToday();
  apply();
}
