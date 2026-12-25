// "How the Draw Works" content: Colorado (2026 and 2027 draws).
import * as r from '../../engine/draw-rules/colorado.js';
const h = r.split(40, { hybrid: true });
export default {
  short: [
    ['Points', 'One a year for each species when you miss your first choice. The most points go first.', 'Preference points help hunters to be successful…'],
    ['Who gets the tags', 'The most points. The hardest hunts give up to 20% at random. Moose, sheep and goat are random with an edge for points.', 'Priority goes to those with the most points…'],
    ['Choices', 'Up to four. Only the first uses or earns points.', 'You may submit one application for each species, per draw, per year…'],
    ['Nonresidents', 'Can apply. Up to 20% or 25% of a deer, elk, pronghorn or bear hunt.', 'For hunt codes that required fewer than six points…'],
  ],
  draws: [
    {
      title: 'Deer, elk, pronghorn and bear',
      who: 'The primary draw, first choice',
      steps: [
        { t: 'Landowners, then youth', d: 'Their applications are drawn before the public’s.', q: 'Applications using landowner preference and youth preference…' },
        { t: 'Most points first', d: 'A group stands in line with its lowest member’s points.', q: ['Priority goes to those with the most points…', 'Group application priority is based on…'] },
        { t: 'On the hardest hunts, a random part', split: [{ pct: 80, t: 'By points', d: 'At least 80%.' }, { pct: 20, t: 'Hybrid draw', d: 'Up to 20% at random. One hunter, five points or more.' }], q: ['Hunt codes that require 10 or more resident preference points…', 'Qualified resident and nonresident hunters…'] },
        { t: 'Second, third and fourth choices', d: 'They don’t use or earn points.', q: 'Second-, third-, fourth-choice, over-the-counter…' },
        { t: 'The secondary draw', d: 'Anyone can apply for what is left. Youth go first.', q: ['It is open to everyone, whether you applied…', 'This draw does not use preference points…'] },
        { t: 'The leftover list', d: 'First come, first served in August.', q: 'Any licenses remaining after the secondary draw…' },
      ],
      note: 'CPW doesn’t say in plain words how a tie at one point level is broken.',
    },
    {
      title: 'Moose, Rocky Mountain bighorn sheep and mountain goat',
      who: 'A weighted draw',
      steps: [
        { t: 'Save up to three points', d: 'After that, each miss adds a weighted point.', q: 'Hunters can only accumulate up to three points…' },
        { t: 'You get a random number', d: 'It is divided by your weighted points plus one.', q: 'Weighted preference is calculated by converting your application number…' },
        { t: 'The lowest numbers win', split: [{ pct: 100, t: 'Weighted random', d: 'Weighted points make your number smaller. It is still chance.' }], q: 'Final application numbers are sorted from lowest number…' },
      ],
    },
    {
      title: 'Desert bighorn sheep',
      who: 'No points',
      steps: [{ t: 'One random drawing', split: [{ pct: 100, t: 'At random', d: 'Everyone has the same chance.' }], q: 'Note: Preference points do not apply to desert bighorn sheep…' }],
    },
  ],
  examples: [
    { title: 'Example: Hal has 12 points, Ivy has 3', text: `As a group they stand in line with ${r.partyPoints([12, 3]).points}. Colorado uses the lowest, not the average.`, q: 'Group application priority is based on…' },
    { title: 'Example: a hybrid hunt with 40 licenses', text: `At most ${h.hybridMax} go in the random hybrid draw. The other ${h.pointTagsMin} go by points.`, q: 'Hunt codes that require 10 or more resident preference points…' },
    { title: 'Example: Jo has 3 preference and 4 weighted points for moose', text: `Say Jo’s random number is 600,000. Divide by 4 + 1. Jo’s final number is ${r.weightedNumber(600000, 4).toLocaleString('en-US')}.`, q: 'Weighted preference is calculated by converting your application number…' },
  ],
  myths: [
    { no: 'Colorado averages a group’s points.', yes: 'It uses the lowest member’s points.', q: 'Group application priority is based on…' },
    { no: 'Every hunt has a 20% random part.', yes: 'Only the ones on CPW’s hybrid list, and 20% is the most, not a promise.', q: 'be aware that hunt codes with an asterisk…' },
    { no: 'My second choice will cost my points.', yes: 'Only the first choice does.', q: 'Second-, third-, fourth-choice, over-the-counter…' },
    { no: 'I need three points to draw a moose.', yes: 'Not in 2026 or 2027. CPW’s rule only says three points start the edge.', q: 'Applicants with at least three (3) preference points…' },
  ],
  topics: {
    party: [
      { t: 'Deer, elk, pronghorn and bear: any number of people. Sheep and goat: two, both residents or both nonresidents. Moose, desert bighorn and the hybrid draw: no groups.', q: ['Elk, Deer, Pronghorn, Bear and Turkey: any number…', 'A group of hunters can apply together…'] },
      { t: 'If there aren’t enough licenses for everyone, the group doesn’t draw.', q: 'Group applications will receive preference at the level…' },
      { t: 'If you draw, everyone’s points go to zero.', q: 'If the group is successful for their first choice…' },
      { t: 'Nonresidents in a group count against the nonresident share. If it is gone, the whole group is out.', q: 'In a group of applications made up of both residents…' },
    ],
    earn: [
      { t: 'Miss your first choice, or put the point code first.', q: ['One preference point is awarded per species…', 'You can gain a preference point as a first choice…'] },
      { t: 'You need a qualifying license first.', q: 'All applicants must first purchase…' },
    ],
    lose: [
      { t: 'Drawing your first choice, by points or in the hybrid draw, uses them all.', q: ['If you are issued a first-choice license…', 'Hunters who successfully draw a license in the hybrid draw…'] },
      { t: 'If you don’t pay in time, you lose the license and the points.', q: 'All preference points used to draw that license will not be eligible…' },
    ],
    wait: [
      { t: 'Rocky Mountain ram or mountain goat: wait five years after you take one.', q: ['If you harvest a Rocky Mountain bighorn ram…', 'If you harvest a mountain goat…'] },
      { t: 'Bull moose and desert bighorn: one in a lifetime.', q: ['The lifetime bag limit for antlered moose is one…', 'If you harvest a desert bighorn sheep…'] },
    ],
    nr: [
      { t: 'Up to 20% of a hunt that takes residents six points or more. Up to 25% of the others.', q: ['For elk, deer, pronghorn or bear (previously only elk or deer) hunt codes…', 'For hunt codes that required fewer than six points…'] },
      { t: 'Moose, sheep and goat: up to 10%.', q: 'Nonresident hunters shall receive no more than 10%…' },
      { t: 'The share is a ceiling. A small hunt may have none left.', q: 'Units with low numbers of available licenses…' },
      { t: 'The limits don’t apply in the secondary draw or to leftovers.', q: ['Nonresident allocations do not apply to the secondary draw.', 'Nonresident allocations do not apply to leftover licenses.'] },
      { t: 'How a part of a license is rounded for deer, elk, pronghorn and bear isn’t in CPW’s text.', gap: true },
    ],
    guide: [{ t: 'CPW’s brochures and rules have no line that says a nonresident must hire a guide.', gap: true }],
    shares: [
      { t: 'Youth 12 to 17: at least 15% of doe and cow licenses. They must apply alone.', q: ['A minimum of 15 percent of limited licenses…', 'Youth lose all youth preference…'] },
      { t: 'Landowners: 10% or 15% of a hunt, plus 10% for private land only.', q: ['GMUs West of I-25: 10 percent…', 'GMUs East of I-25: 15 percent…'] },
      { t: 'CPW lists no outfitter share.', gap: true },
    ],
    after: [
      { t: 'Right after the draw there is a short time to give a license back and keep both your money and points.', q: 'All licenses surrendered during the surrender period…' },
      { t: 'A returned license that took five points or more is first offered to the next people in line.', q: 'Until January 1, 2028, any license that required five (5) or more…' },
      { t: 'The rest go on the leftover list. Those use no points.', q: ['Any licenses remaining after the secondary draw…', 'No preference points are required for purchasing a returned license…'] },
    ],
  },
  next: { t: 'Colorado changes its draw in 2028. This page is the rule for 2026 and 2027.', q: 'Until January 1, 2028, applications receiving preference points…' },
  conflicts: [
    { t: 'When unused points run out: the brochure says after 10 years without applying or without buying a license. The rule says both must be true.', q: ['If an applicant fails to apply for a species or has not purchased…', 'If an applicant both fails to apply…'] },
    { t: 'Which hunts are hybrid: a CPW web page uses last year’s points. The brochure and the rule use a three-year average.', q: ['Hunt codes must have taken 10 or more resident preference points…', 'Hunt codes that require 10 or more resident preference points…'] },
  ],
};
