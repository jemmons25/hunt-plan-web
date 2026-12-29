// /draw-odds/ in the browser. Free: tags by hunt for the picked states. Pro (decided by the API, state by state): how
// many hunts drew at the hunter's points, and tags against applicants. Loads the same files as the Hunt Explorer.
import { esc, getMe } from './lib.js';
import { loadStateList, loadWesternFinderPaid, loadWesternIndex } from './hunt-data.js';
import { fromAppHunt, fromWesternRow, pointsProblem } from './finder-core.js';
import { createHunterStore } from './finder-hunter.js';
import { activeParty, partyNote } from './people-ui.js';
import { getYoursFor } from './points-links.js';
import { appApplicants, drawRows } from './draw-odds-app.js';
import { pctText } from './huntpage-charts.js';
import { barList, chartCard } from './charts.js';
import { pointsFor, residencyIn } from './finder-fit.js';
import { BANDS, byResult, countBands, explorerHref, namePlus, pageOf, pageQuery, readQuery, rowsFor, scatterOf, seasonRows, ticks } from './draw-odds-core.js';

const root = document.getElementById('draw-odds');
const form = document.getElementById('do-form');
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const n = (v) => (isNum(v) ? v.toLocaleString('en-US') : 'Not published');
const hunts = (c) => `${c.toLocaleString('en-US')} ${c === 1 ? 'hunt' : 'hunts'}`;
const PAGE = 25;

const states = JSON.parse(root.dataset.states);
const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
const store = createHunterStore();
const cache = new Map();
let f = readQuery(new URLSearchParams(location.search), states.map((s) => s.slug));
let band = null; // the band whose hunts are listed
let shown = PAGE;
let pick = null; // the hunt chosen on the scatter
let rows = [];
let loaded = [];
let points = [];
let seq = 0;
let bad = pointsProblem(new URLSearchParams(location.search).get('pts')); // typed points that can't be used are said, never dropped

/* ------------------------------------------------------------- loading -- */

async function load(slug) {
  const s = bySlug[slug];
  if (s.source === 'western') {
    const w = await loadWesternIndex(slug);
    if (w.kind !== 'ok') return { ...s, failed: true, records: [] };
    const info = { slug, name: s.name, agency: w.index.agency || s.agency, hasPoints: s.hasPoints };
    const paid = w.access === 'included' ? await loadWesternFinderPaid(slug) : null;
    // New Mexico gave this season's hunts new numbers, so its draw results stand on last season's hunts alone.
    const { list, last } = seasonRows(w.index.hunts, paid && paid.ok ? paid.hunts : null);
    return { ...s, info, last, records: list.map((r) => fromWesternRow(r, w.index, info)), entitled: !!(paid && paid.ok), missed: !!(paid && !paid.ok), paid: paid && paid.ok ? paid.hunts : null };
  }
  const r = await loadStateList(slug);
  if (r.kind !== 'ok') return { ...s, failed: true, records: [] };
  const info = { slug, name: s.name, agency: s.agency, hasPoints: s.hasPoints };
  return { ...s, info, year: r.hunts[0] && r.hunts[0].year, records: r.hunts.map((h) => fromAppHunt(h, info)), entitled: !!r.entitled, paid: null };
}
async function get(slug) {
  if (!cache.has(slug)) cache.set(slug, load(slug));
  const v = await cache.get(slug);
  if (v.failed || v.missed) cache.delete(slug);
  return v;
}
/* ------------------------------------------------------------- drawing -- */

const result = (r) => (r.settled ? r.settled : r.fit && r.fit.under ? 'Under 1% (printed “<1”)' : r.fit && isNum(r.fit.pct) && r.band !== 'none' ? `${pctText(r.fit.pct, r.fit.drawn, 1)} drew` : 'No figure');
function line(r) {
  const s = bySlug[r.F.slug];
  return `<li><a href="${esc(pageOf(r.F))}"><strong>${esc(namePlus(r.F))}</strong><span class="small">${esc(s.name)}${r.F.weaponText ? ` · ${esc(r.F.weaponText)}` : ''}</span></a><p><b>${esc(result(r))}</b>${r.few ? ' <span class="chip chip-sm">Few applicants</span>' : ''}<span class="small">${esc((r.fit && r.fit.words) || '')}</span></p></li>`;
}

