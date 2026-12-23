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
//   dist/engine/**                 copy of engine/ (browser imports /engine/index.js, /engine/plan.js)
//   dist/_data/states/**           full hunt data incl. paid fields. NOT public: the API
//                                  middleware (functions/) blocks direct /_data/* requests;
//                                  Functions read it via env.ASSETS.
//   dist/data/<state>/<year>.json  public fields only (src/data.mjs publicFields)
//   dist/data/index.json           { states: { <state>: [years] } }
//   dist/version.json              { version, builtAt, commit, dataVersion } (spec §84)
//   dist/404.html, dist/500.html   error pages (noindex)
//   dist/sitemap.xml, robots.txt
//
// Preview mode note: --relative rewrites root-absolute href/src/action attributes
// (including <script src="/js/...">) to relative paths. ES-module `import` statements
// inside /js/*.js and /engine/*.js stay root-absolute, and /api/* calls need a backend,
// so the interactive app parts only work under `npm run dev` (wrangler) — static
// content and navigation work from disk.

import { mkdirSync, rmSync, writeFileSync, readFileSync, cpSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { SITE } from './site.config.mjs';
import { layout, pageHead } from './src/layout.mjs';
import { pages } from './src/pages.mjs';

const relative = process.argv.includes('--relative');
const OUT = relative ? 'dist-preview' : 'dist';

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync('public', OUT, { recursive: true });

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

const all = pages();
const write = (file, html, path) => {
  const out = join(OUT, file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, relative ? relativize(html, path) : html);
};

for (const p of all) write(join(p.path, 'index.html'), layout(p), p.path);

// Error pages (Cloudflare Pages serves /404.html with a real 404 status).
const btnRow = `<div class="cta-row"><a class="btn btn-accent" href="/">HuntPlan home</a><a class="btn btn-ghost btn-ghost-dark" href="/states/">Explore states</a><a class="btn btn-ghost btn-ghost-dark" href="/support/">Support</a></div>`;
write(
  '404.html',
  layout({
    path: '404',
    title: 'Page not found',
    noindex: true,
    body: `${pageHead('404', 'That trail doesn’t go anywhere', 'The page you’re looking for doesn’t exist or has moved.')}
<section class="section"><div class="wrap">${btnRow}</div></section>`,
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
// Hunt data
const dataIndex = { states: {} };
let dataVersion = null;
if (existsSync('data/states')) {
  let publicFields = null;
  if (existsSync('src/data.mjs')) {
    try {
      ({ publicFields } = await import(pathToFileURL('src/data.mjs').href));
    } catch (e) {
      console.warn(`warning: src/data.mjs failed to load (${e.message}); public data JSON skipped`);
    }
  } else console.warn('warning: src/data.mjs missing; public data JSON skipped');

  cpSync('data/states', join(OUT, '_data', 'states'), { recursive: true });
  for (const state of readdirSync('data/states').sort()) {
    const dir = join('data/states', state);
    if (!statSync(dir).isDirectory()) continue;
    for (const f of readdirSync(dir).filter((n) => /^\d{4}\.json$/.test(n)).sort()) {
      const year = Number(f.slice(0, 4));
      const doc = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      (dataIndex.states[state] ||= []).push(year);
      if (doc.verifiedAt && (!dataVersion || doc.verifiedAt > dataVersion)) dataVersion = doc.verifiedAt;
      if (typeof publicFields === 'function') {
        const out = join(OUT, 'data', state, f);
        mkdirSync(dirname(out), { recursive: true });
        const { hunts = [], ...meta } = doc;
        writeFileSync(out, JSON.stringify({ ...meta, hunts: hunts.map((h) => publicFields(h)) }));
      }
    }
  }
}
mkdirSync(join(OUT, 'data'), { recursive: true });
writeFileSync(join(OUT, 'data', 'index.json'), JSON.stringify(dataIndex, null, 2));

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

// sitemap.xml + robots.txt (noindex pages excluded)
const today = builtAt.slice(0, 10);
const indexed = all.filter((p) => !p.noindex);
writeFileSync(
  join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexed
    .map((p) => `  <url><loc>${SITE.url}/${p.path}</loc><lastmod>${today}</lastmod></url>`)
    .join('\n')}\n</urlset>\n`
);
writeFileSync(
  join(OUT, 'robots.txt'),
  `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /_data/\n\nSitemap: ${SITE.url}/sitemap.xml\n`
);

console.log(
  `Built ${all.length} pages (${indexed.length} in sitemap) + 404/500 into ${OUT}/ (site URL ${SITE.url}); ` +
    `data: ${Object.keys(dataIndex.states).length} state(s)`
);
if (!existsSync(join(OUT, '_headers'))) console.warn('warning: _headers missing');
