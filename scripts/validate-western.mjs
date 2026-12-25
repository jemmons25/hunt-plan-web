#!/usr/bin/env node
// Check every hunt, drawing, fee and draw figure of the 12 states against the rules in src/data-rules.mjs.
//
//   node scripts/validate-western.mjs [--state a,b] [--md FILE] [--json FILE] [--summary FILE] [--strict]
//
// Reads the synced data (.cache/western, data/states). Lists every violation, sorted by priority; none is left out: the
// JSON has one record each and the Markdown names every hunt. Reports only; it never changes data. Exit 0 unless
// --strict and a priority 1 finding exists that is not in data/registry/discrepancies.json (a person has it in hand).

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRIORITY, RULES, checkAppHunt, checkDraws, checkDuplicates, checkFees, checkHunt, checkOdds, priceOnFile } from '../src/data-rules.mjs';
import { CROSS_STATE_SLUGS, WESTERN_SLUGS } from '../src/western-slugs.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = resolve(process.env.HUNTPLAN_WESTERN_CACHE || join(ROOT, '.cache', 'western'));
const args = process.argv.slice(2);
const val = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const readJson = (f, none = null) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : none);
const started = Date.now();
const all = [...CROSS_STATE_SLUGS, 'oregon'].sort();
const slugs = val('--state') ? val('--state').split(',') : all;
if (slugs.some((s) => !all.includes(s))) {
  console.error('unknown state');
  process.exit(2);
}
const drawSources = readJson(join(ROOT, 'data/western/draw-sources.json'), { states: {} }).states;
const findings = [];
const tally = [];
for (const slug of slugs) {
  const before = findings.length;
  const draws = (() => { const d = readJson(join(CACHE, slug, 'draws.json'), []); return d.records || d; })();
  const planner = readJson(join(CACHE, slug, 'planner.pub.json'), {});
  findings.push(...checkDraws(slug, draws), ...checkFees(slug, planner.costs, draws));
  let hunts = 0;
  const pub = readJson(join(CACHE, slug, 'hunts.pub.json'));
  if (pub) {
    const urls = new Set([...Object.keys(readJson(join(ROOT, `data/western/sources/${slug}.json`), { files: {} }).files), ...Object.keys((drawSources[slug] || {}).files || {})]);
    // The current regulation years: every year with at least one hunt in twenty (Alaska and Arizona publish two at once).
    const perYear = new Map();
    for (const h of pub.hunts) if (h.current !== false) perYear.set(h.year, (perYear.get(h.year) || 0) + 1);
    const top = Math.max(...perYear.values());
    const newest = [...perYear].filter(([, n]) => n === top)[0][0];
    const regYears = new Set([...perYear.keys()].filter((y) => y >= newest || perYear.get(y) > top / 20));
    const drawsById = new Map(draws.map((d) => [d.draw_id, d]));
    const drawIds = draws.length ? new Set(drawsById.keys()) : null;
    const bundle = { state: pub.state, planner, drawsById };
    if (WESTERN_SLUGS.includes(slug)) {
      hunts = pub.hunts.length;
      findings.push(...checkDuplicates(slug, pub.hunts));
      for (const h of pub.hunts) {
        findings.push(...checkHunt(slug, h, { drawIds, regYears, urls }));
        if (h.current !== false && h.kind === 'draw') {
          const p = priceOnFile(h, bundle);
          if (!p.ok) findings.push({ rule: 'price-missing', p: 2, state: slug, code: h.code, what: `${p.missing.join(' and ')} · ${h.species}` });
        }
      }
      const paid = (readJson(join(CACHE, slug, 'hunts.paid.json')) || {}).hunts || {};
      for (const x of Array.isArray(paid) ? paid : Object.values(paid)) findings.push(...checkOdds(slug, x));
    }
  }
  if (!WESTERN_SLUGS.includes(slug)) {
    const doc = readJson(join(ROOT, 'data', 'states', slug, '2027.json')) || readJson(join(ROOT, 'data', 'states', slug, '2026.json'));
    if (doc) {
      hunts = doc.hunts.length;
      findings.push(...checkDuplicates(slug, doc.hunts.map((h) => ({ code: h.huntCode, hunt_id: h.huntCode, species: h.species, units: h.units, weapon: h.weapon, season_dates: [{ open: h.seasonStart, close: h.seasonEnd }], year: h.year, bag_limit: h.bagLimit, name: h.name }))));
      for (const h of doc.hunts) findings.push(...checkAppHunt(slug, h, { year: doc.year }));
    }
  }
  tally.push({ slug, hunts, found: findings.length - before });
}
findings.sort((a, b) => a.p - b.p || Object.keys(RULES).indexOf(a.rule) - Object.keys(RULES).indexOf(b.rule) || a.state.localeCompare(b.state) || String(a.code).localeCompare(String(b.code), 'en', { numeric: true }));
const secs = ((Date.now() - started) / 1000).toFixed(1);
const count = (f) => findings.filter(f).length;
const md = (s) => String(s ?? '').replace(/[|\n]/g, ' ').trim();
const L = ['# Data validation', '', `Checked ${tally.reduce((n, t) => n + t.hunts, 0)} hunts in ${tally.length} states in ${secs} s. ${findings.length} findings: ${[1, 2, 3].map((p) => `${count((f) => f.p === p)} ${PRIORITY[p].split(':')[0].toLowerCase()}`).join(', ')}.`, '', `| Rule | Priority | ${tally.map((t) => t.slug).join(' | ')} | All |`, `|---|---|${tally.map(() => '--:').join('|')}|--:|`];
for (const [rule, [p, words]] of Object.entries(RULES)) {
  const n = count((f) => f.rule === rule);
  if (n) L.push(`| ${words} (\`${rule}\`) | ${p} | ${tally.map((t) => count((f) => f.rule === rule && f.state === t.slug) || '').join(' | ')} | ${n} |`);
}
const short = `${L.join('\n')}\n`;
L.push('', `Rules with nothing found: ${Object.keys(RULES).filter((r) => !count((f) => f.rule === r)).join(', ') || 'none'}.`, '');
for (const p of [1, 2, 3]) {
  L.push(`## ${PRIORITY[p]}`, '');
  for (const [rule, [rp, words]] of Object.entries(RULES)) {
    if (rp !== p) continue;
    const mine = findings.filter((f) => f.rule === rule);
    if (!mine.length) continue;
    L.push(`### ${words} (${mine.length})`, '');
    for (const t of tally) {
      const s = mine.filter((f) => f.state === t.slug);
      if (!s.length) continue;
      const notes = new Set(s.map((f) => f.what)).size;
      // Few findings: one a line. Many: the hunts grouped by what was found, still every one of them.
      if (s.length <= 40) L.push(...s.map((f) => `- **${t.slug}** \`${f.code}\` ${md(f.what)}`));
      else if (notes <= 40) for (const w of new Set(s.map((f) => f.what))) { const c = s.filter((f) => f.what === w); L.push(`- **${t.slug}** ${md(w) || 'no detail'} (${c.length}): ${c.map((f) => f.code).join(', ')}`); }
      else L.push(`- **${t.slug}** (${s.length}): ${s.map((f) => f.code).join(', ')}`);
    }
    L.push('');
  }
}
const put = (f, t) => { mkdirSync(dirname(resolve(f)), { recursive: true }); writeFileSync(f, t); };
if (val('--md')) put(val('--md'), `${L.join('\n')}\n`);
if (val('--json')) put(val('--json'), `${JSON.stringify({ hunts: tally, findings }, null, 0)}\n`);
if (val('--summary')) appendFileSync(val('--summary'), `${short.replace('# Data validation', '### Data validation')}\n`);
console.log(short);
if (args.includes('--strict')) {
  const known = new Set((readJson(join(ROOT, 'data/registry/discrepancies.json'), { items: [] }).items || []).map((d) => `${d.state}|${d.record}`));
  const fresh = findings.filter((f) => f.p === 1 && !known.has(`${f.state}|${f.code}`));
  for (const f of fresh) console.error(`error: ${f.state} ${f.code}: ${RULES[f.rule][1]} (${f.what})`);
  if (fresh.length) process.exit(1);
}
