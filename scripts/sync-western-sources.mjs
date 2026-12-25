#!/usr/bin/env node
// Source web addresses for the western states' hunt pages (docs/WESTERN-HUNTS.md).
//
//   node scripts/sync-western-sources.mjs --app-dir <ORHUNTPLAN checkout> [--check]
//
// Every hunts.json line and every draw code carries `source.file`, the agency file it was read from. The web
// address, title and publish date of each file are in the app repo's source records
// (state-data/<st>/sources/source_record.json and planner-data/<st>/sources/source_record.json). This script
// copies, for the files the hunt pages name, { url, title, published, retrieved } into the committed
// data/western/sources/<slug>.json. It moves fields and never makes up a value: a file with no record is listed
// under `missing` and its source line shows without a link. --check fails when the committed files differ.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { cleanTitle } from '../src/western-fields.mjs';
import { WESTERN } from '../src/western-slugs.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const appDir = (() => {
  const i = args.indexOf('--app-dir');
  return i >= 0 ? resolve(args[i + 1]) : null;
})();
const check = args.includes('--check');
const CACHE = resolve(process.env.HUNTPLAN_WESTERN_CACHE || join(ROOT, '.cache', 'western'));
const OUT = join(ROOT, 'data', 'western', 'sources');

if (!appDir || !existsSync(appDir)) {
  console.error('usage: node scripts/sync-western-sources.mjs --app-dir <ORHUNTPLAN checkout> [--check]');
  process.exit(2);
}

let commit = null;
try {
  commit = execSync('git rev-parse HEAD', { cwd: appDir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
} catch {
  commit = null;
}

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
let failed = false;
for (const { st, slug } of WESTERN) {
  const records = {};
  for (const rel of [`planner-data/${st}/sources/source_record.json`, `state-data/${st}/sources/source_record.json`]) {
    const f = join(appDir, rel);
    if (existsSync(f)) Object.assign(records, readJson(f).files || {});
  }
  const pubFile = join(CACHE, slug, 'hunts.pub.json');
  const drawsFile = join(CACHE, slug, 'draws.json');
  if (!existsSync(pubFile)) {
    console.error(`${slug}: ${pubFile} missing (run scripts/sync-western-data.mjs first)`);
    failed = true;
    continue;
  }
  const files = new Set();
  const addSrc = (s) => {
    if (s && typeof s === 'object' && typeof s.file === 'string' && s.file) files.add(s.file);
  };
  for (const h of readJson(pubFile).hunts) {
    for (const l of [...h.lines, ...(h.otherYears || []).flatMap((y) => y.lines || [])]) {
      addSrc(l.source);
      for (const d of l.draws || []) addSrc(d.code_source);
      if (l.steps_note) addSrc(l.steps_note.source);
      if (l.quota) addSrc(l.quota.source);
      if (l.youth) addSrc(l.youth.source);
    }
    for (const d of h.draws || []) addSrc(d.code_source);
  }
  if (existsSync(drawsFile)) for (const r of readJson(drawsFile).records || []) for (const s of Object.values(r.sources || {})) addSrc(s);
  const out = {};
  const missing = [];
  for (const file of [...files].sort()) {
    const r = records[file];
    const url = r && (r.url || r.final_url);
    if (!r || !/^https?:\/\//.test(String(url || ''))) {
      missing.push(file);
      continue;
    }
    out[file] = { url, title: cleanTitle(r.title) || null, published: r.published || null, retrieved: r.retrieved_utc || null };
  }
  const doc = { slug, st: st.toUpperCase(), app: { commit }, count: Object.keys(out).length, missing, files: out };
  const target = join(OUT, `${slug}.json`);
  const text = JSON.stringify(doc, null, 1) + '\n';
  if (check) {
    const old = existsSync(target) ? readFileSync(target, 'utf8') : '';
    const strip = (t) => t.replace(/"commit": *"[^"]*"/, '');
    if (strip(old) !== strip(text)) {
      console.error(`${slug}: data/western/sources/${slug}.json is out of date`);
      failed = true;
    }
  } else {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(target, text);
  }
  console.log(`${slug}: ${Object.keys(out).length} source files${missing.length ? `, ${missing.length} without a record` : ''}`);
}
process.exit(failed ? 1 : 0);
