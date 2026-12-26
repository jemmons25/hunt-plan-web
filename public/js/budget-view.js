// The budget: the full page at /budget/ (public/js/budget.js) and the card on /dashboard/ (initDashBudget). It reads what
// the hunter already keeps (saved hunts, the planner's hunts, Five-Year Plans, hunters and home states) and adds its own
// choices in localStorage hp.budget. No price is worked out here: budget-core.js and costs.js do that.
import { api, esc, listFrom, signInHref, titleCase, toast } from './lib.js';
import { chartCard } from './charts.js';
import { dollars } from './costs.js';
import { savedHunt, planLines } from './dashboard-lib.js';
import { importOffer, loadSaved, localNote, SAVED_EVENT, toggleSaved } from './hunt-saves.js';
import { huntPicker, publicFile } from './hunt-picker.js';
import { homeSelect, openStore, savedWords } from './my-hunter-ui.js';
import { costBar, costKey } from './compare-view.js';
import { BUDGET_KEY, collectHunts, figure, limitWords, needsLicenseNote, pointOffers, readLimit, readSettings, yearBudget } from './budget-core.js';

const WHO = { R: 'resident', NR: 'nonresident' };
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

/** The model behind both views: loads everything once, works the year out again on every change. */
async function openBudget(states, opened) {
  const { store, me, problem } = opened || await openStore();
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const abbr = Object.fromEntries(states.map((s) => [s.slug, s.abbr || s.st]));
  let settings = readSettings(get(BUDGET_KEY));
  let saves = null;
  let plans = [];
  const failed = [];
  const docs = {};
  const facts = {};

  const hunters = () => {
    const p = store.profile();
    const all = (p && Array.isArray(p.hunters) ? p.hunters : []).filter((h) => h && h.id).map((h, i) => ({ ...h, name: h.name || `Hunter ${i + 1}` }));
    return all.length ? all : [{ id: 'me', name: 'Me', home_state: null }];
  };
  const residency = (hunter, slug) => {
    if (hunter.nonresident_alien) return 'NR';
    if (hunter.home_state) return hunter.home_state === abbr[slug] ? 'R' : 'NR';
    const said = hunter.id === hunters()[0].id ? get('hp.residency') : null;
    return said === 'R' || said === 'NR' ? said : null;
  };
  async function need(slugs) {
    await Promise.all(slugs.filter((s) => bySlug[s]).map(async (s) => {
      if (!docs[s]) { const d = await publicFile(`/data/w/${s}/costs.json`); if (d) docs[s] = d; else if (!failed.includes(s)) failed.push(s); }
      if (!facts[s]) { const f = await publicFile(`/data/compare/${s}.json`); if (f) facts[s] = f; }
      if (docs[s] && failed.includes(s)) failed.splice(failed.indexOf(s), 1);
    }));
  }
  const planner = () => ((store.profile() || {}).saved_hunts || []);
  async function load() {
    saves = await loadSaved();
    if (me) { const r = await api('/api/plans'); plans = r.ok ? planLines(listFrom(r.data, 'plans'), new Date().getFullYear()) : []; }
    const st = planner().map((x) => states.find((s) => (s.abbr || s.st) === String(x.record_id || '').slice(0, 2))).filter(Boolean).map((s) => s.slug);
    await need([...new Set([...[...saves.ids].map((id) => savedHunt(id, states)).filter(Boolean).map((h) => h.slug), ...st, ...plans.flatMap((p) => p.apps.map((a) => a.id.replace(/-\d{4}-.*$/, ''))), ...settings.points.map((p) => p.state)])]);
  }
  function work() {
    const records = {};
    for (const [slug, d] of Object.entries(docs)) records[d.st] = { slug, codes: Object.fromEntries(Object.entries(d.hunts).filter(([, v]) => v[1]).map(([code, v]) => [v[1], code])) };
    const people = hunters();
    const hunts = collectHunts({ saved: [...saves.ids], planner: planner(), plans, records, hunters: people });
    return { ...yearBudget({ hunts, hunters: people, docs, residency, settings }), hunts, people };
  }
  /** A hunt's number and name from the public list. */
  const nameOf = (state, code) => {
    const f = facts[state] && facts[state].hunts[code];
    return f ? { number: f[0], name: f[2], species: facts[state].species[f[3]] || '' } : { number: code.toUpperCase(), name: '', species: '' };
  };
  return {
    store, me, problem, load, work, need, nameOf, residency, hunters, docs, failed, states, bySlug,
    settings: () => settings,
    saves: () => saves,
    set(change) {
      settings = { ...settings, ...change };
      try { localStorage.setItem(BUDGET_KEY, JSON.stringify(settings)); } catch { toast('This browser is blocking storage, so this lasts only until you leave the page.', 'error'); }
    },
    limit() { if (settings.limit !== null) return settings.limit; const p = ((store.profile() || {}).preferences || {}).budget_per_year; return typeof p === 'number' && p > 0 ? p : null; },
  };
}

