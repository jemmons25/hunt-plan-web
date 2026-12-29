// "What can I draw with my points?" for the Hunt Finder (public/js/hunt-finder.js), Compare-free and DOM-free so the
// tests run it in node (tests/finder-fit.test.mjs). It follows OR HuntPlan's Find Hunts screen (the app repo's
// oregon/src/finder/filters.js and App.js finderData): the same four groups (No drawing, Good chance, Possible, Long
// shot), the same strategies (draw this year, 1-3 years away, 4 or more, good second choice) and the same sorts.
//
// Every figure is the agency's own line at the hunter's points in last year's drawing, for the hunter's residency.
// Where that line does not exist (nobody applied at that level, or the hunter holds more points than anyone who
// applied) no percent is made up: the hunt is placed by the level where at least half drew, and says so.

import { partyResult } from './people.js';
import { FEW_APPLICANTS, own, readPool, poolsFor, levelOf, notPublishedBy } from './finder-core.js';

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const ptsWord = (n) => `${n} point${Number(n) === 1 ? '' : 's'}`;

/** The app's groups, in the app's order (App.js renderFinder buckets; its cut-offs are 50% and 25%). */
export const FIT_GROUPS = [
  { key: 'general', label: 'No drawing' },
  { key: 'likely', label: 'Good chance', hint: '50% or better' },
  { key: 'possible', label: 'Possible', hint: '25% to 49%, or too few applied to tell' },
  { key: 'longshot', label: 'Long shot', hint: 'under 25%' },
  { key: 'ask', label: 'Points needed' },
  { key: 'party', label: 'Not for your party' },
  { key: 'unknown', label: 'No draw figures' },
];
export const LIKELY = 50;
export const POSSIBLE = 25;
export const groupOf = (pct) => (!isNum(pct) ? 'unknown' : pct >= LIKELY ? 'likely' : pct >= POSSIBLE ? 'possible' : 'longshot');

/** App.js SECOND_CHOICE_MIN_DRAW_CHANCE: a second choice this good or better counts as a good one. */
export const SECOND_CHOICE_MIN = 30;

export const POINT_KINDS = ['preference', 'bonus', 'bonus_squared', 'weighted', 'hybrid', 'loyalty'];

/* ---------------------------------------------------- residency, points -- */

/** 'resident' | 'nonresident' for a state. A home state settles it; without one, the Residency filter does. */
export function residencyIn(f, abbr) {
  if (f.home) return f.home === abbr ? 'resident' : 'nonresident';
  return f.res === 'nonresident' || f.res === 'closed-nr' ? 'nonresident' : 'resident';
}

/** The hunter's own part of a filter link ("&home=OR&pts=4&held=…"), for the compare page. */
export function whoQuery(f) {
  const q = new URLSearchParams();
  if (f.home) q.set('home', f.home);
  else if (f.res === 'nonresident' || f.res === 'closed-nr') q.set('res', 'nonresident');
  if (f.pts !== '' && f.pts !== null && f.pts !== undefined) q.set('pts', f.pts);
  for (const [k, n] of Object.entries(f.held || {})) if (n !== '' && n !== null) q.append('held', `${k}~${n}`);
  return String(q) ? `&${q}` : '';
}

