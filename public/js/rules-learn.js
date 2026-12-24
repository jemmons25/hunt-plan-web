// Small helpers for the rules, glossary, Learn, FAQ and species pages. Every page works without them.

// ---- "How many entries do your points buy?" (src/charts-rules.mjs entriesChart): move the mark to the slider's points.
for (const box of document.querySelectorAll('[data-rc-slide]')) {
  const input = box.querySelector('input');
  const out = box.querySelector('output');
  const panels = [...box.parentElement.querySelectorAll('[data-rc-panel]')];
  const paint = () => {
    out.textContent = input.value;
    for (const p of panels) {
      const cols = [...p.querySelectorAll('.ch-cols > li')];
      cols.forEach((li, i) => li.classList.toggle('is-on', i === Number(input.value)));
      const n = cols[input.value].querySelector('.ch-col > span').textContent; // the figure the build worked out
      p.querySelector('.rc-out').innerHTML = `<strong>${n}</strong> ${n === '1' ? 'entry' : 'entries'}`;
    }
  };
  box.hidden = false;
  input.addEventListener('input', paint);
  paint();
}

// ---- a filter box over a list: data-list-filter="<item selector>", data-group="<group selector>"
for (const box of document.querySelectorAll('[data-list-filter]')) {
  const input = box.querySelector('input');
  const note = box.querySelector('[role="status"]');
  const items = [...document.querySelectorAll(box.dataset.listFilter)].map((el) => [el, el.textContent.toLowerCase()]);
  const groups = [...document.querySelectorAll(box.dataset.group)];
  box.hidden = false;
  input.addEventListener('input', () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    for (const [el, text] of items) {
      el.hidden = words.some((w) => !text.includes(w));
      if (!el.hidden) n++;
    }
    for (const g of groups) g.hidden = !g.querySelector(':scope li:not([hidden]), :scope details:not([hidden])');
    note.textContent = words.length ? (n ? `${n.toLocaleString('en-US')} found.` : 'Nothing found. Try a shorter word.') : '';
  });
}

// ---- sortable hunt tables: the header buttons are added here, so they only appear when they work
const numeric = (t) => (/^-?[\d,]+$/.test(t) ? Number(t.replace(/,/g, '')) : null);
for (const table of document.querySelectorAll('table[data-sort]')) {
  const body = table.tBodies[0];
  if (body.rows.length < 4) continue;
  const heads = [...table.tHead.rows[0].cells];
  heads.forEach((th, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rc-sort';
    b.append(...th.childNodes);
    th.append(b);
    b.addEventListener('click', () => {
      const down = th.getAttribute('aria-sort') === 'ascending';
      for (const h of heads) h.removeAttribute('aria-sort');
      th.setAttribute('aria-sort', down ? 'descending' : 'ascending');
      const rows = [...body.rows].map((r) => [r, (r.cells[i].dataset.v ?? r.cells[i].textContent).trim()]);
      const isCount = rows.some(([, t]) => numeric(t) !== null) && i === heads.length - 1;
      rows.sort(([, a], [, b2]) => {
        if (!a || !b2) return !a - !b2; // no date published: last either way
        if (!isCount) return (down ? -1 : 1) * a.localeCompare(b2, 'en', { numeric: true });
        const x = numeric(a);
        const y = numeric(b2);
        if (x === null || y === null) return (x === null) - (y === null); // "Not published" stays last
        return down ? y - x : x - y;
      });
      body.append(...rows.map(([r]) => r));
    });
  });
}
