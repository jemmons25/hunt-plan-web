// Tests for the data pipeline: CSV parsing, state guards, merging/conflicts, validation, loaders.
// All imports run against a temporary data directory (copied schema + source registry), never data/.
// CSVs under tests/fixtures/data/ are invented FIXTURE data (hunt codes FX…), not real hunts.

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

import { parseCsv, csvToRows, runImport, parseArgs } from '../scripts/import-csv.mjs';
import { validateAll, validateSchema, loadSchemas } from '../scripts/validate-data.mjs';
import {
  dataYear,
  findByHuntCode,
  loadChangelog,
  loadHunts,
  loadSources,
  loadStateYears,
  normalizeHuntCode,
  publicFields,
  PUBLIC_FIELDS,
  isPublicDetail,
} from '../src/data.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'tests', 'fixtures', 'data');
const fixture = (name) => join(FIX, name);
const TODAY = '2026-12-01';

let dir;
function freshDataDir() {
  const d = mkdtempSync(join(tmpdir(), 'huntplan-data-'));
  cpSync(join(ROOT, 'data', 'schema'), join(d, 'schema'), { recursive: true });
  cpSync(join(ROOT, 'data', 'sources'), join(d, 'sources'), { recursive: true });
  writeFileSync(join(d, 'CHANGELOG.json'), '[]\n');
  return d;
}
const imp = (o) => runImport({ year: 2026, dataDir: dir, today: TODAY, ...o });
const readYear = (state, year = 2026) => JSON.parse(readFileSync(join(dir, 'states', state, `${year}.json`), 'utf8'));

