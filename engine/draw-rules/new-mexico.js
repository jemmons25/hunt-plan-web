// New Mexico (NMDOW): no points. Three pools: residents at least 84 percent, outfitter 10, other nonresidents 6.
// 2027-2028 Hunting Rules and Info; section 17-3-16 NMSA; Draw FAQ.
import { isTags, membersOf, no, show, yes } from './util.js';

export const RULES = { pct: { resident: 84, outfitter: 10, nonresident: 6 }, choices: 3 };
export const MAX_PARTY = { deer: 4, elk: 4, pronghorn: 4, 'barbary sheep': 4, javelina: 4, ibex: 2, oryx: 2, turkey: 2, 'bighorn sheep': 1, bear: 1 };

export const partyPoints = () => ({ points: null, reason: 'New Mexico has no points' });
/** One random sequence number for the application, party or not. */
export const entries = () => 1;

/** The statute's rounding: .5 or more goes up, less goes down. In hundredths, so no floating-point error. */
export const statuteRound = (tags, pct) => Math.floor((tags * pct + 50) / 100);
/**
 * Pool sizes for one hunt code. `exact` is NMDOW's own multiply step ("approximately how many licenses"). `rounded` is the
 * statute's rounding of the outfitter and nonresident parts. NMDOW does not print how the three are made to add up.
 */
export function split(licenses, { residentOnly = false } = {}) {
  if (!isTags(licenses)) throw new RangeError('Licenses must be a whole number, 1 or more');
  if (residentOnly) return { residentOnly: true, exact: { resident: licenses, outfitter: null, nonresident: 0 }, rounded: null };
  const exact = Object.fromEntries(Object.entries(RULES.pct).map(([k, p]) => [k, (licenses * p) / 100]));
  const rounded = Object.fromEntries(Object.entries(RULES.pct).map(([k, p]) => [k, statuteRound(licenses, p)]));
  return { residentOnly: false, exact, rounded, addsUp: rounded.resident + rounded.outfitter + rounded.nonresident === licenses };
}
/** left: licenses left in each pool when the application's number comes up. Everyone fits or nobody draws. */
export function eligibility(list, { species = 'elk', left = null, residentOnly = false, outfitter = false } = {}) {
  const m = membersOf(list);
  if (m.length > MAX_PARTY[species]) return no(`${MAX_PARTY[species] === 1 ? 'One hunter' : `${MAX_PARTY[species]} hunters`} at most on an application for ${species}.`, 'The total number of applicants that can be on an application is: 1 for Bighorn sheep and bear; 2 for turkey, oryx, ibex, and 4 for antelope, deer, elk, Barbary sheep and javelina.');
  if (residentOnly && m.some((x) => x.residency === 'NR')) return no('Only New Mexico residents may apply for this hunt.', 'Non-residents are ineligible for any hunts held exclusively on WMAs or any antlerless (A) elk draw licenses.');
  if (left) {
    const need = outfitter ? { outfitter: m.length } : { resident: m.filter((x) => x.residency === 'R').length, nonresident: m.filter((x) => x.residency === 'NR').length };
    for (const [pool, n] of Object.entries(need)) if (n > (left[pool] || 0)) return no(`The ${pool} pool doesn’t have ${n} license${n === 1 ? '' : 's'} left, so no one on the application draws this choice.`, 'the system will not issue a license(s), and will move on to the next application');
  }
  return yes(null);
}

export const calculators = [
  {
    id: 'pools',
    title: 'The three pools',
    fields: [{ key: 'licenses', type: 'number', label: 'Licenses in the hunt code', min: 1, max: 5000, start: 50 }],
    run({ licenses }) {
      const s = split(licenses);
      return {
        big: `about ${show(s.exact.resident)} / ${show(s.exact.outfitter)} / ${show(s.exact.nonresident)}`,
        bigLabel: 'Residents / outfitter pool / other nonresidents',
        steps: [
          ['Residents (at least 84%)', `${licenses} × 0.84 = ${show(s.exact.resident)}`],
          ['Hunters with an outfitter contract (10%)', `${licenses} × 0.10 = ${show(s.exact.outfitter)}`],
          ['Nonresidents without one (6%)', `${licenses} × 0.06 = ${show(s.exact.nonresident)}`],
          ['Rounding in the law', `.5 or more goes up, less goes down: ${s.rounded.resident}, ${s.rounded.outfitter} and ${s.rounded.nonresident}`],
          s.addsUp ? null : ['But', `Those add up to ${s.rounded.resident + s.rounded.outfitter + s.rounded.nonresident}, not ${licenses}. NMDOW doesn’t print how it settles that.`],
        ].filter(Boolean),
        notes: [
          licenses <= 12 ? 'NMDOW warns that a nonresident is “extremely unlikely” to draw a hunt with 12 or fewer licenses.' : null,
          licenses <= 6 ? 'It says the same about the outfitter pool with six or fewer.' : null,
          'Doesn’t apply to antlerless elk or hunts only on a state wildlife area: those are for residents.',
        ].filter(Boolean),
      };
    },
  },
];
