// Agency figures that replace wrong or missing ones in the app data (data/agency-updates/<state>.json).
//
// The app repository stays the source of truth and is never edited from here. When the agency's own report shows
// that a figure in the app data is wrong, the report's lines are kept in data/agency-updates/<state>.json, each with
// its source record and the line as printed, and are laid over the app's hunts as they are loaded (src/data.mjs
// loadHunts). Remove a hunt from the file once the app data carries the right figure.
//
// The file's `year` is the drawing its figures come from. The results stay right when the app moves to the next
// year's regulations: they are then laid over the same hunts as last year's results, with their own year, and never
// touch the new year's tags. A hunt that is new, gone or has another area takes nothing; each of those is listed in
// `notCarried` with the reason, and tests/agency-updates.test.mjs fails when a figure is dropped without one.
//
//   { state, year, retrievedAt, notCarried?: { <code>: reason }, sources: [source records], hunts: { <code>: {
//       harvest?: [{ unit, name, hunters?, tags?, days?, harvest, pct, bucks?, does?, male?, female?, line }],
//       draw?: { tags, ra, rd, na, nd, ta, td, levels: [[points, apps, R apps, R drawn, NR apps, NR drawn]], line } } } }
//   ra / rd = resident first-choice applicants / drawn; na / nd = nonresident; ta / td = all.
//
// ODFW's Preference Point Draw Report prints, for each point level, only the tags drawn BY POINTS. The rest of a
// hunt's tags go out at random and are printed only as the hunt's total. So a level's own "drawn" is known only when
// everyone in it drew by points. For the other levels the odds are worked out: the share of the hunters not drawn by
// points who still drew (hunt total less the point draws, over applicants less the point draws).

import { startsOver, withPastDraw } from './past-draw.mjs';

const r2 = (n) => Math.round(n * 100) / 100;
const sum = (list, k) => list.reduce((s, x) => s + (x[k] || 0), 0);

export const WORKED_OUT = 'ODFW prints tags drawn by points at each level, and the tags drawn at random only as a total for the hunt. '
  + 'Levels without a “Drew” number are worked out by HuntPlan from those totals.';

/** The app's 5-point range for a percent (its projectionDefinition), as { lowPct, highPct, label }. */
export function rangeFor(pct) {
  const low = Math.min(95, Math.floor(pct / 5) * 5);
  return { lowPct: low, highPct: low + 5, label: `${low}–${low + 5}%` };
}

/** Odds at each point level for one group: rows = [[points, applicants, drawn by points]], with the group's totals. */
export function levelOdds(rows, applicants, drawn) {
  const byPoints = rows.reduce((s, r) => s + r[2], 0);
  const left = applicants - byPoints;
  const share = left > 0 ? Math.min(1, Math.max(0, (drawn - byPoints) / left)) : 0;
  return rows.filter((r) => r[1] > 0).map(([points, n, p]) => {
    const all = p >= n || share === 1;
    const pct = all ? 100 : r2(((p + (n - p) * share) / n) * 100);
    return { points, applicants: n, drawn: all ? n : null, drawnByPoints: p, oddsPct: pct, projected2027Range: rangeFor(pct) };
  });
}

function drawRecord(old, residency, rows) {
  const { dataUnavailable, ...base } = old;
  const target = rows.find((r) => r.oddsPct >= 90) || null;
  const fifty = [...rows].reverse().find((r) => (!target || r.points < target.points) && r.oddsPct >= 50) || null;
  const level = (r) => r && { points: r.points, actual2026OddsPct: r.oddsPct, range2027: r.projected2027Range };
  return {
    ...base,
    residency,
    pointBased: true,
    targetPointLevel: level(target),
    fiftyPercentPointLevel: level(fifty),
    projected2027DrawOdds: [target, fifty].filter(Boolean).map((r) => ({ year: 2027, points: r.points, range: r.projected2027Range, source2026ActualOddsPct: r.oddsPct })),
    oddsByPoint2026: rows,
    ...(rows.length ? { workedOut: WORKED_OUT } : { dataUnavailable: true }),
  };
}

function withDraw(hunt, u, sourceId, year) {
  const d = hunt.details;
  const old = d.projected2027ByResidency || {};
  const pick = (a, b) => u.levels.map((l) => [l[0], b === null ? l[2] + l[4] : l[a], b === null ? l[3] + l[5] : l[b]]);
  const R = drawRecord(old.Resident || old.All || {}, 'Resident', levelOdds(pick(2, 3), u.ra, u.rd));
  const NR = drawRecord(old.Nonresident || old.All || {}, 'Nonresident', levelOdds(pick(4, 5), u.na, u.nd));
  const All = drawRecord(old.All || {}, 'All', levelOdds(pick(0, null), u.ta, u.td));
  const target = R.targetPointLevel ? R.targetPointLevel.points : null;
  const label = target === null ? 'N/A' : String(target);
  // The app's own copies of the point table hold an earlier print of the report, with the random draws left out.
  const { pointDrawRows, drawOddsFiles, countsFrom, ...rest } = d;
  return {
    ...hunt,
    ...(hunt.year === year ? { tags: u.tags } : { drawYear: year }),
    applicants: { resident: u.ra, nonresident: u.na, total: u.ta },
    successful: { resident: u.rd, nonresident: u.nd, total: u.td },
    sourceIds: [...hunt.sourceIds, sourceId],
    details: {
      ...rest,
      [`tagsAuthorized${year}`]: u.tags,
      [`firstChoiceApplicants${year}`]: u.ta,
      targetPoints: target, targetPointsLabel: label, pointValueLabel: label, modelTargetPoints: target, modelTargetPointsLabel: label,
      targetPointMethod: `Lowest point level with about 90% or better odds in ${year}. ${WORKED_OUT}`,
      drawNotes: `From ODFW’s ${year} Preference Point Draw Report. ${WORKED_OUT} Projected 2027 odds are estimates, not guarantees.`,
      projected2027ByResidency: { ...old, Resident: R, Nonresident: NR, All },
    },
  };
}

