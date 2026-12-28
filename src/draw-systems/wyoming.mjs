// "How the Draw Works" content: Wyoming.
import * as r from '../../engine/draw-rules/wyoming.js';
const n = r.nonresidentSteps(500, 'deer');
const SPLIT = 'Seventy-five percent (75%) of available licenses in each hunt area…';
const RAND = '“Random Drawing” means a drawing…';
export default {
  short: [
    ['Points', 'For nonresident elk, deer and antelope, and for everyone’s moose and bighorn sheep.', 'Preference points are utilized in conducting the resident and nonresident moose…'],
    ['Who gets the tags', 'Where points count: 75% to the most points, 25% random. Resident elk, deer and antelope are all random.', SPLIT],
    ['Choices', 'Three for elk, deer and antelope. Points work on the first only.', 'The Wyoming Game and Fish Department allows applicants…'],
    ['Nonresidents', 'Can apply. 20% of deer and antelope licenses, 16% of elk, about 10% of moose, sheep and goat.', 'Sixteen percent (16%) of the total available full price limited quota elk licenses…'],
  ],
  draws: [
    {
      title: 'Nonresident elk, deer and antelope',
      who: 'Preference points',
      steps: [
        { t: 'Landowners first', d: 'Their licenses come off the top.', q: 'Landowner license applicants shall be drawn first…' },
        { t: 'Two price groups', split: [{ pct: 40, t: 'Special price', d: 'You pay more to be in this one.' }, { pct: 60, t: 'Regular price', d: 'Same license, lower price.' }], q: 'The licenses remaining after the initial drawing for nonresident landowner licenses…' },
        { t: 'Each group is split again', split: [{ pct: 75, t: 'By points', d: 'Most points first. First choices only.' }, { pct: 25, t: 'At random', d: 'Points don’t help. First choices, then second, then third.' }], q: [SPLIT, 'In a preference-point draw, an applicant’s first choice…'] },
        { t: 'The leftover draw', d: 'Residents and nonresidents together, at random.', q: ['Both residents and nonresidents shall draw against the same quota.', 'All applicants shall participate in the respective leftover drawing…'] },
        { t: 'First come, first served', d: 'Whatever is still left.', q: 'Licenses remaining after the initial or leftover drawings…' },
      ],
    },
    {
      title: 'Resident elk, deer and antelope',
      who: 'No points',
      steps: [
        { t: 'Landowners first', d: 'At random if there are too many.', q: 'Landowner license applicants shall be drawn first…' },
        { t: 'One random drawing', split: [{ pct: 100, t: 'At random', d: 'All first choices, then second, then third.' }], q: ['The resident draw step awards resident licenses…', 'The resident elk draw does not utilize the preference points.'] },
      ],
    },
    {
      title: 'Moose and bighorn sheep',
      who: 'Residents and nonresidents, drawn apart. One choice.',
      steps: [
        { t: 'The licenses are split', split: [{ pct: 75, t: 'By points', d: 'Most points first.' }, { pct: 25, t: 'At random', d: 'Points don’t help.' }], q: SPLIT },
        { t: 'You draw: no more points', d: 'A ram or bull moose license is once in a lifetime.', q: 'Upon drawing a full price bighorn sheep…' },
      ],
    },
    {
      title: 'Mountain goat and wild bison',
      who: 'No points',
      steps: [{ t: 'Random drawings', split: [{ pct: 100, t: 'At random', d: 'Residents and nonresidents are drawn apart.' }], q: 'Any limited quota mountain goat or wild bison licenses…' }],
    },
  ],
  examples: [
    { title: 'Example: a deer hunt with 500 licenses', text: `Nonresidents get ${n.pct}%, or ${n.share}. Special price gets ${n.special}: ${n.specialSplit.pointTags} by points and ${n.specialSplit.randomTags} random. Regular price gets ${n.regular}: ${n.regularSplit.pointTags} by points and ${n.regularSplit.randomTags} random. Landowner licenses would come out first.`, q: ['The licenses remaining after the initial drawing for nonresident landowner licenses…', SPLIT] },
    { title: 'Example: a party with 8, 5 and 0 points', text: `The average is ${r.partyPoints([8, 5, 0]).points}. That puts them ahead of a hunter with 4 and behind one with 5.`, q: 'For party applications, all of the applicants’ preference point totals…' },
    { title: 'Example: a party of three, one license left', text: `All three get a license. The hunt goes over by ${r.overQuota(1, 3)}.`, q: 'For example, if there was only one license remaining…' },
  ],
  myths: [
    { no: 'I missed the elk draw, so I got a point.', yes: 'Only if you chose the point option on your application, new for 2027. The $75 is kept from your refund. Without it, buy the point from July 1.', q: ['Preference Point option for Non-Resident elk…', 'Unsuccessful nonresident elk, deer and antelope applicants…'] },
    { no: 'I drew in the random part, so I keep my points.', yes: 'If it was your first choice, they are gone.', q: 'If a nonresident draws their first choice license, even if…' },
    { no: 'A party is skipped if there aren’t enough licenses.', yes: 'In Wyoming everyone in it gets one, even over the limit.', q: 'There is also a provision in the drawing to exceed the quota…' },
    { no: 'Residents need points for elk.', yes: 'The resident elk draw is random.', q: 'The resident elk draw does not utilize the preference points.' },
  ],
  topics: {
    party: [
      { t: 'Up to six people with the same choices.', q: 'All applicants in a party are assigned the same random number…' },
      { t: 'Points are averaged to four decimals.', q: 'For party applications, all of the applicants’ preference point totals…' },
      { t: 'Residents and nonresidents can’t share a party in the first draw. They can in the leftover draw.', q: ['In the initial drawing, the maximum allowable number…', 'For the purposes of this section, residents and nonresidents may…'] },
      { t: 'Special-price and regular-price hunters can’t share one either.', q: 'Nonresidents applying in the drawing for special licenses shall not apply…' },
      { t: 'No parties for moose, sheep, goat or bison.', q: 'No party applications shall be accepted for moose…' },
    ],
    earn: [
      { t: 'Nonresident elk, deer and antelope, new for 2027: choose the point on your application. If you don’t draw, its $75 is kept from your refund.', q: 'Preference Point option for Non-Resident elk…' },
      { t: 'Or buy one point a year, from July 1.', q: 'For nonresident full price elk, full price deer and full price antelope, preference points can be accumulated…' },
      { t: 'Moose and sheep: a resident who misses gets one. A nonresident pays for it.', q: ['Residents shall be assigned a preference point…', 'Nonresidents may elect at the time of application…'] },
    ],
    lose: [
      { t: 'Draw your first choice and they go to zero.', q: ['Upon drawing a license for the applicant’s first choice…', 'Upon drawing a full price bighorn sheep…'] },
      { t: 'Go two years in a row without getting a point and they are all lost.', q: 'Any sportsperson failing to obtain a preference point…' },
      { t: 'A second or third choice doesn’t cost points.', q: 'Nonresidents can draw their second or third-choice license…' },
    ],
    wait: [
      { t: 'Bighorn sheep (full price), bull moose, mountain goat and any-bison: once in a lifetime.', q: ['After having received a full price bighorn sheep license…', 'After having received an any moose or antlered moose license…', 'A mountain goat Type 1 or Type 2 license…', 'Type 1 licenses are valid for any bison…'] },
      { t: 'Cow moose and cow bison: wait five years.', q: ['No person may apply for or receive more than one (1) cow or calf moose…', 'If an applicant receives a Type 4 license…'] },
    ],
    nr: [
      { t: 'Deer and antelope: residents get 80%. Elk: nonresidents get 16%.', q: ['Eighty percent (80%) of the total available limited quota deer licenses…', 'Sixteen percent (16%) of the total available full price limited quota elk licenses…'] },
      { t: 'Moose, sheep and goat: residents get 90%. Hunts with fewer than 10 licenses may have none for nonresidents.', q: ['Ninety percent (90%) of the total available limited quota moose licenses…', 'Hunt areas with less than 10 licenses…'] },
      { t: 'General deer and elk licenses for nonresidents are limited too, and come from the draw.', q: '“Region General Deer Licenses” means…' },
    ],
    guide: [
      { t: 'In a designated wilderness area, a nonresident hunting big or trophy game must have a licensed guide or a resident guide with them.', q: 'No nonresident shall hunt big or trophy game animals on any designated wilderness area…' },
      { t: 'Outside wilderness, HuntPlan found no WGFD line that asks for a guide.', gap: true },
    ],
    shares: [
      { t: 'Landowners are drawn first, for residents and nonresidents.', q: 'Landowner license applicants shall be drawn first…' },
      { t: 'Youth pay less but are in the same drawing. No youth share is in WGFD’s text.', q: '“Youth License” means…' },
      { t: 'Super Tag is a raffle, open to everyone.', q: 'There shall be no preference given to residents or nonresidents in the drawing or issuance of a Super Tag…' },
    ],
    after: [
      { t: 'The leftover draw doesn’t use points or cost them.', q: 'All applicants shall participate in the respective leftover drawing…' },
      { t: 'Then first come, first served.', q: 'Licenses remaining after the initial or leftover drawings…' },
    ],
  },
  conflicts: [
    { t: 'How 75% of a small number is rounded isn’t in WGFD’s text, so HuntPlan doesn’t work it out for you.', gap: true },
  ],
};
