// A year of applications added up, with no DOM (tests/budget.test.mjs). The prices and the "one license a year" rule are
// costs.js annualBudget; this file decides what goes in: which hunts, for which hunter, and that hunts listed as
// choices on one application are paid for once. A price the agency doesn't print is listed as missing, never as zero.
import { annualBudget, costForHunt, dollars, huntCost } from './costs.js';
import { costPart, costParts, refOf } from './compare-core.js';
import { speciesGroup } from './finder-core.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const cents = (n) => Math.round(n * 100) / 100;
const sum = (list) => cents(list.reduce((n, l) => n + l.amount, 0));

export const BUDGET_KEY = 'hp.budget';
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** The page's own settings, whatever is stored: { limit, out, who, own, apart, points }. */
export function readSettings(text) {
  let v = null;
  try { v = JSON.parse(text || 'null'); } catch { /* unreadable: start clean */ }
  const o = isObj(v) ? v : {};
  return {
    limit: isNum(o.limit) && o.limit >= 0 ? o.limit : null,
    out: isObj(o.out) ? o.out : {}, who: isObj(o.who) ? o.who : {}, own: isObj(o.own) ? o.own : {}, apart: isObj(o.apart) ? o.apart : {},
    points: (Array.isArray(o.points) ? o.points : []).filter((p) => isObj(p) && typeof p.state === 'string' && typeof p.cost_id === 'string').slice(0, 60),
  };
}
/** A dollar amount typed by the hunter: { ok, value } ('' clears it). */
export function readLimit(text) {
  const t = String(text ?? '').replace(/[$,\s]/g, '');
  if (!t) return { ok: true, value: null };
  return /^\d{1,7}(\.\d{1,2})?$/.test(t) ? { ok: true, value: Number(t) } : { ok: false, error: 'Type an amount in dollars, like 1500.' };
}

/**
 * Every hunt once, from all the places a hunter keeps them.
 *   saved    saved-hunt ids (account and browser)
 *   who      { saved-hunt id: [hunter id] } from /points/; a hunt with nobody named is everyone's (people.js)
 *   planner  the planner's saved_hunts [{ record_id, hunter_ids }]; an empty hunter_ids means every hunter
 *   plans    dashboard-lib planLines(): Five-Year Plan applications by hunter name
 *   records  { MT: { slug, codes: { <planner record id>: code } } }
 * → [{ key: "montana/410-21", state, code, year, hunters: [id], from: ['saved' | 'planner' | 'five'] }]
 */
export function collectHunts({ saved = [], who = {}, planner = [], plans = [], records = {}, hunters }) {
  const out = new Map();
  const first = hunters[0].id;
  const put = (ref, ids, from) => {
    if (!ref) return;
    const key = `${ref.state}/${ref.code}`;
    if (!out.has(key)) out.set(key, { key, id: ref.id || null, state: ref.state, code: ref.code, year: ref.year || null, hunters: [], from: [] });
    const h = out.get(key);
    if (ref.id && !h.id) h.id = ref.id;
    for (const id of ids) if (!h.hunters.includes(id)) h.hunters.push(id);
    if (!h.from.includes(from)) h.from.push(from);
  };
  for (const s of planner) {
    const st = /^([A-Z]{2}):/.exec(String((s && s.record_id) || ''));
    const at = st && records[st[1]];
    const code = at && at.codes[s.record_id];
    const mine = (Array.isArray(s.hunter_ids) ? s.hunter_ids : []).filter((id) => hunters.some((h) => h.id === id));
    if (code) put({ state: at.slug, code }, mine.length ? mine : hunters.map((h) => h.id), 'planner');
  }
  for (const p of plans) {
    const h = hunters.find((x) => x.name.toLowerCase() === String(p.hunter || '').toLowerCase());
    for (const a of p.apps) put(refOf(a.id), [h ? h.id : first], 'five');
  }
  for (const id of saved) { const r = refOf(id); const has = r && out.get(`${r.state}/${r.code}`); const mine = (who[id] || []).filter((x) => hunters.some((h) => h.id === x)); put(r, mine.length ? mine : has ? [] : hunters.map((h) => h.id), 'saved'); }
  return [...out.values()];
}

/* -------------------------------------------------- points without a hunt -- */