beforeEach(() => {
  dir = freshDataDir();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('CSV parser', () => {
  test('handles quotes, escaped quotes, commas, CRLF and embedded newlines', () => {
    const rows = parseCsv('a,b,c\r\n"x, y","he said ""hi""","line1\r\nline2"\r\n\r\n1,,3\n');
    assert.deepEqual(rows.map((r) => [...r]), [
      ['a', 'b', 'c'],
      ['x, y', 'he said "hi"', 'line1\r\nline2'],
      ['1', '', '3'],
    ]);
    assert.equal(rows[2].line, 5);
  });

  test('strips BOM, handles bare CR and no trailing newline', () => {
    assert.deepEqual(parseCsv('\ufeffa,b\rc,d').map((r) => [...r]), [['a', 'b'], ['c', 'd']]);
  });

  test('rejects unterminated quotes', () => {
    assert.throws(() => parseCsv('a\n"open'), /unterminated/);
  });

  test('maps fixture columns to HuntYear fields', () => {
    const rows = csvToRows(readFileSync(fixture('oregon-regulations.fixture.csv'), 'utf8'), { state: 'oregon' });
    assert.equal(rows.length, 3);
    const [a, b, c] = rows;
    assert.equal(a.huntCode, 'FX100');
    assert.deepEqual(a.values.units, ['FX Unit 1', 'FX Unit 2']);
    assert.equal(a.values['applicants.resident'], 1200);
    assert.equal(a.values['applicants.total'], 1500);
    assert.equal(a.values.harvestSuccess, 0.38);
    assert.equal(a.values.bagLimit, 'One bull, spike or larger');
    assert.equal(a.values.notes, 'Fixture note, with comma\nand a second line');
    assert.equal(b.values.name, 'Fixture Hunt "Bravo"');
    assert.equal(b.values.seasonStart, '2026-09-01');
    assert.equal(b.values['applicants.total'], 400, 'resident-only hunt total = resident');
    assert.ok(!('seasonStart' in c.values), 'N/A is treated as empty');
  });

  test('reports every bad value with line numbers', () => {
    const text = readFileSync(fixture('bad-values-known-columns.fixture.csv'), 'utf8');
    assert.throws(
      () => csvToRows(text, { state: 'oregon' }),
      (err) =>
        /line 2.*residency/.test(err.message) &&
        /line 2.*tags/.test(err.message) &&
        /line 2.*season_start/.test(err.message) &&
        /line 2.*harvest_success.*% sign/.test(err.message) &&
        /line 3.*duplicates line 2/.test(err.message),
    );
  });

  test('rejects unknown columns', () => {
    assert.throws(() => csvToRows(readFileSync(fixture('bad-values.fixture.csv'), 'utf8'), { state: 'oregon' }), /unknown column.*bogus/);
  });
});

describe('import guards', () => {
  test('Idaho rows with points columns are rejected', () => {
    const r = imp({ state: 'idaho', sourceIds: ['idaho-regulations'], csvPath: fixture('idaho-with-points.fixture.csv') });
    assert.equal(r.ok, false);
    assert.match(r.errors.join('\n'), /points_min_res is not allowed/);
    assert.equal(existsSync(join(dir, 'states', 'idaho')), false);
  });

  test('New Mexico cannot use preference-point draw type', () => {
    const r = imp({ state: 'new-mexico', sourceIds: ['new-mexico-regulations'], csvPath: fixture('new-mexico-preference.fixture.csv') });
    assert.equal(r.ok, false);
    assert.match(r.errors.join('\n'), /no preference points/);
  });

  test('Oregon draw_type must be preference-point or premium-random', () => {
    const r = imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-bad-draw-type.fixture.csv') });
    assert.equal(r.ok, false);
    assert.match(r.errors.join('\n'), /Oregon must be preference-point or premium-random/);
  });

  test('unknown source ids, states and years are rejected', () => {
    const csvPath = fixture('oregon-regulations.fixture.csv');
    assert.match(imp({ state: 'oregon', sourceIds: ['made-up'], csvPath }).errors[0], /not in data\/sources/);
    assert.match(imp({ state: 'oregon', sourceIds: ['idaho-regulations'], csvPath }).errors[0], /not in data\/sources\/oregon/);
    assert.match(imp({ state: 'atlantis', sourceIds: ['x'], csvPath }).errors[0], /unknown state/);
    assert.match(imp({ state: 'oregon', year: 'soon', sourceIds: ['oregon-regulations'], csvPath }).errors[0], /four-digit/);
  });

  test('new hunts need name, species, residency and draw_type', () => {
    const r = imp({ state: 'oregon', sourceIds: ['oregon-draw-results'], csvPath: fixture('oregon-draw-results.fixture.csv') });
    assert.equal(r.ok, false);
    assert.match(r.errors[0], /new hunt needs name, species, residency, draw_type/);
  });

  test('successful > applicants and reversed season dates fail validation', () => {
    const a = imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('successful-exceeds.fixture.csv') });
    assert.match(a.errors.join('\n'), /successful\.resident \(15\) exceeds applicants\.resident \(10\)/);
    const b = imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('dates-out-of-order.fixture.csv') });
    assert.match(b.errors.join('\n'), /seasonStart 2026-10-10 is after seasonEnd 2026-10-01/);
  });
});

