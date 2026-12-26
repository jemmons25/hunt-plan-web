// Wyoming (WGFD): preference points for nonresident elk, deer and antelope, and everyone's moose and bighorn sheep.
// 2026 application booklet (31721) PDF pages 7-14, 19; Chapter 44 (34010) PDF pages 7-30; Understanding the Draw.
import { averageWords, isMixed, isTags, membersOf, no, pctOf, plural, show, sumOf, wholeOrNull, yes } from './util.js';

export const RULES = { pointPct: 75, specialPct: 40, maxParty: 6, nonresidentPct: { antelope: 20, deer: 20, elk: 16 }, choices: 3 };
const NO_PARTY = ['moose', 'bighorn sheep', 'mountain goat', 'wild bison'];

/** Average, carried to four decimal places. */
export function partyPoints(list) {
  const m = membersOf(list);
  return { points: Math.round((sumOf(m) * 10000) / m.length) / 10000, average: sumOf(m) / m.length };
}
/** One random number in each pool; points add none. */
export const entries = () => 1;

/** 75 percent by points, 25 at random. Null when it isn't a whole number: WGFD prints no rounding rule. */
export function split(licenses) {
  if (!(licenses >= 0)) throw new RangeError('Licenses must be 0 or more');
  const pointExact = pctOf(licenses, RULES.pointPct);
  const pointTags = wholeOrNull(pointExact);
  return { pointExact, randomExact: licenses - pointExact, pointTags, randomTags: pointTags === null ? null : licenses - pointTags };
}
/** The nonresident steps for limited quota elk, deer and antelope, before any landowner or leftover licenses. */
export function nonresidentSteps(quota, species) {
  if (!isTags(quota)) throw new RangeError('Licenses must be a whole number, 1 or more');
  const pct = RULES.nonresidentPct[species];
  if (!pct) throw new RangeError(`No nonresident steps for ${species}`);
  const share = pctOf(quota, pct);
  const special = pctOf(share, RULES.specialPct);
  const regular = share - special;
  return { pct, share, special, regular, specialSplit: split(special), regularSplit: split(regular) };
}
export function eligibility(list, { species = 'elk', draw = 'initial', special = null } = {}) {
  const m = membersOf(list);
  if (m.length > 1 && NO_PARTY.includes(species)) return no(`No parties for ${species}.`, 'No party applications shall be accepted for moose, bighorn sheep, mountain goat, or wild bison licenses.');
  if (m.length > RULES.maxParty) return no('Six people at most.', 'the maximum allowable number of completed applications in a party shall be six (6)');
  if (draw === 'initial' && isMixed(m)) return no('Residents and nonresidents can’t share a party in the first draw. They can in the leftover draw.', 'Residents and nonresidents shall not apply together in the same party.');
  if (Array.isArray(special) && new Set(special).size > 1) return no('Special-price and regular-price nonresidents can’t share a party.', 'Nonresidents applying in the drawing for special licenses shall not apply as a party with nonresidents applying in the drawing for regular licenses.');
  return yes(null);
}
/** A party that comes up with too few licenses left still gets one each. */
export const overQuota = (licensesLeft, partySize) => (licensesLeft >= 1 ? Math.max(0, partySize - licensesLeft) : 0);

const part = (x) => show(Math.round(x * 100) / 100);
export const calculators = [
  {
    id: 'nonresident',
    title: 'Nonresident elk, deer and antelope',
    fields: [
      { key: 'members', type: 'members', label: 'Preference points', max: RULES.maxParty, start: [8, 5, 0] },
      { key: 'species', type: 'select', label: 'Species', options: [['elk', 'Elk'], ['deer', 'Deer'], ['antelope', 'Antelope']], start: 'deer' },
      { key: 'quota', type: 'number', label: 'Licenses in the hunt, all hunters', min: 1, max: 20000, start: 500 },
    ],
    run({ members, species, quota }) {
      const e = eligibility(members, { species });
      if (!e.ok) throw new RangeError(e.reason);
      const p = partyPoints(members);
      const n = nonresidentSteps(quota, species);
      const uneven = [n.share, n.special, n.regular, n.specialSplit.pointExact, n.regularSplit.pointExact].some((x) => !Number.isInteger(x));
      return {
        big: plural(p.points, 'point'),
        bigLabel: members.length > 1 ? 'Your party is ranked at' : 'You are ranked at',
        steps: [
          members.length > 1 ? ['Average the points, to four decimals', averageWords(membersOf(members))] : null,
          [`Nonresident share (${n.pct}%)`, `${show(quota)} × 0.${n.pct} = ${part(n.share)}`],
          ['Special-price draw (40%)', `${part(n.special)}: ${part(n.specialSplit.pointExact)} by points, ${part(n.specialSplit.randomExact)} at random`],
          ['Regular-price draw (60%)', `${part(n.regular)}: ${part(n.regularSplit.pointExact)} by points, ${part(n.regularSplit.randomExact)} at random`],
        ].filter(Boolean),
        notes: ['Landowner licenses come out first, so the real numbers are lower.', uneven ? 'Some of these aren’t whole licenses. WGFD doesn’t print how it rounds them.' : null].filter(Boolean),
      };
    },
  },
];
