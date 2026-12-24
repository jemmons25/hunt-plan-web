// Paid figures in public text, read back from the built site (also run by scripts/qa.mjs).
//
//   node scripts/check-paid-text.mjs [dist]        exit 1 on any problem
//
// For every western state (and Idaho's cross-state files) the search set is built again from the build's own
// encrypted paid shards (dist/_data/w/<slug>/paid/*.json, opened with the build key: PAID_DATA_KEY or the local
// dev key file), not from the cache the build used:
//   - paid lines: every agency line in a paid record that prints two or more of that record's paid figures
//     (src/western-fields.mjs paidTextIndex; the hunts' own listing rows excepted);
//   - paid tuples per hunt: the figure cells of its paid `extra` (applications / average points, Digest row
//     applicants / max-point applicants / success) and its applicants + drawn pairs (whole hunt and each point
//     level, both orders, both 10 or more), as consecutive numbers.
// Then every public place is read: the public shards and draws (dist/_data/w/<slug>/pub/), every file under
// dist/data/w/<slug>/ (Hunt Finder list, rules index, planner pub-*.json and meta.json), the state's static HTML
// (/<slug>/**, /deadlines/) and every Function-rendered hunt page (src/western-hunt-render.mjs, as the Function
// calls it). A public text that holds a paid line, a hunt text that holds one of its own tuples, and any working
// note (INTERNAL_NOTE_RE) is a problem. Withheld lines keep their marker (paid_line_withheld / paid_text_withheld).

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openBytes, hasSealHeader } from '../functions/_lib/sealed.js';
import { resolveBuildKey } from './seal-data.mjs';
import {
  INTERNAL_NOTE_RE, holdsPaidLine, holdsTuple, huntListingRows, huntRefs, normText, numberTokens, paidTextIndex,
} from '../src/western-fields.mjs';
import { renderHuntPage } from '../src/western-hunt-render.mjs';
import { CROSS_STATE_SLUGS, WESTERN_SLUGS } from '../src/western-slugs.mjs';

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const PLUMBING = /^(?:_.*|file|files|data_file|from|url|urls|href|id|ids|code|codes|recordId|record_id|joinKey|join_key|.*_ids?|.*_refs?|ref|refs|from_files|generated_by|format|slug|st|state|species|units|anchor)$/;

/** Every string of a JSON value with its key: [key, text]. */
function* strings(v, key = null) {
  if (typeof v === 'string') yield [key, v];
  else if (Array.isArray(v)) for (const x of v) yield* strings(x, key);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) yield* strings(x, k);
}

/** Visible text of an HTML page (tags out, entities decoded). */
const htmlText = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(?:br|p|li|tr|td|th|div|h\d|code|blockquote)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&nbsp;/g, ' ');

/** Applicants + drawn pairs of one paid hunt (whole hunt and point levels) and its paid extra tuples. */
function huntTuples(paidHunt, index, pubHunt) {
  const out = [];
  const add = (t) => { if (t.length >= 2 && t.every((x) => typeof x === 'number' && Number.isFinite(x)) && !out.some((o) => o.join() === t.join())) out.push(t); };
  const pair = (a, d) => {
    if (typeof a !== 'number' || typeof d !== 'number' || Math.min(a, d) < 10) return;
    add([a, d]);
    add([d, a]);
  };
  for (const o of paidHunt.odds || []) {
    pair(o.applicants_first_choice, o.tags_drawn_first_choice);
    for (const r of o.by_point_level || []) pair(r.applicants, r.drawn);
  }
  for (const y of paidHunt.history || []) pair(y.applicants ?? y.applicants_first_choice, y.drawn ?? y.tags_drawn_first_choice);
  for (const r of huntRefs(pubHunt)) for (const t of index.tuplesByRef.get(r) || []) add(t);
  return out;
}

