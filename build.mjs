// HuntPlan static site build. Zero dependencies — needs only Node 18+.
//
//   node build.mjs              → dist/ for Cloudflare Pages (clean URLs: /oregon/)
//   node build.mjs --relative   → dist-preview/ with relative links that work
//                                 when opened from disk or any sub-path
//
// Every route is written as <route>/index.html, so a browser refresh on any URL
// returns a real 200 page — no SPA catch-all, and unknown URLs get a real 404.

import { mkdirSync, rmSync, writeFileSync, cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SITE } from './site.config.mjs';
import { layout, pageHead } from './src/layout.mjs';
import { pages } from './src/pages.mjs';

const relative = process.argv.includes('--relative');
const OUT = relative ? 'dist-preview' : 'dist';

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync('public', OUT, { recursive: true });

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

// 404 page (Cloudflare Pages serves /404.html with a real 404 status)
write(
  '404.html',
  layout({
    path: '404',
    title: 'Page not found',
    body: `${pageHead('404', 'That trail doesn’t go anywhere', 'The page you’re looking for doesn’t exist or has moved.')}
<section class="section"><div class="wrap"><div class="cta-row"><a class="btn btn-accent" href="/">HuntPlan home</a><a class="btn btn-ghost" href="/states/" style="color:var(--forest)">Explore states</a><a class="btn btn-ghost" href="/support/" style="color:var(--forest)">Support</a></div></div></section>`,
  }).replace(/<link rel="canonical"[^>]*>\n/, '<meta name="robots" content="noindex">\n'),
  ''
);

// sitemap.xml + robots.txt
const today = new Date().toISOString().slice(0, 10);
writeFileSync(
  join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all
    .map((p) => `  <url><loc>${SITE.url}/${p.path}</loc><lastmod>${today}</lastmod></url>`)
    .join('\n')}\n</urlset>\n`
);
writeFileSync(join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE.url}/sitemap.xml\n`);

console.log(`Built ${all.length} pages + 404 into ${OUT}/ (site URL ${SITE.url})`);
if (!existsSync(join(OUT, '_headers'))) console.warn('warning: _headers missing');
