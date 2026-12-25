// Idaho (IDFG): no points. One random drawing per hunt with a ceiling on nonresident tags.
// Big Game 2026 booklet, PDF pages 109-111; Moose, Sheep and Goat 2025-26 booklet, PDF pages 41-42.
import { countOf, membersOf, no, yes, isTags } from './util.js';

export const RULES = { smallHuntMax: 19, nrPct: 10, maxParty: { 'big-game': 4, pair: 2 }, choices: 2 };

export const partyPoints = () => ({ points: null, reason: 'Idaho has no points' });
/** A group is one application with one number. */
export const entries = () => 1;

/** The most nonresident tags one controlled hunt may give out: a ceiling, not a share kept for nonresidents. */
export function nonresidentCeiling(tags) {
  if (!isTags(tags)) throw new RangeError('Tags must be a whole number, 1 or more');
  return tags <= RULES.smallHuntMax ? 1 : Math.floor((tags * RULES.nrPct) / 100); // "no more than 10 percent"
}
export function split(tags) {
  return { randomTags: tags, pointTags: 0, nonresidentMax: nonresidentCeiling(tags) };
}
/** kind: 'big-game' (deer, elk, pronghorn: 2 to 4) or 'pair' (bear, turkey, moose, sheep, goat: 2). */
export function eligibility(list, { kind = 'big-game', tags = null, nonresidentDrawn = 0 } = {}) {
  const m = membersOf(list);
  if (m.length > RULES.maxParty[kind]) return no(kind === 'pair' ? 'Two hunters at most may apply together for this species.' : 'Four hunters at most may apply together.', 'Two to four hunters may apply together for the same deer, elk, or pronghorn controlled hunt.');
  if (tags !== null) {
    if (m.length > tags) return no('The group is bigger than the number of tags in the hunt, so nobody on it can draw.', 'If the group application exceeds the number of tags available in a hunt, the application will not be eligible');
    const nr = countOf(m, 'NR');
    if (nr && nr + nonresidentDrawn > nonresidentCeiling(tags)) return no('There is not room for every nonresident in the group under the nonresident limit, so nobody on it can draw.', 'the application can only be successful if there are enough tags available to award all resident and all nonresident group members without exceeding the 10% nonresident limit');
  }
  return yes(null);
}

export const calculators = [
  {
    id: 'nonresident',
    title: 'Can your group fit in this hunt?',
    fields: [
      { key: 'residents', type: 'number', label: 'Residents in the group', min: 0, max: 6, start: 2 },
      { key: 'nonresidents', type: 'number', label: 'Nonresidents in the group', min: 0, max: 6, start: 1 },
      { key: 'tags', type: 'number', label: 'Tags in the hunt', min: 1, max: 5000, start: 25 },
      { key: 'kind', type: 'select', label: 'Species', options: [['big-game', 'Deer, elk or pronghorn'], ['pair', 'Black bear or turkey']], start: 'big-game' },
    ],
    run({ residents, nonresidents, tags, kind }) {
      const group = [...Array(residents).fill({ points: 0, residency: 'R' }), ...Array(nonresidents).fill({ points: 0, residency: 'NR' })];
      if (!group.length) throw new RangeError('Add at least one hunter');
      const cap = nonresidentCeiling(tags);
      const e = eligibility(group, { kind, tags });
      return {
        big: e.ok ? 'It fits' : 'It can’t draw',
        bigLabel: 'Your group and this hunt',
        steps: [
          ['Hunters on the application', String(group.length)],
          ['Entries in the drawing', '1 for the whole group'],
          ['Most nonresident tags', tags <= RULES.smallHuntMax ? `${cap} (a hunt of 19 or fewer tags)` : `10% of ${tags}, never more = ${cap}`],
          ['Nonresidents in your group', String(nonresidents)],
          e.ok ? null : ['Why not', e.reason],
        ].filter(Boolean),
        notes: ['This only checks the size rules. Whether your number comes up is chance.'],
      };
    },
  },
];
