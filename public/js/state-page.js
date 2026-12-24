// Western state pages (/<slug>/): grey out the published deadlines that are already past, mark the next one and
// fold the past ones behind a button. The dates are in the HTML exactly as the agency publishes them; "today" is the
// visitor's own date, so the static page never carries a date of its own. Without JS every date is listed.
const table = document.getElementById('sp-deadlines');
if (table) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const today = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const rows = [...table.querySelectorAll('tr.dl-row[data-date]')];
  const past = rows.filter((r) => r.dataset.date < today);
  for (const r of past) r.classList.add('dl-past');
  const next = rows.find((r) => r.dataset.date >= today);
  const note = document.getElementById('sp-deadlines-note');
  if (next) {
    next.classList.add('dl-next');
    if (past.length) {
      for (const r of past) r.hidden = true;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm btn-ghost btn-ghost-dark';
      btn.textContent = `Show ${past.length} past ${past.length === 1 ? 'date' : 'dates'}`;
      btn.setAttribute('aria-controls', 'sp-deadlines');
      btn.addEventListener('click', () => {
        for (const r of past) r.hidden = false;
        btn.remove();
      });
      table.parentNode.before(btn);
    }
  } else if (note) note.append(' No later dates are published yet.');
}
