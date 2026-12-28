// "How the Draw Works" content: Montana.
import * as r from '../../engine/draw-rules/montana.js';
const c = r.split(1000);
const p = r.partyPoints([6, 2, 3]);
export default {
  short: [
    ['Points', 'Bonus points are squared, plus one. Ten points give 101 chances.', 'For instance, if you have 10 bonus points…'],
    ['Who gets the tags', 'Chance. The lowest numbers win, and points give you more numbers.', 'Each of Larry’s chances are combined…'],
    ['Choices', 'Up to three for deer, elk and antelope. Points work on the first only.', 'Bonus points essentially offer you additional drawing chances…'],
    ['Nonresidents', 'Can apply. Up to 10% of a hunt. For deer and elk permits you must also win a combination license first.', 'By state law, nonresidents are limited to…'],
  ],
  draws: [
    {
      title: 'Limited licenses and permits',
      who: 'Deer, elk, antelope, moose, sheep and goat',
      steps: [
        { t: 'Landowners go first', d: 'Up to 15% of deer, elk and antelope quotas.', q: 'Up to fifteen percent of final quotas are set aside…' },
        { t: 'Your chances are counted', d: 'Points, squared, plus one. Buy this year’s point or none of your points are used.', q: ['For instance, if you have 10 bonus points…', 'All accumulated bonus points, including the one purchased…'] },
        { t: 'One random drawing', split: [{ pct: 100, t: 'Weighted random', d: 'Every chance gets a number. The lowest win. Nonresidents stop at 10%.' }], q: ['Each of Larry’s chances are combined…', 'By state law, nonresidents are limited to…'] },
        { t: 'Second and third choices', d: 'No points are used, and none are lost.', q: 'Bonus points are used in drawings for first-choice licenses…' },
        { t: 'Surplus list', d: 'You sign up. The list is put in random order.', q: 'Once the sign-up period is closed…' },
      ],
    },
    {
      title: 'Nonresident combination licenses',
      who: 'Nonresidents who want to hunt deer or elk. This draw uses preference points.',
      steps: [
        { t: 'The licenses are split', split: [{ pct: 75, t: 'By points', d: 'Most preference points first.' }, { pct: 25, t: 'At random', d: 'Only applicants with zero points.' }], q: '75% of Nonresident Combination Licenses are awarded…' },
        { t: 'Ties are random', d: 'At the point level where licenses run out.', q: 'The threshold where some applicants draw…' },
        { t: 'Then the permit draw', d: 'Win the combination license to move on to a deer or elk permit.', q: 'In Montana, nonresidents must be successful…' },
      ],
    },
  ],
  examples: [
    { title: 'Example: Kai saved 3 bonus points and buys this year’s', text: `Kai uses ${r.pointsUsed(3, true)} points. 4 × 4 + 1 = ${r.entries(4)} chances. If Kai doesn’t buy this year’s point, Kai has ${r.entries(r.pointsUsed(3, false))}.`, q: ['For example, if you have accumulated 3 bonus points…', 'If you do not purchase a bonus point with your application…'] },
    { title: 'Example: a party with 6, 2 and 3 points', text: `The average is ${p.average.toFixed(2)}, which rounds to ${p.points}. That gives the party ${r.entries(p.points)} chances.`, q: 'Bonus points for party applications…' },
    { title: 'Example: 1,000 combination licenses', text: `${c.pointTags} go to the most preference points. ${c.randomTags} go at random to people with none.`, q: '75% of Nonresident Combination Licenses are awarded…' },
  ],
  myths: [
    { no: 'My saved points always count.', yes: 'Bonus points count only if you buy this year’s point.', q: 'If a person does not elect to purchase a bonus point…' },
    { no: 'With 20 points I’m sure to draw.', yes: 'Someone with none can beat you.', q: 'Remember drawings are random…' },
    { no: 'Nonresidents get 10% of the permits.', yes: 'They can get up to 10%. It isn’t kept for them.', q: 'By state law, nonresidents are limited to…' },
    { no: 'Preference points and bonus points are the same.', yes: 'Preference points are only for the nonresident combination license.', q: 'Preference points are used only for drawing…' },
  ],
  topics: {
    party: [
      { t: 'Two to five people, all with the same choices.', q: ['In Montana, a “party” means a group of 2-5 persons…', 'All party members must select the same opportunity type…'] },
      { t: 'Bonus points: averaged, then rounded to the nearest whole number.', q: 'Bonus points for party applications…' },
      { t: 'Preference points: averaged to three decimals.', q: 'Preference points for party applications…' },
      { t: 'Not in FWP’s text: which way a half rounds, what happens when too few licenses are left for the party, and whether residents and nonresidents can apply together.', gap: true },
    ],
    earn: [
      { t: 'Buy one bonus point a year for each kind of license, when you apply or from July 1 to September 30.', q: 'You may purchase one bonus point per license type…' },
      { t: 'Preference points cost $100 each. Three is the most you can hold.', q: ['If you elect to purchase a preference point…', 'No one may hold more than three preference points.'] },
    ],
    lose: [
      { t: 'Bonus points go to zero when you use them and draw your first choice.', q: 'A person chooses to participate in the bonus point system…' },
      { t: 'Preference points go when you win a combination license, or skip the next drawing.', q: ['A person is successful in drawing a Nonresident Combination License.', 'A person who currently holds one or more preference points…'] },
      { t: 'If you win a combination license and return it for a refund, the preference points don’t come back.', q: 'Preference points may not be reinstated…' },
    ],
    wait: [
      { t: 'Moose or goat: win a license and you wait seven years.', q: ['An applicant who receives a moose license…', 'An applicant who receives a mountain goat license…'] },
      { t: 'Limited ram license: win one and you wait seven years, whether or not you take a ram.', q: 'An applicant who receives a limited ram license…' },
      { t: 'Unlimited bighorn sheep: seven years after you take a ram.', q: 'An applicant who receives an unlimited bighorn sheep license…' },
    ],
    nr: [
      { t: 'Up to 10% of each quota, landowners included.', q: ['By state law, nonresidents are limited to…', 'The 10% cap includes both…'] },
      { t: 'If every resident who applied has drawn, nonresidents can get more.', q: 'There is an exception to the 10% rule…' },
      { t: 'Moose, sheep and goat: only hunts marked with a star are open, and they change each year.', q: ['Nonresidents are eligible to apply for the moose opportunities…', 'The hunting districts where nonresidents can apply rotate…'] },
    ],
    guide: [
      { t: 'Outfitter clients can buy a second preference point. A license won with it is only good with an outfitter.', q: 'Outfitter clients are eligible to purchase…' },
      { t: 'FWP’s text has no rule that a nonresident must hire a guide for deer, elk, antelope, moose, sheep or goat.', gap: true },
      { t: 'Hunting black bears with dogs is different. A nonresident needs a licensed outfitter or a hound license.', q: 'For nonresidents to use dogs for hunting black bears…' },
    ],
    shares: [
      { t: 'Landowners: up to 15%, drawn first.', q: 'Landowner Preference is the first stage of the drawing.' },
      { t: 'SuperTags are a lottery. You can buy as many chances as you like.', q: 'Resident and nonresident hunters can buy an unlimited number…' },
      { t: 'No youth share of deer, elk or antelope permits is in FWP’s text.', gap: true },
    ],
    after: [
      { t: 'Surplus licenses come from a list in random order. Your bonus points stay.', q: ['Once the sign-up period is closed…', 'Obtaining a license from this list…'] },
      { t: 'Combination licenses that are turned back go to people who missed the first time.', q: '“Released” status indicates…' },
      { t: 'How those are handed out, by points or at random, isn’t in FWP’s text.', gap: true },
    ],
  },
  conflicts: [
    { t: 'Three points: one FWP page says 10 chances and another says 17. Both are the same math. 10 is three points in the drawing. 17 is three saved plus the one you buy this year.', q: ['Bonus points are mathematically squared…', 'For example, if you have accumulated 3 bonus points…'] },
  ],
};
