// Checks dist/_data/ after the build: every file on a sealed path is an AES-GCM envelope (never plain JSON), and
// every file left plain (functions/_lib/sealed.js public list) carries no paid key and no paid agency text.
//
//   node scripts/check-sealed.mjs [dist]       exit 1 on any problem (also run by build.mjs and scripts/qa.mjs)
//
// Paid keys come from src/western-fields.mjs (odds figures, planner keys, paid `extra` / `quota` / feature keys,
// PAID_TEXT_RE) plus the Oregon/Idaho record keys appOdds / pointDrawRows. Every Oregon/Idaho file under _data is
// on a sealed path (their public fields, src/data.mjs PUBLIC_FIELDS, are published under dist/data/ instead), so
// one of them left plain fails the first check.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hasSealHeader, isSealedDataPath } from '../functions/_lib/sealed.js';
import {
  PAID_EXTRA_RE, PAID_ODDS_FIELDS, PAID_PLANNER_KEYS, PAID_QUOTA_RE, PAID_TEXT_RE, PUBLIC_ODDS_FIELDS, isPaidFeatureKey,
} from '../src/western-fields.mjs';

const PAID_ANYWHERE = new Set([...PAID_ODDS_FIELDS, ...PAID_PLANNER_KEYS, 'linesExtra', 'appOdds', 'pointDrawRows']);
const PUBLIC_ODDS = new Set(PUBLIC_ODDS_FIELDS);

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

/** A Washington rule's own filing history ("WSR 26-09-032 (Order 25-21), …, filed 4/7/26"), not a draw history. */
const isRuleHistory = (k, x) => k === 'history' && typeof x === 'string' && /^WSR \d/.test(x);

/** Paid keys / text in one parsed public document: ["<json path>: <why>", …] (first 5). */
export function paidInPublic(doc, slug = null) {
  const found = [];
  const textRe = slug ? PAID_TEXT_RE[slug] : null;
  const visit = (v, path, parent) => {
    if (found.length >= 5) return;
    if (typeof v === 'string') {
      if (textRe && textRe.test(v)) found.push(`${path}: paid agency text "${v.slice(0, 60)}"`);
      return;
    }
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      v.forEach((x, i) => visit(x, `${path}[${i}]`, parent));
      return;
    }
    for (const [k, x] of Object.entries(v)) {
      const p = `${path}.${k}`;
      if (PAID_ANYWHERE.has(k) && !isRuleHistory(k, x)) found.push(`${p}: paid key`);
      else if (parent === 'extra' && PAID_EXTRA_RE.test(k)) found.push(`${p}: paid extra key`);
      else if (parent === 'quota' && PAID_QUOTA_RE.test(k)) found.push(`${p}: paid quota key`);
      else if (parent === 'features' && isPaidFeatureKey(k)) found.push(`${p}: paid feature key`);
      else if (parent === 'odds' && !PUBLIC_ODDS.has(k)) found.push(`${p}: odds key outside PUBLIC_ODDS_FIELDS`);
      visit(x, p, k);
    }
  };
  visit(doc, '$', null);
  return found;
}

/** { problems: string[], sealed, plain } for <out>/_data. */
export function checkSealed(out) {
  const base = join(out, '_data');
  const problems = [];
  let sealed = 0;
  let plain = 0;
  if (!existsSync(base)) return { problems, sealed, plain };
  for (const f of walk(base)) {
    const rel = '/' + f.slice(out.length).replace(/\\/g, '/').replace(/^\/+/, '');
    const bytes = readFileSync(f);
    if (isSealedDataPath(rel)) {
      if (!hasSealHeader(bytes)) problems.push(`${rel}: paid file is not encrypted`);
      else sealed += 1;
      continue;
    }
    plain += 1;
    let doc;
    try {
      doc = JSON.parse(bytes.toString('utf8'));
    } catch (e) {
      problems.push(`${rel}: public file is not JSON (${e.message})`);
      continue;
    }
    const slug = (rel.match(/^\/_data\/w\/([a-z0-9-]+)\//) || [])[1] || null;
    for (const x of paidInPublic(doc, slug)) problems.push(`${rel} ${x}`);
  }
  return { problems, sealed, plain };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const out = resolve(process.argv[2] || 'dist');
  const r = checkSealed(out);
  for (const p of r.problems) console.error(`error: ${p}`);
  console.log(`check-sealed: ${r.sealed} sealed, ${r.plain} plain, ${r.problems.length} problem(s)`);
  if (r.problems.length) process.exitCode = 1;
}
