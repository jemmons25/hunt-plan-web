// Build-time loader for the western states' imported data (.cache/western/<slug>/, written by
// scripts/sync-western-data.mjs from the app repo; layout and field rules in docs/WESTERN-DATA.md).
//
//   westernSlugs()        → the 10 new states' slugs (src/western-slugs.mjs WESTERN), in order
//   crossStateSlugs()     → the same plus "idaho" (draws, glossary, regulations, planner for cross-state pages)
//   westernState(slug)    → public data for one state, or null when its cache is missing (warns once):
//       { slug, st, name, manifest, hunts, unattachedLines, draws, regulations, glossary, drawSystemsText,
//         plannerPublic }
//       manifest        this state's entry of data/western/manifest.json + { app: { repo, commit } }
//       hunts           PublicHunt[] (one per hunt, unique `code`; see below). For Idaho: [] (Idaho's hunt pages
//                       stay on the app pack), unless { includeIdahoHunts: true }.
//       unattachedLines hunts.json lines that are not a hunt of their own (Nevada's whole-hunt total lines)
//       draws, regulations, glossary   the app files' `records`, unchanged
//       drawSystemsText the state's section of state-data/_shared/DRAW_SYSTEMS.md (Markdown text)
//       plannerPublic   planner.json without history / hunt_features: point_systems, costs, gaps,
//                       same_year_limits, application_limits, notes, labels …
//   westernPaid(slug)     → { hunts: { <code>: PaidHunt }, state: StatePaid } or null. Build only (paid shards).
//   westernHunt(slug, code) → one PublicHunt or null
//
// PublicHunt: { code, recordId, joinKey, st, year, hunt_id, name, species, units, weapon, weapons, season_dates,
//   bag_limit, season_type, kind ("general" | "draw" | the agency's other season_type), kinds (every line's kind),
//   tags_total, tags_resident, tags_nonresident, tags_basis ("line" | "same" | "whole" | "by_line"),
//   tags_as_printed ("Unlimited" / "UNL" when no number is printed), wholeHunt (the agency's whole-hunt total line:
//   { _ref, scope "this hunt" | "hunt number", hunt_id, printed, tags_*, note, plain_words, source, odds }) | null,
//   closed_to_nonresidents, youth, draws, current, planFor, joinNote,
//   residency { R, NR, combined } (which odds groups the agency publishes), odds [{ _ref, residency, pool, year,
//   odds_year, no_odds_reason }] (no figures), lines [hunts.json lines, paid extra keys removed],
//   otherYears [{ year, lines }], features (public hunt_features fields) | null }
// PaidHunt: { code, odds [odds.json records, whole], history [planner history lines], features (paid
//   hunt_features fields) | null, linesExtra [{ _ref, extra }] }
//
// Hunt code: codeSlug(the planner engine's join key: agency hunt_id, or the export's hunt_key in AK/AZ/NM/WA),
// + "-<species>" when two species share it, + "-<units>" for lines drawn separately (Nevada unit groups),
// long codes cut to 48 characters + 8 hex of the record id's sha256, "-2"… for any leftover clash. Multi-year
// records under one key (Alaska 2026 + 2027) are one hunt: the newest year is the current record and the older
// years are kept on `otherYears`. New Mexico's 2026-27 hunts have their own codes and `current: false`. A hunt of an
// earlier year than the state's list whose season is over is `current: false, over: true` (src/hunt-season.mjs).

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CROSS_STATE, CROSS_STATE_SLUGS, WESTERN_SLUGS, codeSlug } from './western-slugs.mjs';
import { historyIndex, withHarvestHistory } from './harvest-history.mjs';
import { utahLifetime } from './utah-lifetime.mjs';
import { washingtonHarvest, washingtonIndex } from './washington-harvest.mjs';
import { wyomingHarvest } from './wyoming-harvest.mjs';
import { linkYears, markEnded } from './hunt-season.mjs';
import {
  holdsPaidLine, huntListingRows, huntRefs, normText, numberTokens, paidTextIndex, proShownTexts, withheldCollector, withheldTexts, withholdPaidText,
  TAGS_IN_WORDS, freeOddsNotes, splitDrawResults,
} from './western-fields.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const WESTERN_CACHE_DIR = () => resolve(process.env.HUNTPLAN_WESTERN_CACHE || join(ROOT, '.cache', 'western'));
export const WESTERN_MANIFEST = join(ROOT, 'data', 'western', 'manifest.json');

