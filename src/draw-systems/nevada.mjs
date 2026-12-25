// "How the Draw Works" content: Nevada.
import * as r from '../../engine/draw-rules/nevada.js';
const p = r.partyPoints([5, 5, 3]);
export default {
  short: [
    ['Points', 'Bonus points are squared, plus one. Ten points give 101 draw numbers.', 'Bonus points are squared to equal…'],
    ['Who gets the tags', 'The lowest random numbers. Nothing is held for the most points.', 'Applications are then ranked from lowest to highest…'],
    ['Choices', 'Up to five for each species and sex.', 'Applicants can choose up to five (5)…'],
    ['Nonresidents', 'Can apply. About 10% of the tags, in their own quota.', 'Quotas for resident and non-resident allocations…'],
  ],
  draws: [
    {
      title: 'The main draw',
      who: 'All big game',
      steps: [
        { t: 'You get draw numbers', d: 'Your points times themselves, plus one. Only the lowest counts.', q: ['Bonus points are squared to equal…', 'All applications, regardless of species or gender…'] },
        { t: 'Lowest number first', split: [{ pct: 100, t: 'Weighted random', d: 'Residents and nonresidents have separate tags.' }], q: ['Applications are then ranked from lowest to highest…', 'Except as otherwise provided in NAC 502.4195…'] },
        { t: 'Your choices are checked', d: 'If a hunt you listed still has a tag, you get it.', q: 'Tags are issued sequentially, within the draw groups…' },
        { t: 'One tag for each species', d: 'Special tags are drawn first, then antlered and horned hunts, then antlerless.', q: ['The Big Game Main Draw will be performed by draw groups…', 'An applicant may draw only one tag per species…'] },
        { t: 'The second draw, in June', d: 'Open to everyone, whoever the tag was first for.', q: ['A second drawing will be held…', 'Second draw tags are available to residents and nonresidents…'] },
        { t: 'First come, first served', d: 'In July. Buying one uses your points.', q: ['Tags offered through the First Come, First Served program…', 'Hunters who purchase a tag through the FCFS program…'] },
      ],
    },
    {
      title: 'Nonresident guided mule deer',
      who: 'A separate draw in February and March',
      steps: [
        { t: 'Sign up with a licensed guide', d: 'The guide signs your application and must be with you in the field.', q: 'The restricted nonresident guided hunt is available…' },
        { t: 'Its own draw', d: 'If you enter, you can’t apply for a nonresident deer tag in the main draw.', q: ['The restricted nonresident guided hunt has a separate draw…', 'May not apply for a nonresident deer tag in the main drawing…'] },
        { t: 'Tags left join the main draw', d: 'They are added to the nonresident deer tags.', q: 'Any tag unissued or returned to the Department before the main draw…' },
      ],
    },
  ],
  examples: [
    { title: 'Example: Lee has 10 points', text: `10 × 10 + 1 = ${r.entries(10)} draw numbers. Only the lowest one is used.`, q: 'For example, if an applicant has 10 bonus points for antlered elk…' },
    { title: 'Example: a mule deer party with 5, 5 and 3 points', text: `The average is ${p.average.toFixed(2)}, which rounds to ${p.points}. The party shares ${r.entries(p.points)} draw numbers.`, q: 'Party hunt bonus points are factored…' },
    { title: 'Example: four in a party, two tags left', text: 'Their number comes up, but there aren’t four tags. No one in the party draws.', q: 'If a party of 4 has a low enough draw number to receive a tag…' },
  ],
  myths: [
    { no: 'After enough years I’m sure to draw.', yes: 'Points make a low number more likely. They never promise a tag.', q: 'Because the draw numbers that determine…' },
    { no: 'Drawing my fifth choice keeps my points.', yes: 'A tag is a tag. Points go to zero.', q: 'Bonus points are used and reset to zero…purchases a tag.' },
    { no: 'I drew but didn’t pay, so nothing happened.', yes: 'You are treated as if you took the tag. Points are used and the wait starts.', q: 'If at the end of the seven (7) days…' },
    { no: 'My antlered elk points help me draw a cow.', yes: 'Each kind has its own points.', q: 'Each hunt category maintains its own separate set…' },
  ],
  topics: {
    party: [
      { t: 'Only for mule deer, antlerless elk, and antelope with short horns.', q: 'Party hunts are only available for specific species…' },
      { t: 'Points are averaged, rounded, squared, plus one. The party shares those numbers.', q: 'Party hunt bonus points are factored…' },
      { t: 'All draw, or none do.', q: 'If a party of 4 has a low enough draw number to receive a tag…' },
      { t: 'Residents and nonresidents can share a mule deer party. Each needs a tag from their own quota.', q: ['Nonresident hunters and resident hunters can apply…', 'Party hunt quotas are respective…'] },
      { t: 'Not in NDOW’s text: the largest party size, and which way a half rounds.', gap: true },
    ],
    earn: [
      { t: 'Miss and you earn one, if you hold a hunting license.', q: ['For each unsuccessful application in the draw…', 'To earn a bonus point, an applicant must hold…'] },
      { t: 'Or buy a point only. Not while you are in a waiting period.', q: 'Additionally, applicants may choose to purchase a bonus point…' },
      { t: 'Management and depredation hunts give no points.', q: 'The Department shall not award bonus points for depredation hunts…' },
    ],
    lose: [
      { t: 'They go to zero when you draw or buy a tag.', q: 'Bonus points are used and reset to zero…purchases a tag.' },
      { t: 'Skip two years in a row and they are gone.', q: 'bonus points are forfeited if an applicant fails to apply…' },
      { t: 'Give the tag back in time and they return. In a party, everyone must return theirs.', q: ['Tags can be returned to the Department up to the last business day…', 'If a party member returns their tag…'] },
    ],
    wait: [
      { t: 'After you draw: ram and mountain goat 10 seasons, ewe 2, antlered elk 7, long-horned antelope 3. Moose is once in a lifetime. Black bear is 5, but only if you take one.', table: 'Eligibility Waiting Periods', q: 'Moose – Lifetime Waiting Period' },
      { t: 'Mule deer has no wait.', q: 'Mule Deer – none' },
    ],
    nr: [
      { t: 'The Commission sets nonresident tags for each hunt, aiming for about 10% of the males.', q: 'The Commission strives to allocate approximately 90 percent…' },
      { t: 'In the second draw nonresidents can apply for any leftover tag except junior tags.', q: 'A second drawing will be held…' },
    ],
    guide: [
      { t: 'Only the restricted nonresident guided deer hunt needs a guide.', q: 'The restricted nonresident guided hunt is available…' },
      { t: 'It is limited to 16% of last year’s nonresident deer tags or 400, whichever is more.', q: 'Not exceed 16 percent of the deer tags…' },
    ],
    shares: [
      { t: 'Juniors have their own mule deer and antelope hunts, for residents only.', q: ['Junior hunt — A hunt authorized…', 'with the exception of the junior hunt tags…'] },
      { t: 'Silver State tags: one for each species. Points aren’t used or lost.', q: 'Applicants can apply and obtain a Silver State tag…' },
      { t: 'Partnership in Wildlife tags: points don’t help, but you lose them if you draw.', q: 'Waiting periods apply and bonus points revert to 0…' },
    ],
    after: [
      { t: 'You have seven days to pay.', q: 'If at the end of the seven (7) days…' },
      { t: 'A returned tag goes to a backup, then the second draw, then first come, first served.', q: 'Tags returned to the Department will be issued…' },
      { t: 'You can ask to be a backup for your first choice.', q: 'Selecting to be an alternate adds the applicant…' },
    ],
  },
  conflicts: [
    { t: 'Special Partnership in Wildlife tags: the booklet says only mule deer is split by residency. The Commission’s 2026 list names a residency for every tag.', q: 'Specialty tag quotas are not restricted by residency…' },
  ],
};
