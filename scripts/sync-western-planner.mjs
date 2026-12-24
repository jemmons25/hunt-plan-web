#!/usr/bin/env node
// The Western planner: copy the app repo's planner engine into the website and build the planner's inputs.
//
//   node scripts/sync-western-planner.mjs --app-dir <ORHUNTPLAN checkout> [--check] [--engine-only] [--data-only]
//                                         [--out .cache/western-planner] [--only co,mt]
//
// 1. Engine (committed). planner/*.js and planner/models/*.js → engine/western/ unchanged, each with a one-line
//    header naming the source file and the app commit. One mechanical change, in load.js only: its three node
//    imports (node:fs, node:path, node:url) become one import from ./node-shim.js, so the engine also loads in
//    the browser (in Node the shim hands back the real modules). planner/test/** → tests/western-planner/**
//    unchanged except that "../" imports point at ../../engine/western/. engine/western/SOURCE.json records the
//    repo, commit and sha256 of every source file. Files the website owns (adapter.js, node-shim.js) are never
//    touched.
// 2. Planner inputs (.cache/western-planner/<slug>/, gitignored). Each state is loaded with the copied engine's
//    own loadState (exactly as the app loads it) and split by engine/western/adapter.js splitBundle into one
//    public meta file and, per species group, a public file (no odds figures, no history, no paid hunt_features
//    fields) and a paid file (odds records, planner history lines, paid hunt_features fields). build.mjs
//    (src/plan-emit.mjs) writes them to dist/.
//
// --check: writes nothing to engine/ or tests/, and fails when the committed copy differs from what this checkout
// gives (the app engine changed: run without --check and commit). The planner inputs are still written.
// It moves files and fields; it never computes, estimates or fills a value.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CROSS_STATE } from '../src/western-slugs.mjs';
import { isPaidFeatureKey } from '../src/western-fields.mjs';
import { assignCodes } from './sync-western-data.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ENGINE_DIR = join(ROOT, 'engine', 'western');
export const TESTS_DIR = join(ROOT, 'tests', 'western-planner');
export const OWNED = new Set(['adapter.js', 'node-shim.js', 'SOURCE.json', 'README.md']);
const REPO = 'jemmons25/ORHUNTPLAN';

const NODE_IMPORTS = [
  "import fs from 'node:fs';",
  "import path from 'node:path';",
  "import { fileURLToPath } from 'node:url';",
];
const SHIM_IMPORT = "import { fs, path, fileURLToPath, process } from './node-shim.js'; // website: was the three node imports (scripts/sync-western-planner.mjs)";

function args(argv) {
  const out = { appDir: process.env.HUNTPLAN_APP_DIR || null, out: join(ROOT, '.cache', 'western-planner'), check: false, engine: true, data: true, only: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--app-dir') out.appDir = argv[++i];
    else if (a === '--out') out.out = resolve(argv[++i]);
    else if (a === '--check') out.check = true;
    else if (a === '--engine-only') out.data = false;
    else if (a === '--data-only') out.engine = false;
    else if (a === '--only') out.only = argv[++i].split(',');
    else if (a === '-h' || a === '--help') {
      console.log('usage: node scripts/sync-western-planner.mjs --app-dir <ORHUNTPLAN checkout> [--check] [--engine-only] [--data-only] [--out dir] [--only co,mt]');
      process.exit(0);
    } else throw new Error(`unknown argument ${a}`);
  }
  if (!out.appDir) throw new Error('--app-dir <ORHUNTPLAN checkout> is required (or set HUNTPLAN_APP_DIR)');
  out.appDir = resolve(out.appDir);
  return out;
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, base));
    else out.push(relative(base, p).split('\\').join('/'));
  }
  return out;
}

const header = (rel, commit) => `// Copied from ${REPO} planner/${rel} at ${commit} by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.\n`;

