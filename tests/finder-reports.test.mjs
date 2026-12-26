// The Hunt Finder's report filters (src/finder-reports.mjs, public/js/finder-reports.js) against the state files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wyomingHarvest } from '../src/wyoming-harvest.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { appReports, idahoPublicShare, westernFacts, westernGrades, westernReports, wildernessByUnit } from '../src/finder-reports.mjs';
import { finderPaidRow } from '../src/finder-emit.mjs';
import { REPORTS, REPORT_GROUPS, reportFits, reportWords, rangeWords } from '../public/js/finder-reports.js';
import { activeReportWords, applyFilters, emptyFilters, filtersToParams, fromWesternRow, parseFilters, seasonDays, sorterFor, westernPaidView } from '../public/js/finder-core.js';
import { WESTERN_SLUGS } from '../src/western-slugs.mjs';
import { dataYear, loadHunts } from '../src/data.mjs';
import * as lib from '../src/western-data.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const cached = existsSync(new URL('../.cache/western/utah/hunts.paid.json', import.meta.url));

test('a range reads any of a hunt’s figures, and a missing figure is never zero', () => {
  assert.equal(reportFits(undefined, ['', '10']), null);
  assert.equal(reportFits([], ['0', '']), null);
  assert.equal(reportFits(0, ['', '10']), true);
  assert.equal(reportFits([5, 50], ['40', '']), true);
  assert.equal(reportFits([5, 50], ['10', '40']), false);
  assert.equal(reportWords('hunters', 1234), '1,234 hunters');
  assert.equal(reportWords('wild', [2, 30.1]), '2 / 30.1% wilderness');
  assert.equal(rangeWords('hunters', ['', '200']), 'Hunters in the field: 200 or less');
});

test('Colorado: the harvest line’s own counts; days are hunter days ÷ hunters', () => {
  const r = westernReports({ features: { harvest: { hunters: 37, harvest: 10, hunter_days: 211, by_sex_or_age: { Bucks: 10, Does: 0, Fawns: 0 } }, trophy_indicators: [{ kind: 'Buck/Doe ratio (per 100)', value: 42 }], wilderness_measured: [{ unit: 'S1', pct_of_unit: 4 }, { unit: 'S1', pct_of_unit: 6.3 }, { unit: 'S2', pct_of_unit: 1 }] } }, 'colorado', 'deer');
  assert.deepEqual(r, { hunters: 37, taken: 10, days: 5.7, males: 10, ratio: 42, wild: [1, 10.3] });
});

test('Wyoming: figures are the hunt’s own lines, with mule deer and white-tailed deer kept apart', () => {
  const src = (line) => ({ file: 'wgfd_harvest_2025_deer_m33467.pdf', page: line === 'A' ? 23 : 11, line });
  const f = { harvest_success_published: 41.2, harvest_success_source: src('B'), trophy_indicators: [
    { hunters_published: 1314, harvest_published: 339, hunter_days_published: 2947, antler_classes_published: { Buck: 337 }, source: src('A') },
    { hunters_published: 2780, harvest_published: 1145, hunter_days_published: 10550, antler_classes_published: { Buck: 1111 }, source: src('B') }] };
  assert.deepEqual(westernReports({ features: wyomingHarvest(f) }, 'wyoming', 'deer'), { hunters: 2780, taken: 1145, days: 3.8, males: 1111 });
  assert.deepEqual(westernReports({ features: { ...f, trophy_indicators: [] } }, 'wyoming', 'deer'), {});
});

test('Montana: the newest combined line of each district, never residents and nonresidents added again', () => {
  const t = (year, residency, few, more, n) => ({ year, district: '100', species_line: 'mule deer', residency, antler_classes_published: { 'Less than 4 Points': few, '4 or More Points': more }, harvest_published: n });
  const r = westernReports({ features: { trophy_indicators: [t(2025, 'R', 60, 20, 100), t(2025, 'NR', 17, 19, 19), t(2025, 'combined', 77, 39, 119), t(2024, 'combined', 1, 99, 100)] } }, 'montana', 'deer');
  assert.deepEqual(r, { district: 119, deer4: 33.6 });
});

test('a size printed as 0 is no size; a share needs every class', () => {
  assert.deepEqual(westernReports({ features: { trophy_indicators: [{ name: 'Ave. Points', value: 0 }] } }, 'arizona', 'elk'), {});
  assert.deepEqual(westernReports({ features: { trophy_or_quality: { antler_class_reported_bucks_2025: [{ counts: { 'Spike Bucks': 0, '4-Point Bucks': null, '5-Point or > Bucks': 1 } }] } } }, 'california', 'deer'), {});
});

test('public facts and ratings use the agency’s words', () => {
  assert.deepEqual(westernFacts({ features: { hunt_type_printed: 'CWMU', private_land_only: false, waiting_period_years: 999 } }, 'utah'), { cat: 'CWMU', prv: false, wait: 999 });
  assert.deepEqual(westernFacts({ features: { waiting_period: { if_harvested: 'may not apply the next 7 open seasons' } } }, 'nevada'), { wait: 7 });
  assert.deepEqual(westernFacts({ features: { private_land_only: null } }, 'colorado', ['Private land only']), { prv: true });
  assert.deepEqual(westernGrades({ features: { trophy_or_quality: 'Q/HD: Quality and high–demand hunt combination' } }, 'new-mexico'), ['Quality hunt', 'High-demand hunt']);
});