/** The points saved for the picked states and animal, which count before a typed number: ["Colorado 5"]. */
function savedHere() {
  if (f.party) return [];
  const by = new Map();
  for (const r of rows) {
    const v = pointsFor(r.F, { held: f.held, pts: '' }, residencyIn(f, bySlug[r.F.slug].abbr));
    if (isNum(v)) by.set(r.F.slug, (by.get(r.F.slug) || new Set()).add(v));
  }
  return [...by].map(([slug, v]) => `${bySlug[slug].name} ${[...v].sort((a, b) => a - b).join(' or ')}`);
}
function bandsHtml(c) {
  const total = BANDS.reduce((t, b) => t + c[b.key], 0);
  const max = Math.max(1, ...BANDS.map((b) => c[b.key]));
  const side = [c.party ? `${hunts(c.party)} ${c.party === 1 ? 'doesn’t' : 'don’t'} take your party as it is.` : '', c.nodraw ? `${hunts(c.nodraw)} ${c.nodraw === 1 ? 'needs' : 'need'} no drawing.` : ''].filter(Boolean).join(' ');
  // A saved number is what a state's hunts are read at, so the title never names a typed one that wasn't used.
  const saved = savedHere();
  const at = saved.length ? ' at your saved points' : f.pts !== '' ? ` at ${esc(f.pts)} ${f.pts === '1' ? 'point' : 'points'}` : '';
  const ask = c.ask ? `<p class="callout"><strong>${hunts(c.ask)} ${c.ask === 1 ? 'needs' : 'need'} your points.</strong> Type them in the box above. No points yet? Type 0.</p>` : '';
  if (!total) return ask || `<p class="callout">${esc(side || 'No drawn hunts for these choices.')}</p>`;
  const reached = rows.filter((r) => r.band === 'none' && r.fit && isNum(r.fit.need) && isNum(r.fit.points) && r.fit.need <= r.fit.points).length;
  const blank = c.none === total && rows.find((r) => r.band === 'none' && r.fit && r.fit.words);
  return `${ask}${blank ? `<p class="callout"><strong>No percent for these hunts.</strong> ${esc(blank.fit.words)}</p>` : ''}<figure class="chart do-fig"><figcaption><h2 class="chart-title">Hunts by their last draw result${at}</h2><p class="chart-sub">${saved.length ? `Using the points you saved: ${esc(saved.join(', '))}. ` : ''}${hunts(total)}. Tap a bar to list them.</p></figcaption>
<div class="do-bands">${BANDS.map((b) => `<button type="button" data-do="band" data-v="${b.key}" data-key="band:${b.key}" aria-pressed="${band === b.key}"${c[b.key] ? '' : ' disabled'}><span class="do-band-n">${esc(b.label)}${b.key === 'none' ? `<small>${esc(b.hint)}</small>` : ''}</span><span class="do-track"><i class="b-${b.key}" style="width:${Math.round((c[b.key] / max) * 1000) / 10}%"></i></span><span class="do-band-v">${c[b.key].toLocaleString('en-US')}</span></button>`).join('')}</div>
${reached ? `<p class="chart-note"><strong>${hunts(reached)} with no figure at your points took fewer points than you hold.</strong> Open that bar to see them.</p>` : ''}${side ? `<p class="chart-note">${esc(side)}</p>` : ''}<p class="chart-note">Results of the last drawing each agency published, for ${f.home ? 'your residency in each state' : f.res === 'nonresident' ? 'nonresidents' : 'residents'}. Oregon’s are HuntPlan app estimates worked out from ODFW’s results. States with no points show the whole hunt’s result. <strong>Past results are not a promise of a tag.</strong></p></figure>`;
}
function listHtml() {
  if (!band) return '';
  const b = BANDS.find((x) => x.key === band);
  const list = rows.filter((r) => r.band === band).sort(byResult);
  const few = list.filter((r) => r.few).length;
  return `<section class="do-list" id="do-list" tabindex="-1" aria-label="${esc(b.label)}"><h2 class="h-sub">${esc(b.label)}: ${hunts(list.length)}</h2>${few ? `<p class="small">${hunts(few)} had fewer than 5 applicants at that level. That is too few to say much.</p>` : ''}
<p><a class="btn btn-ghost btn-sm" href="${esc(explorerHref(f, band))}">Open these choices in the Hunt Explorer</a></p>
<ul>${list.slice(0, shown).map(line).join('')}</ul>${list.length > shown ? `<button type="button" class="btn btn-ghost" data-do="more" data-key="more">Show ${Math.min(PAGE, list.length - shown)} more</button>` : ''}</section>`;
}

