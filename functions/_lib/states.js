// State registry for the API. Uses the single source of truth in src/states.mjs (plain data plus the western
// state profiles it imports — bundles cleanly into Pages Functions).
//
// This is the registry of the app-pack API (/api/hunts, /api/hunt) and of Access.states. The western states are
// live on the website, but their data and access go through /api/w/* and Access.western (functions/_lib/western.js,
// entitlements.js), so here they stay "coming-soon": they have no app pack, their state_<slug> entitlement (or a
// pick plan) unlocks them in Access.western only, and Access.states keeps its meaning (docs/WESTERN-DATA.md §6).

import { STATES as ALL_STATES } from '../../src/states.mjs';
import { WESTERN_SLUGS } from '../../src/western-slugs.mjs';

export const STATES = ALL_STATES.map(({ slug, name, status, dataYear }) => ({
  slug,
  name,
  status: WESTERN_SLUGS.includes(slug) ? 'coming-soon' : status,
  dataYear: WESTERN_SLUGS.includes(slug) ? null : dataYear ?? null,
}));
export const STATE_SLUGS = STATES.map((s) => s.slug);

export function getState(slug) {
  return STATES.find((s) => s.slug === slug) || null;
}

// The western states imported from the app repo's one-format files (src/western-slugs.mjs). Their access is
// Access.western (functions/_lib/entitlements.js), never Access.states, so Oregon, Idaho and the registry's
// other states behave exactly as before.
export { WESTERN_SLUGS };
export const isWesternState = (slug) => WESTERN_SLUGS.includes(slug);
