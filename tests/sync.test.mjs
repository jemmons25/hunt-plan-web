// Tests for scripts/sync-app-data.mjs (app repo → website data).
// Every test builds a small FAKE app repository in a temp folder (hunt codes FX…, invented FIXTURE values),
// never the real app repo, and writes into a temp data directory, never data/.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

import { syncAppData, discoverPacks, slugForCode, classifyDataFile, scrub, sanitizeRemote, isMissing } from '../scripts/sync-app-data.mjs';
import { createPackSandbox, transformModule } from '../scripts/lib/pack-sandbox.mjs';
import { validateAll, findSecrets } from '../scripts/validate-data.mjs';
import { publicFields, loadAppManifest, loadAppFile, loadHunts, appStateInfo } from '../src/data.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FAKE_IOS_KEY = 'appl_FIXTUREfixtureFIXTURE123';
const FAKE_ANDROID_KEY = 'goog_FIXTUREfixtureFIXTURE456';
const NOW = new Date('2026-12-01T12:00:00Z');

function write(base, rel, content) {
  const p = join(base, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content, null, 1));
}
const git = (dir, ...args) =>
  execFileSync('git', ['-C', dir, ...args], {
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'f@example.invalid', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'f@example.invalid', GIT_AUTHOR_DATE: '2026-11-30T10:00:00Z', GIT_COMMITTER_DATE: '2026-11-30T10:00:00Z' },
  }).toString().trim();