/* -------------------------------------------------------------- pieces -- */

const tile = (label, m, say, cls = '') => `<div class="bud-tile${cls}"><dt>${label}</dt><dd><strong>${esc(figure(m))}</strong><span class="small">${say}</span></dd></div>`;
const tiles = (m) => `<dl class="bud-tiles">
  ${tile('Cost to apply', m.apply, 'Licenses, permits and application fees, without tags')}
  ${tile('Pay up front', m.upfront, 'Licenses, fees and any tag price charged when you apply')}
  ${tile('Comes back', m.back, 'Refunded for the hunts you don’t draw')}
  ${tile('Lost if you draw nothing', m.lost, 'Licenses and fees you don’t get back')}
  ${tile('If you draw everything', m.all, 'The whole year, every tag included', ' is-total')}
</dl>`;
/** Money that is neither lost nor refunded: points and tags bought outright. */
const keptNote = (Y) => { const k = Y.parts.find((p) => p.key === 'kept'); return k ? `<p class="small">${esc(dollars(k.amount))} of the up-front money buys things that need no drawing: points, or tags and their licenses. You keep them either way.</p>` : ''; };
const limitBox = (limit, m) => {
  const w = limitWords(limit, m);
  const icon = { over: '!', maybe: '?', under: '✓', none: '' }[w.state];
  return `<div class="bud-limit is-${w.state}"><label for="bud-limit">My limit for the year</label><span class="bud-money"><span aria-hidden="true">$</span><input id="bud-limit" type="text" inputmode="decimal" maxlength="10" autocomplete="off" value="${limit ?? ''}" placeholder="1500"></span>
    <p class="bud-say" role="status">${icon ? `<b aria-hidden="true">${icon}</b> ` : ''}${esc(w.text)}</p></div>`;
};
const WHEN = { 'with application': 'Charged when you apply', 'only if drawn': 'Charged only if you draw', 'at purchase': 'Paid when you buy it', 'not stated': 'When it is charged isn’t recorded' };

