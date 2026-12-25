// Hunts made of several hunts.json lines (docs/WESTERN-DATA.md "Several lines, one hunt"): the importer's
// mergeLines / mergeDraws / whole-hunt lines (scripts/sync-western-data.mjs), the hunt page
// (src/western-hunt-render.mjs), the Hunt Finder rows (src/western-emit.mjs, src/finder-emit.mjs,
// public/js/finder-core.js). Rule (CLAUDE.md): a hunt listed under several units gets one whole-hunt figure: the
// agency's own whole-hunt figure when the data has one, otherwise each line's value with its unit or area. Never a
// sum, never one line picked for all.
// The first tests use fixture lines (shaped like the agencies' records, not agency data); the last ones read the
// imported cache, when it is there, and check the cases the second reads of 2026-12-24 found.
// Run: node --test tests/western-merge.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { isWholeHuntLine, kindOf, mergeDraws, mergeLines, wholeHuntOf, wholeHuntPrinted } from '../scripts/sync-western-data.mjs';
import { huntPageParts, seasonSummary, tagsSummary, kindLabel } from '../src/western-hunt-render.mjs';
import { huntFinderRow } from '../src/western-emit.mjs';
import { finderOpen, finderPaidRow, pointLevel } from '../src/finder-emit.mjs';
import { westernManifest, westernPaid, westernState, WESTERN_CACHE_DIR } from '../src/western-data.mjs';
import { WESTERN_SLUGS } from '../src/western-slugs.mjs';
import * as F from '../public/js/finder-core.js';

const SITE = { url: 'https://hunt-plan.pages.dev', routes: ['/'], speciesPages: {} };
const META = (over = {}) => ({ slug: 'montana', st: 'MT', name: 'Montana', agency: 'Montana Fish, Wildlife & Parks', agencyShort: 'FWP', agencyUrl: 'https://fwp.mt.gov', unitTerm: 'Hunting district', sources: {}, ...over });
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

const line = (over) => ({
  _ref: 'hunts.json#0', state: 'MT', year: 2026, hunt_id: '210-03', name: 'Elk B License', species: 'elk', units: ['210'], area_text: 'HD 210',
  weapon: 'any legal weapon', season_dates: [{ open: '2026-08-15', close: '2026-10-23', text: 'Aug 15-Oct 23' }], bag_limit: 'Antlerless Elk',
  season_type: 'controlled', tags_total: 300, tags_resident: null, tags_nonresident: null, closed_to_nonresidents: false, youth: null, draws: [], extra: {}, ...over,
});

/** A public hunt as the importer writes it, from fixture lines. */
function hunt(lines, over = {}) {
  const m = mergeLines(lines);
  return {
    code: 'x', hunt_id: lines[0].hunt_id, year: lines[0].year, name: lines[0].name, species: lines[0].species, units: m.units, weapon: m.weapon, weapons: m.weapons,
    season_dates: lines.flatMap((l) => l.season_dates || []), bag_limit: lines[0].bag_limit, season_type: lines[0].season_type,
    kind: lines[0].season_type === 'controlled' ? 'draw' : 'general', kinds: m.kinds, tags_total: m.tags[0], tags_resident: m.tags[1], tags_nonresident: m.tags[2],
    tags_basis: m.tagsBasis, tags_as_printed: m.tagsAsPrinted, closed_to_nonresidents: lines[0].closed_to_nonresidents, youth: null, draws: mergeDraws(lines),
    current: true, residency: { R: true, NR: true, combined: false }, odds: [], lines, otherYears: [], features: null,
    wholeHunt: m.whole ? wholeHuntOf(m.whole.line, 'hunts.json#9', 'this hunt') : null, ...over,
  };
}
const page = (h, meta = META(), draws = []) => text(huntPageParts({ site: SITE, meta, hunt: h, draws }).body);

// ------------------------------------------------------------------ importer

test('one line: its own values, unchanged (a unit the agency prints twice stays twice: Utah BR1000)', () => {
  const units = ['Beaver', 'Chalk Creek/East Canyon/Morgan-South Rich', 'Book Cliffs', 'Chalk Creek/East Canyon/Morgan-South Rich'];
  const m = mergeLines([line({ units, weapon: 'archery', tags_total: 12 })]);
  assert.deepEqual(m.units, units);
  assert.equal(m.weapon, 'archery');
  assert.deepEqual(m.tags, [12, null, null]);
  assert.equal(m.tagsBasis, 'line');
});