function withHarvest(hunt, rows, source) {
  const d = hunt.details;
  const surveyed = rows.every((r) => Number.isFinite(r.hunters)); // a survey's hunters; sheep and goat print tags
  const base = sum(rows, surveyed ? 'hunters' : 'tags');
  const taken = sum(rows, 'harvest');
  // One line, or only one with anyone on it: the percent as printed. Several units: one figure for the whole hunt, from
  // the lines' own counts.
  const used = rows.filter((r) => (surveyed ? r.hunters : r.tags) || r.harvest);
  const pct = !base ? null : used.length === 1 ? used[0].pct : Math.round((taken / base) * 100);
  const over = pct !== null && pct > 100;
  const value = pct === null || over ? null : r2(pct / 100);
  const notes = [
    used.length > 1 ? `ODFW prints this hunt on ${rows.length} unit lines. The rate is worked out from them: ${taken} taken by ${base} hunters.` : '',
    !base ? 'ODFW’s report shows no hunters for this hunt in ${source.year}, so there is no rate.' : '',
    over ? 'ODFW prints more animals than tags for this hunt, so its percent is not used in searches.' : '',
    surveyed ? 'Hunter numbers are ODFW’s estimates from its mandatory harvest survey.' : 'ODFW prints the share of tags that took an animal.',
  ].filter(Boolean).join(' ');
  const label = pct === null ? 'N/A' : `${pct}%`;
  const males = rows.some((r) => 'bucks' in r) ? sum(rows, 'bucks') : rows.some((r) => 'male' in r) ? sum(rows, 'male') : null;
  return {
    ...hunt,
    harvestSuccess: value,
    harvestYear: source.year,
    sourceIds: [...hunt.sourceIds.filter((id) => id !== 'oregon-app-harvest'), source.id],
    details: {
      ...d,
      successRate: value === null ? 'N/A' : value,
      successRateLabel: label,
      successRateSource: `ODFW, ${source.title}`,
      successRateNotes: notes,
      successRateRows: rows.map((r) => ({
        year: source.year, huntCode: hunt.huntCode, area: r.unit || r.name, hunters: r.hunters ?? null, ...(r.hunters == null && r.tags != null ? { tags: r.tags } : {}), harvest: r.harvest, hunterDays: r.days ?? null, successRateLabel: `${r.pct}%`,
      })),
      ...(typeof d.description === 'string' ? { description: d.description.replace(/^Success Rate: .*$/m, `Success Rate: ${label}`) } : {}),
      agencyHarvest: surveyed && base ? { hunters: base, taken, days: sum(rows, 'days'), males } : { taken },
    },
  };
}

/** Can this file's figures be this hunt's? The same year, or last year's results of a hunt that didn't change. */
export const updateApplies = (h, updates) => !!h && !!h.details && (h.year === updates.year || (h.year === updates.year + 1 && !startsOver(h)));

/** Codes in the file that no hunt takes: { code, reason } (reason null when the file doesn't say why). */
export function unappliedUpdates(hunts, updates) {
  const byCode = new Map(hunts.map((h) => [h.huntCode, h]));
  return Object.keys((updates && updates.hunts) || {}).filter((c) => !updateApplies(byCode.get(c), updates))
    .map((code) => ({ code, reason: (updates.notCarried || {})[code] || null }));
}

/** The app's hunts with the last drawing's counts and the agency's figures laid over them. `updates` is one data/agency-updates file, or null. */
export function applyAgencyUpdates(hunts, updates) {
  const source = (re) => updates.sources.find((s) => re.test(s.id));
  const HARVEST = { Pronghorn: /pronghorn/, 'Spring Bear': /black-bear/, 'Bighorn Sheep': /bighorn/, 'Rocky Mountain Goat': /goat/ };
  return hunts.map((h) => {
    let out = withPastDraw(h);
    const u = updates && updates.hunts[h.huntCode];
    if (!u || !updateApplies(h, updates)) return out;
    if (u.draw) out = withDraw(out, u.draw, source(/draw$/).id, updates.year);
    if (u.harvest) out = withHarvest(out, u.harvest, source(HARVEST[h.species]));
    return out;
  });
}
