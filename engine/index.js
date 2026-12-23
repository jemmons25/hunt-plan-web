/**
 * HuntPlan engine — adapter registry.
 *
 * Pure ESM, no I/O. `getAdapter("oregon")` returns that state's adapter
 * (see docs/ARCHITECTURE.md for the interface); unknown states return null so
 * callers can show "Data Coming Soon" instead of guessing.
 */

import oregon from './oregon.js';
import idaho from './idaho.js';
import newMexico from './new-mexico.js';

const ADAPTERS = Object.freeze({
  [oregon.state]: oregon,
  [idaho.state]: idaho,
  [newMexico.state]: newMexico,
});

/**
 * @param {string} state state slug: "oregon" | "idaho" | "new-mexico"
 *        (case-insensitive; "new_mexico" / "New Mexico" also accepted)
 * @returns {object|null}
 */
export function getAdapter(state) {
  if (typeof state !== 'string') return null;
  const slug = state.trim().toLowerCase().replace(/[\s_]+/g, '-');
  return Object.prototype.hasOwnProperty.call(ADAPTERS, slug) ? ADAPTERS[slug] : null;
}

/** All registered adapters, in a stable order. */
export function listAdapters() {
  return Object.values(ADAPTERS);
}

export { buildMultiStatePlan } from './plan.js';
export * as common from './common.js';