/** The day of this build (YYYY-MM-DD): a hunt of an earlier year that ended before it is not a current hunt. */
export const buildDay = () => process.env.HUNTPLAN_BUILD_DAY || new Date().toISOString().slice(0, 10);

const cache = new Map();
let warned = false;

export const westernSlugs = () => [...WESTERN_SLUGS];
export const crossStateSlugs = () => [...CROSS_STATE_SLUGS];

/** The committed manifest (data/western/manifest.json), or null. */
export function westernManifest() {
  if (!existsSync(WESTERN_MANIFEST)) return null;
  return JSON.parse(readFileSync(WESTERN_MANIFEST, 'utf8'));
}

function readCache(slug, name, parse = true) {
  const file = join(WESTERN_CACHE_DIR(), slug, name);
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, 'utf8');
  return parse ? JSON.parse(text) : text;
}

function missing(slug) {
  if (!warned) {
    warned = true;
    console.warn(
      `warning: western data cache missing for ${slug} (${WESTERN_CACHE_DIR()}). Run: node scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout>. Those states show "Data Coming Soon".`,
    );
  }
  return null;
}

function load(slug, key, fn) {
  const k = `${slug}|${key}`;
  if (!cache.has(k)) cache.set(k, fn());
  return cache.get(k);
}

// Lazy fields: a page that only needs draws or the glossary doesn't parse hunts.pub.json (Colorado's is 76 MB).
// Each file is read and parsed once per build, on first use, and kept (the loader cache).
function lazy(obj, key, fn) {
  Object.defineProperty(obj, key, {
    enumerable: true,
    configurable: true,
    get() {
      const value = fn();
      Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
      return value;
    },
  });
  return obj;
}

