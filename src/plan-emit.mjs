// The Western planner's inputs in dist/ (called by build.mjs). Moves files and fields; computes nothing.
//
// Reads .cache/western-planner/<slug>/ (scripts/sync-western-planner.mjs: each state loaded by the app's own
// planner engine and split by engine/western/adapter.js splitBundle) and writes:
//   dist/data/w/planner.json                         public  { commit, states: { <slug>: { st, name, agency, groups } } }
//   dist/data/w/<slug>/planner/meta.json             public  draws, planner.json without history / hunt_features,
//                                                            the report, every hunt's [record_id, species, year,
//                                                            plan_for] and the group list with part counts
//   dist/data/w/<slug>/planner/pub-<g>-<n>.json      public  { hunts: [...] } the group's hunts without paid fields
//   dist/_data/w/<slug>/planner/paid-<g>-<n>.json    blocked { hunts: { <record_id>: { odds, features } }, history: [] }
//                                                            served only by GET /api/w/planner to entitled users
//   dist/_data/w/<slug>/planner/index.json           blocked { groups: { <file>: { group, paid: n } }, draw_results?: { <draw_id>: … } }
// Every file stays under PART_BYTES (Cloudflare Pages serves files up to 25 MiB; big groups such as Colorado elk
// are split into parts). With HUNTPLAN_REQUIRE_WESTERN=1 (CI) a missing cache fails the build.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CROSS_STATE } from './western-slugs.mjs';
import { splitDrawResults, withheldCollector, withheldTexts, withholdPaidText } from './western-fields.mjs';
import { proHolds, textFilter, washingtonResults, westernState } from './western-data.mjs';
import { agencyName } from './western-agency.mjs';
import { plainGaps } from '../public/js/plain-text.js';
import { washingtonHarvest } from './washington-harvest.mjs';
import { wyomingHarvest } from './wyoming-harvest.mjs';

export const PLANNER_CACHE = join(process.cwd(), '.cache', 'western-planner');
export const PART_BYTES = 6 * 1024 * 1024;

