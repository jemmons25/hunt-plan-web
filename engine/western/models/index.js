// Copied from jemmons25/ORHUNTPLAN planner/models/index.js at e67507237b2a2e7a8077b928b2f594c02482904f by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// One draw model per point-system kind. Each reads its rules from the state's planner.json point_systems.
import none from './none.js';
import preference from './preference.js';
import bonus from './bonus.js';
import bonusSquared from './bonus_squared.js';
import weighted from './weighted.js';
import hybrid from './hybrid.js';
import loyalty from './loyalty.js';
import other from './other.js';

export const MODELS = { none, preference, bonus, bonus_squared: bonusSquared, weighted, hybrid, loyalty, other };

/** The model for a point system; with no system known, the plain table reader ("other"). */
export function modelFor(system) {
  if (!system) return other;
  return MODELS[system.kind] || other;
}

export { readPool, yearsUntil, allDrewLevel, splitWords } from './common.js';
