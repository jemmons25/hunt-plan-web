// Youth beside adult prices, and the programs like Oregon's in each state, for /youth/ (src/program-pages.mjs).
//
// Prices: every amount is read by its cost id from the same agency fee lists the hunt pages use (src/costs-data.mjs), so
// a yearly update changes both. A side with no youth id has no youth price in the agency's list, and the table says so.
// Programs: every line names a record in data/programs/<slug>.json, which holds the agency's own words and page.
// tests/youth.test.mjs checks that every id and every record named here exists.
import { esc } from './layout.mjs';
import { costsDoc, loadFees } from './costs-data.mjs';
import { huntSlug } from './hunt-common.mjs';

/** [slug, name, [[what, { R: [adult id, youth id], NR: [adult id, youth id] }]], note]. A null youth id: no youth price printed. */
export const PRICES = [
  ['alaska', 'Alaska', [['Hunting license', { R: ['AK-R-HUNTING-LICENSE', 'none needed'], NR: ['AK-NR-HUNTING-LICENSE', null] }]], 'Alaska residents 17 and younger need no hunting license.'],
  ['arizona', 'Arizona', [
    ['License', { R: ['AZ-LIC-HUNT-R', 'AZ-LIC-YOUTH-COMBO-R'], NR: ['AZ-LIC-COMBO-NR', 'AZ-LIC-YOUTH-COMBO-NR'] }],
    ['Deer tag', { R: ['AZ-TAG-DEER-R', 'AZ-TAG-DEER-YOUTH-R'], NR: ['AZ-TAG-DEER-NR', 'AZ-TAG-DEER-YOUTH-NR'] }],
    ['Elk tag', { R: ['AZ-TAG-ELK-R', 'AZ-TAG-ELK-YOUTH-R'], NR: ['AZ-TAG-ELK-NR', 'AZ-TAG-ELK-YOUTH-NR'] }],
  ], 'The youth tag prices are for youth-only hunts. The youth license covers fishing too.'],
  ['california', 'California', [['License', { R: ['CA-2026-LICENSE-RES', 'CA-2026-LICENSE-JUNIOR'], NR: ['CA-2026-LICENSE-NR', 'CA-2026-LICENSE-JUNIOR'] }]], 'For hunters under 16. Junior hunters pay the regular price for tags.'],
  ['colorado', 'Colorado', [
    ['Small game license', { R: ['CO-QUAL-SMALLGAME-R', 'CO-QUAL-SMALLGAME-YOUTH-R'], NR: ['CO-QUAL-SMALLGAME-NR', 'CO-QUAL-SMALLGAME-YOUTH-NR'] }],
    ['Deer license', { R: ['CO-TAG-DEER-R', 'CO-TAG-DEER-YOUTH-R'], NR: ['CO-TAG-DEER-NR', 'CO-TAG-DEER-YOUTH-NR'] }],
    ['Elk license', { R: ['CO-TAG-ELK-R', 'CO-TAG-ELK-YOUTH-R'], NR: ['CO-TAG-ELK-NR', 'CO-TAG-ELK-YOUTH-NR'] }],
  ], 'A small game license is one of the licenses that lets you apply for big game.'],
  ['idaho', 'Idaho', [
    ['License', { R: ['ID-R-hunting-without-price-lock', 'ID-R-junior-hunting-10-17-yrs-without-price-lock'], NR: ['ID-NR-hunting-includes-three-day-fishing', 'ID-NR-junior-mentored-hunting'] }],
    ['Deer tag', { R: ['ID-R-deer-without-price-lock', 'ID-R-junior-deer-without-price-lock'], NR: ['ID-NR-deer', 'ID-NR-junior-deer'] }],
    ['Elk tag', { R: ['ID-R-elk-without-price-lock', 'ID-R-junior-elk-without-price-lock'], NR: ['ID-NR-elk', 'ID-NR-junior-elk'] }],
  ], 'Ages 10 to 17. The nonresident price is for Junior Mentored tags: the youth must hunt with a licensed adult who holds a tag for the same animal. Resident prices are without Price Lock.'],
  ['montana', 'Montana', [
    ['Deer license', { R: ['MT-COST-009', 'MT-YOUTH-R-DEER'], NR: [null, null] }],
    ['Elk license', { R: ['MT-COST-010', 'MT-YOUTH-R-ELK'], NR: [null, null] }],
    ['Deer combination', { R: [null, null], NR: ['MT-COST-020', 'MT-YOUTH-NR-DEER-COMBO'] }],
  ], 'The nonresident youth price is only for a youth with a family sponsor.'],
  ['nevada', 'Nevada', [['License', { R: ['NV-LIC-HUNT-R', 'NV-LIC-YOUTH-R'], NR: ['NV-LIC-COMBO-NR', 'NV-LIC-YOUTH-NR'] }]], 'Ages 12 to 17. The youth license covers fishing too. No youth tag price is printed.'],
  ['new-mexico', 'New Mexico', [
    ['License', { R: ['NM-R-otc-game-hunting-license', 'NM-R-otc-junior-game-hunting-license'], NR: ['NM-NR-otc-game-hunting-license', 'NM-NR-otc-junior-game-hunting-license'] }],
    ['Deer license', { R: ['NM-R-draw-deer-license-standard-s', 'NM-R-draw-deer-license-junior-senior'], NR: ['NM-NR-draw-deer-license-standard-s', null] }],
    ['Bull elk license', { R: ['NM-R-draw-standard-elk-license-mb-mature-bull', 'NM-R-draw-junior-senior-elk-license-mb'], NR: ['NM-NR-draw-standard-elk-license-mb-mature-bull', null] }],
  ], 'The lower deer and elk prices are for residents.'],
  ['oregon', 'Oregon', [
    ['License', { R: ['OR-2027-HUNTING-LICENSE-RES', 'OR-2027-YOUTH-COMBINATION'], NR: ['OR-2027-HUNTING-LICENSE-NR', 'OR-2027-YOUTH-COMBINATION'] }],
    ['Deer tag', { R: ['OR-2027-DEER-TAG-RES', null], NR: ['OR-2027-DEER-TAG-NR', null] }],
    ['Elk tag', { R: ['OR-2027-ELK-TAG-RES', null], NR: ['OR-2027-ELK-TAG-NR', null] }],
  ], 'The youth license covers fishing and shellfish too. Youth pay the regular price for deer and elk tags. Residents can also buy a Youth Sports Pac.'],
  ['utah', 'Utah', [
    ['License', { R: ['UT-LIC-HUNT-18-64-R', 'UT-LIC-HUNT-14-17-R'], NR: ['UT-LIC-HUNT-18-64-NR', 'UT-LIC-HUNT-14-17-NR'] }],
    ['General deer permit', { R: ['DEER-GENERAL-R', 'DEER-YOUTH-GENERAL-R'], NR: ['DEER-GENERAL-NR', 'DEER-YOUTH-GENERAL-NR'] }],
    ['General bull elk permit', { R: ['ELK-GENERAL-BULL-R', 'ELK-YOUTH-GENERAL-R'], NR: ['ELK-GENERAL-BULL-NR', 'ELK-YOUTH-GENERAL-NR'] }],
  ], 'The youth license price shown is for ages 14 to 17.'],
  ['washington', 'Washington', [
    ['Deer license', { R: ['WA-2026-DEER-LICENSE-RES', 'WA-2026-DEER-LICENSE-YOUTH'], NR: ['WA-2026-DEER-LICENSE-NR', 'WA-2026-DEER-LICENSE-YOUTH'] }],
    ['Elk license', { R: ['WA-2026-ELK-LICENSE-RES', 'WA-2026-ELK-LICENSE-YOUTH'], NR: ['WA-2026-ELK-LICENSE-NR', 'WA-2026-ELK-LICENSE-YOUTH'] }],
  ], 'For hunters under 16. Residents and nonresidents pay the same youth price.'],
  ['wyoming', 'Wyoming', [
    ['Deer license', { R: ['WY-COST-003', 'WY-YOUTH-R-DEER'], NR: ['WY-COST-016', 'WY-YOUTH-NR-DEER'] }],
    ['Elk license', { R: ['WY-COST-001', 'WY-YOUTH-R-ELK'], NR: ['WY-COST-013', 'WY-YOUTH-NR-ELK'] }],
  ], 'Full price licenses, regular draw.'],
];

