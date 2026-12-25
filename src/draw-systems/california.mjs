// "How the Draw Works" content: California.
import * as r from '../../engine/draw-rules/california.js';
const a = r.split(40, 'deer');
const b = r.split(8, 'elk');
const DIG = 'Ninety percent (90%) of the individual zone or hunt tag quota…';
export default {
  short: [
    ['Points', 'One a year for each species when you miss. The most points go first.', 'You may earn one preference point per year…'],
    ['Who gets the tags', 'Most go by points. A small part of each hunt is random.', 'Under a Modified Preference Point System drawing…'],
    ['Choices', 'Three for deer. One for elk, pronghorn and sheep.', 'For deer, where hunters may make up to three hunt choices…'],
    ['Nonresidents', 'Can apply. One elk tag and one pronghorn tag a year in the whole state.', 'Only one nonresident may be drawn for an elk or pronghorn tag annually.'],
  ],
  draws: [
    {
      title: 'Premium deer',
      who: 'Hunts with a set number of tags',
      steps: [
        { t: 'You get a random number', d: 'A party shares its leader’s number.', q: 'Assign each person (or party) a unique random number…' },
        { t: 'First choices: the tags are split', split: [{ pct: 90, t: 'By points', d: 'Most points first. Ties go to the lowest number.' }, { pct: 10, t: 'At random', d: 'First-choice applicants who are left, by number.' }], q: [DIG, 'Ten percent (10%) of the individual zone or hunt tag quota…'] },
        { t: 'Second choices', d: 'Only hunts with tags left. Points don’t count.', q: 'All remaining unsuccessful applicants are then sorted by second choice tag…' },
        { t: 'Third choices', d: 'The same way.', q: 'All remaining unsuccessful applicants are sorted once again…' },
        { t: 'Still left? First come, first served', d: 'From July 2.', q: 'If any premium deer hunt tags remain…' },
      ],
      note: 'A hunt with fewer than 10 tags gives one at random and the rest by points.',
      noteQ: 'For zones or hunts with quotas less than ten (10) tags…',
    },
    {
      title: 'Apprentice deer (youth)',
      who: 'Junior license holders under 16',
      steps: [{ t: 'The tags are split in half', split: [{ pct: 50, t: 'By points', d: 'Most points first.' }, { pct: 50, t: 'At random', d: 'By random number.' }], q: ['Fifty percent (50%) of the hunt tag quota shall be awarded through a Preference Point drawing.', 'Fifty percent (50%) of the hunt tag quota shall be awarded through a Draw-By-Choice drawing.'] }],
    },
    {
      title: 'Elk, pronghorn and bighorn sheep',
      who: 'One choice for each species',
      steps: [
        { t: 'The random part goes first', d: 'Then the points part. Deer works the other way around.', q: 'The draw-by-choice round of the drawing is conducted first…' },
        { t: 'Four tags or more', split: [{ pct: 75, t: 'By points', d: 'Most points first.' }, { pct: 25, t: 'At random', d: 'By random number.' }], q: 'For quotas of four (4) or more…' },
        { t: 'One, two or three tags', d: 'One tag: random. Two: one each way. Three: two by points, one random.', q: ['For quotas of one (1)…', 'For quotas of two (2)…', 'For quotas of three (3)…'] },
        { t: 'Backups are picked', d: 'They get tags that winners don’t pay for.', q: 'Should there be unclaimed tags for any hunt after that date…' },
      ],
    },
  ],
  examples: [
    { title: 'Example: a deer hunt with 40 tags', text: `${a.pointTags} go to the most points and ${a.randomTags} go at random.`, q: DIG },
    { title: 'Example: an elk hunt with 8 tags', text: `${b.pointTags} go by points and ${b.randomTags} at random.`, q: 'For quotas of four (4) or more…' },
    { title: 'Example: a party with 10, 8 and 8 points', text: `The average is ${r.partyPoints([10, 8, 8]).points.toFixed(4)}. CDFW doesn’t round it, so this party is ahead of someone with 8 and behind someone with 9.`, q: 'Determine the preference point value for party applications…' },
  ],
  myths: [
    { no: 'If my second choice comes in, I lose my deer points.', yes: 'You keep them, and earn one too.', q: 'Yes. If you are not drawn for your first choice premium tag…' },
    { no: 'If I turn down an elk tag, my points are gone.', yes: 'For elk, pronghorn and sheep you lose them only if you pay for the tag.', q: 'No. If you do not purchase the tag…' },
    { no: 'Our party had more points than the last person drawn, so it was a mistake.', yes: 'A party is skipped when there aren’t enough tags for everyone in it.', q: 'Therefore, there may be party applications with a higher point value…' },
    { no: 'Some hunters have 30 points.', yes: '24 is the most anyone could have in 2026.', q: 'For the 2026 Big Game Drawing, 24 is the maximum…' },
  ],
  topics: {
    party: [
      { t: 'Deer: up to six people. Elk and pronghorn: two residents. Sheep: no parties.', q: 'The maximum number of party members for deer is six (6)…' },
      { t: 'Points are averaged and never rounded.', q: 'Determine the preference point value for party applications…' },
      { t: 'A deer party is all or nothing. The computer skips it if it doesn’t fit.', q: 'Deer tag party applications are not split…' },
      { t: 'An elk or pronghorn pair can be split. If one tag is left, the leader gets it.', q: 'If your party is drawn for the last available tag…' },
      { t: 'Residents and nonresidents can share a deer party.', q: 'Applicants for premium deer license tags may be residents or nonresidents.' },
    ],
    earn: [
      { t: 'Miss your first choice and you earn one point.', q: 'You may earn one preference point per year…' },
      { t: 'You can ask for a point only, with a special code.', q: 'To earn a preference point for deer the code is PD…' },
    ],
    lose: [
      { t: 'Deer: you lose them when you draw your first choice.', q: 'Deer – You lose all accumulated preference points…' },
      { t: 'Elk, pronghorn and sheep: you lose them when you draw and pay.', q: 'Elk, pronghorn and bighorn sheep - You lose…' },
      { t: 'Skip five years in a row and they go to zero.', q: 'You also lose all accumulated preference points for any species…' },
    ],
    wait: [
      { t: 'Bighorn sheep: once in a lifetime.', q: 'Bighorn Sheep – one tag per lifetime…' },
      { t: 'No waiting years for elk are in CDFW’s text. How long any pronghorn wait lasts isn’t either.', gap: true },
    ],
    nr: [
      { t: 'Elk and pronghorn: one tag each a year, in the whole state.', q: 'Only one nonresident may be drawn for an elk or pronghorn tag annually.' },
      { t: 'Deer: no nonresident limit is in CDFW’s text.', gap: true },
      { t: 'How the one elk or pronghorn tag is picked inside the draw isn’t in CDFW’s text.', gap: true },
    ],
    guide: [{ t: 'CDFW’s text has no rule that a nonresident must hire a guide.', gap: true }],
    shares: [
      { t: 'Hunters under 16 have their own apprentice hunts. They can send a second deer application just for those.', q: ['Applicants must be less than 16 years of age…', 'A Second-Deer Tag Drawing Application may ONLY…'] },
      { t: 'SHARE hunts on private land are a separate random draw. For elk, points aren’t used, gained or lost.', q: ['Access Permits are issued by random draw.', 'Preference points will not be utilized…'] },
      { t: 'Private Lands Management tags aren’t in the Big Game Drawing.', q: 'Elk – one tag per year (excludes Private Lands Management Area tags).' },
    ],
    after: [
      { t: 'Premium deer tags left over are first come, first served from July 2.', q: 'If any premium deer hunt tags remain…' },
      { t: 'Return an elk, pronghorn or sheep tag before the season and your points can come back, plus one.', q: 'If approved, preference points will be reinstated…' },
      { t: 'You can’t trade a premium deer tag for a different hunt.', q: 'Premium deer tags cannot be exchanged.' },
      { t: 'What happens to a deer tag that is mailed back isn’t in CDFW’s text.', gap: true },
    ],
  },
  conflicts: [
    { t: 'Bighorn sheep for nonresidents: the Digest says up to 10% of the tags. A CDFW web page says one a year.', q: ['Not more than 10 percent of the bighorn sheep tags…', 'A: Only one nonresident per license year…'] },
    { t: 'CDFW doesn’t write how an uneven split is rounded. Its own tables always round the points part up, and the calculator here does the same.', q: 'X3B Zone X3B General Season…49' },
  ],
};
