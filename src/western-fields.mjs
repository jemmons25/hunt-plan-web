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
  'code', 'hunt_id', 'name', 'species', 'weapon', 'units', 'season', 'tags', 'residency', 'closedNR', 'kind',
  'season_type', 'year', 'current', 'youthOnly', 'open', 'draws',
]);
