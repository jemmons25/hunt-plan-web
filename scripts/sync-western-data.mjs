#!/usr/bin/env node
// Import the western states' one-format app files into compact build inputs.
//
//   node scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout> [--out .cache/western] [--check]
//
// Reads, per state (src/western-slugs.mjs CROSS_STATE: the 10 new states and Idaho):
//   state-data/<st>/app/{hunts,odds,draws,regulations,glossary}.json   (state-data/_shared/APP_FORMAT.md)
//   state-data/<st>/app/check.txt                                     (result line must end "problems: 0"; "note:" lines may follow)
//   planner-data/<st>/planner.json                                     (state-data/_shared/PLANNER_FORMAT.md)
//   state-data/_shared/DRAW_SYSTEMS.md                                 (the state's section, as text)
// and writes:
//   <out>/<slug>/hunts.pub.json      { hunts: PublicHunt[], unattachedLines: Line[] }       public
//   <out>/<slug>/hunts.paid.json     { hunts: { <code>: PaidHunt }, state: StatePaid }      paid (Pro)
//   <out>/<slug>/draws.json, regulations.json, glossary.json   the app files as they are     public
//   <out>/<slug>/planner.pub.json    planner.json without history and hunt_features         public
//   <out>/<slug>/draw-systems.md     the state's DRAW_SYSTEMS.md section                    public
//   <out>/<slug>/meta.json           this state's manifest entry + app commit
//   data/western/manifest.json       (committed) app commit, sha256 + record counts per source file,
//                                    each state's check.txt line, `generated` (newest generated_utc /
//                                    built_utc in the source files, so the manifest is deterministic)
// With --check the cache is written but the manifest is not: the run fails when the manifest it would write
// differs from the committed one (a source file's checksum, the app commit or a count changed).
//
// It moves fields; it never computes, estimates or fills a value. Hunts are grouped exactly the way the app
// repo's planner engine groups them (planner/load.js joinHunts and its hunt_features / history matching, run
// from the same checkout), so the website and the Western planner name the same hunts.
// Hunt codes and the public/paid split: docs/WESTERN-DATA.md.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CROSS_STATE, codeSlug } from '../src/western-slugs.mjs';
import { PAID_EXTRA_RE, PAID_PLANNER_KEYS, PAID_QUOTA_RE, TAGS_IN_WORDS, isPaidFeatureKey } from '../src/western-fields.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_FILES = ['hunts', 'odds', 'draws', 'regulations', 'glossary'];

function args(argv) {
  const out = { appDir: process.env.HUNTPLAN_APP_DIR || null, out: join(ROOT, '.cache', 'western'), check: false, manifest: join(ROOT, 'data', 'western', 'manifest.json'), only: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--app-dir') out.appDir = argv[++i];
    else if (a === '--out') out.out = resolve(argv[++i]);
    else if (a === '--check') out.check = true;
    else if (a === '--manifest') out.manifest = resolve(argv[++i]);
    else if (a === '--only') out.only = argv[++i].split(',');
    else if (a === '-h' || a === '--help') {
      console.log('usage: node scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout> [--out .cache/western] [--check]');
      process.exit(0);
    } else throw new Error(`unknown argument ${a}`);
  }
  if (!out.appDir) throw new Error('--app-dir <ORHUNTPLAN checkout> is required (or set HUNTPLAN_APP_DIR)');
  out.appDir = resolve(out.appDir);
  return out;
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function readSource(appDir, rel, files) {
  const file = join(appDir, rel);
  if (!existsSync(file)) throw new Error(`missing source file ${rel} in ${appDir}`);
  const buf = readFileSync(file);
  files[rel] = { sha256: sha256(buf), bytes: buf.length };
  return buf;
}

const refIndex = (ref) => Number(String(ref).split('#').pop());

/** The state's section of DRAW_SYSTEMS.md: from "## <ST> — ..." to the next "## " heading. */
export function drawSystemsSection(text, st) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^## ${st.toUpperCase()} [—-]`).test(l));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (/^## /.test(lines[i])) { end = i; break; }
  return lines.slice(start, end).join('\n').trimEnd() + '\n';
}

