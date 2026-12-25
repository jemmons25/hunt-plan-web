// { code: which paid records a hunt has } for the locked panel's wording on western hunt pages: words and a count of
// years, never a figure (proKinds in src/western-hunt-render.mjs). Build only.
import { huntWithheld, westernPaid } from './western-data.mjs';
import { withheldForPro } from './western-fields.mjs';
import { proKinds } from './western-hunt-render.mjs';

const cache = new Map();
/** Cached: src/western-emit.mjs asks while a state's paid data is in memory, src/western-hunt-pages.mjs after that. */
export function proKindsFor(slug) {
  if (!cache.has(slug)) {
    const paid = westernPaid(slug);
    cache.set(slug, paid && Object.fromEntries(Object.entries(paid.hunts).map(([code, h]) => [code, proKinds({ ...h, withheld: withheldForPro(huntWithheld(slug, code), h) })]).filter(([, k]) => k)));
  }
  return cache.get(slug);
}
