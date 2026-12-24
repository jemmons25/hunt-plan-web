#!/usr/bin/env node
// Validate every HuntPlan data file.
//
//   node scripts/validate-data.mjs [--data-dir path]
//
// Checks:
//   - data/sources/<state>.json against data/schema/source.schema.json; unique ids; state matches file
//   - data/states/<state>/<year>.json against data/schema/state-year.schema.json (+ hunt.schema.json)
//   - data/CHANGELOG.json against data/schema/changelog.schema.json
//   - every hunt/conflict sourceId exists in the registry and belongs to the same state
//   - duplicate hunt ids; id/huntKey/state/year consistent with the file
//   - Idaho/New Mexico (every non-point state): pointsDrawn null, no "preference-point" draw type
//   - Oregon draw type is preference-point or premium-random
//   - counts non-negative, successful ≤ applicants, points min ≤ max, real dates, seasonStart ≤ seasonEnd
//   - app-synced files (with an `origin` block, scripts/sync-app-data.mjs): every hunt has `details`; Oregon may
//     also use the app's "random" / "other" draw types
//   - data/app/manifest.json against data/schema/app-manifest.schema.json; every file it lists exists and parses;
//     every data/app/<state>/*.json names its state and the app files it came from
//   - data/app/<state>/extra/*.json: wraps the app file under "data", record_count matches; Idaho hunt cards cover
//     exactly the year's hunts and agree with each hunt's application-code and tag-quota lines
//   - no API key, token or secret anywhere under data/ (key names and store/GitHub key formats)
// Warnings (exit 0): sources used by hunts that still have no year/retrievedAt, year mismatches,
// unresolved conflicts.
// Exit code 1 when any error is found. Passes when there are no data files at all.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { STATES } from '../src/states.mjs';
import { POINT_STATES, OREGON_DRAW_TYPES, OREGON_APP_DRAW_TYPES, dataDir as resolveDataDir, huntId, huntKeyFor } from '../src/data.mjs';

// ---------------------------------------------------------------------------
// Minimal JSON Schema (2020-12) validator for the subset used in data/schema:
// type (string or array), enum, const, properties, required, additionalProperties: false,
// items, minItems, minLength, pattern, minimum, maximum, $ref (local "#/$defs/x" or "<$id>[#/...]").
// ---------------------------------------------------------------------------

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

function typeMatches(value, type) {
  const actual = typeOf(value);
  return actual === type || (type === 'number' && actual === 'integer');
}

