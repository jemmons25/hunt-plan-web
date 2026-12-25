// The hunt fields added with the corrected state files, from the synced data to the pages: how a permit is had when it isn't
// drawn, whose deadline a page shows, what is counted in a hunt's cost, the notices between two years of one hunt number, and
// that no working note of ours reaches a public file. Made-up hunts first; the tests on built data skip without a build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deadlineTile, huntDraws, nextOf, rank, spellMonths } from '../public/js/hunt-deadline.js';
import { closedTo, groupWords, huntNotes, obtainWay, seasonEnd, seasonRows, stillOpen } from '../public/js/hunt-terms.js';
import { FILTER_TESTS, deadlinesFor, fromAppHunt, fromWesternRow, laterWords, nextDeadline } from '../public/js/finder-core.js';
import { oregonRanges } from '../public/js/calendar-core.js';
import { seasonRanges } from '../public/js/compare-core.js';
import { costForHunt, sameAnimal, sourceTitle } from '../public/js/costs.js';
import { huntFinderRow } from '../src/western-emit.mjs';
import { huntSeasons, lastDay, linkYears } from '../src/hunt-season.mjs';
import { birdHuntLacks } from '../src/costs-data.mjs';
import { TAGS_IN_WORDS, cleanTitle, dropDecisions, splitDrawResults } from '../src/western-fields.mjs';
import { earlierNote, renderHuntPage, seasonParts } from '../src/western-hunt-render.mjs';
import { publicDetails } from '../src/data.mjs';
import { publicDetails as apiDetails } from '../functions/_lib/public-fields.js';

const TODAY = '2026-12-25';
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const skip = existsSync(`${DIST}_data/w/alaska/pub/index.json`) ? false : 'no build with the western states';
const J = (f) => JSON.parse(readFileSync(DIST + f, 'utf8'));
const draw = (draw_order, date, o = {}) => ({ draw_id: `X-${draw_order}-2027`, name: 'Drawing', kind: 'draw', draw_order, season_year: 2027, residency: 'both', apply_close: { date }, ...o });
const row = (o = {}, draws = new Map()) => huntFinderRow({ code: 'x1', hunt_id: 'X1', name: 'X', species: 'elk', year: 2026, units: ['1'], kind: 'draw', season_type: 'controlled', closed_to_nonresidents: false, season_dates: [{ open: '2026-10-01', close: '2026-10-09' }], draws: [], lines: [{}], ...o }, draws, { st: 'MT', slug: 'montana' });
const F = (r, index = {}) => fromWesternRow(r, index, { slug: 'montana' });

/* ------------------------------------------------ not by a drawing, and who it is open to -- */

test('“offered” has its own words, and is no drawing', () => {
  assert.match(obtainWay({ how: 'offered' }).words, /Offered to hunters who drew another tag/);
  const r = row({ lines: [{ obtain: { how: 'offered', text: 'q' } }], draws: [{ draw_id: 'X-1-2027' }] });
  assert.equal(r.kind, 'offered after a draw');
  assert.deepEqual(r.draws, []);
});

test('a permit nonresidents get from an operator keeps the residents’ drawing and deadline', () => {
  const r = row({ lines: [{ obtain: { how: 'cwmu', applies_to: 'nonresidents', text: 'q' } }], draws: [{ draw_id: 'X-1-2027' }] });
  assert.equal(r.kind, 'draw');
  assert.equal(r.nd, 'NR');
  const f = F(r, { deadlines: { 'X-1-2027': { name: 'Drawing', kind: 'draw', draw_order: 1, residency: 'both', close: '2027-04-01' } } });
  assert.equal(nextDeadline(f, 'resident', TODAY).close, '2027-04-01');
  assert.equal(nextDeadline(f, 'nonresident', TODAY), null);
});

test('a hunt closed to residents is left out of resident searches', () => {
  assert.equal(closedTo({ lines: [{ closed_to_residents: true }] }).R, true);
  const f = F(row({ closed_to_residents: true, lines: [{ closed_to_residents: true }] }));
  const pass = (key, v, ctx) => FILTER_TESTS.find(([k]) => k === key)[2](f, v, {}, ctx);
  assert.equal(f.open.R, false);
  assert.equal(pass('res', 'resident'), false);
  assert.equal(pass('home', 'yes', { res: () => 'resident' }), false);
  assert.equal(pass('home', 'yes', { res: () => 'nonresident' }), true);
});