/** Public data for one western state (or Idaho), or null when the cache is missing. */
export function westernState(slug, { includeIdahoHunts = false } = {}) {
  const entry = CROSS_STATE.find((s) => s.slug === slug);
  if (!entry) return null;
  const emptyHunts = entry.huntPagesFromAppPack && !includeIdahoHunts;
  const v = load(slug, emptyHunts ? 'state-nohunts' : 'state', () => {
    const meta = readCache(slug, 'meta.json');
    if (!meta || !existsSync(join(WESTERN_CACHE_DIR(), slug, 'hunts.pub.json'))) return null;
    // withholdPaidText: agency text that also prints a paid figure (a draw report line, a Digest row, a statistics
    // table, a success rate) and working notes leave the public records here, so no public output built from them
    // (shards, pages, lists, rules, glossary, deadlines, planner) can carry them (src/western-fields.mjs).
    // Everything taken out (working notes aside) is kept for the paid side: per hunt on f.withheld.hunts (the
    // PaidHunt `withheld` list), other records on f.withheld.state (src/western-fields.mjs withheldCollector).
    const pub = () =>
      load(slug, 'pub', () => {
        const doc = readCache(slug, 'hunts.pub.json');
        if (!doc) return doc;
        const f = textFilter(slug);
        const hunts = doc.hunts.map((h) => {
          const before = { ...f.stats };
          const c = withheldCollector();
          const out = freeOddsNotes(withholdPaidText(slug, h, { ...f, success: true, onWithhold: c.onWithhold }));
          if (f.stats.lines !== before.lines || f.stats.texts !== before.texts) f.stats.hunts = (f.stats.hunts || 0) + 1;
          if (c.items.length) f.withheld.hunts.set(h.code, c.items);
          // tags_as_printed is only the agency's words for a tag count ("Unlimited", "UNL", "up to 25"). Other quota
          // text (Montana's lion harvest quota "Male Quota - | … | Overall Quota UNL") is shown in the Quota box.
          if (out.tags_as_printed != null && !TAGS_IN_WORDS.test(String(out.tags_as_printed))) out.tags_as_printed = null;
          return out;
        });
        const c = withheldCollector({ file: 'hunts.json' });
        const unattachedLines = withholdPaidText(slug, doc.unattachedLines || [], { ...f, success: true, onWithhold: c.onWithhold });
        f.withheld.state.push(...c.items);
        return { ...doc, hunts: linkYears(markEnded(hunts, buildDay()), codeSlug), unattachedLines };
      });
    // Regulations, glossary, draws, planner notes: a withheld text that no hunt's Pro section shows is marked
    // paid_not_in_pro, so its page says it is left out because it prints draw figures, not "part of Pro".
    const filter = (value, file) => {
      const f = textFilter(slug);
      const c = withheldCollector({ file });
      const notInPro = emptyHunts ? null : ((texts) => { pub(); return !texts.every((t) => proHolds(slug, t)); }); // (hunts read only then)
      const out = withholdPaidText(slug, value, { ...f, onWithhold: c.onWithhold, notInPro });
      f.withheld.state.push(...c.items);
      return out;
    };
    const records = (name) => load(slug, `rec:${name}${emptyHunts ? ':nohunts' : ''}`, () => filter((readCache(slug, name) || { records: [] }).records || [], name));
    const o = { slug, st: entry.st.toUpperCase(), name: entry.name, manifest: meta };
    if (emptyHunts) Object.assign(o, { hunts: [], unattachedLines: [] });
    else {
      lazy(o, 'hunts', () => pub().hunts);
      lazy(o, 'unattachedLines', () => pub().unattachedLines || []);
    }
    lazy(o, 'draws', () => splitDrawResults(records('draws.json')).draws);
    lazy(o, 'regulations', () => records('regulations.json'));
    lazy(o, 'glossary', () => records('glossary.json'));
    lazy(o, 'drawSystemsText', () => load(slug, 'drawSystemsText', () => readCache(slug, 'draw-systems.md', false) || null));
    lazy(o, 'plannerPublic', () => load(slug, emptyHunts ? 'plannerPublic:nohunts' : 'plannerPublic', () => filter(readCache(slug, 'planner.pub.json') || null, 'planner.json')));
    return o;
  });
  return v || missing(slug);
}

/**
 * The state's paid-text search set (src/western-fields.mjs paidTextIndex, built from hunts.paid.json and then let
 * go) with its counters: { index, tuplesFor(huntRecord), stats: { lines, texts, notes, hunts } }. Also used by
 * src/plan-emit.mjs for the planner's public files.
 */
export function textFilter(slug) {
  return load(slug, 'textFilter', () => {
    const paid = readCache(slug, 'hunts.paid.json');
    const pubDoc = paid ? readCache(slug, 'hunts.pub.json') : null;
    const publicRows = huntListingRows([...((pubDoc && pubDoc.hunts) || []), ...((pubDoc && pubDoc.unattachedLines) || []).map((l) => ({ lines: [l] }))]);
    const index = paid ? paidTextIndex(paid.hunts, paid.state_paid, { publicRows }) : null;
    const tuplesFor = (h) => (index ? huntRefs(h).flatMap((r) => index.tuplesByRef.get(r) || []) : []);
    // The agency texts hunt pages' Pro sections show (odds agency lines, harvest source lines).
    const shown = new Set();
    for (const h of Object.values((paid && paid.hunts) || {})) proShownTexts(h, shown);
    return { index, tuplesFor, shown, stats: { lines: 0, texts: 0, notes: 0, hunts: 0 }, withheld: { hunts: new Map(), state: [] } };
  });
}

/** A line index (the paidTextIndex form) over a set of normalised texts with two or more numbers. */
function lineIndex(texts) {
  const lines = new Set();
  const byPair = new Map();
  for (const n of texts) {
    const t = numberTokens(n);
    if (t.length < 2 || n.length < 6) continue;
    lines.add(n);
    const k = `${t[0]} ${t[1]}`;
    if (!byPair.has(k)) byPair.set(k, []);
    byPair.get(k).push(n);
  }
  return { lines, byPair, size: lines.size };
}