describe('import + merge', () => {
  test('builds ids, huntKeys, points and writes file, raw copy and changelog', () => {
    const r = imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-regulations.fixture.csv') });
    assert.equal(r.ok, true, r.errors.join('\n'));
    assert.equal(r.added, 3);
    const file = readYear('oregon');
    assert.equal(file.status, 'unverified');
    assert.equal(file.verifiedAt, null);
    const fx100 = file.hunts.find((h) => h.huntCode === 'FX100');
    assert.equal(fx100.id, 'oregon-2026-fx100');
    assert.equal(fx100.huntKey, 'oregon-fx100');
    assert.deepEqual(fx100.pointsDrawn, { resident: { min: 6, max: 9 }, nonresident: { min: 10, max: 12 } });
    assert.deepEqual(fx100.sourceIds, ['oregon-regulations']);
    const fx300 = file.hunts.find((h) => h.huntCode === 'FX300');
    assert.deepEqual(fx300.pointsDrawn, { resident: null, nonresident: { min: 2, max: 4 } });
    assert.equal(fx300.weapon, null);
    assert.deepEqual(fx300.units, []);
    assert.equal(file.hunts.find((h) => h.huntCode === 'FX200').pointsDrawn, null);

    const log = JSON.parse(readFileSync(join(dir, 'CHANGELOG.json'), 'utf8'));
    assert.equal(log.length, 1);
    assert.deepEqual(Object.keys(log[0]), ['date', 'state', 'year', 'summary']);
    assert.match(log[0].summary, /3 added/);
    assert.equal(readdirSync(join(dir, 'raw', 'oregon', '2026')).length, 1);
    assert.deepEqual(validateAll({ dataDir: dir }).errors, []);
  });

  test('--dry-run writes nothing', () => {
    const r = imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-regulations.fixture.csv'), dryRun: true });
    assert.equal(r.ok, true);
    assert.equal(r.written, false);
    assert.equal(existsSync(join(dir, 'states')), false);
    assert.equal(existsSync(join(dir, 'raw')), false);
    assert.equal(readFileSync(join(dir, 'CHANGELOG.json'), 'utf8').trim(), '[]');
  });

  test('second source: fills gaps, adds hunts, records conflicts and keeps higher-priority value', () => {
    imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-regulations.fixture.csv') });
    imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-new-hunt.fixture.csv') });
    const r = imp({ state: 'oregon', sourceIds: ['oregon-draw-results'], csvPath: fixture('oregon-draw-results.fixture.csv') });
    assert.equal(r.ok, true, r.errors.join('\n'));

    const hunts = readYear('oregon').hunts;
    const fx100 = hunts.find((h) => h.huntCode === 'FX100');
    // regulations outranks draw-results → tags stay 50, conflict recorded.
    assert.equal(fx100.tags, 50);
    assert.equal(fx100.applicants.nonresident, 300);
    const fields = fx100.conflicts.map((c) => c.field).sort();
    assert.deepEqual(fields, ['applicants.nonresident', 'applicants.total', 'tags']);
    const tagConflict = fx100.conflicts.find((c) => c.field === 'tags');
    assert.deepEqual(tagConflict.values, [50, 48]);
    assert.deepEqual(tagConflict.sourceIds, ['oregon-regulations', 'oregon-draw-results']);
    assert.match(tagConflict.note, /Kept oregon-regulations/);
    assert.deepEqual(fx100.sourceIds, ['oregon-regulations', 'oregon-draw-results']);
    assert.match(fx100.notes, /Fixture note[\s\S]*Fixture draw note/);

    const fx200 = hunts.find((h) => h.huntCode === 'FX200');
    assert.equal(fx200.conflicts.length, 0, 'identical values are not conflicts');

    const fx400 = hunts.find((h) => h.huntCode === 'FX400');
    assert.equal(fx400.applicants.total, 100, 'gap filled from second source');
    assert.equal(fx400.conflicts.length, 0);

    // Re-running the same import does not duplicate conflicts.
    const again = imp({ state: 'oregon', sourceIds: ['oregon-draw-results'], csvPath: fixture('oregon-draw-results.fixture.csv') });
    assert.equal(again.conflicts.length, 0);
    assert.equal(readYear('oregon').hunts.find((h) => h.huntCode === 'FX100').conflicts.length, 3);
    assert.equal(loadChangelog({ dataDir: dir }).length, 4);
    assert.deepEqual(validateAll({ dataDir: dir }).errors, []);
  });

  test('higher-priority source imported second wins', () => {
    imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-new-hunt.fixture.csv') });
    // Lower the first import's priority by re-labelling it as harvest data in the temp registry.
    const regPath = join(dir, 'sources', 'oregon.json');
    const reg = JSON.parse(readFileSync(regPath, 'utf8'));
    const file = readYear('oregon');
    file.hunts[0].sourceIds = ['oregon-harvest'];
    writeFileSync(join(dir, 'states', 'oregon', '2026.json'), JSON.stringify(file));
    assert.ok(reg.some((s) => s.id === 'oregon-harvest'));
    const csv = join(dir, 'regs.csv');
    writeFileSync(csv, 'hunt_code,tags\nFX400,12\n');
    const r = imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: csv });
    assert.equal(r.ok, true, r.errors.join('\n'));
    const h = readYear('oregon').hunts[0];
    assert.equal(h.tags, 12);
    assert.match(h.conflicts[0].note, /Kept oregon-regulations \(regulations\) over oregon-harvest/);
  });

  test('re-importing the same source is a correction, not a conflict', () => {
    imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-new-hunt.fixture.csv') });
    const csv = join(dir, 'fix.csv');
    writeFileSync(csv, 'hunt_code,tags\nFX400,11\n');
    imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: csv });
    const h = readYear('oregon').hunts[0];
    assert.equal(h.tags, 11);
    assert.equal(h.conflicts.length, 0);
  });

  test('Idaho and New Mexico import without points', () => {
    const a = imp({ state: 'idaho', sourceIds: ['idaho-draw-results'], csvPath: fixture('idaho-basic.fixture.csv') });
    const b = imp({ state: 'new-mexico', sourceIds: ['new-mexico-draw-results'], csvPath: fixture('new-mexico-basic.fixture.csv') });
    assert.equal(a.ok && b.ok, true, [...a.errors, ...b.errors].join('\n'));
    assert.equal(readYear('idaho').hunts[0].pointsDrawn, null);
    assert.equal(readYear('new-mexico').hunts[0].id, 'new-mexico-2026-fx-elk-1-100');
  });
});

