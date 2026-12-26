// The optional hunt fields (more than one window, words for dates, cancelled, not drawn, legal animal), the deadline a
// hunt really belongs to, and youth prices that depend on age. Small made-up hunts; no agency figure is used here.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { closedTo, hasArcheryWindow, legalAnimal, obtainOf, seasonEnd, seasonRows, term, youthWords } from '../public/js/hunt-terms.js';
import { deadlineTile } from '../public/js/hunt-deadline.js';
import { ageBand, costForHunt, feeLines } from '../public/js/costs.js';
import { costCard, shortTotal } from '../public/js/cost-view.js';
import { isoRanges } from '../public/js/finder-core.js';
import { huntPageParts, seasonParts, seasonSummary } from '../src/western-hunt-render.mjs';
import { westernFacts } from '../src/charts-huntlists.mjs';
import { groupLicense } from '../src/costs-data.mjs';
import { APPLICANT_NOTE, freeOddsNotes, splitDrawResults } from '../src/western-fields.mjs';
import { costSection } from '../src/hunt-top.mjs';
import { publicDetails } from '../src/data.mjs';
import { publicDetails as apiDetails } from '../functions/_lib/public-fields.js';

const TODAY = '2026-12-25';
const site = { url: 'https://example.test', routes: [] };
const meta = { slug: 'utah', st: 'UT', name: 'Utah', agency: 'Utah Division of Wildlife Resources', agencyShort: 'UDWR', agencyUrl: 'https://wildlife.utah.gov/', unitTerm: 'Unit', sources: {} };
const hunt = (o = {}, line = {}) => {
  const base = { code: 'fx1', hunt_id: 'FX1', name: 'Fixture', species: 'elk', year: 2026, units: ['1'], weapon: 'any legal weapon', weapons: ['any legal weapon'], kind: 'draw', season_type: 'controlled', closed_to_nonresidents: false, odds: [], draws: [{ draw_id: 'UT-BIG-2026', application_code: 'FX1' }], season_dates: [], ...o };
  return { ...base, lines: [{ season_dates: base.season_dates, extra: {}, ...line }] };
};
const D = (id, date, o = {}) => ({ draw_id: id, name: o.name || id, kind: 'draw', residency: 'both', season_year: Number(/20\d\d/.exec(id)[0]), apply_close: { date, time: null, time_zone: null, as_printed: o.printed || null }, ...o });
const page = (h, draws = [], costs = null) => huntPageParts({ site, meta, hunt: h, draws, costs, today: TODAY }).body;
const strip = (html) => html.match(/<section class="glance[\s\S]*?<\/section>/)[0];
const COSTS = { slug: 'utah', st: 'UT', agency: 'UDWR', fees: { items: [] }, costs: feeLines([{ cost_id: 'T', item: 'tag', name: 'Elk permit', species: 'elk', amount: 50, residency: 'both' }]), sets: [{ species: 'elk', R: { draws: ['UT-BIG-2026'], kind: 'draw', ids: ['T'], tag: true }, NR: { draws: ['UT-BIG-2026'], kind: 'draw', ids: ['T'], tag: true } }], hunts: { fx1: [0, 'r'] } };

test('every printed window is its own row, and the closed days between are never open', () => {
  const windows = [{ start: '2026-08-01', end: '2026-08-31' }, { start: '2026-11-02', end: '2026-11-08' }];
  const outer = [{ open: '2026-08-01', close: '2026-11-08', text: 'Aug 1 - Nov 8' }];
  for (const h of [hunt({ season_dates: outer }, { season_windows: windows }), hunt({ season_dates: [{ ...outer[0], printed_ranges: windows.map((w) => [w.start, w.end]) }] })]) {
    assert.deepEqual(seasonRows(h).map((r) => [r.open, r.close]), windows.map((w) => [w.start, w.end]));
    assert.equal(seasonRows({ ...h, season_dates: seasonRows(h) }).length, 2, 'reading it twice changes nothing');
    const gap = Date.UTC(2026, 9, 1) / 86400000;
    assert.ok(!isoRanges(seasonRows(h)).some((r) => r.start <= gap && r.end >= gap));
    assert.equal(westernFacts(h).spans.length, 2);
    const html = page(h);
    assert.match(strip(html), /Aug 1 – Aug 31, 2026[\s\S]*Nov 2 – Nov 8, 2026/);
    assert.equal((html.match(/class="ss-bar"/g) || []).length, 2);
    assert.equal(seasonSummary(h), 'Aug 1, 2026 – Aug 31, 2026; Nov 2, 2026 – Nov 8, 2026');
  }
});

test('a list shows every window up to six, and a window note fills a missing season name', () => {
  const windows = ['01', '02', '03', '04', '05'].map((m) => ({ start: `2026-${m}-01`, end: `2026-${m}-10`, note: `Part ${m}` }));
  const h = hunt({}, { season_windows: windows });
  assert.equal(seasonParts(h).length, 5);
  assert.doesNotMatch(seasonSummary(h), /more/);
  assert.equal(seasonRows(h)[0].label, 'Part 01');
});

test('season_note takes the place of the dates', () => {
  const h = hunt({ season_dates: [{ open: '2026-08-01', close: '2026-10-31' }] }, { season_note: 'Contact operator for 2026 season dates' });
  const html = page(h);
  assert.match(strip(html), /Contact operator for 2026 season dates/);
  assert.doesNotMatch(html, /Aug 1, 2026|ss-bar/);
});

test('an archery season is not called any legal weapon', () => {
  const h = hunt({ season_dates: [{ open: '2026-09-01', close: '2026-09-30', kind: 'special archery season' }, { open: '2026-10-15', close: '2026-12-31', kind: 'regular season' }] });
  assert.ok(hasArcheryWindow(h));
  const html = page(h);
  assert.match(strip(html), /Sep 1 – Sep 30, 2026 \(archery only\)/);
  assert.match(html, /special archery season<\/td><td>[^<]*<\/td><td>archery only/);
  assert.equal(hasArcheryWindow(hunt({ season_dates: [{ open: '2026-10-15', close: '2026-12-31', weapon: 'any legal weapon' }] })), false);
});

test('a cancelled hunt says so first, with no price, no apply button and no deadline', () => {
  const html = page(hunt({ season_dates: [{ open: '2026-08-01', close: '2026-08-31' }] }, { cancelled: { text: 'Cancelled for 2026.', source: { url: 'https://example.test/a.pdf', page: 3 } } }), [D('UT-BIG-2026', '2027-01-05')], COSTS);
  assert.match(html, /This hunt is cancelled/);
  assert.ok(html.indexOf('This hunt is cancelled') < html.indexOf('hunt-actions'));
  assert.doesNotMatch(html, /cost-card|Apply on|deadline|ss-bar/i);
});

test('a permit that isn’t drawn has no draw deadline and no “who draws this hunt”', () => {
  const o = { how: 'landowner_permit', text: 'Vouchers come from the landowner.', source: null };
  const costs = structuredClone(COSTS);
  for (const r of ['R', 'NR']) Object.assign(costs.sets[0][r], { kind: 'general', obtain: true });
  const html = page(hunt({}, { obtain: o }), [D('UT-BIG-2026', '2027-01-05')], costs);
  assert.match(strip(html), /How to get it[\s\S]*From the landowner/);
  assert.doesNotMatch(html, /who draws this hunt|Jan 5, 2027|Next deadline/);
  assert.match(html, /Vouchers come from the landowner/);
});

test('obtain for nonresidents only leaves the residents’ drawing alone', () => {
  const h = hunt({ closed_to_nonresidents: true }, { obtain: { how: 'cwmu', text: 'From the operator.', applies_to: 'nonresident' } });
  assert.equal(obtainOf(h), null);
  assert.equal(obtainOf(h, 'R'), null);
  assert.equal(obtainOf(h, 'NR').how, 'cwmu');
  const s = strip(page(h, [D('UT-BIG-2026', '2027-01-05')]));
  assert.match(s, /Next deadline, residents/);
  assert.match(s, /How to get it, nonresidents[\s\S]*From the CWMU operator/);
});

test('the legal animal is in the top box and in “What you can take”, for Washington without its applicant column', () => {
  assert.equal(legalAnimal(hunt({}, { legal_animal: 'Any bull' })), 'Any bull');
  assert.equal(legalAnimal(hunt({}, { extra: { legal_animal: 'Antlerless' } })), 'Antlerless');
  const html = page(hunt({ bag_limit: 'One elk' }, { extra: { legal_animal: 'Antlerless' } }));
  assert.match(strip(html), /Legal animal[\s\S]*Antlerless/);
  assert.match(html, /What you can take<\/dt><dd[^>]*>Antlerless\. One elk/);
});

test('a term counts only when every line of the hunt has it', () => {
  assert.equal(term({ lines: [{ cancelled: { text: 'x' } }, {}] }, 'cancelled'), null);
  assert.equal(seasonEnd({ season_dates: [{ open: '2026-01-01', close: '2026-02-01' }, { text: 'to be announced' }] }), null);
});

test('who can apply: youth, and closed to one side in plain words', () => {
  const youth = { youth_only: true, min_age: 12, max_age: 17 };
  assert.equal(youthWords({ youth }), 'Youth only, ages 12 to 17');
  assert.match(strip(page(hunt({ youth }))), /Youth only, ages 12 to 17\. Residents and nonresidents/);
  const nr = hunt({ tags_total: 4, tags_nonresident: 4 }, { extra: { residency: 'nonresident' } });
  assert.deepEqual(closedTo(nr), { R: true, NR: false });
  assert.match(strip(page(nr)), /Nonresidents only\. Not open to residents/);
  assert.match(strip(page(nr)), /Not open to residents, nonresident 4/);
  assert.match(strip(page(hunt({ closed_to_nonresidents: true }))), /Not open to nonresidents/);
});

/* ------------------------------------------------------------ deadline -- */

test('the deadline is the normal drawing’s, never a second, landowner or leftover one', () => {
  const list = [D('WY-NR-LANDOWNER-ELK-2026', '2027-01-10', { name: 'Nonresident landowner elk' }), D('WY-NR-ELK-2026', '2026-02-02', { name: 'Nonresident elk (regular)' }), D('WY-LEFTOVER-2026', '2027-01-20', { name: 'Leftover drawing', kind: 'second draw' }), D('WY-SALE-2026', '2027-02-01', { kind: 'leftover sale' })];
  const t = deadlineTile(list, TODAY, { year: 2026 });
  assert.equal(t.label, 'Last printed deadline');
  assert.equal(t.value, 'Feb 2, 2026');
  assert.equal(t.sub, 'Passed. Nonresident elk (regular). The next date isn’t published yet. The leftover drawing closes Jan 20, 2027');
  const all = [...list, D('WY-NR-ELK-2027', '2027-02-01', { name: 'Nonresident elk (regular)' })];
  assert.deepEqual(deadlineTile(list, TODAY, { all, year: 2026 }), { label: 'Next deadline', value: 'Feb 1, 2027', sub: 'Nonresident elk (regular). For 2027 hunts. This page shows the 2026 hunt', date: '2027-02-01' });
});

test('next year’s drawing with no date: last year’s date is marked as passed, and a printed day is quoted', () => {
  const now = D('MT-DEER-2026', '2026-04-01', { name: 'Deer Permit drawing' });
  const next = D('MT-DEER-2027', null, { name: 'Deer Permit drawing' });
  assert.equal(deadlineTile([now], TODAY, { all: [now, next] }).sub, 'Passed. Deer Permit drawing. The 2027 date isn’t published yet');
  assert.match(deadlineTile([now], TODAY, { all: [{ ...next, apply_close: { date: null, as_printed: 'April 1' } }] }).sub, /For 2027 the agency prints “April 1”/);
});

test('a season sold over the counter has no deadline, and none is “next” once it is over', () => {
  const otc = D('MT-GENERAL-2026', '2027-02-28', { kind: 'over the counter', name: 'Resident general licenses' });
  assert.deepEqual(deadlineTile([otc], TODAY, { kind: 'general', seasonEnd: '2027-01-31' }), { label: 'Deadline', value: 'No drawing', sub: 'Sold over the counter', date: null });
  assert.equal(deadlineTile([otc], TODAY, { kind: 'general', seasonEnd: '2026-11-29' }).value, 'Season is over');
  assert.equal(deadlineTile([D('X-2026', '2027-01-05')], TODAY, { seasonEnd: '2026-11-29', year: 2026 }).label, 'Deadline');
});

/* --------------------------------------------------------------- costs -- */

const line = (o) => ({ residency: 'both', item: 'license', species: null, ...o });
const doc = (costs, pick, set = {}) => ({ fees: { items: [] }, costs: feeLines(costs), sets: [{ species: 'elk', R: { draws: [], kind: 'draw', tag: true, ...pick }, NR: { draws: [], kind: 'draw', tag: true, ...pick }, ...set }], hunts: { a: [0, 'r'] } });

test('ages in a fee’s own words', () => {
  assert.deepEqual(ageBand({ name: 'Hunting license (14–17)' }), [14, 17]);
  assert.deepEqual(ageBand({ name: 'Hunting license (13 and under)' }), [0, 13]);
  assert.deepEqual(ageBand({ name: 'Deer License (youth under 16 price)' }), [0, 15]);
  assert.equal(ageBand({ name: 'Elk permit' }), null);
});

const AGES = [line({ cost_id: 'A', name: 'Hunting license (18–64)', amount: 40 }), line({ cost_id: 'T', name: 'Hunting license (14–17)', amount: 16 }), line({ cost_id: 'K', name: 'Hunting license (13 and under)', amount: 11 }), line({ cost_id: 'E', item: 'tag', species: 'elk', name: 'Youth elk permit', amount: 50 })];
test('a youth license in two age groups: both totals, never their sum, whichever way the hunt names it', () => {
  for (const ids of [['A', 'E'], ['T', 'K', 'E']]) {
    const d = doc(AGES, { ids }, { youth: true, ages: [12, 17] });
    const c = costForHunt(d, 'a', { residency: 'R' });
    assert.deepEqual(c.by_age, [{ label: '13 or younger', total: 61 }, { label: '14 to 17', total: 66 }]);
    assert.equal(shortTotal(c), '$61 to $66');
    assert.equal(costForHunt(d, 'a', { residency: 'R', ageYears: 12 }).total, 61);
    assert.equal(costForHunt(d, 'a', { residency: 'R', ageYears: 15 }).total, 66);
    assert.match(costCard(d, 'a', {}), /\$61 at 13 or younger, \$66 at 14 to 17/);
  }
});

test('a stamp only older hunters need is left off a youth’s price', () => {
  const costs = [line({ cost_id: 'E', item: 'tag', species: 'elk', name: 'Youth elk tag', amount: 20 }),
    line({ cost_id: 'S26', item: 'stamp', name: 'Habitat Stamp', amount: 12, note: 'required ages 18-64' }), line({ cost_id: 'S27', item: 'stamp', name: '2027 Habitat Stamp', amount: 13 }),
    line({ cost_id: 'M', item: 'stamp', name: 'Bird Stamp (age 18 and older)', amount: 5 }), line({ cost_id: 'F', item: 'stamp', name: 'Duck Stamp (age 16 and older)', amount: 25 })];
  assert.equal(costForHunt(doc(costs, { ids: ['E', 'S27', 'M'] }), 'a', { residency: 'R', age: 'youth' }).total, 20);
  assert.equal(costForHunt(doc(costs, { ids: ['E', 'S27', 'M'] }), 'a', { residency: 'R' }).total, 38);
  assert.deepEqual(costForHunt(doc(costs, { ids: ['E', 'F'] }), 'a', { residency: 'R', age: 'youth' }).by_age.map((x) => x.total), [20, 45]);
});

test('an archery license for the archery season is an extra, never in the total', () => {
  const d = doc([line({ cost_id: 'E', item: 'tag', species: 'elk', name: 'Elk tag', amount: 20 }), line({ cost_id: 'B', name: 'Archery license', amount: 16 })], { ids: ['E'], extras: ['B'] });
  const c = costForHunt(d, 'a', { residency: 'R' });
  assert.equal(c.total, 20);
  assert.equal(c.extras[0].amount, 16);
  assert.match(costCard(d, 'a', {}), /Archery license, \$16:<\/strong> an extra, not in the total/);
});

test('a closed or cancelled residency has no price', () => {
  const d = doc(AGES, { ids: ['A'], closed: true });
  assert.equal(shortTotal(costForHunt(d, 'a', { residency: 'R' })), 'Not open');
  assert.doesNotMatch(costCard(d, 'a', {}), /\$\d|Not listed/);
});

test('a license for a whole group of birds is the hunt’s own license', () => {
  const c = [{ item: 'license', species: 'upland game birds', name: 'Upland Game Bird License' }];
  assert.ok(groupLicense(c, 'mountain grouse'));
  assert.ok(!groupLicense(c, 'elk') && !groupLicense(c, 'turkey'));
  assert.ok(!groupLicense([{ item: 'license', species: 'migratory birds', name: 'Migratory Bird License' }], 'sandhill crane'));
});

/* -------------------------------------------------------------- sealed -- */

test('last year’s point figures leave Oregon’s free record; the overlap stays', () => {
  const d = { legacySummary: 'Former 2025 overlap: 900 Example Unit (100%, old pts 7); 901 Other (32%, old pts 2)', legacyHunts: [{ oldHuntNumber: '900', percentOverlap: 100, oldPointLabel: '7', oldFullDrawPointLabel: '9', others: [{ code: 'x', oldPointLabel: '7' }] }] };
  for (const fn of [publicDetails, apiDetails]) {
    const out = fn(d);
    assert.doesNotMatch(JSON.stringify(out), /pts|point/i);
    assert.equal(out.legacySummary, 'Former 2025 overlap: 900 Example Unit (100%); 901 Other (32%)');
    assert.equal(out.legacyHunts[0].percentOverlap, 100);
  }
  assert.equal(d.legacyHunts[0].oldPointLabel, '7', 'the full record is not changed');
});

test('a “no odds” note that counts applicants is Pro, and a drawing’s results leave its free record', () => {
  const free = freeOddsNotes({ odds: [{ residency: 'NR', no_odds_reason: 'no nonresident applied as first choice: the report prints 0 first-choice applicants' }, { residency: 'R', no_odds_reason: 'over the counter' }] });
  assert.deepEqual(free.odds.map((o) => o.no_odds_reason), [APPLICANT_NOTE, 'over the counter']);
  assert.deepEqual(splitDrawResults([{ draw_id: 'C', notes: ['Real note.', 'Entries are on X (drawing_statistics).'] }]).draws[0].notes, ['Real note.']);
  const { draws, results } = splitDrawResults([{ draw_id: 'A', name: 'a', drawing_statistics: { n: 1 } }, { draw_id: 'B' }]);
  assert.deepEqual(draws, [{ draw_id: 'A', name: 'a' }, { draw_id: 'B' }]);
  assert.deepEqual(results, { A: { drawing_statistics: { n: 1 } } });
});

test('a deadline time reads as a clock, without the booklet note', () => {
  const at = (time, time_zone) => deadlineTile([{ ...D('X-2027', '2027-06-01', { name: 'Draw' }), apply_close: { date: '2027-06-01', time, time_zone } }], TODAY, { year: 2027 }).value;
  assert.equal(at('23:45', 'MST'), 'Jun 1, 2027, 11:45 p.m. MST');
  assert.equal(at('17:00', null), 'Jun 1, 2027, 5 p.m.');
  assert.equal(at('midnight', 'mountain time (MT) as the booklet prints it; Chapter 44 says "12:00 midnight"'), 'Jun 1, 2027, midnight mountain time (MT)');
});

test('the cost card opens on the residency that can have the hunt', () => {
  const set = { species: 'elk', R: { draws: [], kind: 'draw', closed: true, ids: [], tag: false }, NR: { draws: [], kind: 'draw', ids: [], tag: false } };
  const html = costSection({ costs: [], fees: null, sets: [set], hunts: { x: [0] } }, 'x', { slug: 'nevada', agency: 'NDOW' });
  assert.match(html, /data-res="NR" aria-pressed="true"/);
});

test('compare calendar: a bar is as long as its dates, so a closed gap stays open on a phone', () => {
  const css = readFileSync(new URL('../public/compare.css', import.meta.url), 'utf8');
  assert.match(css, /\.tl-track \.tl-bar \{[^}]*padding: 0;/, 'styles.css gives .tl-bar side padding meant for another chart');
});