/* ------------------------------------------------ deadlines -- */

test('a draw’s order decides: main, then second; never landowner, points, raffle, leftover or sale', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((o) => rank(draw(o, null, { kind: { 5: 'over the counter', 8: 'points only', 9: 'raffle' }[o] || 'draw' }))), [0, 3, 1, 3, null, 2, 2, null, 2]);
  const flat = (o, close) => ({ draw_order: o, kind: 'draw', name: 'D', close });
  assert.equal(nextOf([flat(6, '2027-01-02'), flat(9, '2027-01-03'), flat(4, '2027-01-04'), flat(2, '2027-08-15'), flat(1, '2027-06-05')], TODAY).close, '2027-06-05');
  assert.equal(nextOf([flat(6, '2027-01-02'), flat(2, '2027-08-15'), flat(1, '2026-06-05')], TODAY).close, '2027-08-15');
  assert.equal(nextOf([flat(6, '2027-01-02'), flat(4, '2027-01-04')], TODAY), null);
});

test('a second drawing never takes the main one’s place on the page', () => {
  const t = deadlineTile([draw(1, '2026-06-05', { draw_id: 'ID-MAIN-2026', season_year: 2026 }), draw(2, '2026-08-15', { draw_id: 'ID-SECOND-2026', season_year: 2026 })], TODAY, { kind: 'draw', year: 2026 });
  assert.match(t.value, /^Jun 5, 2026/);
  assert.equal(t.label, 'Last printed deadline');
});

test('a date printed for one hunt wins over its drawing’s, on the page and in the lists', () => {
  const byId = new Map([['X-1-2027', draw(1, '2027-06-01')]]);
  const [d] = huntDraws([{ draw_id: 'X-1-2027', apply_close: { date: '2027-05-01' } }], byId);
  assert.equal(d.apply_close.date, '2027-05-01');
  assert.equal(byId.get('X-1-2027').apply_close.date, '2027-06-01');
  const r = row({ draws: [{ draw_id: 'X-1-2027', apply_close: { date: '2027-05-01' } }] }, byId);
  assert.equal(nextDeadline(F(r, { deadlines: { 'X-1-2027': { kind: 'draw', draw_order: 1, close: '2027-06-01' } } }), '', TODAY).close, '2027-05-01');
});

test('a deadline for a later season says which hunts it is for', () => {
  assert.match(deadlineTile([draw(1, '2027-02-01')], TODAY, { kind: 'draw', year: 2026 }).sub, /For 2027 hunts/);
  assert.doesNotMatch(deadlineTile([draw(1, '2027-02-01')], TODAY, { kind: 'draw', year: 2027 }).sub, /For 2027 hunts/);
  assert.equal(laterWords({ seasonYear: 2027 }, { year: 2026 }), 'for 2027 hunts');
  assert.equal(laterWords({ seasonYear: 2026 }, { year: 2026 }), '');
});

/* ------------------------------------------------ costs -- */

test('a black bear hunt never takes the brown bear tag', () => {
  assert.equal(sameAnimal('black bear', 'brown bear'), false);
  assert.equal(sameAnimal('black bear', 'black bear'), true);
  assert.equal(sameAnimal('bighorn sheep', 'sheep'), true);
  assert.equal(sameAnimal('mule deer', 'white-tailed deer'), false);
});

test('a tag price taken with the application is part of “to apply” in a drawing', () => {
  const L = (id, item, amount) => ({ cost_id: id, item, name: id, amount, residency: 'both', once_per_year: false, optional: false });
  const costs = [L('license', 'license', 10), L('tag', 'tag', 100)];
  const fees = { items: [{ cost_ids: ['license'], charged: 'with application' }, { cost_ids: ['tag'], charged: 'with application' }] };
  const at = (tagCharged, kind) => costForHunt({ costs, fees: { items: [fees.items[0], { ...fees.items[1], charged: tagCharged }] }, sets: [{ species: 'elk', R: { draws: [], kind, ids: ['license', 'tag'], tag: true } }], hunts: { x: [0, 'b'] } }, 'x', { residency: 'R' });
  assert.equal(at('with application', 'draw').applyCost, 110);
  assert.equal(at('only if drawn', 'draw').applyCost, 10);
});

