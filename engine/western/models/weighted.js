// Copied from jemmons25/ORHUNTPLAN planner/models/weighted.js at b246335290f9444cbc4357bdd4eca1b1beee21bd by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Weighted points: points weight a random drawing in the way the agency describes (planner.json words and
// entries_formula). Same table reading as every model.
import { makeModel, splitWords, systemQuote } from './common.js';
import { entriesFrom } from './bonus.js';

export default makeModel('weighted', {
  describe(system, agency) {
    const split = splitWords(system);
    const q = systemQuote(system);
    return [`Weighted points (${system.agency_name || 'weighted point'}): points weight a random drawing.`, split ? `Tags go ${split}.` : null,
      q ? `${agency}: "${q.quote}"` : `${agency}'s words are not recorded in planner.json.`].filter(Boolean).join(' ');
  },
  entries: (system, points) => entriesFrom(system, points, false),
  yearsNote: (system, agency) => `Points weight a random drawing, so applicants below this level also draw; the count is to the lowest level that drew in ${agency}'s table.`,
});