const short = (v) => (v >= 1000 ? `${v / 1000}k` : String(v));
function readout(p) {
  if (!p) return 'Move over the chart, tap a dot, or use the arrow keys.';
  const { F, tags, tagsFor, applicants } = p.r;
  return `<strong>${esc(namePlus(F))}</strong>, ${esc(bySlug[F.slug].name)}: ${n(applicants)} applied, ${n(tags)} ${esc(tags === 1 ? tagsFor.replace('tags', 'tag') : tagsFor)}${p.r.year ? ` (${esc(p.r.year)} drawing)` : ''}. <a href="${esc(pageOf(F))}">Open hunt</a>`;
}
function scatterHtml() {
  const open = rows.filter((r) => !['ask', 'party', 'nodraw'].includes(r.band) || r.applicants);
  const s = scatterOf(open);
  points = s.points;
  if (points.length < 2) return '<p class="ox-one">Not enough hunts with both tags and applicants published to draw this chart.</p>';
  const sel = pick === null ? -1 : points.findIndex((p) => p.r.F.key === pick);
  // One applicant for each tag: from the corner up to the shorter side's end, on log scales.
  const end = Math.min(s.X, s.Y);
  const e = [Math.log10(end) / Math.log10(s.X), Math.log10(end) / Math.log10(s.Y)].map((v) => Math.round(v * 1000) / 10);
  const ratio = [...points].sort((a, b) => a.r.applicants / a.r.tags - b.r.applicants / b.r.tags);
  return `<figure class="chart do-fig"><figcaption><h2 class="chart-title">Tags and applicants, hunt by hunt</h2><p class="chart-sub">Each dot is a hunt. Lower and further right means fewer people for each tag.</p></figcaption>
<div class="do-scatter"><div class="do-y" aria-hidden="true">${ticks(s.Y).map((v) => `<span style="bottom:${(Math.log10(v) / Math.log10(s.Y)) * 100}%">${short(v)}</span>`).join('')}</div>
<div class="do-plot" id="do-plot" data-key="plot" role="slider" tabindex="0" aria-label="Hunts from fewest to most tags" aria-valuemin="1" aria-valuemax="${points.length}" aria-valuenow="${Math.max(0, sel) + 1}" aria-valuetext="${esc(sel < 0 ? 'No hunt picked' : `${points[sel].r.F.name}: ${n(points[sel].r.applicants)} applied, ${n(points[sel].r.tags)} tags`)}">
<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${ticks(s.Y).map((v) => { const y = 100 - (Math.log10(v) / Math.log10(s.Y)) * 100; return `<path class="g" d="M0 ${y}H100"/>`; }).join('')}<path class="one" d="M0 100L${e[0]} ${100 - e[1]}"/>${points.map((p, i) => `<path class="d${band && p.r.band === band ? ' is-band' : ''}${i === sel ? ' is-sel' : ''}" d="M${p.x} ${100 - p.y}h0"/>`).join('')}</svg></div>
<div class="do-x" aria-hidden="true">${ticks(s.X).map((v) => `<span style="left:${(Math.log10(v) / Math.log10(s.X)) * 100}%">${short(v)}</span>`).join('')}</div></div>
<p class="ox-axis" aria-hidden="true">Tags → (up: applicants)</p>
<p class="ox-read" id="do-read">${readout(points[sel])}</p>
<p class="chart-note">Dashed line = one applicant for each tag.${band ? ' Orange dots = the hunts listed above.' : ''} Tags are for the season each hunt page shows; applicants are first choices in the last drawing, so the years can differ.${s.left ? ` ${hunts(s.left)} left out: tags or applicants not published, or none.` : ''}</p>
<details><summary>Table: fewest applicants for each tag</summary><div class="table-scroll" tabindex="0" role="region" aria-label="Fewest applicants for each tag"><table class="table table-compact"><thead><tr><th scope="col">Hunt</th><th scope="col">State</th><th scope="col">Applicants</th><th scope="col">Tags</th></tr></thead><tbody>${ratio.slice(0, 50).map(({ r }) => `<tr><th scope="row"><a href="${esc(pageOf(r.F))}">${esc(namePlus(r.F))}</a></th><td>${esc(bySlug[r.F.slug].name)}</td><td>${n(r.applicants)}</td><td>${n(r.tags)}</td></tr>`).join('')}</tbody></table></div>${ratio.length > 50 ? '<p class="small">The first 50.</p>' : ''}</details></figure>`;
}

