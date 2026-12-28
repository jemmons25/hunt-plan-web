// What a hunter keeps for one state on /points/: preferred hunts, preferred units, who each is for, and the party with
// that state's own rules (people.js). Drawn into the [data-keep] slot of each state's card (src/dashboard-pages.mjs).
import { esc, titleCase, toast } from './lib.js';
import { huntPicker, publicFile, savedIdOf } from './hunt-picker.js';
import { toggleSaved } from './hunt-saves.js';
import { savedHunt } from './dashboard-lib.js';
import { ANIMALS, boxesFor } from './my-hunter.js';
import { speciesMatches, words } from './my-hunter-ui.js';
import { licenseSet } from './point-types.js';
import { andList, isFor, membersOf, partyResult, peopleOf, residencyOf, stateOf, toggleWho, withHuntWho, withState, withUnit, withUnitWho } from './people.js';

const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const animal = (k) => (ANIMALS.find(([x]) => x === k) || [k, words(k)])[1];

/** One line per animal: what the state's rule makes of this party. → [{ label, r }] */
export function partyLines(state, facts, members, species, E, today, home = null) {
  const lines = [];
  const seen = new Set();
  const put = (label, r) => { const k = `${label}|${r.reason || r.points}`; if (!seen.has(k)) { seen.add(k); lines.push({ label, r }); } };
  if (facts.hasPoints) {
    const boxes = boxesFor(facts, { home, species, points: {} }, species, speciesMatches, today);
    for (const b of boxes) {
      const id = b.system.system_id;
      const twice = boxes.filter((x) => x.species === b.species).length > 1;
      // Youth, senior, disabled and master hunter categories: only when someone in the party entered points there.
      if (b.special && !members.some((h) => typeof (((h.points || {})[state.st] || {})[id] || {})[b.species] === 'number')) continue;
      // A box for one license or category: the party rule is printed for the system it belongs to.
      const per = licenseSet(state.st, id);
      const type = per && id === per.id ? per.types.find((x) => x.key === b.species) : null;
      const animalOf = type ? type.animal : b.species;
      const label = b.label || `${b.species ? words(b.species) : b.system.label || words(b.system.agency_name)}${twice && b.species ? `, ${(b.system.label || b.system.agency_name).toLowerCase()}` : ''}`;
      put(label, partyResult(state, members, { system: type ? per.system : id, species: animalOf, words: b.species || '', refs: [[id, b.species], [id, null]] }, E));
    }
  }
  // Drawings without points: only the party's size and who is in it count.
  const covered = (k) => state.systems.some((s) => !['none', 'other'].includes(s.kind) && s.species.some((x) => speciesMatches(x, k)) && (s.res === 'both' || members.every((h) => (residencyOf(h, state.st) === 'R') === (s.res === 'resident'))));
  for (const k of species.length ? species : ANIMALS.map(([x]) => x)) {
    if (covered(k)) continue;
    const r = partyResult(state, members, { system: null, species: k, refs: [] }, E);
    if (r.ok !== null || r.noSize || /home state/.test(r.reason)) put(animal(k), r);
  }
  return lines;
}

const METHOD = { lowest: 'the lowest in the party', average: 'the average, not rounded', average_rounded: 'the average, rounded', average_truncated: 'the average, rounded down' };
function resultHTML({ label, r }) {
  const worked = r.ok && r.each.length ? ` <span class="small">${esc(r.each.map((x) => `${x.name} ${x.points}`).join(', '))}: ${METHOD[r.method] || 'the state’s own method'}.${r.note ? ` ${esc(r.note)}` : ''}</span>` : '';
  const said = r.ok ? (r.points === null ? 'Your party can apply together.' : `You apply with <b>${r.points}</b> ${r.points === 1 ? 'point' : 'points'}.`) : esc(r.reason);
  return `<li class="${r.ok ? 'is-ok' : r.ok === false ? 'is-no' : 'is-open'}"><strong>${esc(label)}</strong> <span>${said}${worked}</span></li>`;
}

/**
 * Wires one card. ctx: { facts (this state's entry in dash.json), states, store, party (people-ui openParty), saved
 * (loadSaved), rules (loadPartyRules or null), say(result), today, changed() }. → { draw(), open() }
 */
