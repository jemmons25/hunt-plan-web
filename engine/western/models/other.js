// Copied from jemmons25/ORHUNTPLAN planner/models/other.js at 090d04fc35c1686bea7a85be5b3a9560bdf6624e by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Any other system: the planner reads the published table and gives the agency's own words; nothing more.
import { makeModel, systemQuote, splitWords } from './common.js';

export default makeModel('other', {
  describe(system, agency) {
    const q = systemQuote(system);
    const split = splitWords(system);
    return [`${agency}'s own system (${system.agency_name || 'see the agency words'}).`, split ? `Tags go ${split}.` : null,
      q ? `${agency}: "${q.quote}"` : `${agency}'s words are not recorded in planner.json.`].filter(Boolean).join(' ');
  },
});
