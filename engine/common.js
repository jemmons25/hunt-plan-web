/**
 * HuntPlan engine — shared helpers.
 *
 * Pure ESM. No I/O, no Node-only APIs: this module runs in the Node build,
 * in the browser and in Cloudflare Workers/Pages Functions.
 *
 * REAL-DATA RULE (SPEC §99, ARCHITECTURE "Engine"): every number this module
 * returns is derived only from the applicants / successful / tags / points
 * values on the hunt records passed in. When the data needed is missing or
 * zero we return `odds: null` with `confidence: "insufficient-data"` and the
 * classification "unknown". Nothing here estimates, interpolates or invents.
 */

/** Residency pools understood by the engine. */
export const RESIDENCIES = Object.freeze(['resident', 'nonresident']);

/** Confidence labels attached to every odds output. */
export const CONFIDENCE = Object.freeze({
  HISTORICAL: 'historical',
  INSUFFICIENT: 'insufficient-data',
});

/** Classification values returned by every adapter's classify(). */
export const CLASSIFICATIONS = Object.freeze(['realistic', 'stretch', 'long-shot', 'build', 'unknown']);

/**
 * Generic odds thresholds used by classifyByOdds().
 *
 * These are HuntPlan product thresholds, not state rules:
 *   odds >= REALISTIC (50%)  → "realistic"
 *   odds >= STRETCH   (15%)  → "stretch"
 *   anything lower           → "long-shot"
 * Tune here only; every adapter that classifies by historical draw rate uses
 * these constants.
 */
export const ODDS_THRESHOLDS = Object.freeze({
  REALISTIC: 0.5,
  STRETCH: 0.15,
});

/**
 * Historical draw rate at/above which a realistic hunt is shown in the
 * "Likely" strategy bucket (SPEC §22). Product threshold, not a state rule.
 */
export const LIKELY_THRESHOLD = 0.75;

/** Order used when ranking classifications (lower = better draw position). */
export const CLASSIFICATION_RANK = Object.freeze({
  realistic: 0,
  stretch: 1,
  build: 2,
  'long-shot': 3,
  unknown: 4,
});

/** Default number of years in a rolling plan (SPEC §23). */
export const DEFAULT_PLAN_YEARS = 5;

/** Hard upper bound on projection length, to keep output bounded. */
export const MAX_PLAN_YEARS = 20;

// ---------------------------------------------------------------------------
// Small value helpers
// ---------------------------------------------------------------------------

/** True for a finite number (rejects null, undefined, NaN, strings). */
export function isNum(x) {
  return typeof x === 'number' && Number.isFinite(x);
}

/** Round a 0..1 probability to 4 decimal places (stable JSON output). */
export function roundOdds(p) {
  return Math.round(p * 10000) / 10000;
}

/** Stable identifier for a hunt record (prefers `id`, falls back to huntCode). */
export function huntIdOf(hunt) {
  return hunt?.id ?? hunt?.huntCode ?? null;
}

/** Lower-cased species key used to look up hunter points. */
export function speciesKey(species) {
  return typeof species === 'string' ? species.trim().toLowerCase() : '';
}

// ---------------------------------------------------------------------------
// Residency
// ---------------------------------------------------------------------------

/**
 * Normalise a hunter's residency to "resident" | "nonresident" | null.
 * `hunter.residency` may be a string, or (for multi-state profiles) an object
 * keyed by state slug: `{ oregon: "resident", idaho: "nonresident" }`.
 *
 * @param {object} hunter
 * @param {string} [state] state slug, used when residency is per-state
 * @returns {"resident"|"nonresident"|null}
 */
export function residencyOf(hunter, state) {
  let r = hunter?.residency;
  if (r && typeof r === 'object') r = state ? r[state] : undefined;
  return RESIDENCIES.includes(r) ? r : null;
}

/**
 * Whether a hunt is open to the given residency according to its own
 * `residency` field ("resident" | "nonresident" | "both"). A hunt with no
 * residency field is treated as open (the data simply doesn't restrict it).
 */
export function isOpenTo(hunt, residency) {
  if (!residency) return false;
  const r = hunt?.residency;
  if (!r || r === 'both') return true;
  return r === residency;
}

