// "How the Draw Works" content: Oregon. HuntPlan's plain words; every q names ODFW's own words (see scripts/build-draw-quotes.mjs).
import * as r from '../../engine/draw-rules/oregon.js';
const s = r.split(100);
export default {
  read: 'ODFW’s web pages, read December 25, 2026',
  short: [
    ['Points', 'You get one point each year you miss your first choice. More points put you closer to the front.', 'Every year you don\'t draw your first-choice tag…'],
    ['Who gets the tags', '75% go to the most points. 25% go at random to first-choice applicants who are left.', 'Most tags (75 percent) are awarded based on preference points.'],
    ['Choices', 'Up to five in each hunt series. Points work on the first one only.', 'You can choose up to five hunts per series…'],
    ['Nonresidents', 'Can apply. ODFW’s draw page says residency counts, but it doesn’t print the limit.', 'The final draw results also take into account…'],
  ],
  draws: [
    {
      title: 'Deer, elk, pronghorn and spring bear',
      who: 'Controlled hunts in the 100, 200, 400, 600 and 700 series',
      steps: [
        { t: 'You get a 7-digit number', d: 'A computer picks it for each application.', q: 'Each application purchased is assigned a random 7-digit number…' },
        { t: 'First choices are sorted by points', d: 'Everyone who put the same hunt first is grouped by points.', q: 'Applicants for each hunt are grouped by preference points and first-choice hunt selected.' },
        { t: 'The tags are split', split: [{ pct: 75, t: 'By points', d: 'Highest point group first. Ties go by the 7-digit number, starting at the seed number.' }, { pct: 25, t: 'At random', d: 'Every first-choice applicant who is left, by 7-digit number only.' }], q: ['The selection continues with the applicant having the next higher 7-digit number…', 'All remaining first-choice applicants are rearranged…'] },
        { t: 'Tags left? Second choices', d: 'Then third, fourth and fifth. Points don’t count here.', q: 'If there are tags left, the process restarts…' },
        { t: 'Still left? Sold online', d: 'First come, first served.', q: 'Leftover tags for hunts with fewer applicants…' },
      ],
    },
    {
      title: 'Bighorn sheep and mountain goat',
      who: 'The 500 and 900 series',
      steps: [
        { t: 'No points', d: 'None are given or used.', q: ['500 – Bighorn sheep…', '900 – Rocky Mountain goat…'] },
        { t: 'Every tag goes at random', split: [{ pct: 100, t: 'At random', d: 'Everyone has the same chance.' }], q: '500 – Bighorn sheep…' },
      ],
    },
    {
      title: 'Premium hunts',
      who: 'The L (deer), M (elk) and N (pronghorn) series: usually one tag in a unit',
      steps: [
        { t: 'Apply alone', d: 'No parties.', q: 'No party or group hunts…' },
        { t: 'One random drawing', split: [{ pct: 100, t: 'At random', d: 'Points give no edge.' }], q: 'No preference point advantage. All applicants have an equal chance to draw a tag.' },
        { t: 'An extra tag', d: 'You can apply every year, even after you draw one.', q: 'Premium tags are not once-in-a-lifetime tags…' },
      ],
    },
  ],
  examples: [
    { title: `Example: ${s.pointExact + s.randomExact} tags`, text: `${s.pointTags} tags go to the first-choice applicants with the most points. The other ${s.randomTags} go at random to the first-choice applicants who are left.`, q: 'Most tags (75 percent) are awarded based on preference points.' },
    { title: 'Example: Ana has 4 points, Ben has 3', text: `Their average is ${r.partyPoints([4, 3]).average}. That rounds down, so they go in with ${r.partyPoints([4, 3]).points}. Add a third hunter with 4 and the average is 3.67, which rounds up to ${r.partyPoints([4, 3, 4]).points}.`, q: 'Average party preference points will be rounded up from .51…' },
    { title: 'Example: Cal has 0 points', text: 'Cal is not looked at in the 75% part. Cal is in the 25% random part.', q: 'None were drawn in the 75% draw…' },
  ],
  myths: [
    { no: 'If I draw my second choice, I lose my points.', yes: 'You keep them, and still earn one for the year.', q: 'Hunters who successfully draw second or lower hunt choices still receive…' },
    { no: 'If I don’t buy the tag, I keep my points.', yes: 'They go to zero when you draw your first choice, bought or not.', q: 'Drawing a first-choice hunt within a hunt series takes…' },
    { no: 'My number is just above the seed number, so I’m in.', yes: 'Points and party come first. The number only breaks ties.', q: 'Having an application number close to…' },
    { no: 'I must apply for the same hunt every year.', yes: 'Points belong to the series, not the hunt.', q: 'Points are affiliated with a hunt series…' },
  ],
  topics: {
    party: [
      { t: 'Everyone in the party draws, or no one does. Points are averaged.', q: 'This means that either everyone in the party…' },
      { t: 'The average rounds up from .51 and down from .50.', q: 'Average party preference points will be rounded up from .51…' },
      { t: 'The largest party size isn’t on the ODFW pages HuntPlan read.', gap: true },
    ],
    earn: [
      { t: 'Miss your first choice and you get one point for that series.', q: 'Any applicant who failed to draw their first-choice tag…' },
      { t: 'Or buy a Point Saver. You can’t also apply for hunts in that series.', q: ['Points can be purchased Dec. 1-May 15…', 'You CANNOT apply for other hunt choices…'] },
      { t: 'One point a year in each series.', q: 'Note hunters can only earn one preference point each year…' },
    ],
    lose: [
      { t: 'Drawing your first choice sets you back to zero. Pioneer license holders go back to one.', q: 'Drawing a first-choice hunt within a hunt series takes…' },
      { t: 'Skipping years doesn’t cost you points.', q: 'Hunters will not forfeit their preference points if they do not apply…' },
      { t: 'A license suspension takes all of them.', q: 'Applicants who have their license suspended…' },
    ],
    wait: [
      { t: 'You can apply for Premium hunts every year, even after drawing one.', q: 'Premium tags are not once-in-a-lifetime tags…' },
      { t: 'One bighorn ram tag and one Rocky Mountain goat tag in a lifetime. Ewe hunts don’t count.', q: ['A person may draw only one controlled bighorn sheep ram tag…', 'A person may draw only one controlled Rocky Mtn goat tag…'] },
    ],
    nr: [
      { t: 'Premium hunts are open to nonresidents.', q: 'Open to nonresident hunters.' },
      { t: 'Up to 5% of deer, elk and bear tags and 3% of pronghorn tags. For sheep and goat, 5% to 10%.', q: 'A maximum of 3% of tags for pronghorn antelope…' },
    ],
    guide: [{ t: 'The ODFW draw pages HuntPlan read say nothing about needing a guide.', gap: true }],
    shares: [
      { t: 'Landowners can get tags for their own land, based on acres.', q: ['Tags are available to landowners, family members…', 'Recipients of LOP tags may only hunt on the property…'] },
      { t: 'Oregon youth 12 to 17 who have never drawn a series can get a First Time tag. It uses no points.', q: ['provided they have not been previously successful…', 'Resident youth 12 to 17 years old.', 'Preference points will not be used if participating in the First Time program.'] },
    ],
    after: [
      { t: 'Leftover tags are sold online only, first come, first served.', q: ['Leftover tags for hunts with fewer applicants…', 'Leftover tags are available exclusively online…'] },
      { t: 'They cost no points. One for each series.', q: ['No Preference Points will be given or taken away…', 'Only 1 leftover tag may be purchased…'] },
      { t: 'Tags that winners don’t buy are not sold again.', q: 'Tags awarded through the controlled hunt drawing, but not claimed…' },
    ],
  },
  conflicts: [],
};
