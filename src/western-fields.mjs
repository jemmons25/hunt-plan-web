// Public vs paid (Pro) fields for the western states (docs/WESTERN-PLAN.md "Rules", docs/WESTERN-DATA.md).
// Plain data, no imports: used by scripts/sync-western-data.mjs (the split), build.mjs (the shards) and the tests.
//
// Paid: draw odds, by-point-level tables, applicant / drawn counts, planner history, harvest success and the
// figures built on them (trophy indicators, measured land shares). Public: hunt identity, units, weapon, season
// dates, bag, tag counts, residency rules, draws and deadlines, regulations, glossary, fees.

/** Every odds.json record is paid (counts, odds, by_point_level). The public side keeps only these. */
export const PUBLIC_ODDS_FIELDS = Object.freeze(['_ref', 'residency', 'pool', 'year', 'odds_year', 'no_odds_reason']);

/** Fields of an odds.json record that must never appear anywhere on the public side (tags_available is a tag
 * count, public in hunt_features, and source_lines also names public regulation lines; both stay paid inside an
 * odds record, which is paid as a whole). */
export const PAID_ODDS_FIELDS = Object.freeze([
  'applicants_first_choice', 'tags_drawn_first_choice', 'odds_pct_published', 'drawn_pct_computed',
  'lowest_point_level_drawn', 'by_point_level', 'odds_by_unit',
]);

/**
 * hunts.json `extra` keys that carry applicant counts, success rates or draw results (moved to paid):
 * California "2025 Estimated Hunter Success (as printed)" and "Date Tag Quota Filled (as printed)",
 * Washington "2025 APPS/AVG POINTS" (and the other years' spellings) and apps_avg_points,
 * Nevada remaining_after_2026_main_draw, California digest_row_values / also_printed_in (the Digest's drawing
 * row: applicants, hunter success).
 */
export const PAID_EXTRA_RE = /hunter success|apps\b|apps_|quota filled|remaining_after|^digest_row_values$|^also_printed_in$/i;

/** Keys of a hunts.json line's `quota` that are draw results (Colorado "<pool>_2026_draw": level and drawn). */
export const PAID_QUOTA_RE = /_draw$/;

/** planner.json hunt_features keys that are paid (harvest, trophy, land and wilderness measures, draw results). */
export const PAID_FEATURE_RE =
  /^(harvest|trophy|public_land|ownership|wilderness|road_access|block_management|access_to_public|difficult_public|points_needed|draw_20\d\d|hybrid_draw|nonresident_cap|measured_|hunt_planner_files|designations|land_note)/;

export const isPaidFeatureKey = (k) => PAID_FEATURE_RE.test(k);

/** planner.json top-level keys that are paid (history and per-hunt features; features are split per field). */
export const PAID_PLANNER_KEYS = Object.freeze([
  'history', 'history_not_matched', 'history_summary', 'history_years_published', 'drawing_totals_as_printed',
  'history_files', 'history_files_not_used', 'hunt_features',
]);

/** The only keys of a Hunt Finder row (dist/data/w/<slug>/index.json hunts[]), all public. `youthOnly` and `open`
 * ({ R, NR }: true | false | null) follow the planner's youthCheck / openTo rules (src/finder-emit.mjs). */
export const HUNT_FINDER_FIELDS = Object.freeze([
  'code', 'hunt_id', 'name', 'species', 'weapon', 'units', 'season', 'tags', 'residency', 'closedNR', 'kind', 'kinds',
  'season_type', 'year', 'current', 'youthOnly', 'open', 'draws',
]);

/**
 * Agency text that prints a paid figure next to public ones, per state. California's Big Game Hunting Digest row
 * prints the 2025 estimated hunter success (a percent) and the quota-filled mark (♦) or date beside the tag count
 * ("C 31% 8,150 ♦", "A31 Los Angeles Archery Either-sex 16% 1,000 7/30/2025 …"); HuntPlan's plain words repeat the
 * quota-filled date. Those figures are paid (PAID_EXTRA_RE keeps them in the paid `extra`), so the public hunt
 * records drop such text (withholdPaidText) and scripts/check-sealed.mjs fails a build that still has it.
 */
export const PAID_TEXT_RE = Object.freeze({
  california: /\d\s?%\s+(?:[\d,]+|N\/A)|♦|quota filled\b[^.]*?\d{1,2}\/\d{1,2}\/\d{4}|\b(?:ran|sold) out on \d/i,
});

/** Keys of a public hunt record dropped whole when the state has a PAID_TEXT_RE (the quota-filled figures). */
const PAID_TEXT_KEY_RE = /quota_filled/i;
const PAID_TEXT_OBJECT_KEYS = new Set(['mark_source', 'agency_texts_disagree']);

/**
 * A copy of a public hunt record (or any public value) with the state's paid agency text taken out:
 * `line` / `quote` strings that print a paid figure are dropped and their source object gets
 * `paid_line_withheld: true` (the page then says why the line is not quoted; file and page stay); other strings
 * lose the sentences that print one; quota-filled keys and their mark / disagreement notes are dropped.
 * States without a PAID_TEXT_RE get the value back unchanged.
 */
export function withholdPaidText(slug, value) {
  const re = PAID_TEXT_RE[slug];
  if (!re) return value;
  const hit = (s) => typeof s === 'string' && re.test(s);
  const walk = (v) => {
    if (Array.isArray(v)) return v.filter((x) => !hit(x)).map(walk);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (PAID_TEXT_KEY_RE.test(k)) continue;
      if (PAID_TEXT_OBJECT_KEYS.has(k) && x && typeof x === 'object' && re.test(JSON.stringify(x))) continue;
      if (typeof x === 'string' && hit(x)) {
        if (k === 'line' || k === 'quote') { out.paid_line_withheld = true; continue; }
        const kept = x.split(/(?<=\.)\s+/).filter((s) => !re.test(s)).join(' ');
        if (kept.trim()) out[k] = kept;
        continue;
      }
      out[k] = walk(x);
    }
    return out;
  };
  return walk(value);
}