// States whose own record says a hunting license is bought before a point: Oregon (a point saver is an application, and
// "To apply, you must first purchase an annual hunting license"), Nevada ("a hunting licence is needed"), Utah (2026 big game
// application guidebook p. 6: a license before applying for a permit or a point).
const NEEDS_LICENSE = new Set(['oregon', 'nevada', 'utah']);
// Nevada's record: the point-only price is "plus the $1 processing fee".
const ALSO = { nevada: ['NV-APP-PROCESSING'] };
/** Point purchases a state sells to this residency: [{ cost_id, name, amount, year, species: [..] | null }]. */
export function pointOffers(doc, residency) {
  const mine = ((doc && doc.costs) || []).filter((c) => c.item === 'point fee' && (c.residency === 'both' || c.residency === residency));
  // Two years' prices for one point (Wyoming): only the newer one.
  const yearIn = (c) => Number(c.year || (/\b(20\d\d)\b/.exec(c.name) || [])[1] || 0);
  return mine.filter((c) => !mine.some((x) => x !== c && x.species && x.species === c.species && yearIn(x) > yearIn(c)))
    .map((c) => ({ cost_id: c.cost_id, name: c.name, amount: c.amount, year: c.year || null, species: c.species ? c.species.split(',').map((s) => s.trim()).filter(Boolean) : null }));
}
/** What one point purchase costs: a huntCost() result, with the license where the state's record says one is needed. */
export function pointCost(doc, cost_id, opts) {
  if (!doc || !doc.costs.some((c) => c.cost_id === cost_id)) return null;
  const by = new Map(doc.costs.map((c) => [c.cost_id, c]));
  const license = !NEEDS_LICENSE.has(doc.slug) ? [] : (() => {
    const set = doc.sets.find((s) => !s.youth && s[opts.residency] && !s[opts.residency].closed && s[opts.residency].ids.some((id) => (by.get(id) || {}).item === 'license'));
    return set ? set[opts.residency].ids.filter((id) => { const c = by.get(id); return c && c.item === 'license' && !c.species && c.once_per_year; }).slice(0, 1) : [];
  })();
  const c = huntCost({ ...opts, costs: doc.costs, fees: doc.fees, pick: { ids: [...license, cost_id, ...(ALSO[doc.slug] || []).filter((id) => by.has(id))], choice: [], tag: true }, kind: 'general' });
  // Bought by itself, a point is paid for when it is bought, whatever the fee list says about points kept from a refund.
  return { ...c, lines: c.lines.map((l) => (l.cost_id === cost_id ? { ...l, when: 'at purchase' } : l)), withLicense: license.length > 0 };
}
export const needsLicenseNote = (slug) => !NEEDS_LICENSE.has(slug);

/* ------------------------------------------------------------- the year -- */

/**
 * hunts: collectHunts(); docs: { <slug>: costs.json }; hunters: [{ id, name, home_state, nonresident_alien, youth, age }];
 * residency(hunter, slug) → 'R' | 'NR' | null; settings: readSettings().
 * → { rows, states, measures, hunters: [{ id, name, ...measures }], unknown, swaps, noHome }
 *   rows   one per hunt and hunter: { hunt, hunter, cost, residency, role: 'in' | 'choice' | 'closed' | 'nodata' | 'home' | 'out', group }
 */
