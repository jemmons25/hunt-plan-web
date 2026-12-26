// Colorado (CPW), 2026 and 2027 drawings. 2026 Big Game brochure PDF pages 13, 14, 19, 29; Chapter W-2 pages 15, 23-26.
import { countOf, isMixed, isPoints, isTags, membersOf, no, plural, show, yes } from './util.js';

export const RULES = { hybridPct: 20, hybridMinPoints: 5, hybridHuntPoints: 10, choices: 4, maxPreferenceMSG: 3, nrPct: { hard: 20, other: 25, msg: 10 }, nrHardPoints: 6 };
const PAIRS = ['bighorn sheep', 'mountain goat'];
const SOLO = ['moose', 'desert bighorn sheep'];

/** The group goes in at its lowest member's points. Not an average. */
export function partyPoints(list) {
  const m = membersOf(list);
  return { points: Math.min(...m.map((x) => x.points)) };
}
/** Deer, elk, pronghorn, bear, turkey: points rank applications and add no entries. */
export const entries = () => 1;
/** Moose, Rocky Mountain bighorn, mountain goat: the random number is divided by (weighted points + 1). */
export function weightedNumber(randomNumber, weightedPoints) {
  if (!isPoints(weightedPoints)) throw new RangeError('Weighted points must be a whole number, 0 or more');
  if (!(randomNumber > 0)) throw new RangeError('The random number must be more than 0');
  return randomNumber / (weightedPoints + 1);
}
/** Points after an unsuccessful first choice: up to three preference points, then weighted points. */
export function afterMiss({ preference, weighted }) {
  return preference < RULES.maxPreferenceMSG ? { preference: preference + 1, weighted } : { preference, weighted: weighted + 1 };
}
/** hybrid: true for a hunt on CPW's hybrid list. "Up to" 20 percent, so whole licenses round down. */
export function split(licenses, { hybrid = false } = {}) {
  if (!isTags(licenses)) throw new RangeError('Licenses must be a whole number, 1 or more');
  const hybridMax = hybrid ? Math.floor((licenses * RULES.hybridPct) / 100) : 0;
  return { hybridMax, pointTagsMin: licenses - hybridMax };
}
export function nonresidentCeiling(licenses, residentPointsNeeded) {
  const pct = residentPointsNeeded >= RULES.nrHardPoints ? RULES.nrPct.hard : RULES.nrPct.other;
  const exact = (licenses * pct) / 100;
  return { pct, exact, whole: Number.isInteger(exact) ? exact : null };
}
export function eligibility(list, { species = 'elk', hybrid = false, licensesLeft = null, nonresidentLeft = null, draw = 'primary' } = {}) {
  const m = membersOf(list);
  if (m.length > 1) {
    if (draw === 'secondary') return no('No groups in the secondary draw.', 'Group applications are not accepted for the secondary draw.');
    if (hybrid) return no('A group isn’t in the hybrid draw. It can still draw by points.', 'Hunters must apply individually; group applications are not accepted.');
    if (SOLO.includes(species)) return no(`No groups for ${species}.`, 'Group applications are not accepted for moose, desert bighorn sheep or hybrid draw licenses.');
    if (PAIRS.includes(species) && m.length > 2) return no('Two people at most for sheep or goat.', 'Rocky Mountain Bighorn Sheep: 2 individuals.');
    if (PAIRS.includes(species) && isMixed(m)) return no('Residents and nonresidents can’t share a sheep or goat group.', 'Residents and nonresidents may not apply together.');
    if (licensesLeft !== null && m.length > licensesLeft) return no('There aren’t enough licenses left for the whole group.', 'group applications will not be successful, regardless of preference point level or number of chances, when there are fewer licenses remaining in the hunt code quota than the number of applicants in the group');
  }
  if (nonresidentLeft !== null && countOf(m, 'NR') > nonresidentLeft) return no('The nonresident share is used up, so the whole group is out.', 'if all nonresident allocation is gone, the group will not draw');
  if (hybrid && m[0].points < RULES.hybridMinPoints) return no('The hybrid draw needs at least five preference points.', 'have at least five preference points for that species will automatically enter the hybrid draw');
  return yes(null);
}

export const calculators = [
  {
    id: 'group',
    title: 'Deer, elk, pronghorn and bear',
    fields: [
      { key: 'members', type: 'members', label: 'Preference points', max: 12, start: [12, 3] },
      { key: 'licenses', type: 'number', label: 'Licenses in the hunt', min: 1, max: 9000, start: 40 },
      { key: 'hybrid', type: 'select', label: 'On CPW’s hybrid list?', options: [['no', 'No'], ['yes', 'Yes']], start: 'yes' },
    ],
    run({ members, licenses, hybrid }) {
      const isHybrid = hybrid === 'yes';
      const p = partyPoints(members);
      const s = split(licenses, { hybrid: isHybrid });
      const e = isHybrid ? eligibility(members, { hybrid: true }) : null;
      return {
        big: plural(p.points, 'point'),
        bigLabel: members.length > 1 ? 'Your group stands in line with' : 'You stand in line with',
        steps: [
          members.length > 1 ? ['Lowest points in the group', `lowest of ${membersOf(members).map((m) => m.points).join(', ')} = ${p.points}`] : null,
          ['Order of the draw', 'Most points first'],
          isHybrid ? ['Most licenses in the random hybrid draw', `20% of ${licenses}, never more = ${s.hybridMax}`] : ['Random share', 'None: all by points'],
          isHybrid ? ['Are you in the hybrid draw?', e.ok ? 'Yes: one hunter, five points or more' : e.reason] : null,
        ].filter(Boolean),
        notes: isHybrid ? ['“Up to 20 percent” is a ceiling. CPW says hunts marked with an asterisk may have none.'] : [],
      };
    },
  },
  {
    id: 'weighted',
    title: 'Moose, Rocky Mountain bighorn and goat',
    fields: [
      { key: 'number', type: 'number', label: 'A pretend random number', min: 1, max: 999999, start: 600000 },
      { key: 'weighted', type: 'number', label: 'Weighted points', min: 0, max: 40, start: 4 },
    ],
    run({ number, weighted }) {
      const n = weightedNumber(number, weighted);
      return {
        big: show(Math.round(n * 100) / 100),
        bigLabel: 'Final number (lowest numbers win)',
        steps: [
          ['Weighted points plus one', `${weighted} + 1 = ${weighted + 1}`],
          ['Divide the random number', `${show(number)} ÷ ${weighted + 1} = ${show(Math.round(n * 100) / 100)}`],
        ],
        notes: ['Your first three points are plain preference points. Each miss after that adds one weighted point.'],
      };
    },
  },
];