function resolvePointer(root, pointer) {
  if (!pointer || pointer === '#') return root;
  return pointer
    .replace(/^#\/?/, '')
    .split('/')
    .reduce((node, part) => (node == null ? undefined : node[part.replace(/~1/g, '/').replace(/~0/g, '~')]), root);
}

/**
 * Validate `value` against `schema`. Returns an array of "path: message" strings.
 * opts.schemas: Map/object of $id → schema for cross-file $ref.
 */
export function validateSchema(schema, value, opts = {}) {
  const schemas = opts.schemas instanceof Map ? opts.schemas : new Map(Object.entries(opts.schemas || {}));
  const errors = [];

  function visit(node, val, path, root) {
    if (node === true || node == null) return;
    if (node.$ref) {
      const [file, pointer] = node.$ref.split('#');
      const targetRoot = file ? schemas.get(file) : root;
      if (!targetRoot) return errors.push(`${path}: unresolved $ref ${node.$ref}`);
      const target = resolvePointer(targetRoot, pointer ? `#${pointer}` : '#');
      if (!target) return errors.push(`${path}: unresolved $ref ${node.$ref}`);
      visit(target, val, path, targetRoot);
    }
    if (node.type) {
      const types = Array.isArray(node.type) ? node.type : [node.type];
      if (!types.some((t) => typeMatches(val, t))) {
        return errors.push(`${path}: expected ${types.join(' or ')}, got ${typeOf(val)}`);
      }
    }
    if ('const' in node && JSON.stringify(node.const) !== JSON.stringify(val)) {
      errors.push(`${path}: must equal ${JSON.stringify(node.const)}`);
    }
    if (node.enum && !node.enum.some((e) => JSON.stringify(e) === JSON.stringify(val))) {
      errors.push(`${path}: must be one of ${node.enum.map((e) => JSON.stringify(e)).join(', ')}, got ${JSON.stringify(val)}`);
    }
    if (typeof val === 'string') {
      if (node.minLength != null && val.length < node.minLength) errors.push(`${path}: must not be empty`);
      if (node.pattern && !new RegExp(node.pattern, 'u').test(val)) errors.push(`${path}: "${val}" does not match ${node.pattern}`);
    }
    if (typeof val === 'number') {
      if (node.minimum != null && val < node.minimum) errors.push(`${path}: ${val} is below minimum ${node.minimum}`);
      if (node.maximum != null && val > node.maximum) errors.push(`${path}: ${val} is above maximum ${node.maximum}`);
    }
    if (Array.isArray(val)) {
      if (node.minItems != null && val.length < node.minItems) errors.push(`${path}: needs at least ${node.minItems} item(s)`);
      if (node.items) val.forEach((item, i) => visit(node.items, item, `${path}[${i}]`, root));
    }
    if (typeOf(val) === 'object') {
      for (const key of node.required || []) if (!(key in val)) errors.push(`${path}: missing required "${key}"`);
      const props = node.properties || {};
      for (const [key, child] of Object.entries(val)) {
        if (key in props) visit(props[key], child, `${path}.${key}`, root);
        else if (node.additionalProperties === false) errors.push(`${path}: unexpected property "${key}"`);
      }
    }
  }

  visit(schema, value, opts.path || '$', schema);
  return errors;
}

export function loadSchemas(dir) {
  const schemas = new Map();
  const schemaDir = join(dir, 'schema');
  for (const file of readdirSync(schemaDir).filter((f) => f.endsWith('.schema.json'))) {
    const schema = JSON.parse(readFileSync(join(schemaDir, file), 'utf8'));
    schemas.set(schema.$id || file, schema);
  }
  return schemas;
}

// ---------------------------------------------------------------------------
// Secrets: nothing under data/ may hold an API key, token or secret (not even a public SDK key).

const SECRET_KEY = /(api[_-]?key|secret|token|password|passwd|private[_-]?key|credential)/i;
const SECRET_VALUE = /\b(appl|goog|amzn|strp|rcb|sk_live|sk_test|pk_live|pk_test|ghp|gho|github_pat)_[A-Za-z0-9_]{10,}\b/;

/** Paths ("$.a.b") of keys or values that look like secrets. */
export function findSecrets(value, path = '$', out = []) {
  if (Array.isArray(value)) value.forEach((v, i) => findSecrets(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k)) out.push(`${path}.${k}`);
      findSecrets(v, `${path}.${k}`, out);
    }
  } else if (typeof value === 'string' && SECRET_VALUE.test(value)) out.push(path);
  return out;
}

// ---------------------------------------------------------------------------
// Semantic checks
// ---------------------------------------------------------------------------

export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Semantic checks for one hunt. `sources` is a Map of id → Source (all registries).
 * Returns { errors, warnings } (schema validity is checked separately).
 */