test('Idaho and Oregon figures come only from the line the app joined to the hunt', () => {
  const line = { hunters: 20, days: 132, harvest: 8, successPct: 40, idfgLines: ['1005 | x'], antlerClassesPrinted: { Antlered: 8, '%4+Pts': 83 }, otherColumnsPrinted: {} };
  const h = { state: 'idaho', huntCode: '1005', species: 'Deer', harvestSuccess: 0.4, details: { successRateRows: [{ idfgLine: '1005 | x' }] } };
  assert.deepEqual(appReports(h, { 1005: line }), { hunters: 20, taken: 8, days: 6.6, deer4: 83, males: 8 });
  assert.deepEqual(appReports({ ...h, details: { successRateRows: [{ idfgLine: 'another year' }] } }, { 1005: line }), {});
  assert.deepEqual(appReports({ ...h, harvestSuccess: null }, { 1005: line }), {});
  for (const [state, file] of [['oregon', 'odfw_2025_harvest_by_hunt'], ['idaho', 'idfg_2025_harvest_by_hunt']]) {
    const lines = read(`data/app/${state}/harvest.json`).files[file].hunts;
    let n = 0;
    for (const x of read(`data/states/${state}/${dataYear(state)}.json`).hunts) {
      const r = appReports(x, lines, state === 'oregon' ? wildernessByUnit(read('data/app/oregon/land-ownership.json')) : {});
      if (r.hunters === undefined) continue;
      n++;
      assert.equal(Math.round(x.harvestSuccess * 100), lines[x.huntCode].successPct, `${state} ${x.huntCode}`);
    }
    assert.ok(n > 400, `${state} ${n}`);
  }
  const land = { idfgLandByManager: { usable: true, managers: [{ manager: 'Private', pct: 70 }, { manager: 'State of Idaho', pct: 10 }, { manager: 'U.S. Forest Service (USFS)', pct: 15.5 }, { manager: 'Indian Reservation / Bureau of Indian Affairs', pct: 4 }, { manager: 'Other', pct: 0.5 }] } };
  assert.equal(idahoPublicShare(land).value, 25.5);
  assert.equal(idahoPublicShare({ idfgLandByManager: { ...land.idfgLandByManager, usable: false } }), null);
});

test('season length counts an overlapping day once', () => {
  assert.equal(seasonDays([{ start: 10, end: 19 }, { start: 15, end: 24 }, { start: 40, end: 40 }]), 16);
  assert.equal(seasonDays([]), null);
});

test('report filters: kept in the link, locked without Pro, counted when not reported, sorted lowest first', () => {
  const f = parseFilters(new URLSearchParams('states=utah&rep=hunters~10~200&rep=nope~1~2&rep=days~x~&sort=rep:hunters&cat=utah|CWMU&land=open&wait=5&minDays=9'), ['utah']);
  assert.deepEqual(f.rep, { hunters: ['10', '200'] });
  assert.deepEqual(parseFilters(filtersToParams(f), ['utah']), f);
  const state = { slug: 'utah', name: 'Utah', agency: 'Utah DWR', hasPoints: true };
  const F = ['a', 'b', 'c', 'd'].map((code) => fromWesternRow({ code, hunt_id: code, tags: {}, season: [], open: { R: true, NR: true } }, {}, state));
  const paid = { a: { rp: { hunters: 150 } }, b: { rp: { hunters: 12 } }, c: { rp: { hunters: 900 } }, d: {} };
  const ctx = { today: '2026-12-25', entitled: () => true, paid: (x) => westernPaidView(paid[x.urlCode], state) };
  const q = { ...emptyFilters(), rep: f.rep, sort: 'rep:hunters' };
  const out = applyFilters(F, q, ctx);
  assert.deepEqual(out.rows.sort(sorterFor(q, ctx)).map((x) => x.F.code), ['b', 'a']);
  assert.equal(out.left[0].count, 1);
  assert.deepEqual(activeReportWords(F[1], q, ctx), ['12 hunters']);
  assert.deepEqual(applyFilters(F, q, { ...ctx, entitled: () => false }).locked, { utah: 4 });
});

const WA_HARVEST = ['hunters', 'taken', 'males', 'days', 'deer4'];
test('the catalog names exactly the states whose files hold each figure', { skip: !cached }, () => {
  const has = {};
  const add = (k, slug) => (has[k] ||= new Set()).add(slug);
  for (const slug of WESTERN_SLUGS) {
    const pub = lib.westernState(slug).hunts;
    const paid = lib.westernPaid(slug).hunts;
    for (const h of pub) {
      const row = finderPaidRow(paid[h.code], h, slug);
      for (const k of Object.keys(row.rp || {})) add(k, slug);
      if (row.o.some((x) => typeof x.a === 'number')) add('applicants', slug);
    }
    lib.releaseWesternPaid(slug);
  }
  const wild = wildernessByUnit(read('data/app/oregon/land-ownership.json'));
  for (const state of ['oregon', 'idaho']) {
    const lines = Object.values(read(`data/app/${state}/harvest.json`).files)[0].hunts;
    for (const h of loadHunts(state)) {
      for (const k of Object.keys(appReports(h, lines, wild))) add(k, state);
      if (h.applicants && typeof h.applicants.resident === 'number') add('applicants', state);
    }
  }
  // These Washington figures come from harvest_2025.json, which app data synced before that file was added lacks.
  const waPending = lib.washingtonResults() ? [] : ['hunters', 'taken', 'males', 'days', 'deer4'];
  for (const [k, r] of Object.entries(REPORTS)) {
    assert.ok(REPORT_GROUPS[r.group], k);
    assert.deepEqual([...(has[k] || [])].sort(), r.in.filter((x) => x !== 'washington' || !waPending.includes(k)).sort(), k);
  }
  assert.deepEqual(Object.keys(has).filter((k) => !REPORTS[k]), []);
});
