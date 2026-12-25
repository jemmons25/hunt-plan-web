// Column sorting for the data-status tables (src/charts-trust.mjs, table[data-sort]). Without this script the tables
// read the same, in the site's state order.
for (const table of document.querySelectorAll('table[data-sort]')) {
  const body = table.tBodies[0];
  const heads = [...table.tHead.rows[0].cells];
  const val = (row, i) => row.cells[i].dataset.v ?? '';
  heads.forEach((th, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.append(...th.childNodes);
    th.append(b);
    b.addEventListener('click', () => {
      // Figures start with the most, names with A.
      const down = th.ariaSort ? th.ariaSort === 'ascending' : i > 0;
      heads.forEach((h) => h.removeAttribute('aria-sort'));
      th.setAttribute('aria-sort', down ? 'descending' : 'ascending');
      const by = i ? (a, c) => Number(val(a, i)) - Number(val(c, i)) : (a, c) => val(a, 0).localeCompare(val(c, 0));
      body.append(...[...body.rows].sort((a, c) => (down ? -by(a, c) : by(a, c))));
    });
  });
}
