// "How the Draw Works" content: Washington.
import * as r from '../../engine/draw-rules/washington.js';
const W = 'A weighted-point permit drawing system is used…';
export default {
  short: [
    ['Points', 'One for each application you buy, in each category. More points help.', 'Points accumulate within each species category…'],
    ['Who gets the tags', 'A computer drawing weighted by points. WDFW doesn’t print the formula.', W],
    ['Choices', 'Up to four. Two for quality deer and elk.', 'You can apply for a maximum of four hunt choices…'],
    ['Nonresidents', 'Can apply. No nonresident limit is in WDFW’s hunting rules.', '(i) Anyone may apply for a special hunting season permit…'],
  ],
  draws: [
    {
      title: 'Special permits',
      who: 'Deer, elk, moose, sheep, goat and fall turkey',
      steps: [
        { t: 'Buy an application for a category', d: 'Like Quality Elk or Antlerless Deer. It gives you one point there.', q: 'Purchase a special hunt permit application for each category…' },
        { t: 'Rank your hunts', d: 'They are looked at in your order.', q: 'If more than one hunt choice is requested…' },
        { t: 'One drawing, weighted by points', split: [{ pct: 100, t: 'Weighted', d: 'More points, better chance. How much better isn’t published.' }], q: [W, 'Permits will be drawn by computer selection…'] },
        { t: 'You draw: points go to zero', d: 'Only in that category.', q: '(ii) Once drawn for a permit…' },
        { t: 'Didn’t pay for moose, sheep or goat?', d: 'The permit goes to a backup.', q: 'If selected, you must send a check…' },
      ],
    },
    {
      title: 'Multi-season deer and elk tags',
      who: 'A separate drawing for a fixed number of tags',
      steps: [
        { t: 'One random drawing', split: [{ pct: 100, t: 'At random', d: 'That is what the rule says.' }], q: '(d) Applicants will be randomly drawn by computer selection.' },
        { t: 'Tags not bought', d: 'WDFW may sell them to people who missed.', q: 'Tags not purchased by selected applicants…' },
      ],
    },
  ],
  examples: [
    { title: 'Example: a group with 9, 4 and 1 points', text: `The average is ${r.partyPoints([9, 4, 1]).points.toFixed(2)}. WDFW doesn’t say if it is rounded.`, q: 'The points accumulated by each hunter in the group are averaged…' },
    { title: 'Example: an elk hunt with 5 permits', text: `Elk groups can have up to ${r.largestGroup('elk', 100)} people. For this hunt the limit is ${r.largestGroup('elk', 5)}.`, q: 'If the number of permits available in a hunt category is less…' },
    { title: 'Example: Hana has 7 Quality Elk points and 3 Antlerless Elk points', text: 'Hana draws a Quality Elk permit. Those 7 points go to 0. The 3 Antlerless Elk points stay.', q: ['(ii) Once drawn for a permit…', '(i) Applicants will receive one point for each application category…'] },
  ],
  myths: [
    { no: 'The most points always win.', yes: 'It is a drawing. Points give a better chance, not a place in line.', q: W },
    { no: 'My Quality Elk points work for Antlerless Elk.', yes: 'Each category has its own points.', q: ['(i) Applicants will receive one point for each application category…', 'Points cannot be transferred between individuals or categories.'] },
    { no: 'Skipping a year erases my points.', yes: 'WDFW’s rules have no line that says so.', gap: true },
    { no: 'I forgot to pick my hunts, so I wasted the fee.', yes: 'You still get the point.', q: 'If you purchase a special permit application but do not submit it…' },
  ],
  topics: {
    party: [
      { t: 'Deer and elk: up to eight. Fall turkey: four. Moose, sheep and goat: two. Never more than the number of permits.', q: ['8 - Deer & Elk', '2 - Goat, Moose, & Bighorn Sheep', 'If the number of permits available in a hunt category is less…'] },
      { t: 'Points are averaged. If the group is drawn, everyone gets a permit.', q: 'If a group application is selected for permits…' },
      { t: 'Everyone must be allowed on every hunt the group lists.', q: 'When applying as a group, each member must be eligible…' },
      { t: 'Not in WDFW’s text: rounding, what happens when too few permits are left, and whether residents and nonresidents can apply together.', gap: true },
    ],
    earn: [
      { t: 'Each application you buy gives one point.', q: '(g) The purchase of an application…' },
      { t: 'Choose Point Saver to get the point and stay out of the drawing.', q: 'If you want to continue to build points…' },
    ],
    lose: [
      { t: 'They go to zero in a category when you are drawn there, on any choice.', q: 'When selected, a hunter\'s points for that category resets to zero.' },
      { t: 'Return the permit at least two weeks before the season and they come back. In a group, everyone must.', q: ['You may return your permit up to two weeks…', 'In the event that your group returns…'] },
    ],
    wait: [
      { t: 'No waiting years are in WDFW’s text.', gap: true },
      { t: 'Mountain goat, bull moose and bighorn ram: one in a lifetime.', q: ['An individual may only harvest one mountain goat…', 'An individual may only harvest one moose…', 'An individual may only harvest one bighorn sheep ram…'] },
    ],
    nr: [
      { t: 'Anyone with the right license can apply.', q: 'Who May Apply: Anyone possessing…' },
      { t: 'WDFW’s drawing rules have no nonresident limit. That isn’t proof that no limit exists anywhere in state law.', gap: true },
    ],
    guide: [{ t: 'WDFW’s hunting rules have no line that says a nonresident must hire a guide.', gap: true }],
    shares: [
      { t: 'There are separate categories for youth under 16, hunters 65 and over, hunters with disabilities and Master Hunters.', q: ['Must be under 16 years of age to purchase…', 'Must be at least 65 years of age…', 'Must be registered with the Washington Department…', 'Must have a valid Washington Master Hunter card.'] },
      { t: 'Raffles are open to everyone, with no limit on tickets.', q: 'There is no limit on the number of tickets…' },
      { t: 'No landowner or outfitter share is in the drawing rule.', gap: true },
    ],
    after: [
      { t: 'A permit you give back can be issued again.', q: '(h) If for any reason a successful applicant…' },
      { t: 'No leftover sale for special permits is in WDFW’s text.', gap: true },
    ],
  },
  conflicts: [
    { t: 'Multi-season tags: the booklet talks about earning a point. The rule says the drawing is random. WDFW’s text doesn’t settle whether points help.', q: ['If you wish to have a point for your application…', '(d) Applicants will be randomly drawn by computer selection.'] },
  ],
};
