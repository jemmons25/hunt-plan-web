// The few lines of the app's states/or/src/pack/rules.js that the website changes on purpose (engine/oregon.js, "Website
// change"). The parity tests apply the same changes to the app's source, so every other line must still match exactly.
const CHANGES = [
  // Each point level keeps its own published result; the app raises it to the best lower level's.
  ['runningOdds = Math.max(runningOdds, row.oddsPct);\n      return { ...row, oddsPct: runningOdds };\n    });', 'runningOdds = row.oddsPct;\n      return { ...row, oddsPct: runningOdds };\n    });'],
  // A 2025 model row is not called a 2026 row.
  ["${p === 1 ? '' : 's'} from the loaded 2026 point row. Use", "${p === 1 ? '' : 's'} ${exact.source ? 'from the loaded 2026 point row' : 'worked out from 2025 applicants and 2026 tags'}. Use"],
  // Tags outnumbered applicants, but ODFW's 2026 results show applicants who did not draw.
  ['if (!hunt || hunt.isGeneral) return false;\n  const tags = tagsAuthorizedForHunt(hunt);', 'if (!hunt || hunt.isGeneral || hunt.notAllDrew2026) return false;\n  const tags = tagsAuthorizedForHunt(hunt);'],
  // Mentored points: one a year from 9 through 15 is seven, and ODFW lets a hunter redeem them after turning 18.
  ['return Math.min(6, entered + futureEarned);', 'return Math.min(7, entered + futureEarned);'],
  ['isMentorPointSeries(hunt) && (age === null || age <= 17);', 'isMentorPointSeries(hunt) && (age === null || age >= 9);'],
  // First Time Youth tag: ODFW's printed minimums (27_BG_regs.pdf page 22), 201 tags for buck deer and antlerless-only elk.
  ['Number.isFinite(tags) && tags > 50;', "Number.isFinite(tags) && tags >= (series.startsWith('100') ? 201 : 51);"],
  ["(bag.includes('antlerless') || bag.includes('cow'));", '/^one (antlerless|cow)/.test(bag);'],
  // Pronghorn and antlerless deer levels count residents and nonresidents together (withPublished2026).
  ['${formatPercent(pct)} resident odds at', "${formatPercent(pct)} ${hunt.levelsOfAllApplicants ? 'odds for all applicants together' : 'resident odds'} at"],
  // No second-choice count published: no figure, instead of a flat 75%.
  ["Math.round(((tags - first) / second) * 100)));\n  }\n  return 75;", "Math.round(((tags - first) / second) * 100)));\n  }\n  return null;"],
  // An empty draw level is not level 0.
  ['const direct = Number(hunt?.currentDrawLevel);', 'const direct = Number(hunt?.currentDrawLevel ?? NaN);'],
  ['const modeled = Number(hunt?.modelTargetPoints);', 'const modeled = Number(hunt?.modelTargetPoints ?? NaN);'],
  ['const target = Number(hunt?.targetPoints);', 'const target = Number(hunt?.targetPoints ?? NaN);'],
  // Large pools: (1 - p)^n is too small for a number and gave 0%. The terms are added up as logarithms.
  ['  let term = Math.pow(1 - p, n);\n  let sum = term;\n  for (let i = 1; i <= maxK; i += 1) {\n    term *= ((n - i + 1) / i) * (p / (1 - p));\n    sum += term;\n    if (!Number.isFinite(sum)) return null;\n  }', '  let logTerm = n * Math.log(1 - p);\n  let sum = Math.exp(logTerm);\n  for (let i = 1; i <= maxK; i += 1) {\n    logTerm += Math.log((n - i + 1) / i) + Math.log(p / (1 - p));\n    sum += Math.exp(logTerm);\n  }'],
];

export function applyWebsiteChanges(src) {
  let out = src;
  for (const [from, to] of CHANGES) {
    if (out.split(from).length !== 2) throw new Error(`rules.js changed: "${from.slice(0, 60)}" is not there once. Check engine/oregon.js "Website change".`);
    out = out.replace(from, () => to);
  }
  return out;
}
