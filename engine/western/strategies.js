// Copied from jemmons25/ORHUNTPLAN planner/strategies.js at 090d04fc35c1686bea7a85be5b3a9560bdf6624e by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Strategy presets: Oregon's plan cards (oregon/App.js PLAN_STRATEGY_CARDS), with the same keys, titles and
// words, and the settings the engine uses for each. Certainty follows Oregon's aiDrawThreshold: the hunter's
// certainty choice wins; the strategy's own threshold is used when none is chosen.

export const STRATEGIES = [
  { key: 'Draw ASAP', title: 'Hunt as soon as I can', text: 'Puts hunts you can draw now first.', icon: 'ic_clock',
    threshold: 90, horizon_years: 5, weights: { chance: 3, trophy: 0.5, success: 1, otc: 2, soon: 3 }, build_points: false },
  { key: 'Annual Hunter', title: 'Hunt every year', text: 'A tag each fall while points build where they help.', icon: 'ic_calendar',
    threshold: 55, horizon_years: 10, weights: { chance: 2.5, trophy: 0.5, success: 1.5, otc: 3, soon: 2 }, build_points: true },
  { key: 'Trophy Hunt', title: 'Save for a top hunt', text: 'Builds points toward a harder-to-draw hunt.', icon: 'fx_trophy',
    threshold: 90, horizon_years: 15, weights: { chance: 0.5, trophy: 3, success: 1, otc: 0, soon: 0 }, build_points: true },
  { key: 'Balanced 5-Year', title: 'Balanced 5 years', text: 'Mixes hunting now with building points.', icon: 'ic_trend',
    threshold: 75, horizon_years: 5, weights: { chance: 1.5, trophy: 1.5, success: 1, otc: 1, soon: 1 }, build_points: true },
  { key: 'Balanced 10-Year', title: 'Balanced 10 years', text: 'The same balance planned over a decade.', icon: 'ic_route',
    threshold: 75, horizon_years: 10, weights: { chance: 1.5, trophy: 1.5, success: 1, otc: 1, soon: 0.5 }, build_points: true },
  { key: 'Youth Priority', title: 'Youth hunter first', text: 'Plans around a young hunter in your party.', icon: 'ic_users',
    threshold: 70, horizon_years: 5, weights: { chance: 2, trophy: 0.5, success: 1.5, otc: 1.5, soon: 2, youth: 5 }, build_points: true },
];
export const STRATEGY_KEYS = STRATEGIES.map((s) => s.key);

export function strategyFor(key) {
  return STRATEGIES.find((s) => s.key === key) || STRATEGIES.find((s) => s.key === 'Balanced 5-Year');
}

/** Oregon's aiDrawThreshold: the hunter's certainty choice first, then the strategy's. */
export function drawThreshold(strategyKey, certainty) {
  const c = String(certainty || '');
  if (c.includes('Conservative')) return 90;
  if (c.includes('Moderate')) return 75;
  if (c.includes('Aggressive')) return 40;
  return strategyFor(strategyKey).threshold;
}