/** True for a hunt only youth hunters may apply for. */
export const isYouthHunt = (hunt) => (hunt?.isYouth ?? hunt?.details?.isYouth) === true || /\byouth\b/i.test(hunt?.name ?? ''); // the app data misses the mark on two Oregon hunts named "Youth"

/** Whether the hunter's age fits the hunt. A youth-only hunt needs a known age inside the state's youth ages { min, max }. */
export function isAgeEligible(hunt, hunter, ages) {
  if (!isYouthHunt(hunt)) return true;
  return isNum(hunter?.age) && hunter.age >= ages.min && hunter.age <= ages.max;
}

/** The note that says youth-only hunts were left out because no age is set. [] when it does not apply. */
export function youthNote(hunts, hunter, ages) {
  if (isNum(hunter?.age) || !(hunts ?? []).some(isYouthHunt)) return [];
  return [`Youth-only hunts are left out. Add an age of ${ages.min} to ${ages.max} to the hunter to include them.`];
}

// ---------------------------------------------------------------------------
// Odds
// ---------------------------------------------------------------------------

/** Build the standard "no data" odds result. */
export function insufficient(basis) {
  return { odds: null, basis, confidence: CONFIDENCE.INSUFFICIENT };
}

/**
 * Historical draw rate from a count of successful draws (or tags) and a count
 * of applicants. Null, non-numeric, negative or zero applicants → null
 * (insufficient data). Result is capped at 1 (undersubscribed hunts).
 *
 * @param {number|null} drawn   successful applicants or tag quota
 * @param {number|null} applicants
 * @returns {number|null}
 */
export function oddsFromCounts(drawn, applicants) {
  if (!isNum(drawn) || !isNum(applicants)) return null;
  if (applicants <= 0 || drawn < 0) return null;
  return roundOdds(Math.min(1, drawn / applicants));
}

/**
 * Compute historical draw odds for one residency pool from a HuntYear record.
 *
 * Preference order (most specific first):
 *   1. successful[residency] / applicants[residency]   — that pool's actual draw rate
 *   2. tags / applicants[residency]                    — only when the hunt is
 *      restricted to that residency (so the whole quota is that pool's)
 *   3. successful.total / applicants.total             — pooled rate, labelled as pooled
 *   4. tags / applicants.total                         — pooled quota rate
 * Otherwise → insufficient data.
 *
 * @param {object} hunt HuntYear
 * @param {"resident"|"nonresident"|null} residency
 * @returns {{odds:number|null, basis:string, confidence:string}}
 */
export function computeOdds(hunt, residency) {
  if (!hunt) return insufficient('No hunt record supplied.');
  // The counts are last year's on a hunt whose new season is out (hunt.drawYear): the new tags are not set against them.
  const yr = hunt.drawYear ?? hunt.year ?? 'unknown year';
  const quota = hunt.drawYear && hunt.drawYear !== hunt.year ? null : hunt.tags;
  if (!residency) return insufficient('Hunter residency is not set.');
  if (!isOpenTo(hunt, residency)) {
    return insufficient(`Hunt is not open to ${residency} applicants per the ${yr} record.`);
  }
  const apps = hunt.applicants ?? {};
  const succ = hunt.successful ?? {};

  let o = oddsFromCounts(succ[residency], apps[residency]);
  if (o !== null) {
    return {
      odds: o,
      basis: `${yr} ${residency} draw rate: ${succ[residency]} successful of ${apps[residency]} ${residency} applicants.`,
      confidence: CONFIDENCE.HISTORICAL,
    };
  }
  if (hunt.residency === residency) {
    o = oddsFromCounts(quota, apps[residency]);
    if (o !== null) {
      return {
        odds: o,
        basis: `${yr} ${hunt.tags} tags for ${apps[residency]} ${residency} applicants (${residency}-only hunt).`,
        confidence: CONFIDENCE.HISTORICAL,
      };
    }
  }
  o = oddsFromCounts(succ.total, apps.total);
  if (o !== null) {
    return {
      odds: o,
      basis: `${yr} pooled draw rate (no ${residency} split published): ${succ.total} successful of ${apps.total} total applicants.`,
      confidence: CONFIDENCE.HISTORICAL,
    };
  }
  o = oddsFromCounts(quota, apps.total);
  if (o !== null) {
    return {
      odds: o,
      basis: `${yr} pooled quota rate (no ${residency} split published): ${hunt.tags} tags for ${apps.total} total applicants.`,
      confidence: CONFIDENCE.HISTORICAL,
    };
  }
  return insufficient(`No usable ${yr} applicant and tag/draw counts for ${residency} applicants.`);
}