function freeHtml(locked, me) {
  const all = locked.flatMap((st) => rowsFor(st, f)).filter((r) => r.tags > 0).sort((a, b) => b.tags - a.tags);
  const names = locked.map((s) => s.name).join(', ');
  const bars = all.length ? chartCard({
    title: 'Free: hunts with the most tags', sub: `${names}. ${hunts(all.length)} with a printed tag number.`, level: 'h2',
    body: barList(all.slice(0, 15).map((r) => ({ label: `${namePlus(r.F)} (${bySlug[r.F.slug].name})`, value: r.tags, href: pageOf(r.F), tip: `${namePlus(r.F)}: ${n(r.tags)} ${r.tagsFor}` }))),
    note: 'Tags alone don’t say how hard a hunt is to draw.',
  }) : '<p class="ox-one">No printed tag numbers for these choices.</p>';
  return `<section class="pro-lock" aria-labelledby="do-lock"><div class="pro-lock-head"><span class="pill pill-pro">Pro</span><h2 id="do-lock">See what drew in ${esc(names)}</h2></div><ul class="checks"><li>How many hunts everyone drew, half drew or nobody drew at your points</li><li>The list behind every bar, with the agency’s own counts</li><li>Tags against applicants for every hunt, to find the ones fewer people want</li></ul><p class="pro-lock-cta"><a class="btn btn-accent" href="/pricing/">See plans</a>${me ? '' : '<a class="btn btn-ghost" href="/account/">Sign in</a>'}<span>${me ? 'Your account does not include these states yet.' : 'Already have Pro in the app? Sign in to use it here.'}</span></p></section>${bars}`;
}

function draw() {
  const key = root.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const open = loaded.filter((s) => s.entitled);
  const locked = loaded.filter((s) => !s.entitled && !s.failed && !s.missed);
  const failed = loaded.filter((s) => s.failed || s.missed);
  rows = open.flatMap((st) => drawRows(st, f));
  const html = [partyNote(f.party, f.states)];
  if (!f.states.length) html.push('<p class="callout">Pick one or more states to start.</p>');
  if (failed.length) html.push(`<p class="callout">${esc(failed.map((s) => s.name).join(', '))} could not be loaded. <button type="button" class="btn btn-ghost btn-sm" data-do="again">Try again</button></p>`);
  for (const s of open.filter((x) => x.last && x.last.has(f.species))) html.push(`<p class="callout">${esc(s.name)} gave this season’s hunts new numbers. The results here are for its ${esc(s.last.get(f.species))} hunts.</p>`);
  if (open.length) html.push(rows.length ? `${bandsHtml(countBands(rows))}${listHtml()}${scatterHtml()}` : `<p class="callout">No drawn ${esc(f.species)} hunts in ${esc(open.map((s) => s.name).join(', '))} for ${f.res === 'nonresident' ? 'a nonresident' : 'this residency'}.</p>`);
  if (locked.length) html.push(freeHtml(locked, draw.me));
  root.innerHTML = html.join('');
  if (key) { const el = [...root.querySelectorAll('[data-key]')].find((x) => x.dataset.key === key); if (el) el.focus({ preventScroll: true }); }
}

async function refresh() {
  const mine = ++seq;
  history.replaceState(null, '', `${location.pathname}${pageQuery(f) ? `?${pageQuery(f)}` : ''}`);
  root.setAttribute('aria-busy', 'true');
  const out = await Promise.all(f.states.map(get));
  if (mine !== seq) return;
  loaded = out;
  root.removeAttribute('aria-busy');
  draw();
  const app = out.filter((s) => s.source === 'app' && s.entitled && s.hasPoints && !s.counts);
  if ((await Promise.all(app.map(appApplicants))).some(Boolean) && mine === seq) draw();
}

/* ------------------------------------------------------------- choices -- */

