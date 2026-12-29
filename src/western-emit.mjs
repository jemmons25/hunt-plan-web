// Western states' build output (called by build.mjs; docs/WESTERN-DATA.md). Moves fields, computes nothing.
import { listNumber } from './hunt-top.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as lib from './western-data.mjs';
import { WESTERN_SHARD_SIZE, shardName } from './western-slugs.mjs';
import { HUNT_FINDER_FIELDS, withheldForPro } from './western-fields.mjs';
import { renumbered, washingtonOverall, withOlderRow } from './older-results.mjs';
import { finderDeadlines, finderPaidRow, finderYouth, finderYouthAges, finderYouthDays } from './finder-emit.mjs';
import { finderHunter, finderSystems, spikeOnly } from './finder-rules.mjs';
import { cancelledOf, huntSeasons, obtainOf, seasonNote } from './hunt-season.mjs';
import { obtainWay } from '../public/js/hunt-terms.js';
import { mergeDraws, mergeLines } from '../scripts/sync-western-data.mjs';
import { westernFacts } from './finder-reports.mjs';
import { agencyName } from './western-agency.mjs';
import { proKindsFor } from './pro-kinds.mjs';
// ---------------------------------------------------------------------------
// emitWestern(): the 10 new western states from .cache/western (scripts/sync-western-data.mjs; docs/WESTERN-DATA.md).
//
//   dist/_data/w/index.json                    { states: { <slug>: { count, shards, commit } } }        (blocked)
//   dist/_data/w/<slug>/pub/index.json         { slug, count, shardSize, shards, codes: { <code>: shard } }
//   dist/_data/w/<slug>/pub/<shard>.json       { slug, shard, hunts: { <code>: PublicHunt } }  ~100 per shard
//   dist/_data/w/<slug>/pub/draws.json         the state's draws.json records (hunt pages name each draw)
//   dist/_data/w/<slug>/paid/<shard>.json      { slug, shard, hunts: { <code>: PaidHunt } }  same shard numbers
//   dist/_data/w/<slug>/paid/state.json        state-level paid data; its list fields (history and odds not tied
//                                              to one hunt, `withheld` agency text of other records) are in
//                                              paid/state-<key>-<n>.json, named in `parts`
//   dist/_data/w/<slug>/paid/finder.json       { slug, hunts: { <code>: paid Hunt Finder row } } (src/finder-emit.mjs;
//                                              GET /api/w/finder for entitled users)
//   dist/data/w/<slug>/index.json              public Hunt Finder list (compact, no paid field) + `deadlines`
//                                              (draws.json apply dates by draw id, src/finder-emit.mjs) and `earlier`
//                                              (finderRows below); the browser loads it packed as list.json
//                                              (src/list-emit.mjs)
//   dist/data/w/index.json                     { states: [slug], commit }
// Everything under /_data is blocked for browsers (functions/_middleware.js) and read by Functions through
// env.ASSETS (functions/_lib/western.js). With HUNTPLAN_REQUIRE_WESTERN=1 (CI) a missing cache fails the build.
const PART_BYTES = 4 * 1024 * 1024;
// Cloudflare Pages serves files up to 25 MiB; stay well under it.
/** The compact paid row, with last season's official figures where this season's aren't out. */
export function finderRowOf(slug, paid, h, old = null) {
  const row = finderPaidRow(paid.hunts[h.code], h, slug);
  if (old) return withOlderRow(row, old, finderPaidRow(paid.hunts[old.code], old, slug));
  const ov = slug === 'washington' ? washingtonOverall(paid.hunts[h.code]) : null;
  return ov ? { ...row, ov } : row;
}

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export function emitWestern(out, { slugs = lib.westernSlugs(), require = process.env.HUNTPLAN_REQUIRE_WESTERN === '1' } = {}) {
  const writeJson = (file, value) => {
    const text = JSON.stringify(value);
    if (text.length > MAX_FILE_BYTES) throw new Error(`emitWestern: ${file} is ${text.length} bytes, over ${MAX_FILE_BYTES}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  const index = { states: {} };
  const missing = [];
  for (const slug of slugs) {
    const state = lib.westernState(slug);
    const paid = lib.westernPaid(slug);
    if (!state || !paid) {
      missing.push(slug);
      continue;
    }
    const base = join(out, '_data', 'w', slug);
    const codes = {};
    const drawsById = new Map(state.draws.filter((d) => d && d.draw_id).map((d) => [d.draw_id, d]));
    const finderPaid = {};
    // Last season's results, under the hunt's old number, until this season's are out (src/older-results.mjs).
    const older = slug === 'new-mexico' ? renumbered(state.hunts) : new Map();
    const shards = Math.ceil(state.hunts.length / WESTERN_SHARD_SIZE);
    for (let n = 0; n < shards; n++) {
      const part = state.hunts.slice(n * WESTERN_SHARD_SIZE, (n + 1) * WESTERN_SHARD_SIZE);
      const pub = {};
      const pd = {};
      for (const h of part) {
        codes[h.code] = shardName(n);
        const old = older.get(h.code);
        pub[h.code] = old ? { ...h, older_hunt: { code: old.code, hunt_id: old.hunt_id, year: old.year } } : h;
        if (!paid.hunts[h.code]) throw new Error(`emitWestern: ${slug} ${h.code} has no paid record`);
        // Agency text withheld from the public record (paid figures) and not shown by Pro already: kept here,
        // verbatim with its source, and shown in the hunt page's Pro section (public/js/western-hunt.js).
        const withheld = withheldForPro(lib.huntWithheld(slug, h.code), paid.hunts[h.code]);
        pd[h.code] = withheld.length ? { ...paid.hunts[h.code], withheld } : paid.hunts[h.code];
        finderPaid[h.code] = finderRowOf(slug, paid, h, old);
      }
      writeJson(join(base, 'pub', `${shardName(n)}.json`), { slug, shard: shardName(n), hunts: pub });
      writeJson(join(base, 'paid', `${shardName(n)}.json`), { slug, shard: shardName(n), hunts: pd });
    }
    const commit = state.manifest.app && state.manifest.app.commit;
    writeJson(join(base, 'pub', 'index.json'), { slug, st: state.st, commit, count: state.hunts.length, shardSize: WESTERN_SHARD_SIZE, shards, codes });
    writeJson(join(base, 'pub', 'draws.json'), { slug, records: state.draws });
    // State-level paid lines: lists go into parts of at most ~4 MB (Arizona's unmatched history is ~25 MB, and
    // Cloudflare Pages takes files up to 25 MiB); state.json names the parts.
    const stateDoc = { slug, parts: {} };
    // Withheld agency text that belongs to no hunt (regulations, glossary, draws, planner notes, unattached lines).
    void state.regulations, void state.glossary, void state.plannerPublic;
    const stateWithheld = lib.stateWithheld(slug);
    for (const [key, value] of Object.entries({ ...paid.state, withheld: stateWithheld })) {
      if (!Array.isArray(value)) {
        stateDoc[key] = value;
        continue;
      }
      const names = [];
      let chunk = [];
      let size = 0;
      const flush = () => {
        const name = `state-${key}-${shardName(names.length)}.json`;
        writeJson(join(base, 'paid', name), { slug, key, part: names.length, records: chunk });
        names.push(name);
        chunk = [];
        size = 0;
      };
      for (const rec of value) {
        const n = JSON.stringify(rec).length;
        if (chunk.length && size + n > PART_BYTES) flush();
        chunk.push(rec);
        size += n;
      }
      if (chunk.length) flush();
      stateDoc.parts[key] = { count: value.length, files: names };
    }
    writeJson(join(base, 'paid', 'state.json'), stateDoc);
    writeJson(join(base, 'paid', 'finder.json'), { slug, commit, hunts: finderPaid });
    writeJson(join(out, 'data', 'w', slug, 'index.json'), {
      slug,
      st: state.st,
      commit,
      agency: agencyName(slug, state.manifest.agency),
      count: state.hunts.length,
      ...finderRows(state),
      systems: finderSystems(state.plannerPublic, state.st),
      deadlines: finderDeadlines(state.draws),
    });
    proKindsFor(slug); // read now, while the paid data is loaded (page.json, src/western-hunt-pages.mjs)
    lib.releaseWesternPaid(slug);
    index.states[slug] = { count: state.hunts.length, shards, commit };
  }
  if (missing.length) {
    const msg = `western data missing for ${missing.join(', ')} (run scripts/sync-western-data.mjs)`;
    if (require) throw new Error(msg);
    console.warn(`warning: ${msg}; those states show Data Coming Soon`);
  }
  writeJson(join(out, '_data', 'w', 'index.json'), index);
  writeJson(join(out, 'data', 'w', 'index.json'), { states: Object.keys(index.states), commit: Object.values(index.states)[0]?.commit || null });
  return index;
}

/**
 * An earlier year of a hunt number the agency prints again (Alaska's 2026-27 DB468 beside its 2027-28 one), as a hunt of
 * its own: that year's lines, dates, tags and draws.
 */
export function earlierYear(h, y) {
  const m = mergeLines(y.lines);
  const first = y.lines[0];
  return {
    ...h, year: y.year, lines: y.lines, otherYears: [], hunt_id: first.hunt_id, name: first.name, species: first.species, units: m.units, weapon: m.weapon, weapons: m.weapons,
    season_dates: y.lines.flatMap((l) => l.season_dates || []), bag_limit: first.bag_limit, season_type: first.season_type, kind: m.kinds[0], kinds: m.kinds,
    tags_total: m.tags[0], tags_resident: m.tags[1], tags_nonresident: m.tags[2], tags_basis: m.tagsBasis, tags_as_printed: m.tagsAsPrinted,
    closed_to_nonresidents: first.closed_to_nonresidents, youth: first.youth ?? null, draws: mergeDraws(y.lines), odds: (h.odds || []).filter((o) => o.year === y.year), current: false,
  };
}

const rowsOf = new WeakMap();
/**
 * A state's Hunt Finder rows: { hunts: every hunt, earlier: the rows of earlier years, with dates, printed under a number
 * that is used again }. The page keeps the ones whose season is not over (public/js/finder-core.js statePool) and the
 * calendar counts the same rows.
 */
export function finderRows(state) {
  const had = rowsOf.get(state);
  if (had) return had;
  const drawsById = new Map((state.draws || []).filter((d) => d && d.draw_id).map((d) => [d.draw_id, d]));
  const row = (h) => huntFinderRow(h, drawsById, { st: state.st, planner: state.plannerPublic, slug: state.slug });
  const old = state.hunts.flatMap((h) => (h.otherYears || []).map((y) => row(earlierYear(h, y))));
  const out = { hunts: state.hunts.map(row), earlier: old.filter((r) => r.stext || r.season.some((d) => d.open && d.close)) };
  rowsOf.set(state, out);
  return out;
}

/**
 * The Finder's tag figures: the hunt's own (whole-hunt) figure; `printed` = the agency's word for an unlimited
 * hunt ("Unlimited"); `lines` = each line's own figure when the lines print different ones (tags_basis "by_line"),
 * as [total, resident, nonresident] per line. Never a sum.
 */
export function finderTags(h) {
  const t = { total: h.tags_total ?? null, resident: h.tags_resident ?? null, nonresident: h.tags_nonresident ?? null };
  if (h.tags_as_printed) t.printed = h.tags_as_printed;
  else if (t.total === null) { // Colorado prints the word in the quota column
    const words = new Set((h.lines || []).map((l) => (l.quota && l.quota.number_printed) || ''));
    if (words.size === 1 && /^unlimited$/i.test([...words][0])) t.printed = [...words][0];
  }
  if (h.tags_basis === 'by_line')
    t.lines = (h.lines || []).filter((l) => !(l.extra && l.extra.is_whole_hunt_total === true)).map((l) => [l.tags_total ?? null, l.tags_resident ?? null, l.tags_nonresident ?? null]);
  return t;
}

/** { <draw id>: date } for the closing dates the agency prints for this hunt alone (California's special hunts), or null. */
function dueOf(h) {
  const own = (h.draws || []).filter((d) => d.apply_close && d.apply_close.date).map((d) => [d.draw_id, d.apply_close.date]);
  return own.length ? Object.fromEntries(own) : null;
}

/** One compact public Hunt Finder row (fields moved from the public hunt record; nothing paid). Keys: HUNT_FINDER_FIELDS. */
export function huntFinderRow(h, drawsById = new Map(), { st = h.st, planner = null, slug = '' } = {}) {
  const { ps, how, open, say, lim, bag } = finderHunter(h, { st, planner, drawsById });
  const words = [...new Set((h.season_dates || []).map((d) => d.text).filter(Boolean))].join('; ');
  const season = huntSeasons(h);
  const undated = !season.some((d) => d.open || d.close);
  // Called off, or had another way than the draw named: then its draws and dates don't apply (src/hunt-season.mjs).
  const off = cancelledOf(h);
  const own = obtainWay(obtainOf(h));
  const kinds = own ? [own.kind] : Array.isArray(h.kinds) && h.kinds.length ? h.kinds : [h.kind ?? null];
  return {
    ps,
    how,
    bag,
    // Left out when there is nothing to say (most rows).
    ...(say.some(Boolean) ? { say } : {}),
    ...(lim.length ? { lim } : {}),
    ...(spikeOnly(h) ? { spk: 1 } : {}),
    ...(undated && !off && (seasonNote(h) || words) ? { stext: seasonNote(h) || words } : {}),
    ...westernFacts(h, slug, lim),
    code: h.code,
    hunt_id: h.hunt_id,
    ...(listNumber(h) === undefined ? {} : { no: listNumber(h) }), // the agency's own number, null when it prints none
    name: h.name,
    species: h.species,
    weapon: h.weapon,
    units: h.units,
    season,
    tags: finderTags(h),
    residency: h.residency,
    closedNR: h.closed_to_nonresidents ?? null,
    kind: own ? own.kind : h.kind,
    kinds,
    season_type: h.season_type,
    year: h.year,
    current: h.current,
    youthOnly: finderYouth(h),
    ...(finderYouthAges(h) ? { ya: finderYouthAges(h) } : {}),
    ...(finderYouthDays(h) ? { yd: 1 } : {}),
    open,
    ...(dueOf(h) && !off && !own ? { due: dueOf(h) } : {}),
    ...(!own && !off && ['R', 'NR'].some((r) => obtainOf(h, r)) ? { nd: obtainOf(h, 'NR') ? 'NR' : 'R' } : {}), // no drawing for these hunters
    draws: off || own ? [] : [...new Set((h.draws || []).map((d) => d.draw_id).filter(Boolean))],
  };
}