function stateChart(B, Y, open) {
  const top = Math.max(0, ...Y.states.map((s) => s.all.value));
  if (!top) return '';
  const many = Y.people.length > 1;
  const point = (code) => { const p = Y.points.find((x) => x.code === code); return p ? `${titleCase(p.species || '')} point`.trim() : null; };
  const rows = Y.states.map((s) => {
    const who = [...new Set(s.lines.map((l) => l.hunter))];
    const agency = (B.docs[s.slug] || {}).agency || 'The agency';
    return `<details data-state="${esc(s.slug)}"${open.has(s.slug) ? ' open' : ''}><summary><span class="cmp-row-name">${esc(B.bySlug[s.slug].name)}</span><strong class="cb-total">${esc(figure(s.all))}</strong>${costBar(s.parts, top, !s.all.sure)}</summary>
    <div class="cb-open-body">${who.map((id) => {
      const h = Y.people.find((x) => x.id === id);
      const mine = s.lines.filter((l) => l.hunter === id);
      const yearly = mine.some((l) => l.once_per_year && !(l.item === 'license' && l.species));
      return `${many ? `<h3>${esc(h.name)} <span class="small">${WHO[B.residency(h, s.slug)] || ''}</span></h3>` : `<p class="small">${esc(titleCase(WHO[B.residency(h, s.slug)] || ''))} prices from ${esc(agency)}.</p>`}
      <table class="cost-table"><tbody>${mine.map((l) => { const back = l.when === 'only if drawn' || !l.drawn ? '' : l.refundable === true ? ' · refunded if you don’t draw' : l.refundable === false ? ' · not refunded' : ''; const uses = l.for.map((c) => point(c) || B.nameOf(s.slug, c).number); return `<tr${l.owned ? ' class="is-owned"' : ''}><th scope="row">${esc(l.name)}<span class="cost-sub">${esc(`${l.owned ? 'You have it. ' : ''}${l.for.length > 1 ? `Counted once for ${list(uses)}` : `For ${uses[0]}`} · ${!l.drawn && l.when === 'with application' ? 'Paid when you buy it' : WHEN[l.when] || ''}${back}${l.year ? ` · ${l.year} price` : ''}`)}</span></th><td>${l.amount === null ? 'Not known' : l.owned ? '$0' : esc(dollars(l.amount))}</td></tr>`; }).join('')}</tbody></table>
      ${yearly ? `<label class="cost-check"><input type="checkbox" data-own="${esc(`${id}|${s.slug}`)}"${B.settings().own[`${id}|${s.slug}`] ? ' checked' : ''}> ${many ? `${esc(h.name)} already has` : 'I already have'} this year’s ${esc(B.bySlug[s.slug].name)} license</label>` : ''}`;
    }).join('')}</div></details>`;
  }).join('');
  return chartCard({ title: 'By state, if you draw everything', level: 'h2', sub: 'Tap a state to see every fee in it.', cls: 'bud-states', body: `${costKey(Y.states.map((s) => s.parts), Y.states.some((s) => !s.all.sure))}<div class="cb-list">${rows}</div>`, note: 'A license is counted once a year for each hunter, even when several hunts need it.' });
}

function unknownBox(B, Y) {
  const items = Y.unknown.map((u) => { const p = Y.points.find((x) => x.code === u.code); const n = p ? null : B.nameOf(u.state, u.code); return `<li><strong>${esc(B.bySlug[u.state].name)} ${esc(p ? `${titleCase(p.species || '')} point` : n.number)}</strong> ${esc(u.reason)}</li>`; });
  return items.length ? `<section class="bud-box" aria-labelledby="bud-unk"><h2 id="bud-unk">Prices we don’t have</h2><p>These are <strong>not</strong> counted as zero. The real total is higher. Check them with the agency.</p><ul class="bud-list">${[...new Set(items)].join('')}</ul></section>` : '';
}

