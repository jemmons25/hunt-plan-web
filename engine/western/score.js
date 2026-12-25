// Copied from jemmons25/ORHUNTPLAN planner/score.js at 090d04fc35c1686bea7a85be5b3a9560bdf6624e by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Ranking by the hunter's preferences (a HuntPlan ranking, labelled as worked out), and the plain-words
// reasons, every one from a record. Built after Oregon's scoreAiHunt: chance, points fit, success, saved
// (target) hunts first, the strategy's own boost; without Oregon's land/terrain guesses or point creep.
import { computedLabel, money, RANK_LABEL } from './labels.js';
import { printedText } from './planner_shapes.js';
import { MONTH_LABELS, speciesMatches, toNumber } from './normalize.js';
import { drawThreshold, strategyFor } from './strategies.js';
import { refundWords } from './evaluate.js';

/** What is still to pay after drawing, in words (the tag may already be in the money paid to apply, as the agency charges it). */
function tagWords(cost) {
  if (!cost.if_drawn.total && cost.to_apply.items.some((x) => x.item === 'tag')) return 'the tag price is in that, nothing more is recorded if drawn';
  return `tag if drawn: ${cost.if_drawn.words}`;
}

export function trophyWords(ev) {
  const f = ev.features;
  if (!f) return null;
  const figs = f.trophy_figures || [];
  if (!figs.length) return null;
  const res = ev.residency === 'R' ? 'R' : 'NR';
  const parts = [];
  for (const x of figs.filter((y) => y.designation).slice(0, 4)) {
    const v = printedText(x.value_printed);
    if (!v) continue;
    parts.push(`${ev.agency}${x.name && x.name !== 'agency designation' ? `, ${x.name}${x.year ? ` (${x.year})` : ''}` : ''}: ${v}`);
  }
  const nums = figs.filter((y) => !y.designation && (y.value !== null || y.value_printed) && (!y.residency || y.residency === res || y.residency === 'combined'));
  const latest = Math.max(0, ...nums.map((y) => Number(String(y.year).slice(0, 4)) || 0));
  for (const x of nums.filter((y) => (Number(String(y.year).slice(0, 4)) || 0) === latest).slice(0, 3)) {
    const v = x.value !== null ? `${x.value}${/share|percent|%/i.test(`${x.name} ${x.meaning || ''}`) ? '%' : ''}` : printedText(x.value_printed);
    parts.push(`${x.name} ${v}${x.year ? ` (${x.year})` : ''}${x.computed ? ' [worked out by HuntPlan]' : ''}`);
  }
  return parts.length ? parts.join('; ') : null;
}

function featureSource(f) {
  const s = f && f.source;
  if (!s) return '';
  const one = Array.isArray(s) ? s[0] : s;
  return one && one.file ? ` (${one.file}${one.page ? `, p. ${one.page}` : ''})` : '';
}

/** Plain-words reasons, each from a record (odds, draws, hunt_features, costs). */
export function reasonsFor(ev, prefs = {}) {
  const r = [];
  if (ev.otc.otc === true) r.push(`Over the counter for ${ev.residency_words}s (${ev.otc.basis}).`);
  else if (ev.chance) {
    r.push(ev.chance.words);
    if (ev.chance.all_applicants_drew || ev.chance.not_a_draw_chance) { /* the counts are in the words; no percent is offered as a chance */ }
    else if (ev.chance.chance_source === 'computed') r.push(`That is ${ev.chance.drawn_pct_computed}%. ${ev.chance.computed_label}`);
    else if (ev.chance.chance_source === 'published') r.push(`${ev.agency} prints ${ev.chance.odds_pct_published}% at this level.`);
    if (ev.chance.combined_note) r.push(ev.chance.combined_note);
  }
  if (ev.years_until && ev.years_until.years !== null && ev.years_until.years !== undefined) {
    const y = ev.years_until;
    r.push(y.years === 0 ? `Your ${y.points_now} points are at or above the lowest level that drew in ${y.counted_from.year} (${y.counted_from.lowest_point_level_drawn}).`
      : `${y.years} more year${y.years === 1 ? '' : 's'} of points to reach the lowest level that drew in ${y.counted_from.year} (${y.counted_from.lowest_point_level_drawn}). ${y.not_a_forecast}`);
  }
  if (prefs.months && prefs.months.length && ev.season_months.length) {
    const hit = ev.season_months.filter((m) => prefs.months.includes(m));
    if (hit.length) r.push(`Season in your months: ${hit.map((m) => MONTH_LABELS[m - 1]).join(', ')} (${ev.season_text.slice(0, 3).join('; ')}).`);
  }
  const f = ev.features;
  if (f && toNumber(f.harvest_success_published) !== null) r.push(`Harvest success ${f.harvest_success_published}% (${ev.agency}${featureSource(f)}).`);
  if (f && toNumber(f.public_land_pct_published) !== null) r.push(`Public land ${f.public_land_pct_published}% (${ev.agency}${featureSource(f)}).`);
  else if (f && toNumber(f.public_land_pct_measured) !== null) r.push(`Public land ${f.public_land_pct_measured}% (measured from the land ownership map, ${f.public_land_measured_label || 'not an agency figure'}).`);
  if (f && f.wilderness) r.push(`Wilderness or roadless: ${f.wilderness}.`);
  const tw = trophyWords(ev);
  if (tw) r.push(`${ev.agency}: ${tw}.`);
  if (ev.cost.known) r.push(`To apply: ${ev.cost.to_apply.words}${refundWords(ev.cost) ? ` (${refundWords(ev.cost)})` : ''}; ${tagWords(ev.cost)}. ${ev.cost.computed_label}`);
  const next = ev.deadlines.find((d) => d.apply_close);
  if (next) r.push(`Deadline: ${next.apply_close} (${next.name || next.draw_id}${next.status === 'dates not out yet' ? `; ${next.season_year} dates not out yet` : ''}).`);
  else if (ev.deadlines[0] && ev.deadlines[0].status === 'dates not out yet' && ev.deadlines[0].last_published) r.push(`Deadline: ${ev.deadlines[0].season_year} dates not out yet; last published ${ev.deadlines[0].last_published.apply_close}.`);
  return r.filter(Boolean);
}

