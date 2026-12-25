// "How the Draw Works" content: Alaska.
import * as r from '../../engine/draw-rules/alaska.js';
const last = r.lastPermitToParty(20);
export default {
  short: [
    ['Points', 'None. Every year starts fresh.', 'Alaska uses a random drawing process…'],
    ['Who gets the tags', 'The lowest random numbers in each hunt.', 'Permits are assigned to applicants with the lowest draw numbers…'],
    ['Choices', 'Up to six applications for each species. You can put them all on one hunt.', 'Applicants may submit up to six applications…'],
    ['Nonresidents', 'Can apply for most hunts. Some need a guide.', 'Most drawing hunts are available to both residents and nonresidents.'],
  ],
  draws: [
    {
      title: 'Drawing permits',
      who: 'Every drawing hunt',
      steps: [
        { t: 'You send up to six applications', d: 'For each species. A seventh gets all of them thrown out.', q: 'Applicants may submit up to six applications…' },
        { t: 'Each one gets a random draw number', d: 'A party of two shares one number.', q: 'A computer then randomly assigns…' },
        { t: 'The lowest numbers get the permits', split: [{ pct: 100, t: 'At random', d: 'Five permits go to the five lowest numbers.' }], q: 'Permits are assigned to applicants with the lowest draw numbers…' },
        { t: 'Won two for one species?', d: 'You keep the one you ranked higher. The other goes to the next lowest number.', q: 'After all permits have been tentatively assigned…' },
        { t: 'Permits left over', d: 'Posted on the first Friday in March.', q: 'If undersubscribed permits are available…' },
      ],
    },
  ],
  examples: [
    { title: 'Example: Dee sends six moose applications', text: `Dee has ${r.entries(6)} draw numbers. If all six are for one hunt, all six are in that hunt’s hat. With seven applications, Dee has ${r.entries(7)}: they are all rejected.`, q: 'Applicants may submit up to six applications…' },
    { title: 'Example: a hunt with 20 permits', text: `The 20th permit falls to a party of two. Both hunters get one, so ${last.issued} permits go out.`, q: 'In hunts where 10 or more drawing permits are available…' },
    { title: 'Example: Gus wins two moose hunts', text: 'Gus ranked one hunt first and the other second. Gus gets the first. The other permit goes to the next lowest number.', q: 'After all permits have been tentatively assigned…' },
  ],
  myths: [
    { no: 'I’ve missed for years, so I’m due.', yes: 'Past years aren’t counted.', q: 'Because this year\'s drawing does not use information…' },
    { no: 'Ranking a hunt first helps me draw it.', yes: 'The order only picks which permit you keep if you win two.', q: 'Choice order does NOT affect your chances of being awarded a permit.' },
    { no: 'A party has better odds.', yes: 'It shares one number.', q: 'Party applications do not increase your odds of winning.' },
    { no: 'If I win, I can find a guide later.', yes: 'For hunts that need one, the contract comes first.', q: 'All nonresidents hunting big game species that require…' },
  ],
  topics: {
    party: [
      { t: 'Two hunters at most. If you win, you both get a permit.', q: 'A hunter may apply individually OR two (2) hunters…' },
      { t: 'If one of you can’t have that hunt, both are out.', q: 'If either member of the party is ineligible…' },
      { t: 'A party application counts toward both hunters’ six.', q: 'Party applications count against the total applications…' },
      { t: 'What happens when a party gets the last permit in a hunt with fewer than 10 isn’t in ADF&G’s text.', gap: true },
    ],
    earn: [{ t: 'There are no points to earn.', q: 'Alaska uses a random drawing process…' }],
    lose: [{ t: 'There are no points to lose. But if you don’t send in a hunt report, you get no permits the next year.', q: 'If you fail to report on a Drawing…' }],
    wait: [
      { t: 'You can’t win the same hunt number two years in a row.', q: 'You may not be awarded a permit for the exact same drawing hunt…' },
      { t: 'Bison: residents who win wait 10 years. Nonresidents can’t apply again.', q: 'A resident who wins a bison Drawing permit hunt…' },
      { t: 'Some areas have their own waits, like Koyukuk moose and Kodiak bear.', q: ['All hunters that were issued any KCUA moose…', 'Applicants successfully drawn for a fall Kodiak bear hunt…'] },
    ],
    nr: [
      { t: 'There is no one limit for the whole state. Many areas have separate hunt numbers for residents and nonresidents.', q: 'When a draw hunt is deemed necessary, allocation will be determined on a case by case basis…' },
      { t: 'When game is short, nonresidents are cut first.', q: 'When there isn’t enough game…' },
    ],
    guide: [
      { t: 'Nonresident U.S. citizens need a guide for brown bear, Dall sheep and mountain goat. A close Alaska relative who is 19 or older also works.', q: 'Nonresidents who are citizens of the United States are required…' },
      { t: 'Nonresidents who aren’t U.S. citizens need a guide for all big game.', q: 'Nonresidents who are not citizens of the United States…' },
      { t: 'You need the signed guide contract before or when you apply.', q: 'All nonresidents hunting big game species that require…' },
      { t: 'Winning a permit doesn’t mean a guide is free to take you.', q: 'Having successfully obtained a permit…' },
      { t: 'Some hunt numbers tell you how you must hunt: with a guide, or without.', q: ['Nonresident hunters applying for DC826…', 'Nonresident hunters applying for DC828…'] },
    ],
    shares: [
      { t: 'Youth hunts start with the letter Y and are for ages 10 to 17.', q: 'Youth who will be 10-17 years old…' },
      { t: 'A few moose hunts are only for disabled veterans.', q: 'Qualified Disabled Veterans and Qualified Disabled Active-Duty Military: you must be…' },
      { t: 'Tier I and Tier II subsistence permits are for Alaska residents only.', q: 'Tier I & II subsistence permits…' },
    ],
    after: [
      { t: 'Hunts with too few applicants are first come, first served.', q: 'Undersubscribed Drawing hunts are hunts…' },
      { t: 'A few hunts keep a list of backups.', q: 'In a few specific hunts alternate lists…' },
      { t: 'You can’t give your permit to someone else.', q: 'Permits are not transferable…' },
      { t: 'What happens to other permits that go unused isn’t in ADF&G’s text.', gap: true },
    ],
  },
  conflicts: [],
};