describe('validate-data', () => {
  test('passes on the real repo data (no state files yet)', () => {
    const r = validateAll();
    assert.deepEqual(r.errors, []);
  });

  test('passes with an empty data directory and from the CLI', () => {
    const empty = mkdtempSync(join(tmpdir(), 'huntplan-empty-'));
    cpSync(join(ROOT, 'data', 'schema'), join(empty, 'schema'), { recursive: true });
    assert.deepEqual(validateAll({ dataDir: empty }).errors, []);
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'validate-data.mjs'), '--data-dir', empty], { stdio: 'pipe' });
    rmSync(empty, { recursive: true, force: true });
  });

  test('catches bad hand-edited files and exits 1', () => {
    imp({ state: 'idaho', sourceIds: ['idaho-draw-results'], csvPath: fixture('idaho-basic.fixture.csv') });
    const path = join(dir, 'states', 'idaho', '2026.json');
    const file = JSON.parse(readFileSync(path, 'utf8'));
    const h = file.hunts[0];
    file.hunts.push(structuredClone(h));
    h.pointsDrawn = { resident: { min: 1, max: 2 }, nonresident: null };
    h.sourceIds = ['nope'];
    h.tags = -1;
    h.extra = true;
    file.status = 'verified';
    writeFileSync(path, JSON.stringify(file));
    const { errors } = validateAll({ dataDir: dir });
    const all = errors.join('\n');
    assert.match(all, /unexpected property "extra"/);
    assert.match(all, /tags: -1 is below minimum 0/);
    // Schema errors short-circuit semantic checks; fix schema issues and look again.
    delete h.extra;
    h.tags = 1;
    writeFileSync(path, JSON.stringify(file));
    const second = validateAll({ dataDir: dir }).errors.join('\n');
    assert.match(second, /duplicate id/);
    assert.match(second, /pointsDrawn must be null/);
    assert.match(second, /"nope" is not in the source registry/);
    assert.match(second, /verified files need a verifiedAt date/);
    const cli = spawnSync(process.execPath, [join(ROOT, 'scripts', 'validate-data.mjs'), '--data-dir', dir], { encoding: 'utf8' });
    assert.equal(cli.status, 1);
  });

  test('schema validator subset: refs, enums, nullable types', () => {
    const schemas = loadSchemas(join(ROOT, 'data'));
    const hunt = schemas.get('hunt.schema.json');
    const errs = validateSchema(hunt, { id: 'x' }, { schemas });
    assert.ok(errs.some((e) => /missing required "huntCode"/.test(e)));
    const src = schemas.get('source.schema.json');
    assert.deepEqual(validateSchema(src, loadSources('oregon')[0], { schemas }), []);
    assert.ok(validateSchema(src, { ...loadSources('oregon')[0], category: 'rumors' }, { schemas }).some((e) => /must be one of/.test(e)));
  });
});

