// <link rel="modulepreload"> for the pages whose script is a tree of modules (Hunt Explorer, Search, Draw Odds). Without it
// a phone finds each layer of imports only after the one above has come down: four trips to the server before any hunt is
// asked for. build.mjs puts the links in <head>.
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';

export const PRELOAD_PAGES = { 'hunts/': '/js/hunt-finder.js', 'youth/hunts/': '/js/hunt-finder.js', 'search/': '/js/search.js', 'draw-odds/': '/js/draw-odds.js' };
const IMPORT = /^\s*(?:import|export)\s[^'"`;]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm;
const fileOf = (url) => (url.startsWith('/engine/') ? `.${url}` : `public${url}`);

/** Every module `entry` needs, itself first, as site addresses. Imports made only when needed (`await import()`) stay out. */
export function modulesOf(entry) {
  const out = [];
  const visit = (url) => {
    if (out.includes(url) || !existsSync(fileOf(url))) return;
    out.push(url);
    for (const m of readFileSync(fileOf(url), 'utf8').matchAll(IMPORT)) { const to = m[1] || m[2]; if (/^[./]/.test(to)) visit(to.startsWith('/') ? to : posix.join(posix.dirname(url), to)); }
  };
  visit(entry);
  return out;
}
export const withPreload = (html, path) => (PRELOAD_PAGES[path] ? html.replace('</head>', `${modulesOf(PRELOAD_PAGES[path]).map((u) => `<link rel="modulepreload" href="${u}">`).join('')}\n</head>`) : html);