export function stateKeeps(slot, ctx) {
  const { facts } = ctx;
  const slug = facts.slug;
  let units = null; // names.json: { layers: [{ key, term, units: [[id, label, short]] }] }
  let hunts = null; // /data/compare/<slug>.json
  slot.innerHTML = `<details${facts.hasPoints ? '' : ' open'}><summary>Hunts, units and party <span class="small" data-sum></span></summary>
    <section aria-label="Preferred hunts, ${esc(facts.name)}"><h3>Preferred hunts</h3><ul class="keep-list" data-hunts></ul><div data-pick-hunt></div><p class="small"><a href="/hunts/?states=${esc(slug)}">Browse ${esc(facts.name)} hunts</a></p></section>
    <section aria-label="Preferred units, ${esc(facts.name)}"><h3>Preferred units</h3><ul class="keep-list" data-units></ul><form class="keep-add" data-add-unit></form></section>
    <section aria-label="Party, ${esc(facts.name)}"><h3>Party</h3><div data-party></div></section></details>`;
  const box = slot.querySelector('details');
  const at = (s) => slot.querySelector(s);
  const people = () => peopleOf(ctx.store.profile());
  const mine = () => stateOf(ctx.party.doc(), slug);
  const savedHere = () => [...ctx.saved.ids].map((id) => ({ id, h: savedHunt(id, ctx.states) })).filter((x) => x.h && x.h.slug === slug);

  const whoHTML = (who, name) => {
    const all = people();
    if (all.length < 2) return '';
    return `<div class="keep-who" role="group" aria-label="Who ${esc(name)} is for"><span class="small">For</span>${all.map((p) => `<button type="button" class="keep-chip" data-who="${esc(p.id)}" aria-pressed="${isFor(who, p.id)}">${esc(p.name)}</button>`).join('')}</div>`;
  };
  const item = (attr, title, sub, links, who, name) => `<li ${attr}><div class="keep-item"><div>${title}${sub ? ` <span class="small">${sub}</span>` : ''}</div><div class="keep-links">${links}<button type="button" class="hp-link-btn" data-remove aria-label="Remove ${esc(name)}">Remove</button></div></div>${whoHTML(who, name)}</li>`;

  function drawHunts() {
    const list = savedHere();
    at('[data-hunts]').innerHTML = list.map(({ id, h }) => {
      const f = hunts && Object.entries(hunts.hunts).find(([code]) => code.toUpperCase() === h.code.toUpperCase());
      const [number, , name, sp] = f ? f[1] : [h.code, null, '', null];
      const kind = f && hunts.species[sp] ? titleCase(hunts.species[sp]) : '';
      return item(`data-hunt="${esc(id)}"`, `<a href="${esc(h.href)}"><b>${esc(number)}</b></a>`, esc([kind, name !== number ? name : ''].filter(Boolean).join(' · ')), '', ctx.party.doc().hunts[id], `hunt ${number}`);
    }).join('') || '<li class="small">None yet. Add one by its number, or press Save on any hunt.</li>';
  }
  const labelOf = (u) => { const l = units && units.layers.find((x) => x.key === u.layer); const x = l && l.units.find(([id]) => id === u.unit); return x ? { label: x[1], short: x[2] } : { label: `Unit ${u.unit}`, short: u.unit }; };
  const layerName = (key) => words(key.replace(/-/g, ' '));
  function drawUnits() {
    const list = mine().units;
    const many = units && units.layers.length > 1;
    at('[data-units]').innerHTML = list.map((u) => {
      const { label, short } = labelOf(u);
      return item(`data-layer="${esc(u.layer)}" data-unit="${esc(u.unit)}"`, `<b>${esc(label)}</b>`, many ? esc(layerName(u.layer)) : '',
        `<a href="/${esc(slug)}/map/" data-unit-map="${esc(slug)}" data-layer="${esc(u.layer)}" data-unit="${esc(u.unit)}">Map</a><a href="/hunts/?${esc(String(new URLSearchParams({ states: slug, unit: short })))}">Hunts</a>`, u.who, label);
    }).join('') || '<li class="small">None yet.</li>';
  }
  function drawUnitForm() {
    const form = at('[data-add-unit]');
    if (!units) { form.innerHTML = '<p class="small">The list of units could not be loaded. Reload the page to try again.</p>'; return; }
    const layers = units.layers;
    const now = (form.elements.layer && form.elements.layer.value) || layers[0].key;
    const layer = layers.find((l) => l.key === now) || layers[0];
    form.innerHTML = `${layers.length > 1 ? `<label>Units for<select name="layer">${layers.map((l) => `<option value="${esc(l.key)}"${l === layer ? ' selected' : ''}>${esc(layerName(l.key))}</option>`).join('')}</select></label>` : ''}
      <label>Unit<select name="unit"><option value="">Choose…</option>${layer.units.map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join('')}</select></label>
      <button type="submit" class="btn btn-sm hp-btn-quiet">Add unit</button>`;
  }

  function drawParty() {
    const el = at('[data-party]');
    const all = people();
    const s = mine();
    const lines = ctx.rules ? ctx.rules.doc.states[slug] : null;
    const says = lines && lines.lines.length ? `<details class="keep-rules"><summary>${esc(facts.name)}’s party rules</summary><ul>${lines.lines.map((l) => `<li>${esc(l.t)}</li>`).join('')}</ul><p class="small"><a href="/draw-systems/${esc(slug)}/">The agency’s own words</a></p></details>` : '';
    if (all.length < 2) { el.innerHTML = `<p class="small">Add another person to see how ${esc(facts.name)} treats your party.</p><p><button type="button" class="btn btn-sm hp-btn-quiet" data-add-person>Add a person</button></p>${says}`; return; }
    const members = membersOf(ctx.store.profile(), ctx.party.doc(), slug);
    const c = ctx.store.choices();
    let body = '';
    if (members.length < 2) body = '<p class="small">Pick two or more people who apply together.</p>';
    else if (!lines) body = '<p class="callout hp-warn">The party rules could not be loaded. Reload the page to try again.</p>';
    else if (s.on) {
      const list = partyLines(lines, facts, members, c.species, ctx.rules.E, ctx.today, c.home || null);
      body = `${members.some((h) => h.id === ctx.active()) ? '' : `<p class="small">${esc(all.find((p) => p.id === ctx.active()).name)} is not in this party, so the site shows their own figures.</p>`}${list.length ? `<ul class="keep-results">${list.map(resultHTML).join('')}</ul>` : `<p class="small">HuntPlan has no party rule from ${esc(lines.agency)} for these animals.</p>`}`;
    } else body = `<p class="small">Off: draw figures are for one hunter. Turn it on to use ${esc(facts.name)}’s rules for ${esc(andList(members.map((h) => h.name)))} in the Hunt Explorer, search, compare and hunt pages.</p>`;
    el.innerHTML = `<div class="keep-who" role="group" aria-label="Who applies together in ${esc(facts.name)}"><span class="small">Together</span>${all.map((p) => `<button type="button" class="keep-chip" data-member="${esc(p.id)}" aria-pressed="${s.members.includes(p.id)}">${esc(p.name)}</button>`).join('')}</div>
      ${members.length > 1 ? `<p><button type="button" class="btn btn-sm keep-on" data-rules aria-pressed="${s.on}">${s.on ? 'Party rules on' : 'Use party rules'}</button></p>` : ''}<div aria-live="polite">${body}</div>${says}`;
  }
  function drawSum() {
    const s = mine();
    const [h, u] = [savedHere().length, s.units.length];
    at('[data-sum]').textContent = [h && count(h, 'hunt'), u && count(u, 'unit'), s.members.length > 1 && (s.on ? 'party rules on' : `party of ${s.members.length}`)].filter(Boolean).join(', ');
  }
  /** Redraws the parts, keeping the focus on the control that was pressed. */
  function draw() {
    const f = slot.contains(document.activeElement) ? document.activeElement : null;
    const li = f && f.closest('li');
    const same = f && ['data-who', 'data-member', 'data-rules'].map((a) => (f.hasAttribute(a) ? `${li ? (li.dataset.hunt ? `[data-hunt="${CSS.escape(li.dataset.hunt)}"] ` : `[data-units] [data-unit="${CSS.escape(li.dataset.unit || '')}"][data-layer="${CSS.escape(li.dataset.layer || '')}"] `) : ''}[${a}="${CSS.escape(f.getAttribute(a))}"]` : '')).find(Boolean);
    drawSum();
    if (!box.open) return;
    drawHunts(); drawUnits(); drawParty();
    if (same) { const el = slot.querySelector(same); if (el) el.focus({ preventScroll: true }); }
  }

  let filled = false;
  async function fill() {
    if (filled) return;
    filled = true;
    huntPicker(at('[data-pick-hunt]'), { states: ctx.states, only: slug, label: 'Add a hunt by its number or name', example: 'Number or name', onPick: async ({ code, number }) => {
      const id = await savedIdOf(slug, code);
      if (!id) return 'That hunt could not be saved. Try again.';
      if (ctx.saved.ids.has(id)) return `${number} is already in your list.`;
      const r = await toggleSaved(ctx.saved, id);
      if (!r.ok) return r.error;
      if (!hunts) hunts = await publicFile(`/data/compare/${slug}.json`);
      draw();
      return `${number} saved ${r.account ? 'to your account' : 'in this browser'}.`;
    } });
    draw();
    [units, hunts] = await Promise.all([publicFile(`/data/maps/view/${slug}/names.json`), savedHere().length ? publicFile(`/data/compare/${slug}.json`) : null]);
    drawUnitForm();
    draw();
  }
  box.addEventListener('toggle', () => { if (box.open) { fill(); draw(); } });
  const change = (fn) => { ctx.party.change(fn, ctx.say); draw(); };

  slot.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-add-unit]');
    if (!form) return;
    e.preventDefault();
    const unit = form.elements.unit.value;
    const layer = form.elements.layer ? form.elements.layer.value : units.layers[0].key;
    if (!unit) { form.elements.unit.focus(); return; }
    if (mine().units.some((u) => u.layer === layer && u.unit === unit)) { toast('That unit is already in your list.'); return; }
    const before = mine().units.length;
    change((doc) => withUnit(doc, slug, { layer, unit }));
    if (mine().units.length === before) toast(`You can keep up to ${before} units for a state.`, 'error');
    form.elements.unit.value = '';
  });
  slot.addEventListener('change', (e) => { if (e.target.name === 'layer') { drawUnitForm(); at('[name=layer]').focus(); } });
  slot.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const li = b.closest('li[data-hunt], li[data-unit]');
    const unit = li && li.dataset.unit !== undefined ? { layer: li.dataset.layer, unit: li.dataset.unit } : null;
    if (b.matches('[data-add-person]')) ctx.addPerson();
    else if (b.matches('[data-rules]')) change((doc) => withState(doc, slug, { on: !stateOf(doc, slug).on }));
    else if (b.matches('[data-member]')) {
      const id = b.dataset.member;
      change((doc) => { const s = stateOf(doc, slug); const known = people().map((p) => p.id); const members = (s.members.includes(id) ? s.members.filter((x) => x !== id) : [...s.members, id]).filter((x) => known.includes(x)); return withState(doc, slug, { members, on: s.on && members.length > 1 }); });
    } else if (b.matches('[data-who]')) {
      const all = people().map((p) => p.id);
      const who = unit ? mine().units.find((u) => u.layer === unit.layer && u.unit === unit.unit).who : ctx.party.doc().hunts[li.dataset.hunt] || [];
      const next = toggleWho(who, b.dataset.who, all);
      if (next.length === who.length && next.every((x) => who.includes(x)) && who.length) toast('Keep at least one person, or press Remove.');
      change((doc) => (unit ? withUnitWho(doc, slug, unit, next) : withHuntWho(doc, li.dataset.hunt, next)));
    } else if (b.matches('[data-remove]')) {
      const section = b.closest('section');
      if (unit) change((doc) => withUnit(doc, slug, unit, false));
      else {
        b.disabled = true;
        const r = await toggleSaved(ctx.saved, li.dataset.hunt);
        if (!r.ok) { b.disabled = false; toast(r.error, 'error'); return; }
        change((doc) => withHuntWho(doc, li.dataset.hunt, []));
      }
      const next = section.querySelector('input, select');
      if (next) next.focus({ preventScroll: true });
    }
  });
  if (box.open) fill(); else drawSum();
  return { draw, open: () => { box.open = true; } };
}
