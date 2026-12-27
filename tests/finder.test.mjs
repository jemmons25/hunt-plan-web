// Hunt Finder across every state: the filter logic (public/js/finder-core.js, runs in the browser and here),
// the build side (src/finder-emit.mjs), GET /api/w/finder and western saved hunts (functions/api/saved-hunts.js).
// Run: node --test tests/finder.test.mjs
// Hunts below are fixture records (not agency data), shaped like dist/data/w/<slug>/index.json rows.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import * as F from '../public/js/finder-core.js';
import * as C from '../public/js/finder-charts.js';
import { oregonRanges } from '../public/js/calendar-core.js';
import { loadHunts } from '../src/data.mjs';
import { finderDeadlines, finderOpen, finderPaidRow, finderYouth } from '../src/finder-emit.mjs';
import { finderStates, stateHasNoPoints } from '../src/finder-states.mjs';
import { huntFinderRow } from '../src/western-emit.mjs';
import { HUNT_FINDER_FIELDS, HUNT_FINDER_OPTIONAL, PAID_ODDS_FIELDS } from '../src/western-fields.mjs';
import * as middleware from '../functions/_middleware.js';
import * as signup from '../functions/api/auth/signup.js';
import * as finderApi from '../functions/api/w/finder.js';
import * as savedHunts from '../functions/api/saved-hunts.js';
import { parseWesternHuntId } from '../functions/api/saved-hunts.js';
import { TEST_PAID_KEY, sealedAssets } from './helpers/sealed-assets.mjs';

const CO = { slug: 'colorado', name: 'Colorado', agency: 'Colorado Parks and Wildlife', hasPoints: true };
const NM = { slug: 'new-mexico', name: 'New Mexico', agency: 'New Mexico Department of Game and Fish', hasPoints: false };
const OR = { slug: 'oregon', name: 'Oregon', agency: 'Oregon Department of Fish and Wildlife', hasPoints: true };

const coIndex = {
  slug: 'colorado', agency: 'Colorado Parks and Wildlife',
  deadlines: {
    'CO-PRIMARY-2027': { name: 'Primary draw', residency: 'both', close: '2027-01-20', closeTime: '8 p.m. MT' },
    'CO-NR-ONLY-2027': { name: 'NR draw', residency: 'nonresident', close: '2027-03-15', closeTime: null },
    'CO-OLD-2026': { name: 'Old draw', residency: 'both', close: '2026-04-07', closeTime: null },
  },
};
const row = (over) => ({
  code: 'x', hunt_id: 'X', name: 'Fixture', species: 'elk', weapon: 'archery', units: ['1'],
  season: [{ open: '2026-09-01', close: '2026-09-30' }], tags: { total: 10, resident: 8, nonresident: 2 },
  residency: { R: true, NR: true, combined: false }, closedNR: false, kind: 'draw', season_type: 'controlled',
  year: 2026, current: true, youthOnly: false, open: { R: true, NR: true }, draws: ['CO-PRIMARY-2027'], ...over,
});
const w = (over, idx = coIndex, st = CO) => F.fromWesternRow(row(over), idx, st);

const ctx = (over = {}) => ({ today: '2026-12-24', entitled: () => false, paid: () => null, ...over });
const run = (list, over, c = ctx()) => F.applyFilters(list, { ...F.emptyFilters(), ...over }, c);
const codes = (out) => out.rows.map((x) => x.F.code).sort();

test('weapon words → classes (planner/normalize.js weaponClasses)', () => {
  assert.deepEqual(F.weaponClasses('archery / any legal weapon / heritage muzzleloader').classes.sort(), ['archery', 'muzzleloader', 'rifle']);
  assert.deepEqual(F.weaponClasses('Any Legal Weapon').classes, ['rifle']);
  assert.deepEqual(F.weaponClasses('shotgun, bow or crossbow').classes.sort(), ['archery', 'crossbow', 'shotgun']);
  assert.deepEqual(F.weaponClasses('multiseason').classes, []);
  assert.deepEqual(F.weaponClasses('multiseason').unclear, ['multiseason']);
  assert.deepEqual(F.weaponClasses(null).classes, []);
});

test('western row → finder record: links, saved id, months, deadlines, residency', () => {
  const r = w({ code: 'sms03o1a', hunt_id: 'SMS03O1A', season: [{ open: '2026-08-25', close: '2026-09-10' }], draws: ['CO-PRIMARY-2027', 'CO-NR-ONLY-2027'] });
  assert.equal(r.href, '/colorado/hunts/sms03o1a/');
  assert.equal(r.id, 'w:colorado:sms03o1a');
  assert.deepEqual(F.parseWesternSavedId(r.id), { state: 'colorado', code: 'sms03o1a' });
  assert.deepEqual(r.months, [8, 9]);
  assert.deepEqual(r.codes, ['SMS03O1A']);
  assert.equal(F.nextDeadline(r, '', '2026-12-24').id, 'CO-PRIMARY-2027');
  assert.equal(F.nextDeadline(r, 'resident', '2027-02-01'), null, 'the NR-only draw is not a resident deadline');
  assert.equal(F.nextDeadline(r, 'nonresident', '2027-02-01').id, 'CO-NR-ONLY-2027');
  assert.equal(r.agency, 'Colorado Parks and Wildlife');
});