/** A public hunt's own public numbers (tag counts, hunt and unit numbers): a tuple holding one is no finding. */
const publicNumbers = (h) =>
  new Set(
    [h.tags_total, h.tags_resident, h.tags_nonresident, ...[h.hunt_id, ...(h.units || [])].flatMap((x) => numberTokens(x ?? '').map((t) => Number(t.replace(/,/g, ''))))].filter(
      (x) => typeof x === 'number',
    ),
  );

// Dates and times are not counts: taken out before a text's numbers are compared with a tuple.
const DATES_RE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*\d{1,2}(?:\s*,?\s*\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{1,2}\/\d{1,2}\s*[-–]\s*\d{1,2}\/\d{1,2}|\d{1,2}:\d{2}/gi;
const undated = (s) => s.replace(DATES_RE, ' ');
const LINE_KEY = /^(?:line|quote|lines|quotes|.*_line|.*_lines|.*_row|.*_rows)$/;

export async function checkPaidText(out, { render = true, log = () => {} } = {}) {
  const problems = [];
  const counts = {};
  const { key: rawKey } = resolveBuildKey();
  const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['decrypt']);
  const readJson = async (file) => {
    const rel = '/' + file.slice(out.length).replace(/\\/g, '/').replace(/^\/+/, '');
    const bytes = readFileSync(file);
    const text = hasSealHeader(bytes) ? new TextDecoder().decode(await openBytes(key, rel, bytes)) : bytes.toString('utf8');
    return JSON.parse(text);
  };
  const site = existsSync(join(out, '_data', 'w', 'site.json')) ? JSON.parse(readFileSync(join(out, '_data', 'w', 'site.json'), 'utf8')) : null;
  for (const slug of CROSS_STATE_SLUGS) {
    const base = join(out, '_data', 'w', slug);
    const c = (counts[slug] = { paidLines: 0, files: 0, pages: 0, hunts: 0, problems: 0 });
    const found = (where, why, text) => {
      c.problems += 1;
      if (c.problems <= 20) problems.push(`${slug} ${where}: ${why} "${normText(text).slice(0, 90)}"`);
    };
    // Paid side, from the sealed shards.
    const paidHunts = {};
    const statePaid = {};
    if (existsSync(join(base, 'paid'))) {
      for (const f of walk(join(base, 'paid'))) {
        const name = f.slice(join(base, 'paid').length + 1);
        if (/^\d+\.json$/.test(name)) Object.assign(paidHunts, (await readJson(f)).hunts);
        else if (/^state-.+\.json$/.test(name)) {
          const doc = await readJson(f);
          (statePaid[doc.key] ||= []).push(...(doc.records || []));
        }
      }
    }
    // Public hunts (shards).
    const pubHunts = {};
    const pubFiles = [...walk(join(base, 'pub'))];
    for (const f of pubFiles) if (/\/\d+\.json$/.test(f)) Object.assign(pubHunts, JSON.parse(readFileSync(f, 'utf8')).hunts);
    const index = paidTextIndex(paidHunts, statePaid, { publicRows: huntListingRows(Object.values(pubHunts)) });
    c.paidLines = index.size;
    const tuplesByCode = new Map();
    const tuplesByRecord = new Map();
    for (const [code, h] of Object.entries(pubHunts)) {
      if (!paidHunts[code]) continue;
      const t = huntTuples(paidHunts[code], index, h);
      const pubNums = publicNumbers(h);
      const own = t.filter((x) => !x.some((n) => pubNums.has(n)));
      tuplesByCode.set(code, own);
      if (h.recordId) tuplesByRecord.set(h.recordId, own);
    }
    const scanValue = (where, value, tuples = null) => {
      for (const [k, s] of strings(value)) {
        if (PLUMBING.test(k || '')) continue;
        if (INTERNAL_NOTE_RE.test(s)) found(where, `working note in ${k}`, s);
        if (numberTokens(s).length < 2) continue;
        if (holdsPaidLine(index, s)) found(where, `paid line in ${k}`, s);
        else if (tuples && LINE_KEY.test(k || '') && s.length <= 240 && holdsTuple(tuples, undated(s))) found(where, `paid figures in ${k}`, s);
      }
    };
    for (const f of pubFiles) {
      const doc = JSON.parse(readFileSync(f, 'utf8'));
      c.files += 1;
      if (doc.hunts && !Array.isArray(doc.hunts)) for (const [code, h] of Object.entries(doc.hunts)) { scanValue(`${f.slice(out.length)} ${code}`, h, tuplesByCode.get(code)); c.hunts += 1; }
      else scanValue(f.slice(out.length), doc);
    }
    for (const f of walk(join(out, 'data', 'w', slug))) {
      if (!f.endsWith('.json')) continue;
      const doc = JSON.parse(readFileSync(f, 'utf8'));
      c.files += 1;
      if (Array.isArray(doc.hunts) && doc.hunts.length && doc.hunts[0] && doc.hunts[0].record_id) {
        for (const h of doc.hunts) scanValue(`${f.slice(out.length)} ${h.record_id}`, h, tuplesByRecord.get(h.record_id));
        const { hunts, ...rest } = doc;
        scanValue(f.slice(out.length), rest);
      } else scanValue(f.slice(out.length), doc);
    }
    // Static pages of the state, and the deadlines page (every state's draws).
    const pages = [...walk(join(out, slug))].filter((f) => f.endsWith('.html'));
    if (slug === CROSS_STATE_SLUGS[0]) pages.push(...[...walk(join(out, 'deadlines'))].filter((f) => f.endsWith('.html')));
    const scanText = (where, html, tuples = null) => {
      const text = htmlText(html);
      if (INTERNAL_NOTE_RE.test(text)) {
        const m = text.match(INTERNAL_NOTE_RE);
        found(where, 'working note', text.slice(Math.max(0, m.index - 40), m.index + 60));
      }
      for (const line of text.split(/\n+/)) if (numberTokens(line).length >= 2 && holdsPaidLine(index, line)) found(where, 'paid line', line);
      // Quoted agency lines: none may run through one of the hunt's paid tuples.
      if (tuples) for (const m of html.matchAll(/<code class="agency-line">([\s\S]*?)<\/code>/g)) if (holdsTuple(tuples, undated(htmlText(m[1])))) found(where, 'paid figures in a quoted line', htmlText(m[1]));
    };
    for (const f of pages) { scanText(f.slice(out.length), readFileSync(f, 'utf8')); c.pages += 1; }
    // Function-rendered hunt pages.
    const pageMeta = existsSync(join(base, 'pub', 'page.json')) ? JSON.parse(readFileSync(join(base, 'pub', 'page.json'), 'utf8')) : null;
    const drawsDoc = existsSync(join(base, 'pub', 'draws.json')) ? JSON.parse(readFileSync(join(base, 'pub', 'draws.json'), 'utf8')) : null;
    if (render && site && pageMeta && WESTERN_SLUGS.includes(slug)) {
      for (const [code, h] of Object.entries(pubHunts)) {
        const html = renderHuntPage({ site, meta: pageMeta, hunt: h, draws: (drawsDoc && drawsDoc.records) || [] }).html;
        scanText(`/${slug}/hunts/${code}/`, html, tuplesByCode.get(code));
        c.pages += 1;
      }
    }
    log(`paid text ${slug}: ${c.paidLines} paid lines, ${c.hunts} public hunts, ${c.files} public files, ${c.pages} pages, ${c.problems} problem(s)`);
  }
  return { problems, counts };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const out = resolve(process.argv[2] || 'dist');
  const r = await checkPaidText(out, { log: console.log, render: !process.argv.includes('--no-render') });
  for (const p of r.problems) console.error(`error: ${p}`);
  const total = Object.values(r.counts).reduce((n, c) => n + c.problems, 0);
  console.log(`check-paid-text: ${total} problem(s)`);
  if (total) process.exitCode = 1;
}