test('a bird hunt with no tag of its own is whole only with its license and the stamps the state sells for it', () => {
  const lic = { cost_id: 'l', item: 'license', name: 'Small game license', amount: 10, residency: 'both' };
  const stamp = { cost_id: 's', item: 'license', name: 'Upland game bird stamp', amount: 5, residency: 'both' };
  assert.equal(birdHuntLacks([lic], [lic], 'pheasant', 'R'), '');
  assert.equal(birdHuntLacks([lic], [lic, stamp], 'pheasant', 'R'), 'stamp');
  assert.equal(birdHuntLacks([stamp], [lic, stamp], 'pheasant', 'R'), 'license');
  assert.equal(birdHuntLacks([lic], [lic], 'duck', 'R'), 'stamp'); // no federal duck stamp
  assert.equal(birdHuntLacks([lic], [lic], 'elk', 'R'), null);
});

test('a fee’s source has a title a hunter can read, never a file name', () => {
  assert.equal(sourceTitle('', 'fwp_license_fees_2026.html'), 'Agency web page');
  assert.equal(sourceTitle('nm_fees.pdf', 'nm_fees.pdf'), 'Agency booklet or rule (PDF)');
  assert.equal(sourceTitle('Resident License Fees', 'x.html'), 'Resident License Fees');
});

test('built prices: Alaska black bear, Idaho moose, Wyoming pheasant, Montana youth', { skip }, () => {
  const cost = (slug, code, res, o = {}) => costForHunt(J(`data/w/${slug}/costs.json`), code, { residency: res, ...o });
  assert.equal(cost('alaska', 'ak-2026-gen-001', 'R').total, 45); // $45 license, no black bear tag for residents
  assert.equal(cost('alaska', 'dl455', 'R').total, 50); // and $5 to apply
  assert.equal(cost('idaho', '3001', 'R').applyCost, 237.25);
  const wy = cost('wyoming', '001-pheasant', 'R');
  assert.equal(wy.total, 37.5); // $21.50 stamp, $16 license
  assert.ok(wy.extras.some((x) => /Pheasant Special Management Permit/.test(x.name) && x.words));
  assert.equal(cost('wyoming', '008-a', 'R').total, 53); // the permit is needed on Springer
  assert.match(readFileSync(new URL('../public/js/costs.js', import.meta.url), 'utf8'), /sponsor/i);
});

/* ------------------------------------------------ two years of one number, and what a page says of an old hunt -- */

