// Statewide unit map (src/map-pages.mjs). Progressive enhancement: without this script the map is plain SVG
// links with native tooltips, and the layer / shading toggles still work through CSS :has().
// This adds: a class fallback for the toggles, deep links (#m-u-46), a hover/focus card, and unit search.

const root = document.querySelector('.map-layout[data-map-state]');
if (root) init(root);

function init(root) {
  const svg = root.querySelector('.statemap');
  const frame = root.querySelector('.map-frame');
  const tip = root.querySelector('.map-tip');
  const deerRadio = root.querySelector('#ml-deer');
  const unitsRadio = root.querySelector('#ml-units');
  const pub = root.querySelector('#ml-pub');
  const regions = [...svg.querySelectorAll('.r')];
  const byKey = new Map(regions.map((r) => [r.dataset.k, r]));
  const items = [...root.querySelectorAll('.map-list li[data-k]')];

  const syncLayer = () => { root.dataset.layer = deerRadio && deerRadio.checked ? 'deer' : 'units'; };
  const syncPub = () => { root.dataset.pub = pub && pub.checked ? '1' : '0'; };
  const setLayer = (deer) => {
    if (!deerRadio) return;
    (deer ? deerRadio : unitsRadio).checked = true;
    syncLayer();
  };
  root.addEventListener('change', (e) => {
    if (e.target.name === 'map-layer') syncLayer();
    if (e.target === pub) syncPub();
  });
  syncLayer();
  syncPub();

  // Shown in the current layer? (deer view = deer areas + the western WMUs).
  const visible = (r) => {
    const deer = root.dataset.layer === 'deer';
    const isDeer = r.dataset.k.startsWith('d-');
    return deer ? isDeer || r.classList.contains('west') : !isDeer;
  };

  const fromHash = () => {
    const m = /^#m-([ud]-[A-Za-z0-9]+)$/.exec(location.hash);
    const r = m && byKey.get(m[1]);
    if (!r) return;
    if (!visible(r)) setLayer(r.dataset.k.startsWith('d-'));
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();

  // Hover / focus card.
  const card = (r) => {
    const h = Number(r.dataset.h || 0);
    const lines = [r.tagName.toLowerCase() === 'a' ? `${h} ${h === 1 ? 'hunt' : 'hunts'} in the app` : 'No hunts in the app'];
    lines.push(r.dataset.pub ? `${r.dataset.pub} known public land` : 'Known public land: not published');
    tip.replaceChildren();
    const strong = document.createElement('strong');
    const name = r.dataset.name || '';
    strong.textContent = r.dataset.k.startsWith('d-') ? `Deer hunt area ${name}` : /^unit\b/i.test(name) ? name : `Unit ${r.dataset.code} · ${name}`;
    tip.append(strong);
    for (const l of lines) {
      const s = document.createElement('span');
      s.textContent = l;
      tip.append(s);
    }
  };
  const place = (x, y) => {
    const fr = frame.getBoundingClientRect();
    tip.hidden = false;
    const w = tip.offsetWidth;
    const hgt = tip.offsetHeight;
    let left = x - fr.left + 14;
    let top = y - fr.top + 14;
    if (left + w > fr.width - 4) left = Math.max(4, x - fr.left - w - 14);
    if (top + hgt > fr.height - 4) top = Math.max(4, y - fr.top - hgt - 14);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const hide = () => { tip.hidden = true; };
  svg.addEventListener('pointermove', (e) => {
    const r = e.target.closest('.r');
    if (!r || e.pointerType === 'touch') return hide();
    card(r);
    place(e.clientX, e.clientY);
  });
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('focusin', (e) => {
    const r = e.target.closest('.r');
    if (!r) return;
    card(r);
    const b = r.getBoundingClientRect();
    place(b.left + b.width / 2, b.top + b.height / 2);
  });
  svg.addEventListener('focusout', hide);
  // List ↔ map highlight.
  for (const li of items) {
    const r = byKey.get(li.dataset.k);
    if (!r) continue;
    const on = () => {
      if (!visible(r)) setLayer(r.dataset.k.startsWith('d-'));
      r.classList.add('is-hover');
    };
    const off = () => r.classList.remove('is-hover');
    li.addEventListener('mouseenter', on);
    li.addEventListener('mouseleave', off);
    li.addEventListener('focusin', on);
    li.addEventListener('focusout', off);
  }

  // Search.
  const box = root.querySelector('.map-search');
  const q = root.querySelector('#map-q');
  const status = root.querySelector('#map-q-status');
  if (!box || !q) return;
  box.hidden = false;
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const run = () => {
    const text = norm(q.value);
    const code = text.replace(/ /g, '');
    let hits = [];
    for (const li of items) {
      const r = byKey.get(li.dataset.k);
      const c = r ? r.dataset.code.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
      const match = !text || (/^\d+[a-z]?$/.test(code) ? c === code : li.dataset.q.includes(text) || c === code);
      li.hidden = !match;
      li.classList.toggle('is-hit', !!text && match);
      if (r) r.classList.toggle('is-hit', !!text && match);
      if (text && match) hits.push(li);
    }
    if (!text) { status.textContent = ''; return hits; }
    const rs = hits.map((li) => byKey.get(li.dataset.k)).filter(Boolean);
    if (rs.length && !rs.some(visible)) setLayer(rs[0].dataset.k.startsWith('d-'));
    status.textContent = hits.length ? `${hits.length} ${hits.length === 1 ? 'match' : 'matches'}${hits.length === 1 ? ' — press Enter to open it' : ''}` : 'No unit matches that.';
    return hits;
  };
  q.addEventListener('input', run);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { q.value = ''; run(); }
    if (e.key === 'Enter') {
      e.preventDefault();
      const hits = run();
      const a = hits.length === 1 && hits[0].querySelector('a');
      if (a) location.href = a.href;
      else if (hits.length) (hits[0].querySelector('a') || q).focus();
    }
  });
}
