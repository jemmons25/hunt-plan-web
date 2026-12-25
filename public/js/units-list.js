// Sort and filter for the unit lists (/<state>/units/) and the video gallery (/<state>/videos/). The lists are plain
// links without this script. Items carry their figures: data-n hunts, data-p land percent, data-s species, data-q words.
const root = document.querySelector('[data-unit-list]');
if (root) init(root);

function init(root) {
  const form = root.querySelector('form');
  const status = root.querySelector('.ul-status');
  const lists = [...root.querySelectorAll('ul.unit-rows, ul.vid-grid')].map((ul) => ({ ul, items: [...ul.children] }));
  const total = lists.reduce((n, l) => n + l.items.length, 0);
  const val = (name) => (form.elements[name] ? form.elements[name].value : '');
  const num = (li, k) => (k in li.dataset ? Number(li.dataset[k]) : null);

  const run = () => {
    const q = val('q').trim().toLowerCase();
    const isCode = /^\d+[a-z]?$/.test(q);
    const [nmin, pmin, pmax, s, sort] = ['nmin', 'pmin', 'pmax', 's', 'sort'].map(val);
    const [key, dir] = sort.split('-');
    let shown = 0;
    let unknown = 0;
    for (const { ul, items } of lists) {
      for (const li of items) {
        const p = num(li, 'p');
        // A land filter can't say yes or no to a unit with no published figure: it is hidden and counted.
        const landOk = !(pmin || pmax) || (p !== null && (!pmin || p >= Number(pmin)) && (!pmax || p <= Number(pmax)));
        const words = li.dataset.q.split(/[^a-z0-9]+/);
        const ok = (!q || (isCode ? words.includes(q) : li.dataset.q.includes(q))) && (!nmin || num(li, 'n') >= Number(nmin)) && (!s || li.dataset.s.split('|').includes(s));
        li.hidden = !(ok && landOk);
        if (ok && landOk) shown += 1;
        else if (ok && p === null) unknown += 1;
      }
      const order = key ? [...items].sort((a, b) => {
        const [x, y] = [num(a, key), num(b, key)];
        if (x === null || y === null) return (x === null) - (y === null);
        return dir === 'asc' ? x - y : y - x;
      }) : items;
      ul.append(...order);
      // No heading over a list with nothing left in it.
      const empty = items.every((li) => li.hidden);
      for (let el = ul.previousElementSibling; el && /^(P|H[2-4])$/.test(el.tagName); el = el.previousElementSibling) {
        el.hidden = empty;
        if (el.tagName !== 'P') break;
      }
    }
    const on = q || nmin || pmin || pmax || s;
    status.textContent = on ? `${shown} of ${total} shown.${unknown ? ` ${unknown} more ${unknown === 1 ? 'has' : 'have'} no published land figure.` : ''}` : `${total} listed.`;
    const url = new URL(location.href);
    for (const el of form.elements) if (el.name) el.value ? url.searchParams.set(el.name, el.value) : url.searchParams.delete(el.name);
    history.replaceState(null, '', url);
  };

  // A poster that can't load leaves the unit's outline showing.
  const drop = (img) => img.remove();
  for (const img of root.querySelectorAll('.vid-pic img')) {
    if (img.complete && img.src && !img.naturalWidth && img.currentSrc) drop(img);
    else img.addEventListener('error', () => drop(img), { once: true });
  }

  form.querySelector('fieldset').disabled = false;
  const params = new URLSearchParams(location.search);
  for (const el of form.elements) {
    const v = el.name && params.get(el.name);
    if (v && (el.tagName !== 'SELECT' || [...el.options].some((o) => o.value === v))) el.value = v;
  }
  form.addEventListener('input', run);
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('reset', () => setTimeout(run));
  if ([...form.elements].some((el) => el.name && el.value)) run();
}
