// The unit map that opens over the page, in three steps: the whole state with the hunt's units picked out, the unit
// with its neighbours, and the unit on the USGS topographic map. One drawing in web Mercator units (src/unit-view.mjs),
// so each step is only a closer view of the same map.
//
//   <a href="/idaho/map/#m-u-39" data-unit-map="idaho" data-hunt="1034">            a hunt's units
//   <a href="…" data-unit-map="idaho" data-layer="units" data-unit="39">            one unit
//   data-step="state" (default) | "unit" | "detail"
import { huntsIn, overviewHTML, proFigures } from './unit-overview.js';
import { MAX_UNITS, stateOf, withUnit } from './people.js';
import { openParty } from './people-ui.js';
import { clampView, labelSize, zoomView } from './western-map-geom.js';

const WORLD = 2 ** 22; // src/western/projection.mjs
const TILES = 'https://basemap.nationalmap.gov/arcgis/rest/services';
const MAX_TILE = 16; // the closest the USGS draws
const BACKGROUNDS = [['USGSTopo', 'Topo'], ['USGSImageryTopo', 'Satellite']];
const NS = 'http://www.w3.org/2000/svg';

const kept = new Map();
function get(path) {
  if (!kept.has(path)) {
    const p = fetch(path).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${path}: ${r.status}`))));
    p.catch(() => kept.delete(path));
    kept.set(path, p);
  }
  return kept.get(path);
}

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const draw = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

function styles() {
  if (document.querySelector('link[href="/unit-viewer.css"]')) return Promise.resolve();
  return new Promise((done) => {
    const link = el('link', { rel: 'stylesheet', href: '/unit-viewer.css' });
    link.onload = link.onerror = done;
    document.head.append(link);
  });
}

/** The tiles that cover a view: [[key, href, x, y, size]], x and y in the same units as the view. px: the view's width on screen. */
export function tilesFor(view, [ox, oy], px, service) {
  const z = Math.max(4, Math.min(MAX_TILE, Math.round(Math.log2(WORLD / 256 / (view.w / px)) + 0.25)));
  const size = WORLD / 2 ** z;
  const out = [];
  for (let ty = Math.floor((view.y + oy) / size); ty * size < view.y + oy + view.h; ty += 1) {
    if (ty < 0 || ty >= 2 ** z) continue;
    for (let tx = Math.floor((view.x + ox) / size); tx * size < view.x + ox + view.w; tx += 1) {
      const wrapped = ((tx % 2 ** z) + 2 ** z) % 2 ** z; // western Alaska is past the date line
      out.push([`${z}/${ty}/${tx}`, `${TILES}/${service}/MapServer/tile/${z}/${ty}/${wrapped}`, tx * size - ox, ty * size - oy, size]);
    }
  }
  return out;
}

/** A view around a box, in the shape of the frame. */
export function fitView(box, shape, room = 1.5, least = 0) {
  const w = Math.max((box.x1 - box.x0) * room, (box.y1 - box.y0) * room * shape, least);
  return { x: (box.x0 + box.x1 - w) / 2, y: (box.y0 + box.y1 - w / shape) / 2, w, h: w / shape };
}

let opening = false;

export async function openUnitMap({ unitMap: slug, hunt = '', layer = '', unit = '', step = 'state', opener = null }) {
  if (opening) return;
  opening = true;
  try {
    let name = '';
    let picks = [[layer, [unit]]];
    const [hunts] = await Promise.all([get(`/data/maps/view/${slug}/hunts.json`), styles()]);
    if (hunt) {
      if (!Object.hasOwn(hunts, hunt)) throw new Error(`no units for ${hunt}`);
      [name, picks] = hunts[hunt];
    }
    const layers = await Promise.all(picks.map(async ([key, ids]) => ({ key, ids, data: await get(`/data/maps/view/${slug}/${key}.json`) })));
    if (layers.some((l) => !l.ids.every((id) => Object.hasOwn(l.data.units, id)))) throw new Error('unit not drawn');
    show({ slug, hunt, hunts, name, layers, step, opener });
  } finally {
    opening = false;
  }
}

function show({ slug, hunt, hunts, name, layers, step: firstStep, opener }) {
  const main = layers[0].data;
  const [ox, oy, W, H] = main.box;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- the drawing. A second layer (Washington's elk areas) has its own corner, so it is moved into place.
  const svg = draw('svg', { class: 'uv-svg', role: 'group', tabindex: '0' });
  const tiles = draw('g', { class: 'uv-tiles', 'aria-hidden': 'true' });
  const shapes = draw('g');
  const picked = draw('g', { class: 'uv-picked' });
  const texts = draw('g', { class: 'uv-lbl', 'aria-hidden': 'true' });
  const ring = draw('circle', { class: 'uv-ring', 'aria-hidden': 'true' });
  if (main.ground) shapes.append(draw('path', { class: 'uv-ground', d: main.ground }));
  svg.append(tiles, shapes, picked, texts, ring);

  // The largest first, so no area hides a smaller one.
  const bySize = (data) => Object.entries(data.units).sort((a, b) => ((b[1][7] || {}).acres || 0) - ((a[1][7] || {}).acres || 0));
  const units = [];
  layers.forEach(({ key, ids, data }, i) => {
    const [dx, dy] = [data.box[0] - ox, data.box[1] - oy];
    for (const [id, [label, short, x, y, room, d, , info]] of bySize(data)) {
      const on = ids.includes(id);
      if (i && !on) continue; // only the first layer draws its neighbours
      const path = draw('path', { d, class: 'uv-unit', ...(dx || dy ? { transform: `translate(${dx} ${dy})` } : {}) });
      path.append(draw('title'));
      path.lastChild.textContent = label;
      const text = draw('text', { x: x + dx, y: y + dy, dy: '.35em' });
      text.textContent = short;
      const u = { key, id, label, short, room, path, dx, dy, text, on, info, agency: data.agency };
      path.addEventListener('click', () => { if (!moved) choose(u); });
      units.push(u);
      (on ? picked : shapes).append(path);
      texts.append(text);
    }
  });

  // ---- the box around it
  const title = el('h2', { id: 'uv-title' });
  const steps = el('div', { className: 'uv-steps', role: 'group' });
  steps.setAttribute('aria-label', 'How close');
  const stepBtn = {};
  for (const key of ['state', 'unit', 'detail']) {
    stepBtn[key] = el('button', { type: 'button', onclick: () => go(key) });
    steps.append(stepBtn[key]);
  }
  const close = el('button', { type: 'button', className: 'uv-close', textContent: 'Close', onclick: () => dialog.close() });
  const zoom = el('div', { className: 'uv-zoom' });
  for (const [k, t, l] of [[1.6, '+', 'Zoom in'], [1 / 1.6, '−', 'Zoom out']]) {
    const b = el('button', { type: 'button', textContent: t, onclick: () => glide(zoomBy(view, k, view.x + view.w / 2, view.y + view.h / 2)) });
    b.setAttribute('aria-label', l);
    zoom.append(b);
  }
  const backs = el('div', { className: 'uv-backs', role: 'group', hidden: true });
  backs.setAttribute('aria-label', 'Background');
  for (const [service, t] of BACKGROUNDS) backs.append(el('button', { type: 'button', textContent: t, onclick: () => { background = service; tiles.replaceChildren(); failed = 0; paint(); } }));
  const hint = el('p', { className: 'uv-hint' });
  hint.setAttribute('role', 'status');
  const source = el('p', { className: 'uv-source small' });
  // The same units by name: for the keyboard, and for areas too small to tap.
  const jump = el('select', { onchange: () => { if (jump.value !== '') { const u = units[jump.value]; if (!(u.on && isOn().length === 1)) choose(u); } } }, el('option', { value: '', textContent: 'Choose…' }), ...units.map((u, i) => [u, i]).sort((a, b) => a[0].label.localeCompare(b[0].label, 'en', { numeric: true })).map(([u, i]) => el('option', { value: String(i), textContent: u.label })));
  const jumpBox = el('label', { className: 'uv-jump' }, 'Go to unit ', jump);
  const frame = el('div', { className: 'uv-frame' }, svg, zoom, backs);
  const about = el('div', { className: 'uv-about', tabIndex: 0 });
  about.setAttribute('role', 'region');
  about.setAttribute('aria-label', 'Unit overview');
  const dialog = el('dialog', { className: 'uv' }, el('div', { className: 'uv-head' }, title, close), steps, el('div', { className: 'uv-body' }, el('div', { className: 'uv-map' }, frame, hint, jumpBox, source), about));
  dialog.setAttribute('aria-labelledby', 'uv-title');

  // ---- what is picked
  const isOn = () => units.filter((u) => u.on);
  const words = () => { const on = isOn(); return on.length === 1 ? on[0].label : `${on.length} ${/^[A-Z]+$/.test(main.term) ? main.term : main.term.toLowerCase()}s`; };
  let ofHunt = !!hunt;
  const first = units.filter((u) => u.on);
  const place = () => { for (const x of units) (x.on ? picked : shapes).append(x.path); }; // `units` is in drawing order
  function backToFirst() { ofHunt = !!hunt; for (const x of units) x.on = first.includes(x); place(); go(step === 'detail' ? 'unit' : step); }
  function choose(u) {
    if (u.on && isOn().length === 1) { go(step === 'state' ? 'unit' : 'detail'); return; }
    if (u.on && step === 'state') { go('unit'); return; }
    ofHunt = false;
    for (const x of units) x.on = x === u;
    place();
    go(step);
  }

  // ---- the overview: one part for each picked unit, filled in when it is opened
  let pro = null;
  let told = '';
  let drawSaves = () => {};
  function tell() {
    const on = isOn();
    const key = on.map((u) => `${u.key} ${u.id}`).join('|');
    if (told === key) return;
    told = key;
    about.scrollTop = 0;
    about.replaceChildren(...on.map((u, i) => {
      const body = el('div', { className: 'uv-over' });
      const part = el('details', { className: 'uv-part', open: i === 0 }, el('summary', {}, el('h3', { textContent: u.label })), el('p', { className: 'uv-save' }, el('button', { type: 'button', className: 'btn btn-sm btn-ghost', hidden: true }), el('span', { className: 'small', role: 'status' })), body);
      Object.assign(part.querySelector('.uv-save button').dataset, { saveUnit: u.id, layer: u.key });
      part.fill = () => { body.innerHTML = overviewHTML({ info: u.info, agency: u.agency, groups: huntsIn(hunts, u.key, u.id), pro, picked: hunt }); };
      part.addEventListener('toggle', () => { if (part.open && !body.childNodes.length) part.fill(); });
      if (!i) part.fill();
      return part;
    }));
    drawSaves();
  }
  // ---- "Save this unit": the preferred units of /points/
  openParty().then((party) => {
    const has = (b) => stateOf(party.doc(), slug).units.some((u) => u.layer === b.dataset.layer && u.unit === b.dataset.saveUnit);
    drawSaves = () => about.querySelectorAll('[data-save-unit]').forEach((b) => { b.hidden = false; b.setAttribute('aria-pressed', String(has(b))); b.textContent = has(b) ? 'Saved to my units' : 'Save this unit'; });
    about.addEventListener('click', (e) => {
      const b = e.target.closest('[data-save-unit]');
      if (!b) return;
      const on = !has(b);
      party.change((doc) => withUnit(doc, slug, { layer: b.dataset.layer, unit: b.dataset.saveUnit }, on), (r) => { b.nextElementSibling.textContent = r.ok ? '' : r.error; });
      drawSaves();
      if (on && !has(b)) b.nextElementSibling.textContent = `You can keep up to ${MAX_UNITS} units for a state.`;
    });
    drawSaves();
  });
  proFigures(slug, main.agency, main.harvestYear).catch(() => ({ state: 'failed' })).then((p) => {
    pro = p;
    for (const part of about.children) if (part.querySelector('.uv-over').childNodes.length) part.fill();
  });

  // ---- views
  let step = firstStep;
  let view = null;
  let full = null;
  let deepest = 1;
  let shape = 1;
  let background = BACKGROUNDS[0][0];
  let failed = 0;
  let loadedOne = false;
  let moved = false;
  const boxOf = (list) => list.reduce((a, u) => {
    u.box ||= u.path.getBBox();
    const [x, y] = [u.box.x + u.dx, u.box.y + u.dy];
    return { x0: Math.min(a.x0, x), y0: Math.min(a.y0, y), x1: Math.max(a.x1, x + u.box.width), y1: Math.max(a.y1, y + u.box.height) };
  }, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

  function measure() {
    const [w, h] = [svg.clientWidth || 600, svg.clientHeight || 400];
    shape = w / h;
    // The full view is the state plus a margin, in the frame's shape, so panning can reach every corner.
    full = fitView({ x0: 0, y0: 0, x1: W, y1: H }, shape, 1.05);
    deepest = full.w / (w / 4); // about a street map: four pixels to a unit of under 10 m
  }
  // clampView and zoomView count from the full view's corner.
  const inFull = (v, fn) => { const r = fn({ ...v, x: v.x - full.x, y: v.y - full.y }); return { x: r.x + full.x, y: r.y + full.y, w: r.w, h: r.w / shape }; };
  const keepIn = (v) => inFull(v, (q) => clampView(q, full));
  const zoomBy = (v, k, px, py) => inFull(v, (q) => zoomView(q, full, k, px - full.x, py - full.y, deepest));
  const viewOf = (key) => {
    if (key === 'state') return full;
    const v = fitView(boxOf(isOn()), shape, key === 'unit' ? 1.9 : 1.15, 400);
    return v.w >= full.w ? full : keepIn(v);
  };

  let raf = 0;
  function glide(to) {
    cancelAnimationFrame(raf);
    if (calm || !view) { view = to; paint(); return; }
    const from = view;
    const t0 = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - t0) / 550);
      const s = 1 - (1 - t) ** 3;
      // The size changes by the same factor each moment, so a long zoom looks even.
      const w = from.w * (to.w / from.w) ** s;
      const p = to.w === from.w ? s : (w - from.w) / (to.w - from.w);
      view = { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p, w, h: w / shape };
      paint(t < 1);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function paint(moving = false) {
    svg.setAttribute('viewBox', [view.x, view.y, view.w, view.h].map((n) => n.toFixed(2)).join(' '));
    const per = view.w / (svg.clientWidth || 600);
    for (const u of units) {
      let size = labelSize(u.room, u.short, per);
      if (!size && u.on && isOn().length < 6) size = 13 * per; // the picked unit always has its number
      u.text.setAttribute('visibility', size ? 'visible' : 'hidden');
      if (size) u.text.setAttribute('font-size', (u.on ? Math.max(size, 14 * per) : size).toFixed(2));
    }
    // A small unit is hard to find on the whole state, so it gets a ring.
    const b = boxOf(isOn());
    const wide = Math.max(b.x1 - b.x0, b.y1 - b.y0) / per;
    const ringOn = step === 'state' && wide < 60;
    ring.setAttribute('visibility', ringOn ? 'visible' : 'hidden');
    if (ringOn) { ring.setAttribute('cx', (b.x0 + b.x1) / 2); ring.setAttribute('cy', (b.y0 + b.y1) / 2); ring.setAttribute('r', (wide / 2 + 16) * per); }
    if (step === 'detail' && !moving) paintTiles();
  }

  function paintTiles() {
    for (const [i, b] of [...backs.children].entries()) b.setAttribute('aria-pressed', String(BACKGROUNDS[i][0] === background));
    const want = tilesFor(view, [ox, oy], svg.clientWidth || 600, background);
    const have = new Map([...tiles.children].map((t) => [t.dataset.k, t]));
    const need = new Set(want.map(([k]) => k));
    let waiting = 0;
    // Tiles of the last view stay under the new ones until those have loaded.
    const settle = () => { waiting -= 1; if (waiting <= 0) for (const [k, t] of have) if (!need.has(k)) t.remove(); };
    for (const [k, href, x, y, size] of want) {
      if (have.has(k)) continue;
      const t = draw('image', { x, y, width: size * 1.002, height: size * 1.002, preserveAspectRatio: 'none' });
      t.dataset.k = k;
      waiting += 1;
      t.addEventListener('load', () => { loadedOne = true; settle(); });
      t.addEventListener('error', () => { t.remove(); failed += 1; settle(); if (!loadedOne) say(); });
      t.setAttribute('href', href);
      tiles.append(t);
    }
    if (!waiting) { waiting = 1; settle(); }
  }

  function say() {
    const on = isOn();
    const what = words();
    title.textContent = ofHunt ? `${name}: ${what}` : what;
    stepBtn.state.textContent = main.name;
    stepBtn.unit.textContent = on.length === 1 ? (on[0].label.length > 22 ? `${main.term} ${on[0].short}`.replace(/^(\w+) \1 /, '$1 ') : on[0].label) : `${on.length} ${/^[A-Z]+$/.test(main.term) ? main.term : main.term.toLowerCase()}s`;
    stepBtn.detail.textContent = 'Detailed map';
    for (const [k, b] of Object.entries(stepBtn)) b.setAttribute('aria-pressed', String(k === step));
    svg.setAttribute('aria-label', step === 'state' ? `Map of ${main.name} with ${what} picked out` : step === 'unit' ? `${what} and the units around it` : `Detailed map of ${what}`);
    hint.replaceChildren();
    if (step === 'state') hint.append(`${what} ${on.length === 1 ? 'is' : 'are'} in orange. Tap ${on.length === 1 ? 'it' : 'them'} to move closer.`);
    else if (step === 'unit') hint.append(`Tap a unit around it to see that one instead, or open the detailed map.`);
    else if (failed && !loadedOne) hint.append('The detailed background didn’t load, so only the unit lines are shown. Check your connection and try again.');
    else hint.append('Zoom in for roads, creeks and names. This map isn’t proof of public land or legal access.');
    if (hunt && !ofHunt) hint.append(' ', el('button', { type: 'button', className: 'btn btn-sm btn-ghost btn-ghost-dark', textContent: 'Back to this hunt’s units', onclick: backToFirst }));
    jump.value = on.length === 1 ? String(units.indexOf(on[0])) : '';
    const about = main.tolerance > 200 ? `Lines are simplified and can be off by ${main.tolerance} m or more` : `Lines are simplified (by up to ${Math.round(main.tolerance)} m)`;
    source.replaceChildren(`${about}, for planning only, not a legal boundary. A hunt can be open in only part of a unit. Outlines: `, el('a', { href: main.url, rel: 'noopener', textContent: main.title }), `, ${main.agency}${main.dated ? `, ${main.dated}` : ''}.${step === 'detail' ? ' Background: USGS The National Map.' : ''}`);
  }

  function go(next) {
    step = next;
    dialog.dataset.step = step;
    backs.hidden = step !== 'detail';
    if (step !== 'detail') tiles.replaceChildren();
    say();
    tell();
    glide(viewOf(step));
  }

  // ---- moving by hand
  const at = (x, y) => { const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
  const set = (v) => { cancelAnimationFrame(raf); view = v; paint(); };
  svg.addEventListener('wheel', (e) => { e.preventDefault(); set(zoomBy(view, Math.exp(-e.deltaY * 0.002), ...at(e.clientX, e.clientY))); }, { passive: false });
  svg.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const s = view.w / 6;
    const by = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
    if (by) set(keepIn({ ...view, x: view.x + by[0], y: view.y + by[1] }));
    else if (e.key === '+' || e.key === '=') zoom.children[0].click();
    else if (e.key === '-') zoom.children[1].click();
    else return;
    e.preventDefault();
  });
  const down = new Map();
  svg.addEventListener('pointerdown', (e) => { if (e.button) return; if (!down.size) moved = false; down.set(e.pointerId, [e.clientX, e.clientY, e.clientX, e.clientY]); });
  const move = (e) => {
    const p = down.get(e.pointerId);
    if (!p) return;
    const q = [...down].filter(([id]) => id !== e.pointerId).map(([, o]) => o)[0];
    if (q) {
      const was = Math.hypot(p[0] - q[0], p[1] - q[1]);
      const now = Math.hypot(e.clientX - q[0], e.clientY - q[1]);
      if (was > 0 && now > 0) set(zoomBy(view, now / was, ...at((e.clientX + q[0]) / 2, (e.clientY + q[1]) / 2)));
      moved = true;
    } else if (moved || Math.hypot(e.clientX - p[2], e.clientY - p[3]) > 6) {
      moved = true;
      const [a, b] = [at(p[0], p[1]), at(e.clientX, e.clientY)];
      set(keepIn({ ...view, x: view.x + a[0] - b[0], y: view.y + a[1] - b[1] }));
    }
    [p[0], p[1]] = [e.clientX, e.clientY];
  };
  const up = (e) => down.delete(e.pointerId);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);

  const sized = new ResizeObserver(() => { if (!svg.clientWidth) return; measure(); cancelAnimationFrame(raf); view = null; go(step); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    cancelAnimationFrame(raf);
    sized.disconnect();
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    dialog.remove();
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  dialog.showModal();
  measure();
  go(step);
  sized.observe(svg);
}