/** The key a hunter's points are kept under: "<ST>~<system id>~<species>" (species '' = the whole system). */
export const pointsKey = (abbr, systemId, species = '') => `${abbr}~${systemId}~${species || ''}`;
export function parsePointsKey(key) {
  const m = /^([A-Z]{2})~([A-Za-z0-9_.:-]{1,80})~([a-z0-9 '()/-]{0,60})$/.exec(String(key || ''));
  return m ? { st: m[1], system: m[2], species: m[3] } : null;
}

/** The hunt's own point system for a residency: { key, id, species, ...system } or null (no points, or not stated). */
export function systemOf(F, residency) {
  const ref = F.points && F.points[residency === 'nonresident' ? 'NR' : 'R'];
  return ref || null;
}

/**
 * A hunt's tags for residents and for nonresidents, { R, NR }, null where the agency's list doesn't say. 138 Utah records
 * hold a split that doesn't add up to their own total (one line's split, not the hunt's): those say nothing here.
 */
export function sideTags(F) {
  const { total = null, R = null, NR = null } = F.tags || {};
  return isNum(R) && isNum(NR) && isNum(total) && R + NR !== total ? { R: null, NR: null } : { R, NR };
}

const partyKept = new WeakMap(); // f.party → the results already worked out for it
/** What partyResult() asks about a hunt drawn under `sys` (null = no points). */
export const askOf = (F, sys) => ({
  system: sys ? sys.of || sys.id : null, species: F.species || F.group, tags: F.tags ? F.tags.total ?? null : null,
  tagsR: sideTags(F).R, tagsNR: sideTags(F).NR, open: F.open,
  words: `${(sys && sys.species) || ''} ${F.species || ''} ${F.name || ''}`,
  refs: sys ? [[sys.id, sys.species || null], ...(sys.of ? [[sys.of, F.species], [sys.of, F.group], [sys.of, null]] : [[sys.id, F.species], [sys.id, null]])] : [],
});
/**
 * What the party's rules say about a hunt (people.js partyResult), or null when this state's rules are not on.
 * f.party = people-ui.js activeParty(): only there while the person shown is in a party with its rules on.
 */
export function partyFor(F, f, residency) {
  if (!f.party) return null;
  const sys = systemOf(F, residency);
  const in_ = f.party.states[sys ? sys.key.slice(0, 2) : f.party.bySlug[F.slug]];
  if (!in_) return null;
  if (!partyKept.has(f.party)) partyKept.set(f.party, new Map());
  const kept = partyKept.get(f.party);
  const { tags, tagsR, tagsNR } = askOf(F, sys);
  const key = `${in_.state.st}|${sys ? sys.key : ''}|${F.species}|${F.name}|${tags}|${tagsR}|${tagsNR}|${F.open.R}|${F.open.NR}`;
  if (!kept.has(key)) {
    kept.set(key, partyResult(in_.state, in_.members, askOf(F, sys), f.party.E));
  }
  return kept.get(key);
}
/** A fit as the party sees it: a drawing that doesn't take this party says so, and one whose rule can't be worked out says why. */
export function withParty(fit, F, f, residency) {
  const p = fit && fit.group !== 'general' && !closedTo(F, residency) ? partyFor(F, f, residency) : null;
  if (!p || p.ok) return fit;
  const none = { ...fit, pct: null, under: undefined, need: null, needKind: null, years: null, applicants: null, drawn: null, label: null, few: false };
  if (p.ok === false) return { ...none, group: 'party', words: p.reason };
  // A drawing without points reads the same for one hunter and a party, so its figure stays.
  return systemOf(F, residency) ? { ...none, group: p.missing ? 'ask' : 'unknown', words: p.reason } : fit;
}

/** The points a hunter holds for this hunt: the party's when its rules are on, else the ones set for its point system, else the ones set for every state. */
export function pointsFor(F, f, residency) {
  const party = systemOf(F, residency) ? partyFor(F, f, residency) : null;
  if (party) return party.ok ? party.points : null;
  const sys = systemOf(F, residency);
  const held = f.held || {};
  // One number may be kept for a whole system, one per animal, or (`of`) one per licence type or category. The last
  // reads the planner's number for the animal until the hunter sets its own.
  const st = sys ? sys.key.slice(0, 2) : '';
  const mine = sys ? held[sys.key] ?? held[pointsKey(st, sys.id)]
    ?? (sys.of ? held[pointsKey(st, sys.of, F.species)] ?? held[pointsKey(st, sys.of, F.group)] ?? held[pointsKey(st, sys.of)] : undefined) : undefined;
  const v = mine === undefined || mine === '' ? f.pts : mine;
  return v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);
}

/** Point systems the listed hunts use: [{ key, slug, label parts, count }], for the "points by state" boxes. */
export function systemsIn(rows, f, abbrOf) {
  const out = new Map();
  for (const F of rows) {
    const residency = residencyIn(f, abbrOf(F.slug));
    const sys = systemOf(F, residency);
    if (!sys || closedTo(F, residency)) continue;
    if (!out.has(sys.key)) out.set(sys.key, { ...sys, slug: F.slug, count: 0 });
    out.get(sys.key).count++;
  }
  return [...out.values()];
}

/** True when the agency files say this residency may not hunt it (null, "not stated", is not a no). */
export const closedTo = (F, residency) => F.open[residency === 'nonresident' ? 'NR' : 'R'] === false;

/* --------------------------------------------------- reading the table -- */

/**
 * The lowest point level at which at least half the applicants drew, and at least half of everyone at or above it
 * drew too. It has to rest on FEW_APPLICANTS applications or more, so one lucky applicant doesn't set it. Levels
 * nobody applied at are passed over. In a `preference` drawing the highest points go first, so the reading stops at
 * the first level where most did not draw: a lower level that did well came from its own random share of the tags
 * (Montana's 0-point pool). null when no level did.
 */
export function halfLevel(lv, preference = false) {
  const rows = (lv || []).map((r) => {
    const l = levelOf(r);
    // Wyoming's "< 11" line holds the part points between 10 and 11 (its "<= 10" line holds everyone below), so 11
    // whole points is the first level sure to be past it.
    const at = l ? ('exact' in l ? l.exact : l.max_exclusive ? l.max : Math.max(0, l.min)) : null;
    const [, , , , a, d, pub] = r;
    const pct = isNum(pub) ? pub : isNum(a) && a > 0 && isNum(d) ? (d / a) * 100 : null;
    return { at, a, d: isNum(d) ? d : isNum(a) && isNum(pub) ? (a * pub) / 100 : null, pct };
  }).filter((r) => isNum(r.at) && Number.isFinite(r.at) && r.a !== 0 && r.pct !== null).sort((x, y) => y.at - x.at);
  let a = 0;
  let d = 0;
  let level = null;
  for (const r of rows) {
    if (preference && r.pct < LIKELY && !(isNum(r.a) && r.a < FEW_APPLICANTS)) break;
    if (isNum(r.a) && r.d !== null) { a += r.a; d += r.d; }
    const above = a > 0 ? (d / a) * 100 : r.pct;
    if (r.pct >= LIKELY && above >= LIKELY && (a >= FEW_APPLICANTS || !isNum(r.a))) level = r.at;
  }
  return level;
}

/** How many applied and drew at one level, and how many drew in the whole table: { applied, drew, all }, or null. */
function levelCount(lv, need) {
  const rows = (lv || []).filter((r) => isNum(r[4]) && isNum(r[5]));
  const at = rows.filter((r) => { const l = levelOf(r); return l && ('exact' in l ? l.exact : l.max_exclusive ? l.max : Math.max(0, l.min)) === need; });
  return at.length ? { applied: at.reduce((n, r) => n + r[4], 0), drew: at.reduce((n, r) => n + r[5], 0), all: rows.reduce((n, r) => n + r[5], 0) } : null;
}

const isRandomPool = (p) => /random/i.test(String(p.n || p.p || ''));

/**
 * How a western hunt fits a hunter: { group, pct, need, years, words, label, applicants, drawn, points, second }.
 *   group   'general' | 'likely' | 'possible' | 'longshot' | 'ask' (points not entered) | 'unknown'
 *   pct     the agency's percent at this point level (or drawn ÷ applicants, with `label`), null when there is none
 *   need    the points level where at least half drew (halfLevel), or the lowest level drawn where that is all the
 *           agency prints (`needKind` says which)
 *   years   points still missing at last year's level ÷ points earned a year; 0 = already there; null = not known
 */
export function fitWestern(F, paid, state, residency, pts) {
  const agency = state.agency || 'the agency';
  const sys = systemOf(F, residency);
  const base = { group: 'unknown', pct: null, need: null, needKind: null, years: null, label: null, points: pts, random: false, second: null, words: notPublishedBy(agency) };
  const side = residency === 'nonresident' ? 'NR' : 'R';
  const say = (F.say && F.say[side]) || null;
  if (closedTo(F, residency)) return { ...base, words: say || (paid && (poolsFor(paid, residency).find((p) => p.why) || {}).why) || `Not open to ${residency}s.` };
  // Raffles, auctions, landowner vouchers, scored applications: last year's public drawing says nothing about them.
  if (F.how && F.how[side] === 'special') return { ...base, words: say || 'Not in the public drawing.' };
  if (F.how && F.how[side] === 'otc') {
    const why = paid && (poolsFor(paid, residency).find((p) => p.why) || {}).why;
    return { ...base, group: 'general', random: true, words: why || 'No drawing: this one is not drawn for.' };
  }
  if (F.drawOver) return noDrawing(F, residency) ? { ...base, group: 'general', random: !sys, words: 'No drawing: this one is not drawn for.' } : { ...base, words: 'The drawing for this season is over.' };
  if (!paid) return noDrawing(F, residency) ? { ...base, group: 'general', random: !sys, words: 'No drawing: this one is not drawn for.' } : base;
  const all = poolsFor(paid, residency);
  // Youth-only tables and the higher-priced "special" licences are their own drawings: never read as the main one.
  const main = all.filter((p) => !p.yo && !p.sp);
  const pools = main.length ? main : all;
  const second = pools.map((p) => p.c2).find((c) => Array.isArray(c) && isNum(c[0]) && c[0] > 0 && isNum(c[1])) || null;
  const secondPct = second ? Math.round((second[1] / second[0]) * 1000) / 10 : null;
  const by = pools.filter((p) => (p.lv || []).some((r) => levelOf(r)));
  const usesPoints = F.pointsKnown ? !!sys : state.hasPoints !== false;
  const out = { ...base, second: secondPct, random: !usesPoints };
  const figures = pools.some((p) => isNum(p.a) || isNum(p.pub)) || by.length > 0;

  // Washington prints last year's applications and permits only: a share of all applications, never of these points.
  if (!figures && paid.ov && !noDrawing(F, residency)) {
    const { y, a, t, avg } = paid.ov;
    const share = a > 0 ? Math.round((t / a) * 1000) / 10 : null;
    return { ...out, older: { year: y, hunt: null }, overall: share === null ? null : { pct: Math.min(100, share), applications: a, permits: t, year: y },
      words: `${own(agency)} pamphlet lists ${a.toLocaleString('en-US')} application${a === 1 ? '' : 's'} for ${t.toLocaleString('en-US')} permit${t === 1 ? '' : 's'} in ${y}${isNum(avg) ? `, with ${ptsWord(avg)} on average` : ''}. It doesn’t say who drew or at how many points. More points raise your chance.` };
  }

  if (!figures) {
    const why = (pools.find((p) => p.why) || {}).why;
    if (noDrawing(F, residency)) return { ...out, group: 'general', words: why || 'No drawing: this one is not drawn for.' };
    return { ...out, words: (pools.find((p) => p.why) || {}).why || notPublishedBy(agency) };
  }

  // Some agencies print applicants by points but never how many drew (California elk): the count is all there is.
  const drewKnown = (r) => isNum(r[5]) || isNum(r[6]);
  if (by.length && !by.some((p) => p.lv.some(drewKnown)) && !pools.some((p) => isNum(p.low) || isNum(p.pub) || isNum(p.d))) {
    const p = by[0];
    // Columns printed all zero beside a real total are not "0 applied" (three California pronghorn hunts).
    const real = p.lv.some((r) => r[4] > 0);
    const at = !real || pts === null ? null : p.lv.find((r) => (levelOf(r) || {}).exact === pts);
    const count = at && isNum(at[4]) ? `${at[4].toLocaleString('en-US')} applied at ${ptsWord(pts)} in ${p.y ?? 'the last drawing'}. ` : '';
    return { ...out, words: `${count}${p.why || notPublishedBy(agency)}` };
  }

  const table = usesPoints ? by[0] || null : null;
  const low = usesPoints ? pools.find((p) => isNum(p.low)) || null : null;
  if (usesPoints && (table || (low && sys && sys.kind === 'preference')) && pts === null) {
    return { ...out, group: 'ask', words: `${agency} draws this by points. Enter your points to see your level.` };
  }

  // The best line at these points among the drawings this hunter is in (Wyoming nonresidents: the preference point
  // drawing, then the random one).
  const reads = pools.filter((p) => !usesPoints || !by.length || by.includes(p) || isRandomPool(p))
    .map((p) => ({ p, c: readPool(p, pts, agency, { usesPoints }) }))
    .filter(({ p, c }) => isNum(c.pct) && !(usesPoints && by.includes(p) && c.status !== 'by_point_level'));
  reads.sort((x, y) => y.c.pct - x.c.pct);
  const best = reads[0] || null;

  if (table) {
    const need = halfLevel(table.lv, !!sys && sys.kind === 'preference');
    if (need !== null) Object.assign(out, { need, needKind: 'half', years: yearsTo(need, pts, sys), level: levelCount(table.lv, need) });
  }
  // A preference drawing with no percent by level (California prints only the lowest level drawn).
  const rankOnly = usesPoints && sys && sys.kind === 'preference' && low && (!table || (out.need === null && !best));
  if (rankOnly) {
    Object.assign(out, { need: low.low, needKind: 'lowest', years: yearsTo(low.low, pts, sys) });
    const year = low.y ?? '';
    // Everyone who applied drew: the lowest level that drew is not a bar, just the lowest level that applied.
    if (isNum(low.a) && low.a > 0 && low.a < FEW_APPLICANTS && pts >= low.low) return { ...out, group: 'possible', few: true, words: `Only ${low.a} applied in ${own(agency)} ${year} drawing, and ${ptsWord(low.low)} was the lowest level drawn. Too few to call it a good chance.` };
    if (isNum(low.a) && low.a > 0 && low.d >= low.a && pts >= low.low) return { ...out, group: 'likely', pct: 100, words: `Every first-choice applicant drew in ${own(agency)} ${year} drawing (${low.d.toLocaleString('en-US')} of ${low.a.toLocaleString('en-US')}).` };
    if (pts > low.low && upperFailed(table, pts)) return { ...out, group: 'possible', words: `${own(agency)} ${year} point drawing went down to ${ptsWord(low.low)}, but not everyone with more points drew.` };
    if (pts > low.low) return { ...out, group: 'likely', words: `${own(agency)} ${year} point drawing went down to ${ptsWord(low.low)}. You hold more than that.` };
    if (pts === low.low) return { ...out, group: 'possible', words: `${ptsWord(low.low)} was the lowest level drawn in ${own(agency)} ${year} point drawing. Some applicants at that level drew.` };
    return { ...out, group: 'longshot', words: `The lowest level drawn in ${own(agency)} ${year} point drawing was ${ptsWord(low.low)}. Below it only random tags, if any, are left.` };
  }

  if (best) {
    const { c, p } = best;
    // A handful of applicants is a weak signal: "Good chance" needs FEW_APPLICANTS of them, here or at the levels above.
    const few = isNum(c.applicants) && c.applicants > 0 && c.applicants < FEW_APPLICANTS && c.pct >= LIKELY && !(usesPoints && by.includes(p) && out.need !== null && pts >= out.need);
    const pool = p.n && pools.length > 1 ? ` (${p.n})` : p.r === 'combined' ? ' (residents and nonresidents together)' : '';
    const zero = pools.find((x) => /\b0 permits authorized/i.test(x.why || ''));
    const random = c.pct === 0 && /preference/i.test(p.n || '') && !pools.some((x) => x !== p && isRandomPool(x) && (isNum(x.d) || isNum(x.pub))) ? ` This is the preference point drawing. ${agency} publishes no result for the random share here.` : '';
    const name = `${pool}${zero ? ` ${zero.why}` : ''}${random}`;
    // The other way round: one or two who missed at a level above the one where most drew are no sign of a long shot.
    const odd = usesPoints && by.includes(p) && isNum(c.applicants) && c.applicants < FEW_APPLICANTS && c.pct < POSSIBLE && out.need !== null && pts >= out.need;
    const old = p.old ? ` This is the ${p.y} result of hunt ${p.old}, which matches this one: same unit, weapon, bag limit and days of the season. ${agency} gave its hunts new numbers, and this year’s draw isn’t held yet.` : '';
    return { ...out, ...(p.old ? { older: { year: p.y, hunt: p.old } } : {}), group: few || odd ? 'possible' : groupOf(c.pct), pct: c.pct, label: c.label, applicants: c.applicants ?? null, drawn: c.drawn ?? null, few, words: `${c.words}${name}${odd ? ` At ${ptsWord(out.need)} and up, at least half drew.` : ''}${old}` };
  }
  if (table && out.need !== null && pts >= out.need) {
    return { ...out, group: 'likely', words: `${own(agency)} ${table.y ?? ''} table has no applicants at ${ptsWord(pts)}. At ${ptsWord(out.need)} and up, at least half drew.` };
  }
  if (table) return { ...out, words: `${own(agency)} ${table.y ?? ''} table has no applicants at ${ptsWord(pts)}${out.need !== null ? `. At ${ptsWord(out.need)} and up, at least half drew` : ''}.` };
  // "<1" as printed (Alaska): a long shot, with no made-up number.
  const under = pools.find((p) => p.lt);
  if (under) return { ...out, group: 'longshot', under: 1, words: `${agency} prints “<1”: fewer than 1 in 100 applications drew in ${under.y ?? 'the last drawing'}${isNum(under.a) ? ` (${under.a.toLocaleString('en-US')} applications)` : ''}.` };
  const c = readPool(pools[0], pts, agency, { usesPoints });
  return { ...out, words: `${c.words}${c.status === 'drawn_not_published' ? ` ${agency} does not publish how many drew.` : ''}` };
}

/** True when fewer than half of the applicants at or above these points drew. */
function upperFailed(table, pts) {
  let a = 0;
  let d = 0;
  for (const r of (table && table.lv) || []) {
    const l = levelOf(r);
    if (l && ('exact' in l ? l.exact : l.min) >= pts && isNum(r[4]) && isNum(r[5])) { a += r[4]; d += r[5]; }
  }
  return a > 0 && d / a < LIKELY / 100;
}

/** Whole years of points still needed (the system's points a year; 1 where the agency's file doesn't say more). */
export function yearsTo(need, pts, sys) {
  if (!isNum(need) || !isNum(pts)) return null;
  if (sys && isNum(sys.cap) && need > sys.cap) return null;
  return Math.max(0, Math.ceil((need - pts) / ((sys && sys.perYear) || 1)));
}

/** True when this residency gets the tag without a drawing (general season, over the counter, registration). */
export function noDrawing(F, residency) {
  const how = F.how && F.how[residency === 'nonresident' ? 'NR' : 'R'];
  if (how === 'draw' || how === 'special') return false;
  if (how === 'otc') return true;
  return F.kind === 'general' || F.kind === 'registration';
}

/**
 * How an Oregon or Idaho hunt fits, from the app's own odds label (`odds` = hunt-data.js appOddsFor), exactly as the
 * app's finderData does it: the label's percent sets the group; years come from the hunt's 2026 target points.
 */
export function fitApp(F, odds, state, residency, pts) {
  const h = F.raw || {};
  const agency = state.agency || 'the agency';
  const sys = systemOf(F, residency);
  const side = residency === 'nonresident' ? 'Nonresident' : 'Resident';
  const random = state.hasPoints === false || !sys;
  const pct = odds && isNum(odds.odds) ? Math.round(odds.odds * 1000) / 10 : null;
  const second = [h.appOdds && h.appOdds.secondChoicePct, h.secondChoicePct].find(isNum) ?? null;
  const out = { group: 'unknown', pct: null, need: null, needKind: null, years: null, label: null, points: pts, random, second, words: notPublishedBy(agency) };
  const label = (odds && odds.label) || '';
  if (closedTo(F, residency)) return { ...out, words: residency === 'nonresident' && h.nrNote ? `${agency}: ${h.nrNote}.` : `Not open to ${residency}s.` };
  // Idaho draws nonresident general deer and elk tags: the app then prints a percent, "Varies by unit" or "NO APPS".
  if (F.kind === 'general' && pct === null && (!label || label === 'GEN')) return { ...out, group: 'general', words: 'General season: no drawing.' };
  if (!random && pts === null) return { ...out, group: 'ask', words: 'Enter your points to see your level.' };
  // The app's target points, from this residency's own table (a nonresident is never given the resident target).
  const targets = (h.appOdds && h.appOdds.target) || null;
  const ownTarget = targets ? targets[side] : null;
  const target = isNum(ownTarget) ? ownTarget : residency === 'nonresident' ? null : h.targetPoints;
  // The nonresident target is worked out from very few applicants: it counts only when a level at or above it drew.
  const drew = residency === 'resident' || !isNum(target) || ((h.appOdds && h.appOdds[side]) || []).some((x, i) => i >= Math.floor(target) && parseFloat(x) >= LIKELY);
  const need = !random && isNum(target) && drew ? Math.ceil(target) : null;
  const years = need === null ? null : Math.max(0, need - Math.floor(pts || 0));
  const at = random ? '' : ` at ${ptsWord(pts)}`;
  const applied = h.applicants ? h.applicants[residency] : null;
  const thin = isNum(applied) && applied > 0 && applied < FEW_APPLICANTS;
  // Nobody applied at this level, but it is at or above the target: placed there, with no percent made up.
  if (pct === null && need !== null && pts >= need && (label === 'NO APPS' || label === 'Unavailable' || label === 'N/A')) {
    return { ...out, group: thin ? 'possible' : 'likely', few: thin, need, needKind: 'target', years: 0, words: `No ${residency} applied${at} in ${own(agency)} last drawing. The target is ${ptsWord(need)}, and you hold that.${thin ? ` Only ${applied} applied in all, so this is a weak signal.` : ''}` };
  }
  const few = thin && pct >= LIKELY;
  return { ...out, group: few ? 'possible' : groupOf(pct), few, applicants: isNum(applied) ? applied : null, pct, need, needKind: need === null ? null : 'target', years, words: `${appWords(label, agency, at, h.oddsNote)}${few ? ` Only ${applied} applied, so this is a weak signal.` : ''}` };
}

function appWords(label, agency, at, note) {
  if (note && (!label || ['N/A', 'NO APPS', 'Unavailable'].includes(label))) return `${agency}: ${note}`;
  if (!label || label === 'N/A' || label === 'GEN' || (label === 'Unavailable' && !at)) return notPublishedBy(agency);
  if (label === 'NO APPS' || label === 'Unavailable') return `No first-choice applicants listed${at} in ${own(agency)} last drawing.`;
  if (label === 'Varies by unit') return 'Drawn by unit: the chance is different in each one. Open the hunt to see them.';
  // Oregon's app works out a chance for every point level; Idaho's figures are the drawing's own result.
  return at ? `HuntPlan app estimate${at}, worked out from ${own(agency)} draw results: ${label}.` : `From ${own(agency)} draw results: ${label}.`;
}

/* ----------------------------------------------------------- strategies -- */

/** The app's STRATEGY_FILTERS (its words). */
export const STRATEGIES = {
  now: 'Draw this year',
  soon: '1-3 years away',
  long: 'Long-term (4+ years)',
  second: 'Good 2nd choice',
};

/** The app's matchesStrategy over a fit: true, false, or { skip: reason } when the data can't say. */
export function matchesStrategy(strategy, fit) {
  if (!strategy) return true;
  if (strategy === 'second') return fit.second === null ? { skip: 'No second-choice results for this hunt' } : fit.second >= SECOND_CHOICE_MIN;
  if (fit.group === 'general') return strategy === 'now';
  if (fit.group === 'party') return false;
  if (fit.group === 'ask') return { pending: 'Enter your points to see your level.' };
  if (strategy === 'now') return fit.group === 'unknown' ? { skip: 'No draw figure at your points' } : fit.group === 'likely';
  if (fit.random) return { skip: 'Drawn at random: points do not bring this tag closer' };
  if (fit.group === 'likely') return false;
  if (fit.years === null) return { skip: 'No point level where at least half drew in the figures loaded' };
  const years = Math.max(1, fit.years); // at last year's level but not a good chance: next year at the earliest
  return strategy === 'soon' ? years <= 3 : years >= 4;
}

/** The app's "Best use of my points": hunts you can draw now, the ones that take the most points first. */
export const pointsValue = (fit) => (fit && fit.group === 'likely' && isNum(fit.need) ? fit.need : null);

/** One short line for a card: "3 more points at last year's level". '' when there is nothing to add. */
export function needWords(fit) {
  if (!fit || fit.need === null || fit.random) return '';
  const what = fit.needKind === 'lowest' ? `Lowest level drawn last year: ${ptsWord(fit.need)}` : fit.needKind === 'target' ? `Target: ${ptsWord(fit.need)}` : `Half or more drew at ${ptsWord(fit.need)} and up`;
  if (!isNum(fit.points) || fit.points >= fit.need) return what;
  const more = Math.round((fit.need - fit.points) * 1000) / 1000;
  return `${what}, ${more} more than you hold`;
}

/* ----------------------------------------------- what you can take home -- */

export const BAG_OPTIONS = { male: 'Buck, bull or ram (or either sex)', female: 'Antlerless, cow, doe or ewe', either: 'Either sex' };
/** The app's rule: an either-sex tag also takes a bull; "antlerless" means antlerless only. */
export const bagMatches = (bag, want) => (want === 'male' ? bag === 'male' || bag === 'either' : bag === want);

/**
 * Other drawn hunts for the same animal, sharing a unit and a season day (the app's "overlapping hunts"). `counts(F)`
 * says which hunts can crowd another one: by default every drawn hunt.
 */
export function overlapCounter(all, counts = isDrawn) {
  const by = new Map();
  for (const F of all) {
    if (!F.ranges.length || !counts(F)) continue;
    for (const u of F.units) {
      const k = `${F.slug}|${F.group}|${u}`;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(F);
    }
  }
  const memo = new Map();
  return (F) => {
    if (!F.ranges.length || !F.units.length) return null;
    if (memo.has(F.key)) return memo.get(F.key);
    const seen = new Set();
    for (const u of F.units) {
      for (const G of by.get(`${F.slug}|${F.group}|${u}`) || []) {
        if (G.key !== F.key && !seen.has(G.key) && rangesMeet(F.ranges, G.ranges)) seen.add(G.key);
      }
    }
    memo.set(F.key, seen.size);
    return seen.size;
  };
}
const isDrawn = (F) => (F.how && (F.how.R || F.how.NR) ? F.how.R === 'draw' || F.how.NR === 'draw' : F.kind !== 'general');
export const rangesMeet = (a, b) => a.some((x) => b.some((y) => x.start <= y.end && y.start <= x.end));
