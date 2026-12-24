// State registry for the API. Uses the single source of truth in src/states.mjs
// (plain data, no imports — bundles cleanly into Pages Functions).

import { STATES as ALL_STATES } from '../../src/states.mjs';
import { WESTERN_SLUGS } from '../../src/western-slugs.mjs';

export const STATES = ALL_STATES.map(({ slug, name, status, dataYear }) => ({ slug, name, status, dataYear: dataYear ?? null }));
export const STATE_SLUGS = STATES.map((s) => s.slug);

export function getState(slug) {
  return STATES.find((s) => s.slug === slug) || null;
}

// The western states imported from the app repo's one-format files (src/western-slugs.mjs). Their access is
// Access.western (functions/_lib/entitlements.js), never Access.states, so Oregon, Idaho and the registry's
// other states behave exactly as before.
export { WESTERN_SLUGS };
export const isWesternState = (slug) => WESTERN_SLUGS.includes(slug);
