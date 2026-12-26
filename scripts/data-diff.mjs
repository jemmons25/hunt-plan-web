#!/usr/bin/env node
// What changed between two versions of the hunt data?
//
//   node scripts/data-diff.mjs [--base git:HEAD] [--head data] [--state a,b] [--json FILE] [--md FILE]
//                              [--summary FILE] [--write] [--allow-drop]
//
// A version is one of:
//   data            the synced data in this checkout (.cache/western and data/states)
//   data:<folder>   the same from another western cache folder (.cache/western layout)
//   git:<ref>       the hunt index committed at a git ref (data/registry/hunts/<slug>.json)
//   dir:<folder>    a folder of index files
//
// Reports added, removed and changed hunts (season, tags, weapon, bag limit, units), an agency number that now means a
// different hunt, codes used twice, jumps worth a second look, and changed fees and deadlines (src/hunt-index.mjs).
// --summary adds the Markdown to a file (GitHub's step summary). --write saves the new index to data/registry/hunts/,
// keeps every row that left or was replaced by a newer year in data/registry/archive/<slug>-<year>.json (only ever
// added to), and logs the sync in data/registry/runs.json.
// Exit 1 only for clear corruption: a state lost more than 30% of its hunts, seasons or tag numbers, or a code is used
// twice. --allow-drop (or DATA_DIFF_ALLOW_DROP=1) accepts it after a person has checked.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INDEX_SLUGS, archiveRows, diffEmpty, diffMarkdown, diffState, indexState, indexText } from '../src/hunt-index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REG = join(ROOT, 'data', 'registry');
const args = process.argv.slice(2);
const val = (k, d = null) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const slugs = val('--state') ? val('--state').split(',') : INDEX_SLUGS;
if (slugs.some((s) => !INDEX_SLUGS.includes(s))) {
  console.error(`unknown state in --state ${val('--state')}`);
  process.exit(2);
}
const readJson = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);

function load(spec, slug) {
  const [kind, ...rest] = spec.split(':');
  const where = rest.join(':');
  if (kind === 'data') return indexState(slug, where ? { cache: resolve(where) } : {});
  if (kind === 'dir') return readJson(join(resolve(where), `${slug}.json`));
  if (kind === 'git') {
    if (!/^[\w./~^@{}-]+$/.test(where) || where.startsWith('-')) throw new Error(`bad git ref: ${where}`);
    try {
      return JSON.parse(execFileSync('git', ['show', `${where}:data/registry/hunts/${slug}.json`], { cwd: ROOT, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
    } catch {
      return null; // no index at that ref yet
    }
  }
  throw new Error(`unknown version "${spec}" (use data, data:<folder>, git:<ref> or dir:<folder>)`);
}

const baseSpec = val('--base', 'git:HEAD');
const headSpec = val('--head', 'data');
const diffs = [];
const heads = new Map();
const bases = new Map();
const absent = [];
for (const slug of slugs) {
  const head = load(headSpec, slug);
  const base = load(baseSpec, slug);
  if (!head && !base) continue;
  if (!head) {
    // No synced data in this checkout (the sync token is missing) is not the same as a sync that came back empty.
    absent.push(slug);
    continue;
  }
  heads.set(slug, head);
  bases.set(slug, base);
  diffs.push(diffState(base, head));
}
const text = `${diffMarkdown(diffs, { baseName: baseSpec, headName: headSpec })}${absent.length ? `\nNot compared, no synced data here: ${absent.join(', ')}.\n` : ''}`;
const put = (f, t) => {
  mkdirSync(dirname(resolve(f)), { recursive: true });
  writeFileSync(f, t);
};
if (val('--md')) put(val('--md'), text);
if (val('--json')) put(val('--json'), `${JSON.stringify({ base: baseSpec, head: headSpec, absent, states: diffs }, null, 1)}\n`);
if (val('--summary')) appendFileSync(val('--summary'), `${text.slice(0, 900000)}\n`);
if (!val('--md') && !val('--summary')) console.log(text);

const corrupt = diffs.filter((d) => d.corrupt.length);
const allow = args.includes('--allow-drop') || process.env.DATA_DIFF_ALLOW_DROP === '1';
for (const d of corrupt) for (const c of d.corrupt) console.error(`${allow ? 'accepted' : 'error'}: ${d.slug}: ${c}`);
if (corrupt.length && !allow) process.exit(1);

if (args.includes('--write')) {
  const today = new Date().toISOString().slice(0, 10);
  let wrote = 0;
  for (const [slug, head] of heads) {
    const file = join(REG, 'hunts', `${slug}.json`);
    const next = indexText(head);
    if (existsSync(file) && readFileSync(file, 'utf8') === next) continue;
    const base = bases.get(slug);
    const kept = new Map((base ? base.years : []).map((y) => [y, readJson(join(REG, 'archive', `${slug}-${y}.json`))]).filter(([, v]) => v));
    for (const [y, doc] of archiveRows(base, head, kept, today)) put(join(REG, 'archive', `${slug}-${y}.json`), `{"slug":"${slug}","year":"${y}","hunts":[\n${doc.hunts.map((h) => JSON.stringify(h)).join(',\n')}\n]}\n`);
    put(file, next);
    wrote += 1;
  }
  const real = diffs.filter((d) => !d.first && !diffEmpty(d));
  const sum = (k) => real.reduce((n, d) => n + d[k].length, 0);
  if (real.length || diffs.some((d) => d.first)) {
    const logFile = join(REG, 'runs.json');
    const log = readJson(logFile) || [];
    log.push({ at: new Date().toISOString(), kind: 'hunt data update', states: real.length || diffs.length, hunts: diffs.reduce((n, d) => n + d.after, 0), ...(real.length ? { added: sum('added'), removed: sum('removed'), changed: sum('changed'), reused: sum('reused') } : { first: true }) });
    put(logFile, `${JSON.stringify(log, null, 1)}\n`);
  }
  console.log(`${wrote} index file(s) written to data/registry/hunts/`);
}
console.log(`${diffs.length} states compared: ${diffs.reduce((n, d) => n + d.added.length, 0)} added, ${diffs.reduce((n, d) => n + d.removed.length, 0)} removed, ${diffs.reduce((n, d) => n + d.changed.length, 0)} changed${absent.length ? `; ${absent.length} not here` : ''}`);