/** Split an object into [public, paid] by a key test; `null_reasons` is split by the field it explains. */
function splitFeature(f) {
  if (!f) return [null, null];
  const pub = {};
  const paid = {};
  for (const [k, v] of Object.entries(f)) {
    if (k === '__hf') continue;
    if (k === 'null_reasons' && v && typeof v === 'object' && !Array.isArray(v)) {
      const a = {};
      const b = {};
      for (const [field, why] of Object.entries(v)) (isPaidFeatureKey(field) ? b : a)[field] = why;
      if (Object.keys(a).length || !Object.keys(b).length) pub.null_reasons = a; // an empty {} stays public
      if (Object.keys(b).length) paid.null_reasons = b;
      continue;
    }
    // A label for worked-out figures belongs with them: kept on both sides.
    if (k === 'computed_label' || k === 'computed_fields') { pub[k] = v; paid[k] = v; continue; }
    (isPaidFeatureKey(k) ? paid : pub)[k] = v;
  }
  return [pub, Object.keys(paid).length ? paid : null];
}

/**
 * A hunts.json line with its paid parts moved out: [publicLine, { _ref, extra, quota } | null]. Paid: `extra`
 * keys matching PAID_EXTRA_RE and `quota` keys matching PAID_QUOTA_RE (draw results).
 */
function splitLine(rec, ref) {
  const pubLine = { _ref: ref, ...rec, extra: {} };
  const paid = { _ref: ref, extra: {} };
  for (const [k, v] of Object.entries(rec.extra || {})) (PAID_EXTRA_RE.test(k) ? paid.extra : pubLine.extra)[k] = v;
  if (rec.quota && typeof rec.quota === 'object' && !Array.isArray(rec.quota)) {
    const pubQuota = {};
    const paidQuota = {};
    for (const [k, v] of Object.entries(rec.quota)) (PAID_QUOTA_RE.test(k) ? paidQuota : pubQuota)[k] = v;
    pubLine.quota = pubQuota;
    if (Object.keys(paidQuota).length) paid.quota = paidQuota;
  }
  return [pubLine, Object.keys(paid.extra).length || paid.quota ? paid : null];
}

/** Hunt Finder kind from the agency's season_type (a label move, not a value). */
export function kindOf(seasonType) {
  if (seasonType === 'general' || seasonType === 'otc') return 'general';
  if (seasonType === 'controlled') return 'draw';
  return seasonType || null;
}

/**
 * One stable URL code per hunt (documented in docs/WESTERN-DATA.md):
 *   base   = codeSlug(join key): the agency hunt_id, or the export's hunt_key in states joined by hunt_key
 *            (AK, AZ, NM, WA: state-data's hunt_key keeps one key across the hunt's years);
 *   + "-<species>" when two species' hunts share the base (Montana 100-00 deer B / elk B, Wyoming 001-1);
 *   + "-<units>" for a line the agency draws separately under one hunt number (Nevada unit groups), taken
 *     from the planner's record id (#011, #012+013+014, #033_Late);
 *   codes over MAX_CODE (60) characters (a Nevada unit group named by its printed area) are cut to 48 at a "-"
 *   and get "-" + the first 8 hex digits of sha256(planner record id), so they stay short, stable and unique;
 *   + "-2", "-3", … only if two hunts would still share a code (in file order).
 */