/**
 * Chance of drawing at least once over `years` independent annual random
 * draws, each at historical rate `p`: 1 − (1 − p)^years. This is a projection
 * from historical data (it assumes future years resemble the data year), so
 * callers must label it as such. Null in → null out.
 */
export function cumulativeOdds(p, years) {
  if (!isNum(p) || !isNum(years) || years < 1) return null;
  return roundOdds(1 - Math.pow(1 - Math.min(1, Math.max(0, p)), Math.floor(years)));
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

/**
 * Generic classification by historical odds using ODDS_THRESHOLDS.
 * @param {number|null} odds
 * @returns {"realistic"|"stretch"|"long-shot"|"unknown"}
 */
export function classifyByOdds(odds, thresholds = ODDS_THRESHOLDS) {
  if (!isNum(odds)) return 'unknown';
  if (odds >= thresholds.REALISTIC) return 'realistic';
  if (odds >= thresholds.STRETCH) return 'stretch';
  return 'long-shot';
}

/**
 * Map an adapter classification onto the SPEC §22 strategy buckets shown in
 * the UI: likely | realistic | possible | annual-opportunity | long-shot |
 * build-points | unknown.
 *
 * @param {string} classification adapter classify() result
 * @param {{odds?:number|null, annual?:boolean}} [ctx] annual = state with a
 *        yearly random draw (no points), where a realistic hunt is an annual
 *        opportunity
 */
export function strategyCategory(classification, ctx = {}) {
  switch (classification) {
    case 'realistic':
      if (isNum(ctx.odds) && ctx.odds >= LIKELY_THRESHOLD) return 'likely';
      return ctx.annual ? 'annual-opportunity' : 'realistic';
    case 'stretch':
      return 'possible';
    case 'long-shot':
      return 'long-shot';
    case 'build':
      return 'build-points';
    default:
      return 'unknown';
  }
}

// ---------------------------------------------------------------------------
// Ranking & filtering
// ---------------------------------------------------------------------------

/**
 * Rank hunts for a hunter using an adapter. Not a plain sort by percentage
 * (SPEC §22): classification first (realistic → stretch → build → long-shot →
 * unknown), then historical odds (desc), then harvest success (desc), then
 * hunt code for stable output. Hunts not open to the hunter's residency are
 * dropped.
 *
 * @param {object[]} hunts HuntYear records
 * @param {object} hunter
 * @param {object} adapter state adapter (drawOdds, classify)
 * @returns {{hunt:object, huntId:string, odds:number|null, basis:string, confidence:string, classification:string}[]}
 */
export function rankHunts(hunts, hunter, adapter) {
  const residency = residencyOf(hunter, adapter?.state);
  const rows = (hunts ?? [])
    .filter((h) => isOpenTo(h, residency))
    .map((hunt) => {
      const d = adapter.drawOdds(hunt, hunter);
      return {
        hunt,
        huntId: huntIdOf(hunt),
        odds: d.odds,
        basis: d.basis,
        confidence: d.confidence,
        classification: adapter.classify(hunt, hunter),
      };
    });
  rows.sort((a, b) => {
    const c = CLASSIFICATION_RANK[a.classification] - CLASSIFICATION_RANK[b.classification];
    if (c) return c;
    const ao = isNum(a.odds) ? a.odds : -1;
    const bo = isNum(b.odds) ? b.odds : -1;
    if (ao !== bo) return bo - ao;
    const ah = isNum(a.hunt.harvestSuccess) ? a.hunt.harvestSuccess : -1;
    const bh = isNum(b.hunt.harvestSuccess) ? b.hunt.harvestSuccess : -1;
    if (ah !== bh) return bh - ah;
    return String(a.hunt.huntCode ?? '').localeCompare(String(b.hunt.huntCode ?? ''));
  });
  return rows;
}

/**
 * Filter hunts by the hunter's goals. Every goal key is optional:
 *   goals.species  [string]  — species to include (case-insensitive)
 *   goals.weapons  [string]  — weapons to include (case-insensitive)
 *   goals.exclude  [huntId]  — hunts to leave out
 */
export function filterByGoals(hunts, goals = {}) {
  const sp = Array.isArray(goals?.species) && goals.species.length ? goals.species.map(speciesKey) : null;
  const wp = Array.isArray(goals?.weapons) && goals.weapons.length ? goals.weapons.map(speciesKey) : null;
  const ex = new Set(Array.isArray(goals?.exclude) ? goals.exclude : []);
  return (hunts ?? []).filter(
    (h) =>
      (!sp || sp.includes(speciesKey(h.species))) &&
      (!wp || wp.includes(speciesKey(h.weapon))) &&
      !ex.has(huntIdOf(h)),
  );
}

/**
 * Target hunt ids from goals: `goals.targetHuntIds` ([id]) and/or
 * `goals.targetHunts` ({ [state]: id | [id] }). Returns a Set.
 */
export function targetIdsFor(goals, state) {
  const out = new Set();
  if (Array.isArray(goals?.targetHuntIds)) goals.targetHuntIds.forEach((id) => out.add(id));
  const t = goals?.targetHunts?.[state];
  if (Array.isArray(t)) t.forEach((id) => out.add(id));
  else if (t) out.add(t);
  return out;
}

/**
 * Keep only the most recent record per huntKey (falls back to huntCode), so
 * strategy uses the latest verified year when several years are supplied.
 */
export function latestByHuntKey(hunts) {
  const best = new Map();
  for (const h of hunts ?? []) {
    const k = h.huntKey ?? h.huntCode ?? h.id;
    const cur = best.get(k);
    if (!cur || (isNum(h.year) && (!isNum(cur.year) || h.year > cur.year))) best.set(k, h);
  }
  return [...best.values()];
}

// ---------------------------------------------------------------------------
// Season overlap detection
// ---------------------------------------------------------------------------

const DAY_MS = 86400000;

/** Parse an ISO date (YYYY-MM-DD…) to a UTC day number, or null. */
function dayNumber(iso) {
  if (typeof iso !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return Number.isNaN(t) ? null : Math.round(t / DAY_MS);
}

/**
 * Season interval for a hunt as [startDay, endDay] (inclusive). With
 * `ignoreYear`, dates are re-based onto a fixed leap year (2000) so seasons
 * from different data years can be compared on the calendar — used by the
 * five-year plan, which projects one data year's dates onto future years.
 * Seasons that cross New Year keep their true length.
 */
function seasonInterval(hunt, ignoreYear) {
  const s = dayNumber(hunt?.seasonStart);
  const e = dayNumber(hunt?.seasonEnd);
  if (s === null || e === null || e < s) return null;
  if (!ignoreYear) return [s, e];
  const md = hunt.seasonStart.slice(4, 10); // "-MM-DD"
  const base = dayNumber(`2000${md}`);
  return base === null ? null : [base, base + (e - s)];
}

function dayToIso(day) {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Find pairs of hunts whose seasons overlap (SPEC §24 "Detect likely
 * hunt-date conflicts"). Hunts without both dates are skipped and listed in
 * `undated` by the caller if needed (see findOverlapsDetailed).
 *
 * @param {object[]} hunts records with seasonStart/seasonEnd (ISO)
 * @param {{ignoreYear?: boolean}} [opts] compare month/day only
 * @returns {{a:string, b:string, overlapStart:string, overlapEnd:string, days:number}[]}
 *   overlapStart/End are ISO dates (in the 2000 calendar when ignoreYear).
 */
export function findOverlaps(hunts, opts = {}) {
  return findOverlapsDetailed(hunts, opts).overlaps;
}

/**
 * Same as findOverlaps but also returns the ids of hunts that could not be
 * checked because they lack season dates (so the UI can say "dates unknown").
 */
export function findOverlapsDetailed(hunts, { ignoreYear = false } = {}) {
  const dated = [];
  const undated = [];
  for (const h of hunts ?? []) {
    const iv = seasonInterval(h, ignoreYear);
    if (iv) dated.push({ id: huntIdOf(h), iv });
    else undated.push(huntIdOf(h));
  }
  const overlaps = [];
  for (let i = 0; i < dated.length; i++) {
    for (let j = i + 1; j < dated.length; j++) {
      const A = dated[i];
      const B = dated[j];
      if (A.id === B.id) continue;
      // With ignoreYear a season late in the year can collide with one early
      // in the year when it wraps past Dec 31; test shifts of ±366 days too.
      const shifts = ignoreYear ? [0, 366, -366] : [0];
      for (const sh of shifts) {
        const start = Math.max(A.iv[0], B.iv[0] + sh);
        const end = Math.min(A.iv[1], B.iv[1] + sh);
        if (start <= end) {
          overlaps.push({ a: A.id, b: B.id, overlapStart: dayToIso(start), overlapEnd: dayToIso(end), days: end - start + 1 });
          break;
        }
      }
    }
  }
  return { overlaps, undated };
}

// ---------------------------------------------------------------------------
// Multi-year projection helpers
// ---------------------------------------------------------------------------

/** Clamp a requested projection length to 1..MAX_PLAN_YEARS (default 5). */
export function clampYears(years) {
  const n = isNum(years) ? Math.floor(years) : DEFAULT_PLAN_YEARS;
  return Math.min(MAX_PLAN_YEARS, Math.max(1, n));
}

/** [startYear, startYear+1, …] of length clampYears(years). */
export function yearRange(startYear, years = DEFAULT_PLAN_YEARS) {
  const n = clampYears(years);
  const y0 = isNum(startYear) ? Math.floor(startYear) : new Date().getUTCFullYear();
  return Array.from({ length: n }, (_, i) => y0 + i);
}

/**
 * Projection start year from a plan object: plan.startYear, else the
 * current UTC year.
 */
export function planStartYear(plan) {
  if (isNum(plan?.startYear)) return Math.floor(plan.startYear);
  return new Date().getUTCFullYear();
}

/**
 * Year-by-year projection for a random-draw state (no points). Every year is a
 * fresh "random" application; nothing accumulates. Each entry carries the
 * historical odds of the planned first choice (if any) and the projected
 * chance of drawing at least once by that year (labelled as a projection).
 *
 * plan = { startYear?, hunts?: HuntYear[] (planned choices in order),
 *          skip?: { [year]: true } (years the hunter will not apply) }
 *
 * @param {object} adapter random-state adapter (uses drawOdds)
 * @returns {{year:number, action:"random", huntId?:string, odds:number|null, cumulativeOdds:number|null, confidence:string, note:string}[]}
 */
export function randomProjectYears(adapter, hunter, plan = {}, years = DEFAULT_PLAN_YEARS) {
  const first = Array.isArray(plan.hunts) && plan.hunts.length ? plan.hunts[0] : null;
  const d = first ? adapter.drawOdds(first, hunter) : insufficient('No hunt selected.');
  const out = [];
  let applied = 0;
  for (const year of yearRange(planStartYear(plan), years)) {
    if (plan.skip?.[year]) {
      out.push({ year, action: 'random', odds: null, cumulativeOdds: cumulativeOdds(d.odds, applied), confidence: d.confidence, note: 'Not applying this year (planned skip). No points are lost or gained — this state has no preference points.' });
      continue;
    }
    applied += 1;
    const entry = {
      year,
      action: 'random',
      odds: d.odds,
      cumulativeOdds: cumulativeOdds(d.odds, applied),
      confidence: d.confidence,
      note: first
        ? d.odds === null
          ? 'Random draw each year. Historical odds unavailable for this hunt.'
          : `Random draw each year at historical ${(d.odds * 100).toFixed(1)}% (${first.year ?? 'data'} rate). Cumulative figure is a projection assuming future years match.`
        : 'Random draw each year; no hunt selected yet. No preference points in this state.',
    };
    if (first) entry.huntId = huntIdOf(first);
    out.push(entry);
  }
  return out;
}

// ---------------------------------------------------------------------------
// App odds (the HuntPlan mobile apps' own draw-odds rules, ported in oregon.js / idaho.js)
// ---------------------------------------------------------------------------

/**
 * The apps' percent label. Ported unchanged from the app core: app/src/core/format.js `formatPercent`.
 */
export function appFormatPercent(value) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) return 'N/A';
  const n = Number(value);
  if (n >= 99.95) return '100%';
  if (n <= 0) return '0%';
  if (n < 0.1) return `${n.toFixed(2)}%`;
  if (n < 1) return `${n.toFixed(1)}%`;
  if (n < 25 && Math.abs(n - Math.round(n)) > 0.05) return `${n.toFixed(1)}%`;
  return `${Math.round(n)}%`;
}

/** The apps' residency word ('Resident' | 'Nonresident') for the website's ('resident' | 'nonresident'). */
export function appResidency(residency) {
  return String(residency || '').toLowerCase().includes('non') ? 'Nonresident' : 'Resident';
}

/**
 * 0..1 from an app odds label ("12%", "0.6%", "100%"). Every other label the apps print ("GEN", "N/A",
 * "NO APPS", "Unavailable", "Varies by unit") has no number → null.
 */
export function oddsFromLabel(label) {
  const m = /^(\d+(?:\.\d+)?)%$/.exec(String(label ?? '').trim());
  return m ? roundOdds(Math.min(100, Number(m[1])) / 100) : null;
}

/**
 * Fields of the app's hunt record that the apps' odds rules read and that are paid on the website. A record with
 * none of them is a public-only copy (GET /data/…, /api/hunt when locked): odds must not be worked out from it.
 */
export const APP_ODDS_KEYS = Object.freeze([
  'projected2027ByResidency', 'modeledDrawOddsByPoint', 'modeledRandomOddsPct', 'nonresidentRandomOddsPctApprox',
  'modeledMaxApplicantPoint', 'modelTargetPoints', 'targetPoints', 'targetPointsLabel', 'pointValueLabel', 'pointDrawRows',
  'firstChoiceApplicants2025', 'firstChoiceApplicants2026', 'firstChoiceApplicants', 'totalFirstChoiceApplicants',
  'residentFirstChoiceApplicants2026', 'nonResidentFirstChoiceApplicants2026', 'drawOddsPrintedPct2026', 'drawnPctWorkedOut2026',
  'noOddsReason', 'nonResidentGeneralDraw2026', 'secondChoiceApplicants2025', 'secondChoiceApplicants2026',
]);

/** True when a hunt carries the app's full hunt record (HuntYear.details with the paid odds fields). */
export function hasAppRecord(hunt) {
  const d = hunt?.details;
  return !!d && typeof d === 'object' && d.huntNumber !== undefined && APP_ODDS_KEYS.some((k) => k in d);
}

/**
 * Label from a precomputed app odds table (`hunt.appOdds`, written by the build: emitData() in build.mjs).
 * Shape: { maxPoints, Resident: [label at 0 pts, 1 pt, …], Nonresident: [...] }. Above the last row the app's
 * label no longer changes, so the last entry is used. Null when the table is missing.
 */
export function appOddsLabelFromTable(table, residency, points) {
  const rows = table && Array.isArray(table[appResidency(residency)]) ? table[appResidency(residency)] : null;
  if (!rows || !rows.length) return null;
  const p = Math.max(0, Math.floor(Number(points) || 0));
  return rows[Math.min(p, rows.length - 1)] ?? null;
}

/**
 * Engine odds result from an app result `{ label, detail }`. `confidence` is "historical" for a percent the app
 * reads from agency draw results, "estimate" for the app's own labelled estimates (detail starts with
 * "New hunt estimate"), "insufficient-data" when the label has no number.
 */
export function engineOddsFromApp(result, extra = {}) {
  const label = result?.label ?? 'N/A';
  const odds = oddsFromLabel(label);
  const detail = result?.detail ?? '';
  const estimate = /^New hunt estimate/.test(detail);
  return {
    odds,
    label,
    basis: detail,
    confidence: odds === null ? CONFIDENCE.INSUFFICIENT : estimate ? 'estimate' : CONFIDENCE.HISTORICAL,
    source: 'app',
    ...extra,
  };
}