test('Oregon / Idaho hunt → finder record keeps the existing rules', () => {
  const h = { id: 'oregon-2026-112', huntCode: '112', name: 'Wilson Unit', species: 'Buck Deer', weapon: 'Any Legal Weapon', residency: 'both', units: ['12'], tags: 17, year: 2026,
    details: { seasonDatesText: 'Nov. 1 - Nov. 30', isYouth: false, isControlled: true, isGeneral: false } };
  const r = F.fromAppHunt(h, OR);
  assert.equal(r.id, 'oregon-2026-112');
  assert.equal(r.group, 'deer');
  assert.deepEqual(r.weapons, ['rifle']);
  assert.deepEqual(r.months, [11]);
  assert.equal(r.kind, 'draw');
  assert.equal(r.tags.total, 17);
  assert.deepEqual(r.open, { R: true, NR: true });
  assert.equal(r.href, null, 'Oregon keeps its detail panel');
  const closed = F.fromAppHunt({ ...h, details: { ...h.details, closedToNonresidents: true } }, OR);
  assert.equal(closed.open.NR, false);
});

test('one filter set across states: species group, several weapons, residency, months, kind', () => {
  const list = [
    w({ code: 'a', hunt_id: 'A', weapon: 'archery' }),
    w({ code: 'm', hunt_id: 'M', weapon: 'muzzleloader', season: [{ open: '2026-10-01', close: '2026-10-09' }] }),
    w({ code: 'r', hunt_id: 'R', weapon: 'rifle (all legal methods)', kind: 'general', open: { R: true, NR: false }, closedNR: true }),
    w({ code: 'n', hunt_id: 'N', weapon: null, species: 'rocky mountain elk', open: { R: true, NR: null }, closedNR: null, kind: 'registration' }),
    F.fromAppHunt({ id: 'oregon-2026-1', huntCode: '1', name: 'O', species: 'Elk', weapon: 'Archery', residency: 'both', units: [], details: { seasonDatesText: 'Aug. 29 - Sep. 27', isControlled: true } }, OR),
  ];
  assert.deepEqual(codes(run(list, { species: 'elk' })), ['1', 'A', 'M', 'N', 'R']);
  // A hunter with several weapons sees every one of them; a hunt with no printed weapon is left out and counted.
  let out = run(list, { weapons: ['archery', 'muzzleloader'] });
  assert.deepEqual(codes(out), ['1', 'A', 'M']);
  assert.equal(out.left.length, 1);
  assert.match(out.left[0].reason, /Weapon not printed/);
  // With "show those too", the unknown hunt comes back marked.
  out = run(list, { weapons: ['archery', 'muzzleloader'], unpublished: true });
  assert.deepEqual(codes(out), ['1', 'A', 'M', 'N']);
  assert.equal(out.rows.find((x) => x.F.code === 'N').notes[0].unpublished, true);
  assert.deepEqual(codes(run(list, { res: 'nonresident' })), ['1', 'A', 'M']);
  assert.deepEqual(codes(run(list, { res: 'closed-nr' })), ['R']);
  assert.equal(run(list, { res: 'nonresident' }).left[0].reason, 'The agency files do not say whether nonresidents may hunt it');
  assert.deepEqual(codes(run(list, { months: [10] })), ['M']);
  assert.deepEqual(codes(run(list, { months: [8] })), ['1'], 'Oregon season text is read');
  assert.deepEqual(codes(run(list, { kind: 'general' })), ['R']);
  assert.deepEqual(codes(run(list, { kind: 'other' })), ['N']);
  assert.deepEqual(codes(run(list, { kind: 'draw' })), ['1', 'A', 'M']);
});

test('tags and nonresident tags: a missing figure is never read as zero', () => {
  const list = [
    w({ code: 'a', hunt_id: 'A', tags: { total: 50, resident: 40, nonresident: 10 } }),
    w({ code: 'b', hunt_id: 'B', tags: { total: 3, resident: 3, nonresident: 0 } }),
    w({ code: 'c', hunt_id: 'C', tags: { total: null, resident: null, nonresident: null } }),
    w({ code: 'd', hunt_id: 'D', tags: { total: 20, resident: null, nonresident: null }, open: { R: true, NR: false }, closedNR: true }),
  ];
  let out = run(list, { minTags: '5' });
  assert.deepEqual(codes(out), ['A', 'D']);
  assert.deepEqual(out.left.map((x) => [x.reason, x.count]), [['No tag number published', 1]]);
  out = run(list, { minNRTags: '0' });
  assert.deepEqual(codes(out), ['A', 'B'], 'closed to nonresidents is out; no published figure is skipped, not zero');
  assert.equal(out.left[0].count, 1);
  // Sorting by tags puts the unpublished figure last, not as 0.
  const sorted = F.searchRows(run(list, {}).rows, '', F.sorterFor({ ...F.emptyFilters(), sort: 'tags' }, ctx()));
  assert.deepEqual(sorted.map((x) => x.F.code), ['A', 'D', 'B', 'C']);
});

