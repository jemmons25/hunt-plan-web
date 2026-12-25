// Montana (FWP): squared bonus points; nonresident combination licenses use preference points, 75/25.
// 2026 Deer, Elk and Antelope regulations PDF pages 12, 15, 41, 42; License and Permit FAQ.
// FWP prints 10 chances for "3 existing bonus points" (p. 15) and 17 for 3 points plus one bought this year (FAQ).
// Its rule is that every point, "including the one purchased at the time of application", is used, so the points
// squared here are the points held once this year's point is counted.
import { averageWords, isPoints, isTags, membersOf, no, plural, show, sumOf, yes, pctOf, wholeOrNull } from './util.js';

export const RULES = { maxParty: 5, choices: 3, comboPointPct: 75, comboMaxPoints: 3, nrPct: 10, landownerPct: 15 };

/** Bonus: nearest whole number. FWP doesn't say which way an exact half goes, so both answers come back. */
export function partyPoints(list, { kind = 'bonus' } = {}) {
  const m = membersOf(list);
  const average = sumOf(m) / m.length;
  if (kind === 'preference') return { points: Math.round((sumOf(m) * 1000) / m.length) / 1000, average, either: null };
  if ((2 * sumOf(m)) % (2 * m.length) === m.length) return { points: null, average, either: [Math.floor(average), Math.ceil(average)] };
  return { points: Math.round(average), average, either: null };
}
/** Points held before applying, and whether this year's point is bought → the points the drawing uses. */
export function pointsUsed(saved, buyThisYear) {
  if (!isPoints(saved)) throw new RangeError('Points must be whole numbers, 0 or more');
  return buyThisYear ? saved + 1 : 0;
}
/** Chances for the points used: squared, plus one for the application. */
export function entries(points) {
  if (!isPoints(points)) throw new RangeError('Points must be whole numbers, 0 or more');
  return points * points + 1;
}
/** Nonresident combination licenses: 75 percent by most preference points, 25 percent among people with none. */
export function split(licenses) {
  if (!isTags(licenses)) throw new RangeError('Licenses must be a whole number, 1 or more');
  const pointExact = pctOf(licenses, RULES.comboPointPct);
  const pointTags = wholeOrNull(pointExact);
  return { pointExact, randomExact: licenses - pointExact, pointTags, randomTags: pointTags === null ? null : licenses - pointTags };
}
/** Most licenses or permits nonresidents may draw. FWP writes "10 percent"; it prints no rounding rule. */
export const nonresidentCeiling = (quota) => ({ exact: pctOf(quota, RULES.nrPct), whole: wholeOrNull(pctOf(quota, RULES.nrPct)) });
export function eligibility(list) {
  const m = membersOf(list);
  if (m.length > RULES.maxParty) return no('A party is 2 to 5 people.', 'a “party” means a group of 2-5 persons applying together to obtain a license or permit');
  return yes(new Set(m.map((x) => x.residency)).size > 1 ? 'FWP’s text doesn’t say whether residents and nonresidents can share a party.' : null);
}

export const calculators = [
  {
    id: 'bonus',
    title: 'Your chances in a bonus point drawing',
    fields: [
      { key: 'saved', type: 'number', label: 'Bonus points saved from earlier years', min: 0, max: 40, start: 3 },
      { key: 'buy', type: 'select', label: 'Buy this year’s point when you apply?', options: [['yes', 'Yes'], ['no', 'No']], start: 'yes' },
    ],
    run({ saved, buy }) {
      const p = pointsUsed(saved, buy === 'yes');
      const n = entries(p);
      return {
        big: plural(n, 'chance'),
        bigLabel: 'You have',
        steps: buy === 'yes' ? [
          ['Add this year’s point', `${saved} + 1 = ${p}`],
          ['Square it', `${p} × ${p} = ${show(p * p)}`],
          ['Add one for the application', `${show(p * p)} + 1 = ${show(n)}`],
        ] : [['No point bought this year', 'Your saved points aren’t used'], ['The application itself', '1 chance']],
        notes: ['Points count on your first choice only.'],
      };
    },
  },
  {
    id: 'party',
    title: 'A party’s bonus points',
    fields: [{ key: 'members', type: 'members', label: 'Bonus points', max: RULES.maxParty, start: [6, 2, 3] }],
    run({ members }) {
      const e = eligibility(members);
      if (!e.ok) throw new RangeError(e.reason);
      const p = partyPoints(members);
      const n = p.either ? p.either.map(entries) : [entries(p.points)];
      return {
        big: p.either ? `${show(n[0])} or ${show(n[1])} chances` : plural(n[0], 'chance'),
        bigLabel: 'With those points, the party has',
        steps: [
          ['Average the points', averageWords(membersOf(members))],
          ['Round to the nearest whole number', p.either ? `${p.either[0]} or ${p.either[1]}: FWP doesn’t say which way a half goes` : show(p.points)],
          ['Square it and add one', p.either ? p.either.map((x) => `${x} × ${x} + 1 = ${entries(x)}`).join(', or ') : `${p.points} × ${p.points} + 1 = ${n[0]}`],
        ],
        notes: ['FWP averages “base” bonus points and doesn’t say whether that is before or after this year’s point.'],
      };
    },
  },
];