const writeJson = (file, value) => {
  const text = JSON.stringify(value);
  if (text.length > 20 * 1024 * 1024) throw new Error(`emitPlanner: ${file} is ${text.length} bytes`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return text.length;
};

/** Split a list into consecutive parts of at most `max` JSON characters (at least one item per part). */
export function partsBySize(items, max = PART_BYTES) {
  const out = [];
  let cur = [];
  let size = 0;
  for (const it of items) {
    const n = JSON.stringify(it).length + 1;
    if (cur.length && size + n > max) { out.push(cur); cur = []; size = 0; }
    cur.push(it);
    size += n;
  }
  if (cur.length || !out.length) out.push(cur);
  return out;
}

export function emitPlanner(out, { cache = PLANNER_CACHE, require = process.env.HUNTPLAN_REQUIRE_WESTERN === '1' } = {}) {
  const index = { format: 'whp-planner-site/1', commit: null, states: {} };
  const missing = [];
  let files = 0;
  for (const { slug, name } of CROSS_STATE) {
    const dir = join(cache, slug);
    if (!existsSync(join(dir, 'meta.json'))) { missing.push(slug); continue; }
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
    index.commit = index.commit || meta.commit || null;
    const pubBase = join(out, 'data', 'w', slug, 'planner');
    const paidBase = join(out, '_data', 'w', slug, 'planner');
    const groups = {};
    const paidIndex = {};
    // Paid figures in agency lines and working notes leave the public files (src/western-fields.mjs
    // withholdPaidText, the same search set as the hunt pages: src/western-data.mjs textFilter).
    const filter = textFilter(slug);
    // Everything withheld here must be shown by a hunt page's Pro section (the planner's text comes from the same
    // hunts), so Pro keeps it; the build stops if one is not (src/western-data.mjs proHolds).
    const kept = withheldCollector({ file: 'planner' });
    const hasHunts = !CROSS_STATE.find((s) => s.slug === slug)?.huntPagesFromAppPack;
    if (hasHunts) void westernState(slug)?.hunts;
    const pubText = (value, success = false) => withholdPaidText(slug, value, { ...filter, success, onWithhold: kept.onWithhold });
    for (const [g, info] of Object.entries(meta.groups)) {
      const pub = JSON.parse(readFileSync(join(dir, `pub-${info.file}.json`), 'utf8'));
      const paid = JSON.parse(readFileSync(join(dir, `paid-${info.file}.json`), 'utf8'));
      if (slug === 'wyoming') for (const h of Object.values(paid.hunts)) if (h.features) h.features = wyomingHarvest(h.features);
      const wa = slug === 'washington' ? washingtonResults() : null;
      if (wa) for (const h of pub.hunts) { const p = paid.hunts[h.record_id]; if (p && p.features) p.features = washingtonHarvest(p.features, h, wa); }
      const pubParts = partsBySize(pubText(pub.hunts, true));
      pubParts.forEach((hunts, n) => { writeJson(join(pubBase, `pub-${info.file}-${n}.json`), { format: pub.format, st: meta.st, group: g, part: n, parts: pubParts.length, hunts }); files += 1; });
      // Paid: the hunts' odds and features in parts, then the history lines in parts (joinBundle merges them all).
      const paidItems = [...Object.entries(paid.hunts).map(([id, v]) => ({ t: 'h', id, v })), ...paid.history.map((v) => ({ t: 'y', v }))];
      const paidParts = partsBySize(paidItems);
      paidParts.forEach((items, n) => {
        const hunts = {};
        const history = [];
        for (const it of items) { if (it.t === 'h') hunts[it.id] = it.v; else history.push(it.v); }
        writeJson(join(paidBase, `paid-${info.file}-${n}.json`), { format: paid.format, st: meta.st, group: g, part: n, parts: paidParts.length, hunts, history });
        files += 1;
      });
      groups[g] = { file: info.file, hunts: info.hunts, pub: pubParts.length, paid: paidParts.length };
      paidIndex[info.file] = { group: g, paid: paidParts.length };
    }
    const { groups: _g, ...all } = meta;
    // A drawing's own results (Idaho Super Hunt entries and tags drawn) stay on the blocked side, with the paid parts.
    const { draws, results } = splitDrawResults(all.draws);
    const rest = all.draws ? { ...all, draws } : all;
    // The agency's name where the site writes it (meta.agency, meta.planner.agency) is the profile's
    // (src/western-agency.mjs); computed_label is the engine's label and stays as it is.
    const pubMeta = pubText(rest);
    if (pubMeta.planner && typeof pubMeta.planner === 'object' && typeof pubMeta.planner.agency === 'string') pubMeta.planner = { ...pubMeta.planner, agency: agencyName(slug, pubMeta.planner.agency) };
    // What the agency doesn't publish, in whole plain sentences. Notes on how our records were made stay in the app
    // repository: they are neither the hunter's business nor the agency's words (public/js/plain-text.js plainGaps).
    if (pubMeta.planner && typeof pubMeta.planner === 'object') pubMeta.planner = { ...pubMeta.planner, gaps: plainGaps(all.planner && all.planner.gaps) };
    if (pubMeta.report) pubMeta.report = { ...pubMeta.report, notes: [], problems: [] };
    writeJson(join(pubBase, 'meta.json'), { ...pubMeta, agency: agencyName(slug, rest.agency), slug, name, groups });
    if (hasHunts) {
      const lost = kept.items.filter((w) => !withheldTexts(w).every((t) => proHolds(slug, t)));
      if (lost.length) throw new Error(`emitPlanner: ${slug}: ${lost.length} withheld planner text(s) that no hunt's Pro section holds, e.g. ${JSON.stringify(lost[0]).slice(0, 300)}`);
    }
    writeJson(join(paidBase, 'index.json'), { slug, st: meta.st, groups: paidIndex, ...(Object.keys(results).length ? { draw_results: results } : {}) });
    files += 2;
    index.states[slug] = { st: meta.st, name, agency: agencyName(slug, meta.agency), hunts: (meta.order || []).length, groups: Object.fromEntries(Object.entries(groups).map(([g, x]) => [g, { file: x.file, hunts: x.hunts }])) };
  }
  if (missing.length) {
    const msg = `western planner inputs missing for ${missing.join(', ')} (run scripts/sync-western-planner.mjs --app-dir <ORHUNTPLAN checkout>)`;
    if (require) throw new Error(msg);
    console.warn(`warning: ${msg}; the planner shows those states as Data Coming Soon`);
  }
  writeJson(join(out, 'data', 'w', 'planner.json'), index);
  return { ...index, files: files + 1 };
}
