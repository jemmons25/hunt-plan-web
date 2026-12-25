// "How the Draw Works" content: Utah.
import * as r from '../../engine/draw-rules/utah.js';
const s = r.split(20);
const g = r.partyPoints([7, 2]);
const EVERY = 'Each year you apply for a permit, you receive a random drawing number…';
export default {
  short: [
    ['Points', 'Two kinds. Bonus points for limited hunts. Preference points for general hunts.', 'There are two different point systems…'],
    ['Who gets the tags', 'Limited hunts: half to the most points, half random. General deer: most points first.', 'When the drawing begins, 50% of the permits…'],
    ['Choices', 'Five for general deer. Any choice you draw costs your points.', 'If you draw a general-season buck deer permit…'],
    ['Nonresidents', 'Can apply, with their own permits. Some hunts are for residents only.', 'Not all hunts may be available for nonresidents…'],
  ],
  draws: [
    {
      title: 'Limited-entry and once-in-a-lifetime hunts',
      who: 'Bonus points',
      steps: [
        { t: 'The permits are split in half', split: [{ pct: 50, t: 'Most points first', d: 'First choices only. Ties go by random number.' }, { pct: 50, t: 'Random', d: 'Everyone left. One number, plus one for each point. Your lowest counts.' }], q: ['(4)(a) Fifty percent of the permits…', EVERY] },
        { t: 'Second choices', d: 'Only after all first choices.', q: 'After all first choices are evaluated…' },
        { t: 'Permits left between the two sides', d: 'For limited deer, elk and pronghorn, leftover resident permits can go to nonresidents, and the other way.', q: '(c) If any permits listed in Subsection (a)(i)…' },
        { t: 'Leftovers', d: 'First come, first served. These use your points.', q: '(1) Any permits remaining after the drawing…' },
      ],
    },
    {
      title: 'General-season buck deer',
      who: 'Preference points',
      steps: [
        { t: 'Lifetime license holders', d: 'They pick their unit first.', q: 'The drawing process allows lifetime license holders…' },
        { t: 'Dedicated Hunters, then youth', split: [{ pct: 15, t: 'Dedicated Hunters', d: 'Up to 15% of each unit.' }, { pct: 20, t: 'Youth', d: 'Up to 20%. Age 17 or younger.' }], partial: true, q: ['The drawing process allows lifetime license holders…', 'Twenty percent of Utah’s general-season buck deer permits…'] },
        { t: 'Everyone else: most points first', d: 'All first choices are checked before any second choice, and so on to the fifth.', q: 'Starting with the highest point level, the drawing looks…' },
      ],
    },
    {
      title: 'Sportsman permits',
      who: 'Utah residents, one permit for each species',
      steps: [{ t: 'One random drawing', split: [{ pct: 100, t: 'At random', d: 'No points are used or earned.' }], q: 'You may apply for as many or as few species as you wish…' }],
    },
  ],
  examples: [
    { title: 'Example: 20 limited-entry permits', text: `${s.reservedTags} go to the most points. The other ${s.randomTags} are random, and points still help.`, q: 'When the drawing begins, 50% of the permits…' },
    { title: 'Example: Ola has 7 bonus points, Pat has 2', text: `The average is ${g.average}. Utah always rounds down, so the group has ${g.points} points and ${r.entries(g.points)} draw numbers.`, q: 'To determine how many points a group has…' },
    { title: 'Example: Quinn draws a fifth choice for general deer', text: 'All of Quinn’s general deer points are gone, the same as a first choice.', q: 'If you draw a general-season buck deer permit…' },
  ],
  myths: [
    { no: 'Only my first choice costs points.', yes: 'In Utah any choice you draw does.', q: 'If you draw a general-season buck deer permit…' },
    { no: 'Half of the general deer permits are random.', yes: 'That split is for limited hunts. General deer goes to the most points first.', q: 'But we do not reserve 50% of the permits…' },
    { no: 'A youth should apply with a parent.', yes: 'Then they can’t draw a permit kept for youth.', q: 'Important: If you’re a youth…' },
    { no: 'Leftover permits are free of the point rules.', yes: 'Buying one costs your points and starts the wait.', q: 'If you purchase a remaining permit from the hunt drawing…' },
  ],
  topics: {
    party: [
      { t: 'Up to four people for limited deer, elk and pronghorn and for general deer.', q: '(a) Limited Entry (i) Up to four people…' },
      { t: 'No groups for once-in-a-lifetime, bear, sportsman or limited antlerless hunts.', q: 'Group applications are not accepted for Sportsman…' },
      { t: 'Points are averaged and rounded down.', q: 'To determine how many points a group has…' },
      { t: 'Everyone draws or no one does.', q: '(1) When applying as a group all applicants…' },
      { t: 'Residents and nonresidents can apply together, but each needs a permit from their own side.', q: 'Both residents and nonresidents can apply together…' },
    ],
    earn: [
      { t: 'Apply and miss, or apply for the point only.', q: ['(2)(a) A bonus point is awarded for…', '(2)(a) A preference point is awarded for…'] },
      { t: 'You need a hunting or combination license.', q: 'You must have a current Utah hunting…' },
    ],
    lose: [
      { t: 'They are used when you get a permit in the drawing, or buy one left over.', q: ['(6) Bonus points are forfeited if…', 'If you purchase a remaining permit from the hunt drawing…'] },
      { t: 'Give a permit back 30 days or more before the season and your points return. You don’t get this year’s point.', q: 'If you surrender a big game permit at least 30 days…' },
      { t: 'Whether points ever run out isn’t in DWR’s text.', gap: true },
    ],
    wait: [
      { t: 'Limited-entry deer: five years. Elk: five. Pronghorn: two.', q: 'The waiting period for limited-entry buck deer is five years…' },
      { t: 'Bull moose, bison, bighorn sheep and mountain goat: one of each in a lifetime.', q: 'Bull moose, bison, Rocky Mountain bighorn sheep…' },
      { t: 'Give the permit back before the season opens and there is no wait.', q: 'As long as you surrender a big game permit…' },
    ],
    nr: [
      { t: 'Residents and nonresidents have separate permits for each hunt.', q: '(1) Only a resident may apply for or obtain…' },
      { t: 'Nonresidents can’t draw CWMU or sportsman permits.', q: ['Important: Nonresidents may not apply for CWMU…', 'Only Utah residents can apply for sportsman permits.'] },
      { t: 'What percent of permits goes to nonresidents isn’t in DWR’s text. It prints the number for each hunt.', gap: true },
    ],
    guide: [{ t: 'DWR’s guidebooks and rules have no line that says a nonresident must hire a guide.', gap: true }],
    shares: [
      { t: 'Youth: 20% of general deer permits.', q: 'Twenty percent of Utah’s general-season buck deer permits…' },
      { t: 'CWMUs (private ranch units) must offer some permits in the public draw.', q: '(c) At least one buck deer or bull elk permit…' },
      { t: 'Dedicated Hunter is a three-year general deer program with its own points.', q: '(1) Preference points are used in the dedicated hunter…' },
    ],
    after: [
      { t: 'Leftovers are first come, first served.', q: '(1) Any permits remaining after the drawing…' },
      { t: 'A limited permit someone gives back is offered to the next person on the list. General permits aren’t.', q: '(1)(a) The division may reallocate surrendered…' },
    ],
  },
  conflicts: [
    { t: 'An odd number of permits: DWR doesn’t say which half gets the extra one. It does say a single nonresident permit goes at random.', q: 'Because of the drawing process, the 1 nonresident permit…' },
    { t: 'Youth and Dedicated Hunter shares: the rule says 20% and 15%. The web page says “up to”.', q: ['(ii) 20% of general buck deer permits…', 'The drawing process allows lifetime license holders…'] },
  ],
};