test('youth and deadline-soon filters', () => {
  const list = [
    w({ code: 'y', hunt_id: 'Y', youthOnly: true }),
    w({ code: 'a', hunt_id: 'A', youthOnly: false, draws: ['CO-OLD-2026'] }),
    w({ code: 'u', hunt_id: 'U', youthOnly: null, draws: [] }),
    w({ code: 'n', hunt_id: 'N', draws: ['CO-NR-ONLY-2027'] }),
  ];
  assert.deepEqual(codes(run(list, { youth: 'only' })), ['Y']);
  assert.deepEqual(codes(run(list, { youth: 'exclude' })), ['A', 'N']);
  let out = run(list, { deadline: '30' });
  assert.deepEqual(codes(out), ['Y'], 'Jan 20 is within 30 days of Dec 24; an April 2026 deadline has passed');
  assert.equal(out.left.find((x) => x.reason === 'No application deadline printed for this hunt').count, 1);
  assert.deepEqual(codes(run(list, { deadline: '90' })), ['N', 'Y']);
  assert.deepEqual(codes(run(list, { deadline: '90', res: 'resident' })), ['Y'], 'the nonresident-only draw is not a resident deadline');
});

test('code search: exact first, then prefix, then names; both the agency code and the URL code match', () => {
  const list = [w({ code: 'ea001', hunt_id: 'EA001' }), w({ code: 'ea001x', hunt_id: 'EA001X' }), w({ code: 'zz', hunt_id: 'ZZ', name: 'Elk archery ea' })].map((x) => ({ F: x, notes: [] }));
  const s = (q) => F.searchRows(list, q, F.sorterFor(F.emptyFilters(), ctx())).map((x) => x.F.code);
  assert.deepEqual(s('ea-001'), ['EA001', 'EA001X']);
  assert.deepEqual(s('EA001X'), ['EA001X']);
  // The hunt named for it first, then the archery elk hunts whose names don't say so.
  assert.deepEqual(s('elk arch'), ['ZZ', 'EA001', 'EA001X']);
});

test('typed words find hunts by animal, weapon, state and unit; every word has to fit', () => {
  const list = [w({ code: '2128', hunt_id: '2128', name: 'Hunt 2128', species: 'elk', weapon: 'Muzzleloader', units: ['10A'] }), w({ code: '2001', hunt_id: '2001', name: 'Hunt 2001', species: 'elk', weapon: 'Any Weapon', units: ['10'] })].map((x) => ({ F: x, notes: [] }));
  const s = (q) => F.searchRows(list, q).map((x) => x.F.code);
  const state = list[0].F.slug.replace('-', ' ');
  assert.deepEqual(s('elk muzzleloader'), ['2128']);
  assert.deepEqual(s(`Muzzleloader elk hunts in ${state}`), ['2128']);
  assert.deepEqual(s('elk unit 10a'), ['2128']);
  assert.deepEqual(s('elk unit 1'), []);
  assert.deepEqual(s('moose muzzleloader'), []);
  assert.deepEqual(s('elk'), ['2128', '2001']);
});

test('weapon picks: a hunt is under every weapon its agency names, and words that name no single weapon have their own pick', () => {
  assert.deepEqual(F.huntWeapons('Archery, Any Weapon, Muzzleloader'), ['archery', 'muzzleloader', 'rifle']);
  assert.deepEqual(F.huntWeapons('Short Range Weapons, Any Weapon, Archery'), ['archery', 'rifle', 'shortrange']);
  assert.deepEqual(F.huntWeapons('season choice'), ['seasons']);
  assert.deepEqual(F.huntWeapons('dedicated hunter'), ['seasons']);
  assert.deepEqual(F.huntWeapons('Weapon not printed by IDFG'), []);
  assert.deepEqual(F.huntWeapons(null), []);
  assert.deepEqual(F.parseFilters(new URLSearchParams('weapons=muzzleloader,shortrange,nope'), ['idaho']).weapons, ['muzzleloader', 'shortrange']);
});

test('URL keeps every filter (shareable) and old links still work', () => {
  const known = ['oregon', 'idaho', 'colorado', 'utah'];
  const f = { ...F.emptyFilters(), states: ['colorado', 'utah'], species: 'elk', weapons: ['archery', 'muzzleloader'], res: 'nonresident', months: [9, 10], kind: 'draw', minTags: '5', minNRTags: '1', youth: 'exclude', deadline: '60', unpublished: true, pts: '3', minChance: '20', maxPtsNeeded: '4', minHarvest: '30', minPublic: '50', trophy: 'any', sort: 'deadline', code: 'EA' };
  const q = F.filtersToParams(f);
  assert.deepEqual(F.parseFilters(new URLSearchParams(q.toString()), known), f);
  const old = F.parseFilters(new URLSearchParams('state=oregon&species=Deer&weapon=Archery&res=resident&sort=rate&states=nope'), known);
  assert.deepEqual(old.states, ['oregon']);
  assert.equal(old.species, 'deer');
  assert.deepEqual(old.weapons, ['archery']);
  assert.equal(old.sort, 'chance');
  const bad = F.parseFilters(new URLSearchParams('minTags=-1&months=13,0,2&res=x&pts=100'), known);
  assert.equal(bad.minTags, '');
  assert.deepEqual(bad.months, [2]);
  assert.equal(bad.res, '');
  assert.equal(bad.pts, '');
  assert.equal(F.filtersToParams(F.emptyFilters()).toString(), '');
});

// ------------------------------------------------------------------ Pro filters

