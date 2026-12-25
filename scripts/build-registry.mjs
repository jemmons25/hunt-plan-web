#!/usr/bin/env node
// The source registry: every official page and file each state's data comes from.
//
//   node scripts/build-registry.mjs --app-dir <ORHUNTPLAN checkout> [--check]
//
// Writes data/registry/<slug>.json for the 12 states and data/registry/_shared.json (federal pages), from:
//   - state-data/<st>/sources/source_record.json and planner-data/<st>/sources/source_record.json: every file read
//   - state-data/<st>/inventory/SOURCE_INVENTORY.md: agency pages named there
//   - data/western/sources/<slug>.json and data/western/draw-sources.json: which of them the hunt pages cite
//   - data/app/oregon/sources.json: the files the OR HuntPlan app names
//   - data/registry/hubs.json: the hand-kept list of pages to watch
// It moves fields and never makes one up: a date, checksum, year or release window nobody printed stays null.
// Entry fields: scripts/lib/registry-core.mjs. --check fails when the committed files differ.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble, entryFromRecord, feedsOf, inventoryUrls, notASource, tellApart, typeOf, urlKey, yearIn } from './lib/registry-core.mjs';
import { cleanTitle } from '../src/western-fields.mjs';
import { CROSS_STATE } from '../src/western-slugs.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const at = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const app = at('--app-dir') && resolve(at('--app-dir'));
const check = args.includes('--check');
if (!app || !existsSync(join(app, 'state-data'))) {
  console.error('usage: node scripts/build-registry.mjs --app-dir <ORHUNTPLAN checkout> [--check]');
  process.exit(2);
}
const readJson = (f, none = null) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : none);
const OUT = join(ROOT, 'data', 'registry');
const hubs = readJson(join(OUT, 'hubs.json')).states;
const draws = readJson(join(ROOT, 'data/western/draw-sources.json'), { states: {} }).states;

const handEntries = (slug) =>
  (hubs[slug] || []).map((h) => {
    const y = yearIn(h.title);
    return {
      title: h.title, url: h.url, type: typeOf({ url: h.url }), feeds: h.feeds || feedsOf(h.title, '', h.url), feeds_only: !!h.feeds, regulation_year: y.text, year: y.year,
      cited: false, published: null, last_fetched: null, sha256: null, bytes: null, last_modified: null, release_window: h.release_window || null, from: ['hand list'], status: h.status,
    };
  });

// Hosts whose pages are ours to watch: the state's own agencies. Other addresses in an inventory (blocked map hosts,
// examples) are kept only when a file was read from them.
const AGENCY = /(^|\.)(gov|us)$|(^|\.)(myodfw|ndowlicensing|azgfd|eregulations|ndow|utahdraws|azgfd-portal-wordpress-pantheon\.s3\.us-west-2\.amazonaws|cpw\.widen(collective)?)\.(com|org|net)$|widen\.net$|widencollective\.com$/;
const agencyHost = (url) => {
  try {
    return AGENCY.test(new URL(url).host) && !/(census|nationalmap|blm|usda|usgs)\.gov$/.test(new URL(url).host);
  } catch {
    return false;
  }
};

let bad = 0;
function save(slug, doc) {
  const file = join(OUT, `${slug}.json`);
  const text = `${JSON.stringify(doc, null, 1)}\n`;
  if (check) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== text) {
      console.error(`${slug}: data/registry/${slug}.json is out of date`);
      bad = 1;
    }
  } else {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(file, text);
  }
  const n = doc.sources;
  console.log(`${slug}: ${n.length} sources (${n.filter((s) => s.cadence === 'weekly').length} checked weekly, ${n.filter((s) => s.members).length} of them series, ${n.filter((s) => s.sha256).length} with a checksum)`);
}

for (const { st, slug, name } of CROSS_STATE) {
  const records = {};
  for (const rel of [`planner-data/${st}/sources/source_record.json`, `state-data/${st}/sources/source_record.json`]) Object.assign(records, readJson(join(app, rel), { files: {} }).files);
  const cited = new Set([...Object.keys(readJson(join(ROOT, `data/western/sources/${slug}.json`), { files: {} }).files), ...Object.keys((draws[slug] || {}).files || {})]);
  const entries = Object.entries(records)
    .filter(([, r]) => /^https?:\/\//.test(r.url || ''))
    .map(([file, r]) => entryFromRecord(file, r, { cited: cited.has(file), clean: (t) => cleanTitle(t) || null }));
  const known = new Set(entries.map((e) => urlKey(e.url)));
  const md = readFileSync(join(app, `state-data/${st}/inventory/SOURCE_INVENTORY.md`), 'utf8');
  const named = inventoryUrls(md).filter((u) => !known.has(urlKey(u.url)) && agencyHost(u.url) && !notASource(u.url)).map((u) => ({ ...u, title: u.title && u.title.length > 3 ? u.title : null }));
  for (const u of tellApart(named)) {
    const y = yearIn(`${u.title || ''} ${u.url.replace(/.*\//, '')}`);
    entries.push({ title: u.title ? cleanTitle(u.title) : null, url: u.url, type: typeOf({ url: u.url }), feeds: feedsOf(u.title, '', u.url), regulation_year: y.text, year: y.year, cited: false, published: null, last_fetched: null, sha256: null, bytes: null, last_modified: null, release_window: null, from: ['source inventory'], file: u.url.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, (q) => q.slice(0, 40)) });
  }
  entries.push(...handEntries(slug));
  const sources = assemble(entries, { currentYear: 2026 });
  for (const s of sources) if (!s.title) s.title = s.url.replace(/^https?:\/\/(www\.)?/, '');
  save(slug, { slug, state: name, st: st.toUpperCase(), generatedBy: 'scripts/build-registry.mjs', filesRead: Object.keys(records).length, sources });
}

// Oregon: the app names its ODFW files instead of keeping one record per file, so the registry is the hand list plus
// the file names the app gives (no address or checksum was kept for those; they are listed, not checked).
{
  const src = readJson(join(ROOT, 'data/app/oregon/sources.json'), {});
  const names = new Set();
  for (const m of Object.values(src.fileMetadata || {})) for (const n of ((m && m.meta) || m || {}).source_files || []) names.add(n);
  save('oregon', { slug: 'oregon', state: 'Oregon', st: 'OR', generatedBy: 'scripts/build-registry.mjs', filesRead: names.size, sources: assemble(handEntries('oregon'), { currentYear: 2026 }), filesNamedByTheApp: [...names].sort() });
}
save('_shared', { slug: '_shared', state: 'All states', st: null, generatedBy: 'scripts/build-registry.mjs', filesRead: 0, sources: assemble(handEntries('_shared'), { currentYear: 2026 }) });
process.exit(bad);
