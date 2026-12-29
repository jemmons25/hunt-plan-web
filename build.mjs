// HuntPlan static site build. Zero runtime dependencies — needs only Node 18+.
//
//   node build.mjs              → dist/ for Cloudflare Pages (clean URLs: /oregon/)
//   node build.mjs --relative   → dist-preview/ with relative links that work
//                                 when opened from disk or any sub-path
//
// Every route is written as <route>/index.html, so a browser refresh on any URL
// returns a real 200 page — no SPA catch-all, and unknown URLs get a real 404.
//
// Outputs besides pages:
//   dist/engine/**                 copy of engine/ (browser imports /engine/index.js, /engine/plan.js,
//                                  /engine/western/index.js for /plan/)
//   dist/_data/**                  paid data (full hunt records, odds tables, paid app datasets). NOT public:
//                                  functions/_middleware.js blocks direct /_data/* requests; Functions read
//                                  it via env.ASSETS. Layout: see emitData() below and docs/ARCHITECTURE.md.
//   dist/data/<state>/<year>.json  public fields only (src/data.mjs publicFields)
//   dist/data/sources/<state>.json public source registry for a state
//   dist/data/index.json           { states: { <state>: [years] } }
//   dist/data/w/<slug>/planner/    Western planner public inputs; paid parts in dist/_data/w/<slug>/planner/
//                                  (src/plan-emit.mjs, from .cache/western-planner; docs/WESTERN-PLANNER.md)
//   dist/version.json              { version, builtAt, commit, dataVersion } (spec §84)
//   dist/404.html, dist/500.html   error pages (noindex)
//   dist/sitemap.xml (index) + sitemap-*.xml, robots.txt   src/sitemap.mjs
//
// Preview mode note: --relative rewrites root-absolute href/src/action attributes
// (including <script src="/js/...">) to relative paths. ES-module `import` statements
// inside /js/*.js and /engine/*.js stay root-absolute, and /api/* calls need a backend,
// so the interactive app parts only work under `npm run dev` (wrangler) — static
// content and navigation work from disk.

