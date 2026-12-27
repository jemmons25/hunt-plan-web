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
];

export function applyWebsiteChanges(src) {
  let out = src;
  for (const [from, to] of CHANGES) {
    if (out.split(from).length !== 2) throw new Error(`rules.js changed: "${from.slice(0, 60)}" is not there once. Check engine/oregon.js "Website change".`);
    out = out.replace(from, () => to);
  }
  return out;
}
