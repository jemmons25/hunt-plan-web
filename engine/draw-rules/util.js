// Small helpers shared by the state draw-rule modules. No state's rule lives here: each engine/draw-rules/<slug>.js
// does its own averaging, rounding and splitting, from its own agency's words.

export const isPoints = (n) => Number.isInteger(n) && n >= 0;
export const isTags = (n) => Number.isInteger(n) && n >= 1;

/** Members in, clean members out. A member is { points, residency: 'R' | 'NR' } or a plain number of points. */
export function membersOf(list) {
  const out = (Array.isArray(list) ? list : [list]).map((m) => (m && typeof m === 'object' ? { points: m.points, residency: m.residency === 'NR' ? 'NR' : 'R' } : { points: m, residency: 'R' }));
  if (!out.length) throw new RangeError('Add at least one hunter');
  if (!out.every((m) => isPoints(m.points))) throw new RangeError('Points must be whole numbers, 0 or more');
  return out;
}
export const sumOf = (members) => members.reduce((a, m) => a + m.points, 0);
export const isMixed = (members) => new Set(members.map((m) => m.residency)).size > 1;
export const countOf = (members, residency) => members.filter((m) => m.residency === residency).length;

export const no = (reason, quote) => ({ ok: false, reason, quote: quote || null });
export const yes = (note) => ({ ok: true, note: note || null });

/** Up to four decimals, no trailing zeros, thousands separated: for showing the working. */
export const show = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 4 });
export const plural = (n, one, many = `${one}s`) => `${show(n)} ${n === 1 ? one : many}`;
/** "(4 + 7 + 2) ÷ 3 = 4.3333" */
export const averageWords = (members) => (members.length === 1 ? `${members[0].points}` : `(${members.map((m) => m.points).join(' + ')}) ÷ ${members.length} = ${show(sumOf(members) / members.length)}`);

/** Whole tags in a share, or null when the share is not a whole number and the agency prints no rounding rule. */
export const wholeOrNull = (exact) => (Number.isInteger(exact) ? exact : null);
/** pct (a whole number) of tags without floating-point error in the whole-number test. */
export const pctOf = (tags, pct) => (tags * pct) / 100;