import { toolRecord } from './engine/tools/fields.js';
import { mkdirSync, rmSync, writeFileSync, readFileSync, cpSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { SITE } from './site.config.mjs';
import { layout, pageHead, setRoutes } from './src/layout.mjs';
import { searchBox } from './src/nav.mjs';
import { withoutOurNotes } from './public/js/plain-text.js';
import { pages, emitSections, sectionFiles } from './src/pages.mjs';

const relative = process.argv.includes('--relative');
// HUNTPLAN_BUILD_PROFILE=1 prints the time and memory of each build step (and of each section module, from
// src/pages.mjs), to find the slow part when the site grows. Output is unchanged.
const PROFILE = process.env.HUNTPLAN_BUILD_PROFILE === '1';
const T0 = performance.now();
const phase = (name) => {
  if (PROFILE) console.log(`[profile] ${name}: ${((performance.now() - T0) / 1000).toFixed(1)} s, rss ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
};
const OUT = relative ? 'dist-preview' : 'dist';

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync('public', OUT, { recursive: true });

// Stylesheets: a small, safe whitespace/comment minifier (no dependencies). Quoted strings (data: URIs, font
// names, content) are left byte-for-byte; only comments and whitespace outside strings change. --relative keeps
// the readable source. HUNTPLAN_NO_MINIFY=1 skips it.
function minifyCss(css) {
  const strings = [];
  // One pass over comments and quoted strings (so an apostrophe inside a comment can't start a "string"):
  // comments are dropped, strings are set aside and put back unchanged.
  let out = css.replace(/\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (m) =>
    m.startsWith('/*') ? ' ' : `\u0000${strings.push(m) - 1}\u0000`
  );
  out = out
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};,])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => strings[Number(i)]) + '\n';
}
if (!relative && process.env.HUNTPLAN_NO_MINIFY !== '1') {
  for (const f of readdirSync(OUT).filter((n) => n.endsWith('.css'))) {
    const file = join(OUT, f);
    writeFileSync(file, minifyCss(readFileSync(file, 'utf8')));
  }
}

// Engine (pure ESM) is served as-is to the browser.
if (existsSync('engine')) cpSync('engine', join(OUT, 'engine'), { recursive: true });

// Rewrite root-absolute links ("/oregon/") to relative ones ("../oregon/index.html").
function relativize(html, path) {
  const depth = path.split('/').filter(Boolean).length;
  const prefix = depth ? '../'.repeat(depth) : './';
  return html.replace(/(href|src|action)="\/(?!\/)([^"#?]*)([^"]*)"/g, (_, attr, p, rest) => {
    let target = prefix + p;
    if (p === '' || p.endsWith('/')) target += 'index.html';
    return `${attr}="${target}${rest}"`;
  });
}

phase('copy public + engine');
const all = pages();
phase(`pages() (${all.length} pages)`);
setRoutes(all.map((p) => p.path));
const write = (file, html, path) => {
  const out = join(OUT, file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, relative ? relativize(html, path) : html);
};

const { withPreload } = await import(pathToFileURL('src/preload.mjs').href);
for (const p of all) write(join(p.path, 'index.html'), withPreload(withoutOurNotes(layout(p)), p.path), p.path);
phase('write pages');
// Non-page files from section modules (src/pages.mjs sectionFiles), e.g. dist/deadlines/<slug>.ics. Written as is.
for (const f of sectionFiles()) {
  if (!/^[\w./-]+$/.test(f.path) || f.path.includes('..')) throw new Error(`bad section file path: ${f.path}`);
  const out = join(OUT, f.path);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, f.content);
}

// Error pages (Cloudflare Pages serves /404.html with a real 404 status).
const btnRow = `<div class="cta-row"><a class="btn btn-accent" href="/">HuntPlan home</a><a class="btn btn-ghost btn-ghost-dark" href="/states/">Explore states</a><a class="btn btn-ghost btn-ghost-dark" href="/support/">Support</a></div>`;
write(
  '404.html',
  layout({
    path: '404',
    title: 'Page not found',
    noindex: true,
    body: `${pageHead('404', 'That trail doesn’t go anywhere', 'The page you’re looking for doesn’t exist or has moved.')}
<section class="section"><div class="wrap"><h2 class="h-sub">Search for it</h2>${searchBox('lost', '', 'Search from this page')}<p>Try <a href="/hunts/">every hunt</a>, <a href="/deadlines/">deadlines</a>, <a href="/maps/">maps</a> or <a href="/menu/">the list of all pages</a>.</p>${btnRow}</div></section>`,
  }),
  ''
);
write(
  '500.html',
  layout({
    path: '500',
    title: 'Something went wrong',
    noindex: true,
    body: `${pageHead('Error', 'Something went wrong on our end', 'HuntPlan hit an unexpected problem loading this page. Please try again in a moment. If it keeps happening, contact support and tell us which page you were on.')}
<section class="section"><div class="wrap">${btnRow}<p class="small">Compliance, privacy and support pages are static and stay available even when account features are down.</p></div></section>`,
  }),
  ''
);

// ---------------------------------------------------------------------------
// Hunt data — see emitData() at the end of this file.
const { dataIndex, dataVersion } = await emitData(OUT);
phase('emitData (Oregon, Idaho)');
const { emitWestern } = await import(pathToFileURL('src/western-emit.mjs').href);
const westernIndex = emitWestern(OUT);
phase('emitWestern (western shards)');
const { siteSearchRows } = await import(pathToFileURL('src/site-search.mjs').href);
writeFileSync(join(OUT, 'data', 'site-search.json'), JSON.stringify(siteSearchRows(all))); // the header's search suggestions
emitSections(OUT); // section modules' data files (e.g. dist/data/w/<slug>/rules-index.json)
// Western hunt detail pages are rendered by functions/[state]/hunts/[code].js; it reads the page shell and each
// state's page facts written here (src/western-hunt-pages.mjs). Their paths go into the sitemap.
const { emitWesternHuntAssets } = await import(pathToFileURL('src/western-hunt-pages.mjs').href);
const westernHuntPaths = emitWesternHuntAssets(OUT, all);
const { emitPlanner } = await import(pathToFileURL('src/plan-emit.mjs').href);
const plannerIndex = emitPlanner(OUT);
const { emitCosts } = await import(pathToFileURL('src/costs-data.mjs').href);
emitCosts(OUT); // dist/data/w/<slug>/costs.json, each state's fees and which a hunt needs (docs/COSTS.md)
const { emitPointCosts } = await import(pathToFileURL('src/point-costs.mjs').href);
emitPointCosts(OUT); // dist/data/w/point-costs.json, what a year of waiting costs in each point system (/start/)
const { emitLists } = await import(pathToFileURL('src/list-emit.mjs').href);
emitLists(OUT); // dist/data/w/<slug>/list.json, the hunt lists the browser loads, packed
const { emitDrawDates } = await import(pathToFileURL('src/draw-dates.mjs').href);
emitDrawDates(OUT); // dist/data/w/draw-dates.json, the Hunt Finder's deadlines for the species picked
{
  // Paid figures and working notes taken out of public text (src/western-fields.mjs withholdPaidText).
  const { withheldStats } = await import(pathToFileURL('src/western-data.mjs').href);
  const w = Object.entries(withheldStats()).map(([slug, s]) => `${slug} ${s.lines} line(s), ${s.texts} sentence(s) on ${s.hunts} hunt(s), ${s.notes} note(s)`);
  if (w.length) console.log(`withheld from public text: ${w.join('; ')}`);
}

// ---------------------------------------------------------------------------
// Build version (spec §84)
let commit = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || null;
if (!commit) {
  try {
    commit = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null;
  } catch {
    commit = null;
  }
}
const builtAt = new Date().toISOString();
writeFileSync(
  join(OUT, 'version.json'),
  JSON.stringify(
    {
      version: SITE.version,
      builtAt,
      commit,
      branch: process.env.CF_PAGES_BRANCH || null,
      dataVersion,
    },
    null,
    2
  )
);

// Sitemap index + parts (src/sitemap.mjs) and robots.txt. noindex pages are left out; the western states'
// Function-rendered hunt pages (/<slug>/hunts/<code>/) are listed from the shard indexes written above, once
// functions/ has the route that renders them.
const today = builtAt.slice(0, 10);
const indexed = all.filter((p) => !p.noindex);
const { writeSitemaps, functionHuntPaths, hasHuntFunction } = await import(pathToFileURL('src/sitemap.mjs').href);
let huntPaths = {};
if (hasHuntFunction('functions')) huntPaths = functionHuntPaths(OUT);
else if (Object.keys(westernIndex.states).length) console.warn('warning: no functions/<state>/hunts/[code].js yet; western hunt detail pages left out of the sitemap');
phase('version.json');
const sitemap = writeSitemaps(OUT, { siteUrl: SITE.url, today, pagePaths: indexed.map((p) => p.path), huntPaths });
writeFileSync(
  join(OUT, 'robots.txt'),
  `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /_data/\n\nSitemap: ${SITE.url}/sitemap.xml\n`
);

console.log(
  `Built ${all.length} pages (${sitemap.urls} URLs in ${sitemap.files.length} sitemap file(s)) + 404/500 into ${OUT}/ (site URL ${SITE.url}); ` +
    `data: ${Object.keys(dataIndex.states).length} state(s)`
);
if (!existsSync(join(OUT, '_headers'))) console.warn('warning: _headers missing');
{
  // Paid data at rest: every file under dist/_data/ except the public list in functions/_lib/sealed.js is
  // AES-256-GCM encrypted with PAID_DATA_KEY (scripts/seal-data.mjs), then checked (scripts/check-sealed.mjs).
  // Runs last among the data steps: the sitemap above reads the plain pub/ indexes.
  const { sealBuild } = await import(pathToFileURL('scripts/seal-data.mjs').href);
  const { checkSealed } = await import(pathToFileURL('scripts/check-sealed.mjs').href);
  sealBuild(OUT);
  const c = checkSealed(OUT);
  for (const p of c.problems.slice(0, 50)) console.error(`error: ${p}`);
  if (c.problems.length) {
    console.error(`error: ${c.problems.length} paid-data problem(s) under ${OUT}/_data (scripts/check-sealed.mjs)`);
    process.exitCode = 1;
  }
  phase('seal paid data');
}
{
  // Cloudflare Pages limits (20,000 files, 25 MiB a file, _headers / _routes.json rules): scripts/check-dist-limits.mjs.
  const { checkDistLimits, LIMITS } = await import(pathToFileURL('scripts/check-dist-limits.mjs').href);
  const r = checkDistLimits(OUT);
  console.log(`dist file count: ${r.files} (limit ${LIMITS.files}; western states: ${Object.keys(westernIndex.states).length}; planner states: ${Object.keys(plannerIndex.states).length})`);
  for (const p of r.problems) console.error(`error: ${p}`);
  if (r.problems.length) process.exitCode = 1;
  phase('sitemaps + limits check (done)');
}

// ---------------------------------------------------------------------------
// emitData(): hunt data for the site and the API (owned by the engine/API work; keep other build steps out).
//
//   dist/_data/index.json                          { states: { <state>: [years] } }
//   dist/_data/<state>/<year>/index.json           { state, year, status, verifiedAt, origin, count, hunts: Row[] }
//        Row = every top-level HuntYear field (no details) + pointKey + appOdds (the app's odds label at every
//        point level for both residencies, engine/<state>.js oddsTable). Read by GET /api/hunts.
//   dist/_data/<state>/<year>/tools.json           every hunt's tool record (engine/tools/fields.js), paid
//   dist/_data/<state>/<year>/meta.json            the same without hunts (small; GET /api/hunt)
//   dist/_data/<state>/<year>/hunts/<code>.json    one full HuntYear record (details included) + appOdds. GET /api/hunt.
//                                                  <code> = slugify(huntCode), the same suffix as the hunt id.
//   dist/_data/<state>/app/<name>.json             paid app datasets (draw-odds, projected-odds, harvest,
//                                                  premium-hunts, extra/*) copied from data/app/<state>/.
//   dist/_data/<state>/sources.json                the state's source registry (also public, below)
//   dist/data/<state>/<year>.json                  public fields only (src/data.mjs publicFields)
//   dist/data/sources/<state>.json                 source registry (public)
//   dist/data/index.json                           { states: { <state>: [years] } }
async function emitData(out) {
  const dataIndex = { states: {} };
  let dataVersion = null;
  const PAID_APP_FILES = ['draw-odds.json', 'projected-odds.json', 'harvest.json', 'premium-hunts.json'];
  const writeJson = (file, value) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };
  let lib = null;
  try {
    lib = await import(pathToFileURL('src/data.mjs').href);
  } catch (e) {
    console.warn(`warning: src/data.mjs failed to load (${e.message}); hunt data skipped`);
  }
  const { getAdapter } = await import(pathToFileURL('engine/index.js').href);
  const { withPackHarvestHistory } = await import(pathToFileURL('src/harvest-history.mjs').href);
  const { harvestHistory } = await import(pathToFileURL('src/western-data.mjs').href);
  const { applyAgencyUpdates } = await import(pathToFileURL('src/agency-updates.mjs').href);
  const reports = await import(pathToFileURL('src/finder-reports.mjs').href);
  if (lib && existsSync('data/states')) {
    for (const state of readdirSync('data/states').sort()) {
      const dir = join('data/states', state);
      if (!statSync(dir).isDirectory()) continue;
      const adapter = getAdapter(state);
      const sources = lib.loadSources(state);
      const appData = (name) => (existsSync(join('data/app', state, name)) ? JSON.parse(readFileSync(join('data/app', state, name), 'utf8')) : null);
      const harvest = Object.values((appData('harvest.json') || {}).files || {})[0]?.hunts || {};
      const wild = reports.wildernessByUnit(appData('land-ownership.json'));
      writeJson(join(out, '_data', state, 'sources.json'), sources);
      writeJson(join(out, 'data', 'sources', `${state}.json`), sources);
      for (const f of readdirSync(dir).filter((n) => /^\d{4}\.json$/.test(n)).sort()) {
        const year = Number(f.slice(0, 4));
        const doc = JSON.parse(readFileSync(join(dir, f), 'utf8'));
        (dataIndex.states[state] ||= []).push(year);
        if (doc.verifiedAt && (!dataVersion || doc.verifiedAt > dataVersion)) dataVersion = doc.verifiedAt;
        const { hunts: appHunts = [], ...meta } = doc;
        const hunts = applyAgencyUpdates(appHunts, lib.loadAgencyUpdates(state)); // last drawing's counts, and the agency's own figures over the app's
        const seen = new Map();
        const rows = [];
        const toolRows = [];
        const history = harvestHistory(state); // the agency's harvest lines by year, on the paid record only
        for (const h of hunts) {
          const code = lib.slugify(h.huntCode);
          if (seen.has(code)) throw new Error(`emitData: ${state} ${year}: hunt codes "${seen.get(code)}" and "${h.huntCode}" share file name ${code}`);
          seen.set(code, h.huntCode);
          const table = adapter && typeof adapter.oddsTable === 'function' ? adapter.oddsTable(h) : null;
          writeJson(join(out, '_data', state, String(year), 'hunts', `${code}.json`), { ...withPackHarvestHistory(h, history), ...(table ? { appOdds: table } : {}) });
          const { details, ...top } = h;
          const row = { ...top };
          if (details && details.pointKey) row.pointKey = details.pointKey;
          if (table) row.appOdds = table;
          // Paid: the app's own target points (its "years away" is counted from them, oregon/src/finder/filters.js).
          if (details && typeof details.targetPoints === 'number') row.targetPoints = details.targetPoints;
          if (details) {
            // Paid: the app's second-choice chance, only where it has the counts (without them the app shows a flat 75%).
            const second = state === 'oregon' && adapter.appRules && adapter.appRules.secondChoiceChanceNumber ? adapter.appRules.secondChoiceChanceNumber(details) : null;
            if (second === 0 || (second !== null && Number(details.secondChoiceApplicants2025) > 0)) row.secondChoicePct = second;
            if (details.noOddsReason) row.oddsNote = details.noOddsReason;
            const nr = details.nonResidentGeneralDraw2026;
            if (nr && nr.noOddsReason) row.nrNote = nr.noOddsReason;
          }
          // Paid: the reported figures the Hunt Finder filters on (src/finder-reports.mjs).
          const rp = reports.appReports(h, harvest, wild);
          if (Object.keys(rp).length) row.reports = rp;
          const land = state === 'idaho' ? reports.idahoPublicShare(details) : null;
          if (land) row.publicShare = land;
          rows.push(row);
          toolRows.push({ id: h.id, huntCode: h.huntCode, details: toolRecord(details) });
        }
        // Paid: every hunt's tool record, in app order (GET /api/hunts?view=tools, subscribers only).
        writeJson(join(out, '_data', state, String(year), 'tools.json'), { ...meta, count: toolRows.length, hunts: toolRows });
        writeJson(join(out, '_data', state, String(year), 'index.json'), { ...meta, count: rows.length, hunts: rows });
        writeJson(join(out, '_data', state, String(year), 'meta.json'), { ...meta, count: rows.length });
        writeJson(join(out, 'data', state, f), { ...meta, hunts: hunts.map((h) => lib.publicFields(h)) });
      }
      const appDir = join('data/app', state);
      if (existsSync(appDir)) {
        for (const name of PAID_APP_FILES) if (existsSync(join(appDir, name))) cpSync(join(appDir, name), join(out, '_data', state, 'app', name));
        if (existsSync(join(appDir, 'extra'))) cpSync(join(appDir, 'extra'), join(out, '_data', state, 'app', 'extra'), { recursive: true });
      }
    }
  }
  writeJson(join(out, '_data', 'index.json'), dataIndex);
  mkdirSync(join(out, 'data'), { recursive: true });
  writeFileSync(join(out, 'data', 'index.json'), JSON.stringify(dataIndex, null, 2));
  return { dataIndex, dataVersion };
}

