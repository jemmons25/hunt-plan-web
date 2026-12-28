// Counts for the homepage, read at build time. Every figure is a count of records the build already has:
// the committed western manifest (data/western/manifest.json counts, written by scripts/sync-western-data.mjs),
// the planner's public point systems (.cache/western-planner/<slug>/meta.json) and, for the app-pack states
// (Oregon, Idaho), the app sync counts passed in by the caller. Nothing is estimated; a missing source gives null
// and the page leaves that figure out.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { westernManifest, westernState } from './western-data.mjs';
import { CROSS_STATE } from './western-slugs.mjs';
import { PLANNER_CACHE } from './plan-emit.mjs';
import { KIND_WORDS } from './plan-pages.mjs';
import { agencyName } from './western-agency.mjs';
import { oregonRegulations } from './oregon-rules.mjs';

// Order the planner's point kinds from "points matter most" to "no points"; "other" only shows when it is all there is.
const KIND_ORDER = ['preference', 'weighted', 'hybrid', 'bonus_squared', 'bonus', 'loyalty', 'none', 'other'];

function plannerMeta(slug) {
  const file = join(PLANNER_CACHE, slug, 'meta.json');
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Hunts of the current season, as the Hunt Finder counts them (New Mexico also keeps its earlier hunt numbers). */
function currentHunts(slug) {
  const st = westernState(slug);
  return st ? st.hunts.filter((h) => h.current !== false).length : null;
}

/** The plain-words point kinds of a state's draws, from the planner's point systems: ['Preference points', ...] or null. */
export function pointKinds(slug) {
  const m = plannerMeta(slug);
  const systems = m && m.planner && Array.isArray(m.planner.point_systems) ? m.planner.point_systems : null;
  if (!systems || !systems.length) return null;
  const kinds = [...new Set(systems.map((s) => s && s.kind).filter(Boolean))].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b));
  const shown = kinds.filter((k) => k !== 'other');
  return (shown.length ? shown : kinds).map((k) => KIND_WORDS[k] || k);
}

const oregonRules = () => (oregonRegulations() || {}).record_count ?? null;

/**
 * One row per state the site covers, Oregon first, then alphabetical:
 * { slug, st, name, agency, hunts, draws, regulations, glossary, kinds, appPack }.
 * `appStates`: [{ slug, st, name, agency, hunts, kinds }] for the states whose hunt pages come from an app pack
 * (their hunt counts come from the app sync, not the western manifest).
 */
export function homeFacts(appStates = []) {
  const man = westernManifest();
  const ms = (man && man.states) || {};
  const rows = new Map();
  for (const a of appStates) rows.set(a.slug, { draws: null, regulations: a.slug === 'oregon' ? oregonRules() : null, glossary: null, ...a, appPack: true });
  for (const e of CROSS_STATE) {
    const m = ms[e.slug];
    const c = (m && m.counts) || {};
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const prev = rows.get(e.slug) || {};
    rows.set(e.slug, {
      slug: e.slug,
      st: e.st.toUpperCase(),
      name: e.name,
      agency: agencyName(e.slug, (m && m.agency) || prev.agency),
      // Idaho's hunt pages are its app pack's; its draws, rules and glossary come from the western import.
      hunts: prev.appPack ? prev.hunts : m && m.huntPages !== false ? currentHunts(e.slug) ?? num(c.hunts) : null,
      draws: num(c.draws),
      regulations: num(c.regulations),
      glossary: num(c.glossary),
      kinds: pointKinds(e.slug) || prev.kinds || null,
      appPack: !!prev.appPack,
    });
  }
  const list = [...rows.values()].sort((a, b) => (a.slug === 'oregon' ? -1 : b.slug === 'oregon' ? 1 : a.name.localeCompare(b.name)));
  const sum = (k) => list.reduce((n, r) => n + (typeof r[k] === 'number' ? r[k] : 0), 0);
  const withK = (k) => list.filter((r) => typeof r[k] === 'number' && r[k] > 0).length;
  return {
    states: list,
    totals: {
      states: list.length,
      hunts: sum('hunts'),
      huntStates: withK('hunts'),
      draws: sum('draws'),
      drawStates: withK('draws'),
      regulations: sum('regulations'),
      regulationStates: withK('regulations'),
      glossary: sum('glossary'),
      glossaryStates: withK('glossary'),
    },
    generated: (man && man.generated) || null,
  };
}
