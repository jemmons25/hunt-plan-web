#!/usr/bin/env node
// HuntPlan release QA (spec §41, §44, §77, §79, §98, §105).
//
//   node scripts/qa.mjs              build dist/, serve it, run every check
//   node scripts/qa.mjs --no-build   reuse the existing dist/
//   node scripts/qa.mjs --full       browser-check every page (slow: ~1,600 pages; or QA_FULL=1)
//   QA_HUNT_SAMPLE=30 QA_UNIT_SAMPLE=10 QA_SEED=159   browser sample sizes per state and the sample seed
//   QA_DIST=/tmp/copy node scripts/qa.mjs --no-build   check a copy of dist/ (e.g. while others rebuild)
//   QA_AXE=0                                         skip the axe-core accessibility scan (on by default)
//
// Static checks (every page): CSP-safe markup, banned text, head metadata, links, sitemap, hunt pages carry
// hunt code + official source + disclaimer, no paid fields in public HTML or /data JSON, video URLs only on
// the allowed video host, legacy URLs (/privacy.html …) resolve to real pages.
// Browser checks (Chromium, 1366px and 360px): pages are grouped by route pattern (a path segment whose parent has
// many children becomes `*`, e.g. /oregon/hunts/*/, /learn/species/*/, /tools/*/), so every page type that exists
// is checked at least once without listing page types here. Small groups are checked in full; large ones are a
// deterministic sample (QA_HUNT_SAMPLE hunt pages and QA_UNIT_SAMPLE unit pages per state, QA_OTHER_SAMPLE for any
// other large set; same seed → same pages). Each checked page also gets an axe-core scan (WCAG 2.1 A/AA plus
// landmark/heading best practices) and checks for the skip link, one <main>, tables with header cells and
// visible keyboard focus.
//
// Serves dist/ with a tiny static server that behaves like Cloudflare Pages for
// static files (_redirects rules first, then directory index.html, /dir → /dir/ redirect,
// real 404 status with 404.html, the headers from _headers incl. the CSP). There is no backend:
// /api/* returns 503 JSON and failed /api/* fetches are not counted as errors.
//
// Needs Playwright with Chromium. Locally a global install works
// (NODE_PATH=$(npm root -g)); in CI it comes from devDependencies.
// Exits 1 with a report when anything fails.

import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HUNT_FINDER_FIELDS, PAID_ODDS_FIELDS } from '../src/western-fields.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.QA_DIST ? resolve(process.env.QA_DIST) : join(ROOT, 'dist'); // QA_DIST: check a copy (--no-build)
const QA_FULL = process.env.QA_FULL === '1' || process.argv.includes('--full');
const HUNT_SAMPLE = Number(process.env.QA_HUNT_SAMPLE || 30);
const UNIT_SAMPLE = Number(process.env.QA_UNIT_SAMPLE || 10);
const OTHER_SAMPLE = Number(process.env.QA_OTHER_SAMPLE || 10); // other large generated page sets
const SEED = Number(process.env.QA_SEED || 159);

// ---------------------------------------------------------------------------
// Required URLs
const DIRECT_ROUTES = [ // spec §41
  '/', '/oregon/', '/idaho/', '/new-mexico/', '/hunts/', '/strategy/', '/pricing/', '/account/',
  '/privacy/', '/terms/', '/support/', '/delete-account/', '/sources/',
];
const COMPLIANCE_ROUTES = [ // spec §43/§105
  '/compliance/', '/privacy/', '/privacy-choices/', '/delete-account/', '/terms/', '/support/', '/contact/',
  '/billing-help/', '/disclaimer/', '/sources/', '/methodology/', '/report-data/',
];
const CONTRACT_ROUTES = [ // docs/ARCHITECTURE.md mount points + data status (§83)
  '/hunts/compare/', '/account/reset/', '/five-year-plan/', '/data-status/', '/apps/', '/states/',
];
const REQUIRED = [...new Set([...DIRECT_ROUTES, ...COMPLIANCE_ROUTES, ...CONTRACT_ROUTES])];
// Old single-file URLs (the previous site, store listings, app links). Each must end on a real 200 page.
const LEGACY_ROUTES = ['/privacy.html', '/privacy-choices.html', '/terms.html', '/support.html'];

// Public/paid split comes from src/data.mjs so QA and the build can never disagree.
const { PUBLIC_FIELDS: PUBLIC_FIELD_LIST, isPublicDetail, slugify } = await import(new URL('../src/data.mjs', import.meta.url).href);
const PUBLIC_FIELDS = new Set([...PUBLIC_FIELD_LIST, 'details']);
// App files that are paid as a whole (docs/APP-DATA.md); they may only live under dist/_data/.
const PAID_APP_FILES = /^(draw-odds|projected-odds|harvest|premium-hunts)\.json$/;

// Visible-text strings that must never ship (§98).
const BAD_TEXT = [
  [/lorem ipsum/i, 'Lorem ipsum'],
  [/\bTODO\b/, 'TODO'],
  [/\bFIXME\b/, 'FIXME'],
  [/\bTBD\b/, 'TBD'],
  [/\[(?:placeholder|insert|your [a-z ]+ here)[^\]]*\]/i, '[placeholder]'],
  [/\bplaceholder (?:text|content|copy|image|data)\b/i, 'placeholder text'],
  [/\bundefined\b/, 'undefined'],
  [/\bNaN\b/, 'NaN'],
  [/\[object Object\]/, '[object Object]'],
  [/\bnull\b(?!\s*(?:and|or|if|when))/, 'null'],
];

