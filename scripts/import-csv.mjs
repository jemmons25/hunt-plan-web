#!/usr/bin/env node
// Import an official hunt table (CSV) into data/states/<state>/<year>.json.
//
//   node scripts/import-csv.mjs --state oregon --year 2026 --source oregon-regulations[,oregon-hunt-codes] \
//        [--dry-run] [--verified] [--data-dir path] path/to/file.csv
//
//   --source    one or more ids from data/sources/<state>.json (record the exact document there first)
//   --dry-run   parse, merge and validate, print the summary, write nothing
//   --verified  mark the year file verified (status "verified", verifiedAt today). Without it the
//               file is saved as "unverified" and the site keeps showing "Data Coming Soon".
//
// CSV columns (header row required, names case-insensitive, any order; unknown columns are rejected):
//   hunt_code*          official agency hunt code, exactly as published (never invent or derive one)
//   name, species       hunt name and species               (required when the hunt is new)
//   weapon              e.g. Rifle, Archery, Muzzleloader
//   residency           resident | nonresident | both         (required when the hunt is new)
//   units               unit names/numbers separated by ";"
//   season_start, season_end   YYYY-MM-DD or M/D/YYYY
//   bag_limit           text as published
//   tags                quota (tags authorized) for the year
//   draw_type           preference-point | premium-random | random | other (required when new)
//                       Oregon: preference-point or premium-random only.
//   applicants_res, applicants_nonres, [applicants_total]
//   successful_res, successful_nonres, [successful_total]
//   points_min_res, points_max_res, points_min_nonres, points_max_nonres   (Oregon only — rows for
//                       Idaho/New Mexico with any points value are rejected)
//   harvest_success     0..1 or a percentage such as "38%"
//   notes
//   hunt_key            optional; links a hunt across years when the agency renumbers it
// Empty cells (or N/A, -, --) mean "not in this source": they never overwrite or conflict.
// Totals are derived from resident + nonresident when not given.
//
// Merging: importing another CSV for the same state/year adds new hunts and fills empty fields.
// When a value differs, the hunt keeps the value from the higher-priority source category
// (regulations > hunt-codes > draw-results > quotas > harvest > units > deadlines; ties keep the
// first import) and the disagreement is recorded in hunt.conflicts (spec §11–12). Re-importing a
// source already on the hunt is treated as a correction from that source.
// Each import copies the CSV to data/raw/<state>/<year>/ unchanged (spec §10) and appends an entry
// to data/CHANGELOG.json. Run `node scripts/validate-data.mjs` afterwards.

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { STATES } from '../src/states.mjs';
import {
  DRAW_TYPES,
  OREGON_DRAW_TYPES,
  POINT_STATES,
  SOURCE_CATEGORY_PRIORITY,
  dataDir as resolveDataDir,
  huntId,
  huntKeyFor,
  loadSources,
  loadStateYearFile,
  slugify,
} from '../src/data.mjs';
import { loadSchemas, validateStateYear, isIsoDate } from './validate-data.mjs';

// ---------------------------------------------------------------------------
// CSV parsing (RFC 4180: quoted fields, "" escapes, embedded commas/newlines, CRLF/LF/CR, BOM)
// ---------------------------------------------------------------------------

/** Parse CSV text into rows of strings. Each row carries its 1-based starting line as `row.line`. */
export function parseCsv(text) {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  let i = 0;
  const endRow = () => {
    row.push(field);
    field = '';
    if (!(row.length === 1 && row[0] === '')) {
      row.line = rowLine;
      rows.push(row);
    }
    row = [];
  };
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      if (ch === '\n' || (ch === '\r' && src[i + 1] !== '\n')) line++;
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field.trim() === '') {
      field = '';
      quoted = true;
      i++;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      i++;
    } else if (ch === '\r' || ch === '\n') {
      endRow();
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
      line++;
      rowLine = line;
    } else {
      field += ch;
      i++;
    }
  }
  if (quoted) throw new Error(`CSV line ${rowLine}: unterminated quoted field`);
  if (field !== '' || row.length) endRow();
  return rows;
}

