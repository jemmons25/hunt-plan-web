// The rules hunt data must follow, and which required facts a hunt record holds. Pure functions: no files, no network.
// Used by scripts/validate-western.mjs (every violation) and src/data-quality-pages.mjs (counts on /data-quality/).
//
// A finding: { rule, p: 1 | 2 | 3, state, code, what }.
//   1 = wrong or contradictory data a hunter could act on    2 = a gap or doubt that matters for planning
//   3 = tidiness: a format or an agency oddity to look at
// A finding never fixes anything. A missing figure is reported as missing, never filled in.

import { newestField } from '../public/js/finder-core.js';
import { finderOpen, finderStated } from './finder-emit.mjs';

export const RULES = Object.freeze({
  'code-twice': [1, 'Two hunts share one hunt code'],
  'line-twice': [2, 'The same hunt is listed twice (same number, animal, units, weapon and dates)'],
  'date-invalid': [1, 'A date that does not exist, or is not year-month-day'],
  'season-reversed': [1, 'The season ends before it starts'],
  'season-year': [1, 'A season date is more than a year away from the hunt year'],
  'season-missing': [2, 'No season dates and no words about the season'],
  'tags-invalid': [1, 'A tag number that is negative or not a whole number'],
  'tags-sum': [1, 'Resident and nonresident tags add up to more than the total'],
  'tags-zero': [2, 'The agency prints 0 tags: check that the hunt is really offered'],
  'tags-missing': [2, 'A draw hunt with no tag number, no “unlimited” and no quota on file'],
  'tags-in-quota': [3, 'The tag number is only in the quota note, not in the tag field'],
  'code-format': [3, 'A draw hunt number that does not look like the state’s hunt numbers'],
  'source-missing': [1, 'No agency file named for the record'],
  'source-line': [3, 'No agency line quoted for the record'],
  'source-address': [2, 'The agency file has no web address on record'],
  'year-mixed': [1, 'An earlier year’s hunt is listed as current'],
  'deadline-invalid': [1, 'A deadline date that does not exist'],
  'deadline-order': [1, 'Applications close before they open, or results come before the close'],
  'deadline-year': [1, 'A deadline that is printed without a year and has no date, or falls in the wrong year'],
  'deadline-missing': [2, 'A draw with no closing date and no reason given'],
  'draw-unknown': [1, 'A hunt points to a drawing that is not on file'],
  'fee-amount': [2, 'A fee on file without an amount'],
  'fee-invalid': [1, 'A fee that is negative or not a number'],
  'fee-draw': [2, 'A drawing with no fee on file for a hunter who can apply'],
  'price-missing': [2, 'A draw hunt with no tag price on file'],
  'zero-for-blank': [2, 'A 0 stands where the agency left the cell blank'],
  'zero-nobody': [3, '0% is given where nobody applied'],
  'odds-invalid': [1, 'More tags drawn than applicants, a percent over 100, or a negative figure'],
  'odds-no-reason': [2, 'No draw figures and no reason given'],
  'fact-missing': [3, 'Animal, units, weapon or bag limit missing'],
});

const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const isBlank = (v) => v == null || (typeof v === 'string' && /^(\s*|n\/a|-+|—|none|null|undefined)$/i.test(v)) || (Array.isArray(v) && !v.some((x) => !isBlank(x)));
export function realDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** What a draw hunt's number looks like in each state, from the agencies' own lists. */
export const CODE_FORMAT = Object.freeze({
  alaska: /^[A-Z]{2}\d{3}$/,
  arizona: /^\d{4,5}$|^[A-Z]{2}-/,
  california: /^[A-Z]{0,8}-?\d{1,4}[A-Z]?$|^[A-Z]$|^KWA-D$|^(?:SHARE|NWR|CLOJR)-/i,
  colorado: /^[A-Z]{2,3}[A-Z\d]\d{2}[A-Z]\d[A-Z](-\d{1,3})?$/,
  idaho: /^\d{4}$/,
  montana: /^(?:(?:turkey|crane|swan|[a-z-]+)-)?\d{3}-\d{2}$/,
  nevada: /^\d{4,5}$|^NV-/,
  'new-mexico': /^[A-Z]{3}-\d{1,2}-\d{3}(?:-Y\d{4})?$|^[A-Z]{3}-[A-Z0-9]+-[A-Z]+\d{0,2}-[A-Z/\d]+-[A-Z]+/,
  oregon: /^(?:[A-Z]{2})?\d{3}[A-Z]?\d?(?:-\d)?$/,
  utah: /^[A-Z]{2}\d{4}$/,
  washington: /^\d{4}$|^RAFFLE-/,
  wyoming: /^\d{1,3}-(?:\d|[A-Z]+)|^\d{3}$/,
});

