// Utah (DWR): bonus points (half by most points, half random with a number per point) and preference points (general
// deer: most points first). R657-62-8, R657-62-9, R657-62-18; Groups page.
import { entriesFrom } from '../western/models/bonus.js';
import { averageWords, countOf, isTags, membersOf, no, plural, show, sumOf, yes } from './util.js';

export const RULES = { reservedPct: 50, maxGroup: 4, formula: { square: false, per_point: 1, plus: 1, words: 'one for the species applied for, one for each bonus point' }, youthPct: 20, dedicatedPct: 15 };
const NO_GROUPS = ['once-in-a-lifetime', 'sportsman', 'black bear', 'limited-entry antlerless'];

/** Average, always rounded down, for bonus and preference points. */
export function partyPoints(list) {
  const m = membersOf(list);
  return { points: Math.floor(sumOf(m) / m.length), average: sumOf(m) / m.length };
}
export const entries = (points) => entriesFrom({ entries_formula: RULES.formula }, points, false).entries;

/** Bonus drawing halves. DWR prints no rule for an odd number of permits, except a single nonresident permit. */
export function split(permits) {
  if (!isTags(permits)) throw new RangeError('Permits must be a whole number, 1 or more');
  if (permits % 2 === 0) return { reservedExact: permits / 2, reservedTags: permits / 2, randomTags: permits / 2 };
  return { reservedExact: permits / 2, reservedTags: null, randomTags: null };
}
/** quota: permits left, { R, NR }. */
export function eligibility(list, { hunt = 'limited-entry', quota = null } = {}) {
  const m = membersOf(list);
  if (m.length > 1 && NO_GROUPS.includes(hunt)) return no(`No groups for ${hunt} hunts.`, 'Group applications are not accepted for Sportsman, Black Bear, Once-in-a-Lifetime Big Game and Limited-entry Antlerless hunts.');
  if (m.length > RULES.maxGroup) return no('Four people at most.', 'Up to four people may apply together');
  if (quota) for (const r of ['R', 'NR']) if (countOf(m, r) > (quota[r] || 0)) return no(`Not enough ${r === 'R' ? 'resident' : 'nonresident'} permits for the group.`, 'if the available permit or certificate of registration quota is not large enough to accommodate the group size, the group application will not be considered');
  return yes(null);
}

export const calculators = [
  {
    id: 'bonus',
    title: 'Bonus points: limited-entry hunts',
    fields: [
      { key: 'members', type: 'members', label: 'Bonus points', max: RULES.maxGroup, start: [7, 2] },
      { key: 'permits', type: 'number', label: 'Permits for your residency', min: 1, max: 5000, start: 20 },
    ],
    run({ members, permits }) {
      const e = eligibility(members);
      if (!e.ok) throw new RangeError(e.reason);
      const p = partyPoints(members);
      const n = entries(p.points);
      const s = split(permits);
      return {
        big: plural(n, 'draw number'),
        bigLabel: members.length > 1 ? 'Your group gets' : 'You get',
        steps: [
          members.length > 1 ? ['Average the points', averageWords(membersOf(members))] : null,
          members.length > 1 ? ['Round down, always', show(p.points)] : null,
          ['Permits held for the most points (50%)', s.reservedTags === null ? `${permits} ÷ 2 = ${show(s.reservedExact)}` : `${permits} ÷ 2 = ${s.reservedTags}`],
          ['Your numbers in the other half', `${p.points} + 1 = ${n}`],
          ['Which one counts', 'Only the lowest'],
        ].filter(Boolean),
        notes: [permits === 1 ? 'DWR says a single nonresident permit goes at random. It doesn’t say so for a single resident permit.' : s.reservedTags === null ? 'DWR’s rule doesn’t say which half gets the odd permit.' : null, 'The half held for the most points looks at first choices only.'].filter(Boolean),
      };
    },
  },
];