function huntsBox(B, Y) {
  const many = Y.people.length > 1;
  const s = B.settings();
  if (!Y.hunts.length) return '<section class="bud-box" aria-labelledby="bud-h"><h2 id="bud-h">Hunts in this budget</h2><p>No hunts yet. Add one below by its number, press Save on any hunt page, or add hunts in the <a href="/plan/">planner</a>.</p></section>';
  const FROM = { saved: 'Saved', planner: 'In your planner', five: 'In your Five-Year Plan' };
  const rows = [...Y.hunts].sort((a, b) => a.state.localeCompare(b.state) || a.code.localeCompare(b.code, 'en', { numeric: true })).map((h) => {
    const n = B.nameOf(h.state, h.code);
    const mine = Y.rows.filter((r) => r.hunt === h);
    const off = !!s.out[h.key];
    const says = mine.map((r) => {
      const name = many ? `${r.hunter.name}: ` : '';
      if (r.role === 'out') return null;
      if (r.role === 'home') return `${name}needs a home state before it can be priced`;
      if (r.role === 'nodata') return `${name}HuntPlan has no fees for this hunt number this year`;
      if (r.role === 'closed') return r.cost.unknown.some((u) => /cancelled/.test(u.reason)) ? `${name}this hunt is cancelled, so not counted` : `${name}not open to ${WHO[r.residency]}s, so not counted`;
      if (r.role === 'choice') return `${name}another choice on the same application, so not added again`;
      return `${name}${r.cost.total === null ? (r.cost.listed ? `${dollars(r.cost.listed)} or more on its own` : 'price not known') : `${dollars(r.cost.total)} on its own`}${r.youthHunt ? ', at youth prices because this is a youth hunt' : ''}`;
    }).filter(Boolean).map((t) => t[0].toUpperCase() + t.slice(1));
    const on = s.who[h.key] || h.hunters;
    return `<li class="bud-hunt${off ? ' is-off' : ''}"><div><a href="/${esc(h.state)}/hunts/${encodeURIComponent(h.code)}/"><b>${esc(B.bySlug[h.state].name)} ${esc(n.number)}</b></a> <span class="small">${esc(titleCase(n.species))}${n.name && n.name !== n.number ? ` · ${esc(n.name)}` : ''} · ${h.from.map((f) => FROM[f]).join(', ')}</span>
      ${says.length ? `<span class="small bud-role">${esc(says.join('. '))}.</span>` : ''}
      ${many ? `<span class="bud-who" role="group" aria-label="Who applies for ${esc(n.number)}">${Y.people.map((p) => `<label class="hp-check"><input type="checkbox" data-who="${esc(h.key)}" value="${esc(p.id)}"${on.includes(p.id) ? ' checked' : ''}> ${esc(p.name)}</label>`).join('')}</span>` : ''}</div>
      <label class="hp-check bud-count"><input type="checkbox" data-count="${esc(h.key)}"${off ? '' : ' checked'}> Count it</label></li>`;
  }).join('');
  const groups = [...Y.groups].filter(([, l]) => l.length > 1).map(([key, l]) => {
    const apart = !!s.apart[key];
    const kind = l[0].cost.drawn;
    return `<li><p><strong>${esc(many ? `${l[0].hunter.name}: ` : '')}${esc(B.bySlug[l[0].hunt.state].name)} ${esc(list(l.map((r) => B.nameOf(r.hunt.state, r.hunt.code).number)))}</strong> are for the same animal in the same ${kind ? 'drawing' : 'season type'}. ${apart ? 'Each is counted.' : `Counted as ${kind ? 'choices on one application' : 'one tag'}: only the most costly one is added.`}</p>
      <button type="button" class="btn btn-sm hp-btn-quiet" data-apart="${esc(key)}">${apart ? `Count as one ${kind ? 'application' : 'tag'}` : 'Count each one'}</button></li>`;
  }).join('');
  return `<section class="bud-box" aria-labelledby="bud-h"><h2 id="bud-h">Hunts in this budget</h2><ul class="bud-hunts">${rows}</ul>${groups ? `<h3>Same animal, same drawing</h3><ul class="bud-list bud-groups">${groups}</ul>` : ''}</section>`;
}

const NOT_IN = `<section class="bud-box" aria-labelledby="bud-not"><h2 id="bud-not">What is not in these figures</h2><ul class="bud-list"><li>Travel, fuel, lodging, meat care, guides and gear.</li><li>Card and online service fees a state adds at checkout, unless its fee list is where they are printed.</li><li>Hunter education, habitat or access permits that HuntPlan has not tied to a hunt.</li><li>Points added on to an application, unless you add them here.</li></ul><p class="small">Prices are the agencies’ own, for the year shown beside each one. Next year’s prices can change. Confirm with the agency before you pay.</p></section>`;

/* ------------------------------------------------------------ the page -- */