test('several lines with different tags (Montana 210-03): no figure picked, each line kept', () => {
  const lines = [
    line({ _ref: 'hunts.json#157', units: ['210'], tags_total: 300 }),
    line({ _ref: 'hunts.json#158', units: ['210'], tags_total: 300, weapon: 'any legal weapon / heritage muzzleloader' }),
    line({ _ref: 'hunts.json#168', units: ['211'], area_text: 'HD 211', tags_total: 200 }),
  ];
  const m = mergeLines(lines);
  assert.deepEqual(m.tags, [null, null, null]);
  assert.equal(m.tagsBasis, 'by_line');
  assert.deepEqual(m.units, ['210', '211']);
  assert.deepEqual(m.weapons, ['any legal weapon', 'any legal weapon / heritage muzzleloader']);
  assert.equal(m.weapon, 'any legal weapon; any legal weapon / heritage muzzleloader');
  const h = hunt(lines);
  const t = page(h);
  assert.match(t, /2026 tags Differs by line: 300 \/ 200/);
  assert.match(t, /Tags by line/);
  assert.match(t, /HD 210 · Aug 15, 2026 – Oct 23, 2026 300/);
  assert.match(t, /HD 211 · Aug 15, 2026 – Oct 23, 2026 200/);
  assert.doesNotMatch(t, /are for the whole hunt/, 'no claim of one whole-hunt figure');
  assert.match(t, /Weapons any legal weapon; any legal weapon \/ heritage muzzleloader/);
  assert.equal(tagsSummary(h), '300 / 200 (differs by line)');
  // Same tags on every line: that figure ("same").
  const same = mergeLines([line({ tags_total: 50 }), line({ units: ['211'], tags_total: 50 })]);
  assert.deepEqual([same.tags, same.tagsBasis], [[50, null, null], 'same']);
});

test('weapons on every line: the Hunt Finder weapon filter matches any of them (Montana 007-00-elk)', () => {
  const lines = [line({ weapon: 'archery' }), line({ weapon: 'any legal weapon' }), line({ weapon: 'any legal weapon / heritage muzzleloader' })];
  const row = huntFinderRow(hunt(lines));
  assert.equal(row.weapon, 'archery; any legal weapon; any legal weapon / heritage muzzleloader');
  const Fr = F.fromWesternRow(row, { agency: 'FWP', deadlines: {} }, { slug: 'montana', name: 'Montana', agency: 'FWP', hasPoints: true });
  for (const want of ['archery', 'rifle', 'muzzleloader']) {
    const f = { ...F.emptyFilters(), weapons: [want] };
    assert.equal(F.applyFilters([Fr], f, { today: '2026-12-24', entitled: () => false, paid: () => null }).rows.length, 1, `matches ${want}`);
  }
});

test('a general line and a drawn line under one hunt number stay apart (New Mexico ANT-2-212)', () => {
  const lines = [
    line({ state: 'NM', hunt_id: 'ANT-2-212', species: 'pronghorn', units: ['41'], area_text: 'Unit 41', weapon: 'bow', season_type: 'general', tags_total: 3,
      extra: { licence_type: 'private-land only pronghorn licence (not drawn)' }, quota: { kind: 'first_come_cap', number: 3, plain_words: 'This private-land hunt code is limited to 3 licences, sold over the counter (not drawn).' } }),
    line({ state: 'NM', hunt_id: 'ANT-2-212', species: 'pronghorn', units: ['41'], area_text: 'Unit 41', weapon: 'bow', season_type: 'controlled', tags_total: 28,
      extra: { licence_type: 'public draw licence' }, quota: { kind: 'permit_quota', number: 28, plain_words: '28 licences in the draw for this hunt code.' } }),
  ];
  const h = hunt(lines);
  assert.deepEqual(h.kinds, ['general', 'draw']);
  assert.equal(h.tags_total, null);
  const t = page(h, META({ slug: 'new-mexico', name: 'New Mexico', agencyShort: 'NMDOW', unitTerm: 'Unit' }));
  assert.match(t, /Hunt type General season and Draw/);
  assert.match(t, /General season: private-land only pronghorn licence \(not drawn\) · Unit 41 · Aug 15, 2026 – Oct 23, 2026 3 /);
  assert.match(t, /Drawn: public draw licence · Unit 41 · Aug 15, 2026 – Oct 23, 2026 28 /);
  assert.match(t, /limited to 3 licences, sold over the counter/);
  assert.match(t, /28 licences in the draw/);
  // Hunt Finder: either kind filter finds it; the tag filter reads each line's own figure.
  const row = huntFinderRow(h);
  assert.deepEqual(row.kinds, ['general', 'draw']);
  assert.deepEqual(row.tags, { total: null, resident: null, nonresident: null, lines: [[3, null, null], [28, null, null]] });
  const Fr = F.fromWesternRow(row, { agency: 'NMDOW', deadlines: {} }, { slug: 'new-mexico', name: 'New Mexico', agency: 'NMDOW', hasPoints: false });
  const c = { today: '2026-12-24', entitled: () => false, paid: () => null };
  for (const kind of ['draw', 'general']) assert.equal(F.applyFilters([Fr], { ...F.emptyFilters(), kind }, c).rows.length, 1, kind);
  assert.equal(F.applyFilters([Fr], { ...F.emptyFilters(), minTags: '20' }, c).rows.length, 1, 'the drawn line has 28');
  assert.equal(F.applyFilters([Fr], { ...F.emptyFilters(), minTags: '30' }, c).rows.length, 0, 'no line has 30 (3 + 28 is not added up)');
});