/** load.js with its node imports replaced by the shim import (the only change made to any engine file). */
export function patchLoad(text) {
  for (const line of NODE_IMPORTS) if (!text.includes(`${line}\n`)) throw new Error(`planner/load.js no longer has "${line}"; update scripts/sync-western-planner.mjs`);
  let out = text.replace(`${NODE_IMPORTS[0]}\n`, `${SHIM_IMPORT}\n`);
  for (const line of NODE_IMPORTS.slice(1)) out = out.replace(`${line}\n`, '');
  return out;
}

/** Test files: "../" (the engine folder in the app repo) → "../../engine/western/". */
export function patchTest(text) {
  return text.replace(/(from\s+|import\()(['"])\.\.\//g, '$1$2../../engine/western/');
}

/** Every file the copy writes: { path (absolute), content (Buffer), source (rel in app), sha256 (of source) }. */
export function plannedCopy(appDir, commit) {
  const planner = join(appDir, 'planner');
  const files = [];
  const engineFiles = walk(planner).filter((rel) => /\.js$/.test(rel) && (/^[^/]+\.js$/.test(rel) || /^models\/[^/]+\.js$/.test(rel)));
  for (const rel of engineFiles) {
    const src = readFileSync(join(planner, rel));
    let text = src.toString('utf8');
    if (rel === 'load.js') text = patchLoad(text);
    files.push({ kind: 'engine', path: join(ENGINE_DIR, rel), content: Buffer.from(header(rel, commit) + text), source: `planner/${rel}`, sha256: sha256(src), patched: rel === 'load.js' ? 'node imports → ./node-shim.js' : null });
  }
  const testDir = join(planner, 'test');
  if (existsSync(testDir)) {
    for (const rel of walk(testDir)) {
      const src = readFileSync(join(testDir, rel));
      const isCode = /^[^/]+\.js$/.test(rel);
      const content = isCode ? Buffer.from(patchTest(src.toString('utf8'))) : src;
      files.push({ kind: 'test', path: join(TESTS_DIR, rel), content, source: `planner/test/${rel}`, sha256: sha256(src), patched: isCode && !content.equals(src) ? 'imports "../" → "../../engine/western/"' : null });
    }
  }
  const sourceDoc = {
    format: 'huntplan-western-planner-source/1',
    repo: REPO,
    commit,
    copiedBy: 'scripts/sync-western-planner.mjs',
    note: 'planner/*.js and planner/models/*.js copied unchanged with a header line; load.js node imports replaced by ./node-shim.js; tests in tests/western-planner/ with their "../" imports pointed at engine/western/.',
    engine: Object.fromEntries(files.filter((f) => f.kind === 'engine').map((f) => [f.source, { sha256: f.sha256, ...(f.patched ? { patched: f.patched } : {}) }])),
    tests: Object.fromEntries(files.filter((f) => f.kind === 'test').map((f) => [f.source, { sha256: f.sha256, ...(f.patched ? { patched: f.patched } : {}) }])),
  };
  files.push({ kind: 'source', path: join(ENGINE_DIR, 'SOURCE.json'), content: Buffer.from(JSON.stringify(sourceDoc, null, 2) + '\n') });
  return { files, sourceDoc, hasTests: existsSync(testDir) };
}

function copyEngine(opt, commit) {
  const { files, hasTests } = plannedCopy(opt.appDir, commit);
  const wanted = new Set(files.map((f) => f.path));
  const existing = [
    ...(existsSync(ENGINE_DIR) ? walk(ENGINE_DIR).filter((rel) => !OWNED.has(rel)).map((rel) => join(ENGINE_DIR, rel)) : []),
    ...(hasTests && existsSync(TESTS_DIR) ? walk(TESTS_DIR).map((rel) => join(TESTS_DIR, rel)) : []),
  ];
  const stale = existing.filter((p) => !wanted.has(p));
  const changed = files.filter((f) => !existsSync(f.path) || !readFileSync(f.path).equals(f.content));
  if (opt.check) {
    if (changed.length || stale.length) {
      for (const f of changed.slice(0, 20)) console.error(`differs: ${relative(ROOT, f.path)} (from ${f.source || 'SOURCE.json'})`);
      for (const p of stale.slice(0, 20)) console.error(`not in the app repo: ${relative(ROOT, p)}`);
      throw new Error('engine/western (or tests/western-planner) differs from the app repo\'s planner. Run without --check and commit.');
    }
    console.log(`engine/western matches ${REPO} planner/ at ${commit.slice(0, 7)} (${files.length} files)`);
    return;
  }
  for (const f of changed) {
    mkdirSync(dirname(f.path), { recursive: true });
    writeFileSync(f.path, f.content);
  }
  for (const p of stale) rmSync(p);
  console.log(`engine/western: ${changed.length} file(s) written, ${stale.length} removed (${REPO} ${commit.slice(0, 7)})`);
}

async function buildInputs(opt, commit) {
  // The copied engine (just written or checked), so the website's inputs come from the website's engine.
  const { loadState } = await import(pathToFileURL(join(ENGINE_DIR, 'load.js')).href);
  const { splitBundle, INPUT_FORMAT } = await import(pathToFileURL(join(ENGINE_DIR, 'adapter.js')).href);
  const entries = CROSS_STATE.filter((e) => !opt.only || opt.only.includes(e.st) || opt.only.includes(e.slug));
  for (const entry of entries) {
    const t0 = Date.now();
    const plannerFile = join(opt.appDir, 'planner-data', entry.st, 'planner.json');
    if (!existsSync(plannerFile)) throw new Error(`missing ${relative(opt.appDir, plannerFile)}`);
    const bundle = loadState(entry.st, { appRoots: [join(opt.appDir, 'state-data', '{st}', 'app')], plannerFile, drawsFallbackRoots: [] });
    const split = splitBundle(bundle, { isPaidFeatureKey, commit });
    // The website's hunt code for each hunt (the same assignCodes the hunt pages use), for links from plan lines.
    const codes = assignCodes(bundle.hunts, entry.st);
    split.meta.codes = Object.fromEntries(bundle.hunts.map((h, i) => [h.record_id, codes[i]]));
    split.meta.huntPages = !entry.huntPagesFromAppPack;
    const dir = join(opt.out, entry.slug);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ ...split.meta, slug: entry.slug }));
    for (const [g, part] of Object.entries(split.groups)) {
      writeFileSync(join(dir, `pub-${part.file}.json`), JSON.stringify({ format: INPUT_FORMAT, st: split.meta.st, group: g, hunts: part.pub }));
      writeFileSync(join(dir, `paid-${part.file}.json`), JSON.stringify({ format: INPUT_FORMAT, st: split.meta.st, group: g, hunts: part.paid, history: part.history }));
    }
    console.log(`${entry.slug.padEnd(11)} ${String(bundle.hunts.length).padStart(5)} hunts in ${Object.keys(split.groups).length} species groups [${((Date.now() - t0) / 1000).toFixed(1)}s]`);
  }
  writeFileSync(join(opt.out, 'source.json'), JSON.stringify({ format: INPUT_FORMAT, repo: REPO, commit, states: entries.map((e) => e.slug) }));
}

async function main() {
  const opt = args(process.argv.slice(2));
  if (!existsSync(join(opt.appDir, 'planner', 'load.js'))) throw new Error(`${opt.appDir} has no planner/load.js (is it an ORHUNTPLAN checkout?)`);
  let commit;
  try {
    commit = execFileSync('git', ['-C', opt.appDir, 'rev-parse', 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    throw new Error(`could not read the app commit (git -C ${opt.appDir} rev-parse HEAD)`);
  }
  if (opt.engine) copyEngine(opt, commit);
  if (opt.data) await buildInputs(opt, commit);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`sync-western-planner: ${err.message}`);
    process.exit(1);
  });
}
