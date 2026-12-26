// Copied from jemmons25/ORHUNTPLAN planner/labels.js at 9ec5bffd29747c4b8f117c3b0fc59b3177e784be by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Labels and wording rules shared by every planner module (PLANNER_FORMAT.md, "The rules that never change").

/**
 * The label every figure HuntPlan works out must carry, in Joe's approved words, with the agency's full name:
 * "Worked out by HuntPlan from the agency's counts. Not published by <agency name>."
 * It is never put on a figure the agency printed.
 */
export function computedLabel(agency) {
  return `Worked out by HuntPlan from the agency's counts. Not published by ${agency || 'the agency'}.`;
}

/**
 * The label on money HuntPlan adds up (cost sums, totals, point fees by year): fees are printed, not counted, so the
 * chance label is not used on them. `agency` may be one name or a list (a plan across states).
 */
export function costLabel(agency) {
  const names = (Array.isArray(agency) ? [...new Set(agency.filter(Boolean))] : [agency].filter(Boolean));
  const own = names.map((n) => (/s$/.test(n) ? `${n}'` : `${n}'s`));
  const who = !own.length ? "the agency's" : (own.length === 1 ? own[0] : `${own.slice(0, -1).join(', ')} and ${own[own.length - 1]}`);
  return `Added up by HuntPlan from ${who} printed fees.`;
}

/** The label on any HuntPlan ranking or suggestion order: it is never an agency ranking. */
export const RANK_LABEL = 'Ranked by HuntPlan from the figures shown. Not an agency ranking.';
export function rankLabel() { return RANK_LABEL; }

/**
 * The label on a public-land share HuntPlan measured from maps, naming the map source given in the data
 * ("BLM Surface Management Agency"); `source` null gives the plain words "land-ownership".
 */
export function landLabel(source, agency) {
  return `Measured by HuntPlan from ${source || 'land-ownership'} maps. Not published by ${agency || 'the agency'}.`;
}

/** Shown wherever a year count appears: it is never a prediction. */
export function notAForecast(agency, year) {
  const a = agency || 'the agency';
  const y = year ? `${year} ` : '';
  return `Counted from the lowest point level that drew in ${a}'s ${y}drawing. This is not a forecast: ${a} sets next year's levels, and they can change.`;
}

export const NOT_PUBLISHED = 'not published';

export function notPublishedBy(agency) {
  return `not published by ${agency || 'the agency'}`;
}

/** A figure HuntPlan worked out, with its label and the records it came from. */
export function computed(value, agency, basis, recordIds = []) {
  return { value, computed: true, computed_label: computedLabel(agency), basis, record_ids: recordIds };
}

export function pct1(n) {
  return Math.round(n * 10) / 10;
}

export function money(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return null;
  return `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

export const RESIDENCY_WORDS = { R: 'resident', NR: 'nonresident', combined: 'resident and nonresident (published together)' };
