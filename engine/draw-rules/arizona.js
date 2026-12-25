// Arizona (AZGFD): bonus points add random numbers; up to 20 percent of tags go first by most points.
// 2026-27 Arizona Hunting Regulations, PDF pages 88, 89, 93, 94 (R12-4-104, -107, -114).
import { entriesFrom } from '../western/models/bonus.js';
import { averageWords, isTags, membersOf, no, plural, show, sumOf, yes } from './util.js';

export const RULES = { bonusPassPct: 20, maxGroup: 4, choices: 5, nrPct: 10, formula: { square: false, per_point: 1, plus: 1, words: 'one for the application, one for each group bonus point' } };
/** Species whose small hunts (10 tags or fewer) give nonresidents one tag at most. */
export const SMALL_HUNT_NR = ['antlered deer', 'bull elk', 'pronghorn', 'sandhill crane', 'turkey'];

/** Average, nearest whole number, .5 goes up. */
export function partyPoints(list) {
  const m = membersOf(list);
  const sum = sumOf(m);
  return { points: Math.floor((2 * sum + m.length) / (2 * m.length)), average: sum / m.length };
}
/** Random numbers for the application; only the lowest one counts. New numbers are drawn for each pass. */
export const entries = (points) => entriesFrom({ entries_formula: RULES.formula }, points, false).entries;

/** Bonus pass tags for one hunt number (not sheep or bison, whose 20 percent is counted statewide). */
export function split(tags) {
  if (!isTags(tags)) throw new RangeError('Tags must be a whole number, 1 or more');
  const exact = (tags * RULES.bonusPassPct) / 100;
  const bonusTags = tags === 1 ? 0 : tags < 5 ? 1 : Math.floor(exact); // 2 to 4 tags: one is reserved. "A maximum of 20%".
  return { bonusExact: exact, bonusTags, randomTags: tags - bonusTags };
}
/** Most tags nonresidents may get in one hunt number (deer, elk, javelina, pronghorn, crane, turkey). */
export function nonresidentCeiling(tags, species = 'bull elk') {
  if (!isTags(tags)) throw new RangeError('Tags must be a whole number, 1 or more');
  if (SMALL_HUNT_NR.includes(species) && tags <= 10) return tags === 1 ? 0 : 1;
  return Math.floor((tags * RULES.nrPct) / 100);
}
export function eligibility(list, { tagsLeft = null } = {}) {
  const m = membersOf(list);
  if (m.length > RULES.maxGroup) return no('Four people at most may apply as a group.', 'No more than four persons may apply as a group.');
  if (tagsLeft !== null && m.length > tagsLeft) return no('No one in the group gets a tag unless there are tags for everyone in it.', 'The Department shall not issue a hunt permit-tag to any group member unless sufficient hunt permit-tags are available for all group members.');
  return yes(null);
}

export const calculators = [
  {
    id: 'bonus',
    title: 'Your random numbers and the bonus pass',
    fields: [
      { key: 'members', type: 'members', label: 'Bonus points, with hunter education and loyalty points', max: RULES.maxGroup, start: [7, 4] },
      { key: 'tags', type: 'number', label: 'Tags in the hunt number', min: 1, max: 5000, start: 50 },
    ],
    run({ members, tags }) {
      const e = eligibility(members);
      if (!e.ok) throw new RangeError(e.reason);
      const p = partyPoints(members);
      const n = entries(p.points);
      const s = split(tags);
      return {
        big: plural(n, 'random number'),
        bigLabel: `${members.length > 1 ? 'Your group gets' : 'You get'}, in each pass`,
        steps: [
          members.length > 1 ? ['Average the points', averageWords(membersOf(members))] : null,
          members.length > 1 ? ['Round to the nearest whole number (.5 goes up)', show(p.points)] : null,
          ['Add one for the application', `${p.points} + 1 = ${n}`],
          ['Which one counts', 'Only the lowest'],
          ['Most tags in the bonus pass', tags === 1 ? 'None: one tag can’t be split' : tags < 5 ? '1 (a hunt with 2 to 4 tags keeps one)' : `20% of ${tags}, never more = ${s.bonusTags}`],
          ['Tags left for the random passes', String(s.randomTags)],
        ].filter(Boolean),
        notes: ['The bonus pass takes the most points first, and only for first and second choices. For bighorn sheep and bison the 20% is counted across the whole state.'],
      };
    },
  },
];