export function yearBudget({ hunts, hunters, docs, residency, settings }) {
  const rows = [];
  for (const h of hunts) {
    const ids = settings.who[h.key] || h.hunters;
    for (const id of ids) {
      const hunter = hunters.find((x) => x.id === id);
      if (!hunter) continue;
      const row = { hunt: h, hunter, role: 'in', group: null, cost: null, residency: residency(hunter, h.state) };
      rows.push(row);
      if (settings.out[h.key]) { row.role = 'out'; continue; }
      if (!row.residency) { row.role = 'home'; continue; }
      const doc = docs[h.state];
      row.opts = { residency: row.residency, age: isYouth(hunter) ? 'youth' : 'adult', ageYears: isNum(hunter.age) ? hunter.age : null, owned: settings.own[`${hunter.id}|${h.state}`] ? true : [] };
      row.cost = doc ? costForHunt(doc, h.code, row.opts) : null;
      if (!row.cost) { row.role = 'nodata'; continue; }
      if (row.cost.closed) { row.role = 'closed'; continue; }
      const at = doc.hunts[h.code];
      const set = doc.sets[at[0]];
      row.youthHunt = set.youth === true && !isYouth(hunter);
      // One drawing, one animal: hunts there are choices on one application, so one application and one tag are paid for.
      // Utah takes a general-season application and a limited-entry one for the same animal, each with its own fee.
      const apart = h.state === 'utah' && row.cost.lines.some((l) => l.item === 'tag' && /general/i.test(l.name)) ? 'general season' : '';
      row.group = [hunter.id, h.state, row.cost.drawn ? 'draw' : 'general', speciesGroup(set.species) || set.species, ...(apart ? [apart] : []), (set[row.residency].draws || []).join('+')].join('|');
    }
  }
  const groups = new Map();
  for (const r of rows) if (r.group) { if (!groups.has(r.group)) groups.set(r.group, []); groups.get(r.group).push(r); }
  for (const [key, list] of groups) {
    if (list.length < 2 || settings.apart[key]) continue;
    // The most costly one is counted; one whose price isn't fully known stands for the group, so the gap stays visible.
    const worth = (r) => (r.cost.total === null ? 1e9 : 0) + (r.cost.listed || 0);
    const top = [...list].sort((a, b) => worth(b) - worth(a))[0];
    for (const r of list) if (r !== top) r.role = 'choice';
  }
  const counted = rows.filter((r) => r.role === 'in' || r.role === 'nodata').sort((a, b) => Number(!!(b.cost && b.cost.drawn)) - Number(!!(a.cost && a.cost.drawn)));
  const picks = counted.map((r) => ({ state: r.hunt.state, code: r.hunt.code, hunter: r.hunter.id, ...(r.cost ? { doc: docs[r.hunt.state], ...r.opts } : { cost: null }) }));
  const points = [];
  for (const p of settings.points) {
    const hunter = hunters.find((x) => x.id === p.hunter) || (p.hunter ? null : hunters[0]);
    if (!hunter) continue;
    const res = residency(hunter, p.state);
    const doc = docs[p.state];
    const offer = doc && res ? doc.costs.find((c) => c.cost_id === p.cost_id && (c.residency === 'both' || c.residency === res)) : null;
    const cost = offer ? pointCost(doc, p.cost_id, { residency: res, age: isYouth(hunter) ? 'youth' : 'adult', ageYears: isNum(hunter.age) ? hunter.age : null, owned: settings.own[`${hunter.id}|${p.state}`] ? true : [] }) : null;
    const code = `point ${p.cost_id} ${p.species || ''}`.trim();
    points.push({ ...p, hunter, code, name: offer ? offer.name : 'Point purchase', cost, wrong: !!(doc && res && !offer) });
    if (cost) picks.push({ state: p.state, code, name: offer.name, hunter: hunter.id, cost });
  }
  const y = annualBudget(picks);
  const unknown = y.unknown.map((u) => ({ ...u }));
  const missing = (state, hunter) => counted.some((r) => (!state || r.hunt.state === state) && (!hunter || r.hunter.id === hunter) && (!r.cost || r.cost.total === null)) || points.some((p) => p.cost && (!state || p.state === state) && (!hunter || p.hunter.id === hunter) && p.cost.total === null);
  const noApply = (state, hunter) => counted.some((r) => (!state || r.hunt.state === state) && (!hunter || r.hunter.id === hunter) && (!r.cost || r.cost.applyCost === null)) || points.some((p) => p.cost && (!state || p.state === state) && (!hunter || p.hunter.id === hunter) && p.cost.applyCost === null);
  const of = (state, hunter) => measure(y.lines.filter((l) => (!state || l.state === state) && (!hunter || l.hunter === hunter)), missing(state, hunter), noApply(state, hunter));
  const slugs = [...new Set(picks.map((p) => p.state))];
  const states = slugs.map((slug) => ({ slug, ...of(slug), lines: y.lines.filter((l) => l.state === slug), parts: costParts(y.lines.filter((l) => l.state === slug)) })).sort((a, b) => b.all.value - a.all.value);
  const inYear = hunters.filter((h) => picks.some((p) => p.hunter === h.id));
  return { rows, points, groups, states, measures: of(), parts: costParts(y.lines), hunters: inYear.map((h) => ({ id: h.id, name: h.name, ...of(null, h.id) })), unknown, swaps: y.swaps, count: picks.length };
}
const isYouth = (h) => h.youth === true || (isNum(h.age) && h.age < 18);

/** The six answers for a set of lines: each { value, sure }. value adds up only what is known; sure = nothing is missing. */
export function measure(lines, gap = false, applyGap = gap) {
  const pay = lines.filter((l) => !l.owned && isNum(l.amount));
  const part = (keys) => sum(pay.filter((l) => keys.includes(costPart(l, l.drawn))));
  const late = pay.some((l) => costPart(l, l.drawn) === 'late');
  const ask = pay.some((l) => costPart(l, l.drawn) === 'ask');
  return {
    apply: { value: sum(pay.filter((l) => l.item !== 'tag')), sure: !applyGap },
    upfront: { value: part(['lost', 'back', 'ask', 'kept']), sure: !gap && !late },
    back: { value: part(['back']), sure: !gap && !late && !ask },
    lost: { value: part(['lost']), sure: !gap && !late && !ask },
    drawn: { value: part(['drawn']), sure: !gap && !late },
    all: { value: sum(pay), sure: !gap },
  };
}

/** A figure in words: "$1,049", "$1,049 or more" when something is missing, "Not known" when nothing is. */
export const figure = (m) => (m.sure ? dollars(m.value) : m.value > 0 ? `${dollars(m.value)} or more` : 'Not known');

/** The message about the limit: { state: 'none' | 'under' | 'over' | 'maybe', text }. m = measures. */
export function limitWords(limit, m) {
  if (limit === null) return { state: 'none', text: 'Type a limit to see if this year fits it.' };
  const d = (n) => dollars(cents(n));
  if (m.all.value > limit) {
    const up = m.upfront.value <= limit && m.upfront.sure ? ` What you pay up front (${dollars(m.upfront.value)}) still fits.` : '';
    return { state: 'over', text: `Over by ${d(m.all.value - limit)}${m.all.sure ? '' : ' or more'} if you draw everything.${up}` };
  }
  if (!m.all.sure) return { state: 'maybe', text: `Under by ${d(limit - m.all.value)} so far, but some prices are missing. The real total is higher.` };
  return { state: 'under', text: m.all.value === limit ? 'Right at your limit, even if you draw everything.' : `Under by ${d(limit - m.all.value)}, even if you draw everything.` };
}