describe('src/data.mjs loaders', () => {
  test('nothing is served until a year is verified', () => {
    imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-regulations.fixture.csv') });
    assert.deepEqual(loadStateYears('oregon', { dataDir: dir }), []);
    assert.equal(dataYear('oregon', { dataDir: dir }), null);
    assert.deepEqual(loadHunts('oregon', { dataDir: dir }), []);
    assert.equal(loadHunts('oregon', { dataDir: dir, includeUnverified: true }).length, 3);
  });

  test('years, latest-year default, explicit year, hunt-code search', () => {
    const csvPath = fixture('oregon-regulations.fixture.csv');
    imp({ state: 'oregon', year: 2025, sourceIds: ['oregon-regulations'], csvPath, verified: true });
    imp({ state: 'oregon', year: 2026, sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-new-hunt.fixture.csv'), verified: true });
    imp({ state: 'idaho', sourceIds: ['idaho-draw-results'], csvPath: fixture('idaho-basic.fixture.csv'), verified: true });
    const o = { dataDir: dir };
    assert.deepEqual(loadStateYears('oregon', o), [2025, 2026]);
    assert.equal(dataYear('oregon', o), 2026);
    assert.equal(dataYear('new-mexico', o), null);
    assert.deepEqual(loadHunts('oregon', o).map((h) => h.huntCode), ['FX400']);
    assert.equal(loadHunts('oregon', 2025, o).length, 3);
    assert.deepEqual(loadHunts('oregon', 2024, o), []);
    assert.equal(readYear('oregon').verifiedAt, TODAY);

    assert.equal(normalizeHuntCode(' fx-1001 '), 'FX1001');
    assert.deepEqual(findByHuntCode('fx 1001', o).map((h) => h.id), ['idaho-2026-fx-1001']);
    assert.deepEqual(findByHuntCode('FX100', o).map((h) => h.id), ['oregon-2025-fx100']);
    assert.deepEqual(findByHuntCode('', o), []);
    assert.equal(loadChangelog(o).length, 3);
  });

  test('publicFields strips paid fields', () => {
    imp({ state: 'oregon', sourceIds: ['oregon-regulations'], csvPath: fixture('oregon-regulations.fixture.csv') });
    const hunt = loadHunts('oregon', 2026, { dataDir: dir, includeUnverified: true })[0];
    const pub = publicFields(hunt);
    assert.deepEqual(Object.keys(pub).sort(), [...PUBLIC_FIELDS].sort());
    for (const paid of ['applicants', 'successful', 'pointsDrawn', 'harvestSuccess', 'drawType', 'notes', 'conflicts']) {
      assert.ok(!(paid in pub), `${paid} must not be public`);
    }
    assert.equal(pub.tags, hunt.tags, 'tag counts (how many tags a hunt has) are free');
    assert.ok('applicants' in hunt, 'original object untouched');
  });

  test('real registry: curated entries are category-level and unverified; app entries come from the sync', () => {
    for (const state of ['oregon', 'idaho', 'new-mexico']) {
      const curated = loadSources(state).filter((s) => !s.id.startsWith(`${state}-app-`) && !s.id.startsWith('oregon-odfw-')); // (those: data/agency-updates)
      assert.equal(curated.length, 7);
      assert.equal(new Set(curated.map((s) => s.url)).size, 1);
      assert.ok(curated.every((s) => s.year === null && s.retrievedAt === null));
    }
    assert.deepEqual(loadSources('wyoming'), []);
  });

  test('every real data/states file was synced from the app repo (no hand-made or invented hunts in data/)', () => {
    const statesDir = join(ROOT, 'data', 'states');
    if (!existsSync(statesDir)) return;
    const manifest = JSON.parse(readFileSync(join(ROOT, 'data', 'app', 'manifest.json'), 'utf8'));
    for (const state of readdirSync(statesDir)) {
      const info = manifest.states.find((s) => s.slug === state);
      assert.ok(info, `${state} is not in data/app/manifest.json`);
      for (const f of readdirSync(join(statesDir, state))) {
        const doc = JSON.parse(readFileSync(join(statesDir, state, f), 'utf8'));
        assert.ok(doc.origin && doc.origin.pack === info.pack, `${state}/${f} has no app origin`);
        assert.equal(doc.status, 'verified');
        assert.ok(info.years.includes(doc.year));
        assert.equal(doc.hunts.length, info.huntCount);
        assert.ok(doc.hunts.every((h) => h.details && typeof h.details === 'object'));
        const appIds = new Set(loadSources(state).filter((s) => s.id.startsWith(`${state}-app-`)).map((s) => s.id));
        assert.ok(doc.hunts.every((h) => h.sourceIds.every((id) => appIds.has(id))), 'synced hunts cite app source records');
      }
    }
  });
});

test('CLI argument parsing', () => {
  const a = parseArgs(['--state', 'oregon', '--year=2026', '--source', 'a,b', '--source', 'c', '--dry-run', 'f.csv']);
  assert.deepEqual(a.sourceIds, ['a', 'b', 'c']);
  assert.equal(a.year, '2026');
  assert.equal(a.dryRun, true);
  assert.equal(a.csvPath, 'f.csv');
  assert.throws(() => parseArgs(['--bogus', 'f.csv']), /unknown option/);
  assert.throws(() => parseArgs(['--state', 'oregon']), /exactly one CSV/);
});

test('CLI dry run end to end', () => {
  const d = freshDataDir();
  const out = execFileSync(process.execPath, [
    join(ROOT, 'scripts', 'import-csv.mjs'), '--state', 'oregon', '--year', '2026', '--source', 'oregon-regulations',
    '--dry-run', '--data-dir', d, fixture('oregon-regulations.fixture.csv'),
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.match(out, /\[dry run\] Imported 3 row\(s\)/);
  assert.equal(existsSync(join(d, 'states')), false);
  rmSync(d, { recursive: true, force: true });
});

test('tag counts are free; draw results, odds, history and harvest stay paid (Joe, 2026-12)', () => {
  assert.ok(PUBLIC_FIELDS.includes('tags'));
  for (const k of ['tagsAuthorized2026', 'tagsAuthorized2027', 'tagsIssued2026', 'tagsIssued2026Label', 'tagsPrintedText',
    'residentTags2026', 'nonResidentTags2026', 'nonResidentTagLimitsByUnit', 'zoneTagLimits2026']) {
    assert.ok(isPublicDetail(k), `${k} (a tag count) is free`);
  }
  for (const k of ['firstChoiceApplicants2026', 'firstChoiceDrawn2026', 'residentFirstChoiceDrawn2026', 'pointDrawRows',
    'modeledDrawOddsByPoint', 'modeledPreferenceTags', 'modeledRandomTags', 'sameSeasonTagPressure', 'secondDrawing2026',
    'nonResidentGeneralDraw2026', 'historicDrawTrend', 'historicFiveYearAverages', 'projected2027ByResidency',
    'successRate', 'successRateRows', 'drawOddsPrintedPct2026', 'targetPoints']) {
    assert.ok(!isPublicDetail(k), `${k} stays paid`);
  }
  const pub = publicFields({
    huntCode: 'X1', tags: 12, applicants: { total: 40 }, successful: { total: 12 }, pointsDrawn: 4, harvestSuccess: 0.3, drawType: 'random',
    details: { tagsAuthorized2026: 12, residentTags2026: 10, nonResidentTags2026: 2, firstChoiceDrawn2026: 12, pointDrawRows: [] },
  });
  assert.deepEqual(pub, { huntCode: 'X1', tags: 12, details: { tagsAuthorized2026: 12, residentTags2026: 10, nonResidentTags2026: 2 } });
  // Real synced data: every hunt's public copy keeps its tag count.
  for (const state of ['oregon', 'idaho']) {
    for (const h of loadHunts(state, { includeUnverified: true })) {
      const p = publicFields(h);
      assert.equal(p.tags, h.tags, `${state} ${h.huntCode}`);
      for (const k of Object.keys(h.details || {}).filter((x) => /^tagsAuthorized\d{4}$/.test(x))) assert.deepEqual(p.details[k], h.details[k]);
      for (const k of ['applicants', 'successful', 'pointsDrawn', 'harvestSuccess']) assert.ok(!(k in p));
    }
  }
});
