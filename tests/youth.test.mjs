// Youth hunts: what the Hunt Finder and /youth/hunts/ list, the ages, ODFW's First Time Youth rule, and the price and program
// comparison on /youth/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as F from '../public/js/finder-core.js';
import { finderYouthAges, finderYouthDays } from '../src/finder-emit.mjs';
import { huntFinderRow } from '../src/western-emit.mjs';
import { LIKE_OREGON, PRICES, amounts, cardId, likeOregon, priceTable } from '../src/youth-compare.mjs';
import { idahoBirdHunts, youthCounts, youthHuntsPage } from '../src/youth-hunts.mjs';
import { programs } from '../src/program-pages.mjs';
import { finderStates } from '../src/finder-states.mjs';
import { WESTERN_CACHE_DIR, westernState } from '../src/western-data.mjs';
import { LIVE_STATES } from '../src/states.mjs';
import { createOregonPack } from '../engine/tools/oregon-pack.js';

const skip = existsSync(`${WESTERN_CACHE_DIR()}/utah/hunts.pub.json`) ? false : 'western data not imported';
const pack = (slug, year) => JSON.parse(readFileSync(new URL(`../data/states/${slug}/${year}.json`, import.meta.url), 'utf8')).hunts;
const OR = { slug: 'oregon', name: 'Oregon', agency: 'ODFW', hasPoints: true };
const row = (over) => F.fromWesternRow({ code: 'a', hunt_id: 'A', name: 'n', species: 'deer', units: [], season: [], tags: {}, year: 2026, current: true, youthOnly: false, ...over }, { st: 'UT' }, { slug: 'utah', name: 'Utah' });
const run = (list, f) => F.applyFilters(list, { ...F.emptyFilters(), ...f }, { today: '2026-12-27' });
const codes = (r) => r.rows.map((x) => x.F.code).join('');

test('the youth choices: every youth hunt, youth-only, youth days, and never an adult hunt', () => {
  const list = [row({ hunt_id: 'O', youthOnly: true, ya: [12, 17] }), row({ hunt_id: 'D', yd: 1 }), row({ hunt_id: 'X' }), row({ hunt_id: 'U', youthOnly: null })];
  assert.equal(codes(run(list, { youth: 'any' })), 'OD');
  assert.equal(codes(run(list, { youth: 'only' })), 'O');
  assert.equal(codes(run(list, { youth: 'days' })), 'D');
  assert.equal(codes(run(list, { youth: 'first' })), '');
  assert.equal(codes(run(list, { youth: 'quiet' })), 'DXU');
  assert.equal(codes(run(list, { youth: 'all' })), 'ODXU');
});

test('age: only beside a youth choice, from the ages printed, and a hunt with none is counted as left out', () => {
  const list = [row({ hunt_id: 'A', youthOnly: true, ya: [12, 17] }), row({ hunt_id: 'B', youthOnly: true, ya: [null, 15] }), row({ hunt_id: 'C', youthOnly: true })];
  assert.equal(codes(run(list, { youth: 'only', age: '9' })), 'B');
  assert.equal(codes(run(list, { youth: 'only', age: '16' })), 'A');
  assert.equal(run(list, { youth: 'only', age: '12' }).left[0].count, 1);
  assert.equal(codes(run(list, { youth: 'only', age: '12', unpublished: true })), 'ABC');
  assert.equal(codes(run([row({ hunt_id: 'X' })], { age: '9' })), 'X', 'no youth choice: the age is not read');
  const q = F.filtersToParams({ ...F.emptyFilters(), youth: 'any', age: '13' });
  assert.deepEqual([F.parseFilters(q).youth, F.parseFilters(q).age], ['any', '13']);
  assert.equal(F.parseFilters(new URLSearchParams('age=40')).age, '');
});

test('youth days are read from the agency’s own words, and a pointer to another hunt is not one', () => {
  const h = (over) => ({ code: 'a', hunt_id: 'A', species: 's', units: [], season_dates: [], youth: { youth_only: false }, ...over });
  assert.equal(finderYouthDays(h({ name: 'Youth, Veteran & Active Military Waterfowl: Western Zone' })), true);
  assert.equal(finderYouthDays(h({ name: 'Hensley Lake - Junior Req (PM)' })), true);
  assert.equal(finderYouthDays(h({ season_dates: [{ open: '2026-09-26', close: '2026-09-27', text: 'Sept. 26 - Sept. 27', season: 'youth waterfowl season' }] })), true);
  assert.equal(finderYouthDays(h({ season_dates: [{ open: '2026-11-01', close: '2026-11-30', text: 'Nov. 1 - Nov. 30', limitations: 'Any pheasant (Youth Hunt-Refer to Section 7)' }] })), false);
  const only = h({ name: 'Youth elk', youth: { youth_only: true, min_age: null, max_age: 17 } });
  assert.equal(finderYouthDays(only), false, 'a youth-only hunt has its own mark');
  assert.deepEqual(finderYouthAges(only), [null, 17]);
  assert.deepEqual(huntFinderRow({ ...only, draws: [], lines: [], features: null, residency: {}, tags_basis: 'line' }).ya, [null, 17]);
});