const finding = (rule, state, code, what) => ({ rule, p: RULES[rule][0], state, code: code ?? null, what });
const unlimited = (h) => /unlimited|\bunl\b/i.test(String(h.tags_as_printed || '')) || arr(h.lines).some((l) => (l.quota && l.quota.kind === 'unlimited') || /^(unlimited|unl)$/i.test(String((l.extra || {}).tags_as_printed || (l.extra || {}).quota_printed || '')));
const quotaNumber = (h) => arr(h.lines).some((l) => l.quota && l.quota.kind === 'permit_quota' && [l.quota.number, l.quota.resident, l.quota.nonresident].some(isNum));
export const hasTags = (h) => [h.tags_total, h.tags_resident, h.tags_nonresident].some(isNum) || !isBlank(h.tags_as_printed) || (h.tags_basis === 'by_line' && arr(h.lines).some((l) => isNum(l.tags_total)));
const seasonWords = (h) => arr(h.season_dates).some((d) => !isBlank(d.text)) || arr(h.lines).some((l) => /to be (announced|determined)|year.?round|refer to|see /i.test(String((l.extra || {}).season_dates_text || '')) || !isBlank(((l.extra || {}).null_reason || {}).season_dates) || !isBlank((l.extra || {}).season_note));

/** One public hunt record of a western state (.cache/western hunts.pub.json) against the rules. */
export function checkHunt(state, h, { drawIds = null, regYears = null, urls = null, today = null } = {}) {
  const out = [];
  const add = (rule, what) => out.push(finding(rule, state, h.code, what));
  const current = h.current !== false;
  for (const d of arr(h.season_dates)) {
    for (const k of ['open', 'close']) {
      if (d[k] == null) continue;
      if (!realDate(d[k])) add('date-invalid', `${k} “${d[k]}”`);
      else if (h.year && Math.abs(Number(d[k].slice(0, 4)) - h.year) > 1) add('season-year', `${d[k]} on a ${h.year} hunt`);
    }
    if (realDate(d.open) && realDate(d.close) && d.close < d.open) {
      const said = arr(h.lines).map((l) => (l.extra || {}).dates_note).find((n) => /before the opening/i.test(n || ''));
      add('season-reversed', `${d.open} to ${d.close}${said ? ' (the agency prints it this way)' : ''}`);
    }
  }
  if (current && h.kind !== 'closed' && !arr(h.season_dates).some((d) => d.open || d.close) && !seasonWords(h)) add('season-missing', h.name || '');
  const tags = { total: h.tags_total, resident: h.tags_resident, nonresident: h.tags_nonresident };
  for (const [k, v] of Object.entries(tags)) if (v != null && (!isNum(v) || v < 0 || !Number.isInteger(v))) add('tags-invalid', `${k} ${v}`);
  if (isNum(tags.total) && isNum(tags.resident) && isNum(tags.nonresident) && tags.resident + tags.nonresident > tags.total) add('tags-sum', `total ${tags.total}, residents ${tags.resident}, nonresidents ${tags.nonresident}`);
  if (current && h.kind === 'draw') {
    if (tags.total === 0) add('tags-zero', h.name || '');
    if (!hasTags(h)) {
      if (quotaNumber(h)) add('tags-in-quota', h.name || '');
      else if (!unlimited(h)) add('tags-missing', h.name || '');
    }
    const re = CODE_FORMAT[state];
    if (re && !re.test(String(h.hunt_id))) add('code-format', String(h.hunt_id));
  }
  for (const l of arr(h.lines)) {
    const file = l.source && l.source.file;
    if (!file) add('source-missing', l._ref || '');
    else {
      if (isBlank(l.source.line)) add('source-line', file);
      if (urls && !urls.has(file)) add('source-address', file);
    }
  }
  if (current && regYears && h.year && !regYears.has(h.year)) add('year-mixed', `${h.year} hunt on the current list`);
  if (current && regYears && today && regYears.has(h.year) && h.year < Math.max(...regYears) - 1) add('year-mixed', `${h.year}`);
  if (drawIds) for (const id of new Set(arr(h.draws).map((d) => d.draw_id).filter(Boolean))) if (!drawIds.has(id)) add('draw-unknown', id);
  const gone = [['animal', h.species], ['units', h.units], ['weapon', isBlank(h.weapon) ? h.weapons : h.weapon], ['bag limit', h.bag_limit]].filter(([, v]) => isBlank(v)).map(([k]) => k);
  if (current && gone.length) add('fact-missing', gone.join(', '));
  return out;
}

