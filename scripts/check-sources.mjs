#!/usr/bin/env node
// Has an agency changed a page or file the site's data comes from?
//
//   node scripts/check-sources.mjs [--state alaska,idaho] [--host idfg.idaho.gov,…] [--skip-host …] [--all]
//                                  [--delay 3000] [--minutes 60] [--max N] [--state-dir DIR] [--report FILE] [--dry-run]
//   node scripts/check-sources.mjs --accept <slug>:<source id> [--note "what you did"]     mark a change as read
//   node scripts/check-sources.mjs --report-only [--report FILE]
//
// Reads data/registry/<slug>.json (scripts/build-registry.mjs) and keeps data/registry/snapshots/<slug>.json. It never
// writes hunt data. For each source it records the answer, a checksum, the title, the page's words (a checksum of the
// text without scripts, menus, one-time ids and clocks) and its links to files, and says whether it is unchanged,
// changed, moved, unreachable, blocked, or links to a newer hunting year (scripts/lib/source-check-core.mjs).
//
// Manners: robots.txt is followed, one request at a time to a host with --delay ms between them (more when robots.txt
// asks), conditional requests (ETag / Last-Modified), a file whose headers match the copy on record is not downloaded
// again, two retries with growing waits, a plain User-Agent with no personal details. A bot check, login or refusal is
// recorded as "blocked" and never worked around.
//
// Default: the sources marked `cadence: weekly` (current years, web pages, cited files). --all adds older years.
// --state-dir: where a scheduled run keeps its own copy between runs (the GitHub workflow's cache); it is merged with
// the committed snapshots, so no version is lost, and the committed files stay as they are.
// Exit 0 when the check ran, whatever it found; 2 on wrong use.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLAGGED, acceptReview, applyCheck, blockedBy, classify, docLinks, mergeRecord, pageText, reportMarkdown, robotsRules, sha256, titleOf } from './lib/source-check-core.mjs';