test('whole-hunt lines: the agency\'s printed total is the figure; a total the export added up is never shown', () => {
  const nvTotal = line({ state: 'NV', hunt_id: '2151', tags_total: 2222, tags_resident: 2222, area_text: 'all unit groups of Hunt 2151', source: { file: 'q.pdf', page: 2, line: 'TOTAL 2,222' },
    extra: { is_whole_hunt_total: true, total_printed_by_agency: true } });
  const nvNoTotal = line({ state: 'NV', hunt_id: '7251', tags_total: 2, extra: { is_whole_hunt_total: true, total_printed_by_agency: false, total_source: 'not printed by the agency; this figure is the sum of the unit group lines, added by the loader' },
    quota: { kind: 'none_printed', plain_words: 'NDOW prints no TOTAL line for hunt 7251; its tags are the quotas printed on its unit group lines.' } });
  const nmWhole = line({ state: 'NM', hunt_id: 'BHS-1-201', tags_total: 24, extra: { is_whole_hunt_total: true, computed: 'tags_total is the sum of the 14 hunt-area lines printed under this hunt code; the booklet prints no total' } });
  assert.equal(isWholeHuntLine(nvTotal), true);
  assert.equal(isWholeHuntLine(line({})), false);
  assert.equal(wholeHuntPrinted(nvTotal), true);
  assert.equal(wholeHuntPrinted(nvNoTotal), false);
  assert.equal(wholeHuntPrinted(nmWhole), false);
  assert.equal(wholeHuntOf(nvNoTotal, 'hunts.json#1', 'hunt number').tags_total, null, 'the sum is not carried');

  // New Mexico BHS-1-201: area lines plus a whole-code line whose figure is a sum → each area's figure, no 24.
  const areas = [line({ hunt_id: 'BHS-1-201', area_text: 'GMUs 6A and 6C (Jemez)', units: ['6A', '6C'], tags_total: 2 }), line({ hunt_id: 'BHS-1-201', area_text: 'GMU 45 (Pecos)', units: ['45'], tags_total: 5 })];
  const h = hunt([...areas, nmWhole]);
  assert.equal(h.tags_basis, 'by_line');
  assert.equal(h.tags_total, null);
  const t = page(h, META({ slug: 'new-mexico', name: 'New Mexico', agencyShort: 'NMDOW' }));
  assert.match(t, /prints no total for the whole hunt/);
  assert.match(t, /GMUs 6A and 6C \(Jemez\) · Aug 15, 2026 – Oct 23, 2026 2 /);
  assert.match(t, /GMU 45 \(Pecos\) · Aug 15, 2026 – Oct 23, 2026 5 /);
  assert.doesNotMatch(t, /\b24\b/, 'the added-up 24 is not shown');

  // A printed whole-hunt line among the lines: that is the hunt's figure.
  const withTotal = hunt([areas[0], areas[1], { ...nvTotal, hunt_id: 'BHS-1-201' }]);
  assert.deepEqual([withTotal.tags_total, withTotal.tags_basis], [2222, 'whole']);
  assert.match(page(withTotal), /2026 tags 2,222 \(whole hunt\)/);

  // Nevada: the TOTAL line of a hunt number is shown on each unit group's page, beside the group's own tags.
  const group = hunt([line({ state: 'NV', hunt_id: '2151', units: ['011'], tags_total: 35, tags_resident: 35 })], {
    wholeHunt: wholeHuntOf(nvTotal, 'hunts.json#35', 'hunt number', [{ _ref: 'odds.json#70', residency: 'R', no_odds_reason: 'Whole-hunt total line of Hunt 2151: NDOW draws each unit group separately.' }]),
  });
  const g = page(group, META({ slug: 'nevada', name: 'Nevada', agencyShort: 'NDOW' }));
  assert.match(g, /2026 tags 35 /);
  assert.match(g, /Whole hunt 2151 NDOW draws each unit group of hunt 2151 separately\. The tags above are this unit group's\./);
  assert.match(g, /Whole hunt 2151, 2026 tags 2,222/);
  assert.match(g, /TOTAL 2,222/);
  assert.match(g, /No odds for the whole-hunt total: Whole-hunt total line of Hunt 2151/);
  const g2 = page(hunt([line({ state: 'NV', hunt_id: '7251', tags_total: 2 })], { wholeHunt: wholeHuntOf(nvNoTotal, 'hunts.json#595', 'hunt number') }), META({ slug: 'nevada', name: 'Nevada', agencyShort: 'NDOW' }));
  assert.match(g2, /NDOW prints no total for the whole hunt\./);
  assert.match(g2, /NDOW prints no TOTAL line for hunt 7251/);
});

test('unlimited hunts show the agency\'s word, not "Not published" (New Mexico "Unlimited", Montana "UNL")', () => {
  const nm = hunt([line({ tags_total: null, quota: { kind: 'unlimited', number: null, number_as_printed: 'Unlimited', plain_words: 'NMDOW prints Unlimited.' } })]);
  assert.equal(nm.tags_as_printed, 'Unlimited');
  assert.match(page(nm), /2026 tags Unlimited /);
  assert.doesNotMatch(page(nm), /Why some numbers are missing: Tags/);
  assert.equal(tagsSummary(nm), 'Unlimited');
  assert.equal(huntFinderRow(nm).tags.printed, 'Unlimited');
  const mt = hunt([line({ tags_total: null, quota: { kind: 'unlimited', printed: 'UNL' } })]);
  assert.match(page(mt), /2026 tags UNL \(unlimited\) /);
  // Not when only one residency is unlimited or a number is printed; not for other quota kinds.
  assert.equal(hunt([line({ tags_total: null, quota: { kind: 'unlimited', number_as_printed: null } })]).tags_as_printed, null);
  assert.equal(hunt([line({ tags_total: null, quota: { kind: 'none_printed', number_as_printed: 'Unlimited' } })]).tags_as_printed, null);
  assert.equal(hunt([line({ tags_total: null, quota: { kind: 'unlimited', printed: 'Male Quota - | Overall Quota UNL' } })]).tags_as_printed, null);
});

test('draws: a line that lists one draw twice with its own notes keeps both (Wyoming 001-GEN spring 2027)', () => {
  const a = { draw_id: 'WY-R-TURKEY-SPRING-2027', application_code: null, null_reason: 'not out yet' };
  const b = { draw_id: 'WY-R-TURKEY-SPRING-2027', application_code: null, null_reason: 'not out yet', choice_note: 'The general license may also be applied for in the initial drawing.' };
  assert.deepEqual(mergeDraws([line({ draws: [a, b] }), line({ draws: [a] })]), [a, b], 'both kept; an identical entry once');
});

// ------------------------------------------------------------------ season tables

test('season rows keep their zone; zones with the same dates are not merged (California C)', () => {
  const sd = [
    { open: '2026-09-19', close: '2026-10-18', text: 'Sep 19 - Oct 18', season: 'general', unit: 'C1' },
    { open: '2026-09-19', close: '2026-10-25', text: 'Sep 19 - Oct 25', season: 'general', unit: 'C2' },
    { open: '2026-09-19', close: '2026-10-25', text: 'Sep 19 - Oct 25', season: 'general', unit: 'C3' },
  ];
  const h = hunt([line({ state: 'CA', hunt_id: 'C', season_dates: sd, units: ['C1', 'C2', 'C3'] })]);
  assert.equal(seasonSummary(h), 'C1: Sep 19, 2026 – Oct 18, 2026; C2: Sep 19, 2026 – Oct 25, 2026; C3: Sep 19, 2026 – Oct 25, 2026');
  const t = page(h, META({ slug: 'california', name: 'California', agencyShort: 'CDFW', unitTerm: 'Zone' }));
  assert.match(t, /Zone Season Dates Weapon As printed C1 general/);
  assert.match(t, /C2 general Sep 19, 2026 – Oct 25, 2026 — Sep 19 - Oct 25 C3 general Sep 19, 2026 – Oct 25, 2026/);
});

test('an opening given as a rule shows the agency\'s words, never the close date alone (California bear)', () => {
  const sd = [
    { open: '2026-08-15', close: '2026-09-06', text: 'Archery bear season … runs through September 6, 2026.', season: 'archery' },
    { open: null, close: '2026-12-27', season: 'general', open_rule: 'Opens on the opening day of the general deer season (extra.regulation_season_text).',
      text: 'The general season for black bears opens with the general deer hunting seasons in deer zones A, B, C, D and extends through December 27, 2026.' },
  ];
  const h = hunt([line({ state: 'CA', hunt_id: 'BEAR-NORTHERN-CALIFORNIA', season_dates: sd })]);
  const s = seasonSummary(h);
  assert.match(s, /opens with the general deer hunting seasons in deer zones A, B, C, D and extends through December 27, 2026$/);
  assert.doesNotMatch(s, /; Dec 27, 2026/);
  const t = page(h, META({ slug: 'california', name: 'California', agencyShort: 'CDFW' }));
  assert.match(t, /Opening as printed – Dec 27, 2026/);
  assert.doesNotMatch(t, /extra\.regulation_season_text/, 'HuntPlan field names stay off the page');
});

// ------------------------------------------------------------------ Hunt Finder

test('blank "closed to nonresidents" means not stated: only an agency draw for residents makes it not open (Alaska CC001)', () => {
  const draws = new Map([['AK-2027-CSH', { draw_id: 'AK-2027-CSH', residency: 'R' }], ['BOTH', { draw_id: 'BOTH', residency: 'both' }]]);
  assert.deepEqual(finderOpen({ closed_to_nonresidents: null, draws: [] }, draws), { R: true, NR: null }, 'blank, no draw: not stated');
  assert.deepEqual(finderOpen({ closed_to_nonresidents: null, draws: [{ draw_id: 'UNKNOWN' }] }, draws), { R: true, NR: true }, 'draw not in the file: not closed');
  assert.deepEqual(finderOpen({ closed_to_nonresidents: null, draws: [{ draw_id: 'BOTH' }] }, draws), { R: true, NR: true });
  assert.deepEqual(finderOpen({ closed_to_nonresidents: null, draws: [{ draw_id: 'AK-2027-CSH' }] }, draws), { R: true, NR: false }, 'the agency lists the draw for residents');
  const h = hunt([line({ state: 'AK', hunt_id: 'CC001', closed_to_nonresidents: null, draws: [{ draw_id: 'AK-2027-CSH', application_code: 'CC001' }] })]);
  const t = page(h, META({ slug: 'alaska', name: 'Alaska', agencyShort: 'ADF&G' }), [...draws.values()]);
  assert.match(t, /Who can apply Alaska residents only \(the agency lists this hunt's draw for residents\)/);
  assert.doesNotMatch(t, /Closed to nonresidents Yes/);
});

test('paid finder rows: no odds year stays null; a point level printed as text is read without changing it (Wyoming)', () => {
  assert.equal(pointLevel(7), 7);
  assert.equal(pointLevel('7'), 7);
  assert.equal(pointLevel(' 12 '), 12);
  assert.equal(pointLevel('< 10'), null);
  assert.equal(pointLevel(null), null);
  const row = finderPaidRow({ odds: [
    { residency: 'NR', pool: null, year: 2026, odds_year: 2026, lowest_point_level_drawn: '1', by_point_level: [] },
    { residency: 'R', pool: null, year: 2026, odds_year: 2026, lowest_point_level_drawn: '< 10', by_point_level: [] },
    { residency: 'R', pool: 'random', year: 2026, odds_year: null, no_odds_reason: 'No drawing: sold over the counter.', by_point_level: [] },
  ], features: null });
  assert.deepEqual(row.o.map((o) => [o.y, o.low, o.lowp]), [[2026, 1, undefined], [2026, null, '< 10'], [null, null, undefined]]);
  const view = F.westernPaidView(row, { agency: 'WGFD', hasPoints: true });
  assert.deepEqual(view.low('nonresident'), { value: 1, year: 2026 });
  const r = view.low('resident');
  assert.equal(r.printed, '< 10');
  assert.ok(r.skip, 'text is shown as printed, never compared as a number');
});

// ------------------------------------------------------------------ the imported data (when the cache is there)

const manifest = westernManifest();
const haveCache = !!manifest && WESTERN_SLUGS.every((slug) => existsSync(join(WESTERN_CACHE_DIR(), slug, 'hunts.pub.json')));
const skipData = haveCache ? false : 'western cache missing (run scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout>)';
const get = (slug, code) => westernState(slug).hunts.find((h) => h.code === code);

test('imported data: the merged pages found by the second reads', { skip: skipData }, () => {
  const mt = get('montana', '210-03');
  assert.equal(mt.tags_basis, 'by_line');
  assert.deepEqual([...new Set(mt.lines.map((l) => l.tags_total))].sort(), [200, 300]);
  const elk = get('montana', '007-00-elk');
  assert.ok(elk.weapons.length > 1 && elk.weapons.includes('any legal weapon'), '007-00-elk lists every weapon');
  for (const h of westernState('montana').hunts) for (const l of h.lines) assert.ok(h.weapon === l.weapon || (h.weapons || []).includes(l.weapon) || l.weapon == null, `${h.code}: ${l.weapon}`);

  const nm = westernState('new-mexico');
  // A hunt number with a general line and a drawn line names both kinds; the agency's files decide which hunts those are.
  for (const h of nm.hunts) assert.deepEqual([...(h.kinds || [h.kind])].sort(), [...new Set(h.lines.map((l) => kindOf(l.season_type)))].sort(), `${h.code}: kinds of its lines`);
  for (const code of ['bhs-1-201', 'bhs-1-202', 'bhs-2-203', 'bhs-1-204']) {
    const h = get('new-mexico', code);
    assert.ok(h.wholeHunt && h.wholeHunt.scope === 'this hunt' && h.wholeHunt.printed === false, `${code}: whole-code line kept, its figure is an added-up one`);
    if (h.tags_basis !== 'same') assert.equal(h.tags_total, null, `${code}: no area's figure shown as the whole code's`);
  }
  assert.ok(nm.hunts.filter((h) => h.tags_as_printed && /^unlimited$/i.test(h.tags_as_printed)).length >= 52, 'New Mexico Unlimited hunts');

  const nv = westernState('nevada');
  const wholeRefs = new Set(nv.hunts.map((h) => h.wholeHunt && h.wholeHunt._ref).filter(Boolean));
  assert.equal(wholeRefs.size, nv.unattachedLines.length, 'every Nevada TOTAL line is on its hunt number\'s pages');
  assert.equal(get('nevada', '2151-011').wholeHunt.tags_total, 2222);

  const br = get('utah', 'br1000');
  assert.deepEqual(br.units, br.lines[0].units, 'Utah BR1000 units as the agency prints them');
  assert.equal(br.units.length, 30);

  const tk = westernState('wyoming').hunts.filter((h) => h.species === 'wild turkey' && h.lines.length === 1 && h.lines[0].draws?.length);
  assert.ok(tk.length, 'Wyoming turkey hunts with draws');
  for (const h of tk) assert.equal(h.draws.length, h.lines[0].draws.length, `${h.code} keeps every draw entry`);
});

test('imported data: paid finder rows keep a null odds year and Wyoming\'s printed point levels', { skip: skipData }, () => {
  for (const slug of ['california', 'nevada', 'wyoming']) {
    const paid = westernPaid(slug);
    for (const [code, ph] of Object.entries(paid.hunts)) {
      const row = finderPaidRow(ph);
      ph.odds.forEach((o, i) => {
        assert.equal(row.o[i].y, o.odds_year ?? null, `${slug} ${code}: y`);
        const v = o.lowest_point_level_drawn;
        if (v === null || v === undefined) return;
        if (typeof v === 'number' || /^\s*\d+\s*$/.test(v)) assert.equal(row.o[i].low, Number(v), `${slug} ${code}: low`);
        else assert.equal(row.o[i].lowp, String(v).trim(), `${slug} ${code}: lowp`);
      });
    }
  }
});

test('kindLabel names both kinds of a two-kind hunt', () => {
  assert.equal(kindLabel({ kinds: ['general', 'draw'] }), 'General season and Draw');
  assert.equal(kindLabel({ kind: 'draw', kinds: ['draw'] }), 'Draw');
});
