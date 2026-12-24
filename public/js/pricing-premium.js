// "Find a unit or hunt code" on the Premium Hunts page: hides table rows that don't match. Without it every row shows.
const box = document.getElementById('pm-find');
if (box) {
  const input = box.querySelector('input');
  const out = document.getElementById('pm-found');
  const tables = [...document.querySelectorAll('[data-pm]')].map((el) => ({ el, rows: [...el.querySelectorAll('tbody tr')].map((tr) => [tr, tr.textContent.toLowerCase()]) }));
  box.hidden = false;
  input.addEventListener('input', () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    for (const { el, rows } of tables) {
      let shown = 0;
      for (const [tr, text] of rows) {
        tr.hidden = !words.every((w) => text.includes(w));
        if (!tr.hidden) shown++;
      }
      el.hidden = !shown;
      n += shown;
    }
    out.textContent = words.length ? (n ? `${n} ${n === 1 ? 'place matches' : 'places match'}.` : 'No unit, deer hunt area or 2026 code matches. Try fewer letters.') : '';
  });
}
