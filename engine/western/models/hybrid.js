// Copied from jemmons25/ORHUNTPLAN planner/models/hybrid.js at 090d04fc35c1686bea7a85be5b3a9560bdf6624e by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Hybrid: part of the tags to the most points, part in a points-weighted or plain random drawing (for
// example Utah's limited-entry 50% / 50%). The shares come from planner.json how_tags_are_split.
import { makeModel, splitWords, systemQuote } from './common.js';
import { entriesFrom } from './bonus.js';

export default makeModel('hybrid', {
  describe(system, agency) {
    const split = splitWords(system);
    const q = systemQuote(system);
    return [`Hybrid drawing (${system.agency_name || 'points'}): ${split ? `tags go ${split}` : 'the split is not recorded in planner.json'}.`,
      system.first_choice_only === true ? 'Points count only for your first choice.' : null, q ? `${agency}: "${q.quote}"` : null].filter(Boolean).join(' ');
  },
  entries: (system, points) => entriesFrom(system, points, false),
  yearsNote: (system, agency) => `Part of the tags go at random, so applicants below this level also draw; the count is to the lowest level that drew in ${agency}'s table.`,
});