// ---------------------------------------------------------------------------
const failures = [];
const fail = (where, msg) => failures.push(`${where}: ${msg}`);
const log = (...a) => console.log('[qa]', ...a);

if (!process.argv.includes('--no-build')) {
  log('building…');
  const r = spawnSync(process.execPath, ['build.mjs'], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('[qa] build failed');
    process.exit(1);
  }
}
if (!existsSync(join(DIST, 'index.html'))) {
  console.error('[qa] dist/index.html missing — run node build.mjs');
  process.exit(1);
}

const { SITE } = await import(new URL('../site.config.mjs', import.meta.url).href);

// ---------------------------------------------------------------------------
// _headers: every block that matches the path, like Cloudflare Pages (minus HSTS/upgrade-insecure-requests,
// which don't make sense on http://127.0.0.1) so CSP violations show up in the browser.
const ruleRegex = (pattern) => {
  // Cloudflare syntax: `*` = splat (any characters), `:name` = one path segment.
  let re = '';
  for (const part of pattern.split(/(\*|:[A-Za-z]\w*)/)) {
    if (part === '*') re += '(?<splat>.*)';
    else if (/^:[A-Za-z]\w*$/.test(part)) re += `(?<${part.slice(1)}>[^/]+)`;
    else re += part.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
};
function parseHeaders() {
  const blocks = [];
  if (!existsSync(join(DIST, '_headers'))) return blocks;
  let cur = null;
  for (const line of readFileSync(join(DIST, '_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pattern = line.trim();
      cur = /^https?:/.test(pattern) ? null : { pattern, re: ruleRegex(pattern), headers: {} };
      if (cur) blocks.push(cur);
      continue;
    }
    if (!cur) continue;
    const i = line.indexOf(':');
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (/^strict-transport-security$/i.test(k)) continue;
    if (/^content-security-policy$/i.test(k)) v = v.replace(/;\s*upgrade-insecure-requests/, '');
    cur.headers[k] = cur.headers[k] ? `${cur.headers[k]}, ${v}` : v;
  }
  return blocks;
}
const HEADER_BLOCKS = parseHeaders();
const headersFor = (path) => {
  const out = {};
  for (const b of HEADER_BLOCKS) if (b.re.test(path)) Object.assign(out, b.headers);
  return out;
};
const HEADERS = HEADER_BLOCKS.find((b) => b.pattern === '/*')?.headers || {};
if (!HEADERS['Content-Security-Policy']) fail('_headers', 'no Content-Security-Policy on /*');
if (!/max-age=\d+/.test(headersFor('/data/oregon/2026.json')['Cache-Control'] || '')) fail('_headers', 'no Cache-Control for /data/*');

// _redirects (Cloudflare Pages semantics): first matching rule wins and runs before static files;
// `*` → :splat, `:name` placeholders; status 301/302/303/307/308 redirect (default 302), 200 rewrites.
function parseRedirects() {
  const rules = [];
  const f = join(DIST, '_redirects');
  if (!existsSync(f)) return rules;
  readFileSync(f, 'utf8').split('\n').forEach((raw, n) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const [from, to, code = '302', ...rest] = line.split(/\s+/);
    const where = `_redirects line ${n + 1}`;
    const status = Number(code.replace(/!$/, ''));
    if (!from || !to || rest.length || ![200, 301, 302, 303, 307, 308].includes(status)) return fail(where, `cannot parse "${line}"`);
    if (!from.startsWith('/')) return fail(where, `source must start with / ("${from}")`);
    if (status === 200 && /\*/.test(from) && /^\/(index\.html)?$/.test(to)) fail(where, `catch-all "${line}" serves the homepage for every URL (missing pages would return 200)`);
    rules.push({ from, to, status, re: ruleRegex(from) });
  });
  if (rules.length > 2100) fail('_redirects', `${rules.length} rules (Cloudflare Pages limit: 2,000 static + 100 dynamic)`);
  return rules;
}
const REDIRECTS = parseRedirects();
const matchRedirect = (path) => {
  for (const r of REDIRECTS) {
    const m = path.match(r.re);
    if (!m) continue;
    let to = r.to;
    for (const [k, v] of Object.entries(m.groups || {})) to = to.replaceAll(`:${k}`, v ?? '');
    return { ...r, to };
  }
  return null;
};

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
};