test('First Time Youth: ODFW’s printed minimums, in the finder and in the planner tool alike', () => {
  const d = (series, bagLimit, tags, species) => ({ tags, bagLimit, details: { series, bagLimit, species, isControlled: true, tagsAuthorized2027: tags } });
  const cases = [
    [d('100', 'One buck with visible antler', 200, 'Buck Deer'), false], [d('100', 'One buck with visible antler', 201, 'Buck Deer'), true],
    [d('200', 'One antlerless elk', 50, 'Elk'), false], [d('200', 'One antlerless elk', 51, 'Elk'), true],
    [d('200', 'One bull elk', 900, 'Elk'), false], [d('200', 'One elk', 900, 'Elk'), false],
    [d('600', 'One antlerless deer', 50, 'Antlerless Deer'), false], [d('600', 'One antlerless deer', 51, 'Antlerless Deer'), true],
    [d('400', 'One buck pronghorn', 500, 'Pronghorn'), false],
  ];
  const tool = createOregonPack({ hunts: [] });
  for (const [h, want] of cases) {
    assert.equal(F.firstTimeYouth(h), want, `${h.details.series} ${h.bagLimit} ${h.tags}`);
    assert.equal(tool.isPreferencePointTagCandidate(h.details), want, `tool: ${h.details.series} ${h.bagLimit} ${h.tags}`);
  }
  const list = pack('oregon', 2027).map((h) => F.fromAppHunt(h, OR));
  const by = (s) => list.filter((x) => x.first && x.raw.details.series === s).length;
  assert.deepEqual([by('100'), by('200'), by('600')], [70, 54, 33]);
  assert.equal(codes(run(list.slice(0, 400), { youth: 'first', age: '9' })), '', 'the tag starts at 12');
});

test('mentored points: one a year from 9 through 15, and still good after 18', () => {
  const t = createOregonPack({ hunts: [] });
  const elk = { series: '200', species: 'Elk' };
  assert.equal(t.projectedMentorPoints({ youthHunter: true, age: '8', mentorPoints: '' }, 2026, 2040), 7);
  assert.equal(t.projectedMentorPoints({ youthHunter: true, age: '15', mentorPoints: '6' }, 2026, 2030), 6);
  assert.equal(t.canUseMentorPointsForHunt(elk, { youthHunter: true, age: '19' }, 2026, 2026), true);
});

test('every price names a cost the agency’s list has, and a youth never pays more than the adult beside them', { skip }, () => {
  assert.deepEqual(PRICES.map((p) => p[0]).sort(), LIVE_STATES.map((s) => s.slug).sort());
  for (const [slug, , rows] of PRICES) {
    const by = amounts(slug);
    assert.ok(by, slug);
    for (const [what, sides] of rows) for (const [adult, youth] of Object.values(sides)) {
      for (const id of [adult, youth]) if (id && id !== 'none needed') assert.equal(typeof by.get(id), 'number', `${slug} ${what}: ${id}`);
      if (by.has(youth)) assert.ok(by.get(youth) <= by.get(adult), `${slug} ${what}`);
    }
  }
  const html = priceTable();
  assert.match(html, /\$506\.92<\/td><td data-label="Nonresident, youth"><strong>\$130\.07/, 'Colorado nonresident deer');
  assert.match(html, /\$351\.75<\/td><td data-label="Nonresident, youth"><strong>\$176\.75/, 'Idaho nonresident deer');
});

test('every program named beside Oregon’s is a record with its own card', () => {
  const states = LIVE_STATES.map((s) => ({ slug: s.slug, name: s.name }));
  for (const [id, , , list] of LIKE_OREGON) for (const [slug, name] of list) assert.ok(programs(slug).youth.some((e) => e.name === name), `${id}: ${slug} ${name}`);
  for (const s of states) {
    const ids = ['access', 'youth'].flatMap((t) => [programs(s.slug)[t].map((e) => cardId(e.name))]);
    for (const l of ids) assert.equal(new Set(l).size, l.length, `${s.slug}: two cards share an address`);
  }
  assert.match(likeOregon(states), /href="\/idaho\/youth\/#p-hunting-passport/);
});

test('/youth/hunts/ counts the hunts its own search lists, state by state', { skip }, () => {
  const packs = { oregon: pack('oregon', 2027), idaho: pack('idaho', 2026) };
  const all = finderStates(LIVE_STATES, { huntCount: (slug) => (packs[slug] || []).length });
  assert.equal(all.length, 12);
  const states = all.map((s) => ({ ...s, youth: youthCounts(s, (slug) => packs[slug]) }));
  for (const s of states) {
    const st = s.source === 'western' ? westernState(s.slug) : null;
    const list = st ? st.hunts.filter((h) => h.current !== false).map((h) => F.fromWesternRow(huntFinderRow(h, new Map(), { slug: s.slug, planner: st.plannerPublic }), { st: st.st }, s)) : packs[s.slug].map((h) => F.fromAppHunt(h, s));
    assert.deepEqual(['only', 'days'].map((youth) => run(list, { youth }).rows.length), [s.youth.only, s.youth.days], s.slug);
    assert.ok(s.youth.only > 0, `${s.slug} has youth-only hunts`);
  }
  const p = youthHuntsPage(states);
  assert.match(p.body, /data-youth data-states/);
  assert.deepEqual(idahoBirdHunts().map((h) => h.species).sort(), ['pheasant', ...Array(7).fill('turkey'), 'waterfowl']);
  console.log(states.map((s) => `${s.slug} ${s.youth.only}+${s.youth.days}`).join(', '));
});