/** True when a hunt page's Pro section shows this text: it is one of the agency lines Pro shows or one of the
 * hunts' withheld texts, or it holds one of those lines (a statistics table whose rows Pro shows). */
export function proHolds(slug, text) {
  void westernState(slug)?.hunts; // the hunts' withheld lists first
  const f = textFilter(slug);
  const all = load(slug, 'proTexts', () => {
    const set = new Set(f.shown);
    for (const items of f.withheld.hunts.values()) for (const w of items) for (const t of withheldTexts(w)) set.add(t);
    return { set, index: lineIndex(set) };
  });
  const n = normText(text);
  return all.set.has(n) || holdsPaidLine(all.index, n);
}

/** The withheld items of one hunt (PaidHunt `withheld`, before dropping what Pro already shows), or []. */
export function huntWithheld(slug, code) {
  westernState(slug)?.hunts;
  return textFilter(slug).withheld.hunts.get(code) || [];
}

/** The state's withheld items that belong to no hunt (regulations, glossary, draws, planner notes, unattached
 * hunt lines). Read after the state's records and planner notes were loaded. */
export function stateWithheld(slug) {
  return textFilter(slug).withheld.state;
}

/** Record more state-level withheld items (src/plan-emit.mjs, for the planner's public files). */
export function addStateWithheld(slug, items) {
  textFilter(slug).withheld.state.push(...items);
}

/** What withholdPaidText took out so far, per state: { <slug>: { lines, texts, notes, hunts } }. */
export function withheldStats() {
  const out = {};
  for (const [k, v] of cache) if (k.endsWith('|textFilter')) out[k.split('|')[0]] = { ...v.stats };
  return out;
}

/** Washington's 2025 permit hunt results by hunt (src/washington-harvest.mjs), or null until the app repo has them. */
export const washingtonResults = () => load('washington', 'harvest', () => {
  const doc = readCache('washington', 'harvest_2025.json');
  return doc ? washingtonIndex(doc) : null;
});

/** One state's harvest reports of the last five seasons (src/harvest-history.mjs), or null where the app repo has none. */
export const harvestHistory = (slug) => load(slug, 'harvestHistory', () => {
  const doc = readCache(slug, 'harvest_history.json');
  return doc ? historyIndex(doc) : null;
});

/** Paid data for one state: { hunts: { <code>: PaidHunt }, state: StatePaid }, or null. Build use only. */
export function westernPaid(slug) {
  if (!CROSS_STATE_SLUGS.includes(slug)) return null;
  const v = load(slug, 'paid', () => {
    const paid = readCache(slug, 'hunts.paid.json');
    if (!paid) return null;
    if (slug === 'wyoming') for (const h of Object.values(paid.hunts)) if (h.features) h.features = wyomingHarvest(h.features);
    if (slug === 'utah') for (const [code, h] of Object.entries(paid.hunts)) paid.hunts[code] = utahLifetime(h);
    const wa = slug === 'washington' ? washingtonResults() : null;
    if (wa) for (const h of westernState(slug).hunts) { const p = paid.hunts[h.code]; if (p && p.features) p.features = washingtonHarvest(p.features, h, wa); }
    const history = harvestHistory(slug);
    if (history) for (const h of westernState(slug).hunts) { const p = paid.hunts[h.code]; if (p) p.features = withHarvestHistory(p.features, h, history); }
    return { hunts: paid.hunts, state: paid.state_paid };
  });
  return v || missing(slug);
}

/** One public hunt by code, or null. */
export function westernHunt(slug, code) {
  const s = westernState(slug);
  if (!s) return null;
  const idx = load(slug, 'byCode', () => new Map(s.hunts.map((h) => [h.code, h])));
  return idx.get(code) || null;
}

/** Forget one state's parsed paid data (the build calls this after writing that state's paid shards). */
export function releaseWesternPaid(slug) {
  cache.delete(`${slug}|paid`);
}

/** Drop the in-memory cache (tests). */
export function _resetWesternCache() {
  cache.clear();
  warned = false;
}