// ---------------------------------------------------------------------------
// Column mapping
// ---------------------------------------------------------------------------

const COLUMNS = {
  hunt_code: 'huntCode',
  hunt_key: 'huntKey',
  name: 'name',
  species: 'species',
  weapon: 'weapon',
  residency: 'residency',
  units: 'units',
  season_start: 'seasonStart',
  season_end: 'seasonEnd',
  bag_limit: 'bagLimit',
  tags: 'tags',
  draw_type: 'drawType',
  applicants_res: 'applicants.resident',
  applicants_nonres: 'applicants.nonresident',
  applicants_total: 'applicants.total',
  successful_res: 'successful.resident',
  successful_nonres: 'successful.nonresident',
  successful_total: 'successful.total',
  points_min_res: 'pointsDrawn.resident.min',
  points_max_res: 'pointsDrawn.resident.max',
  points_min_nonres: 'pointsDrawn.nonresident.min',
  points_max_nonres: 'pointsDrawn.nonresident.max',
  harvest_success: 'harvestSuccess',
  notes: 'notes',
};
export const CSV_COLUMNS = Object.keys(COLUMNS);
const POINT_COLUMNS = CSV_COLUMNS.filter((c) => c.startsWith('points_'));
const COUNT_FIELDS = new Set(['tags', ...CSV_COLUMNS.filter((c) => /^(applicants|successful)_/.test(c)).map((c) => COLUMNS[c])]);
const POINT_FIELDS = new Set(POINT_COLUMNS.map((c) => COLUMNS[c]));
const NULL_TOKENS = new Set(['', 'n/a', 'na', '-', '--', '—', '–']);

/** Fields merged leaf by leaf (huntCode/huntKey/sourceIds/conflicts are handled separately). */
export const MERGE_FIELDS = [
  'name', 'species', 'weapon', 'residency', 'units', 'seasonStart', 'seasonEnd', 'bagLimit', 'tags',
  'drawType', 'applicants.resident', 'applicants.nonresident', 'applicants.total',
  'successful.resident', 'successful.nonresident', 'successful.total',
  'pointsDrawn.resident.min', 'pointsDrawn.resident.max',
  'pointsDrawn.nonresident.min', 'pointsDrawn.nonresident.max',
  'harvestSuccess', 'notes',
];

function parseCount(raw) {
  const s = raw.replace(/,/g, '');
  if (!/^\d+(\.0+)?$/.test(s)) throw new Error(`"${raw}" is not a whole, non-negative number`);
  return Number(s);
}

