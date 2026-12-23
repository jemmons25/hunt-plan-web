#!/usr/bin/env node
// HuntPlan release QA (spec §41, §44, §77, §79, §98, §105).
//
//   node scripts/qa.mjs              build dist/, serve it, run every check
//   node scripts/qa.mjs --no-build   reuse the existing dist/
//   QA_MAX_PAGES=500 node scripts/qa.mjs   browser-check more pages (default 250)
//
// Serves dist/ with a tiny static server that behaves like Cloudflare Pages for
// static files (directory index.html, /dir → /dir/ redirect, real 404 status with
// 404.html, the `/*` headers from _headers incl. the CSP). There is no backend:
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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const MAX_PAGES = Number(process.env.QA_MAX_PAGES || 250);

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

const PUBLIC_FIELDS = new Set(['id', 'huntKey', 'state', 'year', 'huntCode', 'name', 'species', 'weapon', 'residency',
  'units', 'seasonStart', 'seasonEnd', 'bagLimit', 'sourceIds']);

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
// _headers: apply the `/*` block (minus HSTS/upgrade-insecure-requests, which
// don't make sense on http://127.0.0.1) so CSP violations show up in the browser.
function globalHeaders() {
  const out = {};
  if (!existsSync(join(DIST, '_headers'))) return out;
  let inGlobal = false;
  for (const line of readFileSync(join(DIST, '_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { inGlobal = line.trim() === '/*'; continue; }
    if (!inGlobal) continue;
    const i = line.indexOf(':');
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (/^strict-transport-security$/i.test(k)) continue;
    if (/^content-security-policy$/i.test(k)) v = v.replace(/;\s*upgrade-insecure-requests/, '');
    out[k] = v;
  }
  return out;
}
const HEADERS = globalHeaders();
if (!HEADERS['Content-Security-Policy']) fail('_headers', 'no Content-Security-Policy on /*');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
};

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  const send = (status, body, type, extra = {}) => {
    res.writeHead(status, { ...HEADERS, 'Content-Type': type, ...extra });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  if (p.startsWith('/api/') || p.startsWith('/_data/')) {
    return send(503, JSON.stringify({ error: 'no backend in static QA server' }), 'application/json');
  }
  if (p.includes('..') || /^\/_(headers|routes\.json|redirects)$/.test(p)) return notFound();
  let file = join(DIST, p);
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!p.endsWith('/')) return send(308, '', 'text/plain', { Location: p + '/' + url.search });
    file = join(file, 'index.html');
  }
  if (!existsSync(file) || !statSync(file).isFile()) return notFound();
  return send(200, readFileSync(file), TYPES[extname(file)] || 'application/octet-stream');

  function notFound() {
    const f = join(DIST, '404.html');
    send(404, existsSync(f) ? readFileSync(f) : 'Not found', 'text/html; charset=utf-8');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
log(`serving dist/ at ${BASE}`);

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

// Public data JSON must contain public fields only (§38).
for (const f of files.filter((f) => /[\\/]dist[\\/]data[\\/][^\\/]+[\\/]\d{4}\.json$/.test(f))) {
  const doc = JSON.parse(readFileSync(f, 'utf8'));
  for (const h of doc.hunts || []) {
    const extra = Object.keys(h).filter((k) => !PUBLIC_FIELDS.has(k));
    if (extra.length) { fail(routeOf(f), `paid fields in public data: ${extra.join(', ')}`); break; }
  }
}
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
  for (const route of pageRoutes) {
    if (!pageMeta.get(route)?.noindex && !locs.includes(SITE.url + route)) fail(route, 'indexable page missing from sitemap.xml');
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
  // Shallow pages first; generated hunt pages are sampled when there are many.
  const routes = [...pageRoutes].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const required = new Set(REQUIRED);
  const toCheck = [...new Set([...routes.filter((r) => required.has(r)), ...routes])].slice(0, MAX_PAGES);
  if (routes.length > toCheck.length) log(`browser-checking ${toCheck.length} of ${routes.length} pages (QA_MAX_PAGES)`);
  toCheck.push('/404.html', '/500.html');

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
  await browser.close();
  log(`browser-checked ${toCheck.length} pages at 1366px and 360px`);
}

server.close();

// ---------------------------------------------------------------------------
if (failures.length) {
  console.error(`\n[qa] FAILED — ${failures.length} problem(s):`);
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('\n[qa] PASSED — all checks green');