/** A HuntPlan ranking from the hunter's preferences and the strategy. Returns { score, parts, label }. */
export function scoreHunt(ev, prefs = {}, strategyKey = 'Balanced 5-Year', opts = {}) {
  const st = strategyFor(strategyKey);
  const w = st.weights;
  const threshold = drawThreshold(st.key, prefs.certainty);
  const parts = {};
  const chance = ev.otc.otc === true ? 100 : (ev.chance && ev.chance.chance_pct !== null && ev.chance.chance_pct !== undefined ? ev.chance.chance_pct : null);
  // A 100% because every applicant drew (1 of 1; California's C zones 5,965 of 5,965) says how many applied, not
  // the odds, so it is not a strong signal: it adds nothing to the ranking (the counts are shown in the reasons).
  const weak = !!(ev.otc.otc !== true && ev.chance && (ev.chance.signal === 'weak' || ev.chance.not_a_draw_chance));
  parts.chance = chance === null || weak ? 0 : (chance / 100) * 40 * w.chance;
  if (chance !== null && !weak && chance >= threshold) parts.certainty = 50;
  if (ev.otc.otc === true) parts.otc = 15 * w.otc;
  const style = prefs.style || 'balanced';
  const trophy = trophyWords(ev) ? 25 : 0;
  const level = ev.chance ? toNumber(ev.chance.lowest_point_level_drawn) : null;
  const demand = level === null ? 0 : Math.min(level, 15) * 2; // a higher level drawn = more points needed (agency figure)
  const success = ev.features ? toNumber(ev.features.harvest_success_published) : null;
  const trophyW = w.trophy * (style === 'trophy' ? 2 : style === 'opportunity' ? 0.3 : 1);
  const chanceW = style === 'opportunity' ? 1.5 : style === 'trophy' ? 0.6 : 1;
  parts.chance *= chanceW;
  parts.trophy = (trophy + demand) * trophyW;
  parts.success = success === null ? 0 : success * 0.3 * w.success * (style === 'opportunity' ? 1.5 : 1);
  if (prefs.species && prefs.species.length) parts.species = prefs.species.some((s) => speciesMatches(ev.species, s)) ? 30 : -40;
  if (prefs.months && prefs.months.length) parts.months = ev.season_months.some((m) => prefs.months.includes(m)) ? 15 : (ev.season_months.length ? -10 : 0);
  const years = ev.years_until ? ev.years_until.years : null;
  if (years === 0) parts.soon = 10 * w.soon;
  if (prefs.budget_per_year && ev.cost.known && ev.cost.to_apply.total > prefs.budget_per_year) parts.budget = -40;
  const travel = prefs.travel || {};
  if ((travel.states || []).length && !travel.states.includes(ev.state)) parts.travel = -30;
  if (ev.weapon.match === false) parts.weapon = -25;
  if (w.youth && ev.youth.youth_only && ev.youth.eligible) parts.youth = 20 * w.youth;
  if (opts.saved) parts.saved = 100;
  const score = Math.round(Object.values(parts).reduce((a, b) => a + b, 0) * 10) / 10;
  return { score, parts, threshold, label: RANK_LABEL, what: 'HuntPlan ranking from your preferences; not an agency figure.' };
}

export function weaponFlag(ev) {
  return ev.weapon.flag || null;
}

export function stepWords(ev) {
  return ev.key_steps.map((s) => `${s.step ? `Step ${s.step}: ` : ''}${s.what}${s.when ? ` (${s.when})` : ''}`);
}

export function costWords(ev) {
  if (!ev.cost.known) return ev.cost.reason;
  const c = ev.cost;
  const back = refundWords(c);
  const tagPaid = !c.if_drawn.total && c.to_apply.items.some((x) => x.item === 'tag');
  return `${money(c.to_apply.total)} to apply${back ? ` (${back})` : ''}${tagPaid ? ', tag included' : `, ${money(c.if_drawn.total)} tag if drawn`}`;
}