const paidRow = finderPaidRow({
  odds: [
    { residency: 'R', pool: null, odds_year: 2026, applicants_first_choice: 37, tags_drawn_first_choice: 2, odds_pct_published: null, lowest_point_level_drawn: 3,
      by_point_level: [{ point_level: 3, applicants: 5, drawn: 1 }, { point_level: 2, applicants: 4, drawn: 0 }, { point_level: null, point_level_printed: '4+', applicants: 2, drawn: 2, odds_pct_published: 100 }] },
    { residency: 'NR', pool: null, odds_year: 2026, applicants_first_choice: 0, tags_drawn_first_choice: 0, odds_pct_published: null, lowest_point_level_drawn: null, by_point_level: [] },
  ],
  features: { harvest_success_published: null, harvest_success_published_reason: 'No line for this hunt code in the 2025 harvest tables.', public_land_pct_published: null, public_land_pct_measured: 62, public_land_pct_measured_label: 'Measured by HuntPlan from BLM maps.', trophy_or_quality: null, trophy_indicators: [{ kind: 'Bull/Cow ratio', year: 2025, value: 28 }] },
});

test('paid finder row: compact, only what the Pro filters read', () => {
  assert.deepEqual(Object.keys(paidRow).sort(), ['hs', 'hsw', 'hsy', 'o', 'pl', 'plm', 'plml', 'ti', 'tq'].sort());
  assert.equal(paidRow.hsw, 'No line for this hunt code in the 2025 harvest tables.');
  assert.deepEqual(paidRow.o[0].lv[2], [null, null, null, '4+', 2, 2, 100]);
  assert.equal(finderPaidRow({ odds: [], features: null }).hs, undefined, 'no features → no feature keys');
});

test('draw chance at my points reads the agency line (planner readPool); a worked-out percent is labelled', () => {
  const agency = 'Colorado Parks and Wildlife';
  let c = F.chanceFor(paidRow, 'resident', 3, agency);
  assert.equal(c.status, 'by_point_level');
  assert.equal(c.pct, 20);
  assert.equal(c.source, 'computed');
  assert.equal(c.label, "Worked out by HuntPlan from the agency's counts. Not published by Colorado Parks and Wildlife.");
  c = F.chanceFor(paidRow, 'resident', 6, agency);
  assert.equal(c.pct, 100, 'a printed "4+" group holds 6 points');
  assert.equal(c.source, 'published');
  assert.equal(c.label, null);
  assert.equal(F.chanceFor(paidRow, 'resident', 1, agency).status, 'no_line_at_your_points');
  assert.equal(F.chanceFor(paidRow, 'resident', '', agency).status, 'points_not_entered');
  assert.equal(F.chanceFor(paidRow, 'nonresident', 3, agency).status, 'no_applicants');
  // A state with no points reads the whole-hunt line.
  c = F.chanceFor(paidRow, 'resident', 3, agency, { usesPoints: false });
  assert.equal(c.status, 'overall_only');
  assert.equal(c.pct, 5.4);
});

test('Pro filters: locked without access; with access they read the paid view and skip unpublished figures', () => {
  const a = w({ code: 'a', hunt_id: 'A' });
  const b = w({ code: 'b', hunt_id: 'B' });
  const views = { a: F.westernPaidView(paidRow, CO), b: F.westernPaidView(finderPaidRow({ odds: [], features: { harvest_success_published: 45, harvest_year: 2025, public_land_pct_published: null, public_land_pct_published_reason: 'CPW does not publish a public-land share.' } }), CO) };
  let out = run([a, b], { minHarvest: '10' });
  assert.deepEqual(out.rows, []);
  assert.deepEqual(out.locked, { colorado: 2 });
  const c = ctx({ entitled: (slug) => slug === 'colorado', paid: (x) => views[x.urlCode] });
  out = run([a, b], { minHarvest: '10' }, c);
  assert.deepEqual(codes(out), ['B']);
  assert.equal(out.left[0].reason, 'No line for this hunt code in the 2025 harvest tables.');
  out = run([a, b], { minPublic: '50' }, c);
  assert.deepEqual(codes(out), ['A'], 'a measured share counts; it carries its label');
  assert.equal(views.a.publicLand.measured, true);
  assert.equal(out.left[0].reason, 'CPW does not publish a public-land share.');
  out = run([a, b], { minChance: '10', pts: '3' }, c);
  assert.deepEqual(codes(out), ['A']);
  out = run([a, b], { minChance: '10', pts: '' }, c);
  assert.deepEqual(codes(out), [], 'points not entered: no figure to compare, so the hunt is counted as left out');
  assert.ok(out.left.some((x) => x.reason === 'Enter your points to see your level'));
  out = run([a, b], { maxPtsNeeded: '3' }, c);
  assert.deepEqual(codes(out), ['A']);
  out = run([a, b], { trophy: 'any' }, c);
  assert.deepEqual(codes(out), ['A']);
  assert.deepEqual(codes(run([a, b], { trophy: 'designation' }, c)), []);
  // No points state: "points needed" never applies.
  const nm = F.fromWesternRow(row({ code: 'n', hunt_id: 'N' }), { agency: NM.agency, deadlines: {} }, NM);
  const out2 = run([nm], { maxPtsNeeded: '3' }, ctx({ entitled: () => true, paid: () => F.westernPaidView(paidRow, NM) }));
  assert.deepEqual(out2.rows, []);
  assert.equal(out2.left[0].reason, 'No points in this state');
});

// ------------------------------------------------------------------ build side