/** A pack in the states/<code>/ layout with every kind of file the sync reads. */
function writePack(repo, code, { stateName, agency, points }) {
  const p = `states/${code}`;
  const prefix = code.toUpperCase();
  write(repo, `${p}/index.js`, [
    "export * from './src/pack/identity';",
    "export * from './src/pack/data';",
    "export * from './src/pack/species';",
    "export * from './src/pack/rules';",
    "export * from './src/pack/text';",
    "export * from './src/guide/content';",
    "export * from './src/video/recapKeys';",
    "const NONRESIDENT = require('./plugins/nonResident');",
    'export const RESIDENCY_OPTIONS = NONRESIDENT.RESIDENCY_OPTIONS;',
  ].join('\n'));
  write(repo, `${p}/app.json`, {
    expo: {
      name: `${stateName} Hunt Plan`, slug: `${code}-hunt-plan`, version: '9.9.9', icon: './assets/icon.png',
      ios: { bundleIdentifier: `com.example.${code}`, buildNumber: '42' }, android: { package: `com.example.${code}`, versionCode: 7 },
      extra: { eas: { projectId: 'fixture' }, dataVersion: `${code}-fixture-1` },
    },
  });
  write(repo, `${p}/src/pack/identity.js`, [
    "const REMOTE_CONFIG = require('../../data/remoteConfig.json');",
    `export const APP_NAME = '${prefix} HuntPlan';`,
    `export const APP_NAME_SPACED = '${prefix} Hunt Plan';`,
    `export const STATE_NAME = '${stateName}';`,
    `export const AGENCY = '${agency}';`,
    "export const APP_ICON = require('../../assets/icon.png');",
    "export const REVENUECAT_ENTITLEMENT = 'pro';",
    `export const REVENUECAT_ENTITLEMENT_ALIASES = ['pro', '${prefix} Hunt Plan Pro'];`,
    `export const REVENUECAT_PRODUCT_IDS = { monthly: '${code}_pro_monthly', yearly: '${code}_pro_yearly' };`,
    `export const REVENUECAT_IOS_API_KEY = '${FAKE_IOS_KEY}';`,
    "export const REVENUECAT_ANDROID_API_KEY = String(require('../../data/purchasesAndroid.json').apiKey || '').trim();",
    "const fs = require('fs');",
    'export const FS_IS_STUB = typeof fs.readFileSync === "function" && fs.readFileSync("/etc/passwd") === undefined;',
    "let escape = 'none'; try { escape = APP_ICON.constructor.constructor('return process')(); } catch (e) { escape = 'blocked'; }",
    'export const ESCAPE = String(escape);',
    "export const HUNT_PLAN_URLS = { support: 'https://example.invalid/support', appStoreRedeem: REMOTE_CONFIG.appStorePromoRedeemUrl };",
  ].join('\n'));
  write(repo, `${p}/src/pack/data.js`, "import huntsPayload from '../../data/hunts.json';\nconst SHOWN_SPECIES = new Set(['Elk', 'Deer']);\nexport const HUNTS = huntsPayload.hunts.filter((h) => SHOWN_SPECIES.has(h.species));\n");
  write(repo, `${p}/src/pack/species.js`, "export const SPECIES = ['Elk', 'Deer'];\nexport const RANDOM_DRAW_SPECIES = ['Deer'];\nexport function makeHunter(i) { return { name: 'Hunter ' + i }; }\n");
  write(repo, `${p}/src/pack/rules.js`, "import { pointValue } from '../../../../app/src/core/format';\nexport const STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD = 90;\nexport const NOTE_TEXT = 'Fixture rule note';\nexport function partyAverage() { return pointValue(1); }\n");
  write(repo, `${p}/src/pack/text.js`, "export const TOOL_LINKS = { regs: 'https://example.invalid/regs' };\nexport const TEXT = { partyAverageRule: 'Fixture party rule.' };\n");
  write(repo, `${p}/src/guide/content.js`, [
    "export const GUIDE_REVIEWED = 'November 2026';",
    "export const OFFICIAL_LINKS = { regs: 'https://example.invalid/agency-regs' };",
    "export const DRAW_STEPS = [{ title: 'Fixture step', text: 'Apply.' }];",
    "export const WEAPON_GUIDE = { Rifle: { need: ['Any rifle line', { group: 'big', text: 'Elk line' }, { group: 'small', text: 'Deer line' }] } };",
    "export const DATA_HONESTY = ['Fixture honesty line'];",
    "export function weaponNeedLines(key, species) { const g = WEAPON_GUIDE[key]; if (!g) return []; const group = species ? (species === 'Elk' ? 'big' : 'small') : null; return g.need.filter((i) => typeof i === 'string' || !group || i.group === group).map((i) => (typeof i === 'string' ? i : i.text)); }",
  ].join('\n'));
  write(repo, `${p}/src/video/recapKeys.js`, "export function recapKeyForHunt(hunt) { if (hunt.species !== 'Elk') return null; const u = String(hunt.unitNumber ?? '').match(/\\d+/); return u ? `elk:${Number(u[0])}` : null; }\n");
  write(repo, `${p}/plugins/nonResident/index.js`, "const RESIDENCY_OPTIONS = ['Resident', 'Nonresident'];\nfunction nonResidentFeeRows() { return [['Fixture tag', '$1']]; }\nfunction nonResidentStateInfoBullets() { return ['Fixture bullet']; }\nmodule.exports = { RESIDENCY_OPTIONS, nonResidentFeeRows, nonResidentStateInfoBullets };\n");
  write(repo, `${p}/assets/icon.png`, 'png');
  write(repo, `${p}/RULES.md`, '# Fixture rules\n');
  write(repo, `${p}/SOURCES.md`, '# Fixture sources\n');
  write(repo, `${p}/sources/source_record.json`, { files: { 'fixture.pdf': { url: 'https://example.invalid/fixture.pdf', saved_copy: '/home/someone/fixture.pdf', published: '2026-01-01' } } });

  const huntA = {
    huntNumber: 'FX100', huntName: 'Fixture Elk Hunt', species: 'Elk', unitNumber: 7, unitName: 'Fixture Unit',
    weaponType: 'Rifle', bagLimit: 'One bull', seasonStart: null, seasonEnd: null, seasonDatesText: 'Oct. 1 - Oct. 5',
    tagsAuthorized2026: 25, isGeneral: false, targetPointsLabel: '3', successRate: 0.4, successRateRows: [{ huntCode: 'FX100', hunters: 10, harvest: 4 }],
    officialDescriptionFull: 'HUNT FX100: all of Unit 7.', publicLandPercent: null, huntingPressure: 'N/A',
    searchBlob: 'fx100 fixture elk hunt', legacySearchText: '', modeledDrawOddsByPoint: { 0: { points: 0, modeledDrawPct: 10 } },
    projected2027ByResidency: { Resident: { huntNumber: 'FX100', residency: 'Resident', projected2027DrawOdds: [] } },
  };
  const huntB = {
    huntNumber: 'FX200', huntName: 'Fixture Deer Hunt', species: 'Deer', unitNumber: null, unitCodes: ['10a', '011'],
    weaponType: 'Any Weapon', bagLimit: 'N/A', seasonStart: null, seasonEnd: null,
    seasonDates: [{ open: '2026-10-10', close: '2026-10-31', text: 'Oct 10 - Oct 31' }],
    tagsAuthorized2026: 'Unlimited', isGeneral: false, successRate: 'N/A', closedToNonresidents: false,
    residentFirstChoiceApplicants2026: 0, residentFirstChoiceDrawn2026: 0, nonResidentFirstChoiceApplicants2026: 'N/A',
    firstChoiceApplicants2026: 12, firstChoiceDrawn2026: 3,
  };
  const huntC = {
    huntNumber: 'FX300', huntName: 'Fixture General Line', species: 'Moose', unitName: 'N/A', weaponType: 'Archery', bagLimit: 'Any',
    seasonDates: [{ open: '2026-09-01', close: '2026-09-10' }, { open: '2026-11-01', close: '2026-11-10' }],
    tagsAuthorized2026: 'GEN', isGeneral: true, successRate: 0.2,
  };
  write(repo, `${p}/data/hunts.json`, { meta: { generatedAt: '2026-06-01', agency: `${stateName} Fixture Agency` }, hunts: [huntA, huntB, huntC], tmaAreas: [], metadata: { version: 'fx' } });
  write(repo, `${p}/data/${code}_2026_elk_draw_odds_app_ready.json`, [
    { species: 'elk', drawYear: 2026, huntNumber: 'FX100', tagsAuthorized: 25, residentApplicants: 90, residentDrawn: 20, nonresidentApplicants: 10, nonresidentDrawn: 5, totalApplicants: 100, totalDrawn: 25, firstChoiceApplicants: 100, pointSummaryRows: [{ points: 3, residentApplicants: 9, residentDrawnPreference: 9 }] },
    { species: 'elk', drawYear: 2026, huntNumber: 'FX999', tagsAuthorized: 1, residentApplicants: 5, residentDrawn: 1 },
  ]);
  write(repo, `${p}/data/${code}_2027_projected_draw_odds_all_species.json`, {
    meta: { version: 'fixture' },
    results: [
      { huntNumber: 'FX100', residency: 'Resident', projected2027DrawOdds: [] },
      { huntNumber: 'FX100', residency: 'Nonresident', projected2027DrawOdds: [{ points: 0, range: null }] },
    ],
  });
  write(repo, `${p}/data/${code}_2025_harvest_by_hunt.json`, { source: 'Fixture harvest report', url: 'https://example.invalid/harvest', hunts: { FX100: { hunters: 10, harvest: 4 } } });
  write(repo, `${p}/data/land_ownership_wmu_${code}.json`, [{ unit_type: `${prefix}_WMU`, unit_id_display: '07', unit_name: 'Fixture Unit', known_public_pct: '55.0' }]);
  write(repo, `${p}/data/land_ownership_hunt_areas_${code}.json`, [{ unit_type: `${prefix}_HUNT_AREA`, unit_id_display: 'area 1', unit_name: 'Fixture area', known_public_pct: 'N/A' }]);
  write(repo, `${p}/data/unitAccessDetails.json`, { 7: [{ unit_number: '7', unit_name: 'Fixture Unit', access_category: 'fixture', notes: 'Fixture access' }] });
  write(repo, `${p}/data/wildernessAreas.json`, { rulesSummary: 'No motors (fixture).', units: [{ unitNumber: 7, unitName: 'Fixture Unit', names: ['Fixture Wilderness'] }] });
  write(repo, `${p}/data/tmaAreas.json`, { tmaAreas: [{ areaNo: 'T1', units: ['7'], closureName: 'Fixture closure' }] });
  write(repo, `${p}/data/wmuUnitMapLinks.json`, { 7: { unitNumber: '7', unitName: 'Fixture Unit', sourceUrl: 'https://example.invalid/unit7.pdf' } });
  write(repo, `${p}/data/unitMapManifest.json`, { maps: { U7: { file: 'u7.jpg' } } });
  write(repo, `${p}/data/officialHuntDescriptions.json`, { source: 'Fixture booklet', records: [{ codes: ['FX100'], full: 'HUNT FX100: all of Unit 7.' }] });
  write(repo, `${p}/data/premium_hunts_fixture.json`, { premiumHunts: [] });
  write(repo, `${p}/data/deerTransitionGuide.json`, { rows: [{ oldHuntNumber: '1', newHuntNumber: 'FX200' }] });
  write(repo, `${p}/data/recapConfig.json`, { baseUrl: 'https://videos.example.invalid/recaps/' });
  write(repo, `${p}/data/recapVideos.json`, { version: 1, updated: '2026-11-01', units: { 'elk:7': { title: 'Fixture Unit 7', species: 'elk', poster: 'elk/unit-7/poster.jpg', parts: [{ key: 'elk/unit-7/part1.mp4', title: 'Part 1', seconds: 60 }] } } });
  write(repo, `${p}/data/remoteConfig.json`, { dataVersion: 'remote-fixture', appStorePromoRedeemUrl: 'https://apps.apple.com/redeem?ctx=offercodes&id=123456789', revenueCatApiKey: FAKE_IOS_KEY });
  write(repo, `${p}/data/purchasesAndroid.json`, { apiKey: FAKE_ANDROID_KEY });
  write(repo, `${p}/data/regulations.js`, "export const REGULATION_NOTES = { youth: ['Fixture youth rule'] };\n");
  if (points === false) write(repo, `${p}/NOPOINTS`, '');
}

function makeRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'huntplan-fake-app-'));
  writePack(repo, 'or', { stateName: 'Oregon', agency: 'FXOR' });
  writePack(repo, 'id', { stateName: 'Idaho', agency: 'FXID', points: false });
  write(repo, 'states/zz/data/readme.txt', 'not a pack');
  write(repo, 'states/nv/README.md', 'no data folder yet');
  git(repo, 'init', '-q');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'fixture');
  git(repo, 'remote', 'add', 'origin', 'https://x-access-token:SHOULD_NOT_LEAK@github.com/jemmons25/orhuntplan.git');
  return repo;
}

function freshDataDir() {
  const d = mkdtempSync(join(tmpdir(), 'huntplan-sync-data-'));
  cpSync(join(ROOT, 'data', 'schema'), join(d, 'schema'), { recursive: true });
  cpSync(join(ROOT, 'data', 'sources'), join(d, 'sources'), { recursive: true });
  writeFileSync(join(d, 'CHANGELOG.json'), '[]\n');
  return d;
}

function allFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allFiles(join(dir, e.name)) : [join(dir, e.name)]));
}

let repo;
let data;
let first;
before(() => {
  repo = makeRepo();
  data = freshDataDir();
  first = syncAppData({ appDir: repo, dataDir: data, now: NOW, ref: 'multi-state' });
});
after(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(data, { recursive: true, force: true });
});

