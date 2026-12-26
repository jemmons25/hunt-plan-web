// Copied from jemmons25/ORHUNTPLAN planner/models/loyalty.js at 9ec5bffd29747c4b8f117c3b0fc59b3177e784be by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Loyalty points: points for applying (or holding a licence) year after year, used as the agency describes.
import { makeModel, systemQuote } from './common.js';

export default makeModel('loyalty', {
  describe(system, agency) {
    const q = systemQuote(system);
    return `Loyalty points (${system.agency_name || 'loyalty point'}): ${q ? `${agency}: "${q.quote}"` : `${agency}'s words are not recorded in HuntPlan`}.`;
  },
});
