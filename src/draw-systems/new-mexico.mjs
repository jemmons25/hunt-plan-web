// "How the Draw Works" content: New Mexico.
import * as r from '../../engine/draw-rules/new-mexico.js';
const s = r.split(100);
export default {
  short: [
    ['Points', 'None. Missing last year doesn’t help.', 'New Mexico does not grant preference to previously unsuccessful applicants.'],
    ['Who gets the tags', 'Chance, in three pools: residents, outfitter clients and other nonresidents.', 'A minimum of 84% of draw licenses are awarded…'],
    ['Choices', 'Three, all checked when your number comes up. Deer and elk have a fourth.', 'Based on this number, and the quotas listed below…'],
    ['Nonresidents', 'Can apply. 6% of a hunt, or the 10% pool with an outfitter.', '6% of draw licenses are awarded…'],
  ],
  draws: [
    {
      title: 'All big game draw hunts',
      who: 'Each hunt code has its own three pools',
      steps: [
        { t: 'You are put in a pool', split: [{ pct: 84, t: 'Residents', d: 'At least 84%.' }, { pct: 10, t: 'Outfitter pool', d: 'Anyone who signed with a New Mexico outfitter before applying.' }, { pct: 6, t: 'Nonresidents', d: 'Without an outfitter.' }], q: ['A minimum of 84% of draw licenses are awarded…', '10% of draw licenses are awarded…', '6% of draw licenses are awarded…'] },
        { t: 'You get one random number', d: 'One for the application, party or not.', q: 'All drawing applications are randomly assigned a sequence number…' },
        { t: 'Your turn: first, second, then third choice', d: 'All three are checked before the next application is looked at.', q: 'If the first hunt choice is already filled…' },
        { t: 'Fourth choice', d: 'Deer and elk only. You pick a quarter of the state and get what is left there.', q: 'After all deer and elk applications have been examined…' },
        { t: 'Leftovers', d: 'If any are left, they may be sold online.', q: 'If any licenses or permits are available after the drawing…' },
      ],
    },
    {
      title: 'Antlerless elk and state wildlife area hunts',
      who: 'New Mexico residents only',
      steps: [{ t: 'Same random drawing, residents only', split: [{ pct: 100, t: 'Residents', d: 'No nonresident licenses.' }], q: '100% of draw licenses for antlerless elk…' }],
    },
  ],
  examples: [
    { title: 'Example: 100 licenses', text: `${s.exact.resident} for residents, ${s.exact.outfitter} for the outfitter pool and ${s.exact.nonresident} for other nonresidents.`, q: 'A minimum of 84% of draw licenses are awarded…' },
    { title: 'Example: four nonresident friends, three licenses left', text: 'Their number comes up, but the nonresident pool can’t fit all four. No one in the group gets that hunt. The computer tries their next choice.', q: 'If the licenses/permits have been distributed…' },
    { title: 'Example: Max’s third choice beats Nan’s first', text: 'Max’s number is ahead of Nan’s. Max’s first two choices are full, so Max gets the last license in the hunt Nan put first.', q: 'Because the order of an application in the sequence…' },
  ],
  myths: [
    { no: 'I should save my best hunt until I have points.', yes: 'There are no points to save.', q: 'New Mexico does not grant preference to previously unsuccessful applicants.' },
    { no: 'First choices all go before second choices.', yes: 'NMDOW’s draw page says your number decides. All your choices are checked at your turn.', q: 'Because the order of an application in the sequence…' },
    { no: 'A nonresident has to hire an outfitter.', yes: 'It’s a choice. It moves you to the 10% pool.', q: 'In accordance with state law, the draw attempts…' },
    { no: 'Adding a nonresident friend doesn’t change my odds.', yes: 'You then need a license free in both pools.', q: 'Residents who apply with one or more nonresidents…' },
  ],
  topics: {
    party: [
      { t: 'Up to four for deer, elk, pronghorn, Barbary sheep and javelina. Two for turkey, oryx and ibex. Bighorn sheep and bear: apply alone.', q: 'The total number of applicants that can be on an application…' },
      { t: 'Everyone fits, or no one draws.', q: 'For an application to be successfully drawn…' },
      { t: 'Residents and nonresidents can apply together, but both pools need room.', q: 'Residents who apply with one or more nonresidents…' },
      { t: 'Whether outfitter and non-outfitter hunters can share one application isn’t in NMDOW’s text.', gap: true },
    ],
    earn: [{ t: 'There are no points to earn or buy.', q: 'New Mexico does not grant preference to previously unsuccessful applicants.' }],
    lose: [{ t: 'There are no points to lose.', q: 'New Mexico does not grant preference to previously unsuccessful applicants.' }],
    wait: [
      { t: 'NMDOW lists no waiting years. Some licenses are once in a lifetime.', q: 'Once-in-a-Lifetime License: A draw license…' },
      { t: 'Bighorn: one Rocky Mountain ram and one desert ram.', q: 'Hunters are eligible to draw one Rocky Mountain bighorn sheep ram…' },
      { t: 'White Sands oryx (either sex) and one ibex hunt are once in a lifetime too.', q: ['All WSMR draw oryx hunts…', 'Licenses for the IBX-25-R1-ES-PUB…'] },
    ],
    nr: [
      { t: 'Nonresidents can’t apply for antlerless elk or hunts held only on state wildlife areas.', q: 'Non-residents are ineligible for any hunts held exclusively…' },
      { t: 'NMDOW warns that small hunts are very hard for nonresidents.', q: 'Non-resident and Outfitted Applicants Please Note…' },
    ],
    guide: [
      { t: 'To use the 10% pool, sign the contract before you apply.', q: 'Contracts must be signed and dated prior to applying…' },
      { t: 'The outfitter or guide must be with you at least the first two days, or the license isn’t good.', q: 'If you draw a 10% pool license…' },
      { t: 'You can still hire an outfitter after drawing in the 6% pool.', q: 'In accordance with state law, the draw attempts…' },
    ],
    shares: [
      { t: 'Youth-only hunts are for hunters 17 or younger on opening day.', q: 'To qualify for youth-only hunts…' },
      { t: 'After the draw, resident youth who drew nothing get the first 14 days to buy a cow elk license.', q: 'Only eligible resident youth hunters…' },
      { t: 'You can’t hold a private-land elk license and a draw elk license in the same year.', q: 'Hunters can\'t hold both a Private-Land Elk License…' },
    ],
    after: [
      { t: 'In 2026, leftover deer licenses went to residents first, for 24 hours.', q: 'The leftover license sale will be open exclusively…' },
      { t: 'You can get a refund only in a few hard cases.', q: 'The director of NMDOW may grant a refund…' },
      { t: 'What happens to a returned license isn’t in NMDOW’s text.', gap: true },
    ],
  },
  conflicts: [
    { t: 'How choices are drawn: the draw page checks all your choices at your turn. The Commission’s rule says each hunt code draws first choices first. This page follows the draw page and booklet.', q: ['Because the order of an application in the sequence…', 'Special drawings shall continue to draw applicants…'] },
    { t: 'Small hunts: the law rounds a half or more up, so 6% of 12 would be one license. NMDOW says a nonresident is very unlikely to draw a hunt that size.', q: ['five-tenths or greater…', 'Non-resident and Outfitted Applicants Please Note…'] },
  ],
};
