// Alaska (ADF&G): no points. One random draw number for each hunt on each application; lowest numbers win.
// 2027-2028 draw supplement, pages 1 and 3.
import { membersOf, no, yes, isTags } from './util.js';

export const RULES = { maxApplications: 6, maxParty: 2, extraPermitFrom: 10, guideSpecies: ['brown bear', 'grizzly bear', 'dall sheep', 'mountain goat'] };

/** No point system: a party has no points to average. */
export const partyPoints = () => ({ points: null, reason: 'Alaska has no points' });

/** Draw numbers for one species. Over six applications, every application for the species is rejected. */
export function entries(applications) {
  if (!Number.isInteger(applications) || applications < 0) throw new RangeError('Applications must be a whole number');
  return applications > RULES.maxApplications ? 0 : applications;
}
/** Every permit goes by the one random draw; there is no share for anyone. */
export function split(permits) {
  if (!isTags(permits)) throw new RangeError('Permits must be a whole number, 1 or more');
  return { randomTags: permits, pointTags: 0 };
}
/** What happens when the last permit falls to a party of two. */
export function lastPermitToParty(permits) {
  if (permits >= RULES.extraPermitFrom) return { issued: permits + 1, known: true };
  return { issued: null, known: false };
}
export function eligibility(list, { huntOpenTo = 'both' } = {}) {
  const m = membersOf(list);
  if (m.length > RULES.maxParty) return no('A party is two hunters, no more.', 'two (2) hunters desiring to hunt together may apply as a party');
  if (huntOpenTo !== 'both' && m.some((x) => x.residency !== huntOpenTo)) return no('Everyone on the application must be allowed on that hunt number. If one isn’t, both are out.', 'If either member of the party is ineligible for any reason, the entire application is invalid');
  return yes(null);
}
/** Must this hunter have a guide? citizen: US citizen; relative: hunting with a qualifying Alaska resident relative. */
export function guideNeeded({ residency, citizen = true, species, relative = false }) {
  if (residency !== 'NR') return false;
  if (!citizen) return true;
  return RULES.guideSpecies.includes(String(species).toLowerCase()) && !relative;
}

export const calculators = [
  {
    id: 'applications',
    title: 'Your draw numbers',
    fields: [
      { key: 'applications', type: 'number', label: 'Applications for one species', min: 1, max: 10, start: 6 },
      { key: 'party', type: 'select', label: 'Applying as', options: [['1', 'One hunter'], ['2', 'A party of two']], start: '1' },
      { key: 'permits', type: 'number', label: 'Permits in the hunt', min: 1, max: 500, start: 10 },
    ],
    run({ applications, party, permits }) {
      const n = entries(applications);
      const duo = String(party) === '2';
      const last = lastPermitToParty(permits);
      return {
        big: n ? `${n} draw number${n === 1 ? '' : 's'}` : 'None',
        bigLabel: n ? (duo ? 'Your party shares' : 'You have') : 'More than six applications are all rejected. Draw numbers left:',
        steps: [
          ['Applications for the species', String(applications)],
          ['The limit', '6 for each hunter, for each species'],
          ['Draw numbers', n ? `1 for each application = ${n}` : 'Over six: all of them are rejected'],
          duo ? ['Party of two', 'One shared number per application. Each one counts toward both hunters’ six.'] : null,
          duo ? [`If the last of ${permits} permits falls to your party`, last.known ? `Both of you get one, so ${last.issued} permits go out` : 'ADF&G only describes hunts with 10 or more permits'] : null,
        ].filter(Boolean),
        notes: ['Past years don’t count. Everyone starts new each year.'],
      };
    },
  },
];