// Western hunt pages (/<western slug>/hunts/<code>/) are rendered by a Pages Function, not files. The server runs
// that Function (functions/[state]/hunts/[code].js) with env.ASSETS reading dist/, as Cloudflare Pages would.
const { onRequest: westernHuntFn } = await import(new URL('../functions/[state]/hunts/[code].js', import.meta.url).href);
const { WESTERN_SLUGS } = await import(new URL('../src/western-slugs.mjs', import.meta.url).href);
async function runWesternHunt(req, url, m, res) {
  const origin = `http://${req.headers.host || '127.0.0.1'}`;
  const ctx = {
    request: new Request(origin + url.pathname + url.search, { method: req.method }),
    params: { state: m[1], code: m[2] },
    env: {
      ASSETS: {
        async fetch(r) {
          const f = join(DIST, decodeURIComponent(new URL(r.url).pathname));
          if (!f.startsWith(DIST) || !existsSync(f) || !statSync(f).isFile()) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/html' } });
          return new Response(readFileSync(f), { headers: { 'content-type': TYPES[extname(f)] || 'application/octet-stream' } });
        },
      },
    },
    next: async () => null,
  };
  const r = await westernHuntFn(ctx);
  if (!r) return false;
  const headers = Object.fromEntries(r.headers.entries());
  res.writeHead(r.status, headers);
  res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()));
  return true;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  const send = (status, body, type, extra = {}) => {
    res.writeHead(status, { ...headersFor(p), 'Content-Type': type, ...extra });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  if (p.startsWith('/api/') || p.startsWith('/_data/')) {
    return send(503, JSON.stringify({ error: 'no backend in static QA server' }), 'application/json');
  }
  if (p.includes('..') || /^\/_(headers|routes\.json|redirects)$/.test(p)) return notFound();
  const rd = matchRedirect(p);
  if (rd && rd.status !== 200) return send(rd.status, '', 'text/plain', { Location: rd.to + (rd.to.includes('?') ? '' : url.search) });
  if (rd) p = new URL(rd.to, 'http://x').pathname; // 200 = rewrite: serve the target, URL stays
  let file = join(DIST, p);
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!p.endsWith('/')) return send(308, '', 'text/plain', { Location: p + '/' + url.search });
    file = join(file, 'index.html');
  }
  if (!existsSync(file) || !statSync(file).isFile()) {
    const wm = /^\/([a-z-]+)\/hunts\/([^/]+)\/?$/.exec(p);
    if (wm && WESTERN_SLUGS.includes(wm[1]) && (await runWesternHunt(req, url, wm, res))) return;
    return notFound();
  }
  return send(200, readFileSync(file), TYPES[extname(file)] || 'application/octet-stream');

  function notFound() {
    const f = join(DIST, '404.html');
    send(404, existsSync(f) ? readFileSync(f) : 'Not found', 'text/html; charset=utf-8');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
log(`serving ${DIST === join(ROOT, "dist") ? "dist/" : DIST} at ${BASE}`);

// ---------------------------------------------------------------------------
// Static checks on dist/ files
function walk(dir, acc = []) {
  for (const n of readdirSync(dir)) {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) walk(f, acc);
    else acc.push(f);
  }
  return acc;
}
const files = walk(DIST);
// Cloudflare Pages takes at most 20,000 files per deploy; keep a margin.
const FILE_BUDGET = 19000;
log(`dist file count: ${files.length} (budget ${FILE_BUDGET})`);
if (files.length > FILE_BUDGET) fail('dist', `${files.length} files, over the ${FILE_BUDGET} budget (Cloudflare Pages allows 20,000)`);
const htmlFiles = files.filter((f) => f.endsWith('.html'));
const routeOf = (f) => {
  const rel = f.slice(DIST.length).replace(/\\/g, '/');
  return rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel;
};
const visibleText = (html) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ');