const year = (state) => JSON.parse(readFileSync(join(data, 'states', state, '2026.json'), 'utf8'));
const hunt = (state, code) => year(state).hunts.find((h) => h.huntCode === code);

describe('discovery', () => {
  test('finds states/<code>/ packs with data/hunts.json and maps codes to website slugs', () => {
    const packs = discoverPacks(repo);
    assert.deepEqual(packs.map((p) => [p.code, p.slug, p.layout]), [['id', 'idaho', 'pack'], ['or', 'oregon', 'pack']]);
    assert.equal(slugForCode('nm'), 'new-mexico');
    assert.equal(slugForCode('ID'), 'idaho');
    assert.equal(slugForCode('xx'), null);
  });

  test('leaves the western states\' packs alone: state-data/ is their source, and a pack shows paid figures in plain text', () => {
    const app = mkdtempSync(join(tmpdir(), 'huntplan-western-'));
    const lines = [];
    try {
      cpSync(repo, app, { recursive: true });
      writePack(app, 'wy', { stateName: 'Wyoming', agency: 'FXWY', points: false });
      const out = join(app, 'out');
      syncAppData({ appDir: app, dataDir: out, now: NOW, ref: 'multi-state', log: (l) => lines.push(l) });
      assert.ok(existsSync(join(out, 'states', 'idaho', '2026.json')));
      for (const dir of ['states', 'app']) assert.equal(existsSync(join(out, dir, 'wyoming')), false, `${dir}/wyoming`);
      assert.ok(lines.some((l) => l.includes('states/wy')), 'the skipped pack is named in the log');
    } finally {
      rmSync(app, { recursive: true, force: true });
    }
  });

  test('falls back to the main-branch oregon/ layout', () => {
    const legacy = mkdtempSync(join(tmpdir(), 'huntplan-legacy-'));
    try {
      write(legacy, 'oregon/data/hunts.json', { hunts: [] });
      assert.deepEqual(discoverPacks(legacy).map((p) => [p.code, p.slug, p.layout, p.rel]), [['or', 'oregon', 'legacy', 'oregon']]);
    } finally {
      rmSync(legacy, { recursive: true, force: true });
    }
  });

  test('classifies data files', () => {
    assert.equal(classifyDataFile('purchasesAndroid.json'), 'secret');
    assert.equal(classifyDataFile('or_2027_projected_draw_odds_all_species.json'), 'projected');
    assert.equal(classifyDataFile('oregon_elk_2026_draw_odds_app_ready.json'), 'drawOdds');
    assert.equal(classifyDataFile('gmuUnitMapLinks.json'), 'unitMapLinks');
    assert.equal(classifyDataFile('somethingNew.json'), 'extra');
  });
});

