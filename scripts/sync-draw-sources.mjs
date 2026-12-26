// Web addresses for the agency files that the draws cite.
//
//   node scripts/sync-draw-sources.mjs --app-dir <ORHUNTPLAN checkout> [--check]
//
// Every draws.json record cites agency files by name ({ file, page, quote }). The file's web address, title and
// publish date are in the app repo's state-data/<st>/sources/source_record.json. This script writes, for the 11
// cross-state slugs, only the files the draws cite, to the committed data/western/draw-sources.json, so the
// deadline calendar and the ICS files can link each date to the agency's own page without the 640 MB cache.
// It copies fields and never computes one. It fails if a cited file has no web address.
// --check fails (and writes nothing) when the committed file differs from the one it would write.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { citedUrls, cleanTitle } from '../src/western-fields.mjs';
import { CROSS_STATE } from '../src/western-slugs.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const DRAW_SOURCES_FILE = join(ROOT, 'data', 'western', 'draw-sources.json');

/** Every { file } cited anywhere in a value (records, nested steps, fees, dates). */
export function citedFiles(value, out = new Set()) {
  if (!value || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    for (const v of value) citedFiles(v, out);
    return out;
  }
  if (typeof value.file === 'string' && value.file) out.add(value.file);
  for (const v of Object.values(value)) citedFiles(v, out);
  return out;
}

function build(appDir) {
  let commit = null;
  try {
    commit = execSync('git rev-parse HEAD', { cwd: appDir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null;
  } catch {
    commit = null;
  }
  const states = {};
  const problems = [];
  for (const s of CROSS_STATE) {
    const drawsFile = join(appDir, 'state-data', s.st, 'app', 'draws.json');
    const recordFile = join(appDir, 'state-data', s.st, 'sources', 'source_record.json');
    if (!existsSync(drawsFile)) {
      problems.push(`${s.slug}: ${drawsFile} missing`);
      continue;
    }
    const draws = JSON.parse(readFileSync(drawsFile, 'utf8')).records || [];
    const files = existsSync(recordFile) ? JSON.parse(readFileSync(recordFile, 'utf8')).files || {} : {};
    const own = citedUrls(draws);
    const out = {};
    for (const f of [...citedFiles(draws)].sort()) {
      const r = files[f];
      // `url` first: some `final_url` values carry a stray content-type prefix ("charset=utf-8 https://…").
      const url = r && [r.url, r.final_url].find((u) => /^https?:\/\/\S+$/.test(String(u || '')));
      if (!r && own[f]) {
        out[f] = { url: own[f].url, title: null, published: null, retrieved_utc: own[f].read };
        continue;
      }
      if (!r || !url) {
        problems.push(`${s.slug}: cited file ${f} has no web address in ${recordFile}`);
        continue;
      }
      out[f] = { url, title: cleanTitle(r.title) || null, published: r.published || null, retrieved_utc: r.retrieved_utc || null };
    }
    states[s.slug] = { st: s.st.toUpperCase(), from: `state-data/${s.st}/sources/source_record.json`, files: out };
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return { app: { repo: 'jemmons25/ORHUNTPLAN', commit }, states };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--app-dir');
  const appDir = i > 0 ? resolve(process.argv[i + 1]) : null;
  if (!appDir) {
    console.error('usage: node scripts/sync-draw-sources.mjs --app-dir <ORHUNTPLAN checkout> [--check]');
    process.exit(2);
  }
  const text = JSON.stringify(build(appDir), null, 1) + '\n';
  if (process.argv.includes('--check')) {
    const old = existsSync(DRAW_SOURCES_FILE) ? readFileSync(DRAW_SOURCES_FILE, 'utf8') : '';
    if (old !== text) {
      console.error('data/western/draw-sources.json is out of date: run node scripts/sync-draw-sources.mjs --app-dir <checkout>');
      process.exit(1);
    }
    console.log('draw-sources.json up to date');
  } else {
    writeFileSync(DRAW_SOURCES_FILE, text);
    const n = Object.values(JSON.parse(text).states).reduce((a, s) => a + Object.keys(s.files).length, 0);
    console.log(`wrote ${DRAW_SOURCES_FILE}: ${n} cited files`);
  }
}