/** An Oregon or Idaho app hunt (data/states) against the same rules. */
export function checkAppHunt(state, h, { year }) {
  const out = [];
  const add = (rule, what) => out.push(finding(rule, state, h.huntCode, what));
  const d = h.details || {};
  for (const k of ['seasonStart', 'seasonEnd']) if (h[k] != null && !realDate(h[k])) add('date-invalid', `${k} “${h[k]}”`);
  if (realDate(h.seasonStart) && realDate(h.seasonEnd) && h.seasonEnd < h.seasonStart) add('season-reversed', `${h.seasonStart} to ${h.seasonEnd}`);
  if (isBlank(h.seasonStart) && isBlank(d.seasonDatesText)) add('season-missing', h.name || '');
  if (h.tags != null && (!Number.isInteger(h.tags) || h.tags < 0)) add('tags-invalid', String(h.tags));
  const draw = d.isGeneral !== true;
  if (draw && h.tags === 0) add('tags-zero', h.name || '');
  if (draw && h.tags == null) add(/unlimited/i.test(JSON.stringify([d.tagsText, d.tagsAuthorizedText, d.tagsNote, d.quotaNote, newestField(d, 'tagsAuthorized') ?? null])) ? 'tags-in-quota' : 'tags-missing', h.name || '');
  if (draw && !CODE_FORMAT[state].test(String(h.huntCode))) add('code-format', String(h.huntCode));
  if (h.year !== year) add('year-mixed', `${h.year} hunt in the ${year} file`);
  if (!arr(h.sourceIds).length) add('source-missing', '');
  if (isBlank(d.sourceFile) && isBlank(d.agencySource)) add('source-line', 'no agency file named on the hunt');
  const gone = [['animal', h.species], ['units', isBlank(h.units) ? d.huntArea : h.units], ['weapon', h.weapon], ['bag limit', h.bagLimit]].filter(([, v]) => isBlank(v)).map(([k]) => k);
  if (gone.length) add('fact-missing', gone.join(', '));
  const a = h.applicants || {};
  const s = h.successful || {};
  for (const k of ['resident', 'nonresident', 'total']) if (isNum(a[k]) && isNum(s[k]) && s[k] > a[k]) add('odds-invalid', `${k}: more drawn than applied`);
  return out;
}

/** Codes used twice, and hunts that are the same line listed under two codes. `rows` = PublicHunt[]. */
export function checkDuplicates(state, rows) {
  const out = [];
  const codes = new Map();
  const lines = new Map();
  for (const h of rows) {
    codes.set(h.code, (codes.get(h.code) || 0) + 1);
    if (h.current === false) continue;
    const k = JSON.stringify([h.hunt_id, h.species, [...arr(h.units)].sort(), h.weapon, arr(h.season_dates).map((d) => [d.open, d.close]), h.year, h.bag_limit, h.name]);
    lines.set(k, [...(lines.get(k) || []), h.code]);
  }
  for (const [c, n] of codes) if (n > 1) out.push(finding('code-twice', state, c, `${n} hunts`));
  for (const l of lines.values()) if (l.length > 1) out.push(finding('line-twice', state, l[0], `also ${l.slice(1).join(', ')}`));
  return out;
}