test('build: open to residents / nonresidents follows the planner openTo rule', () => {
  const draws = new Map([['R-ONLY', { residency: 'resident' }], ['NR-ONLY', { residency: 'nonresident' }], ['BOTH', { residency: 'both' }]]);
  assert.deepEqual(finderOpen({ closed_to_nonresidents: true, draws: [{ draw_id: 'BOTH' }] }, draws), { R: true, NR: false });
  assert.deepEqual(finderOpen({ closed_to_nonresidents: null, draws: [{ draw_id: 'R-ONLY' }] }, draws), { R: true, NR: false });
  assert.deepEqual(finderOpen({ closed_to_nonresidents: null, draws: [{ draw_id: 'NR-ONLY' }] }, draws), { R: false, NR: true });
  assert.deepEqual(finderOpen({ closed_to_nonresidents: null, draws: [{ draw_id: 'BOTH' }] }, draws), { R: true, NR: true });
  assert.deepEqual(finderOpen({ closed_to_nonresidents: null, draws: [] }, draws), { R: true, NR: null });
  assert.deepEqual(finderOpen({ closed_to_nonresidents: false, draws: [{ draw_id: 'X', residency: 'R' }] }, draws), { R: true, NR: false }, 'the hunt line’s own residency wins');
  assert.equal(finderYouth({ youth: { youth_only: true } }), true);
  assert.equal(finderYouth({ youth: null, features: { _ref: 'x' } }), false);
  assert.equal(finderYouth({ youth: null, features: null }), null);
  const d = finderDeadlines([{ draw_id: 'D', name: 'n', kind: 'draw', residency: 'both', season_year: 2027, apply_open: { date: null }, apply_close: { date: '2027-04-07', time: '11 p.m.', time_zone: 'MT' } }]);
  assert.deepEqual(d.D, { name: 'n', kind: 'draw', residency: 'both', seasonYear: 2027, open: null, close: '2027-04-07', closeTime: '11 p.m. MT' });
});

test('build: Hunt Finder rows stay public (no paid key), with open and youthOnly', () => {
  const h = { code: 'a', hunt_id: 'A', name: 'n', species: 's', weapon: 'w', units: [], season_dates: [], tags_total: null, tags_resident: null, tags_nonresident: null, residency: { R: true, NR: true, combined: false }, closed_to_nonresidents: null, kind: 'draw', season_type: 'controlled', year: 2026, current: true, youth: null, features: { _ref: 'x' }, draws: [{ draw_id: 'D1', residency: 'R' }] };
  const r = huntFinderRow(h, new Map());
  assert.deepEqual(Object.keys(r).filter((k) => !HUNT_FINDER_OPTIONAL.includes(k)).sort(), HUNT_FINDER_FIELDS.filter((k) => !HUNT_FINDER_OPTIONAL.includes(k)).sort());
  assert.deepEqual(r.open, { R: true, NR: false });
  assert.equal(r.youthOnly, false);
  const text = JSON.stringify(r);
  for (const k of PAID_ODDS_FIELDS) assert.ok(!text.includes(`"${k}"`), k);
  // When dist/ was built: every public list has deadlines and no paid key; every paid finder file sits under /_data.
  const dist = join('dist', 'data', 'w');
  if (existsSync(dist)) {
    for (const slug of readdirSync(dist).filter((n) => !n.endsWith('.json') && existsSync(join(dist, n, 'index.json')))) {
      const doc = JSON.parse(readFileSync(join(dist, slug, 'index.json'), 'utf8'));
      assert.equal(typeof doc.deadlines, 'object', slug);
      const body = JSON.stringify(doc);
      for (const k of [...PAID_ODDS_FIELDS, 'harvest_success_published', 'public_land_pct_measured', 'trophy_indicators']) assert.ok(!body.includes(`"${k}"`), `${slug}: ${k}`);
      assert.ok(existsSync(join('dist', '_data', 'w', slug, 'paid', 'finder.json')), `${slug} paid finder file`);
    }
  }
});

test('finder states: app states plus western states; points from the planner point systems', () => {
  assert.equal(stateHasNoPoints({ point_systems: [{ kind: 'none', points_per_year_max: null }, { kind: 'other', points_per_year_max: null }] }), true);
  assert.equal(stateHasNoPoints({ point_systems: [{ kind: 'bonus', points_per_year_max: null }] }), false);
  const list = finderStates([{ slug: 'oregon', name: 'Oregon', hasPoints: true }, { slug: 'new-mexico', name: 'New Mexico' }], { huntCount: (s) => (s === 'oregon' ? 5 : 0) });
  assert.equal(list[0].slug, 'oregon');
  assert.equal(list[0].source, 'app');
  assert.ok(!list.some((s) => s.slug === 'new-mexico' && s.source === 'app'), 'a western slug is served by its western list');
  for (const s of list.filter((x) => x.source === 'western')) assert.ok(s.count > 0 && s.agency, s.slug);
});

// ------------------------------------------------------------------ API: /api/w/finder and western saved hunts