export const MAX_CODE = 60;
export function assignCodes(hunts, st) {
  const ST = st.toUpperCase();
  const parts = hunts.map((h) => {
    const species = String(h.raw.species || '');
    const baseId = `${ST}:${h.join_key}:${species}`;
    const suffix = h.record_id.startsWith(baseId) ? h.record_id.slice(baseId.length).replace(/^#/, '') : '';
    return { base: codeSlug(h.join_key) || 'hunt', species: codeSlug(species), suffix: codeSlug(suffix), recordId: h.record_id };
  });
  const speciesByBase = new Map();
  for (const p of parts) {
    if (!speciesByBase.has(p.base)) speciesByBase.set(p.base, new Set());
    speciesByBase.get(p.base).add(p.species);
  }
  const used = new Set();
  return parts.map((p) => {
    let code = p.base;
    if (speciesByBase.get(p.base).size > 1 && p.species) code += `-${p.species}`;
    if (p.suffix) code += `-${p.suffix}`;
    if (code.length > MAX_CODE) {
      const cut = code.slice(0, 48);
      code = `${cut.includes('-') ? cut.slice(0, cut.lastIndexOf('-')) : cut}-${sha256(Buffer.from(p.recordId)).slice(0, 8)}`;
    }
    let out = code;
    for (let n = 2; used.has(out); n++) out = `${code}-${n}`;
    used.add(out);
    return out;
  });
}

/** A hunts.json line that is the agency's whole-hunt total (New Mexico, Nevada: extra.is_whole_hunt_total). */
export const isWholeHuntLine = (l) => !!(l && l.extra && l.extra.is_whole_hunt_total === true);

/**
 * Whether a whole-hunt line's tag figure is the agency's own printed total. Not when the export says it added
 * the figure up itself (Nevada `total_printed_by_agency: false`; New Mexico `computed: "tags_total is the sum …"`):
 * HuntPlan never shows a sum as a whole-hunt figure.
 */
export function wholeHuntPrinted(l) {
  if (!isWholeHuntLine(l)) return false;
  const x = l.extra;
  if (x.total_printed_by_agency === false) return false;
  if (typeof x.computed === 'string' && /\bsum\b|added up|adds up/i.test(x.computed)) return false;
  if (typeof x.total_source === 'string' && /not printed|\bsum\b/i.test(x.total_source)) return false;
  return true;
}

/** The public summary of a whole-hunt line kept on a hunt (`wholeHunt`). Tags only when the agency printed them. */
export function wholeHuntOf(l, ref, scope, odds = []) {
  const printed = wholeHuntPrinted(l);
  const q = l.quota && typeof l.quota === 'object' ? l.quota : {};
  return {
    _ref: ref,
    scope,
    hunt_id: l.hunt_id,
    name: l.name ?? null,
    area_text: l.area_text ?? null,
    printed,
    tags_total: printed ? l.tags_total ?? null : null,
    tags_resident: printed ? l.tags_resident ?? null : null,
    tags_nonresident: printed ? l.tags_nonresident ?? null : null,
    note: !printed ? (typeof l.extra.computed === 'string' ? l.extra.computed : typeof l.extra.total_source === 'string' ? l.extra.total_source : null) : null,
    plain_words: typeof q.plain_words === 'string' ? q.plain_words : null,
    plain_words_label: typeof q.plain_words_label === 'string' ? q.plain_words_label : null,
    source: l.source ?? null,
    odds,
  };
}

const tagTriple = (l) => [l.tags_total ?? null, l.tags_resident ?? null, l.tags_nonresident ?? null];
const blankText = (v) => v === null || v === undefined || String(v).trim() === '';

/**
 * The hunt-level facts of a hunt made of several hunts.json lines (one line: that line's own values, unchanged).
 *   units    one line: its list as printed (a unit the agency prints twice stays twice); several lines: the first
 *            line's list, then each later line's units not listed yet.
 *   weapon   the agency's weapon when every line prints the same one; else every line's weapon, "; "-joined
 *            (so the Hunt Finder's weapon filter, which reads the weapon words, matches any of them);
 *            `weapons` lists them.
 *   tags     the agency's whole-hunt figure: one line's own figure; the agency's printed whole-hunt total line
 *            (tagsBasis "whole"); the figure every area line prints alike ("same"); otherwise null and
 *            tagsBasis "by_line" (the page lists each line's own figure; HuntPlan never sums or picks one).
 *   tagsAsPrinted the agency's word for an unlimited hunt ("Unlimited", "UNL") when no number is printed.
 *   kinds    every line's Hunt Finder kind (a general line and a drawn line under one hunt number stay apart).
 */
export function mergeLines(lines) {
  const first = lines[0];
  const units = [];
  if (lines.length === 1) units.push(...(first.units || []));
  else for (const l of lines) for (const u of l.units || []) if (!units.includes(u)) units.push(u);
  const weapons = [...new Set(lines.map((l) => l.weapon).filter((w) => !blankText(w)))];
  const weapon = weapons.length > 1 ? weapons.join('; ') : first.weapon;
  const kinds = [...new Set(lines.map((l) => kindOf(l.season_type)))];
  let tags = tagTriple(first);
  let tagsBasis = 'line';
  let whole = null;
  const wholePos = lines.findIndex(isWholeHuntLine);
  if (wholePos >= 0 && lines.length > 1) whole = { line: lines[wholePos], pos: wholePos };
  if (lines.length > 1) {
    const area = lines.filter((l) => !isWholeHuntLine(l));
    if (whole && wholeHuntPrinted(whole.line)) {
      tags = tagTriple(whole.line);
      tagsBasis = 'whole';
    } else if (area.length && new Set(area.map((l) => JSON.stringify(tagTriple(l)))).size === 1) {
      tags = tagTriple(area[0]);
      tagsBasis = 'same';
    } else {
      tags = [null, null, null];
      tagsBasis = 'by_line';
    }
  }
  let tagsAsPrinted = null;
  if (blankText(tags[0])) {
    const printed = lines.map((l) => {
      // The line's own words for its tags ("up to 25", Alaska) stand first.
      if (typeof l.tags_as_printed === 'string' && TAGS_IN_WORDS.test(l.tags_as_printed)) return l.tags_as_printed.trim();
      const q = l.quota && typeof l.quota === 'object' ? l.quota : null;
      if (!q || q.kind !== 'unlimited') return null;
      const p = q.number_as_printed ?? q.printed ?? null;
      return typeof p === 'string' && /^\s*(unlimited|unl)\.?\s*$/i.test(p) ? p.trim() : null;
    });
    if (printed.every(Boolean) && new Set(printed).size === 1) tagsAsPrinted = printed[0];
  }
  return { units, weapon, weapons, kinds, tags, tagsBasis, tagsAsPrinted, whole };
}

/**
 * Every draw entry of the hunt's lines (all years), each once. Two entries are the same only when every field
 * matches: a line may list one draw twice with its own notes (Wyoming 001-GEN spring 2027), and both stay.
 */
export function mergeDraws(lines) {
  const out = [];
  const seen = new Set();
  for (const l of lines) for (const d of l.draws || []) {
    const k = JSON.stringify(d);
    if (!seen.has(k)) { seen.add(k); out.push(d); }
  }
  return out;
}

/**
 * One drawing printed on two lines (Montana 411-20 is listed under HD 411 and HD 535): the planner's join gives each
 * odds record to one line only, so the residents' result landed on one line and the nonresidents' on the other. When
 * lines of one hunt number and species hold results for different residencies, every one of them gets them all.
 * `hunts` = [{ key, odds: [index in odds.json] }]; returns each hunt's odds indexes, in file order.
 */
export function shareTwinOdds(hunts, records) {
  const groups = new Map();
  hunts.forEach((h, i) => { if (!groups.has(h.key)) groups.set(h.key, []); groups.get(h.key).push(i); });
  const out = hunts.map((h) => h.odds);
  for (const at of groups.values()) {
    if (at.length < 2) continue;
    const sides = at.map((i) => new Set(hunts[i].odds.map((o) => records[o].residency)));
    if (sides.some((s) => !s.size)) continue;
    const seen = new Set();
    let split = true;
    for (const s of sides) for (const r of s) { if (seen.has(r)) split = false; seen.add(r); }
    if (!split) continue;
    const all = [...new Set(at.flatMap((i) => hunts[i].odds))].sort((a, b) => a - b);
    for (const i of at) out[i] = all;
  }
  return out;
}

/** A state's check.txt: its result line, and any "note:" lines the app repo prints after it. A note is not a problem. */
export function readCheck(text) {
  const all = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const isNote = (l) => /^note:/i.test(l);
  return { line: all.filter((l) => !isNote(l)).pop() || '', notes: all.filter(isNote) };
}

/** A state's harvest reports by year, checked against its own record count. */
function harvestHistoryDoc(appDir, rel, files) {
  const doc = JSON.parse(readSource(appDir, rel, files).toString('utf8'));
  files[rel].records = doc.records.length;
  if (doc.format !== 'harvest-history-1') throw new Error(`${rel}: unknown format ${doc.format}`);
  if (doc.records.length !== doc.record_count) throw new Error(`${rel}: record_count ${doc.record_count} but ${doc.records.length} records`);
  return doc;
}

async function importState(appDir, entry, loadState, drawSystemsText) {
  const { st, slug } = entry;
  const files = {};
  const raw = {};
  const checkRel = `state-data/${st}/app/check.txt`;
  const checkText = readSource(appDir, checkRel, files).toString('utf8').trim();
  const { line: checkLine, notes } = readCheck(checkText);
  if (!/problems: 0\s*$/.test(checkLine)) throw new Error(`${checkRel} does not say "problems: 0": ${checkLine}`);
  for (const n of notes) console.log(`${checkRel}: ${n}`);
  for (const name of APP_FILES) {
    const rel = `state-data/${st}/app/${name}.json`;
    raw[name] = JSON.parse(readSource(appDir, rel, files).toString('utf8'));
    files[rel].records = Array.isArray(raw[name].records) ? raw[name].records.length : null;
    if (files[rel].records !== raw[name].record_count) throw new Error(`${rel}: record_count ${raw[name].record_count} but ${files[rel].records} records`);
  }
  // Washington: last year's permit hunt results (src/washington-harvest.mjs), once the app repo has them.
  const extraOutputs = {};
  const harvestRel = `state-data/${st}/app/harvest_2025.json`;
  if (st === 'wa' && existsSync(join(appDir, harvestRel))) {
    const doc = JSON.parse(readSource(appDir, harvestRel, files).toString('utf8'));
    files[harvestRel].records = doc.records.length;
    if (doc.records.length !== doc.record_count) throw new Error(`${harvestRel}: record_count ${doc.record_count} but ${doc.records.length} records`);
    extraOutputs['harvest_2025.json'] = doc;
  }
  // Earlier seasons' harvest reports (src/harvest-history.mjs), for the states the app repo has read so far.
  const historyRel = `state-data/${st}/app/harvest_history.json`;
  if (existsSync(join(appDir, historyRel))) extraOutputs['harvest_history.json'] = harvestHistoryDoc(appDir, historyRel, files);
  const plannerRel = `planner-data/${st}/planner.json`;
  const planner = JSON.parse(readSource(appDir, plannerRel, files).toString('utf8'));
  files[plannerRel].records = {
    point_systems: (planner.point_systems || []).length,
    history: (planner.history || []).length,
    costs: (planner.costs || []).length,
    hunt_features: (planner.hunt_features || []).length,
  };

  // Run the planner engine's own join on a copy whose hunt_features carry their file position (__hf), so each
  // matched feature line can be taken back unchanged from the raw file (history lines carry _index already).
  const tagged = { ...planner, hunt_features: (planner.hunt_features || []).map((f, i) => (f && typeof f === 'object' ? { ...f, __hf: i } : f)) };
  const bundle = loadState(st, { appRoots: [join(appDir, 'state-data', '{st}', 'app')], planner: tagged, drawsFallbackRoots: [] });
  if (bundle.report.problems.length) {
    console.warn(`  ${st}: planner engine reports ${bundle.report.problems.length} problem(s); first: ${bundle.report.problems[0]}`);
  }

  const H = raw.hunts.records;
  const O = raw.odds.records;
  const PH = planner.history || [];
  const PF = planner.hunt_features || [];
  const codes = assignCodes(bundle.hunts, st);
  const usedLines = new Set();
  const usedOdds = new Set();
  const usedHistory = new Set();
  const usedFeatures = new Set();
  const pubHunts = [];
  const paidHunts = {};

  const oddsOfHunt = shareTwinOdds(bundle.hunts.map((h) => ({ key: `${H[refIndex(h.refs.hunts[0])].hunt_id}|${H[refIndex(h.refs.hunts[0])].species}`, odds: h.refs.odds.map(refIndex) })), O);
  bundle.hunts.forEach((h, n) => {
    const code = codes[n];
    const lineIdx = h.refs.hunts.map(refIndex);
    const oddsIdx = oddsOfHunt[n];
    lineIdx.forEach((i) => usedLines.add(i));
    oddsIdx.forEach((i) => usedOdds.add(i));
    const currentYear = H[lineIdx[0]].year;
    const multiYear = Array.isArray(h.years_in_records) && h.years_in_records.length > 1;
    const currentIdx = multiYear ? lineIdx.filter((i) => H[i].year === currentYear) : lineIdx;
    const paidExtra = [];
    const pubLine = (i) => {
      const [p, q] = splitLine(H[i], `hunts.json#${i}`);
      if (q) paidExtra.push(q);
      return p;
    };
    const lines = currentIdx.map(pubLine);
    const otherYears = [];
    if (multiYear) {
      const years = [...new Set(lineIdx.map((i) => H[i].year))].filter((y) => y !== currentYear);
      for (const y of years) otherYears.push({ year: y, lines: lineIdx.filter((i) => H[i].year === y).map(pubLine) });
    }
    const first = H[currentIdx[0]];
    const merged = mergeLines(currentIdx.map((i) => H[i]));
    const seasonDates = currentIdx.flatMap((i) => H[i].season_dates || []);
    const draws = mergeDraws(lineIdx.map((i) => H[i]));
    const oddsRecs = oddsIdx.map((i) => ({ _ref: `odds.json#${i}`, ...O[i] }));
    const residency = { R: false, NR: false, combined: false };
    for (const o of oddsRecs) residency[o.residency === 'R' || o.residency === 'NR' ? o.residency : 'combined'] = true;
    const featureIdx = h.features && Number.isInteger(h.features.__hf) ? h.features.__hf : null;
    if (featureIdx !== null) usedFeatures.add(featureIdx);
    const [featPub, featPaid] = splitFeature(featureIdx !== null ? { ...PF[featureIdx], __hf: featureIdx } : null);
    const historyIdx = (h.history || []).map((x) => x._index).filter(Number.isInteger);
    historyIdx.forEach((i) => usedHistory.add(i));
    const planFor = h.features && typeof PF[featureIdx]?.plan_for === 'boolean' ? PF[featureIdx].plan_for : null;

    pubHunts.push({
      code,
      recordId: h.record_id,
      joinKey: h.join_key,
      st: st.toUpperCase(),
      year: first.year,
      hunt_id: first.hunt_id,
      name: first.name,
      species: first.species,
      units: merged.units,
      weapon: merged.weapon,
      weapons: merged.weapons,
      season_dates: seasonDates,
      bag_limit: first.bag_limit,
      season_type: first.season_type,
      kind: kindOf(first.season_type),
      kinds: merged.kinds,
      tags_total: merged.tags[0],
      tags_resident: merged.tags[1],
      tags_nonresident: merged.tags[2],
      tags_basis: merged.tagsBasis,
      tags_as_printed: merged.tagsAsPrinted,
      closed_to_nonresidents: first.closed_to_nonresidents,
      youth: first.youth ?? null,
      draws,
      current: planFor !== false,
      planFor,
      joinNote: h.join_note || null,
      residency,
      odds: oddsRecs.map((o) => ({ _ref: o._ref, residency: o.residency, pool: o.pool ?? null, year: o.year, odds_year: o.odds_year ?? null, no_odds_reason: o.no_odds_reason ?? null })),
      lines,
      otherYears,
      features: featPub ? { _ref: `planner.json#hunt_features[${featureIdx}]`, ...featPub } : null,
      wholeHunt: merged.whole ? wholeHuntOf(merged.whole.line, `hunts.json#${currentIdx[merged.whole.pos]}`, 'this hunt') : null,
    });
    paidHunts[code] = {
      code,
      odds: oddsRecs,
      history: historyIdx.map((i) => ({ _ref: `planner.json#history[${i}]`, ...PH[i] })),
      features: featPaid ? { _ref: `planner.json#hunt_features[${featureIdx}]`, ...featPaid } : null,
      linesExtra: paidExtra,
    };
  });

  const unattachedLines = [];
  const unattachedPaidExtra = [];
  H.forEach((rec, i) => {
    if (usedLines.has(i)) return;
    const [p, q] = splitLine(rec, `hunts.json#${i}`);
    unattachedLines.push(p);
    if (q) unattachedPaidExtra.push(q);
  });
  // A whole-hunt total line that is not a hunt of its own (Nevada's TOTAL line of a hunt number whose unit
  // groups are drawn separately) is shown on every page of its hunt number: same hunt_id, species and year.
  // Its no-odds records (odds_unattached) say why there are no odds for the total; their reasons go with it.
  const wholeByHunt = new Map();
  H.forEach((rec, i) => {
    if (usedLines.has(i) || !isWholeHuntLine(rec)) return;
    const k = JSON.stringify([rec.hunt_id, rec.species, rec.year]);
    if (!wholeByHunt.has(k)) wholeByHunt.set(k, wholeHuntOf(rec, `hunts.json#${i}`, 'hunt number', O.filter((o, j) => !usedOdds.has(j) && o.hunt_id === rec.hunt_id && o.species === rec.species && o.year === rec.year && o.extra && o.extra.hunt_ref && o.extra.hunt_ref.record_kind === 'whole-hunt total line').map((o) => ({ _ref: `odds.json#${O.indexOf(o)}`, residency: o.residency, no_odds_reason: o.no_odds_reason ?? null }))));
  });
  if (wholeByHunt.size) for (const h of pubHunts) {
    if (h.wholeHunt) continue;
    const w = wholeByHunt.get(JSON.stringify([h.hunt_id, h.species, h.year]));
    if (w) h.wholeHunt = w;
  }
  const statePaid = {
    odds_unattached: O.map((o, i) => (usedOdds.has(i) ? null : { _ref: `odds.json#${i}`, ...o })).filter(Boolean),
    lines_extra_unattached: unattachedPaidExtra,
    history_unattached: PH.map((x, i) => (usedHistory.has(i) ? null : { _ref: `planner.json#history[${i}]`, ...x })).filter(Boolean),
    features_unattached: PF.map((x, i) => (usedFeatures.has(i) ? null : { _ref: `planner.json#hunt_features[${i}]`, ...x })).filter(Boolean),
  };
  for (const k of PAID_PLANNER_KEYS) if (k !== 'history' && k !== 'hunt_features' && k in planner) statePaid[k] = planner[k];
  const plannerPub = {};
  for (const [k, v] of Object.entries(planner)) if (!PAID_PLANNER_KEYS.includes(k)) plannerPub[k] = v;

  const generated = [raw.hunts, raw.odds, raw.draws, raw.regulations, raw.glossary].map((f) => f.generated_utc).concat(planner.built_utc).filter(Boolean).sort().pop() || null;
  const entryManifest = {
    st: st.toUpperCase(),
    agency: planner.agency || null,
    joinKey: raw.hunts.join_key_used,
    check: checkLine,
    generated,
    huntPages: !entry.huntPagesFromAppPack,
    files,
    counts: {
      hunt_records: H.length,
      hunts: pubHunts.length,
      hunt_lines_attached: usedLines.size,
      hunt_lines_unattached: unattachedLines.length,
      hunts_current: pubHunts.filter((x) => x.current).length,
      hunts_with_other_years: pubHunts.filter((x) => x.otherYears.length).length,
      odds_records: O.length,
      odds_attached: usedOdds.size,
      odds_unattached: statePaid.odds_unattached.length,
      odds_by_residency: O.reduce((m, o) => ((m[o.residency] = (m[o.residency] || 0) + 1), m), {}),
      odds_with_computed_label: O.filter((o) => o.computed_label != null).length,
      odds_with_no_odds_reason: O.filter((o) => o.no_odds_reason != null).length,
      draws: raw.draws.records.length,
      regulations: raw.regulations.records.length,
      glossary: raw.glossary.records.length,
      planner_history: PH.length,
      planner_history_attached: usedHistory.size,
      planner_history_unattached: statePaid.history_unattached.length,
      planner_hunt_features: PF.length,
      planner_hunt_features_attached: usedFeatures.size,
      planner_hunt_features_unattached: statePaid.features_unattached.length,
    },
    drawSystemsSection: drawSystemsText ? sha256(Buffer.from(drawSystemsText)) : null,
  };
  return {
    slug,
    manifest: entryManifest,
    outputs: {
      'hunts.pub.json': { state: st.toUpperCase(), slug, hunts: pubHunts, unattachedLines },
      'hunts.paid.json': { state: st.toUpperCase(), slug, hunts: paidHunts, state_paid: statePaid },
      'draws.json': raw.draws,
      'regulations.json': raw.regulations,
      'glossary.json': raw.glossary,
      'planner.pub.json': plannerPub,
      ...extraOutputs,
    },
    drawSystemsText,
  };
}

function stableManifest(m) {
  return JSON.stringify(m, null, 2) + '\n';
}

async function main() {
  const opt = args(process.argv.slice(2));
  if (!existsSync(join(opt.appDir, 'state-data'))) throw new Error(`${opt.appDir} has no state-data/ (is it an ORHUNTPLAN checkout?)`);
  let commit = null;
  try {
    commit = execFileSync('git', ['-C', opt.appDir, 'rev-parse', 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    throw new Error(`could not read the app commit (git -C ${opt.appDir} rev-parse HEAD)`);
  }
  const { loadState } = await import(pathToFileURL(join(opt.appDir, 'planner', 'load.js')).href);
  const sharedFiles = {};
  const drawSystems = readSource(opt.appDir, 'state-data/_shared/DRAW_SYSTEMS.md', sharedFiles).toString('utf8');
  for (const rel of ['state-data/_shared/APP_FORMAT.md', 'state-data/_shared/PLANNER_FORMAT.md']) readSource(opt.appDir, rel, sharedFiles);

  const manifest = {
    format: 'huntplan-western-manifest/1',
    generatedBy: 'scripts/sync-western-data.mjs',
    app: { repo: 'jemmons25/ORHUNTPLAN', commit },
    generated: null,
    shared: sharedFiles,
    states: {},
  };
  const entries = CROSS_STATE.filter((e) => !opt.only || opt.only.includes(e.st) || opt.only.includes(e.slug));
  for (const entry of entries) {
    const t0 = Date.now();
    const text = drawSystemsSection(drawSystems, entry.st);
    const r = await importState(opt.appDir, entry, loadState, text);
    manifest.states[r.slug] = r.manifest;
    const dir = join(opt.out, r.slug);
    mkdirSync(dir, { recursive: true });
    for (const [name, value] of Object.entries(r.outputs)) writeFileSync(join(dir, name), JSON.stringify(value));
    writeFileSync(join(dir, 'draw-systems.md'), r.drawSystemsText || '');
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ slug: r.slug, app: manifest.app, ...r.manifest }));
    const c = r.manifest.counts;
    console.log(
      `${r.slug.padEnd(11)} ${String(c.hunts).padStart(5)} hunts from ${c.hunt_records} lines (${c.hunt_lines_unattached} not a hunt of their own), ` +
        `odds ${c.odds_attached}/${c.odds_records}, history ${c.planner_history_attached}/${c.planner_history}, features ${c.planner_hunt_features_attached}/${c.planner_hunt_features} ` +
        `[${((Date.now() - t0) / 1000).toFixed(1)}s]`,
    );
  }
  // Oregon's hunts come with the app pack (scripts/sync-app-data.mjs, committed). Its harvest reports by year are a paid
  // figure, so they stay in the cache like the other states' (src/western-data.mjs harvestHistory).
  const orRel = 'state-data/or/app/harvest_history.json';
  if ((!opt.only || opt.only.includes('or') || opt.only.includes('oregon')) && existsSync(join(opt.appDir, orRel))) {
    const doc = harvestHistoryDoc(opt.appDir, orRel, sharedFiles);
    mkdirSync(join(opt.out, 'oregon'), { recursive: true });
    writeFileSync(join(opt.out, 'oregon', 'harvest_history.json'), JSON.stringify(doc));
    console.log(`oregon      ${doc.records.length} harvest report lines`);
  }
  manifest.generated = Object.values(manifest.states).map((s) => s.generated).filter(Boolean).sort().pop() || null;
  const text = stableManifest(manifest);
  if (opt.check) {
    const committed = existsSync(opt.manifest) ? readFileSync(opt.manifest, 'utf8') : '';
    if (committed !== text) {
      let old = null;
      try { old = JSON.parse(committed); } catch { /* reported below */ }
      if (!old) console.error(`${opt.manifest} is missing or unreadable`);
      else {
        if (old.app?.commit !== manifest.app.commit) console.error(`app commit: manifest ${old.app?.commit}, checkout ${manifest.app.commit}`);
        const all = { ...old.shared, ...Object.fromEntries(Object.values(old.states || {}).flatMap((s) => Object.entries(s.files || {}))) };
        const now = { ...manifest.shared, ...Object.fromEntries(Object.values(manifest.states).flatMap((s) => Object.entries(s.files))) };
        for (const f of new Set([...Object.keys(all), ...Object.keys(now)])) {
          if (all[f]?.sha256 !== now[f]?.sha256) console.error(`checksum differs: ${f}`);
        }
      }
      console.error('sync-western-data --check: data/western/manifest.json does not match the app files. Run the sync without --check and commit the manifest.');
      process.exit(1);
    }
    console.log(`manifest matches the app files (ORHUNTPLAN ${commit.slice(0, 7)})`);
  } else {
    mkdirSync(dirname(opt.manifest), { recursive: true });
    writeFileSync(opt.manifest, text);
    console.log(`wrote ${opt.manifest} and ${opt.out}/ (ORHUNTPLAN ${commit.slice(0, 7)})`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`sync-western-data: ${err.message}`);
    process.exit(1);
  });
}
