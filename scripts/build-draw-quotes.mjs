// Agency quotes for the "How the draw works" pages: data/draw-systems/quotes.json.
//
//   node scripts/build-draw-quotes.mjs --app-dir <ORHUNTPLAN checkout> [--check]
//
// The pages (src/draw-systems/<slug>.mjs) name a quote by its first words, and its last words when it is trimmed:
//   'Most tags (75 percent)…remaining first-choice applicants'
// This script finds each one in the app repo's checked rules sheet (state-data/<st>/inventory/RULES_SHEET.md) or
// planner-data/<st>/planner.json and writes the agency's full words, the file, page and web address. A key that is
// not found stops the script: no quote is ever typed by hand. Oregon has no rules sheet; ODFW's words are read from
// data/draw-systems/oregon-odfw.json, saved from myodfw.com with its web addresses and read date. Lines from a booklet
// that the rules sheets leave out are in data/draw-systems/added-quotes.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATES } from '../src/states.mjs';
import { sourceFilesOf } from '../src/state-pages.mjs';
import { DRAW_RULE_SLUGS } from '../engine/draw-rules/index.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const APP = arg('--app-dir') || process.env.HUNTPLAN_APP_DIR;
const OUT = join(ROOT, 'data', 'draw-systems', 'quotes.json');
if (!APP) { console.error('Give --app-dir <ORHUNTPLAN checkout>'); process.exit(2); }

const FILE_RE = /([\w.\-—–,&+ ]+?\.(?:pdf|html|xlsx))/;
const URL_RE = /https?:\/\/[^\s`|)]+/;
const clean = (s) => s.replace(/\s+/g, ' ').trim();

/** Every quote in a rules sheet: [{ text, file, page, url }], and the web address of every file it names. */
export function sheetQuotes(md) {
  const urls = {};
  const alias = {};
  const quotes = [];
  let pending = [];
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    const u = URL_RE.exec(line);
    const files = [...line.matchAll(/`(?:sources\/raw\/)?([^`]+\.(?:pdf|html|xlsx))`/g)].map((m) => m[1]);
    const bare = /File: (?:sources\/raw\/)?(\S+\.(?:pdf|html|xlsx))/.exec(line);
    if (bare) files.unshift(bare[1]);
    if (u && files.length) urls[files[0]] ||= u[0].replace(/[.,;]$/, '');
    const row = /^\| ([^|]+) \| `([^`]+)` \| (https?:\S+) \|/.exec(line);
    if (row) alias[row[1].trim().toLowerCase()] = row[2];
    const body = line.replace(/^>\s?/, '').trim();
    if (/^(\*?Source|Where:)/i.test(body)) {
      let file = files[0] || null;
      if (!file) for (const [k, f] of Object.entries(alias)) if (body.toLowerCase().includes(k)) { file = f; break; }
      const p = /PDF pages? (\d+)/i.exec(body) || /\bpages? (\d+)/i.exec(body);
      for (const q of pending) Object.assign(q, { file, page: p ? Number(p[1]) : null, url: u ? u[0].replace(/[.,;]$/, '') : null });
      pending = [];
    } else if (line.startsWith('>') && body) {
      const q = { text: clean(body.replace(/^Agency's words:\s*/, '')).replace(/^["“](.*)["”]$/, '$1'), file: null, page: null, url: null };
      quotes.push(q);
      pending.push(q);
    }
  }
  return { quotes, urls };
}
function plannerQuotes(node, out = []) {
  if (Array.isArray(node)) node.forEach((x) => plannerQuotes(x, out));
  else if (node && typeof node === 'object') {
    if (typeof node.quote === 'string' && node.file) out.push({ text: clean(node.quote), file: String(node.file).split('/').pop(), page: node.page ?? null, url: node.url || null });
    Object.values(node).forEach((x) => plannerQuotes(x, out));
  }
  return out;
}

/** 'first words…last words' (or the whole quote) → the agency's words between them, or null. */
export function pick(text, key) {
  const [a, b] = key.split('…').map((s) => s.trim());
  const i = text.indexOf(a);
  if (i < 0) return null;
  if (b === undefined) return a;
  if (!b) return text.slice(i);
  const j = text.indexOf(b, i + a.length);
  return j < 0 ? null : text.slice(i, j + b.length);
}
export function keysIn(node, out = new Set()) {
  if (Array.isArray(node)) node.forEach((x) => keysIn(x, out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'q' || k === 'noteQ') [].concat(v).forEach((s) => out.add(s));
      else if (k === 'short') v.forEach((card) => [].concat(card[2]).forEach((s) => out.add(s)));
      else keysIn(v, out);
    }
  }
  return out;
}

const ADDED = JSON.parse(readFileSync(join(ROOT, 'data', 'draw-systems', 'added-quotes.json'), 'utf8'));
const result = {};
const missing = [];
for (const slug of DRAW_RULE_SLUGS) {
  const page = (await import(`../src/draw-systems/${slug}.mjs`)).default;
  const st = STATES.find((s) => s.slug === slug).abbr.toLowerCase();
  let list;
  let urls = {};
  if (slug === 'oregon') {
    list = JSON.parse(readFileSync(join(ROOT, 'data', 'draw-systems', 'oregon-odfw.json'), 'utf8')).quotes;
  } else {
    const sheet = join(APP, 'state-data', st, 'inventory', 'RULES_SHEET.md');
    const planner = join(APP, 'planner-data', st, 'planner.json');
    const s = sheetQuotes(readFileSync(sheet, 'utf8'));
    urls = { ...Object.fromEntries(Object.entries(sourceFilesOf(slug).files).map(([f, v]) => [f, v.url])), ...s.urls };
    list = [...s.quotes, ...(existsSync(planner) ? plannerQuotes(JSON.parse(readFileSync(planner, 'utf8'))) : [])];
  }
  list = [...list, ...(ADDED[slug] || [])];
  result[slug] = {};
  for (const key of [...keysIn(page)].sort()) {
    let hit = null;
    for (const q of list) {
      const text = pick(q.text, key);
      if (text && q.file && (!hit || (!hit.page && q.page))) hit = { quote: text, file: q.file, page: q.page, url: q.url && (!/\.pdf`?$/.test(q.file) || (ADDED[slug] || []).includes(q)) ? q.url : urls[q.file] || q.url };
      if (hit && hit.page) break;
    }
    if (!hit || !hit.url) missing.push(`${slug}: ${key}${hit ? ` (no web address for ${hit.file})` : ''}`);
    else result[slug][key] = hit;
  }
}
if (missing.length) { console.error(`Not found:\n${missing.join('\n')}`); process.exit(1); }
const json = `${JSON.stringify(result, null, 1)}\n`;
if (process.argv.includes('--check')) {
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== json) { console.error('data/draw-systems/quotes.json is out of date'); process.exit(1); }
  console.log('quotes.json matches');
} else {
  writeFileSync(OUT, json);
  console.log(`${Object.values(result).reduce((n, x) => n + Object.keys(x).length, 0)} quotes written`);
}
