// Oregon (ODFW): preference points, 75 percent of tags by points and 25 percent at random, first choice only.
// ODFW, myodfw.com, "Controlled hunt navigation" and "How to check (and earn) preference points", read 2026-12-25.
import { roundedPartyAverage } from '../tools/oregon-pack.js';
import { OREGON_RULES } from '../oregon.js';
import { averageWords, membersOf, no, pctOf, plural, show, sumOf, wholeOrNull, yes, isTags } from './util.js';

export const RULES = { pointPct: OREGON_RULES.pointPoolShare * 100, choices: OREGON_RULES.maxChoices, noPointSeries: ['500', '900'] };

/** The party's points: the average, .51 and up rounds up, .50 and down rounds down (the app's own function). */
export function partyPoints(list) {
  const m = membersOf(list);
  return { points: roundedPartyAverage(sumOf(m) / m.length), average: sumOf(m) / m.length };
}
/** ODFW gives one 7-digit number per application, whatever the points: points rank you, they add no entries. */
export const entries = () => 1;

/** 75 / 25. `pointTags` is null when 75 percent is not a whole number: ODFW's page prints no rounding rule. */
export function split(tags, { premium = false } = {}) {
  if (!isTags(tags)) throw new RangeError('Tags must be a whole number, 1 or more');
  if (premium) return { pointExact: 0, randomExact: tags, pointTags: 0, randomTags: tags };
  const pointExact = pctOf(tags, RULES.pointPct);
  const pointTags = wholeOrNull(pointExact);
  return { pointExact, randomExact: tags - pointExact, pointTags, randomTags: pointTags === null ? null : tags - pointTags };
}
export function eligibility(list, { premium = false, tagsLeft = null } = {}) {
  const m = membersOf(list);
  if (premium && m.length > 1) return no('Premium hunts take no party applications.', 'No party or group hunts');
  if (tagsLeft !== null && m.length > tagsLeft) return no('Everyone in the party draws or no one does, and there are not enough tags left.', 'This means that either everyone in the party will draw a tag or no one will.');
  return yes('ODFW’s pages read for HuntPlan print no party size limit.');
}
/** Which part of the draw reaches this application: 0-point applicants are not in the 75 percent part. */
export const phases = (points) => (points > 0 ? ['points', 'random'] : ['random']);

export const calculators = [
  {
    id: 'party',
    title: 'Your party’s points and the 75/25 split',
    fields: [
      { key: 'members', type: 'members', label: 'Preference points', max: 12, start: [4, 3] },
      { key: 'tags', type: 'number', label: 'Tags in the hunt', min: 1, max: 5000, start: 100 },
    ],
    run({ members, tags }) {
      const p = partyPoints(members);
      const s = split(tags);
      return {
        big: plural(p.points, 'point'),
        bigLabel: members.length > 1 ? 'Your party goes in the draw with' : 'You go in the draw with',
        steps: [
          members.length > 1 ? ['Average the points', averageWords(membersOf(members))] : null,
          members.length > 1 ? ['Round: .51 and up goes up, .50 and down goes down', show(p.points)] : null,
          ['Tags in the points part (75%)', `${tags} × 0.75 = ${show(s.pointExact)}`],
          ['Tags in the random part (25%)', `${tags} × 0.25 = ${show(s.randomExact)}`],
          ['Where you are looked at', p.points > 0 ? 'Points part first, then the random part' : 'Random part only: 0-point applicants are not in the points part'],
        ].filter(Boolean),
        notes: s.pointTags === null ? ['This split is not a whole number of tags. ODFW’s draw page doesn’t say which part gets the odd tag.'] : [],
      };
    },
  },
];
