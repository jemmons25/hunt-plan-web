// "How the Draw Works" content: Arizona.
import * as r from '../../engine/draw-rules/arizona.js';
const s = r.split(100);
const g = r.partyPoints([7, 4]);
export default {
  short: [
    ['Points', 'Bonus points. Each one gives you another random number.', 'The bonus point system grants a person one random number entry…'],
    ['Who gets the tags', 'Up to 20% go first to the most points. The rest are random, and points still help.', 'a. The Department shall reserve a maximum of 20%…'],
    ['Choices', 'Up to five. First and second are looked at before the others.', 'd. The Department shall ensure that all unreserved…'],
    ['Nonresidents', 'Can apply. Up to 10% of most hunts.', 'no more than 10%, rounded down to the next lowest number…any hunt number.'],
  ],
  draws: [
    {
      title: 'Deer, elk, pronghorn, bear, javelina, turkey and crane',
      who: 'Each hunt number on its own',
      steps: [
        { t: 'You get random numbers', d: 'One for the application and one for each bonus point. Only your lowest counts.', q: 'A random number is assigned to each application…' },
        { t: 'Pass 1: the bonus pass', split: [{ pct: 20, t: 'Most points first', d: 'Up to 20% of the tags. First and second choices only.' }, { pct: 80, t: 'Held for passes 2 and 3', d: 'At least 80%.' }], q: ['a. The Department shall reserve a maximum of 20%…', 'c. The Department shall issue the reserved hunt permit-tags…'] },
        { t: 'Pass 2: first and second choices', d: 'At random. You get new numbers. Bonus points still add numbers.', q: 'd. The Department shall ensure that all unreserved…' },
        { t: 'Pass 3: third, fourth and fifth choices', d: 'At random, with new numbers again.', q: ['d. The Department shall ensure that all unreserved…', 'A new random number is generated for each application for each pass of the computer draw.'] },
        { t: 'Tags left', d: 'First come, first served.', q: 'f. If the bag limit is more than one per calendar year…' },
      ],
      note: 'A hunt with 2, 3 or 4 tags keeps one tag for the bonus pass. A one-tag hunt keeps none.',
      noteQ: 'b. For bear, deer, elk, javelina, pronghorn, Sandhill crane, and turkey, the Department shall reserve one…hunt permit-tags',
    },
    {
      title: 'Bighorn sheep and bison',
      who: 'The same three passes, with one change',
      steps: [
        { t: 'The 20% is counted across the whole state', d: 'Not hunt by hunt. All hunt numbers are added together.', q: 'reserve a maximum of 20% of the hunt permit-tags for all hunt numbers combined statewide…' },
        { t: 'Then the random passes', d: 'As above.', q: 'd. The Department shall ensure that all unreserved…' },
      ],
    },
  ],
  examples: [
    { title: 'Example: 100 tags', text: `At most ${s.bonusTags} go in the bonus pass to the most points. The other ${s.randomTags} go at random.`, q: 'a. The Department shall reserve a maximum of 20%…' },
    { title: 'Example: Eli has 7 points, Fay has 4', text: `Their average is ${g.average}. In Arizona .5 rounds up, so the group has ${g.points} points and ${r.entries(g.points)} random numbers.`, q: 'average number of bonus points is equal to or greater than .5…' },
    { title: 'Example: Gus is new and has 0 points', text: `Gus has ${r.entries(0)} random number. It can still be the lowest.`, q: 'A random number is assigned to each application…' },
  ],
  myths: [
    { no: 'The person with the most points always draws.', yes: 'Only in the bonus pass, which is 20% of the tags at most.', q: 'a. The Department shall reserve a maximum of 20%…' },
    { no: 'Points only work on my first choice.', yes: 'They add numbers in every pass.', q: 'A random number is assigned to each application…' },
    { no: 'A leftover tag costs my points.', yes: 'It doesn’t.', q: 'An applicant issued a first-come, first-served hunt permit-tag…' },
    { no: 'One mistake only hurts the person who made it.', yes: 'If one person in a group is rejected, everyone is, and no one gets a point.', q: 'If any applicant in a group is rejected…' },
  ],
  topics: {
    party: [
      { t: 'Up to four people. There must be a tag for everyone or no one draws.', q: '1. No more than four persons may apply as a group…' },
      { t: 'Points are averaged. A half or more rounds up.', q: ['2. When processing a “group” application…', 'average number of bonus points is equal to or greater than .5…'] },
    ],
    earn: [
      { t: 'Apply and miss, and you get a point.', q: 'Unsuccessful, valid applications will be awarded bonus points.' },
      { t: 'You can apply for a point only. Then you can’t apply for a hunt for that species.', q: 'If you apply for a bonus point only…' },
      { t: 'Finish the hunter education course and you get one lasting point for each species.', q: 'The Department shall award one permanent bonus point…' },
      { t: 'Apply five years in a row and you get a loyalty point.', q: 'An applicant who submits a valid application at least once a year…' },
    ],
    lose: [
      { t: 'You use them up when you draw, when you skip five years in a row, or when you buy a surrendered tag.', q: 'a person’s accumulated bonus points for a genus are expended if…' },
      { t: 'Skip one year and you lose the loyalty point.', q: 'An applicant who fails to apply in any calendar year…' },
      { t: 'Points come back if you give up the tag the way the rules say.', q: 'the Department shall restore any expended bonus points…' },
    ],
    wait: [
      { t: 'No waiting years. Bighorn sheep (each kind) and bison have a lifetime limit.', q: 'A person shall not apply for a hunt permit-tag for…' },
    ],
    nr: [
      { t: 'Up to 10% of each hunt, rounded down. For bull elk, antlered deer, pronghorn, turkey and crane hunts with 10 tags or fewer, one tag at most. A one-tag hunt is for residents.', q: 'no more than 10%, rounded down…be available to a resident.' },
      { t: 'Sheep and bison: one tag or 10% of the whole draw, whichever is more.', q: 'For bighorn sheep and bison, no more than one hunt permit-tag…' },
      { t: 'No more than half of the nonresident tags can go in the bonus pass.', q: 'The Department shall not issue under subsection (C)(2)(c), more than half…' },
      { t: 'The Commission can raise the nonresident number.', q: 'The Commission may, at a public meeting…' },
    ],
    guide: [{ t: 'Nothing in the draw rules HuntPlan holds says a nonresident must hire a guide.', gap: true }],
    shares: [
      { t: 'Some hunts are for youth only and cost less.', q: 'Discounted hunt permit-tag fees are for “Youth-Only”…' },
      { t: 'The draw rules HuntPlan holds list no landowner or outfitter share.', gap: true },
    ],
    after: [
      { t: 'Tags left after the draw are first come, first served.', q: 'f. If the bag limit is more than one per calendar year…' },
      { t: 'Extra hunts called to thin a herd don’t use the draw or points.', q: 'The provisions of R12-4-104, R12-4-107, R12-4-114…' },
    ],
  },
  conflicts: [],
};