describe('conversion to HuntYear', () => {
  test('maps app fields verbatim and marks the file verified with an origin block', () => {
    const file = year('oregon');
    assert.equal(file.status, 'verified');
    assert.equal(file.verifiedAt, '2026-11-30'); // the app commit date of the pack's data
    assert.equal(file.origin.repo, 'jemmons25/ORHUNTPLAN');
    assert.equal(file.origin.ref, 'multi-state');
    assert.match(file.origin.commit, /^[0-9a-f]{40}$/);
    assert.equal(file.origin.dataVersion, 'or-fixture-1');
    assert.equal(file.origin.appVersion, '9.9.9');
    assert.equal(file.origin.build, '42');
    const a = hunt('oregon', 'FX100');
    assert.equal(a.id, 'oregon-2026-fx100');
    assert.equal(a.name, 'Fixture Elk Hunt');
    assert.equal(a.weapon, 'Rifle');
    assert.deepEqual(a.units, ['7']);
    assert.equal(a.tags, 25);
    assert.equal(a.drawType, 'preference-point');
    assert.equal(a.harvestSuccess, 0.4);
    // FX100 has no first-choice counts of its own → the exact-code 2026 elk file's counts, renamed only.
    assert.deepEqual(a.applicants, { resident: 90, nonresident: 10, total: 100 });
    assert.deepEqual(a.successful, { resident: 20, nonresident: 5, total: 25 });
    assert.equal(a.details.countsFrom.file, 'states/or/data/or_2026_elk_draw_odds_app_ready.json');
    assert.equal(a.details.officialDescriptionFull, 'HUNT FX100: all of Unit 7.');
    assert.deepEqual(a.sourceIds, ['oregon-app-hunts', 'oregon-app-regulations', 'oregon-app-draw-results', 'oregon-app-harvest']);
  });

  test('missing values stay null (never 0) and the app text stays verbatim in details', () => {
    const b = hunt('oregon', 'FX200');
    assert.equal(b.tags, null); // "Unlimited"
    assert.equal(b.bagLimit, null); // "N/A"
    assert.equal(b.harvestSuccess, null); // "N/A"
    assert.deepEqual(b.applicants, { resident: 0, nonresident: null, total: 12 }); // a real 0 stays 0
    assert.equal(b.details.tagsAuthorized2026, 'Unlimited');
    assert.equal(b.details.bagLimit, 'N/A');
    assert.deepEqual(b.units, ['10A', '11']);
    assert.equal(b.seasonStart, '2026-10-10');
    assert.equal(b.seasonEnd, '2026-10-31');
    const c = hunt('oregon', 'FX300');
    assert.equal(c.seasonStart, null); // two separate seasons: no invented span
    assert.equal(c.seasonEnd, null);
    assert.deepEqual(c.units, []);
    assert.equal(c.drawType, 'other');
    assert.deepEqual(c.applicants, { resident: null, nonresident: null, total: null });
    assert.equal(c.details.shownInApp, false); // the pack's data.js shows Elk and Deer only
    assert.ok(isMissing('N/A') && isMissing('') && !isMissing(0));
  });

  test('random-draw species and non-point states never get preference-point', () => {
    assert.equal(hunt('oregon', 'FX200').drawType, 'random'); // RANDOM_DRAW_SPECIES
    assert.equal(hunt('idaho', 'FX100').drawType, 'other'); // idaho is not a point state on the website
    for (const h of year('idaho').hunts) assert.equal(h.pointsDrawn, null);
  });

  test('drops only the search indexes, attaches matching odds records and keeps the rest', () => {
    const a = hunt('oregon', 'FX100');
    assert.equal('searchBlob' in a.details, false);
    assert.equal('legacySearchText' in a.details, false);
    assert.deepEqual(a.details.modeledDrawOddsByPoint, { 0: { points: 0, modeledDrawPct: 10 } });
    assert.equal(a.details.drawOddsFiles.or_2026_elk_draw_odds_app_ready.rows[0].pointSummaryRows[0].residentApplicants, 9);
    // The Resident projection already in the hunt is not duplicated; the Nonresident one is attached.
    assert.deepEqual(a.details.drawOddsFiles.or_2027_projected_draw_odds_all_species.results.map((r) => r.residency), ['Nonresident']);
    const odds = loadAppFile('oregon', 'draw-odds', { dataDir: data });
    assert.equal(odds.files.or_2026_elk_draw_odds_app_ready.unmatched.rows[0].huntNumber, 'FX999');
    assert.equal(odds.files.or_2026_elk_draw_odds_app_ready.year, 2026);
  });

  test('links the unit video with a full URL', () => {
    assert.equal(hunt('oregon', 'FX100').details.recapVideoKey, 'elk:7');
    assert.equal(hunt('oregon', 'FX200').details.recapVideoKey, null);
    const v = loadAppFile('oregon', 'videos', { dataDir: data });
    assert.equal(v.videos[0].parts[0].url, 'https://videos.example.invalid/recaps/elk/unit-7/part1.mp4');
    assert.equal(v.videos[0].posterUrl, 'https://videos.example.invalid/recaps/elk/unit-7/poster.jpg');
  });
});