// Node's fetch uses the machine's proxy settings only with this switch, which must be set before it starts.
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && process.env.NODE_USE_ENV_PROXY !== '1') {
  const r = spawnSync(process.execPath, ['--no-warnings', ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
  process.exit(r.status ?? 1);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REG = join(ROOT, 'data', 'registry');
const args = process.argv.slice(2);
const val = (k, d = null) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const list = (k) => (val(k) ? val(k).split(',').map((s) => s.trim()).filter(Boolean) : null);
const has = (k) => args.includes(k);
const readJson = (f, none = null) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : none);

const UA = 'Mozilla/5.0 (compatible; SourceCheck/1.0; weekly change check)';
const DELAY = Number(val('--delay', 3000));
const TIMEOUT = 45000;
const MAX_BYTES = 60 * 1024 * 1024;
const RETRY_WAITS = [6000, 25000];
const stateDir = val('--state-dir') && resolve(val('--state-dir'));
const snapFile = (dir, slug) => join(dir, `${slug}.json`);
const COMMITTED = join(REG, 'snapshots');
const saveDir = stateDir || COMMITTED;

const slugs = readdirSync(REG).filter((f) => /^[a-z_-]+\.json$/.test(f)).map((f) => f.slice(0, -5)).filter((s) => (readJson(join(REG, `${s}.json`)) || {}).sources && s !== 'discrepancies');
const wanted = list('--state');
if (wanted && wanted.some((s) => !slugs.includes(s))) {
  console.error(`unknown state: ${wanted.filter((s) => !slugs.includes(s)).join(', ')}`);
  process.exit(2);
}
const states = slugs.map((slug) => {
  const reg = readJson(join(REG, `${slug}.json`));
  const kept = readJson(snapFile(COMMITTED, slug), { sources: {} }).sources;
  const own = stateDir ? readJson(snapFile(stateDir, slug), { sources: {} }).sources : {};
  const sources = {};
  for (const id of new Set([...Object.keys(kept), ...Object.keys(own)])) sources[id] = mergeRecord(kept[id], own[id]);
  const held = readJson(join(REG, 'hunts', `${slug}.json`));
  return { slug, name: reg.state, sources: reg.sources, snap: { slug, sources }, heldYear: held && held.years ? Math.max(...held.years.map(Number)) : null };
});
const save = () => {
  if (has('--dry-run')) return;
  mkdirSync(saveDir, { recursive: true });
  for (const s of states) {
    if (!Object.keys(s.snap.sources).length) continue;
    const sorted = Object.fromEntries(Object.entries(s.snap.sources).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(snapFile(saveDir, s.slug), `${JSON.stringify({ slug: s.slug, sources: sorted }, null, 1)}\n`);
  }
};
const report = (counts, at) => {
  const file = val('--report');
  const r = reportMarkdown({ states, at, counts });
  if (file) {
    mkdirSync(dirname(resolve(file)), { recursive: true });
    writeFileSync(file, r.text);
  }
  return r;
};

if (has('--accept')) {
  const [slug, id] = String(val('--accept')).split(':');
  const s = states.find((x) => x.slug === slug);
  if (!s || !s.snap.sources[id]) {
    console.error(`no snapshot for ${val('--accept')}`);
    process.exit(2);
  }
  if (!s.snap.sources[id].review) console.log('Nothing was waiting on that source.');
  s.snap.sources[id] = acceptReview(s.snap.sources[id], { at: new Date().toISOString(), note: val('--note', '') });
  save();
  console.log(`Marked as read: ${slug}:${id}`);
  process.exit(0);
}
if (has('--report-only')) {
  const r = report(null, new Date().toISOString());
  if (!val('--report')) console.log(r.text);
  console.log(`${r.waiting} waiting for review`);
  process.exit(0);
}

/* ------------------------------------------------------------------ requests -- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const headersOf = (res) => Object.fromEntries(res.headers.entries());
const isHtml = (ct) => /text\/html|application\/xhtml|^(?:text|application)\/xml|\+xml/i.test(ct || '');
// What fetch says when the proxy this computer must use refuses an address.
const PROXY_NO = /request was cancelled|proxy response|tunnel/i;

async function readBody(res, max = MAX_BYTES) {
  const chunks = [];
  let n = 0;
  for await (const c of res.body || []) {
    n += c.length;
    if (n > max) throw new Error(`larger than ${Math.round(max / 1048576)} MB`);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/** One request with a timeout → the `now` record classify() reads. */
async function look(entry, rec) {
  const last = rec && rec.versions[rec.versions.length - 1];
  const headers = { 'user-agent': UA, accept: '*/*', 'accept-language': 'en-US,en;q=0.8' };
  if (last && rec.etag) headers['if-none-match'] = rec.etag;
  if (last && rec.last_modified) headers['if-modified-since'] = rec.last_modified;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error(`no answer in ${TIMEOUT / 1000} s`)), TIMEOUT * (entry.type === 'html' ? 1 : 3));
  try {
    const res = await fetch(entry.url, { headers, redirect: 'follow', signal: ctl.signal });
    const h = headersOf(res);
    const now = { http: res.status, final_url: res.url || entry.url, etag: h.etag ?? null, last_modified: h['last-modified'] ?? null };
    if (res.status === 304) return { ...now, ok: true, not_modified: true, final_url: last.final_url, etag: h.etag ?? rec.etag ?? null, last_modified: h['last-modified'] ?? rec.last_modified ?? null };
    const html = isHtml(h['content-type']);
    if (res.status >= 400) {
      const text = html ? (await readBody(res, 2e6).catch(() => Buffer.alloc(0))).toString('utf8') : '';
      ctl.abort();
      return { ...now, ok: false, retry: res.status >= 500 || res.status === 429, retry_after: Number(h['retry-after']) || 0, blocked: blockedBy({ status: res.status, headers: h, text }) };
    }
    const wantsFile = ['pdf', 'xlsx', 'csv'].includes(entry.type);
    if (!html) {
      const size = Number(h['content-length']) || null;
      // The headers say it is the copy on record: no need to download it again.
      const same = last ? now.last_modified && last.last_modified === now.last_modified && (!size || !last.bytes || last.bytes === size) : now.last_modified && entry.sha256 && entry.last_modified === now.last_modified && size && entry.bytes === size;
      if (same) {
        ctl.abort();
        return { ...now, ok: true, sha256: last ? last.sha256 : entry.sha256, bytes: last ? last.bytes : size, by_headers: true };
      }
      const buf = await readBody(res);
      return { ...now, ok: true, sha256: sha256(buf), bytes: buf.length };
    }
    const buf = await readBody(res, 12e6);
    const text = buf.toString('utf8');
    const blocked = blockedBy({ status: res.status, headers: h, text });
    if (blocked) return { ...now, ok: false, blocked };
    if (wantsFile) return { ...now, ok: false, error: 'A web page came back instead of the file' };
    const words = pageText(text);
    return { ...now, ok: true, sha256: sha256(buf), bytes: buf.length, title: titleOf(text), text_sha: sha256(words), links: docLinks(text, now.final_url) };
  } catch (e) {
    const why = (e.cause && (e.cause.message || e.cause.code)) || e.message || String(e);
    if (process.env.NODE_USE_ENV_PROXY === '1' && PROXY_NO.test(why)) return { ok: false, http: null, not_allowed_here: true };
    return { ok: false, http: null, retry: !/larger than/.test(why), error: `No answer: ${String(why).slice(0, 120)}` };
  } finally {
    clearTimeout(timer);
  }
}

/* ----------------------------------------------------------------------- run -- */

const hosts = list('--host');
const skip = list('--skip-host') || [];
const queues = new Map();
let picked = 0;
let left = 0;
const cap = Number(val('--max', Infinity));
for (const s of states) {
  if (wanted && !wanted.includes(s.slug)) continue;
  for (const e of s.sources) {
    if (e.cadence !== 'weekly' && !has('--all')) continue;
    const host = new URL(e.url).host;
    if ((hosts && !hosts.includes(host)) || skip.includes(host)) {
      left += 1;
      continue;
    }
    if (picked >= cap) continue;
    picked += 1;
    if (!queues.has(host)) queues.set(host, []);
    queues.get(host).push({ s, e });
  }
}
const started = Date.now();
const stopAt = started + Number(val('--minutes', 90)) * 60000;
const maxYear = new Date().getUTCFullYear() + 1;
const counts = {};
let done = 0;
let late = 0;
console.log(`${picked} sources on ${queues.size} hosts${left ? ` (${left} on hosts left out of this run)` : ''}`);

async function runHost(host, jobs) {
  let robots = robotsRules('');
  try {
    const r = await fetch(`https://${host}/robots.txt`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
    if (r.ok && !isHtml(r.headers.get('content-type'))) robots = robotsRules(await r.text());
  } catch {
    /* no robots.txt answer: the page requests below say whether the host can be reached */
  }
  const wait = Math.max(DELAY, Math.min(30, robots.delay || 0) * 1000);
  let dead = 0;
  for (const { s, e } of jobs) {
    if (Date.now() > stopAt) {
      late += 1;
      continue;
    }
    await sleep(wait + Math.random() * 500);
    const u = new URL(e.url);
    const rec = s.snap.sources[e.id] || null;
    let now;
    if (!robots.allow(u.pathname + u.search)) now = { ok: false, http: null, robots: true };
    else {
      now = await look(e, rec);
      for (const w of dead >= 3 ? [] : RETRY_WAITS) {
        if (now.ok || !now.retry) break;
        await sleep(Math.max(w, Math.min(now.retry_after || 0, 120) * 1000));
        now = await look(e, rec);
      }
    }
    dead = now.http === null && !now.blocked ? dead + 1 : 0; // a host that stays silent gets no more retries
    const last = rec && rec.versions[rec.versions.length - 1];
    const prevYear = rec ? Math.max(0, ...rec.versions.map((v) => v.year || 0)) : null;
    const found = classify({ now, prev: last || null, known: e, heldYear: s.heldYear, prevYear, maxYear });
    s.snap.sources[e.id] = applyCheck(rec, e, now, found, new Date().toISOString());
    counts[found.class] = (counts[found.class] || 0) + 1;
    done += 1;
    if (FLAGGED.includes(found.class)) console.log(`${found.class.padEnd(11)} ${s.slug}:${e.id}  ${found.note || ''}`.slice(0, 230));
    if (done % 100 === 0) {
      save();
      console.log(`… ${done}/${picked}, ${Math.round((Date.now() - started) / 60000)} min`);
    }
  }
}
await Promise.all([...queues].map(([h, jobs]) => runHost(h, jobs)));
save();
const at = new Date().toISOString();
if (!has('--dry-run') && done) {
  // The run log the /data-quality/ page shows: one line a run, only ever added to.
  const logFile = join(stateDir || REG, 'runs.json');
  const log = readJson(logFile, []);
  log.push({ at, kind: 'source check', states: states.filter((s) => !wanted || wanted.includes(s.slug)).length, checked: done, not_checked: left + late, counts });
  mkdirSync(dirname(logFile), { recursive: true });
  writeFileSync(logFile, `${JSON.stringify(log, null, 1)}\n`);
}
const r = report(counts, at);
console.log(`Checked ${done} in ${Math.round((at ? Date.parse(at) - started : 0) / 60000)} min: ${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing'}${late ? `; ${late} not reached before the time limit` : ''}. ${r.waiting} waiting for review.`);
if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `waiting=${r.waiting}\nchecked=${done}\n`, { flag: 'a' });
