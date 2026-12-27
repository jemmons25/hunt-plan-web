// Copied from jemmons25/ORHUNTPLAN planner/models/loyalty.js at cc841dabca1d1b10bd7c837065352476885f68ba by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Loyalty points: points for applying (or holding a licence) year after year, used as the agency describes.
import { makeModel, systemQuote } from './common.js';

export default makeModel('loyalty', {
  describe(system, agency) {
    const q = systemQuote(system);
    return `Loyalty points (${system.agency_name || 'loyalty point'}): ${q ? `${agency}: "${q.quote}"` : `${agency}'s words are not recorded in HuntPlan`}.`;
  },
});