const pageMeta = new Map(); // route → { noindex }
for (const f of htmlFiles) {
  const route = routeOf(f);
  const html = readFileSync(f, 'utf8');
  const noindex = /<meta name="robots" content="[^"]*noindex/i.test(html);
  pageMeta.set(route, { noindex });

  // Inline scripts / handlers (blocked by CSP script-src 'self').
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1];
    if (/type="application\/ld\+json"/i.test(attrs)) {
      try { JSON.parse(m[2]); } catch { fail(route, 'invalid JSON-LD'); }
      continue;
    }
    if (!/\bsrc=/.test(attrs)) fail(route, `inline <script> (blocked by CSP): ${m[2].trim().slice(0, 80)}…`);
  }
  for (const m of html.matchAll(/<[a-z][^>]*\s(on[a-z]+)=["'][^>]*>/gi)) fail(route, `inline event handler ${m[1]}= (blocked by CSP)`);
  if (/href="javascript:/i.test(html)) fail(route, 'javascript: URL');

  // Banned strings in visible text and attribute values.
  const text = visibleText(html);
  for (const [re, label] of BAD_TEXT) {
    const m = text.match(re);
    if (m) fail(route, `contains "${label}" in text: …${text.slice(Math.max(0, m.index - 40), m.index + 40).trim()}…`);
  }
  for (const m of html.matchAll(/(href|src|alt|content|title|aria-label|value)="(undefined|null|NaN)"/g)) fail(route, `${m[1]}="${m[2]}"`);

  // Head metadata (§77).
  if (!/<html lang="[a-z]/i.test(html)) fail(route, 'missing <html lang>');
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1]?.trim();
  if (!title) fail(route, 'missing <title>');
  if (!/<h1[\s>]/.test(html)) fail(route, 'missing <h1>');
  if (!noindex) {
    if (!/<meta name="description" content="[^"]{20,}"/.test(html)) fail(route, 'missing/short meta description');
    const canon = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    if (!canon) fail(route, 'missing canonical');
    else if (canon !== SITE.url + route) fail(route, `canonical ${canon} ≠ ${SITE.url + route}`);
  }
  if (/<meta http-equiv="refresh"/i.test(html)) fail(route, 'meta refresh redirect');
}
log(`static checks on ${htmlFiles.length} HTML files`);

// Duplicate titles among indexable pages.
{
  const seen = new Map();
  for (const f of htmlFiles) {
    const route = routeOf(f);
    if (pageMeta.get(route).noindex) continue;
    const t = readFileSync(f, 'utf8').match(/<title>([^<]*)<\/title>/)?.[1];
    if (t && seen.has(t)) fail(route, `duplicate <title> with ${seen.get(t)}: ${t}`);
    else if (t) seen.set(t, route);
  }
}

// ---------------------------------------------------------------------------
// Paid data must never reach public files (§38). Public = src/data.mjs PUBLIC_FIELDS + `details` filtered by
// isPublicDetail; everything else (odds, applicants, points, projections, harvest …) is paid and may only be
// in dist/_data/ (blocked by the API middleware).
const SRC_STATES = join(ROOT, 'data', 'states');
const huntsByRoute = new Map(); // "/oregon/hunts/119a/" → Set of hunt codes
const paidDetailKeys = new Set();
for (const state of existsSync(SRC_STATES) ? readdirSync(SRC_STATES) : []) {
  const dir = join(SRC_STATES, state);
  if (!statSync(dir).isDirectory()) continue;
  for (const f of readdirSync(dir).filter((n) => /^\d{4}\.json$/.test(n))) {
    let doc;
    try { doc = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { continue; }
    for (const h of doc.hunts || []) {
      if (h.huntCode == null) continue;
      const r = `/${state}/hunts/${slugify(h.huntCode)}/`;
      if (!huntsByRoute.has(r)) huntsByRoute.set(r, new Set());
      huntsByRoute.get(r).add(String(h.huntCode));
      for (const k of Object.keys(h.details || {})) if (!isPublicDetail(k)) paidDetailKeys.add(k);
    }
  }
}
for (const k of PUBLIC_FIELD_LIST) paidDetailKeys.delete(k);
// Distinctive paid key names (camelCase or with digits, 8+ characters: "pointDrawRows", not "description")
// are searched for in every public HTML/JSON/JS file; generic names are only checked inside hunt records.
const DISTINCT_PAID = [...paidDetailKeys].filter((k) => k.length >= 8 && /[A-Z0-9_]/.test(k));
// `tags` (the tag count) is free (Joe, 2026-12) and is in PUBLIC_FIELDS, so it is not listed here.
const PAID_TOP = ['drawType', 'applicants', 'successful', 'pointsDrawn', 'harvestSuccess', 'conflicts', 'notes'];
const paidKeyRe = DISTINCT_PAID.length
  ? new RegExp(`["'](${DISTINCT_PAID.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})["']\\s*:`)
  : null;
log(`paid-field scan: ${DISTINCT_PAID.length} distinctive paid detail keys`);

const relDist = (f) => f.slice(DIST.length).replace(/\\/g, '/');
const publicDist = (f) => !relDist(f).startsWith('/_data/');
const dataJson = files.filter((f) => /^\/data\/.+\.json$/.test(relDist(f)));
for (const f of dataJson) {
  const where = routeOf(f);
  const name = f.split(/[\\/]/).pop();
  if (relDist(f).startsWith('/data/app/') && (PAID_APP_FILES.test(name) || relDist(f).includes('/extra/'))) {
    fail(where, 'paid app file published under /data/ (must stay in _data/)');
    continue;
  }
  let doc;
  try { doc = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { fail(where, `invalid JSON: ${e.message}`); continue; }
  if (relDist(f).startsWith('/data/w/')) {
    // Western Hunt Finder lists (src/western-emit.mjs huntFinderRow): only HUNT_FINDER_FIELDS, never an odds field.
    const allowed = new Set(HUNT_FINDER_FIELDS);
    const bad = new Set();
    for (const h of Array.isArray(doc?.hunts) ? doc.hunts : []) for (const k of Object.keys(h || {})) if (!allowed.has(k)) bad.add(k);
    const text = JSON.stringify(doc);
    for (const k of PAID_ODDS_FIELDS) if (text.includes(`"${k}":`)) bad.add(k);
    if (bad.size) fail(where, `paid or unknown fields in the western Hunt Finder list: ${[...bad].join(', ')}`);
    continue;
  }
  const hunts = Array.isArray(doc?.hunts) ? doc.hunts : [];
  let reported = 0;
  for (const h of hunts) {
    if (!h || typeof h !== 'object' || reported >= 3) continue;
    const extra = Object.keys(h).filter((k) => !PUBLIC_FIELDS.has(k));
    const paidDetails = Object.keys(h.details && typeof h.details === 'object' ? h.details : {}).filter((k) => !isPublicDetail(k));
    if (extra.length || paidDetails.length) {
      reported++;
      fail(where, `paid fields in public data (hunt ${h.huntCode ?? h.id}): ${[...extra, ...paidDetails.map((k) => 'details.' + k)].join(', ')}`);
    }
  }
}
// Paid key names anywhere in public HTML / JSON / JS (embedded JSON, data blobs).
for (const f of files.filter((f) => publicDist(f) && /\.(html|json|js|mjs)$/.test(f))) {
  const body = readFileSync(f, 'utf8');
  const m = paidKeyRe && body.match(paidKeyRe);
  if (m) fail(routeOf(f), `public file contains paid field "${m[1]}"`);
  if (/\.html$/.test(f)) {
    for (const k of PAID_TOP) {
      if (new RegExp(`"${k}"\\s*:\\s*[\\[{0-9"]`).test(body.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')) &&
          /"huntCode"\s*:/.test(body)) { fail(routeOf(f), `embedded hunt data contains paid field "${k}"`); break; }
    }
  }
}

// ---------------------------------------------------------------------------
// Hunt pages: every one names its hunt code, cites an official source and carries the disclaimer.
const HUNT_ROUTE = /^\/([a-z-]+)\/hunts\/([^/]+)\/$/;
const UNIT_ROUTE = /^\/([a-z-]+)\/units\/([^/]+)\/$/;
let huntPages = 0;
for (const f of htmlFiles) {
  const route = routeOf(f);
  const m = route.match(HUNT_ROUTE);
  if (!m || m[1] === 'hunts') continue;
  huntPages++;
  const html = readFileSync(f, 'utf8');
  const main = html.match(/<main[^>]*>([\s\S]*)<\/main>/)?.[1] ?? html;
  const text = visibleText(main);
  const codes = huntsByRoute.get(route);
  if (!codes) fail(route, 'hunt page for a hunt code that is not in data/states/');
  else if (![...codes].some((c) => text.includes(c) || text.toUpperCase().includes(c.toUpperCase()))) fail(route, `hunt code ${[...codes].join('/')} not shown on the page`);
  if (!/official sources?/i.test(text)) fail(route, 'hunt page has no "Official source(s)" section');
  if (!/not affiliated with/i.test(visibleText(html))) fail(route, 'hunt page has no government non-affiliation disclaimer');
}
log(`hunt-page checks on ${huntPages} hunt pages`);

// ---------------------------------------------------------------------------
// Videos: every video/poster URL in public files must be https on the app's video host
// (data/app/<state>/videos.json baseUrl), and the CSP must allow that host for media.
const VIDEO_HOSTS = new Set();
for (const state of existsSync(join(ROOT, 'data', 'app')) ? readdirSync(join(ROOT, 'data', 'app')) : []) {
  const vf = join(ROOT, 'data', 'app', state, 'videos.json');
  if (!existsSync(vf)) continue;
  try {
    const v = JSON.parse(readFileSync(vf, 'utf8'));
    if (v.baseUrl) VIDEO_HOSTS.add(new URL(v.baseUrl).host);
  } catch (e) { fail(`data/app/${state}/videos.json`, `unreadable: ${e.message}`); }
}
{
  const csp = HEADERS['Content-Security-Policy'] || '';
  const directive = (name) => (csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(name + ' ')) || '').split(/\s+/).slice(1);
  const media = directive('media-src');
  const img = directive('img-src');
  for (const host of VIDEO_HOSTS) {
    if (!media.some((src) => src === `https://${host}` || src === host)) fail('_headers', `CSP media-src does not allow the video host https://${host}`);
    if (!img.some((src) => src === `https://${host}` || src === host)) fail('_headers', `CSP img-src does not allow video posters from https://${host}`);
  }
  if (media.some((s) => s === '*' || s === 'https:' || /\*\./.test(s))) fail('_headers', `CSP media-src is too broad: ${media.join(' ')}`);
}
const VIDEO_URL_RE = /https?:\/\/[^\s"'<>()\\]+?\.(?:mp4|m4v|webm|mov|m3u8)(?=[\s"'<>()\\?#]|$)/gi;
const VIDEO_ATTR_RE = /<(?:video|source)\b[^>]*\s(?:src|poster)="([^"]+)"/gi;
let videoRefs = 0;
for (const f of files.filter((f) => publicDist(f) && /\.(html|json|js|mjs)$/.test(f))) {
  const body = readFileSync(f, 'utf8');
  const urls = new Set([...body.matchAll(VIDEO_URL_RE)].map((m) => m[0]));
  if (f.endsWith('.html')) for (const m of body.matchAll(VIDEO_ATTR_RE)) urls.add(m[1].replace(/&amp;/g, '&'));
  for (const raw of urls) {
    videoRefs++;
    let u;
    try { u = new URL(raw, SITE.url + '/'); } catch { fail(routeOf(f), `bad video URL ${raw}`); continue; }
    if (u.protocol !== 'https:' || !VIDEO_HOSTS.has(u.host)) {
      fail(routeOf(f), `video URL not on the allowed host (${[...VIDEO_HOSTS].join(', ') || 'none configured'}): ${raw.slice(0, 120)}`);
    }
  }
}
log(`video URL checks: ${videoRefs} reference(s), allowed host(s): ${[...VIDEO_HOSTS].join(', ') || 'none'}`);

for (const need of ['version.json', 'robots.txt', 'sitemap.xml', '404.html', '500.html', 'site.webmanifest', 'apple-touch-icon.png', '_routes.json', 'data/index.json']) {
  if (!existsSync(join(DIST, need))) fail('dist', `missing ${need}`);
}
try {
  const v = JSON.parse(readFileSync(join(DIST, 'version.json'), 'utf8'));
  if (!v.version || !v.builtAt) fail('version.json', 'missing version/builtAt');
} catch { /* reported above */ }
try {
  const r = JSON.parse(readFileSync(join(DIST, '_routes.json'), 'utf8'));
  if (r.include?.includes('/*')) fail('_routes.json', 'Functions would run for every static page');
} catch { /* reported above */ }

// ---------------------------------------------------------------------------
// HTTP checks: required routes, link crawl, sitemap.
const statusCache = new Map();
async function status(path) {
  if (!statusCache.has(path)) {
    statusCache.set(path, fetch(BASE + path, { redirect: 'manual' }).then(async (r) => ({ status: r.status, location: r.headers.get('location'), body: r.headers.get('content-type')?.includes('html') ? await r.text() : '' })));
  }
  return statusCache.get(path);
}

const homeTitle = (await status('/')).body.match(/<title>([^<]*)<\/title>/)?.[1];
for (const route of REQUIRED) {
  const r = await status(route);
  if (r.status !== 200) { fail(route, `required route returned ${r.status}${r.location ? ' → ' + r.location : ''}`); continue; }
  if (route === '/') continue;
  const title = r.body.match(/<title>([^<]*)<\/title>/)?.[1];
  if (title === homeTitle) fail(route, 'serves the homepage title (homepage fallback?)');
  const main = r.body.match(/<main[^>]*>([\s\S]*)<\/main>/)?.[1] || '';
  const words = visibleText(main).trim().split(' ').length;
  if (words < 25) fail(route, `too little content in <main> (${words} words)`);
}
// Legacy URLs: follow redirects (max 5 hops) and require a real page at the end.
for (const route of LEGACY_ROUTES) {
  let path = route;
  let r;
  const hops = [];
  for (let i = 0; i < 6; i++) {
    r = await status(path);
    if (![301, 302, 303, 307, 308].includes(r.status) || !r.location) break;
    path = new URL(r.location, BASE + path).pathname;
    hops.push(`${r.status} → ${path}`);
  }
  const via = hops.length ? ` (${hops.join(', ')})` : '';
  if (r.status !== 200) { fail(route, `legacy URL ends with ${r.status}${via}`); continue; }
  const title = r.body.match(/<title>([^<]*)<\/title>/)?.[1];
  if (title === homeTitle) fail(route, `legacy URL lands on the homepage${via}`);
  const main = r.body.match(/<main[^>]*>([\s\S]*)<\/main>/)?.[1] || '';
  const words = visibleText(main).trim().split(' ').length;
  if (words < 25) fail(route, `legacy URL lands on a page with too little content (${words} words)${via}`);
  const want = route.replace(/\.html$/, '/');
  if (path !== want) fail(route, `legacy URL lands on ${path}, expected ${want}${via}`);
}

const nf = await status('/qa-this-page-does-not-exist/');
if (nf.status !== 404) fail('/qa-this-page-does-not-exist/', `unknown URL returned ${nf.status}, expected 404`);
const noSlash = await status('/oregon');
if (![200, 301, 308].includes(noSlash.status)) fail('/oregon', `returned ${noSlash.status}`);

// Crawl internal links breadth-first from / and every built page.
const pageRoutes = new Set();
const linkErrors = new Map(); // target → [from]
const queue = ['/', ...REQUIRED, ...[...pageMeta.keys()].filter((r) => r.endsWith('/'))];
const seenPages = new Set();
const linkRe = /\s(?:href|src)="([^"]+)"/g;
while (queue.length) {
  const route = queue.shift();
  if (seenPages.has(route)) continue;
  seenPages.add(route);
  const r = await status(route);
  if (r.status !== 200 || !r.body) continue;
  pageRoutes.add(route);
  for (const m of r.body.matchAll(linkRe)) {
    const raw = m[1].replace(/&amp;/g, '&');
    if (/^(mailto:|tel:|data:|#)/.test(raw)) continue;
    const u = new URL(raw, BASE + route);
    if (u.origin !== BASE) continue;
    if (u.pathname.startsWith('/api/')) continue;
    const target = u.pathname;
    const t = await status(target);
    if (t.status !== 200) {
      if (!linkErrors.has(target)) linkErrors.set(target, { status: t.status, from: new Set() });
      linkErrors.get(target).from.add(route);
    } else if (t.body && !seenPages.has(target)) queue.push(target);
  }
}
for (const [target, { status: s, from }] of linkErrors) {
  fail(target, `broken link (${s}) from ${[...from].slice(0, 5).join(', ')}${from.size > 5 ? ` +${from.size - 5} more` : ''}`);
}
log(`crawled ${pageRoutes.size} pages, ${statusCache.size} URLs`);

// Sitemap.
{
  const xml = readFileSync(join(DIST, 'sitemap.xml'), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  if (!locs.length) fail('sitemap.xml', 'no URLs');
  for (const loc of locs) {
    if (!loc.startsWith(SITE.url + '/')) { fail('sitemap.xml', `URL outside SITE.url: ${loc}`); continue; }
    const path = loc.slice(SITE.url.length);
    const r = await status(path);
    if (r.status !== 200) fail('sitemap.xml', `${loc} → ${r.status}`);
    else if (pageMeta.get(path)?.noindex) fail('sitemap.xml', `${loc} is noindex`);
  }
  const locSet = new Set(locs);
  for (const route of pageRoutes) {
    if (!pageMeta.get(route)?.noindex && !locSet.has(SITE.url + route)) fail(route, 'indexable page missing from sitemap.xml');
  }
}

// ---------------------------------------------------------------------------
// Browser checks.
function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try { return req('playwright'); } catch { /* fall through */ }
  try {
    const g = execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return createRequire(join(g, 'noop.js'))('playwright');
  } catch { return null; }
}
const pw = loadPlaywright();
if (!pw) {
  fail('playwright', 'not installed (npm i -D playwright && npx playwright install chromium)');
} else {
  // Group pages by route pattern. The first segment is never a wildcard (it is the state or the section); a later
  // segment becomes `*` when its parent has more than WILD children (hunt codes, unit ids, species, tools …).
  const WILD = 12;
  const routes = [...pageRoutes].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const children = new Map(); // "/oregon/hunts/" → Set of child segments
  for (const r of routes) {
    const parts = r.split('/').filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      const parent = '/' + parts.slice(0, i).join('/') + '/';
      if (!children.has(parent)) children.set(parent, new Set());
      children.get(parent).add(parts[i]);
    }
  }
  const patternOf = (r) => {
    const parts = r.split('/').filter(Boolean);
    return '/' + parts.map((seg, i) => (i > 0 && (children.get('/' + parts.slice(0, i).join('/') + '/')?.size || 0) > WILD ? '*' : seg)).join('/') + (r.endsWith('/') && parts.length ? '/' : '');
  };
  const groups = new Map(); // pattern → routes
  for (const r of routes) {
    const key = patternOf(r);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  // mulberry32: tiny deterministic PRNG.
  const rng = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const sample = (list, n, seedText) => {
    if (QA_FULL || list.length <= n) return list;
    let h = SEED;
    for (const c of seedText) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    const rand = rng(h);
    const a = [...list].sort();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a.slice(0, n);
  };
  const toCheck = [];
  const summary = [];
  for (const [key, list] of [...groups].sort()) {
    const literal = key.split('/').filter((x) => x && x !== '*');
    const kind = key.includes('*') ? literal[literal.length - 1] : '';
    const n = !key.includes('*') ? list.length : kind === 'hunts' ? HUNT_SAMPLE : kind === 'units' ? UNIT_SAMPLE : list.length > 40 ? OTHER_SAMPLE : list.length;
    const picked = sample(list, Math.max(1, n), key);
    toCheck.push(...picked);
    if (picked.length < list.length) summary.push(`${key} ${picked.length}/${list.length}`);
  }
  log(`browser-checking ${toCheck.length} of ${routes.length} pages in ${groups.size} route patterns${summary.length ? ` (sampled, seed ${SEED}: ${summary.join(', ')})` : ''}`);
  toCheck.push('/404.html', '/500.html');

  // axe-core (devDependency, pinned). Injected with page.evaluate, which the page's CSP does not block (an inline
  // <script> tag would be), so the CSP under test stays exactly as deployed.
  const QA_AXE = process.env.QA_AXE !== '0';
  let axeSource = null;
  if (QA_AXE) {
    try { axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'); }
    catch { fail('axe-core', 'not installed (npm i -D axe-core) — set QA_AXE=0 to skip the accessibility scan'); }
  }
  const AXE_OPTIONS = {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
    resultTypes: ['violations'],
    preload: false, // axe would otherwise fetch() cross-origin stylesheets, which the CSP's connect-src blocks
  };
  const axeSeen = new Map(); // "rule|selector" → count (one line per rule per page, totals at the end)

  const browser = await pw.chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  // Hermetic: no third-party requests (Google Fonts falls back to system fonts).
  await ctx.route((url) => !url.href.startsWith(BASE), (route) => route.abort());

  const checkPage = async (route) => {
    const page = await ctx.newPage();
    const errors = [];
    const isIgnorable = (url = '') => !url.startsWith(BASE) || url.startsWith(BASE + '/api/');
    page.on('pageerror', (e) => errors.push(`uncaught: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const url = m.location()?.url || '';
      const text = m.text();
      // Same-origin load failures are reported (with URL) by the response handler below.
      if (/Failed to load resource/.test(text)) return;
      if (/Refused to apply style .* MIME type \('text\/html'\)/.test(text)) return;
      if (/\/api\//.test(text) && /fetch|load|503|status/i.test(text)) return;
      errors.push(`console: ${text.slice(0, 200)}`);
    });
    page.on('response', (r) => {
      if (r.status() >= 400 && !isIgnorable(r.url()) && r.url() !== BASE + route) errors.push(`${r.status()} ${r.url().slice(BASE.length)}`);
    });
    try {
      const resp = await page.goto(BASE + route, { waitUntil: 'load', timeout: 20000 });
      const expected = route === '/404.html' || route === '/500.html' ? 200 : 200;
      if (resp.status() !== expected) fail(route, `browser got ${resp.status()}`);
      await page.waitForTimeout(300);
      const info = await page.evaluate(() => {
        const de = document.documentElement;
        const imgs = [...document.querySelectorAll('img')].filter((i) => !i.hasAttribute('alt')).map((i) => i.getAttribute('src'));
        const unlabeled = [...document.querySelectorAll('input, select, textarea')]
          .filter((el) => !['hidden', 'submit', 'button', 'reset', 'image'].includes(el.type))
          .filter((el) => !(el.labels && el.labels.length) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.title)
          .map((el) => el.name || el.id || el.tagName.toLowerCase());
        const t = document.body ? document.body.innerText : '';
        return { overflow: de.scrollWidth - de.clientWidth, imgs, unlabeled, text: t };
      });
      if (info.overflow > 1) fail(route, `horizontal overflow at 1366px (${info.overflow}px)`);
      if (info.imgs.length) fail(route, `<img> without alt: ${info.imgs.join(', ')}`);
      if (info.unlabeled.length) fail(route, `form fields without a label: ${info.unlabeled.join(', ')}`);
      for (const [re, label] of BAD_TEXT) {
        const m = info.text.match(re);
        if (m) fail(route, `rendered page shows "${label}": …${info.text.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ')}…`);
      }
      await page.setViewportSize({ width: 360, height: 780 });
      await page.waitForTimeout(100);
      const o360 = await page.evaluate(() => {
        const de = document.documentElement;
        const over = de.scrollWidth - de.clientWidth;
        let culprit = '';
        if (over > 1) {
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.right > de.clientWidth + 1 && r.width > 0) { culprit = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`; break; }
          }
        }
        return { over, culprit };
      });
      if (o360.over > 1) fail(route, `horizontal overflow at 360px (${o360.over}px, e.g. ${o360.culprit})`);
      await page.setViewportSize({ width: 1366, height: 900 });
      await page.waitForTimeout(50);

      // Structure: skip link → #main, exactly one <main>, data tables have header cells.
      const a11y = await page.evaluate(() => {
        const skip = document.querySelector('a.skip[href="#main"]');
        const mains = document.querySelectorAll('main').length;
        const target = document.getElementById('main');
        const badTables = [...document.querySelectorAll('main table')]
          .filter((t) => t.getAttribute('role') !== 'presentation' && !t.querySelector('th'))
          .map((t) => (t.id ? '#' + t.id : t.className ? 'table.' + String(t.className).trim().split(/\s+/).join('.') : 'table'));
        return { skip: !!skip, mains, target: !!target && target.tagName === 'MAIN', badTables };
      });
      if (!a11y.skip) fail(route, 'no "Skip to content" link to #main');
      if (a11y.mains !== 1) fail(route, `${a11y.mains} <main> landmarks (expected 1)`);
      if (!a11y.target) fail(route, '#main is not the <main> element');
      for (const t of a11y.badTables) fail(route, `data table without header cells (<th>): ${t}`);

      if (axeSource) {
        await page.evaluate(axeSource);
        const violations = await page.evaluate(async (opts) => {
          const r = await window.axe.run(document, opts);
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.map((n) => n.target.join(' ')) }));
        }, AXE_OPTIONS);
        for (const v of violations) {
          const key = v.id;
          axeSeen.set(key, (axeSeen.get(key) || 0) + 1);
          fail(route, `axe ${v.id} (${v.impact}): ${v.help} — ${v.targets.slice(0, 3).join(' | ')}${v.targets.length > 3 ? ` +${v.targets.length - 3} more` : ''}`);
        }
      }

    } catch (e) {
      fail(route, `browser load failed: ${e.message.split('\n')[0]}`);
    }
    for (const e of [...new Set(errors)]) fail(route, e);
    await page.close();
  };

  const CONC = 4;
  let i = 0;
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (i < toCheck.length) await checkPage(toCheck[i++]);
  }));
  // Keyboard: the first Tab lands on the visible skip link, and focused controls draw a visible outline.
  {
    const page = await ctx.newPage();
    try {
      await page.goto(BASE + '/', { waitUntil: 'load' });
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => {
        const el = document.activeElement;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { skip: el.matches('a.skip'), visible: r.left >= 0 && r.top >= 0 && r.width > 0, outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 };
      });
      if (!f.skip) fail('/', 'first Tab does not focus the "Skip to content" link');
      else if (!f.visible) fail('/', 'skip link is focused but not visible on screen');
      await page.keyboard.press('Tab');
      const o = await page.evaluate(() => { const cs = getComputedStyle(document.activeElement); return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2; });
      if (!o) fail('/', 'second focusable element has no visible focus outline');
    } catch (e) { fail('/', `keyboard check failed: ${e.message.split('\n')[0]}`); }
    await page.close();
  }

  await browser.close();
  log(`browser-checked ${toCheck.length} pages at 1366px and 360px${axeSource ? ' (axe-core ' + (JSON.parse(readFileSync(createRequire(import.meta.url).resolve('axe-core/package.json'), 'utf8')).version) + ')' : ''}`);
  if (axeSeen.size) log(`axe violations by rule (pages): ${[...axeSeen].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
}

server.close();

// ---------------------------------------------------------------------------
if (failures.length) {
  console.error(`\n[qa] FAILED — ${failures.length} problem(s):`);
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('\n[qa] PASSED — all checks green');
