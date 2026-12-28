// /dashboard/, /points/ and /menu/. The pages are useful without JavaScript (links, every state's point rule, what
// changed); public/js/dashboard.js and points.js fill in what this browser or account holds.
import { mkdirSync, readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { esc, hasRoute, pageHead } from './layout.mjs';
import { menuBody, searchBox } from './nav.mjs';
import { STATES } from './states.mjs';
import { changelogEntries } from './site-data.mjs';
import { slugify } from './data.mjs';
import { westernState } from './western-data.mjs';
import { comingRules, dashData, partyData, pointStates } from './points-data.mjs';
import { getYours } from '../public/js/points-links.js';

// Each state's party rules in plain lines, every one traced to the agency there (src/draw-systems/).
const PARTY_LINES = Object.fromEntries(await Promise.all(STATES.map(async (s) => [s.slug, (await import(`./draw-systems/${s.slug}.mjs`)).default.topics.party || []])));

const STYLES = ['/app.css', '/hunts.css', '/dashboard.css', '/compare.css'];
// The dashboard's budget card draws the same bars as /budget/ (compare.css).
const DASH_STYLES = ['/app.css', '/hunts.css', '/finder.css', '/charts.css', '/hunt-top.css', '/dashboard.css', '/compare.css'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const day = (iso) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const nameOf = (slug) => (STATES.find((s) => s.slug === slug) || {}).name || slug;
const link = (href, text) => (/^https:\/\//.test(href || '') ? `<a href="${esc(href)}" rel="noopener">${esc(text)}</a>` : esc(text));

/** The newest hunt data per state: one line each, newest first. Counts and dates only, from the changelog and manifests. */
export function dataChanges(log = changelogEntries(), manifests = STATES.filter((s) => s.western).map((s) => [s.slug, (westernState(s.slug) || {}).manifest])) {
  const out = [];
  for (const e of log) {
    if (!ISO.test(e.date || '') || out.some((x) => x.slug === e.state)) continue;
    const n = /(\d[\d,]*) hunts/.exec(e.summary || '');
    out.push({ slug: e.state, date: e.date, text: `${e.year ? `${e.year} hunt data` : 'Hunt data'} updated${n ? `: ${Number(n[1].replace(/,/g, '')).toLocaleString('en-US')} hunts` : ''}` });
  }
  for (const [slug, m] of manifests) {
    const date = String((m && m.generated) || '').slice(0, 10);
    if (ISO.test(date) && !out.some((x) => x.slug === slug)) out.push({ slug, date, text: 'Hunts, draws and rules updated' });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || nameOf(a.slug).localeCompare(nameOf(b.slug)));
}

/** The newest files the agencies published that are behind this site's data (data/western/sources). */
export function newestFiles(today, dir = join(process.cwd(), 'data', 'western', 'sources'), limit = 6) {
  if (!existsSync(dir)) return [];
  const all = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
    const doc = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    const best = Object.values(doc.files || {}).filter((x) => ISO.test(x.published || '') && x.published <= today && x.title && x.title.length < 130)
      .sort((a, b) => b.published.localeCompare(a.published) || a.title.localeCompare(b.title))[0];
    if (best) all.push({ slug: doc.slug, date: best.published, title: best.title.replace(/ \([^()]*\.(pdf|html?)\)/i, ''), url: best.url });
  }
  return all.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

function changesHtml(today) {
  const rows = dataChanges();
  const files = newestFiles(today);
  const rules = comingRules(pointStates(), today);
  return `${rules.length ? `<h3>Announced rule changes</h3><ul class="dash-news">${rules.map((r) => `<li><strong>${esc(r.name)}</strong> from ${esc(day(r.from))}: ${esc(r.text.replace(/, from \d{4}$/, ''))} <span class="small">(${esc(r.species.join(', '))})</span></li>`).join('')}</ul>` : ''}
    ${files.length ? `<h3>Newest agency files we use</h3><ul class="dash-news">${files.map((f) => `<li><strong>${esc(nameOf(f.slug))}</strong> ${link(f.url, f.title)} <span class="small">Published ${esc(day(f.date))}</span></li>`).join('')}</ul>` : ''}
    ${rows.length ? `<details class="dash-more"><summary>When each state’s data was updated here</summary><ul class="dash-news">${rows.map((r) => `<li><strong>${esc(nameOf(r.slug))}</strong> ${esc(r.text)} <span class="small">${esc(day(r.date))}</span></li>`).join('')}</ul></details>` : ''}
    <p class="small"><a href="/data-status/">Data status for every state</a></p>`;
}

function dashboardBody(today) {
  return `${pageHead('', 'Your dashboard', 'Your next deadlines, points and hunts in one place.')}
<section class="section"><div class="wrap">
  <div id="dash" class="dash">
    <noscript><p class="callout">Your dashboard needs JavaScript. You can still open <a href="/deadlines/">every deadline</a>, <a href="/points/">how points work in each state</a> and <a href="/hunts/">the hunts</a>.</p></noscript>
    <div id="dash-setup" aria-live="polite"><p class="small dash-loading">Loading your dashboard…</p></div>
    ${hasRoute('/search/') ? searchBox('dash') : ''}
    <div class="dash-grid">
      <section id="dash-searches" class="dash-card dash-wide" aria-labelledby="dq-h" hidden><div class="dash-head"><h2 id="dq-h">Saved searches</h2><a href="/search/">Search hunts</a></div><div data-body></div></section>
      <section id="dash-dates" class="dash-card dash-wide" aria-labelledby="dd-h" hidden><div class="dash-head"><h2 id="dd-h">Next deadlines</h2><a href="/deadlines/">All deadlines</a></div><div data-body></div></section>
      <section id="dash-points" class="dash-card" aria-labelledby="dp-h" hidden><div class="dash-head"><h2 id="dp-h">My points</h2><a href="/points/">Edit points</a></div><div data-body></div></section>
      <section id="dash-saved" class="dash-card" aria-labelledby="ds-h" hidden><div class="dash-head"><h2 id="ds-h">Saved hunts</h2><a href="/hunts/">Find hunts</a></div><div data-body></div><div data-units></div></section>
      <section id="dash-plan" class="dash-card" aria-labelledby="dl-h" hidden><div class="dash-head"><h2 id="dl-h">Planned hunts</h2><a href="/plan/">Open the planner</a></div><div data-body></div></section>
      <section id="dash-budget" hidden></section>
      <section id="dash-look" class="dash-card dash-wide" aria-labelledby="dk-h" hidden><div class="dash-head"><h2 id="dk-h">Drawings with the most tags</h2><a href="/hunts/" data-look-all>See all hunts</a></div><div data-body></div></section>
      <section id="dash-news" class="dash-card dash-wide" aria-labelledby="dn-h"><div class="dash-head"><h2 id="dn-h">What changed</h2></div>${changesHtml(today)}</section>
    </div>
  </div>
</div></section>
<script type="module" src="/js/dashboard.js"></script>
<script type="module" src="/js/charts-ui.js"></script>`;
}

/** One state on /points/: its system, its rule and where the official balance is. points.js adds the boxes. */
export function pointCard(s) {
  return `<article class="pts-card${s.hasPoints ? '' : ' is-none'}" id="${esc(s.slug)}" data-slug="${esc(s.slug)}">
    <div class="pts-head"><h2>${esc(s.name)}</h2>${getYours(s.slug)}<span class="pill ${s.hasPoints ? 'pill-points' : 'pill-random'}">${s.hasPoints ? 'Uses points' : 'No points'}</span></div>
    <div class="pts-body" id="pts-${esc(s.slug)}">
    <p class="pts-rule">${esc(s.rule)}</p>
    ${s.hasPoints ? '<div data-boxes></div>' : `<p class="small">${esc(s.name)} does not save points from year to year, so there are none to enter. Keep the hunts and units you like here.</p>`}
    <div class="keep" data-keep></div>
    <p class="small">${s.hasPoints ? 'Your official balance is in your account with ' : 'Official rules: '}<a href="${esc(s.url)}" rel="noopener">${esc(s.agency)}</a>.</p>
    </div>
  </article>`;
}

function pointsBody() {
  const states = pointStates();
  const withPoints = states.filter((s) => s.hasPoints);
  const none = states.filter((s) => !s.hasPoints);
  return `${pageHead('', 'My Points', 'Your points, preferred hunts and units, and who applies with you, state by state.')}
<section class="section"><div class="wrap">
  <noscript><p class="callout">Entering points needs JavaScript. The rules for each state are below.</p></noscript>
  <div id="points" class="pts">
    <div id="people" class="pts-anchor"></div>
    <div id="pts-form" class="dash-card pts-you" hidden></div>
    <p id="pts-status" class="pts-status small" role="status" aria-live="polite"></p>
    <div class="pts-open" id="pts-open" hidden><h2>Your states</h2><p>Open each state where you have points.</p><button type="button" class="btn btn-sm btn-ghost btn-ghost-dark" id="pts-all" aria-pressed="false">Open every state</button></div>
    <div class="pts-grid">${withPoints.map(pointCard).join('')}</div>
    <h2 class="h-sub" id="no-points">States with no points</h2>
    <div class="pts-grid">${none.map(pointCard).join('')}</div>
  </div>
  <p class="small">New to points? See <a href="/draw-systems/">how each state’s draw works</a>.</p>
</div></section>
<script type="module" src="/js/points.js"></script>`;
}

export function pages() {
  const today = new Date().toISOString().slice(0, 10);
  return [
    { path: 'dashboard/', title: 'Your dashboard', description: 'Your next draw deadlines, points, saved hunts and plans across 12 western states, on one page. Works without an account.', body: dashboardBody(today), bodyClass: 'dash-page', styles: DASH_STYLES },
    { path: 'points/', title: 'My Points: your preference and bonus points in every western state', description: 'Keep your preference and bonus points for 12 western states in one place, with your preferred hunts and units, your party, and one line on how each state’s points work and where the official balance is.', body: pointsBody(), bodyClass: 'points-page', styles: STYLES },
    { path: 'menu/', title: 'All pages', description: 'Every part of HuntPlan in one list: hunts, draw odds, maps, planner, points, deadlines and regulations.', body: (paths) => menuBody((h) => paths.has(h.replace(/^\//, ''))) },
  ];
}

export function emit(outDir) {
  const dir = join(outDir, 'data', 'w');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'party.json'), JSON.stringify(partyData(PARTY_LINES)));
  writeFileSync(join(dir, 'dash.json'), JSON.stringify(dashData(outDir, slugify)));
}
