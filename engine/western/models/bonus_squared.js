// Copied from jemmons25/ORHUNTPLAN planner/models/bonus_squared.js at e5042e0983062a9e9309e6dc553feb8d02398418 by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Bonus points squared (for example Nevada, and Montana's permit drawings). Same reading as bonus; the
// entry count squares the points as planner.json's entries_formula says.
import { makeModel, splitWords, systemQuote } from './common.js';
import { entriesFrom } from './bonus.js';

export default makeModel('bonus_squared', {
  describe(system, agency) {
    const split = splitWords(system);
    const q = systemQuote(system);
    return [`Bonus points, squared: more points give many more entries in a random drawing.`, split ? `Tags go ${split}.` : null,
      system.first_choice_only === true ? 'Points count only for your first choice.' : null, q ? `${agency}: "${q.quote}"` : null].filter(Boolean).join(' ');
  },
  entries: (system, points) => entriesFrom(system, points, true),
  yearsNote: (system, agency) => `In a squared bonus-point drawing applicants below this level also draw at random; the count is to the lowest level that drew in ${agency}'s table, not a sure draw.`,
});