class FakeStatement {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new FakeStatement(this.db, this.sql, args); }
  _run() {
    const s = this.db.prepare(this.sql);
    if (/\breturning\b/i.test(this.sql) || /^\s*select/i.test(this.sql)) {
      const rows = s.all(...this.args);
      return { results: rows.map((r) => ({ ...r })), success: true, meta: { changes: rows.length } };
    }
    const info = s.run(...this.args);
    return { results: [], success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  }
  async first(col) { const r = this._run().results[0] ?? null; return col ? (r ? r[col] ?? null : null) : r; }
  async all() { return this._run(); }
  async run() { return this._run(); }
}
class FakeD1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys = ON;');
    for (const f of readdirSync(new URL('../migrations/', import.meta.url)).filter((n) => n.endsWith('.sql')).sort()) {
      this.db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
    }
  }
  prepare(sql) { return new FakeStatement(this.db, sql); }
  async batch(statements) {
    this.db.exec('BEGIN');
    try { const out = statements.map((s) => s._run()); this.db.exec('COMMIT'); return out; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
}
const ORIGIN = 'https://hunt-plan.pages.dev';
const FUTURE = new Date(Date.now() + 30 * 864e5).toISOString();
const makeAssets = (files) => sealedAssets(files); // sealed /_data paths encrypted with TEST_PAID_KEY
async function call(env, mod, method, path, { body, cookie } = {}) {
  const h = new Headers({ origin: ORIGIN, 'cf-connecting-ip': '203.0.113.10' });
  if (cookie) h.set('cookie', cookie);
  let payload;
  if (body !== undefined) { payload = JSON.stringify(body); h.set('content-type', 'application/json'); }
  const request = new Request(ORIGIN + path, { method, headers: h, body: payload });
  const context = { request, env, params: {}, data: {}, waitUntil: () => {}, next: () => mod.onRequest(context) };
  const res = await middleware.onRequest(context);
  const text = await res.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch { /* text */ }
  const sc = res.headers.get('set-cookie');
  return { status: res.status, body: parsed, headers: res.headers, cookie: sc ? sc.split(';')[0] : null };
}

test('GET /api/w/finder: Pro figures only for all_states / western; saved hunts take western ids', async () => {
  const quiet = ['log', 'error', 'warn'].map((k) => [k, console[k]]);
  for (const [k] of quiet) console[k] = () => {};
  const realFetch = globalThis.fetch;
  const fixture = { 'fx-1': { o: [], hs: 50, hsy: 2025, pl: null, plm: null, plw: 'fixture', tq: null, ti: [] } };
  const env = {
    DB: new FakeD1(), SITE_URL: ORIGIN, SESSION_SECRET: 'test-secret', PAID_DATA_KEY: TEST_PAID_KEY,
    ASSETS: makeAssets({
      '/_data/w/nevada/pub/index.json': { slug: 'nevada', commit: 'abc', count: 1, shardSize: 100, shards: 1, codes: { 'fx-1': '000' } },
      '/_data/w/nevada/paid/finder.json': { slug: 'nevada', commit: 'abc', hunts: fixture },
    }),
  };
  let entitlements = {};
  globalThis.fetch = async (url) => {
    if (String(url).includes('revenuecat')) return new Response(JSON.stringify({ subscriber: { entitlements } }), { headers: { 'content-type': 'application/json' } });
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    let r = await call(env, finderApi, 'GET', '/api/w/finder?state=nevada');
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'subscription_required');
    assert.equal(r.body.hunts, undefined);
    const s = await call(env, signup, 'POST', '/api/auth/signup', { body: { email: 'f@example.com', password: 'correct horse battery' } });
    const cookie = s.cookie;
    env.REVENUECAT_SECRET_KEY = 'sk_test';
    // Another western state's own plan (state_utah) never unlocks Nevada; Nevada's own plan does (below).
    for (const ids of [['pro'], ['state_utah']]) {
      entitlements = Object.fromEntries(ids.map((id) => [id, { expires_date: FUTURE, product_identifier: `p_${id}` }]));
      env.DB.db.exec('DELETE FROM entitlement_cache');
      r = await call(env, finderApi, 'GET', '/api/w/finder?state=nevada', { cookie });
      assert.equal(r.status, 403, `${ids} must not unlock nevada`);
    }
    entitlements = { state_nevada: { expires_date: FUTURE, product_identifier: 'p_state_nevada' } };
    env.DB.db.exec('DELETE FROM entitlement_cache');
    r = await call(env, finderApi, 'GET', '/api/w/finder?state=nevada', { cookie });
    assert.equal(r.status, 200, 'state_nevada unlocks nevada');
    entitlements = { western: { expires_date: FUTURE, product_identifier: 'p_w' } };
    env.DB.db.exec('DELETE FROM entitlement_cache');
    r = await call(env, finderApi, 'GET', '/api/w/finder?state=nevada', { cookie });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.hunts, fixture);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal((await call(env, finderApi, 'GET', '/api/w/finder?state=utah', { cookie })).body.code, 'no-data');
    assert.equal((await call(env, finderApi, 'GET', '/api/w/finder?state=oregon', { cookie })).status, 400);
    assert.equal((await call(env, { onRequest: () => new Response('served') }, 'GET', '/_data/w/nevada/paid/finder.json')).status, 404);

    // Saved hunts: a western hunt is w:<state>:<code>; the API names its state and code.
    assert.deepEqual(parseWesternHuntId('w:colorado:sms03o1a'), { state: 'colorado', code: 'sms03o1a' });
    assert.equal(parseWesternHuntId('w:oregon:112'), null);
    r = await call(env, savedHunts, 'POST', '/api/saved-hunts', { cookie, body: { huntId: 'w:colorado:sms03o1a', note: 'Bighorn' } });
    assert.equal(r.status, 201);
    assert.equal(r.body.savedHunt.state, 'colorado');
    assert.equal(r.body.savedHunt.code, 'sms03o1a');
    for (const bad of ['w:oregon:112', 'w:colorado:SMS03', 'w:colorado:a--b', 'w:colorado:', 'w:nowhere:1']) {
      r = await call(env, savedHunts, 'POST', '/api/saved-hunts', { cookie, body: { huntId: bad } });
      assert.equal(r.status, 400, bad);
    }
    r = await call(env, savedHunts, 'POST', '/api/saved-hunts', { cookie, body: { huntId: 'oregon-2026-112' } });
    assert.equal(r.status, 201, 'Oregon ids unchanged');
    assert.equal(r.body.savedHunt.state, undefined);
    r = await call(env, savedHunts, 'GET', '/api/saved-hunts', { cookie });
    assert.deepEqual(r.body.savedHunts.map((x) => x.huntId).sort(), ['oregon-2026-112', 'w:colorado:sms03o1a']);
    r = await call(env, savedHunts, 'DELETE', `/api/saved-hunts?huntId=${encodeURIComponent('w:colorado:sms03o1a')}`, { cookie });
    assert.equal(r.status, 200);
    r = await call(env, savedHunts, 'GET', '/api/saved-hunts', { cookie });
    assert.deepEqual(r.body.savedHunts.map((x) => x.huntId), ['oregon-2026-112']);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of quiet) console[k] = v;
  }
});