/** The ways a state helps a young hunter that Oregon has: [id, heading, line, [[slug, record name, words]]]. */
export const LIKE_OREGON = [
  ['mentored', 'Hunt with a mentor before hunter education', 'Oregon’s version is the Mentored Youth Hunter Program.', [
    ['oregon', 'Mentored Youth Hunter Program', 'Ages 9 to 15, on the supervising adult’s tag. Free. Residents and nonresidents.'],
    ['alaska', 'Big game bag limit rule for hunters under 10 (hunting on behalf of an adult)', 'Under 10, a child can take big game only for a licensed adult who is supervising.'],
    ['colorado', 'Apprentice Hunter Certificate', 'Age 10 and up, 12 for big game. Free, twice at most.'],
    ['idaho', 'Hunting Passport (mentored hunting program)', 'Age 8 and up, 10 for big game. $1.75.'],
    ['montana', 'Apprentice Hunter Program', 'Age 10 and up, for up to two license years. $5.'],
    ['nevada', 'Apprentice hunting license', 'Age 12 and up. $15, sold only at NDOW offices.'],
    ['new-mexico', 'Mentor-Youth Hunter Program', 'Ages 8 to 17, once. Small game only at 8 and 9.'],
    ['utah', 'Utah\'s Trial Hunting Program', 'Age 12 and up, for up to three years.'],
    ['washington', 'Hunter education deferral program', 'Age 10 and up, once. $24.'],
    ['wyoming', 'Hunter Education Temporary Exception (HETE) / Hunter Mentor Program', 'One year. Age 12 and up for big game.'],
  ]],
  ['adult-tag', 'Fill or take over an adult’s tag', 'In Oregon a mentored youth fills the supervising adult’s tag.', [
    ['oregon', 'Mentored Youth Hunter Program', 'Ages 9 to 15. Not good for youth-only hunts.'],
    ['alaska', 'Youth 10-17 hunting on behalf of an adult permit holder', 'A youth with hunter education can hunt a supervising adult’s permit.'],
    ['arizona', 'Parent/grandparent/guardian big game tag transfer to a minor', 'A parent, grandparent or guardian can pass a tag to the child. $8.'],
    ['idaho', 'Tag Designation to Youth', 'A tag holder can give it to their own minor child or grandchild. Not moose, sheep, goat or grizzly.'],
    ['nevada', 'Tag transfer through a nonprofit', 'Only through an approved nonprofit.'],
    ['new-mexico', 'Draw License Donations to youth', 'Only through an approved nonprofit.'],
    ['utah', 'Utah\'s Hunter Mentoring Program', 'An adult shares a permit with up to four minors. Residents and nonresidents.'],
  ]],
  ['early-points', 'Points before the first tag', 'Oregon sells point savers from age 9 and gives registered mentored youth one more point a year.', [
    ['oregon', 'Youth point savers from age 9', 'Bought by hunt series, three years before the first tag at 12.'],
    ['oregon', 'Mentored Youth Preference Points', 'One free point for each year registered, ages 9 to 15.'],
    ['arizona', 'Hunter Education permanent bonus point', 'One lasting bonus point for the hunter education course, open from age 9.'],
    ['colorado', 'Youth preference point fee waiver', 'No point fee for youth on sheep, goat and moose.'],
    ['nevada', 'Bonus points from age 11', 'If the child turns 12 before the last season for that animal.'],
    ['utah', 'Big game minimum age', 'From age 11, if 12 by December 31.'],
    ['wyoming', 'Youth preference point-only application', 'From age 11, if 12 by December 31.'],
  ]],
  ['second-chance', 'A tag after missing the draw', 'Oregon’s version is the First Time Youth tag.', [
    ['oregon', 'Youth "First Time" Hunt Program', 'Residents 12 to 17 who applied, didn’t draw and never drew that series.'],
    ['idaho', 'Nonresident Junior Mentored general tags outside the Nonresident Draw', 'Nonresident youth skip the nonresident draw for most general deer tags and uncapped elk zones.'],
    ['new-mexico', 'Youth Encouragement Elk Hunts', 'For the first 14 days, only for resident youth who drew nothing.'],
    ['utah', 'General-season youth elk permit', 'Unlimited, sold over the counter.'],
    ['utah', 'Youth-only archery deer permits (over the counter)', 'Sold after the drawing, first come.'],
  ]],
  ['set-aside', 'Tags held back for youth in regular hunts', 'Oregon’s youth-only hunts are separate hunts with their own tags.', [
    ['colorado', 'Youth Draw Preference', 'At least 15% of many doe, antlerless and either-sex licenses.'],
    ['utah', 'Youth general-season buck deer set-aside', '20% of general-season buck deer permits.'],
    ['utah', 'Youth antlerless set-aside', '20% of antlerless deer and elk and doe pronghorn permits.'],
  ]],
];