describe('everything else the app holds', () => {
  test('writes the app files with their source paths', () => {
    const names = readdirSync(join(data, 'app', 'oregon')).sort();
    for (const n of ['identity.json', 'guide.json', 'text.json', 'species.json', 'regulations.json', 'rules.json', 'units.json', 'land-ownership.json', 'wilderness.json', 'tma.json', 'unit-map-links.json', 'maps.json', 'premium-hunts.json', 'projected-odds.json', 'draw-odds.json', 'harvest.json', 'official-descriptions.json', 'videos.json', 'sources.json', 'hunts-meta.json', 'unit-access.json', 'extra']) {
      assert.ok(names.includes(n), `missing ${n}`);
    }
    const guide = loadAppFile('oregon', 'guide', { dataDir: data });
    assert.deepEqual(guide.guide.DRAW_STEPS, [{ title: 'Fixture step', text: 'Apply.' }]);
    assert.deepEqual(guide.guide.weaponNeedLines.Rifle.Elk, ['Any rifle line', 'Elk line']);
    assert.deepEqual(guide.from, ['states/or/src/guide/content.js']);
    const rules = loadAppFile('oregon', 'rules', { dataDir: data });
    assert.equal(rules.constants.STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD, 90);
    assert.equal(rules.constants.NOTE_TEXT, 'Fixture rule note');
    assert.deepEqual(rules.nonResident.nonResidentFeeRows, [['Fixture tag', '$1']]);
    const units = loadAppFile('oregon', 'units', { dataDir: data }).units;
    const u7 = units.find((u) => u.code === '7');
    assert.equal(u7.landOwnership[0].known_public_pct, '55.0');
    assert.equal(u7.access[0].notes, 'Fixture access');
    assert.equal(u7.wilderness[0].names[0], 'Fixture Wilderness');
    assert.equal(u7.mapLinks[0].sourceUrl, 'https://example.invalid/unit7.pdf');
    assert.deepEqual(u7.videoKeys, ['elk:7']);
    assert.deepEqual(u7.hunts, ['FX100']);
    const land = loadAppFile('oregon', 'land-ownership', { dataDir: data });
    assert.equal(land.units.length, 1);
    assert.equal(land.huntAreas[0].known_public_pct, 'N/A');
    const extra = JSON.parse(readFileSync(join(data, 'app', 'oregon', 'extra', 'deerTransitionGuide.json'), 'utf8'));
    assert.equal(extra.data.rows[0].newHuntNumber, 'FX200');
    const sources = loadAppFile('oregon', 'sources', { dataDir: data });
    assert.equal(sources.sourceRecord.files['fixture.pdf'].saved_copy, undefined);
    assert.deepEqual(sources.documents.map((d) => d.path), ['states/or/SOURCES.md', 'states/or/RULES.md']);
  });

  test('never copies API keys, even public SDK keys, and app code cannot reach fs or escape the sandbox', () => {
    for (const f of allFiles(data)) {
      const text = readFileSync(f, 'utf8');
      assert.equal(text.includes(FAKE_IOS_KEY), false, f);
      assert.equal(text.includes(FAKE_ANDROID_KEY), false, f);
      assert.equal(text.includes('SHOULD_NOT_LEAK'), false, f);
      assert.equal(/apiKey|API_KEY/.test(text), false, f);
    }
    const id = loadAppFile('oregon', 'identity', { dataDir: data }).identity;
    assert.equal(id.appName, 'OR HuntPlan');
    assert.equal(id.appStoreId, '123456789');
    assert.deepEqual(id.productIds, { monthly: 'or_pro_monthly', yearly: 'or_pro_yearly' });
    assert.equal(id.remoteConfig.revenueCatApiKey, undefined);
    const sb = createPackSandbox(join(repo, 'states', 'or'));
    const exp = sb.loadModule('src/pack/identity.js');
    assert.equal(exp.FS_IS_STUB, true);
    assert.equal(exp.ESCAPE, 'blocked');
    assert.equal(exp.REVENUECAT_ANDROID_API_KEY, ''); // purchases*.json is never read
    assert.deepEqual(scrub({ a: 1, apiKey: 'x', b: [FAKE_IOS_KEY, 'ok'] }), { a: 1, b: ['ok'] });
    assert.deepEqual(findSecrets({ nested: { token: 'x' }, v: FAKE_ANDROID_KEY }), ['$.nested.token', '$.v']);
    assert.equal(sanitizeRemote('https://x-access-token:abc@github.com/a/b.git'), 'https://github.com/a/b');
  });

  test('transforms the ESM syntax the packs use', () => {
    const out = transformModule("import A, { b as c } from './x';\nexport const D = 1;\nexport function e() {}\nexport * from './y';\nexport default 5;\n");
    assert.match(out, /const A = __default\(__req\("\.\/x"\)\);/);
    assert.match(out, /const \{ b: c \} = __req\("\.\/x"\);/);
    assert.match(out, /module\.exports\["D"\] = D;/);
    assert.match(out, /module\.exports\["e"\] = e;/);
    assert.match(out, /__star\(module\.exports, __req\("\.\/y"\)\);/);
  });
});