test('most tags: a range keeps both ends, and a hunt with no number is counted once', () => {
  const list = [
    w({ code: 'a', hunt_id: 'A', tags: { total: 50, resident: null, nonresident: null } }),
    w({ code: 'b', hunt_id: 'B', tags: { total: 8, resident: null, nonresident: null } }),
    w({ code: 'c', hunt_id: 'C', tags: { total: null, resident: null, nonresident: null } }),
    w({ code: 'l', hunt_id: 'L', tags: { total: null, resident: null, nonresident: null, lines: [[3, null, null], [30, null, null]] } }),
  ];
  assert.deepEqual(codes(run(list, { minTags: '6', maxTags: '10' })), ['B'], 'no line of L is between 6 and 10');
  assert.deepEqual(codes(run(list, { maxTags: '30' })), ['B', 'L']);
  const out = run(list, { minTags: '6', maxTags: '60', unpublished: true });
  assert.deepEqual(codes(out), ['A', 'B', 'C', 'L']);
  assert.deepEqual(out.left.map((x) => [x.key, x.count]), [['minTags', 1]]);
});

test('a sort turned around still keeps missing figures last', () => {
  const list = [w({ code: 'a', hunt_id: 'A', tags: { total: 50 } }), w({ code: 'b', hunt_id: 'B', tags: { total: 0 } }), w({ code: 'c', hunt_id: 'C', tags: { total: null }, season: [] })];
  const order = (over) => { const f = { ...F.emptyFilters(), ...over }; return F.searchRows(run(list, over).rows, '', F.sorterFor(f, ctx())).map((x) => x.F.code); };
  assert.deepEqual(order({ sort: 'tags' }), ['A', 'B', 'C']);
  assert.deepEqual(order({ sort: 'tags', dir: 'rev' }), ['B', 'A', 'C']);
  assert.deepEqual(order({ sort: 'season', dir: 'rev' }), ['A', 'B', 'C']);
  assert.deepEqual(order({ dir: 'rev' }), ['C', 'B', 'A']);
  assert.equal(F.parseFilters(new URLSearchParams('sort=tags&dir=rev')).dir, 'rev');
  assert.equal(F.parseFilters(new URLSearchParams('dir=x')).dir, '');
});

test('live charts count the matching hunts without their own filter; missing figures are counted, never zero', () => {
  const list = [
    w({ code: 'a', hunt_id: 'A' }),
    w({ code: 'b', hunt_id: 'B', season: [{ open: '2026-10-25', close: '2026-11-02' }], tags: { total: null } }),
    w({ code: 'c', hunt_id: 'C', season: [], species: 'moose' }),
  ];
  const f = { ...F.emptyFilters(), species: 'elk', months: [9] };
  const kept = F.applyFilters(list, f, ctx()).rows;
  assert.deepEqual(kept.map((x) => x.F.code), ['A']);
  const months = F.monthTally(F.facetRows(list, f, ctx(), ['months'], kept));
  assert.deepEqual([months.counts[8], months.counts[9], months.counts[10], months.missing], [1, 1, 1, 0], 'October keeps its count while September is picked');
  assert.deepEqual(F.monthTally(F.facetRows(list, F.emptyFilters(), ctx(), ['months'])).missing, 1);
  assert.deepEqual(F.tally(F.facetRows(list, { ...f, months: [] }, ctx(), ['species']), (x) => x.group), [{ key: 'elk', value: 2 }, { key: 'moose', value: 1 }]);
  assert.deepEqual(F.tagFigures(F.facetRows(list, F.emptyFilters(), ctx(), ['minTags', 'maxTags'])), { values: [10, 10], missing: 1 });
  assert.equal(F.facetRows(list, { ...F.emptyFilters(), code: 'b' }, ctx(), ['months']).length, 1, 'the typed code counts too');
});