/** The id of a program's card on its state page. */
export const cardId = (name) => `p-${huntSlug(name)}`;

const money = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
/** cost id → amount for one state; null when this build has no fee list for it. */
export function amounts(slug) {
  const list = slug === 'oregon' ? loadFees('oregon').costs : (costsDoc(slug) || {}).costs;
  return list && list.length ? new Map(list.map((c) => [c.cost_id, c.amount])) : null;
}

/** Youth beside adult prices in every state this build has fees for; '' with none. */
export function priceTable() {
  const cell = (by, id, side, who) => {
    const label = `data-label="${who}, ${side}"`;
    const [adult, youth] = id;
    if (!adult) return side === 'adult' ? `<td data-label="${who}" class="yp-none" colspan="2">Not sold this way</td>` : '';
    if (side === 'adult') return `<td ${label}>${money(by.get(adult))}</td>`;
    if (youth === 'none needed') return `<td ${label}><strong>None needed</strong></td>`;
    return youth ? `<td ${label}><strong>${money(by.get(youth))}</strong></td>` : `<td ${label} class="yp-none">No youth price</td>`;
  };
  const bodies = PRICES.map(([slug, name, rows, note]) => {
    const by = amounts(slug);
    if (!by) return '';
    return `<tbody><tr class="yp-state"><th scope="rowgroup" colspan="5"><a href="/${slug}/youth/">${esc(name)}</a> <span class="small">${esc(note)}</span></th></tr>
${rows.map(([what, x]) => `<tr><th scope="row">${esc(what)}</th>${['R', 'NR'].map((r) => ['adult', 'youth'].map((side) => cell(by, x[r], side, r === 'R' ? 'Resident' : 'Nonresident')).join('')).join('')}</tr>`).join('\n')}</tbody>`;
  }).join('\n');
  if (!bodies.trim()) return '';
  return `<section aria-labelledby="prices"><h2 class="h-sub" id="prices">What a youth pays, beside an adult</h2>
<p>From each agency’s own fee list. Application fees and required stamps are extra, except in Arizona, where the tag price already includes the application fee. Each hunt’s page has its full price.</p>
<div class="table-wrap" tabindex="0" role="region" aria-label="Youth and adult prices, table"><table class="table table-stack yp-table">
<thead><tr><th scope="col" rowspan="2">License or tag</th><th scope="colgroup" colspan="2">Resident</th><th scope="colgroup" colspan="2">Nonresident</th></tr>
<tr><th scope="col">Adult</th><th scope="col">Youth</th><th scope="col">Adult</th><th scope="col">Youth</th></tr></thead>
${bodies}</table></div></section>`;
}

/** Oregon's youth programs and the ones like them. `states` = [{ slug, name }] with a programs page. */
export function likeOregon(states) {
  const nameOf = new Map(states.map((s) => [s.slug, s.name]));
  return `<section aria-labelledby="like-oregon"><h2 class="h-sub" id="like-oregon">Oregon’s youth programs, and what other states have like them</h2>
${LIKE_OREGON.map(([id, heading, line, list]) => {
    const rows = list.filter(([slug]) => nameOf.has(slug));
    const rest = states.filter((s) => !rows.some(([slug]) => slug === s.slug)).map((s) => s.name);
    return `<h3 id="${id}">${esc(heading)}</h3><p>${esc(line)}</p>
<ul class="yp-list">${rows.map(([slug, name, words]) => `<li><strong>${esc(nameOf.get(slug))}</strong> <span>${esc(words)} <a href="/${slug}/youth/#${cardId(name)}">Details<span class="visually-hidden">: ${esc(name)}, ${esc(nameOf.get(slug))}</span></a></span></li>`).join('')}</ul>
${rest.length ? `<p class="small">Nothing like it was found on the pages HuntPlan read for ${esc(new Intl.ListFormat('en-US').format(rest))}.</p>` : ''}`;
  }).join('\n')}</section>`;
}