export function checkHunt(hunt, { state, year, sources, path = '$', synced = false }) {
  const errors = [];
  const warnings = [];
  const at = `${path} (${hunt.huntCode ?? hunt.id ?? '?'})`;
  const hasPoints = POINT_STATES.includes(hunt.state);

  if (state && hunt.state !== state) errors.push(`${at}: state "${hunt.state}" does not match file state "${state}"`);
  if (year && hunt.year !== year) errors.push(`${at}: year ${hunt.year} does not match file year ${year}`);
  if (hunt.state && hunt.year && hunt.huntCode) {
    const expectId = huntId(hunt.state, hunt.year, hunt.huntCode);
    if (hunt.id !== expectId) errors.push(`${at}: id "${hunt.id}" should be "${expectId}"`);
    if (typeof hunt.huntKey === 'string' && !hunt.huntKey.startsWith(`${hunt.state}-`)) {
      errors.push(`${at}: huntKey "${hunt.huntKey}" must start with "${hunt.state}-"`);
    }
    if (hunt.huntKey !== huntKeyFor(hunt.state, hunt.huntCode)) {
      warnings.push(`${at}: huntKey "${hunt.huntKey}" differs from default "${huntKeyFor(hunt.state, hunt.huntCode)}" — make sure it links the right hunt across years`);
    }
  }

  // State draw rules.
  if (!hasPoints) {
    if (hunt.pointsDrawn != null) errors.push(`${at}: ${hunt.state} has no preference points — pointsDrawn must be null`);
    if (hunt.drawType === 'preference-point') errors.push(`${at}: ${hunt.state} has no preference points — drawType cannot be "preference-point"`);
  }
  const oregonTypes = synced ? OREGON_APP_DRAW_TYPES : OREGON_DRAW_TYPES;
  if (hunt.state === 'oregon' && !oregonTypes.includes(hunt.drawType)) {
    errors.push(`${at}: Oregon drawType must be ${oregonTypes.join(' or ')}, got "${hunt.drawType}"`);
  }
  if (synced && (!hunt.details || typeof hunt.details !== 'object')) {
    errors.push(`${at}: app-synced hunts must carry the app record in "details"`);
  }

  // Counts.
  const counts = [['tags', hunt.tags]];
  for (const group of ['applicants', 'successful']) {
    for (const k of ['resident', 'nonresident', 'total']) counts.push([`${group}.${k}`, hunt[group]?.[k]]);
  }
  for (const [name, v] of counts) {
    if (v != null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) errors.push(`${at}: ${name} must be a non-negative number`);
  }
  for (const k of ['resident', 'nonresident', 'total']) {
    const a = hunt.applicants?.[k];
    const s = hunt.successful?.[k];
    if (typeof a === 'number' && typeof s === 'number' && s > a) {
      errors.push(`${at}: successful.${k} (${s}) exceeds applicants.${k} (${a})`);
    }
  }
  for (const group of ['applicants', 'successful']) {
    const g = hunt[group];
    if (g && [g.resident, g.nonresident, g.total].every((v) => typeof v === 'number') && g.resident + g.nonresident !== g.total) {
      warnings.push(`${at}: ${group}.total (${g.total}) ≠ resident + nonresident (${g.resident + g.nonresident})`);
    }
  }
  if (hunt.pointsDrawn) {
    for (const k of ['resident', 'nonresident']) {
      const r = hunt.pointsDrawn[k];
      if (r && typeof r.min === 'number' && typeof r.max === 'number' && r.min > r.max) {
        errors.push(`${at}: pointsDrawn.${k}.min (${r.min}) exceeds max (${r.max})`);
      }
    }
  }
  if (hunt.harvestSuccess != null && !(hunt.harvestSuccess >= 0 && hunt.harvestSuccess <= 1)) {
    errors.push(`${at}: harvestSuccess must be between 0 and 1`);
  }

  // Dates.
  for (const k of ['seasonStart', 'seasonEnd']) {
    if (hunt[k] != null && !isIsoDate(hunt[k])) errors.push(`${at}: ${k} "${hunt[k]}" is not a real ISO date`);
  }
  if (isIsoDate(hunt.seasonStart) && isIsoDate(hunt.seasonEnd) && hunt.seasonStart > hunt.seasonEnd) {
    errors.push(`${at}: seasonStart ${hunt.seasonStart} is after seasonEnd ${hunt.seasonEnd}`);
  }

  // Sources.
  const checkSourceId = (id, where) => {
    const source = sources.get(id);
    if (!source) return errors.push(`${at}: ${where} "${id}" is not in the source registry`);
    if (source.state !== hunt.state) errors.push(`${at}: ${where} "${id}" belongs to ${source.state}, not ${hunt.state}`);
    return source;
  };
  for (const id of hunt.sourceIds || []) {
    const source = checkSourceId(id, 'sourceId');
    if (source && typeof source === 'object') {
      if (source.year == null || source.retrievedAt == null) {
        warnings.push(`source "${id}" has no year/retrievedAt — record the exact document in data/sources/${hunt.state}.json before publishing`);
      } else if (source.year !== hunt.year) {
        warnings.push(`source "${id}" is for ${source.year} but is used by ${hunt.state} ${hunt.year} hunts`);
      }
    }
  }
  for (const [i, c] of (hunt.conflicts || []).entries()) {
    for (const id of c.sourceIds || []) checkSourceId(id, `conflicts[${i}].sourceId`);
  }
  if (hunt.conflicts?.length) warnings.push(`${at}: ${hunt.conflicts.length} source conflict(s) need review`);

  return { errors, warnings };
}

