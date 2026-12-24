// Sitemap index for the whole site (called by build.mjs; checked by scripts/qa.mjs).
//
//   dist/sitemap.xml                 <sitemapindex> naming every part below (robots.txt points here)
//   dist/sitemap-pages.xml           every static, indexable page (-2, -3 … past SITEMAP_MAX_URLS)
//   dist/sitemap-hunts-<slug>.xml    the western states' hunt detail pages, /<slug>/hunts/<code>/. They are
//                                    rendered by a Pages Function (not static files), so search engines only
//                                    find them here. Codes come from dist/_data/w/<slug>/pub/index.json.
//
// Search engines take at most 50,000 URLs and 50 MB per sitemap file; parts stop at SITEMAP_MAX_URLS.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export const SITEMAP_MAX_URLS = 45000;

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Function-rendered hunt detail paths per western state, from the built shard indexes: { <slug>: [path] }. */
export function functionHuntPaths(out) {
  const res = {};
  const base = join(out, '_data', 'w');
  if (!existsSync(base)) return res;
  for (const slug of readdirSync(base).sort()) {
    const f = join(base, slug, 'pub', 'index.json');
    if (!existsSync(f)) continue;
    const idx = JSON.parse(readFileSync(f, 'utf8'));
    res[slug] = Object.keys(idx.codes || {}).map((code) => `${slug}/hunts/${encodeURIComponent(code)}/`);
  }
  return res;
}

/** True when functions/ has a route that renders /<state>/hunts/<code>/ (e.g. functions/[state]/hunts/[code].js). */
export function hasHuntFunction(functionsDir = 'functions') {
  if (!existsSync(functionsDir)) return false;
  const walk = (d) =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [relative(functionsDir, join(d, e.name)).replace(/\\/g, '/')]));
  return walk(functionsDir).some((p) => /^(\[[^\]/]+\]|[a-z-]+)\/hunts\/\[{1,2}[^\]/]+\]{1,2}\.(js|mjs|ts)$/.test(p));
}

/**
 * Write the sitemap index and its parts. pagePaths: static indexable paths ("" for the home page, "oregon/" …);
 * huntPaths: { <slug>: [path] } (Function-rendered; a path that is also a static page is listed once, in pages).
 * Returns { files: [name], urls: total }.
 */
export function writeSitemaps(out, { siteUrl, today, pagePaths, huntPaths = {}, maxUrls = SITEMAP_MAX_URLS }) {
  const parts = [];
  const seen = new Set();
  const add = (name, paths) => {
    const list = paths.filter((p) => !seen.has(p) && seen.add(p));
    for (let i = 0; i * maxUrls < list.length || (i === 0 && name === 'pages'); i++) {
      const chunk = list.slice(i * maxUrls, (i + 1) * maxUrls);
      const file = `sitemap-${name}${i ? `-${i + 1}` : ''}.xml`;
      writeFileSync(
        join(out, file),
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${chunk
          .map((p) => `  <url><loc>${xmlEsc(`${siteUrl}/${p}`)}</loc><lastmod>${today}</lastmod></url>`)
          .join('\n')}\n</urlset>\n`,
      );
      parts.push({ file, count: chunk.length });
    }
  };
  add('pages', pagePaths);
  for (const slug of Object.keys(huntPaths).sort()) add(`hunts-${slug}`, huntPaths[slug]);
  writeFileSync(
    join(out, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${parts
      .filter((p) => p.count)
      .map((p) => `  <sitemap><loc>${xmlEsc(`${siteUrl}/${p.file}`)}</loc><lastmod>${today}</lastmod></sitemap>`)
      .join('\n')}\n</sitemapindex>\n`,
  );
  return { files: parts.map((p) => p.file), urls: parts.reduce((n, p) => n + p.count, 0), parts };
}
