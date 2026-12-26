// Nevada (NDOW): bonus points squared plus one, every tag by lowest random number.
// 2026 Big Game Application FAQ pages 3 and 5; NAC 502.4187 to 502.4205.
import { entriesFrom } from '../western/models/bonus.js';
import { averageWords, countOf, isMixed, membersOf, no, plural, show, sumOf, yes, isTags } from './util.js';

export const RULES = { choices: 5, formula: { square: true, plus: 1, add_points_before: 0, words: '(BP²) + 1' }, partySpecies: ['mule deer', 'antlerless elk', 'antelope horns shorter than ears'] };

/** Average, nearest whole number. NDOW doesn't say which way an exact half goes, so both answers come back. */
export function partyPoints(list) {
  const m = membersOf(list);
  const average = sumOf(m) / m.length;
  if ((2 * sumOf(m)) % (2 * m.length) === m.length) return { points: null, average, either: [Math.floor(average), Math.ceil(average)] };
  return { points: Math.round(average), average, either: null };
}
export const entries = (points) => entriesFrom({ entries_formula: RULES.formula }, points, true).entries;
/** No share is kept for top points: every tag goes by lowest number. */
export function split(tags) {
  if (!isTags(tags)) throw new RangeError('Tags must be a whole number, 1 or more');
  return { pointTags: 0, randomTags: tags };
}
/** quota: tags left when the party's number comes up, { R, NR }. */
export function eligibility(list, { species = 'mule deer', quota = null } = {}) {
  const m = membersOf(list);
  if (m.length > 1 && !RULES.partySpecies.includes(species)) return no('Parties are only for mule deer, antlerless elk and antelope with horns shorter than ears.', 'Party hunts are only available for specific species, which include Mule Deer, Antlerless Elk, and Antelope with Horns Shorter Than Ears.');
  if (isMixed(m) && species !== 'mule deer') return no('Residents and nonresidents may share a party for mule deer only.', 'Nonresident hunters and resident hunters can apply to be in a party hunt together but only for the mule deer species.');
  if (quota) for (const r of ['R', 'NR']) if (countOf(m, r) > (quota[r] || 0)) return no(`Not enough ${r === 'R' ? 'resident' : 'nonresident'} tags left for the whole party, so no one in it draws.`, 'the collective party will be unsuccessful in the draw');
  return yes('NDOW’s text gives no largest party size.');
}

export const calculators = [
  {
    id: 'bonus',
    title: 'Your draw numbers',
    fields: [{ key: 'members', type: 'members', label: 'Bonus points', max: 10, start: [5, 2] }],
    run({ members }) {
      const p = partyPoints(members);
      const n = p.either ? p.either.map(entries) : [entries(p.points)];
      return {
        big: p.either ? `${show(n[0])} or ${show(n[1])} draw numbers` : plural(n[0], 'draw number'),
        bigLabel: members.length > 1 ? 'Your party shares' : 'You get',
        steps: [
          members.length > 1 ? ['Average the points', averageWords(membersOf(members))] : null,
          members.length > 1 ? ['Round to the nearest whole number', p.either ? `${p.either[0]} or ${p.either[1]}: NDOW doesn’t say which way a half goes` : show(p.points)] : null,
          ['Square it', p.either ? p.either.map((x) => `${x} × ${x} = ${x * x}`).join(', or ') : `${p.points} × ${p.points} = ${show(p.points ** 2)}`],
          ['Add one for the application', p.either ? n.map(show).join(' or ') : `${show(p.points ** 2)} + 1 = ${show(n[0])}`],
          ['Which one counts', 'Only the lowest'],
        ].filter(Boolean),
        notes: ['More numbers make a low one more likely. They never make a tag sure.'],
      };
    },
  },
];