/**
 * Validate a parsed state-year file. Returns { errors, warnings }.
 */
export function validateStateYear(file, { schemas, sources, state, year, path = '$' }) {
  const errors = validateSchema(schemas.get('state-year.schema.json'), file, { schemas, path });
  const warnings = [];
  if (errors.length) return { errors, warnings };
  if (state && file.state !== state) errors.push(`${path}: state "${file.state}" does not match directory "${state}"`);
  if (year && file.year !== year) errors.push(`${path}: year ${file.year} does not match file name ${year}`);
  if (file.status === 'verified' && !isIsoDate(file.verifiedAt)) errors.push(`${path}: verified files need a verifiedAt date`);
  const seen = new Set();
  file.hunts.forEach((hunt, i) => {
    const p = `${path}.hunts[${i}]`;
    if (seen.has(hunt.id)) errors.push(`${p}: duplicate id "${hunt.id}"`);
    seen.add(hunt.id);
    const r = checkHunt(hunt, { state: file.state, year: file.year, sources, path: p, synced: !!file.origin });
    errors.push(...r.errors);
    warnings.push(...r.warnings);
  });
  return { errors, warnings: [...new Set(warnings)] };
}

/** Validate the whole data directory. Returns { errors, warnings, files }. */
export function validateAll(opts = {}) {
  const dir = resolveDataDir(opts);
  const errors = [];
  const warnings = [];
  let files = 0;
  const knownStates = new Set(STATES.map((s) => s.slug));
  const schemas = loadSchemas(dir);
  const read = (path) => {
    files++;
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch (err) {
      errors.push(`${path}: invalid JSON (${err.message})`);
      return undefined;
    }
  };

  // Source registries.
  const sources = new Map();
  const sourceDir = join(dir, 'sources');
  if (existsSync(sourceDir)) {
    for (const name of readdirSync(sourceDir).filter((f) => f.endsWith('.json')).sort()) {
      const path = join(sourceDir, name);
      const state = name.slice(0, -5);
      if (!knownStates.has(state)) errors.push(`${path}: unknown state "${state}" (add it to src/states.mjs)`);
      const list = read(path);
      if (list === undefined) continue;
      if (!Array.isArray(list)) {
        errors.push(`${path}: must be an array of sources`);
        continue;
      }
      list.forEach((source, i) => {
        const p = `${path}[${i}]`;
        errors.push(...validateSchema(schemas.get('source.schema.json'), source, { schemas, path: p }));
        if (source?.state !== state) errors.push(`${p}: state "${source?.state}" does not match file "${state}"`);
        if (sources.has(source?.id)) errors.push(`${p}: duplicate source id "${source.id}"`);
        if (source?.retrievedAt != null && !isIsoDate(String(source.retrievedAt).slice(0, 10))) {
          errors.push(`${p}: retrievedAt "${source.retrievedAt}" is not a real date`);
        }
        if (source?.id) sources.set(source.id, source);
      });
    }
  }

  // State-year files.
  const statesDir = join(dir, 'states');
  if (existsSync(statesDir)) {
    for (const entry of readdirSync(statesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const state = entry.name;
      if (!knownStates.has(state)) errors.push(`${join(statesDir, state)}: unknown state "${state}" (add it to src/states.mjs)`);
      for (const name of readdirSync(join(statesDir, state)).sort()) {
        const path = join(statesDir, state, name);
        if (!/^\d{4}\.json$/.test(name)) {
          errors.push(`${path}: data files must be named <year>.json`);
          continue;
        }
        const file = read(path);
        if (file === undefined) continue;
        const r = validateStateYear(file, { schemas, sources, state, year: Number(name.slice(0, 4)), path });
        errors.push(...r.errors);
        warnings.push(...r.warnings);
      }
    }
  }

  // App data (scripts/sync-app-data.mjs).
  const appDir = join(dir, 'app');
  if (existsSync(appDir)) {
    const manifestPath = join(appDir, 'manifest.json');
    const manifest = existsSync(manifestPath) ? read(manifestPath) : undefined;
    if (!existsSync(manifestPath)) errors.push(`${manifestPath}: missing (run scripts/sync-app-data.mjs)`);
    else if (manifest !== undefined) {
      errors.push(...validateSchema(schemas.get('app-manifest.schema.json'), manifest, { schemas, path: manifestPath }));
      for (const st of Array.isArray(manifest?.states) ? manifest.states : []) {
        if (!knownStates.has(st.slug)) errors.push(`${manifestPath}: unknown state "${st.slug}" (add it to src/states.mjs)`);
        for (const f of Array.isArray(st.files) ? st.files : []) {
          if (!existsSync(join(dir, f))) errors.push(`${manifestPath}: lists ${f}, which does not exist`);
        }
        for (const y of Array.isArray(st.years) ? st.years : []) {
          if (!existsSync(join(dir, 'states', st.slug, `${y}.json`))) errors.push(`${manifestPath}: ${st.slug} ${y} has no data/states file`);
        }
      }
    }
    const walk = (d) =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    for (const entry of readdirSync(appDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const state = entry.name;
      if (!knownStates.has(state)) errors.push(`${join(appDir, state)}: unknown state "${state}" (add it to src/states.mjs)`);
      for (const path of walk(join(appDir, state))) {
        // The app's simplified unit boundaries are copied verbatim into data/app/<state>/map/*.txt.
        if (/[\\/]map[\\/][^\\/]+\.txt$/.test(path)) continue;
        if (!path.endsWith('.json')) {
          errors.push(`${path}: data/app holds JSON (and map/*.txt boundary files) only`);
          continue;
        }
        const doc = read(path);
        if (doc === undefined) continue;
        if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
          errors.push(`${path}: must be a JSON object`);
          continue;
        }
        if (doc.state !== state) errors.push(`${path}: state "${doc.state}" does not match directory "${state}"`);
        if (typeof doc.pack !== 'string' || !Array.isArray(doc.from)) errors.push(`${path}: needs "pack" and "from" (the app files it came from)`);
        for (const s of findSecrets(doc)) errors.push(`${path}: ${s} looks like an API key or secret — never copy keys from the app`);
      }
    }
  }

  // data/app/<state>/extra/: app data files the app's core does not read yet (Idaho: id_2026_*.json). The website does
  // not read them either (docs/APP-DATA.md "extra/ files"); it shows the same lines the app shows, from each hunt's
  // description. Checked here so a bad sync is caught: each file wraps the app file under "data"; the Idaho hunt cards
  // cover exactly the hunts in data/states/idaho/<year>.json, and every application code on a card (except the DAV
  // codes the app leaves out of version 1) is printed in that hunt's "Application codes (IDFG)" line.
  if (existsSync(appDir)) {
    for (const entry of readdirSync(appDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const extraDir = join(appDir, entry.name, 'extra');
      if (!existsSync(extraDir)) continue;
      for (const name of readdirSync(extraDir).filter((f) => f.endsWith('.json')).sort()) {
        const path = join(extraDir, name);
        const doc = read(path);
        if (!doc || typeof doc !== 'object') continue;
        if (!doc.data || typeof doc.data !== 'object') { errors.push(`${path}: needs "data" (the app file as it is)`); continue; }
        const recs = doc.data.records;
        if (recs !== undefined && !Array.isArray(recs)) errors.push(`${path}: data.records must be a list`);
        if (Array.isArray(recs) && Number.isInteger(doc.data.record_count) && doc.data.record_count !== recs.length) {
          errors.push(`${path}: record_count ${doc.data.record_count} but ${recs.length} records`);
        }
        const m = /^id_(\d{4})_hunt_cards\.json$/.exec(name);
        if (entry.name !== 'idaho' || !m) continue;
        const yearPath = join(dir, 'states', 'idaho', `${m[1]}.json`);
        const yearDoc = existsSync(yearPath) ? read(yearPath) : undefined;
        const cards = doc.data.hunts;
        if (!cards || typeof cards !== 'object') { errors.push(`${path}: data.hunts missing`); continue; }
        if (!yearDoc || !Array.isArray(yearDoc.hunts)) { errors.push(`${path}: no data/states/idaho/${m[1]}.json to check the cards against`); continue; }
        const hunts = new Map(yearDoc.hunts.map((h) => [String(h.huntCode), h]));
        for (const code of Object.keys(cards)) if (!hunts.has(code)) errors.push(`${path}: card for hunt ${code}, which is not in ${m[1]}.json`);
        for (const [code, h] of hunts) {
          const card = cards[code];
          if (!card) { errors.push(`${path}: no card for hunt ${code}`); continue; }
          const line = String((h.details && h.details.description) || '').split('\n').find((l) => l.startsWith('Application codes (IDFG): '));
          const printed = new Set((line || '').match(/[A-Z0-9]+/g) || []);
          for (const dr of Array.isArray(card.draws) ? card.draws : []) {
            if (dr.application_code == null) {
              if (!dr.null_reason) errors.push(`${path}: hunt ${code} ${dr.draw_id}: no code and no reason`);
              continue;
            }
            if (/DAV/.test(String(dr.draw_id))) continue;
            if (!printed.has(String(dr.application_code))) errors.push(`${path}: hunt ${code} ${dr.draw_id}: code ${dr.application_code} is not in the hunt's "Application codes (IDFG)" line`);
          }
          const pw = card.quota && card.quota.plain_words;
          if (pw) {
            const q = String(h.details.description).split('\n').find((l) => l.startsWith('Tag quota ('));
            if (!q || !q.endsWith(`: ${pw}`)) errors.push(`${path}: hunt ${code}: the card's quota words differ from the hunt's "Tag quota" line`);
          }
        }
      }
    }
  }

  // Secrets in hunt files and registries too.
  for (const sub of ['states', 'sources']) {
    const d = join(dir, sub);
    if (!existsSync(d)) continue;
    const walk = (x) =>
      readdirSync(x, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(x, e.name)) : [join(x, e.name)]));
    for (const path of walk(d).filter((p) => p.endsWith('.json'))) {
      try {
        for (const s of findSecrets(JSON.parse(readFileSync(path, 'utf8')))) errors.push(`${path}: ${s} looks like an API key or secret`);
      } catch {
        /* invalid JSON is reported above */
      }
    }
  }

  // Changelog.
  const changelogPath = join(dir, 'CHANGELOG.json');
  if (existsSync(changelogPath)) {
    const log = read(changelogPath);
    if (log !== undefined) {
      errors.push(...validateSchema(schemas.get('changelog.schema.json'), log, { schemas, path: changelogPath }));
      if (Array.isArray(log)) {
        log.forEach((e, i) => {
          if (e && typeof e.date === 'string' && !isIsoDate(e.date)) errors.push(`${changelogPath}[${i}]: "${e.date}" is not a real date`);
        });
      }
    }
  }

  return { errors, warnings: [...new Set(warnings)], files };
}

function main(argv) {
  const i = argv.indexOf('--data-dir');
  const opts = i >= 0 ? { dataDir: argv[i + 1] } : {};
  const { errors, warnings, files } = validateAll(opts);
  for (const w of warnings) console.warn(`warning: ${w}`);
  for (const e of errors) console.error(`error: ${e}`);
  console.log(`validate-data: ${files} file(s) checked, ${errors.length} error(s), ${warnings.length} warning(s)`);
  return errors.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.exitCode = main(process.argv.slice(2));
}
