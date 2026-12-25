// Copied from jemmons25/ORHUNTPLAN planner/models/bonus.js at e5042e0983062a9e9309e6dc553feb8d02398418 by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Bonus points: each point adds entries in a random drawing. Applicants at any level can draw; the table
// at your level is the agency's figure. Entries follow planner.json's entries_formula when given.
import { makeModel, splitWords, systemQuote } from './common.js';

export function entriesFrom(system, points, squared) {
  const f = system.entries_formula || null;
  if (!f || points === null || points === undefined) return { entries: null, basis: f ? 'points not entered' : 'how points turn into entries is not recorded; see the agency words' };
  const p = Number(points) + (Number(f.add_points_before) || 0);
  // The planner.json formula says whether points are squared; the model's own kind is used only when it is silent.
  const sq = typeof f.square === 'boolean' ? f.square : !!squared;
  const e = (sq ? p * p : p * (Number(f.per_point) || 1)) + (Number(f.plus) || 0);
  return { entries: e, basis: f.words || 'from the agency\'s rule' };
}

export default makeModel('bonus', {
  describe(system, agency) {
    const split = splitWords(system);
    const q = systemQuote(system);
    return [`Bonus points: each point gives more entries in a random drawing.`, split ? `Tags go ${split}.` : null,
      system.first_choice_only === true ? 'Points count only for your first choice.' : null, q ? `${agency}: "${q.quote}"` : null].filter(Boolean).join(' ');
  },
  entries: (system, points) => entriesFrom(system, points, false),
  yearsNote: (system, agency) => `In a bonus-point drawing applicants below this level also draw at random; the count is to the lowest level that drew in ${agency}'s table, not a sure draw.`,
});