test('finder and compare drawings: every column is a named button; a missing figure has words and no bar', () => {
  const months = C.monthsCard({ counts: [0, 0, 0, 0, 0, 0, 0, 0, 2778, 1, 0, 0], missing: 3 }, [10]);
  assert.match(months, /September has the most: 2,778 hunts/);
  assert.match(months, /data-key="10" aria-pressed="true"><span class="visually-hidden">October, 1 hunt</);
  assert.match(months, /3 hunts with no season dates are left out/);
  assert.deepEqual(C.tagRange(0), { minTags: '', maxTags: '5' });
  assert.deepEqual(C.tagRange(7), { minTags: '501', maxTags: '' });
  assert.match(C.tagsCard({ values: [], missing: 4 }, '', ''), /None of these hunts prints one tag number/);
  assert.match(C.tagsCard({ values: [1, 5, 9, 700], missing: 0 }, '6', '10'), /The middle hunt has 5 tags/);
  const bars = C.compareBars('Tags', '', [{ name: 'A <b>', value: 0 }, { name: 'B', value: null, text: 'Not published by X' }, { name: 'C', value: 4 }]);
  assert.equal((bars.match(/<i /g) || []).length, 2);
  assert.match(bars, /Not published by X/);
  assert.ok(!bars.includes('A <b>'));
  assert.equal(C.compareBars('Tags', '', [{ name: 'A', value: null, text: 'x' }, { name: 'B', value: 1 }]), '', 'one figure compares nothing');
  const day = (s) => Date.parse(s) / 86400000;
  assert.deepEqual([C.yearDay(day('2026-07-01')), C.yearDay(day('2027-06-30')), C.yearDay(day('2028-02-29'))], [0, 364, C.yearDay(day('2027-02-28'))]);
  assert.equal((C.strip([{ start: day('2026-12-01'), end: day('2027-01-15') }]).match(/<i /g) || []).length, 1, 'winter is one bar');
  assert.equal(C.strip([]), '');
  assert.deepEqual(F.sharedDays([{ start: 1, end: 9 }], [{ start: 5, end: 20 }, { start: 30, end: 31 }]), [{ start: 5, end: 9 }]);
  assert.deepEqual(F.sharedDays([{ start: 1, end: 4 }], [{ start: 5, end: 20 }]), []);
});

test('the browser modules run as-is in node and the browser: finder-core imports only the deadline rules and the report catalog, which import nothing', () => {
  const read = (n) => readFileSync(new URL(`../public/js/${n}`, import.meta.url), 'utf8');
  const core = read('finder-core.js');
  const catalog = read('finder-reports.js');
  const deadline = read('hunt-deadline.js');
  assert.deepEqual([...core.matchAll(/^\s*import\s.*?from '([^']+)'/gm)].map((m) => m[1]), ['./hunt-deadline.js', './finder-reports.js']);
  assert.equal((core.match(/^\s*import\s/gm) || []).length, 2);
  for (const src of [catalog, deadline]) assert.ok(!/^\s*import\s/m.test(src));
  for (const src of [core, catalog, deadline]) assert.ok(!/document\.|window\./.test(src));
  void mkdtempSync; void tmpdir; void rmSync;
});

test('Oregon seasons keep the year ODFW prints: next January is next year', () => {
  const OR = { slug: 'oregon', name: 'Oregon', agency: 'ODFW', hasPoints: true };
  const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  const of = (text, year = 2027) => F.fromAppHunt({ id: 'x', huntCode: 'x', year, details: { seasonDatesText: text } }, OR).ranges.map((r) => [iso(r.start), iso(r.end)]);
  assert.deepEqual(of('Jan. 1 - Jan. 31, 2028'), [['2028-01-01', '2028-01-31']]);
  assert.deepEqual(of('Dec. 1 - Jan. 31, 2028'), [['2027-12-01', '2028-01-31']]);
  assert.deepEqual(of('Aug. 29 - Sep. 27'), [['2027-08-29', '2027-09-27']]);
  assert.deepEqual(of('Dec. 1 - Dec. 31; Jan. 1 - Mar. 31, 2028'), [['2027-12-01', '2027-12-31'], ['2028-01-01', '2028-03-31']]);
  assert.deepEqual(of('Jan. 1 - Jan. 31, 2027', 2026), [['2027-01-01', '2027-01-31']]);
  // Every Oregon hunt reads as the calendar's own reader does (written apart, public/js/calendar-core.js).
  let n = 0;
  for (const h of loadHunts('oregon')) {
    const mine = F.fromAppHunt(h, OR).ranges;
    const theirs = oregonRanges(h.details.seasonDatesText, h.year);
    if (!theirs.length) continue;
    assert.deepEqual(mine, theirs, `${h.huntCode} ${h.details.seasonDatesText}`);
    n += 1;
  }
  assert.ok(n > 600, `${n} hunts`);
});

test('resident and nonresident tags are the hunt year’s own', () => {
  const OR = { slug: 'oregon', name: 'Oregon', agency: 'ODFW', hasPoints: true };
  const t = (d, year = 2027) => F.fromAppHunt({ id: 'x', huntCode: 'x', year, details: d }, OR).tags;
  assert.deepEqual(t({ tagsAuthorized2026: 5, tagsAuthorized2027: 9, residentTags2026: 4, residentTags2027: 8, nonResidentTags2027: 1 }), { total: 9, R: 8, NR: 1 });
  assert.deepEqual([t({ residentTags2026: 4 }).R, t({ residentTags2026: 4 }, 2026).R], [null, 4]);
});
