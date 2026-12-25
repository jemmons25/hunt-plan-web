// The draw rules of each state, one module each. Used by /draw-systems/<slug>/ (src/draw-system-pages.mjs) and its
// "try it" calculator (public/js/draw-sim.js). Nothing here predicts a draw: it is the agency's own arithmetic.
export const DRAW_RULE_SLUGS = ['oregon', 'alaska', 'arizona', 'california', 'colorado', 'idaho', 'montana', 'nevada', 'new-mexico', 'utah', 'washington', 'wyoming'];
export const loadDrawRules = (slug) => {
  if (!DRAW_RULE_SLUGS.includes(slug)) return Promise.reject(new RangeError(`No draw rules for ${slug}`));
  return import(`./${slug}.js`);
};