describe('manifest, registry, changelog and --check', () => {
  test('manifest lists every state with versions, counts and files', () => {
    const m = loadAppManifest({ dataDir: data });
    assert.equal(m.repo, 'jemmons25/ORHUNTPLAN');
    assert.equal(m.ref, 'multi-state');
    assert.equal(m.syncedAt, NOW.toISOString());
    assert.deepEqual(m.states.map((s) => s.slug), ['idaho', 'oregon']);
    const or = appStateInfo('oregon', { dataDir: data });
    assert.equal(or.appName, 'OR HuntPlan');
    assert.equal(or.appVersion, '9.9.9');
    assert.equal(or.build, '42');
    assert.equal(or.dataVersion, 'or-fixture-1');
    assert.equal(or.huntCount, 3);
    assert.deepEqual(or.years, [2026]);
    assert.equal(or.videoCount, 1);
    for (const f of or.files) assert.ok(existsSync(join(data, f)), f);
  });

  test('app sources are merged into the registry and the output validates', () => {
    const reg = JSON.parse(readFileSync(join(data, 'sources', 'oregon.json'), 'utf8'));
    assert.ok(reg.some((s) => s.id === 'oregon-regulations'), 'curated entries are kept');
    const app = reg.filter((s) => s.id.startsWith('oregon-app-'));
    assert.deepEqual(app.map((s) => s.id), ['oregon-app-hunts', 'oregon-app-regulations', 'oregon-app-draw-results', 'oregon-app-harvest']);
    assert.equal(app[0].publisher, 'Oregon Fixture Agency');
    assert.match(app[0].url, /^https:\/\/github\.com\/jemmons25\/ORHUNTPLAN\/blob\/[0-9a-f]{40}\/states\/or\/data\/hunts\.json$/);
    assert.equal(app[1].url, 'https://example.invalid/agency-regs');
    assert.equal(app[3].url, 'https://example.invalid/harvest');
    const { errors } = validateAll({ dataDir: data });
    assert.deepEqual(errors, []);
    assert.equal(loadHunts('oregon', { dataDir: data }).length, 3);
  });

  test('public fields keep only the free part of details', () => {
    const pub = publicFields(hunt('oregon', 'FX100'));
    // Tag counts are free (Joe, 2026-12-23).
    assert.equal(pub.tags, hunt('oregon', 'FX100').tags);
    assert.equal(pub.details.officialDescriptionFull, 'HUNT FX100: all of Unit 7.');
    assert.equal(pub.details.tagsAuthorized2026, 25);
    assert.equal(pub.details.recapVideoKey, 'elk:7');
    for (const paid of ['drawOddsFiles', 'modeledDrawOddsByPoint', 'projected2027ByResidency', 'successRate', 'successRateRows', 'huntingPressure', 'countsFrom']) {
      assert.equal(paid in pub.details, false, paid);
    }
  });

  test('is idempotent, logs a change once, and --check fails only when the app data changed', () => {
    const log1 = JSON.parse(readFileSync(join(data, 'CHANGELOG.json'), 'utf8'));
    assert.deepEqual(log1.map((e) => e.state), ['idaho', 'oregon']);
    const before = new Map(allFiles(data).map((f) => [f, readFileSync(f, 'utf8')]));
    const again = syncAppData({ appDir: repo, dataDir: data, now: new Date('2026-12-02T00:00:00Z'), ref: 'multi-state' });
    assert.deepEqual(again.changed, []);
    for (const [f, text] of before) assert.equal(readFileSync(f, 'utf8'), text, `${f} changed on a no-op sync`);
    const cli = (...args) => spawnSync(process.execPath, [join(ROOT, 'scripts', 'sync-app-data.mjs'), '--app-dir', repo, '--data-dir', data, '--quiet', ...args], { encoding: 'utf8' });
    assert.equal(cli('--check').status, 0);

    // Joe updates the app: a tag number changes.
    const path = join(repo, 'states', 'or', 'data', 'hunts.json');
    const doc = JSON.parse(readFileSync(path, 'utf8'));
    doc.hunts[0].tagsAuthorized2026 = 30;
    writeFileSync(path, JSON.stringify(doc));
    git(repo, 'commit', '-q', '-am', 'fixture update');
    const check = cli('--check');
    assert.equal(check.status, 1);
    assert.match(check.stderr, /states\/oregon\/2026\.json/);
    assert.equal(hunt('oregon', 'FX100').tags, 25, '--check writes nothing');

    const third = syncAppData({ appDir: repo, dataDir: data, now: new Date('2026-12-03T00:00:00Z'), ref: 'multi-state' });
    assert.deepEqual(third.changed, ['oregon']);
    assert.equal(hunt('oregon', 'FX100').tags, 30);
    const log3 = JSON.parse(readFileSync(join(data, 'CHANGELOG.json'), 'utf8'));
    assert.equal(log3.length, 3);
    assert.equal(log3[2].state, 'oregon');
    assert.equal(log3[2].date, '2026-12-03');
    // Idaho did not change, so it keeps its first origin.
    assert.equal(year('idaho').origin.syncedAt, NOW.toISOString());
    assert.equal(cli('--check').status, 0);

    // A file removed from the app disappears from the website copy.
    rmSync(join(repo, 'states', 'or', 'data', 'deerTransitionGuide.json'));
    syncAppData({ appDir: repo, dataDir: data, now: new Date('2026-12-04T00:00:00Z'), ref: 'multi-state' });
    assert.equal(existsSync(join(data, 'app', 'oregon', 'extra', 'deerTransitionGuide.json')), false);
  });
});
