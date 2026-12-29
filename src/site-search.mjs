// dist/data/site-search.json: every page but the hunts, as [path, title, more words], for the suggestions under the
// header's search box (public/js/site-tools.js). Loaded the first time someone uses the box.
import { NAV } from './nav.mjs';

const more = new Map(NAV.flatMap((g) => g.items || []).flatMap(([h, label, about]) => [].concat(h).map((x) => [x, `${label} ${about}`])));
const SKIP = /^\/(?:search|menu|link|compliance|account\/reset)\/$|^\/[a-z-]+\/hunts\/.+|\/rules\/[^/]+\/\d+\/$|\/rules\/no-topic\/$/;
const short = (t) => String(t).replace(/ \(page 1\)$/, '').replace(/ — HuntPlan planning tools$/, '').replace(/: (?:hunts, land and access|hunts in every unit|Codes, Units, Seasons & Tags|every application, date and rule)$/, '');

/** pages: the build's [{ path, title, noindex }]. */
export function siteSearchRows(pages) {
  const out = [];
  for (const p of pages) {
    const href = `/${p.path}`;
    if (p.path === '' || (p.noindex && href !== '/account/') || SKIP.test(href)) continue;
    out.push(more.has(href) ? [href, short(p.title), more.get(href)] : [href, short(p.title)]);
  }
  return out;
}
