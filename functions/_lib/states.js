// State registry for the API. Uses the single source of truth in src/states.mjs
// (plain data, no imports — bundles cleanly into Pages Functions).

import { STATES as ALL_STATES } from '../../src/states.mjs';

export const STATES = ALL_STATES.map(({ slug, name, status, dataYear }) => ({ slug, name, status, dataYear: dataYear ?? null }));
export const STATE_SLUGS = STATES.map((s) => s.slug);

export function getState(slug) {
  return STATES.find((s) => s.slug === slug) || null;
}