const dayOf = (v) => (v && typeof v === 'object' ? v.date ?? null : typeof v === 'string' && /^\d{4}-/.test(v) ? v : null);
const wordsOf = (v) => (v && typeof v === 'object' ? [v.as_printed, v.text, v.note, v.reason, v.null_reason, v.year_basis, v.year_note].filter(Boolean).join(' ') : typeof v === 'string' ? v : '');
/** The state's drawings (draws.json records). */
export function checkDraws(state, draws) {
  const out = [];
  const seen = new Set();
  for (const d of arr(draws)) {
    const add = (rule, what) => out.push(finding(rule, state, d.draw_id, what));
    if (seen.has(d.draw_id)) add('code-twice', 'drawing id used twice');
    seen.add(d.draw_id);
    const [open, close, results] = [d.apply_open, d.apply_close, d.results].map(dayOf);
    for (const [k, v] of [['opens', open], ['closes', close], ['results', results], ['pay by', dayOf(d.buy_by)]]) if (v != null && !realDate(v)) add('deadline-invalid', `${k} “${v}”`);
    if (realDate(open) && realDate(close) && close < open) add('deadline-order', `opens ${open}, closes ${close}`);
    if (realDate(close) && realDate(results) && results < close) add('deadline-order', `closes ${close}, results ${results}`);
    const season = Number(String(d.season_year ?? '').slice(0, 4)) || null;
    if (season && realDate(close) && Math.abs(Number(close.slice(0, 4)) - season) > 1) add('deadline-year', `closes ${close} for the ${d.season_year} season`);
    const words = wordsOf(d.apply_close);
    const waits = /not out|not (?:yet|held)|no deadline|awaiting|past/i.test(`${d.status || ''}`);
    if (d.kind === 'draw' && !close) {
      const dated = /\b(?:jan|feb|mar|apr|may|june?|july?|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b/i.test(words);
      if (dated && !/\b20\d\d\b/.test(words) && !waits) add('deadline-year', `“${words.slice(0, 120)}” has no year`);
      else if (!words && !waits && isBlank(d.hunts_not_listed_reason)) add('deadline-missing', d.name || '');
    }
  }
  return out;
}

/** The state's fees (planner costs) and, for each drawing that takes applications, whether a fee is on file. */
export function checkFees(state, costs, draws = []) {
  const out = [];
  arr(costs).forEach((c, i) => {
    const id = c.cost_id || `${c.agency_name || c.name || c.item || 'fee'} (${c.residency || 'any'}) #${i}`;
    if (c.amount == null) out.push(finding('fee-amount', state, id, c.name || c.agency_name || c.item || ''));
    else if (!isNum(Number(c.amount)) || Number(c.amount) < 0) out.push(finding('fee-invalid', state, id, String(c.amount)));
  });
  for (const d of arr(draws)) {
    if (d.kind !== 'draw') continue;
    const r = String(d.residency || 'both').toLowerCase();
    for (const [word, no] of [['resident', /^(nr|nonresident)$/], ['nonresident', /^(r|resident)$/]]) {
      if (no.test(r)) continue;
      const ids = (c) => [...arr(c.required_for), ...arr(c.draw_ids)];
      const some = arr(costs).some((c) => (c.residency === 'both' || c.residency === word) && ids(c).includes(d.draw_id));
      if (!some && !arr(d.fees).length && isBlank(typeof d.fees === 'object' ? null : d.fees) && !(d.fees && typeof d.fees === 'object' && Object.keys(d.fees).length)) out.push(finding('fee-draw', state, d.draw_id, `${word}s: ${d.name || ''}`));
    }
  }
  return out;
}

/** A hunt's draw figures (PaidHunt). The findings name the problem and never repeat a figure. */
export function checkOdds(state, paid) {
  const out = [];
  const tally = new Map();
  const add = (rule, what) => tally.set(`${rule}|${what}`, (tally.get(`${rule}|${what}`) || 0) + 1);
  for (const o of arr(paid && paid.odds)) {
    const who = [o.residency, o.pool].filter(Boolean).join(', ');
    const pcts = [o.odds_pct_published, o.drawn_pct_computed];
    const nums = [o.applicants_first_choice, o.tags_drawn_first_choice, o.tags_available, ...pcts];
    if (nums.some((v) => isNum(v) && v < 0) || pcts.some((v) => isNum(v) && v > 100) || (isNum(o.applicants_first_choice) && isNum(o.tags_drawn_first_choice) && o.tags_drawn_first_choice > o.applicants_first_choice)) add('odds-invalid', who);
    if (o.applicants_first_choice === 0 && pcts.includes(0)) add('zero-nobody', who);
    if (isBlank(o.no_odds_reason) && !nums.slice(0, 2).some(isNum) && !pcts.some(isNum) && !arr(o.by_point_level).length) add('odds-no-reason', who);
    for (const l of arr(o.by_point_level)) {
      const lp = [l.odds_pct_published, l.drawn_pct_computed];
      if (l.drawn === 0 && (l.extra || {}).successful_cell_blank === true) add('zero-for-blank', `${who}: point levels`);
      if (l.applicants === 0 && lp.includes(0)) add('zero-nobody', `${who}: point levels`);
      if (lp.some((v) => isNum(v) && (v > 100 || v < 0)) || (isNum(l.applicants) && isNum(l.drawn) && l.drawn > l.applicants)) add('odds-invalid', `${who}: a point level`);
    }
  }
  for (const [k, n] of tally) {
    const [rule, what] = k.split(/\|(.*)/s);
    out.push(finding(rule, state, paid.code, n > 1 ? `${what} (${n})` : what));
  }
  return out;
}

/* ------------------------------------------------------------ required facts -- */

/** The facts a hunt record needs before a hunter can plan with it: key, words, and who it applies to. */
export const FACTS = Object.freeze([
  ['season', 'Season dates'],
  ['units', 'Unit or area'],
  ['weapon', 'Weapon'],
  ['bag', 'Bag limit'],
  ['tags', 'Tag number (draw hunts)'],
  ['price', 'Price'],
  ['source', 'Agency file and address'],
]);

const lower = (s) => String(s || '').toLowerCase();
const animal = (s) => lower(s).split(/[ ,]/).pop();
const isTagPrice = (c, species) => Number(c.amount) > 0 && (c.item === 'tag' || (/^licen[cs]e$/i.test(c.item || '') && lower(`${c.species || ''} ${c.name || ''}`).includes(animal(species))) || (/\btag\b/i.test(c.name || '') && lower(`${c.species || ''} ${c.name || ''}`).includes(animal(species))));
// Alaska residents hunt most animals on their licence alone; the booklet lists a resident tag fee only for some.
const NO_TAG_FEE = { AK: ['resident'] };

/**
 * Whether prices are on file for everyone the hunt is open to: { ok, missing: ["resident" …] }. A draw hunt needs the
 * animal's own tag price; another hunt needs any price (a licence can be all it takes). Never says the price itself.
 * The hunt's own list of costs (features.cost_ids) is used where it has one, else every cost of its drawings.
 */
export function priceOnFile(h, bundle) {
  const costs = arr(bundle.planner && bundle.planner.costs);
  const open = finderOpen(h, bundle.drawsById);
  const stated = finderStated(h);
  const named = (h.features || {}).cost_ids || null;
  const some = named && !Array.isArray(named) ? Object.values(named).some((v) => arr(v).length) : false;
  const ids = new Set([...arr(h.draws).map((d) => d.draw_id), h.hunt_id, h.joinKey].filter(Boolean));
  const missing = [];
  for (const [r, word] of [['R', 'resident'], ['NR', 'nonresident']]) {
    if (open[r] === false || stated[r].is === 'closed') continue;
    if (some && !arr(named[word]).length) continue; // the state's file prices the hunt for the other hunters only
    const list = named ? arr(Array.isArray(named) ? named : named[word]) : [];
    const mine = costs.filter((c) => (list.length ? list.includes(c.cost_id) || list.includes(c.cost_key) : (c.residency === 'both' || c.residency === word) && arr(c.required_for).some((x) => ids.has(x)) && (!c.species || lower(c.species).includes(animal(h.species)))));
    const tagKnown = costs.some((c) => c.item === 'tag' && (c.residency === 'both' || c.residency === word) && lower(c.species).includes(animal(h.species)));
    const freeTag = arr(NO_TAG_FEE[bundle.state]).includes(word) && !tagKnown;
    const ok = h.kind === 'draw' && !freeTag ? mine.some((c) => isTagPrice(c, h.species)) : mine.some((c) => isNum(Number(c.amount)) && c.amount != null);
    if (!ok) missing.push(word);
  }
  return { ok: !missing.length, missing };
}

/** { season, units, … : boolean | null } for a western hunt; null = the fact does not apply. */
export function factsOf(h, { bundle, urls }) {
  return {
    season: arr(h.season_dates).some((d) => d.open || d.close || !isBlank(d.text)),
    units: !isBlank(h.units),
    weapon: !isBlank(h.weapon) || !isBlank(h.weapons),
    bag: !isBlank(h.bag_limit),
    tags: h.kind === 'draw' ? hasTags(h) || quotaNumber(h) || unlimited(h) : null,
    price: bundle ? priceOnFile(h, bundle).ok : null,
    source: arr(h.lines).length > 0 && arr(h.lines).every((l) => l.source && l.source.file && (!urls || urls.has(l.source.file))),
  };
}
export const complete = (f) => Object.values(f).every((v) => v !== false);

export const PRIORITY = Object.freeze({ 1: 'High: wrong or contradictory', 2: 'Medium: a gap or doubt', 3: 'Low: tidiness' });
