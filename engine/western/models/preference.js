// Copied from jemmons25/ORHUNTPLAN planner/models/preference.js at 56d4291846b42e09af8e4c1958fc69150f2ed410 by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Preference points: tags go in order of points, with any share the state sets aside at random
// (how_tags_are_split in planner.json, for example Montana's nonresident combination 75% / 25%, Wyoming's
// nonresident 75% / 25%). The split, first-choice rule and cap are read from planner.json, never assumed.
import { makeModel, splitWords, systemQuote } from './common.js';

export default makeModel('preference', {
  describe(system, agency) {
    const split = splitWords(system);
    const parts = [`Preference points (${system.agency_name || 'preference point'}): ${split ? `tags go ${split}` : `${agency}'s split of tags is not recorded in HuntPlan`}.`];
    if (system.first_choice_only === true) parts.push('Points count only for your first choice.');
    if (system.points_max_held !== undefined && system.points_max_held !== null) parts.push(`No one may hold more than ${system.points_max_held} points.`);
    const q = systemQuote(system);
    if (q) parts.push(`${agency}: "${q.quote}"`);
    return parts.join(' ');
  },
  yearsNote(system) {
    const random = (system.how_tags_are_split || []).filter((s) => /random/.test(String(s.by)) && s.share_pct !== null && s.share_pct !== undefined);
    return random.length ? `${random.map((s) => `${s.share_pct}%`).join(' + ')} of tags also go at random, so applicants below this level can draw; that chance is the random pool's own figure, where printed.` : null;
  },
});