function writeForm() {
  form.elements.species.value = f.species || 'elk';
  form.elements.who.value = f.home || (f.res === 'nonresident' ? 'NR' : 'R');
  form.elements.pts.value = f.pts;
  for (const c of form.querySelectorAll('[name="states"]')) c.checked = f.states.includes(c.value);
  sayYours();
  sayBad();
  const held = Object.keys(f.held).length;
  const note = form.querySelector('.do-held');
  note.hidden = !held;
  note.innerHTML = held ? 'Points you saved for a state in <a href="/points/">My Points</a> are used there instead. <button type="button" class="btn btn-ghost btn-sm" data-do="drop">Use this number everywhere</button>' : '';
}
function sayYours() { form.querySelector('.do-yours').innerHTML = `Need your points? ${getYoursFor(f.states)}`; }
function sayBad() {
  const p = form.querySelector('.do-bad');
  p.hidden = !bad;
  p.firstElementChild.textContent = bad;
}
function readForm() {
  const E = form.elements;
  const who2 = E.who.value;
  const t = E.pts.value.trim();
  bad = pointsProblem(t);
  sayBad();
  const was = f;
  f = { ...f, species: E.species.value, home: /^[A-Z]{2}$/.test(who2) && who2 !== 'NR' ? who2 : '', res: who2 === 'NR' ? 'nonresident' : '', pts: bad ? '' : t && String(Number(t)), states: [...form.querySelectorAll('[name="states"]:checked')].map((c) => c.value) };
  if (f.home !== was.home || f.res !== was.res || f.pts !== was.pts) f.party = null; // another hunter tried out here is one hunter
  sayYours();
  band = null; shown = PAGE; pick = null;
}

function choose(p) {
  pick = p ? p.r.F.key : null;
  const i = points.indexOf(p);
  const plot = document.getElementById('do-plot');
  const dots = plot.querySelectorAll('.d');
  dots.forEach((d, k) => d.classList.toggle('is-sel', k === i));
  document.getElementById('do-read').innerHTML = readout(p);
  plot.setAttribute('aria-valuenow', i + 1);
  plot.setAttribute('aria-valuetext', `${p.r.F.name}, ${bySlug[p.r.F.slug].name}: ${n(p.r.applicants)} applied, ${n(p.r.tags)} tags`);
}
function near(plot, e) {
  const b = plot.getBoundingClientRect();
  let best = null; let d = 32 ** 2;
  for (const p of points) {
    const dx = b.left + (p.x / 100) * b.width - e.clientX;
    const dy = b.bottom - (p.y / 100) * b.height - e.clientY;
    if (dx * dx + dy * dy < d) { d = dx * dx + dy * dy; best = p; }
  }
  return best;
}

async function init() {
  const url = new URLSearchParams(location.search);
  const saved = store.read();
  const named = (...keys) => keys.some((k) => url.has(k));
  const ours = named('home', 'pts', 'held') && store.isOurs(f, states.map((s) => s.abbr));
  if (ours) f.res = '';
  if (ours || !named('home', 'res')) f.home = saved.home || f.home;
  if (ours || !named('pts', 'held')) { f.pts = saved.pts; f.held = saved.held; }
  if (!f.species) f.species = 'elk';
  if (!f.states.length) { const h = states.find((s) => s.abbr === f.home); f.states = [h ? h.slug : 'oregon'].filter((x) => bySlug[x]); }
  if (f.home && !states.some((s) => s.abbr === f.home)) { f.home = ''; f.res = 'nonresident'; }
  // A link with its own hunter in it stays that one hunter's.
  if (ours || !named('home', 'res', 'pts', 'held')) f.party = await activeParty(store.profile());
  writeForm();
  form.hidden = false;
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', () => { readForm(); refresh(); });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    if (b.dataset.do === 'drop') { f.held = {}; f.party = null; }
    else f.states = b.dataset.do === 'every' ? states.map((s) => s.slug) : [];
    band = null; writeForm(); refresh();
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    if (b.dataset.do === 'again') { refresh(); return; }
    if (b.dataset.do === 'more') { shown += PAGE; draw(); return; }
    band = band === b.dataset.v ? null : b.dataset.v; shown = PAGE; draw();
    if (band) document.getElementById('do-list').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  const over = (e) => { const plot = e.target.closest('#do-plot'); const p = plot && near(plot, e); if (p && p.r.F.key !== pick) choose(p); };
  root.addEventListener('pointermove', (e) => e.pointerType !== 'touch' && over(e));
  root.addEventListener('pointerdown', over);
  root.addEventListener('keydown', (e) => {
    if (e.target.id !== 'do-plot') return;
    const i = points.findIndex((p) => p.r.F.key === pick);
    if (e.key === 'Enter' && i >= 0) { document.querySelector('#do-read a').click(); return; }
    const to = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: points.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    choose(points[Math.max(0, Math.min(points.length - 1, to))]);
  });
  draw.me = await getMe();
  refresh();
}
init();
