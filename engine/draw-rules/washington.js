// Washington (WDFW): "weighted-point" special permit drawing. WDFW prints no formula, so entries() is null on purpose.
// 2026 Big Game pamphlet PDF pages 18, 19; WAC 220-412-080.
import { averageWords, isTags, membersOf, no, plural, sumOf, yes } from './util.js';

export const RULES = { maxGroup: { deer: 8, elk: 8, turkey: 4, moose: 2, 'bighorn sheep': 2, 'mountain goat': 2, cougar: 2, bear: 2 }, choices: 4, qualityChoices: 2 };

/** The average. WDFW doesn't say whether it is rounded, so it is given exactly. */
export function partyPoints(list) {
  const m = membersOf(list);
  const average = sumOf(m) / m.length;
  return { points: average, average, roundingPublished: false };
}
/** Not published. */
export const entries = () => null;
export function split(permits) {
  if (!isTags(permits)) throw new RangeError('Permits must be a whole number, 1 or more');
  return { weightedTags: permits, pointTags: 0, randomTags: null };
}
/** The group can't be bigger than the species limit or the number of permits. */
export function largestGroup(species, permits) {
  return Math.min(RULES.maxGroup[species], permits);
}
export function eligibility(list, { species = 'elk', permits = Infinity } = {}) {
  const m = membersOf(list);
  const most = largestGroup(species, permits);
  if (m.length > most) return no(`${most} at most in a group for this hunt.`, 'If the number of permits available in a hunt category is less than the maximum group size, then the maximum group size is equal to the number of permits.');
  return yes(new Set(m.map((x) => x.residency)).size > 1 ? 'WDFW’s text neither allows nor forbids residents and nonresidents in one group.' : null);
}

export const calculators = [
  {
    id: 'group',
    title: 'Your group’s points and size',
    fields: [
      { key: 'species', type: 'select', label: 'Species', options: [['deer', 'Deer'], ['elk', 'Elk'], ['turkey', 'Fall turkey'], ['moose', 'Moose'], ['bighorn sheep', 'Bighorn sheep'], ['mountain goat', 'Mountain goat']], start: 'elk' },
      { key: 'members', type: 'members', label: 'Points in this category', max: 8, start: [9, 4, 1] },
      { key: 'permits', type: 'number', label: 'Permits in the hunt', min: 1, max: 5000, start: 5 },
    ],
    run({ species, members, permits }) {
      const e = eligibility(members, { species, permits });
      if (!e.ok) throw new RangeError(e.reason);
      const p = partyPoints(members);
      return {
        big: plural(p.points, 'point'),
        bigLabel: members.length > 1 ? 'Your group’s average' : 'Your points',
        steps: [
          members.length > 1 ? ['Average the points', averageWords(membersOf(members))] : null,
          members.length > 1 ? ['Round it?', 'WDFW doesn’t say'] : null,
          ['Largest group for this hunt', `${largestGroup(species, permits)} (the species limit is ${RULES.maxGroup[species]}, and never more than the permits)`],
          ['Entries in the drawing', 'Not published. WDFW says the draw is weighted by points but doesn’t print how.'],
        ].filter(Boolean),
        notes: [],
      };
    },
  },
];
