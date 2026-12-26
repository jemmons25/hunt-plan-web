// California (CDFW): Modified Preference Point drawing. 2026 Big Game Hunting Digest pages 18, 20, 21.
// CDFW writes the percents but no rounding rule. In its own printed quota tables the points part is always rounded
// up (499 tags → 450 and 49; 35 → 27 and 8; 5 apprentice → 3 and 2), so split() does the same and says so.
import { averageWords, isMixed, isTags, membersOf, no, plural, show, sumOf, yes } from './util.js';

export const RULES = { maxPoints: 24, maxPointsYear: 2026, maxParty: { deer: 6, elk: 2, pronghorn: 2, sheep: 1 }, choices: { deer: 3 } };
export const KINDS = { deer: 'Premium deer', apprentice: 'Apprentice deer (youth)', elk: 'Elk, pronghorn or bighorn sheep' };

/** Plain average, never rounded. */
export function partyPoints(list) {
  const m = membersOf(list);
  const average = sumOf(m) / m.length;
  return { points: average, average };
}
/** One random number for the application, shared by the party. */
export const entries = () => 1;

export function split(tags, kind = 'deer') {
  if (!isTags(tags)) throw new RangeError('Tags must be a whole number, 1 or more');
  if (!KINDS[kind]) throw new RangeError(`Unknown kind ${kind}`);
  let pointTags;
  let rule;
  if (kind === 'apprentice') [pointTags, rule] = [Math.ceil(tags / 2), '50% by points, 50% at random'];
  else if (kind === 'deer') [pointTags, rule] = tags < 10 ? [tags - 1, 'Under 10 tags: one tag at random, the rest by points'] : [Math.ceil((tags * 90) / 100), '90% by points, 10% at random'];
  else if (tags <= 3) [pointTags, rule] = [tags - 1, tags === 1 ? 'One tag: it goes at random' : `${tags} tags: ${tags - 1} by points, 1 at random`];
  else [pointTags, rule] = [Math.ceil((tags * 75) / 100), '75% by points, the rest at random'];
  return { pointTags, randomTags: tags - pointTags, rule };
}
export function eligibility(list, { species = 'deer', tagsLeft = null } = {}) {
  const m = membersOf(list);
  if (m.length > 1 && species === 'sheep') return no('No parties for bighorn sheep.', 'Applicants shall not apply as a party for bighorn sheep license tags.');
  if (m.length > RULES.maxParty[species]) return no(`${/^[aeiou]/.test(species) ? 'An' : 'A'} ${species} party is ${RULES.maxParty[species]} people at most.`, 'The maximum number of party members for deer is six (6). For elk and pronghorn, only residents may apply as a party of two.');
  if (m.length > 1 && species !== 'deer' && m.some((x) => x.residency === 'NR')) return no('Only residents may be in an elk or pronghorn party.', 'For elk and pronghorn, only residents may apply as a party of two.');
  if (species === 'deer' && tagsLeft !== null && m.length > tagsLeft) return no('A deer party isn’t split. The computer skips it and goes to the next one that fits.', 'the computer bypasses that application and moves on to the next application');
  return yes(isMixed(m) ? 'Residents and nonresidents may share a deer party.' : null);
}

export const calculators = [
  {
    id: 'party',
    title: 'Your party’s points and the split',
    fields: [
      { key: 'kind', type: 'select', label: 'Drawing', options: Object.entries(KINDS), start: 'deer' },
      { key: 'members', type: 'members', label: 'Preference points', max: 6, start: [10, 8, 8] },
      { key: 'tags', type: 'number', label: 'Tags in the hunt', min: 1, max: 9000, start: 40 },
    ],
    run({ kind, members, tags }) {
      const e = eligibility(members, { species: kind === 'elk' ? 'elk' : 'deer' });
      if (!e.ok) throw new RangeError(e.reason);
      const p = partyPoints(members);
      const s = split(tags, kind);
      return {
        big: plural(p.points, 'point'),
        bigLabel: members.length > 1 ? 'Your party goes in the draw with' : 'You go in the draw with',
        steps: [
          members.length > 1 ? ['Average the points', averageWords(membersOf(members))] : null,
          members.length > 1 ? ['Round it?', 'No. CDFW never rounds a party’s average.'] : null,
          ['The rule for this many tags', s.rule],
          ['Tags given by points', String(s.pointTags)],
          ['Tags given at random', String(s.randomTags)],
        ].filter(Boolean),
        notes: ['CDFW writes the percents but not how an uneven split is rounded. Its own tables round the points part up, so this does too.', kind === 'elk' ? 'Bighorn sheep takes no parties.' : null].filter(Boolean),
      };
    },
  },
];