const meta = { slug: 'alaska', name: 'Alaska', agencyShort: 'ADF&G' };
const old = (o) => ({ code: 'a', year: 2026, current: false, season_dates: [{ open: '2026-10-01', close: '2026-10-09' }], lines: [{}], features: {}, ...o });
test('“new hunt numbers” is said only where the agency made new ones', () => {
  assert.doesNotMatch(earlierNote(meta, old({ over: true }), TODAY), /new hunt numbers/);
  assert.doesNotMatch(earlierNote(meta, old({ cancelled: { text: 'Cancelled' } }), TODAY), /new hunt numbers/);
  const reused = earlierNote(meta, old({ nextYear: { code: 'a-y2027', year: 2027 } }), TODAY);
  assert.doesNotMatch(reused, /new hunt numbers/);
  assert.match(reused, /same hunt number again.*\/alaska\/hunts\/a-y2027\//);
  assert.match(earlierNote(meta, old({ features: { plan_for_note: 'old hunt code' } }), TODAY), /new hunt numbers/);
});

test('an older season still open is found from its printed lines alone, or from its own page', () => {
  const entry = { year: 2026, lines: [{ season_dates: [{ open: '2026-09-01', close: '2027-05-31' }] }] };
  assert.equal(seasonEnd(entry), '2027-05-31');
  assert.deepEqual(stillOpen({ year: 2027, otherYears: [entry] }, TODAY), { year: 2026, end: '2027-05-31', code: null });
  assert.equal(stillOpen({ year: 2027, otherYears: [entry] }, '2027-06-01'), null);
  const [a, b] = linkYears([old({ same_hunt_next_year: 'B', season_dates: [{ open: '2026-10-01', close: '2027-03-01' }] }), { code: 'b', year: 2027, lines: [{}] }], (k) => k.toLowerCase());
  assert.deepEqual(a.nextYear, { code: 'b', year: 2027 });
  assert.equal(stillOpen({ ...b, otherYears: [] }, TODAY).code, 'a');
});

const built = (slug, code) => {
  const b = `_data/w/${slug}/pub/`;
  const h = J(`${b}${J(`${b}index.json`).codes[code]}.json`).hunts[code];
  return { h, html: renderHuntPage({ site: J('_data/w/site.json'), meta: J(`${b}page.json`), hunt: h, draws: J(`${b}draws.json`).records, costs: J(`data/w/${slug}/costs.json`), today: TODAY }).html };
};
test('built pages: the notice, the “Other years” anchor, a cancelled hunt, Wyoming’s next deadline', { skip }, () => {
  const db = built('alaska', 'db468').html;
  assert.match(db, /The 2026 season under the same number isn’t over yet: it runs to May 31, 2027\. <a href="#other-years">/);
  assert.match(db, /id="other-years"/);
  assert.match(built('alaska', 'ym412').html, /This hunt is cancelled/);
  const elk = J('_data/w/wyoming/pub/index.json').codes;
  const code = Object.keys(elk).find((c) => { const { h } = built('wyoming', c); return h.species === 'elk' && h.kind === 'draw'; });
  assert.match(built('wyoming', code).html, /Feb 1, 2027/);
});

test('built Idaho pages: Aug 15 is never the main deadline', { skip }, () => {
  for (const code of ['1001', '2281']) assert.doesNotMatch(readFileSync(`${DIST}idaho/hunts/${code}/index.html`, 'utf8').match(/<section class="glance[\s\S]*?<\/section>/)[0], /Aug 15/);
});

/* ------------------------------------------------ seasons: one set of rules -- */

test('the lists’ season code and the pages’ read one hunt alike', () => {
  const h = { season_dates: [{ open: '2026-09-01', close: '2026-11-30' }], season_windows: [{ start: '2026-09-01', end: '2026-09-10' }, { start: '2026-11-20', end: '2026-11-30' }], lines: [] };
  assert.deepEqual(huntSeasons(h), seasonRows(h).map((r) => ({ open: r.open, close: r.close })));
  assert.equal(huntSeasons(h).length, 2);
  assert.equal(lastDay(h), seasonEnd(h));
});

test('built data: the two readers agree on every hunt’s last day', { skip }, () => {
  for (const slug of ['alaska', 'montana', 'new-mexico', 'utah']) {
    for (const f of readdirSync(`${DIST}_data/w/${slug}/pub`).filter((x) => /^\d+\.json$/.test(x))) {
      for (const h of Object.values(J(`_data/w/${slug}/pub/${f}`).hunts)) {
        const rows = seasonRows(h).filter((r) => r.open || r.close);
        if (rows.length === seasonRows(h).length && rows.length && !h.cancelled && !(h.lines || []).some((l) => l.cancelled)) assert.equal(lastDay(h), seasonEnd(h), `${slug} ${h.code}`);
      }
    }
  }
});

test('Oregon’s four weekends are all read, by the list, the calendar and compare', () => {
  const text = 'Nov. 6-7, 13-14, 20-21, 27-28';
  assert.equal(spellMonths(text), 'Nov. 6 - Nov. 7, Nov. 13 - Nov. 14, Nov. 20 - Nov. 21, Nov. 27 - Nov. 28');
  assert.equal(spellMonths('Aug. 1 - Sept. 15'), 'Aug. 1 - Sept. 15');
  assert.equal(oregonRanges(text, 2027).length, 4);
  const f = fromAppHunt({ id: 'o', huntCode: '620T2', year: 2027, species: 'Antlerless Deer', details: { seasonDatesText: text } }, { slug: 'oregon', name: 'Oregon' });
  assert.equal(f.ranges.length, 4);
  assert.equal(seasonRanges(f).length, 4);
});

/* ------------------------------------------------ what passes through, and what must not -- */

test('Oregon and Idaho fields reach the page and the public API alike', () => {
  const d = { season_windows: [{ start: '2027-11-06', end: '2027-11-07' }], seasonWindows: [{ start: 'a', end: 'b' }], agencyWeapon: 'Any', huntYear: 2027, huntYearNote: 'n', zoneTagLimits2027: { resident: 1 }, closedToNonresidentsNote: 'c' };
  for (const k of Object.keys(d)) assert.ok(k in publicDetails(d) && k in apiDetails(d), k);
});

test('tag words that are a count pass; other quota text doesn’t', () => {
  for (const t of ['Unlimited', 'UNL', 'up to 25', 'Up to 1,000']) assert.ok(TAGS_IN_WORDS.test(t), t);
  for (const t of ['12 lions, 3 females', '25 applicants', '']) assert.ok(!TAGS_IN_WORDS.test(t), t);
});

test('notes from the agency’s list are told apart by subject', () => {
  const n = huntNotes({ lines: [{ weapon_note: 'Archery only west of the road.' }] });
  assert.ok(n.some((x) => /west of the road/.test(x.text) && x.about));
});

test('our own decision marks never reach a reader', () => {
  assert.equal(dropDecisions('Fee stays, as Joe decided (J-13).'), 'Fee stays.');
  assert.equal(cleanTitle('Resident License Fees (FWP web page), read live 2026-12-24 for decision J-13 (prices from the agency fee page)'), 'Resident License Fees (FWP web page), read 2026-12-24');
});

test('public planner files hold no build note or question for the owner', { skip }, () => {
  for (const slug of readdirSync(`${DIST}data/w`).filter((s) => existsSync(`${DIST}data/w/${s}/planner/meta.json`))) {
    const t = readFileSync(`${DIST}data/w/${slug}/planner/meta.json`, 'utf8');
    assert.doesNotMatch(t, /Joe (?:J-|decide|to )|Joe:|decision J-\d|<agency name>/, slug);
    const gaps = JSON.stringify((JSON.parse(t).planner || {}).gaps || []);
    assert.doesNotMatch(gaps, /hunt_features|\.json\b|\.py\b/, slug);
  }
});

/* ------------------------------------------------ found by the second recheck -- */

test('a hunt kept for one group says so, and not "residents and nonresidents" alone', () => {
  assert.match(groupWords({ draws: [{ application_type: 'Deer - Disabled Hunters' }] }), /disability designation/);
  assert.match(groupWords({ draws: [{ application_type: 'Deer Hunters - 65 and Over' }] }), /65 or older/);
  assert.match(groupWords({ draws: [{ application_type: 'Elk - Master Hunters' }] }), /Master Hunters/);
  assert.match(groupWords({ name: 'Unit 41: Any Legal - Mobility Impaired Only' }), /mobility-impaired/);
  assert.match(groupWords({ name: 'McGregor Range: Any Legal – Military Only' }), /military/);
  assert.equal(groupWords({ description: 'Only youth ages 12-15 and hunters with a PTHFV.Resident hunters 75 years old may also.' }), 'Only youth ages 12-15 and hunters with a Permit to Hunt From a Vehicle (PTHFV)');
  // One corner of a zone kept for a group doesn't limit the hunt, and a plain hunt has no group.
  assert.equal(groupWords({ name: 'AO', area_text: 'zones A, B, hunt G10 (military personnel only)' }), null);
  assert.equal(groupWords({ area_text: '638 (except Master Hunters Only in Elk Area 6064)' }), null);
  assert.equal(groupWords({ name: 'Elk', draws: [{ application_type: 'Bull Elk' }] }), null);
});

test('overlapping dates say which place, animal or hunter each is for', () => {
  const w = (start, end, note) => ({ start, end, note });
  const ak = { season_dates: [{ open: '2027-08-01', close: '2028-06-15' }], season_windows: [w('2027-08-01', '2028-06-15', 'Unit 22B'), w('2027-08-01', '2027-10-31', 'Unit 22C'), w('2028-04-01', '2028-06-15', 'Unit 22C')] };
  assert.deepEqual(seasonParts(ak).map((t) => t.slice(0, 9)), ['Unit 22B:', 'Unit 22C:', 'Unit 22C:']);
  const co = { season_dates: [{ open: '2026-10-01', close: '2026-10-23' }, { open: '2026-10-10', close: '2026-10-18' }] };
  assert.match(seasonParts(co).at(-1), /overlap: check the agency/);
  assert.equal(seasonParts({ season_dates: [{ open: '2026-10-01', close: '2026-10-05' }, { open: '2026-11-01', close: '2026-11-05' }] }).length, 2);
});

test('draw notes that quote applicant figures are not in the free draw records', () => {
  const notes = ['WGFD’s report prints third choice applicants on two lines (001-1: 9).', 'One line has 9 first choice applicants.', 'Points count only for your first choice.'];
  assert.deepEqual(splitDrawResults([{ draw_id: 'd', notes }]).draws[0].notes, [notes[2]]);
});