function parseDate(raw) {
  let iso = raw;
  const us = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) iso = `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  if (!isIsoDate(iso)) throw new Error(`"${raw}" is not a valid date (use YYYY-MM-DD or M/D/YYYY)`);
  return iso;
}

function parseRate(raw) {
  const pct = raw.endsWith('%');
  const s = pct ? raw.slice(0, -1).trim() : raw;
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`"${raw}" is not a number`);
  const n = pct ? Number(s) / 100 : Number(s);
  if (n > 1) throw new Error(`"${raw}" is above 1 — write percentages with a % sign`);
  return n;
}

function parseResidency(raw) {
  const s = raw.toLowerCase().replace(/[\s_-]/g, '');
  if (s === 'resident') return 'resident';
  if (s === 'nonresident') return 'nonresident';
  if (s === 'both') return 'both';
  throw new Error(`"${raw}" must be resident, nonresident or both`);
}

function parseValue(field, raw) {
  if (COUNT_FIELDS.has(field) || POINT_FIELDS.has(field)) return parseCount(raw);
  switch (field) {
    case 'seasonStart':
    case 'seasonEnd':
      return parseDate(raw);
    case 'harvestSuccess':
      return parseRate(raw);
    case 'residency':
      return parseResidency(raw);
    case 'drawType': {
      const s = raw.toLowerCase().replace(/[\s_]+/g, '-');
      if (!DRAW_TYPES.includes(s)) throw new Error(`"${raw}" must be one of ${DRAW_TYPES.join(', ')}`);
      return s;
    }
    case 'units':
      return raw.split(';').map((u) => u.trim()).filter(Boolean);
    case 'huntKey': {
      const key = slugify(raw);
      if (!key) throw new Error(`"${raw}" is not a usable hunt key`);
      return key;
    }
    default:
      return raw;
  }
}

/**
 * Turn CSV text into partial hunt rows: [{ line, huntCode, huntKey?, values: { [fieldPath]: value } }].
 * Only non-empty cells appear in `values`. Throws with every problem found when any row is invalid.
 */
export function csvToRows(text, { state }) {
  const table = parseCsv(text);
  if (!table.length) throw new Error('CSV is empty');
  const header = table[0].map((h) => h.trim().toLowerCase());
  const problems = [];
  const unknown = header.filter((h) => !(h in COLUMNS));
  if (unknown.length) problems.push(`unknown column(s): ${unknown.join(', ')} (allowed: ${CSV_COLUMNS.join(', ')})`);
  const dupCols = header.filter((h, i) => header.indexOf(h) !== i);
  if (dupCols.length) problems.push(`duplicate column(s): ${[...new Set(dupCols)].join(', ')}`);
  if (!header.includes('hunt_code')) problems.push('missing required column hunt_code');
  if (problems.length) throw new Error(problems.join('\n'));

  const hasPoints = POINT_STATES.includes(state);
  const rows = [];
  const seenCodes = new Map();
  for (const cells of table.slice(1)) {
    const where = `line ${cells.line}`;
    const rowErrors = [];
    if (cells.length !== header.length) {
      problems.push(`${where}: has ${cells.length} cell(s), header has ${header.length}`);
      continue;
    }
    const values = {};
    let huntCode = null;
    let huntKey;
    header.forEach((col, i) => {
      const raw = cells[i].replace(/\r\n?/g, '\n').trim();
      if (NULL_TOKENS.has(raw.toLowerCase())) return;
      const field = COLUMNS[col];
      if (field === 'huntCode') return void (huntCode = raw);
      if (POINT_FIELDS.has(field) && !hasPoints) {
        return void rowErrors.push(`${col} is not allowed — ${state} has no preference points`);
      }
      try {
        const value = parseValue(field, raw);
        if (field === 'huntKey') huntKey = value;
        else values[field] = value;
      } catch (err) {
        rowErrors.push(`${col}: ${err.message}`);
      }
    });
    if (!huntCode) rowErrors.push('hunt_code is empty');
    if (values.drawType) {
      if (state === 'oregon' && !OREGON_DRAW_TYPES.includes(values.drawType)) {
        rowErrors.push(`draw_type for Oregon must be ${OREGON_DRAW_TYPES.join(' or ')}, got "${values.drawType}"`);
      }
      if (!hasPoints && values.drawType === 'preference-point') {
        rowErrors.push(`draw_type "preference-point" is not allowed — ${state} has no preference points`);
      }
    }
    if (huntCode) {
      const slug = slugify(huntCode);
      if (!slug) rowErrors.push(`hunt_code "${huntCode}" has no letters or digits`);
      else if (seenCodes.has(slug)) rowErrors.push(`hunt_code "${huntCode}" duplicates line ${seenCodes.get(slug)}`);
      else seenCodes.set(slug, cells.line);
    }
    // Derived totals.
    for (const group of ['applicants', 'successful']) {
      if (values[`${group}.total`] != null) continue;
      const r = values[`${group}.resident`];
      const n = values[`${group}.nonresident`];
      if (r != null && n != null) values[`${group}.total`] = r + n;
      else if (r != null && values.residency === 'resident') values[`${group}.total`] = r;
      else if (n != null && values.residency === 'nonresident') values[`${group}.total`] = n;
    }
    if (rowErrors.length) problems.push(...rowErrors.map((e) => `${where} (${huntCode ?? 'no hunt code'}): ${e}`));
    else rows.push({ line: cells.line, huntCode, huntKey, values });
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return rows;
}

// ---------------------------------------------------------------------------
// Building and merging HuntYear records
// ---------------------------------------------------------------------------

function getLeaf(obj, path) {
  return path.split('.').reduce((node, key) => (node == null ? null : node[key] ?? null), obj);
}

function setLeaf(obj, path, value) {
  const keys = path.split('.');
  let node = obj;
  for (const key of keys.slice(0, -1)) {
    if (node[key] == null || typeof node[key] !== 'object') node[key] = {};
    node = node[key];
  }
  node[keys[keys.length - 1]] = value;
}

function sameValue(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Collapse empty point ranges to null so the record matches the schema. */
function normalizePoints(hunt) {
  const pd = hunt.pointsDrawn;
  if (!pd) return void (hunt.pointsDrawn = null);
  const range = (r) => (r && (r.min != null || r.max != null) ? { min: r.min ?? null, max: r.max ?? null } : null);
  const resident = range(pd.resident);
  const nonresident = range(pd.nonresident);
  hunt.pointsDrawn = resident || nonresident ? { resident, nonresident } : null;
}

export function emptyHunt(state, year, huntCode, huntKey) {
  return {
    id: huntId(state, year, huntCode),
    huntKey: huntKey || huntKeyFor(state, huntCode),
    state,
    year,
    huntCode,
    name: null,
    species: null,
    weapon: null,
    residency: null,
    units: [],
    seasonStart: null,
    seasonEnd: null,
    bagLimit: null,
    tags: null,
    drawType: null,
    applicants: { resident: null, nonresident: null, total: null },
    successful: { resident: null, nonresident: null, total: null },
    pointsDrawn: null,
    harvestSuccess: null,
    notes: null,
    sourceIds: [],
    conflicts: [],
  };
}

function bestSource(sourceIds, sources) {
  let best = { rank: Infinity, id: sourceIds[0] ?? null, category: null };
  for (const id of sourceIds) {
    const category = sources.get(id)?.category;
    const rank = SOURCE_CATEGORY_PRIORITY.indexOf(category);
    const r = rank < 0 ? Infinity : rank;
    if (r < best.rank) best = { rank: r, id, category };
  }
  return best;
}

/**
 * Merge partial rows into existing hunts.
 * @param existing  HuntYear[] already in the file (not mutated)
 * @param rows      output of csvToRows
 * @param ctx       { state, year, sourceIds: string[], sources: Map<id, Source> }
 * @returns { hunts, added, updated, unchanged, conflicts: [{ huntCode, ...conflict }], errors }
 */
export function mergeRows(existing, rows, { state, year, sourceIds, sources }) {
  const byId = new Map(existing.map((h) => [h.id, structuredClone(h)]));
  const incoming = bestSource(sourceIds, sources);
  const result = { added: 0, updated: 0, unchanged: 0, conflicts: [], errors: [] };

  for (const row of rows) {
    const id = huntId(state, year, row.huntCode);
    let hunt = byId.get(id);
    const isNew = !hunt;
    if (isNew) {
      const missing = [['name', 'name'], ['species', 'species'], ['residency', 'residency'], ['drawType', 'draw_type']]
        .filter(([f]) => row.values[f] == null)
        .map(([, col]) => col);
      if (missing.length) {
        result.errors.push(`line ${row.line} (${row.huntCode}): new hunt needs ${missing.join(', ')}`);
        continue;
      }
      hunt = emptyHunt(state, year, row.huntCode, row.huntKey);
    }
    const before = JSON.stringify(hunt);
    const reimport = sourceIds.some((sid) => hunt.sourceIds.includes(sid));
    const others = hunt.sourceIds.filter((sid) => !sourceIds.includes(sid));
    const existingBest = bestSource(hunt.sourceIds, sources);
    const higherOther = bestSource(others, sources).rank < incoming.rank;

    if (row.huntKey && row.huntKey !== hunt.huntKey) {
      if (isNew || reimport) hunt.huntKey = row.huntKey;
      else result.errors.push(`line ${row.line} (${row.huntCode}): hunt_key "${row.huntKey}" differs from existing "${hunt.huntKey}"`);
    }

    for (const field of MERGE_FIELDS) {
      if (!(field in row.values)) continue;
      const next = row.values[field];
      const current = getLeaf(hunt, field);
      if (current == null || (Array.isArray(current) && current.length === 0)) {
        setLeaf(hunt, field, next);
        continue;
      }
      if (sameValue(current, next)) continue;
      if (field === 'notes') {
        if (!current.includes(next)) hunt.notes = `${current}\n\n${next}`;
        continue;
      }
      if (reimport && !higherOther) {
        setLeaf(hunt, field, next); // correction from a source already on this hunt
        continue;
      }
      const incomingWins = incoming.rank < existingBest.rank;
      const kept = incomingWins ? incoming : existingBest;
      const other = incomingWins ? existingBest : incoming;
      const conflict = {
        field,
        values: [current, next],
        sourceIds: [existingBest.id, incoming.id].filter((v, i, a) => v && a.indexOf(v) === i),
        note:
          `Sources disagree: ${existingBest.id} has ${JSON.stringify(current)}, ${incoming.id} has ${JSON.stringify(next)}. ` +
          `Kept ${kept.id} (${kept.category ?? 'unknown category'}) over ${other.id} (${other.category ?? 'unknown category'}). ` +
          'Check whether the years differ, the hunt changed, a source is outdated or the import was wrong.',
      };
      if (!hunt.conflicts.some((c) => c.field === field && sameValue(c.values, conflict.values))) {
        hunt.conflicts.push(conflict);
        result.conflicts.push({ huntCode: hunt.huntCode, ...conflict });
      }
      if (incomingWins) setLeaf(hunt, field, next);
    }

    for (const sid of sourceIds) if (!hunt.sourceIds.includes(sid)) hunt.sourceIds.push(sid);
    if (!POINT_STATES.includes(state)) hunt.pointsDrawn = null;
    normalizePoints(hunt);
    byId.set(id, hunt);
    if (isNew) result.added++;
    else if (JSON.stringify(hunt) !== before) result.updated++;
    else result.unchanged++;
  }

  result.hunts = [...byId.values()].sort((a, b) => a.huntCode.localeCompare(b.huntCode, 'en', { numeric: true }));
  return result;
}

// ---------------------------------------------------------------------------
// Import run
// ---------------------------------------------------------------------------

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

/**
 * Run an import. Returns { ok, errors, warnings, summary, file, added, updated, conflicts, written }.
 * opts: { state, year, sourceIds, csvPath, dataDir?, dryRun?, verified?, today? }
 */
export function runImport(opts) {
  const { state, csvPath, dryRun = false, verified = false } = opts;
  const year = Number(opts.year);
  const sourceIds = opts.sourceIds || [];
  const dir = resolveDataDir(opts);
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const fail = (errors) => ({ ok: false, errors: [].concat(errors), warnings: [], written: false });

  if (!STATES.some((s) => s.slug === state)) return fail(`unknown state "${state}" (known: ${STATES.map((s) => s.slug).join(', ')})`);
  if (!Number.isInteger(year) || year < 1900 || year > 2200) return fail(`--year must be a four-digit year, got "${opts.year}"`);
  if (!sourceIds.length) return fail('--source is required (ids from data/sources/<state>.json)');
  if (!csvPath || !existsSync(csvPath)) return fail(`CSV file not found: ${csvPath ?? '(none given)'}`);

  const registry = new Map(loadSources(state, { dataDir: dir }).map((s) => [s.id, s]));
  const badSources = sourceIds.filter((id) => !registry.has(id));
  if (badSources.length) return fail(`source id(s) not in data/sources/${state}.json: ${badSources.join(', ')}`);

  let rows;
  try {
    rows = csvToRows(readFileSync(csvPath, 'utf8'), { state });
  } catch (err) {
    return fail(err.message.split('\n'));
  }

  const existingFile = loadStateYearFile(state, year, { dataDir: dir });
  const merged = mergeRows(existingFile?.hunts || [], rows, { state, year, sourceIds, sources: registry });
  if (merged.errors.length) return fail(merged.errors);

  const file = {
    state,
    year,
    status: verified ? 'verified' : 'unverified',
    verifiedAt: verified ? today : null,
    hunts: merged.hunts,
  };
  const schemas = loadSchemas(dir);
  const check = validateStateYear(file, { schemas, sources: registry, state, year, path: `${state}/${year}.json` });
  if (check.errors.length) return fail(check.errors);

  const summary =
    `Imported ${rows.length} row(s) from ${basename(csvPath)} (${sourceIds.join(', ')}): ` +
    `${merged.added} added, ${merged.updated} updated, ${merged.conflicts.length} new conflict(s). ` +
    `Status: ${file.status}.`;
  const result = {
    ok: true,
    errors: [],
    warnings: check.warnings,
    summary,
    file,
    added: merged.added,
    updated: merged.updated,
    unchanged: merged.unchanged,
    conflicts: merged.conflicts,
    written: false,
  };
  if (dryRun) return result;

  writeJsonAtomic(join(dir, 'states', state, `${year}.json`), file);
  const rawDir = join(dir, 'raw', state, String(year));
  mkdirSync(rawDir, { recursive: true });
  copyFileSync(csvPath, join(rawDir, `${today}--${sourceIds.join('+')}--${basename(csvPath)}`));
  const changelogPath = join(dir, 'CHANGELOG.json');
  const log = existsSync(changelogPath) ? JSON.parse(readFileSync(changelogPath, 'utf8')) : [];
  log.push({ date: today, state, year, summary });
  writeJsonAtomic(changelogPath, log);
  result.written = true;
  return result;
}

export function parseArgs(argv) {
  const args = { sourceIds: [], dryRun: false, verified: false };
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    let value;
    if (arg.startsWith('--') && arg.includes('=')) [arg, value] = [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)];
    const take = () => value ?? argv[++i];
    switch (arg) {
      case '--state': args.state = take(); break;
      case '--year': args.year = take(); break;
      case '--source': args.sourceIds.push(...String(take() ?? '').split(',').map((s) => s.trim()).filter(Boolean)); break;
      case '--data-dir': args.dataDir = take(); break;
      case '--dry-run': args.dryRun = true; break;
      case '--verified': args.verified = true; break;
      default:
        if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
        files.push(arg);
    }
  }
  if (files.length !== 1) throw new Error('give exactly one CSV file');
  args.csvPath = files[0];
  return args;
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(`import-csv: ${err.message}`);
    console.error('usage: node scripts/import-csv.mjs --state <slug> --year <yyyy> --source <id>[,<id>] [--dry-run] [--verified] file.csv');
    return 2;
  }
  const result = runImport(args);
  for (const w of result.warnings) console.warn(`warning: ${w}`);
  if (!result.ok) {
    for (const e of result.errors) console.error(`error: ${e}`);
    console.error('import-csv: nothing written');
    return 1;
  }
  for (const c of result.conflicts) console.warn(`conflict: ${c.huntCode} ${c.field}: ${c.note}`);
  console.log(`${args.dryRun ? '[dry run] ' : ''}${result.summary}`);
  if (!result.written) console.log('import-csv: dry run — nothing written');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.exitCode = main(process.argv.slice(2));
}
