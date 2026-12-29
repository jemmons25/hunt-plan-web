// The western states' unit maps and unit lists (src/western-map-pages.mjs). Without this script the list still works.
// Adds: the unit panel, animal shading, unit search, zoom and pan, and the links ?unit=2A, ?hunt=<code>, ?species=elk.

import { binOf, clampView, finderHref, huntBins, labelSize, readCounts, zoomView } from './western-map-geom.js';

const root = document.querySelector('[data-wmap]');
if (root) init(root);

function init(root) {
  const slug = root.dataset.wmap;
  const file = root.dataset.file || slug;
  const $ = (q) => root.querySelector(q);
  const svg = $('.wm-svg');
  const status = $('#wm-status');
  const search = $('#wm-q');
  const species = $('#wm-species');
  const panel = $('#wm-panel');
  const oneAnimal = species.hidden ? species.value : ''; // a map of one animal's units
  const items = [...root.querySelectorAll('.wm-list li')].map((li) => ({ li, link: li.querySelector('a'), count: li.querySelector('.wm-count'), label: li.dataset.u, n: readCounts(li.dataset.s), all: readCounts(li.dataset.all ?? li.dataset.s) }));
  const units = svg ? [...svg.querySelectorAll('.r')].map((el) => ({ el, id: el.dataset.k, name: el.dataset.n, n: readCounts(el.dataset.s) })) : [];
  const byId = new Map(units.map((u) => [u.id.toUpperCase(), u]));
  const texts = svg ? [...svg.querySelectorAll('.lbl text')].map((el) => ({ el, id: el.dataset.k, text: el.textContent, room: Number(el.dataset.room) })) : [];
  const rows = [...root.querySelectorAll('.lg-row')];
  const params = new URLSearchParams(location.search);
  let details = null; // /data/maps/<file>.json
  let picked = null; // a unit id
  $('.wm-controls').hidden = false;

  const make = (tag, text = '', props = {}) => { const e = Object.assign(document.createElement(tag), props); if (text) e.textContent = text; return e; };
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  const name = (k) => (slug === 'alaska' && k === 'bighorn sheep' ? 'Dall sheep' : cap(k)); // Alaska's wild sheep are Dall sheep
  const hunts = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'hunt' : 'hunts'}`;
  const TAP = 'Tap a unit on the map to see its hunts. Small unit? Press + or pinch to zoom in first.';
  const total = (n) => (species.value ? n[species.value] || 0 : Object.values(n).reduce((a, b) => a + b, 0));
  const norm = (t) => String(t || '').toLowerCase().replace(/^\s*(gmu|unit|hd|area|zone)s?\s+/, '').replace(/\s+/g, ' ').trim().replace(/^0+(?=\d)/, '');

  const find = (t) => units.find((u) => norm(u.id) === norm(t));

  function remember(set) {
    for (const [k, v] of Object.entries(set)) { if (v) params.set(k, v); else params.delete(k); }
    const q = params.toString();
    history.replaceState(null, '', `${location.pathname}${q ? `?${q}` : ''}`);
  }

  // ---- shading, legend and list for the chosen animal
  function shade() {
    const sp = species.value;
    if (svg) {
      const bins = huntBins(Math.max(1, ...units.map((u) => total(u.n))));
      const per = bins.map(() => 0);
      for (const u of units) {
        const n = total(u.n);
        const b = binOf(bins, n);
        per[b] += 1;
        u.el.dataset.bh = b;
        const t = `${u.name}, ${n ? hunts(n).replace(/hunts?$/, (w) => (sp ? `${sp} ${w}` : w)) : sp ? `no ${sp} hunts listed` : 'no hunts listed'}`;
        u.el.setAttribute('aria-label', t);
        u.el.querySelector('title').textContent = t;
      }
      for (const t of texts) t.el.classList.toggle('is-light', Number(byId.get(t.id.toUpperCase()).el.dataset.bh) >= 4);
      $('.wm-legend h2').textContent = sp ? `Number of ${sp} hunts` : 'Number of hunts';
      rows.forEach((r, i) => {
        r.querySelector('.lg-t').textContent = bins[i].label;
        r.querySelector('.lg-n').firstChild.textContent = per[i];
        r.querySelector('.lg-bar i').style.width = `${Math.round((per[i] / units.length) * 100)}%`;
        r.disabled = !per[i];
      });
      pickGroup(null);
    }
    list();
    if (picked && panel) showPanel();
  }

  function list() {
    const sp = species.value;
    const text = norm(search.value);
    const exact = items.some((x) => norm(x.label) === text);
    let shown = 0;
    for (const x of items) {
      const n = total(x.n);
      const l = norm(x.label);
      x.li.hidden = (sp && !total(x.all)) || (!!text && (exact ? l !== text : !(/^\d/.test(text) ? l.startsWith(text) : l.includes(text))));
      if (!x.li.hidden) shown += 1;
      x.count.textContent = !n ? (total(x.all) ? `No ${sp ? `${sp} ` : ''}hunts by itself` : 'No hunts listed') : sp ? `${cap(sp)} ${n}` : Object.entries(x.n).map(([k, v]) => `${cap(k)} ${v}`).join(' · ');
      if (x.link) {
        const q = new URL(x.link.href);
        if (sp) q.searchParams.set('species', sp); else q.searchParams.delete('species');
        x.link.href = `${q.pathname}${q.search}${q.hash}`;
      }
    }
    for (const u of units) u.el.classList.toggle('is-hit', !!text && (exact ? norm(u.id) === text : norm(u.id).startsWith(text)));
    status.textContent = !text && (!sp || oneAnimal) ? '' : !shown ? 'No unit matches that.' : `${shown} ${shown === 1 ? 'match' : 'matches'} in the list${svg && text && find(text) ? '. Press Enter to open it.' : '.'}`;
  }

  const pickNote = $('.wm-pick');
  const pickHint = pickNote && pickNote.textContent;
  function pickGroup(btn) {
    const names = [];
    for (const r of rows) r.setAttribute('aria-pressed', String(r === btn));
    for (const u of units) {
      const hit = !!btn && u.el.dataset.bh === btn.dataset.bin;
      u.el.classList.toggle('is-dim', !!btn && !hit);
      u.el.classList.toggle('is-in', hit);
      if (hit) names.push(u.id);
    }
    if (pickNote) pickNote.textContent = btn ? `${btn.querySelector('.lg-t').textContent}: ${names.join(', ')}` : pickHint;
  }
  for (const r of rows) r.addEventListener('click', () => pickGroup(r.getAttribute('aria-pressed') === 'true' ? null : r));

  // ---- panel
  function mark(ids) {
    const on = new Set(ids);
    for (const u of units) u.el.classList.toggle('is-on', on.has(u.id));
    for (const t of texts) t.el.classList.toggle('is-on', on.has(t.id));
    for (const x of items) x.li.classList.toggle('is-on', !!x.li.dataset.k && on.has(x.li.dataset.k));
  }
  const button = (text, fn) => { const b = make('button', text, { type: 'button', className: 'btn btn-sm btn-ghost btn-ghost-dark' }); b.addEventListener('click', fn); return b; };
  const clear = () => {
    const back = picked && byId.get(picked.toUpperCase());
    picked = null;
    mark([]);
    remember({ unit: '', hunt: '' });
    panel.replaceChildren(make('h2', 'Pick a unit'), make('p', TAP));
    if (back) back.el.focus({ preventScroll: true });
  };
  function buttons(ids) {
    const row = make('div', '', { className: 'wm-btns' });
    row.append(button('Zoom to it', () => zoomTo(ids)));
    const hunt = params.get('hunt') || '';
    const detail = make('a', 'Detailed map', { href: location.href, className: 'btn btn-sm btn-ghost btn-ghost-dark' });
    // header.js opens it
    Object.assign(detail.dataset, { unitMap: slug, step: 'detail', ...(hunt ? { hunt } : { layer: root.dataset.layer, unit: ids[0] }) });
    row.append(detail, button('Clear', clear));
    return row;
  }

  let here = []; // the units under the last click, where areas lie on top of each other
  function showPanel() {
    const u = byId.get(picked.toUpperCase());
    const d = details && details.units[u.id];
    const sp = species.value;
    const out = [make('h2', u.name)];
    if (!d) out.push(make('p', details === false ? 'The hunt counts didn’t load. Reload the page to try again.' : 'Loading…'));
    else {
      const own = Object.entries(d.own);
      const n = own.reduce((a, [, v]) => a + v, 0);
      const all = sp ? u.n[sp] || 0 : 0;
      const mine = sp ? d.own[sp] || 0 : n;
      if (sp) out.push(make('p', all ? `${name(sp)}: ${hunts(all)} can be hunted here${all > mine ? `, ${mine ? `${hunts(all - mine)} of them` : 'all of them'} listed under a wider name below` : ''}.` : `No ${name(sp).toLowerCase()} hunts here.`));
      out.push(make('p', n ? `${hunts(n)} listed for this unit${sp ? ', all animals' : ''}.` : 'No hunts are listed for this unit by itself.'));
      const ul = make('ul');
      const add = (href, text, count) => {
        const li = make('li');
        const a = make('a', text, { href });
        a.append(make('span', count));
        li.append(a);
        ul.append(li);
      };
      for (const [k, v] of own.sort((a, b) => (b[0] === sp) - (a[0] === sp))) add(finderHref(slug, u.id, k), name(k), hunts(v));
      for (const [label, v, by] of d.groups || []) {
        const some = sp && by ? by[sp] || 0 : null;
        if (some === 0) continue;
        add(finderHref(slug, label, some ? sp : oneAnimal), `Also part of ${/[-–/]/.test(label) ? 'units' : 'Unit'} ${label}`, some ? `${some} ${name(sp).toLowerCase()}` : hunts(v));
      }
      if (ul.children.length) out.push(ul);
      if (['alaska', 'new-mexico'].includes(slug) && ul.children.length) out.push(make('p', 'The Hunt Explorer can show a few more: it also lists last season’s hunts that are still open.', { className: 'small' }));
      const under = here.filter((id) => id !== u.id);
      if (here.includes(u.id) && under.length) {
        const row = make('div', '', { className: 'wm-btns' });
        for (const id of under.slice(0, 8)) { const x = byId.get(id.toUpperCase()); row.append(button(`${x.name}, ${hunts(total(x.n))}`, () => openUnit(id))); }
        out.push(make('p', 'Areas overlap here. Also at this spot:'), row);
      }
      if (d.rule) {
        const box = make('details');
        const src = make('p');
        src.append(make('a', details.rule.title, { href: details.rule.url, rel: 'noopener' }), `, in effect since ${details.rule.effective}.`);
        box.append(make('summary', 'Official boundary description'), make('p', d.rule), src);
        out.push(box);
      }
    }
    out.push(buttons([u.id]));
    panel.replaceChildren(...out);
  }
  function openUnit(id, { move = true } = {}) {
    picked = byId.get(id.toUpperCase()).id;
    mark([picked]);
    remember({ unit: picked, hunt: '' });
    showPanel();
    load().then(() => { if (picked) showPanel(); });
    if (matchMedia('(max-width: 900px)').matches) { if (move) panel.scrollIntoView({ block: 'nearest' }); } else panel.parentElement.scrollTop = 0;
  }
  function openHunt(code) {
    const h = details && Object.hasOwn(details.hunts, code) ? details.hunts[code] : null;
    if (!h) { panel.replaceChildren(make('h2', 'Hunt not found'), make('p', details ? 'That hunt isn’t in this year’s list. Pick a unit on the map instead.' : 'The hunt’s units didn’t load. Reload the page to try again.')); return; }
    const [name, ids] = h;
    mark(ids);
    const out = [make('h2', name), make('p', ids.length ? `${ids.map((id) => byId.get(id.toUpperCase()).name).join('; ')}. A hunt can be open in only part of a unit, so read the hunt’s own description.` : 'We have no outline for this hunt’s area. The hunt’s page describes it.')];
    const p = make('p');
    p.append(make('a', 'Open this hunt', { href: `/${slug}/hunts/${encodeURIComponent(code)}/` }));
    out.push(p);
    if (ids.length) out.push(buttons(ids));
    panel.replaceChildren(...out);
  }
  let loading = null;
  function load() {
    loading ||= fetch(`/data/maps/${file}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((d) => { details = d; }, () => { details = false; });
    return loading;
  }

  // ---- zoom and pan
  let view = null;
  let full = null;
  let zoomTo = () => {};
  let setView = () => {};
  if (svg) {
    const vb = svg.viewBox.baseVal;
    full = { x: 0, y: 0, w: vb.width, h: vb.height };
    const zoomBox = $('.wm-zoom');
    zoomBox.hidden = false;
    const per = () => view.w / (Math.min(svg.clientWidth, (svg.clientHeight * full.w) / full.h) || 600);
    const labels = () => {
      const p = per();
      for (const t of texts) {
        const size = labelSize(t.room, t.text, p);
        t.el.setAttribute('visibility', size ? 'visible' : 'hidden');
        if (size) t.el.setAttribute('font-size', size.toFixed(1));
      }
    };
    setView = (v) => {
      view = v;
      svg.setAttribute('viewBox', [v.x, v.y, v.w, v.h].map((n) => n.toFixed(1)).join(' '));
      const zoomed = v.w < full.w - 1;
      svg.classList.toggle('is-zoomed', zoomed);
      zoomBox.querySelector('[data-zoom="all"]').disabled = zoomBox.querySelector('[data-zoom="out"]').disabled = !zoomed;
      labels();
    };
    const middle = () => [view.x + view.w / 2, view.y + view.h / 2];
    const at = (x, y) => { const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
    zoomTo = (ids) => {
      const boxes = ids.map((id) => byId.get(id.toUpperCase()).el.getBBox());
      const x0 = Math.min(...boxes.map((b) => b.x));
      const y0 = Math.min(...boxes.map((b) => b.y));
      const x1 = Math.max(...boxes.map((b) => b.x + b.width));
      const y1 = Math.max(...boxes.map((b) => b.y + b.height));
      const w = Math.min(full.w, Math.max(x1 - x0, ((y1 - y0) * full.w) / full.h) * 1.8);
      const h = (w * full.h) / full.w;
      setView(clampView({ x: (x0 + x1 - w) / 2, y: (y0 + y1 - h) / 2, w, h }, full));
      svg.scrollIntoView({ block: 'nearest' });
    };
    setView(full);
    new ResizeObserver(labels).observe(svg);
    zoomBox.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) setView(b.dataset.zoom === 'all' ? full : zoomView(view, full, b.dataset.zoom === 'in' ? 1.6 : 1 / 1.6, ...middle()));
    });
    // A plain wheel scrolls the page; with Ctrl or Cmd (and a trackpad pinch) it zooms.
    svg.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setView(zoomView(view, full, Math.exp(-e.deltaY * 0.004), ...at(e.clientX, e.clientY)));
    }, { passive: false });
    svg.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = view.w / 6;
      const go = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      const zoomed = view.w < full.w - 1;
      if (e.key === '+' || e.key === '=') setView(zoomView(view, full, 1.6, ...middle()));
      else if (e.key === '-') setView(zoomView(view, full, 1 / 1.6, ...middle()));
      else if (e.key === '0') setView(full);
      else if (go && zoomed) setView(clampView({ ...view, x: view.x + go[0], y: view.y + go[1] }, full));
      else return;
      e.preventDefault();
    });
    // One finger or the mouse moves a zoomed map; two fingers zoom it.
    const down = new Map();
    let moved = false;
    svg.addEventListener('dragstart', (e) => e.preventDefault());
    svg.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      if (!down.size) moved = false;
      down.set(e.pointerId, [e.clientX, e.clientY, e.clientX, e.clientY]);
    });
    window.addEventListener('pointermove', (e) => {
      const p = down.get(e.pointerId);
      if (!p) return;
      const others = [...down].filter(([id]) => id !== e.pointerId).map(([, q]) => q);
      if (others.length) {
        const q = others[0];
        const was = Math.hypot(p[0] - q[0], p[1] - q[1]);
        const now = Math.hypot(e.clientX - q[0], e.clientY - q[1]);
        if (was > 0 && now > 0) setView(zoomView(view, full, now / was, ...at((e.clientX + q[0]) / 2, (e.clientY + q[1]) / 2)));
        moved = true;
      } else if (view.w < full.w - 1 && (moved || Math.hypot(e.clientX - p[2], e.clientY - p[3]) > 6)) {
        moved = true;
        const [x0, y0] = at(p[0], p[1]);
        const [x1, y1] = at(e.clientX, e.clientY);
        setView(clampView({ ...view, x: view.x + x0 - x1, y: view.y + y0 - y1 }, full));
      } else return;
      p[0] = e.clientX;
      p[1] = e.clientY;
    });
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, (e) => down.delete(e.pointerId));
    svg.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
    svg.addEventListener('click', (e) => {
      const r = e.target.closest('.r');
      if (moved) { moved = false; if (e.detail) { e.preventDefault(); return; } }
      if (!r || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      // A name opens its own unit, even where a smaller area is drawn over it; the rest under the point are offered too.
      const at2 = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest('.r')).filter((x) => x && svg.contains(x));
      here = e.detail ? [...new Set(at2.map((x) => x.dataset.k))] : [];
      openUnit(r.dataset.k);
    });
  }

  // ---- controls and links
  species.addEventListener('change', () => { remember({ species: species.value }); shade(); });
  search.addEventListener('input', list);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { search.value = ''; list(); }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const u = find(search.value);
    if (u) { openUnit(u.id); panel.focus({ preventScroll: true }); return; }
    const first = items.find((x) => !x.li.hidden && x.link);
    if (search.value.trim() && first) first.link.focus();
  });
  if (!oneAnimal && [...species.options].some((o) => o.value === params.get('species'))) species.value = params.get('species') || '';
  shade();
  const unit = params.get('unit');
  if (svg && params.get('hunt')) load().then(() => openHunt(params.get('hunt')));
  else if (unit && find(unit)) openUnit(find(unit).id, { move: false });
  else if (unit) { search.value = unit; list(); }
}