const saveHuntId = (B, state, code) => {
  if (state !== 'oregon' && state !== 'idaho') return `w:${state}:${code}`;
  return null;
};
/** Oregon and Idaho saved ids hold the list's year. */
async function appId(state, code) {
  const idx = await publicFile('/data/index.json');
  const years = idx && idx.states && idx.states[state];
  return years && years.length ? `${state}-${Math.max(...years)}-${code}` : null;
}

export async function initBudgetPage(root) {
  const states = JSON.parse(root.dataset.states);
  const B = await openBudget(states);
  const dash = await publicFile('/data/w/dash.json');
  const open = new Set();
  let pick = { state: '', hunter: '', cost: '', species: '' };
  root.innerHTML = '<div data-offer hidden></div><div class="bud-top"></div><div class="bud-main"></div><section class="bud-box" aria-labelledby="bud-add"><h2 id="bud-add">Add a hunt</h2><div class="bud-picker"></div></section><section class="bud-box" aria-labelledby="bud-pt"><h2 id="bud-pt">Buying points only</h2><div class="bud-points"></div></section><div class="bud-end"></div>';
  const at = (s) => root.querySelector(s);
  await B.load();
  let Y = B.work();

  huntPicker(at('.bud-picker'), { states, label: 'Hunt number', onPick: async ({ state, code }) => {
    if (Y.hunts.some((h) => h.key === `${state}/${code}`)) return 'That hunt is already in your budget.';
    const id = saveHuntId(B, state, code) || await appId(state, code);
    const r = id ? await toggleSaved(B.saves(), id) : { ok: false, error: 'That hunt could not be saved. Try again.' };
    if (!r.ok) return r.error;
    await B.need([state]);
    draw();
    return `Added and saved ${r.account ? 'to your account' : 'in this browser'}.`;
  } });

  const animals = (slug, res) => {
    const s = dash && dash.states.find((x) => x.slug === slug);
    return [...new Set((s ? s.systems : []).filter((y) => { const r = (y.applies_to && y.applies_to.residency) || 'both'; return r === 'both' || r === WHO[res]; }).flatMap((y) => (y.applies_to && y.applies_to.species) || []))].sort();
  };
  function drawPoints() {
    const people = Y.people;
    const sells = states.filter((s) => s.hasPoints);
    const hunter = people.find((h) => h.id === pick.hunter) || people[0];
    const res = pick.state ? B.residency(hunter, pick.state) : null;
    const offers = pick.state && B.docs[pick.state] && res ? pointOffers(B.docs[pick.state], res) : [];
    const offer = offers.find((o) => o.cost_id === pick.cost) || offers[0];
    const kinds = offer ? (offer.species || animals(pick.state, res)) : [];
    const mine = Y.points.map((p, i) => {
      const price = p.cost ? (p.cost.total === null ? 'Price not published' : dollars(p.cost.total)) : p.wrong ? 'Not sold to this residency' : 'Choose a home state first';
      return `<li><span><b>${esc(B.bySlug[p.state].name)}</b> ${esc(titleCase(p.species || ''))}${people.length > 1 ? ` · ${esc(p.hunter.name)}` : ''}<span class="small">${esc(p.name)}: ${esc(price)}${p.cost && p.cost.withLicense ? ' with the license needed to buy it' : ''}</span></span><button type="button" class="hp-link-btn" data-drop="${i}">Remove<span class="visually-hidden"> ${esc(B.bySlug[p.state].name)} ${esc(p.species || '')} point</span></button></li>`;
    }).join('');
    const state = pick.state && B.bySlug[pick.state];
    at('.bud-points').innerHTML = `<p>No hunt this year, just building points? Add the point here. Alaska, Idaho and New Mexico have no points.</p>${mine ? `<ul class="bud-list bud-pts">${mine}</ul>` : ''}
      <div class="cmp-who-row"><label>State<select data-pt="state"><option value="">Choose…</option>${sells.map((s) => `<option value="${esc(s.slug)}"${s.slug === pick.state ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      ${people.length > 1 ? `<label>Hunter<select data-pt="hunter">${people.map((h) => `<option value="${esc(h.id)}"${h === hunter ? ' selected' : ''}>${esc(h.name)}</option>`).join('')}</select></label>` : ''}
      ${offers.length ? `<label>What you buy<select data-pt="cost">${offers.map((o) => `<option value="${esc(o.cost_id)}"${o === offer ? ' selected' : ''}>${esc(o.name)}: ${esc(dollars(o.amount) || 'price not published')}</option>`).join('')}</select></label>` : ''}
      ${kinds.length ? `<label>Animal<select data-pt="species">${kinds.map((k) => `<option${k === pick.species ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select></label>` : ''}
      ${offers.length ? '<button type="button" class="btn btn-sm btn-accent" data-add-point>Add point</button>' : ''}</div>
      ${state && !res ? `<p class="small">Choose ${people.length > 1 ? `${esc(hunter.name)}’s` : 'your'} home state first.</p>` : state && !B.docs[pick.state] ? `<p class="small">${esc(state.name)}’s prices could not be loaded.</p>` : state && !offers.length ? `<p class="small">${esc(state.name)}’s fee list in HuntPlan has no separate point price for ${WHO[res]}s.</p>` : state && needsLicenseNote(pick.state) ? `<p class="small">This is the point price only. Ask ${esc((B.docs[pick.state] || {}).agency || 'the agency')} if you also need a hunting license to buy it.</p>` : ''}`;
  }

  function draw() {
    Y = B.work();
    const m = Y.measures;
    const first = Y.people[0];
    const needHome = Y.rows.some((r) => r.role === 'home') || (!first.home_state && Y.hunts.length > 0);
    const others = [...new Set(Y.rows.filter((r) => r.role === 'home' && r.hunter !== first).map((r) => r.hunter.name))];
    const active = document.activeElement;
    const typing = active && active.id === 'bud-limit' ? active : null;
    const caret = typing && [typing.value, typing.selectionStart];
    at('.bud-top').innerHTML = `${B.problem ? `<p class="callout">${esc(B.problem)} Showing what is saved in this browser.</p>` : ''}
      ${needHome && !first.home_state ? `<div class="callout bud-home">${homeSelect('')}<p class="small" data-home-note>${Y.rows.some((r) => r.role === 'home') ? 'Residents and nonresidents pay different prices, so nothing is added up until you choose.' : 'Using the resident or nonresident choice you made on a hunt page for every state. Choose your home state to get each state right.'}</p></div>` : ''}
      ${others.length ? `<p class="callout">${esc(list(others))} ${others.length === 1 ? 'has' : 'have'} no home state, so ${others.length === 1 ? 'that part is' : 'those parts are'} not counted. <a href="/plan/">Add it in the planner</a>.</p>` : ''}
      ${B.failed.length ? `<p class="callout">Prices for ${esc(list(B.failed.map((s) => B.bySlug[s].name)))} could not be loaded. <button type="button" class="hp-link-btn" data-again>Try again</button></p>` : ''}
      ${Y.count ? `<section class="bud-box bud-sum" aria-label="The year">${tiles(m)}${keptNote(Y)}${limitBox(B.limit(), m)}</section>` : ''}`;
    if (caret) { const el = at('#bud-limit'); if (el) { el.value = caret[0]; el.focus(); el.setSelectionRange(caret[1], caret[1]); } }
    at('.bud-main').innerHTML = `${stateChart(B, Y, open)}
      ${Y.swaps.length ? `<p class="callout">${Y.swaps.map((w) => `We used one ${esc(w.name)} (${esc(dollars(w.amount))}) in ${esc(B.bySlug[w.state].name)}, because it covers both animals for less than two licenses.`).join(' ')}</p>` : ''}
      ${unknownBox(B, Y)}
      ${Y.hunters.length > 1 ? `<section class="bud-box" aria-labelledby="bud-each"><h2 id="bud-each">For each hunter</h2><div class="table-scroll" tabindex="0" role="region" aria-label="Costs for each hunter"><table class="table bud-each"><thead><tr><th scope="col">Hunter</th><th scope="col">To apply</th><th scope="col">Up front</th><th scope="col">Comes back</th><th scope="col">Lost if nothing is drawn</th><th scope="col">If everything is drawn</th></tr></thead><tbody>${Y.hunters.map((h) => `<tr><th scope="row">${esc(h.name)}</th><td>${esc(figure(h.apply))}</td><td>${esc(figure(h.upfront))}</td><td>${esc(figure(h.back))}</td><td>${esc(figure(h.lost))}</td><td>${esc(figure(h.all))}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
      ${huntsBox(B, Y)}`;
    at('.bud-end').innerHTML = `${NOT_IN}${B.me ? '<p class="small">Your limit, points and choices on this page are kept in this browser, on this device only.</p>' : `<p class="small">Everything here is kept in this browser, on this device only. <a href="${esc(signInHref())}">Sign in</a> to keep your saved hunts and hunters on every device.</p>`}`;
    drawPoints();
  }
  const focusAgain = (sel) => { const el = root.querySelector(sel); if (el) el.focus(); };
  const attr = (k, v) => `[${k}="${CSS.escape(v)}"]`;

  root.addEventListener('change', async (e) => {
    const t = e.target;
    const s = B.settings();
    if (t.matches('[data-home]')) {
      if (!t.value) return;
      B.store.change({ home: t.value }, (r) => { if (!r.ok) toast(savedWords(r, B.store.signedIn()), 'error'); });
      draw(); at('.bud-top').querySelector('a,button,input') && focusAgain('#bud-limit');
    } else if (t.matches('#bud-limit')) {
      const r = readLimit(t.value);
      t.toggleAttribute('aria-invalid', !r.ok);
      if (!r.ok) { root.querySelector('.bud-say').textContent = r.error; return; }
      B.set({ limit: r.value });
      if (document.activeElement === t) t.value = r.value ?? '';
      draw();
    } else if (t.matches('[data-count]')) { const k = t.dataset.count; const out = { ...s.out }; if (t.checked) delete out[k]; else out[k] = true; B.set({ out }); draw(); focusAgain(attr('data-count', k)); }
    else if (t.matches('[data-who]')) {
      const k = t.dataset.who;
      const ids = [...root.querySelectorAll(attr('data-who', k))].filter((x) => x.checked).map((x) => x.value);
      B.set({ who: { ...s.who, [k]: ids } }); draw(); focusAgain(`${attr('data-who', k)}${attr('value', t.value)}`);
    } else if (t.matches('[data-own]')) { const k = t.dataset.own; const o = { ...s.own }; if (t.checked) o[k] = true; else delete o[k]; B.set({ own: o }); draw(); focusAgain(attr('data-own', k)); }
    else if (t.matches('[data-pt]')) {
      const f = t.dataset.pt;
      pick[f] = t.value;
      if (f === 'state') { pick = { ...pick, cost: '', species: '' }; if (t.value) await B.need([t.value]); }
      if (f === 'hunter' || f === 'cost') pick.species = '';
      drawPoints(); focusAgain(attr('data-pt', f));
    }
  });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const s = B.settings();
    if (b.dataset.apart !== undefined) { const k = b.dataset.apart; const apart = { ...s.apart }; if (apart[k]) delete apart[k]; else apart[k] = true; B.set({ apart }); draw(); focusAgain(attr('data-apart', k)); }
    else if (b.matches('[data-add-point]')) {
      const v = (f) => { const el = root.querySelector(attr('data-pt', f)); return el ? el.value : ''; };
      const p = { state: v('state'), cost_id: v('cost'), species: v('species') || null, hunter: v('hunter') || Y.people[0].id };
      if (s.points.some((x) => x.state === p.state && x.cost_id === p.cost_id && x.species === p.species && x.hunter === p.hunter)) { toast('That point is already in your budget.'); return; }
      B.set({ points: [...s.points, p] }); draw(); focusAgain('[data-add-point]'); toast('Point added', 'success');
    } else if (b.dataset.drop !== undefined) { const x = Y.points[Number(b.dataset.drop)]; B.set({ points: s.points.filter((p) => !(p.state === x.state && p.cost_id === x.cost_id && (p.species || null) === (x.species || null) && (p.hunter === x.hunter.id || !p.hunter))) }); draw(); focusAgain('[data-pt="state"]'); }
    else if (b.matches('[data-again]')) { await B.load(); draw(); }
  });
  root.addEventListener('toggle', (e) => { const k = e.target.dataset && e.target.dataset.state; if (k) { if (e.target.open) open.add(k); else open.delete(k); } }, true);
  importOffer(at('[data-offer]'), B.saves(), async () => { await B.load(); draw(); });
  addEventListener('storage', async (e) => { if (e.key === 'hp.saved') { await B.load(); draw(); } });
  draw();
}

/* -------------------------------------------------------- the dashboard -- */

/** Fills <section id="dash-budget"> each time the dashboard is ready. `opened` = the dashboard's own openStore() result. */
export function initDashBudget(section, states, opened) {
  if (!section) return;
  let B = null;
  let turn = 0;
  const open = new Set();
  async function draw(again) {
    const mine = turn += 1;
    section.hidden = false;
    section.className = 'dash-card';
    section.setAttribute('aria-labelledby', 'db-h');
    const head = '<div class="dash-head"><h2 id="db-h">Application budget</h2><a href="/budget/">Open the budget</a></div>';
    try {
      if (!B) { section.innerHTML = `${head}<p class="small">Adding up your hunts…</p>`; const b = await openBudget(states, opened); await b.load(); B = b; } else if (again) await B.load();
    } catch { if (mine === turn) section.innerHTML = `${head}<p>The budget could not be loaded. <a href="/budget/">Try the budget page</a>.</p>`; return; }
    if (mine !== turn) return;
    const Y = B.work();
    if (!Y.count) {
      section.innerHTML = `${head}<p>${Y.hunts.length ? 'None of your saved hunts can be priced yet.' : 'Save a hunt and its cost shows here: what you pay up front, what comes back and the total if you draw.'}</p>${localNote()}<p><a class="btn btn-sm hp-btn-quiet" href="${Y.hunts.length ? '/budget/' : '/hunts/'}">${Y.hunts.length ? 'See why' : 'Find hunts'}</a></p>`;
      return;
    }
    const out = Y.unknown.length;
    section.innerHTML = `${head}${tiles(Y.measures)}${keptNote(Y)}${limitBox(B.limit(), Y.measures)}${stateChart(B, Y, open)}
      <p class="small">${plural(Y.count, 'application, tag or point', 'applications, tags and points')} counted.${out ? ` ${plural(new Set(Y.unknown.map((u) => `${u.state}${u.code}`)).size, 'price')} missing, listed on the <a href="/budget/">budget page</a>.` : ''} Travel and gear are not included.</p>`;
  }
  document.addEventListener('dash:ready', () => draw());
  addEventListener(SAVED_EVENT, () => { if (!section.hidden) draw(true); });
  section.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'bud-limit') { const r = readLimit(t.value); if (!r.ok) { section.querySelector('.bud-say').textContent = r.error; return; } B.set({ limit: r.value }); draw(); }
    if (t.matches('[data-own]')) { const o = { ...B.settings().own }; if (t.checked) o[t.dataset.own] = true; else delete o[t.dataset.own]; B.set({ own: o }); draw(); }
  });
  section.addEventListener('toggle', (e) => { const k = e.target.dataset && e.target.dataset.state; if (k) { if (e.target.open) open.add(k); else open.delete(k); } }, true);
}
