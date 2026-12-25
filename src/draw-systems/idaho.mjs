// "How the Draw Works" content: Idaho.
import * as r from '../../engine/draw-rules/idaho.js';
const RANDOM = 'Controlled hunts have a limited number of tags that are issued by a random drawing.';
export default {
  short: [
    ['Points', 'None. Everyone starts even each year.', 'Q. Does IDFG use preference or bonus points?…'],
    ['Who gets the tags', 'Chance. Each application gets one random number.', RANDOM],
    ['Choices', 'Two. All first choices go before any second choice.', 'Enter your first choice controlled hunt number…'],
    ['Nonresidents', 'Can apply. One tag in a small hunt, up to 10% in a bigger one.', 'In controlled hunts with 19 or fewer tags, no more than one nonresident tag…'],
  ],
  draws: [
    {
      title: 'Controlled hunts',
      who: 'Deer, elk, pronghorn, bear, moose, sheep and goat',
      steps: [
        { t: 'You get one random number', d: 'A group gets one number for everyone.', q: ['Each application is then assigned a randomly generated number…', 'When a group of people enter on the same application…'] },
        { t: 'First choices', split: [{ pct: 100, t: 'At random', d: 'Nonresidents stop at their limit.' }], q: ['In the first round, the system randomly draws…', 'In controlled hunts with 19 or fewer tags, no more than one nonresident tag…'] },
        { t: 'Second choices', d: 'Only for hunts with tags left.', q: 'Single or group applications not drawn for the first hunt choice…' },
        { t: 'A second drawing in August', d: 'For tags no one drew or bought. You must apply again. The nonresident limit is lifted.', q: ['Second drawings: To ensure everyone has equal opportunity…', 'The 10 percent nonresident quota and the waiting period…'] },
        { t: 'Leftovers', d: 'First come, first served.', q: 'Any tags not drawn in the second drawing…' },
      ],
    },
    {
      title: 'Nonresident general deer and elk tags',
      who: 'A separate draw for nonresidents',
      steps: [
        { t: 'Pick up to five choices', d: 'Groups can have up to four people.', q: ['Hunters will be able to submit up to five hunt choices…', 'Yes, group applications can be submitted with up to 4…'] },
        { t: 'Lowest random number first', d: 'All first choices, then all second choices, and so on.', q: 'After the application period is closed, all applications will be randomly assigned a number…' },
      ],
    },
  ],
  examples: [
    { title: 'Example: a hunt with 15 tags', text: `Nonresidents can get ${r.nonresidentCeiling(15)} at most.`, q: 'In controlled hunts with 19 or fewer tags, no more than one nonresident tag…' },
    { title: 'Example: a hunt with 35 tags', text: `10% of 35 is 3.5. No more than 10% means ${r.nonresidentCeiling(35)} at most.`, q: 'In controlled hunts with 19 or fewer tags, no more than one nonresident tag…' },
    { title: 'Example: one resident and two nonresidents, 15 tags', text: `${r.eligibility([{ points: 0, residency: 'R' }, { points: 0, residency: 'NR' }, { points: 0, residency: 'NR' }], { tags: 15 }).reason}`, q: 'If there are nonresident members on a group application…' },
  ],
  myths: [
    { no: 'I’ve applied for 10 years, so I have an edge.', yes: 'Every application has the same chance.', q: 'Every applicant has the same chance of drawing.' },
    { no: 'Nonresidents are promised 10% of the tags.', yes: 'It is the most they can get, not a share kept for them.', q: 'In controlled hunts with 19 or fewer tags, no more than one nonresident tag…' },
    { no: 'I can apply for moose and a deer hunt.', yes: 'Apply for moose, sheep or goat and most other controlled hunts are closed to you in the first drawing.', q: 'A person who applied for a bighorn sheep, mountain goat, or moose controlled hunt…' },
    { no: 'A big group gets more entries.', yes: 'It gets one.', q: 'Group applications do not receive multiple entries…' },
  ],
  topics: {
    party: [
      { t: 'Up to four people for deer, elk or pronghorn. Two for bear, turkey, moose, sheep or goat.', q: 'Hunters may apply together as a group on one application…' },
      { t: 'Everyone gets the same result.', q: 'Applicants that submit a group application…' },
      { t: 'If the group is bigger than the number of tags, it can’t draw.', q: 'If the group application exceeds the number of tags…' },
      { t: 'If one person can’t draw, the whole application is out.', q: 'If one applicant is ineligible to draw…' },
      { t: 'Residents and nonresidents can apply together, if there is room for every nonresident.', q: 'If there are nonresident members on a group application…' },
    ],
    earn: [{ t: 'There are no points to earn or buy.', q: 'Q. Does IDFG use preference or bonus points?…' }],
    lose: [{ t: 'There are no points to lose.', q: 'Q. Does IDFG use preference or bonus points?…' }],
    wait: [
      { t: 'Antlered deer or elk: draw a limited hunt and you sit out the next year for that species.', q: 'Antlered-only deer and antlered-only elk: Any person…' },
      { t: 'Pronghorn: the same, for any pronghorn hunt.', q: 'Pronghorn: Any person whose name was drawn…' },
      { t: 'Moose, sheep and goat: two years after you are drawn.', q: ['Any person whose name was drawn on a controlled hunt for moose…', 'Any person whose name was drawn for any controlled hunt for either subspecies…', 'Any person whose name was drawn for a controlled hunt for mountain goat…'] },
      { t: 'Moose, sheep and goat also have lifetime limits once you take one.', q: ['No person may harvest more than one antlered and one antlerless moose…', 'No person may harvest more than one Rocky Mountain…', 'Any person who has killed a mountain goat…'] },
      { t: 'The waits don’t apply in the second drawing or to leftovers.', q: 'Waiting period rules apply to applications submitted in the first…' },
    ],
    nr: [
      { t: 'Hunts with 19 tags or fewer: one nonresident tag at most. Bigger hunts: up to 10%.', q: 'In controlled hunts with 19 or fewer tags, no more than one nonresident tag…' },
      { t: 'Moose, sheep and goat: up to 10% of all the tags for the species.', q: 'Nonresident hunters are limited to no more than 10 percent of the total number of controlled hunt tags…' },
    ],
    guide: [
      { t: 'Some deer and elk hunts are set aside for outfitters’ clients. You need a written agreement first.', q: 'Before purchasing an outfitter-allocated controlled hunt…' },
      { t: 'Outfitter tags that aren’t sold are not offered to the public.', q: 'Unsold and/or returned controlled-hunt tags allocated to outfitters…' },
    ],
    shares: [
      { t: 'Youth-only hunts are for ages 9 to 17.', q: 'Hunters must be 9 to 17 years of age…' },
      { t: 'Landowner tags come from a separate drawing.', q: 'Program (LAP) tags are made available…' },
      { t: 'Super Hunt is a separate drawing. You can buy as many entries as you like.', q: 'No license is needed to enter a Super Hunt drawing…' },
    ],
    after: [
      { t: 'Winners who don’t buy the tag in time lose it to the second drawing.', q: 'Controlled deer, elk, pronghorn, or fall bear hunt tags not purchased by this deadline…' },
      { t: 'Then leftovers are first come, first served.', q: 'Any tags not drawn in the second drawing…' },
      { t: 'Returned general tags are sold on set days.', q: 'General season tags are returned throughout the year…' },
    ],
  },
  conflicts: [
    { t: 'The one-year wait: the booklet closes only other limited antlered hunts for that species. The state rule closes every controlled hunt for it. Ask IDFG before you count on the shorter wait.', q: ['Antlered-only deer and antlered-only elk: Any person…', 'Any person whose name was drawn on a controlled hunt for antlered-only deer…'] },
    { t: 'Small hunts: the Big Game booklet says 19 tags or fewer. The older moose, sheep and goat booklet says 10 or fewer.', q: ['In controlled hunts with 19 or fewer tags, no more than one nonresident tag…', 'In controlled hunts with 10 or fewer tags, not more than one nonresident tag…'] },
  ],
};
