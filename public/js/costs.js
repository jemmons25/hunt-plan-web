// What a hunt costs, from the agencies' own fee lists. Pure ES module: no DOM, no fetch, no storage, so the browser,
// the Node build and the Pages Function all give the same figures. Docs: docs/COSTS.md.
//
// The rules that never bend:
//   - a figure comes from a fee line the agency printed, or is a sum of such lines;
//   - what can't be established is null with a plain reason in `unknown`, never 0 and never a guess;
//   - when a fee is charged, and whether it comes back, is said only where data/fees/<slug>.json quotes the agency.
//
// Which lines a hunt needs is worked out at build time by the app's own engine (engine/western costFor) and kept in
// /data/w/<slug>/costs.json (src/costs-data.mjs). costForHunt() reads that file. pickCosts() is the plain fallback for
// a fee list with no per-hunt record (Oregon).

import { hasTagPrice, readyBundle } from './western-plan-lib.js';

export const CHARGED = Object.freeze(['with application', 'only if drawn', 'at purchase', 'not stated']);
export const COSTS_FORMAT = 'hp-costs/1';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const cents = (n) => Math.round(n * 100) / 100;
const sum = (list) => cents(list.reduce((a, x) => a + x.amount, 0));
const text = (v) => (typeof v === 'string' ? v.trim() : '');

/** "$1,172" or "$79.25"; null for anything that isn't a number. */
export function dollars(n) {
  if (!isNum(n)) return null;
  const whole = Number.isInteger(n);
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/* ------------------------------------------------------------ fee lines -- */

/** A license, stamp or validation is bought once a year; a tag, application or point is per hunt (evaluate.js oncePerYear). */
export function oncePerYear(c) {
  if (typeof c.once_per_year === 'boolean') return c.once_per_year;
  const item = String(c.item || '').toLowerCase();
  if (/^(licen[cs]e|validation|stamp|habitat stamp)\b/.test(item)) return true;
  if (/^(application fee|point fee|tag)\b/.test(item)) return false;
  return c.period === 'annual' || /\b(first annual|once a year|per year)\b/i.test((c.required_for || []).join(' '));
}

const YOUTH = /\b(?:youth|junior)\b|\(1[0-9]\s*[–-]\s*1[0-9]\)|\b1\d and under\b/i;
const ADULT = /\badults?\b|\(18\s*[–-]\s*\d\d\)|\bages? 18\s*[–-]|\b18\s*[–-]\s*(?:59|61|64)\b|\bfull price\b/i;
const SENIOR = /\bsenior\b|\(65\+\)|\bdisabled\b|\bveteran\b/i;

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** A fee's name in plain words, from the agency's own label. */
function plainName(c) {
  const raw = text(c.name) || text(c.agency_name) || text(c.label);
  const need = (c.required_for || []).map(text).filter((r) => /\s/.test(r) && /[a-z]/.test(r));
  let n = raw || need[0] || '';
  let m;
  if ((m = /^(?:Resident|Nonresident) license fees: (.+)$/.exec(n))) return `${m[1]} license`;
  if ((m = /^(?:Resident|Nonresident) locking-tag fees?[:,] (.+)$/.exec(n))) return `${m[1]} locking tag`;
  if (/^conservation stamp\b/i.test(n)) return 'Conservation stamp';
  if (/^each big game or wild bison license applied for/i.test(n)) return 'Application fee';
  if ((m = /^resident general (\w+) hunts$/i.exec(n))) return `General ${m[1]} license`;
  if (c.item === 'tag' && (m = /^([a-z ]+): (.+)$/.exec(n))) return `${cap(m[1])} permit (${m[2]})`;
  n = n.replace(/\s*\(paid only if drawn\)/i, '').replace(/\*+$/, '').replace(/\blicence\b/g, 'license').trim();
  if (!n) n = [c.species, c.item].filter(Boolean).join(' ');
  if (c.item === 'license' && !/licen[cs]e|stamp|validation|combination|hunt/i.test(n)) n += ' license';
  if (c.item === 'license' && /^(junior )?hunting( \(|$)/i.test(n)) n = n.replace(/hunting/i, '$& license');
  if (c.item === 'tag' && !/\b(?:tags?|licen[cs]e|permit)\b/i.test(n)) n += ' tag';
  if (c.item === 'application fee' && !/appl|fee/i.test(n)) n += ' application fee';
  return cap(n);
}

/** What a source is called on a page: its title, never the name of the file it was saved under. */
export function sourceTitle(title, file = '') {
  const t = text(title).replace(/;? copy in the portal bucket/i, '').replace(/,? read (?:live |again )?\d{4}-\d{2}-\d{2}.*$/i, '');
  if (t && !/^[\w.-]+\.(?:pdf|html?|json|txt|xlsx?|csv)$/i.test(t)) return t;
  return /\.pdf$/i.test(file || t) ? 'Agency booklet or rule (PDF)' : file || t ? 'Agency web page' : null;
}

function feeSource(src, files) {
  const s = src && typeof src === 'object' ? src : {};
  const base = text(s.file).split('/').pop();
  const f = (files && base && files[base]) || null;
  // One price can stand for several of the agency's lines (Idaho's bear tag and lion tag): each is quoted.
  const first = Array.isArray(s.items) ? s.items.map((x) => x && x.line).filter(Boolean).join('; ') : null;
  const quote = first || (s.row_as_printed && s.amount_as_printed ? `${s.row_as_printed}: ${s.amount_as_printed}` : null)
    || (s.quote && s.amount_as_printed && !String(s.quote).includes(s.amount_as_printed) ? `${s.quote}: ${s.amount_as_printed}` : null) || s.line || (/^no published wording/i.test(text(s.quote)) ? null : s.quote) || null;
  const date = String((f && f.published) || s.read_utc || (f && f.retrieved) || '').slice(0, 10);
  const url = s.url || (f && f.url) || null;
  return {
    title: sourceTitle((f && f.title) || text(s.label), base),
    url: /^https?:\/\//.test(String(url || '')) ? url : null,
    page: s.page ?? null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    quote: quote ? String(quote).replace(/\s+/g, ' ').slice(0, 220) : null,
  };
}

/**
 * One line of a state's `costs` list (planner meta.json) in the short form the rest of this file reads. Working notes
 * are left out. A line already in this form is returned as it is. files: { <file>: { url, title, published } }.
 */
export function feeLine(c, { files = null } = {}) {
  if (c && c.fee === true) return c;
  const need = (c.required_for || []).map(text);
  const words = [c.name, c.agency_name, c.required_for_words, ...need].map(text).join(' ');
  const note = text(c.note);
  const item = c.item || 'fee';
  const name = plainName(c);
  const youth = YOUTH.test(words);
  const out = {
    fee: true, cost_id: c.cost_id || `${c.residency}:${name}`, residency: c.residency === 'both' || !c.residency ? 'both' : /^non|^nr$/i.test(c.residency) ? 'NR' : 'R',
    item, name, species: c.species || null, amount: isNum(c.amount) ? c.amount : null, once_per_year: oncePerYear(c), optional: c.optional === true || c.nonresident_alien_only === true,
    ages: youth ? 'youth' : SENIOR.test(words) ? 'other' : ADULT.test(words) || /\bresident 18-61\b/.test(note) ? 'adult' : null,
    draws: [...new Set([...(c.draw_ids || []), ...(c.required_for || [])].filter((x) => /^[\w-]+$/.test(String(x))))],
    source: feeSource(c.source, files),
  };
  // The agency's own words say a youth doesn't need this one.
  if (/\b17 or under, no license required/i.test(note) && out.residency === 'R' && !/STATUTE/.test(out.cost_id)) out.youth_free = 'The agency says hunters 17 and under need no hunting license.';
  else if (/\bages 18\s*[–-]\s*64\b/.test(`${words} ${note}`)) out.youth_free = 'The agency requires this for ages 18 to 64 only.';
  else if (/\bage 18 (?:and|or) older\b/i.test(words)) out.youth_free = 'The agency requires this from age 18.';
  else if (out.residency !== 'NR' && /\bnot needed by [a-z ]*residents under 18\b/i.test(note)) out.youth_free_R = 'The agency says residents under 18 don’t need it.';
  else if (/\b(?:not required for junior license holders|except with a junior hunting license)\b/i.test(`${words} ${note}`)) out.youth_free = 'The agency doesn’t require it with a junior hunting license.';
  // Colorado's point fee is quoted "Resident (age 18 or older) $50".
  else if (item === 'point fee' && /\bage 18 (?:and|or) older\b/i.test(text(c.source && c.source.quote))) out.youth_free = 'The agency charges this from age 18.';
  const from = /\bage (1[0-7]) (?:and|or) older\b/i.exec(words);
  if (from) out.from_age = Number(from[1]);
  // A youth price the agency prints beside the adult one ("Youth under 16 pay $4.55", "Ages 12-17: $5").
  const kid = !youth && /\b(?:youth(?: under 1\d)?(?: pay)?|ages 1\d\s*[–-]\s*1\d):?\s*\$(\d+(?:\.\d+)?)/i.exec(note);
  if (kid) out.youth_amount = Number(kid[1]);
  if (c.youth_same === true) out.youth_same = true; // the agency's list says youths pay the same price
  if (out.amount === null) out.why = text(c.amount_null_reason) || 'No price is printed for this line.';
  // Montana's nonresident youth price: only with an adult of the family as sponsor.
  if (youth && /family sponsor/i.test(words)) out.only_if = 'Only with an adult of the immediate family as sponsor, and the youth must hunt with that adult. Without a sponsor a nonresident youth pays the regular price.';
  if (text(c.conditional)) out.when_needed = text(c.conditional);
  if (c.price_option) out.price_option = c.price_option;
  const year = c.season_year || c.license_year;
  if (year) out.year = String(year);
  if (/either this or|\(one of them\)|one of CPW's qualifying|one license is needed/i.test(`${note} ${text(c.required_for_words)}`)) out.one_of = true;
  if (c.item === 'application fee' && (/already inside/i.test(words) || c.included_in_license_fee === true)) out.inside_tag = true;
  else if (/\(the application and the tag\)/.test(words) || /deer tag and the drawing application are one item/i.test(note)) { out.has_tag = true; out.name = out.name.replace(/\s*\(the application and the tag\)/i, ' (one price for both)'); }
  if (item === 'tag' && /nonrefundable application fee/.test(text(c.includes))) out.has_fee = true;
  return out;
}

/** A state's whole list, names put right first (western-plan-lib readyBundle fills Montana's unnamed licenses). */
export function feeLines(costs, { st = null, files = null } = {}) {
  if (!Array.isArray(costs)) return [];
  if (costs[0] && costs[0].fee === true) return costs;
  const out = readyBundle({ state: st, planner: { costs }, hunts: [] }).planner.costs.map((c) => feeLine(c, { files }));
  // One stamp listed for two years is one stamp: the ages the agency prints on either line hold for both.
  const plain = (c) => `${c.residency}|${c.item}|${c.name.replace(/\b20\d\d\b/g, '').trim().toLowerCase()}`;
  for (const c of out) if (/stamp/i.test(c.name) && !c.youth_free) { const twin = out.find((x) => x.youth_free && plain(x) === plain(c)); if (twin) c.youth_free = twin.youth_free; }
  // Utah prints its youth general deer and elk prices as permits of their own.
  if (st === 'UT') {
    for (const c of out) {
      const m = /^(DEER|ELK)-GENERAL(?:-BULL)?-(N?R)$/.exec(c.cost_id);
      const kid = m && out.find((x) => x.cost_id === `${m[1]}-YOUTH-GENERAL-${m[2]}`);
      if (kid && isNum(kid.amount)) c.youth_amount = kid.amount;
    }
  }
  return out;
}

/* ----------------------------------------------------------- fee timing -- */

/** Problems in a data/fees/<slug>.json file ([] when it is good). Checked by the build and the tests. */
export function validateFees(doc, { slug = null, costIds = null, drawIds = null } = {}) {
  const out = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return ['not an object'];
  if (!text(doc.state)) out.push('state is missing');
  else if (slug && ![slug, slug.replace(/-/g, ' ')].includes(doc.state.toLowerCase()) && !/^[A-Za-z]{2}$/.test(doc.state)) out.push(`state is "${doc.state}", expected "${slug}"`);
  if (!(doc.checked === null || /^\d{4}-\d{2}-\d{2}/.test(String(doc.checked)))) out.push('checked must be a date or null');
  if (!Array.isArray(doc.items)) return [...out, 'items must be a list'];
  doc.items.forEach((x, i) => {
    const at = `items[${i}]`;
    if (!x || typeof x !== 'object') { out.push(`${at} is not an object`); return; }
    const ids = [...(Array.isArray(x.cost_ids) ? x.cost_ids : []), ...(Array.isArray(x.draw_ids) ? x.draw_ids : [])];
    if (!ids.length) out.push(`${at} names no cost_ids or draw_ids`);
    if (!CHARGED.includes(x.charged)) out.push(`${at}.charged is "${x.charged}"`);
    if (![true, false, null].includes(x.refundable_if_not_drawn)) out.push(`${at}.refundable_if_not_drawn must be true, false or null`);
    const claims = x.charged !== 'not stated' || typeof x.refundable_if_not_drawn === 'boolean';
    if (claims && !text(x.quote)) out.push(`${at} makes a claim with no quote`);
    if (claims && !/^https?:\/\//.test(String(x.source_url || ''))) out.push(`${at} makes a claim with no source_url`);
    if (costIds) for (const id of x.cost_ids || []) if (!costIds.has(id)) out.push(`${at}: no cost "${id}"`);
    if (drawIds) for (const id of x.draw_ids || []) if (!drawIds.has(id)) out.push(`${at}: no draw "${id}"`);
  });
  if (doc.costs !== undefined && !Array.isArray(doc.costs)) out.push('costs must be a list');
  return out;
}

const NOT_STATED = Object.freeze({ when: 'not stated', refundable: null, source: null });
/**
 * When one fee is charged and whether it comes back. A line named by cost_ids wins. An item that names only draw_ids
 * speaks of that drawing's own charges (the application fee, the tag, a license for the animal), never of a yearly
 * hunting license or stamp.
 */
export function feeTiming(fees, line, drawIds = []) {
  const items = (fees && fees.items) || [];
  const inDraw = (x) => !x.draw_ids || !x.draw_ids.length || x.draw_ids.some((d) => drawIds.includes(d));
  const named = items.filter((x) => (x.cost_ids || []).includes(line.cost_id));
  const own = !(line.once_per_year && !line.species);
  const hit = named.find((x) => (x.draw_ids || []).length && inDraw(x)) || named.find((x) => !(x.draw_ids || []).length)
    || (own ? items.find((x) => !(x.cost_ids || []).length && (x.draw_ids || []).length && inDraw(x)) : null);
  if (!hit || !CHARGED.includes(hit.charged)) return NOT_STATED;
  return {
    when: hit.charged, refundable: typeof hit.refundable_if_not_drawn === 'boolean' ? hit.refundable_if_not_drawn : null,
    source: hit.quote || hit.source_url ? { quote: /^no published wording/i.test(hit.quote || '') ? null : hit.quote || null, url: hit.source_url || null, page: hit.page ?? null } : null,
  };
}

/* ------------------------------------------------------- picking lines -- */

const words = (s) => String(s || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
// "Spring Bear", "Antlerless Deer": the season or the sex, not another animal.
const NOT_KIND = new Set(['spring', 'fall', 'buck', 'doe', 'bull', 'cow', 'antlerless', 'antlered', 'either', 'sex', 'wild', 'american']);
const animalWords = (s) => words(s).split(' ').filter((w) => w && !NOT_KIND.has(w)).map((w) => w.replace(/s$/, ''));
const animals = (s) => String(s || '').split(/[;,/]|\band\b|&/i).map(animalWords).filter((w) => w.length);
/**
 * Whether a fee for `cost` ("moose; bighorn sheep; mountain goat") is for the hunt's animal. The last word is the animal
 * ("bear", "sheep"); the words before it must not say another kind: a black bear hunt never takes the brown bear tag.
 */
export function sameAnimal(hunt, cost) {
  const mine = [...animals(hunt), animalWords(hunt)].filter((w) => w.length);
  return animals(cost).some((c) => mine.some((h) => {
    if (h.at(-1) !== c.at(-1)) return false;
    const [a, b] = [new Set(h), new Set(c)];
    return [...a].every((w) => b.has(w)) || [...b].every((w) => a.has(w));
  }));
}
const forWho = (c, residency) => c.residency === 'both' || c.residency === residency;

/** The agency's tag prices that could be this hunt's, when none is named for it. */
export function possibleTags(lines, { species, residency }) {
  return lines.filter((c) => forWho(c, residency) && !c.optional && c.amount !== null && c.species && sameAnimal(species, c.species)
    && (c.item === 'tag' || c.item === 'license')).map((c) => c.cost_id);
}

/**
 * The fee lines of a hunt with no per-hunt record: { ids, choice, possible, tag, why }. A tag is taken only when the
 * list has exactly one that fits; otherwise `possible` holds them all and `why` says so. kind: 'draw' | 'general'.
 */
export function pickCosts(lines, { species, residency, drawIds = [], kind = 'draw' }) {
  const mine = lines.filter((c) => forWho(c, residency) && !c.optional && c.ages !== 'youth' && c.ages !== 'other' && !c.inside_tag);
  const fits = (c) => (!c.draws.length || !drawIds.length || c.draws.some((d) => drawIds.includes(d))) && (!c.species || sameAnimal(species, c.species));
  const general = mine.filter((c) => c.item === 'license' && !c.species && fits(c));
  const either = general.filter((c) => c.one_of);
  const tags = mine.filter((c) => c.item === 'tag' && c.species && fits(c));
  const apps = kind === 'draw' ? mine.filter((c) => c.item === 'application fee' && fits(c)) : [];
  const other = mine.filter((c) => /^(stamp|validation|fee)$/.test(c.item) && !c.species && fits(c));
  const lone = tags.length === 1;
  // Several application fees and nothing to tell them apart: none is taken.
  const base = [...general.filter((c) => !(either.length > 1 && c.one_of)), ...(apps.length === 1 ? apps : []), ...other, ...(lone ? tags : [])];
  return {
    ids: base.map((c) => c.cost_id), choice: either.length > 1 ? [...either].sort((a, b) => a.amount - b.amount).map((c) => c.cost_id) : [],
    possible: lone ? [] : possibleTags(lines, { species, residency }), tag: lone && apps.length <= 1, why: lone ? null : tags.length ? 'several' : 'none',
  };
}

/* --------------------------------------------------------- youth prices -- */

const stem = (n) => words(n).split(' ').filter((w) => !['youth', 'junior', 'adult', 'resident', 'nonresident', 'under', 'price', 'ages', 'and', 'yrs', 'to', 'day', 'full'].includes(w)).join(' ');
const isGeneralLicense = (c) => c.item === 'license' && !c.species && !/stamp|conservation|base hunting|bow and arrow|qualifying|trapper|nongame|shed/i.test(c.name);

/** The ages a fee line is for, from its own words: "(14–17)" → [14, 17], "13 and under" → [0, 13], "under 16" → [0, 15]. */
export function ageBand(c) {
  const n = String(c.name || '');
  let m;
  if ((m = /\b(\d{1,2})\s*(?:[–-]|to)\s*(\d{1,2})\b/.exec(n)) && Number(m[1]) < Number(m[2])) return [Number(m[1]), Number(m[2])];
  if ((m = /\b(\d{1,2}) (?:and|or) (?:under|younger)\b/i.exec(n))) return [0, Number(m[1])];
  if ((m = /\bunder (\d{1,2})\b/i.exec(n))) return [0, Number(m[1]) - 1];
  return null;
}
const inAge = (b, age) => age >= b[0] && age <= b[1];

/**
 * The youth price of one line: { line } the agency's youth line; { free } it isn't needed; { same } the same price
 * (the state's youth-only hunts name it); { why } not known. A price that differs between youth ages needs ageYears.
 */
function youthOf(c, lines, residency, ageYears, depends = () => {}) {
  if (c.ages === 'youth') return { same: true };
  if (c.youth_free || (residency === 'R' && c.youth_free_R)) return { free: c.youth_free || c.youth_free_R };
  if (c.from_age) {
    depends([c.from_age, 17]);
    if (isNum(ageYears) && ageYears < c.from_age) return { free: `The agency requires this from age ${c.from_age}.` };
    return { same: true };
  }
  if (c.youth_same) return { same: true };
  const kids = lines.filter((x) => x.ages === 'youth' && !(x.optional && x.item === 'license') && x.amount !== null && forWho(x, residency) && x.item === c.item && (x.price_option || '') === (c.price_option || '') && !/trapper/i.test(x.name));
  let hits = kids.filter((x) => words(x.species) === words(c.species) && stem(x.name) === stem(c.name));
  if (!hits.length && isGeneralLicense(c)) hits = kids.filter((x) => isGeneralLicense(x));
  const bands = hits.map(ageBand);
  if (isNum(ageYears) && hits.length && bands.every(Boolean)) {
    const inBand = hits.filter((x, i) => inAge(bands[i], ageYears));
    if (inBand.length) hits = inBand;
    else if (ageYears > Math.max(...bands.map((x) => x[1]))) return { same: true }; // too old for the youth price
  } else if (hits.length > 1 && bands.every(Boolean)) bands.forEach(depends);
  if (hits.length) {
    const prices = [...new Set(hits.map((x) => x.amount))];
    if (prices.length === 1) return { line: hits[0] };
    // A cheaper line of the same kind that covers less (New Mexico: with or without fishing) is the one needed.
    return { why: `The youth price depends on age: ${hits.map((x) => `${x.name} ${dollars(x.amount)}`).join('; ')}.` };
  }
  if (isNum(c.youth_amount)) return { line: { ...c, amount: c.youth_amount } };
  if (c.item === 'application fee' && c.ages !== 'adult') return { same: true };
  if (!c.species && c.ages !== 'adult' && c.item !== 'tag' && !isGeneralLicense(c)) return { same: true };
  return { why: `The agency's list in HuntPlan has no youth price for this. The price it lists is ${dollars(c.amount) || 'not printed'}.` };
}

/* ------------------------------------------------------------ one hunt -- */

const WHY = {
  cancelled: () => 'This hunt is cancelled.',
  closed: (r) => `This hunt isn’t open to ${r === 'R' ? 'residents' : 'nonresidents'}.`,
  several: () => 'The agency’s list has more than one tag price for this animal and doesn’t say which one this hunt uses.',
  none: () => 'HuntPlan has no tag price from the agency tied to this hunt.',
  obtain: () => 'This permit isn’t drawn, and HuntPlan has no price for it from the agency.',
  license: () => 'The hunting license isn’t in the fees HuntPlan has for this hunt. Check with the agency what else you need.',
  stamp: () => 'You may also need a bird stamp that isn’t in the fees HuntPlan has for this hunt. Check with the agency.',
  empty: () => 'HuntPlan has no fees from the agency tied to this hunt.',
  other: (r) => `The agency’s fees tied to this hunt are for ${r === 'R' ? 'nonresidents' : 'residents'} only.`,
};

/**
 * What one hunt costs one hunter.
 *   costs      the state's `costs` list (raw, or feeLines())
 *   fees       the state's data/fees/<slug>.json, or null
 *   pick       { ids, choice, possible, tag, why, closed } from costs.json; left out → pickCosts()
 *   residency  'R' | 'NR'; age 'adult' | 'youth'; ageYears optional; species; drawIds; kind 'draw' | 'general'
 *   owned      cost ids already held, or true for every yearly license and stamp
 *   choose     a cost id from `choice` to use in place of the cheapest
 * Every total is null unless each figure behind it is known; `listed` is the sum of the lines that have a price.
 */
export function huntCost(opts) {
  if (opts.age !== 'youth' || isNum(opts.ageYears)) return oneCost(opts, () => {});
  // A youth whose age isn't given: when a price depends on it, each age group's own total is worked out.
  const cuts = new Set();
  const plain = oneCost(opts, ([a, b]) => { cuts.add(a); cuts.add(b + 1); });
  const [low, high] = [opts.ages && isNum(opts.ages[0]) ? opts.ages[0] : 0, opts.ages && isNum(opts.ages[1]) ? Math.min(17, opts.ages[1]) : 17];
  const starts = [low, ...[...cuts].filter((x) => x > low && x <= high).sort((a, b) => a - b)];
  if (!cuts.size) return plain;
  const each = starts.map((from, i) => ({ from, to: i + 1 < starts.length ? starts[i + 1] - 1 : high })).map((g) => ({ ...g, c: oneCost({ ...opts, ageYears: g.to }, () => {}) }));
  const groups = [];
  for (const g of each) { const last = groups.at(-1); if (last && last.c.total === g.c.total && last.c.listed === g.c.listed) { last.to = g.to; last.c = g.c; } else groups.push(g); }
  const open = groups.filter((g) => g.c.total === null);
  // With a price missing, the smallest known sum stands ("$21 or more" is then true at every age), and the ages it is for are named.
  const top = open.length ? open.reduce((a, g) => ((g.c.listed || 0) < (a.c.listed || 0) ? g : a)) : groups.reduce((a, g) => (g.c.total > a.c.total ? g : a));
  if (groups.length < 2) return top.c;
  const label = (g, i) => (i === 0 ? `${g.to} or younger` : g.from === g.to ? `${g.from}` : `${g.from} to ${g.to}`);
  if (top.c.total === null) return { ...top.c, age_shown: label(top, groups.indexOf(top)) };
  // The larger total stands where one figure is needed; `by_age` holds them all.
  return { ...top.c, by_age: groups.map((g, i) => ({ label: label(g, i), total: g.c.total })), age_shown: label(top, groups.indexOf(top)) };
}

function oneCost({ costs, fees = null, pick = null, residency, age = 'adult', ageYears = null, species = null, drawIds = [], kind = 'draw', owned = [], choose = null, st = null }, depends) {
  const lines = feeLines(costs, { st });
  const byId = new Map(lines.map((c) => [c.cost_id, c]));
  const p = pick || pickCosts(lines, { species, residency, drawIds, kind });
  const unknown = [];
  const has = (c) => owned === true ? c.once_per_year && c.item !== 'application fee' && !(c.item === 'license' && c.species) : owned.includes(c.cost_id);
  const skipped = [];
  const usedAdult = [];

  const build = (c0, required = true) => {
    let c = c0;
    let amount = c.amount;
    let why = c.why || null;
    if (age !== 'youth' && isNum(ageYears) && ageYears >= 65 && c.item === 'license') {
      // "365-day hunting license (18–64)" and "(65+)" are one license at two prices.
      const plain = (x) => x.name.replace(/\s*\([^)]*\)/g, '').toLowerCase();
      const older = /\(18\s*[–-]\s*64\)/.test(c.name) && lines.find((x) => x.item === 'license' && /\(65\+\)/.test(x.name) && x.residency === c.residency && plain(x) === plain(c));
      if (older) c = older, amount = older.amount;
    }
    if (age === 'youth') {
      const y = youthOf(c, lines, residency, ageYears, depends);
      if (y.free) { skipped.push({ name: c.name, why: y.free }); return []; }
      if (y.line) c = y.line, amount = y.line.amount;
      else if (y.why) { amount = null; why = y.why; usedAdult.push(c0.cost_id); }
    }
    const row = (over) => {
      let t = feeTiming(fees, over.of || c, drawIds);
      // A general season has no drawing: a tag the drawing charges "only if drawn" is simply bought.
      if (kind === 'general' && t.when === 'only if drawn') t = { ...t, when: 'at purchase', refundable: null };
      const o = has(c0) || has(c);
      return { cost_id: c.cost_id, item: c.item, species: c.species, name: c.name, amount, when: t.when, refundable: t.refundable, timing: t.source, required, optional: !required, ...(c.only_if ? { only_if: c.only_if } : {}), once_per_year: c.once_per_year, owned: o, year: c.year || null, source: c.source, ...(amount === null ? { why } : {}), ...over, of: undefined };
    };
    // A tag price with the application fee inside it is two charges: the fee, and the rest of the tag.
    const inside = kind === 'draw' && c.item === 'tag' && !/nonpermit/i.test(c.name) ? lines.find((x) => x.inside_tag && forWho(x, residency) && (!x.species || sameAnimal(c.species || species, x.species))) : null;
    if (inside && inside.amount !== null && (amount === null || amount > inside.amount) && (c.has_fee || !lines.some((x) => x.has_fee))) {
      return [
        row({ of: inside, cost_id: inside.cost_id, item: 'application fee', name: 'Application fee', amount: inside.amount, inside: c.cost_id, source: inside.source }),
        row(amount === null ? {} : { amount: cents(amount - inside.amount), note: `The agency prints ${dollars(amount)} with the application fee in it` }),
      ];
    }
    return [row({})];
  };

  const options = (age === 'youth' ? (p.choice || []).slice(0, 1) : p.choice || []).map((id) => byId.get(id)).filter(Boolean);
  const chosen = options.find((c) => c.cost_id === choose) || options.find((c) => Array.isArray(owned) && owned.includes(c.cost_id)) || options[0] || null;
  let need = [...(p.ids || []).map((id) => byId.get(id)).filter(Boolean), ...(chosen ? [chosen] : [])];
  if (age === 'youth') {
    // The hunt names the same youth license for two age groups (Utah: 13 and under, 14–17): one hunter buys one of them.
    const twins = (c) => need.filter((x) => x.ages === 'youth' && x.item === c.item && words(x.species) === words(c.species) && stem(x.name) === stem(c.name) && ageBand(x));
    const split = new Set(need.filter((c) => c.ages === 'youth' && ageBand(c) && twins(c).length > 1));
    for (const c of split) depends(ageBand(c));
    if (isNum(ageYears)) need = need.filter((c) => !split.has(c) || inAge(ageBand(c), ageYears));
  }
  // A license only for hunters under 16 and a stamp only for hunters 16 and older are never one hunter's.
  const under16 = need.some((c) => c.item === 'license' && /\bunder 16\b/i.test(c.name));
  const over = under16 ? need.filter((c) => /\bage 16 (?:and|or) older\b/i.test(c.name)) : [];
  for (const c of over) skipped.push({ name: c.name, why: 'The agency requires this from age 16. The junior license this hunt uses is for hunters under 16.' });
  const list = p.closed ? [] : need.filter((c) => !over.includes(c)).flatMap((c) => build(c));
  // Two adult lines can have one youth line.
  const rows = list.filter((x, i) => list.findIndex((y) => y.cost_id === x.cost_id && y.name === x.name) === i);
  for (const x of rows) if (x.amount === null) unknown.push({ what: x.name, reason: x.why });

  const pay = rows.filter((x) => !x.owned);
  const priced = pay.filter((x) => x.amount !== null);
  const listed = rows.length || skipped.length ? sum(priced) : null;
  let gap = null;
  if (p.closed) gap = (WHY[p.why === 'cancelled' ? 'cancelled' : 'closed'])(residency);
  else if (!rows.length && !skipped.length) gap = (WHY[p.obtain ? 'obtain' : p.why === 'other' ? 'other' : 'empty'])(residency);
  else if (!p.tag) gap = (WHY[p.why] || WHY.none)(residency);
  if (gap) unknown.unshift({ what: 'total', reason: gap });
  const total = !gap && priced.length === pay.length ? listed : null;

  const add = (what, part, extra = null) => {
    const reason = extra || (part.some((x) => x.amount === null) ? 'One of these prices isn’t known.' : null);
    if (reason) { unknown.push({ what, reason }); return null; }
    return sum(part);
  };
  const drawn = kind === 'draw';
  // To apply: the licenses and fees, and a tag price the agency takes with the application (Idaho moose, sheep and goat).
  const beforeTag = pay.filter((x) => x.item !== 'tag' || (drawn && x.when === 'with application'));
  const noFee = drawn && gap && !beforeTag.some((x) => x.item === 'application fee') ? 'The application fee isn’t tied to this hunt in the agency’s list.' : null;
  const applyCost = p.closed || (!rows.length && !skipped.length) ? null : add('applyCost', beforeTag, noFee);
  let upfront = null;
  let lostIfNotDrawn = null;
  let ifDrawn = null;
  if (rows.length && !p.closed) {
    const silent = pay.filter((x) => x.when === 'not stated');
    const late = gap || (silent.length ? `When these are charged isn’t recorded from the agency yet: ${silent.map((x) => x.name).join(', ')}.` : null);
    const early = pay.filter((x) => x.when === 'with application' || x.when === 'at purchase');
    upfront = add('upfront', early, late);
    ifDrawn = drawn ? add('ifDrawn', pay.filter((x) => x.when === 'only if drawn'), late) : null;
    const unsaid = early.filter((x) => x.refundable === null);
    lostIfNotDrawn = drawn ? add('lostIfNotDrawn', early.filter((x) => x.refundable === false), late || (unsaid.length ? `Whether these come back if you don’t draw isn’t recorded from the agency yet: ${unsaid.map((x) => x.name).join(', ')}.` : null)) : null;
  }
  const asOption = (c) => ({ cost_id: c.cost_id, name: c.name, amount: build(c).reduce((a, x) => (a === null || x.amount === null ? null : cents(a + x.amount)), 0), species: c.species });
  const alts = options.map(asOption);
  const at = chosen ? alts.find((x) => x.cost_id === chosen.cost_id) : null;
  // Bought only by some hunters of this hunt (an archery license for its archery season): shown, never in the total.
  const extras = p.closed ? [] : (p.extras || []).map((x) => (Array.isArray(x) ? { c: byId.get(x[0]), words: x[1] } : { c: byId.get(x) })).filter((x) => x.c && x.c.amount !== null).map(({ c, words: w }) => {
    // The youth price, where the agency prints one (Wyoming's archery license).
    const y = age === 'youth' ? youthOf(c, lines, residency, ageYears, () => {}) : {};
    const line = y.line || c;
    return { cost_id: line.cost_id, name: line.name, amount: line.amount, for_what: c.extra_for || null, ...(w || c.when_needed ? { words: w || c.when_needed } : {}), source: line.source };
  });
  return {
    residency, age, drawn, extras, obtain: !!p.obtain, closed: !!p.closed, lines: rows, skipped, applyCost, upfront, lostIfNotDrawn, ifDrawn, total, listed,
    choice: chosen && !p.closed ? { chosen: chosen.cost_id, options: alts } : null,
    instead: total === null || !at || at.amount === null || rows.some((x) => x.cost_id === at.cost_id && x.owned) ? [] : alts.filter((x) => x !== at && x.amount !== null).map((x) => ({ cost_id: x.cost_id, name: x.name, amount: x.amount, total: cents(total - at.amount + x.amount) })),
    possible: p.closed || p.tag ? [] : (p.possible || []).map((id) => byId.get(id)).filter(Boolean).map((c) => ({ cost_id: c.cost_id, name: c.name, amount: c.amount, year: c.year || null, source: c.source })),
    unknown,
  };
}

/** One hunt of a state's /data/w/<slug>/costs.json. opts: { residency, age, ageYears, owned, choose }. null: no such hunt. */
export function costForHunt(doc, code, opts = {}) {
  const at = doc && doc.hunts && Object.prototype.hasOwnProperty.call(doc.hunts, code) ? doc.hunts[code] : null;
  const set = at && doc.sets[Array.isArray(at) ? at[0] : at];
  if (!set) return null;
  const residency = opts.residency === 'R' ? 'R' : 'NR';
  const pick = set[residency];
  return huntCost({ ...opts, residency, costs: doc.costs, fees: doc.fees, pick, species: set.species, drawIds: pick.draws, kind: pick.kind, ages: set.ages || null, age: set.youth ? 'youth' : opts.age || 'adult' });
}

/** Whether the recorded lines include the animal's own tag or license (western-plan-lib hasTagPrice, plus one-price tags). */
export function tagCovered(items, species) {
  return items.some((c) => c.has_tag) || hasTagPrice({ known: true, items }, species);
}

/* --------------------------------------------------------- a whole year -- */

/** The cheapest way to buy one license choice for every hunt that needs one: a set of cost ids covering them all. */
function cheapestChoices(needs) {
  const ids = [...new Set(needs.flatMap((n) => n.options.map((o) => o.cost_id)))];
  const price = new Map(needs.flatMap((n) => n.options.map((o) => [o.cost_id, o.amount])));
  if (ids.length > 12 || ids.some((id) => price.get(id) === null)) return null;
  let best = null;
  for (let mask = 1; mask < 1 << ids.length; mask += 1) {
    const set = ids.filter((_, i) => mask & (1 << i));
    if (!needs.every((n) => n.options.some((o) => set.includes(o.cost_id)))) continue;
    const cost = cents(set.reduce((a, id) => a + price.get(id), 0));
    if (!best || cost < best.cost) best = { cost, set };
  }
  return best;
}

/**
 * Several hunts in several states, for one or more hunters. selections: [{ state, code, name?, hunter?, doc | cost,
 * residency, age, owned }] where doc is the state's costs.json, or cost(owned, choose) / a huntCost() result. A yearly
 * license or stamp is counted once per hunter and state; so is a license that covers two animals (Montana's Big Game
 * Combination in place of the Elk and Deer Combinations, when it costs less).
 */
export function annualBudget(selections) {
  const groups = new Map();
  for (const s of selections || []) {
    const k = `${s.hunter || 'me'}|${s.state}`;
    if (!groups.has(k)) groups.set(k, { hunter: s.hunter || 'me', state: s.state, picks: [] });
    groups.get(k).picks.push(s);
  }
  const lines = [];
  const unknown = [];
  const swaps = [];
  const byState = {};
  const run = (s, choose) => (s.doc ? costForHunt(s.doc, s.code, { residency: s.residency, age: s.age, ageYears: s.ageYears, owned: s.owned || [], choose }) : s.cost);
  const totals = { total: 0, applyCost: 0, upfront: 0, lostIfNotDrawn: 0, ifDrawn: 0 };
  const failed = new Set();
  for (const g of groups.values()) {
    let costs = g.picks.map((s) => ({ s, c: run(s) }));
    const needs = costs.filter((x) => x.c && x.c.choice && x.s.doc && !x.c.lines.some((l) => l.cost_id === x.c.choice.chosen && l.owned)).map((x) => ({ x, options: x.c.choice.options }));
    const best = needs.length > 1 ? cheapestChoices(needs) : null;
    if (best) {
      costs = costs.map((x) => {
        const n = needs.find((y) => y.x === x);
        const to = n && n.options.filter((o) => best.set.includes(o.cost_id)).sort((a, b) => a.amount - b.amount)[0];
        if (!to || to.cost_id === x.c.choice.chosen) return x;
        if (!swaps.some((w) => w.state === g.state && w.hunter === g.hunter && w.name === to.name)) swaps.push({ state: g.state, hunter: g.hunter, name: to.name, amount: to.amount });
        return { s: x.s, c: run(x.s, to.cost_id) };
      });
    }
    const seen = new Map();
    const box = { hunter: g.hunter, state: g.state, listed: 0, total: 0, complete: true };
    const mine = [];
    for (const { s, c } of costs) {
      if (!c || c.total === null) {
        box.complete = false;
        const why = c ? c.unknown[0] : null;
        unknown.push({ state: g.state, code: s.code, name: s.name || null, reason: (why && why.reason) || 'HuntPlan has no fees for this hunt.' });
      }
      for (const k of ['applyCost', 'upfront', 'lostIfNotDrawn', 'ifDrawn']) if (!c || (c[k] === null && (c.drawn || k === 'applyCost' || k === 'upfront'))) failed.add(k);
      for (const l of c ? c.lines : []) {
        const was = l.once_per_year ? seen.get(l.cost_id) : null;
        if (was) { was.for.push(s.code); continue; }
        const row = { ...l, state: g.state, hunter: g.hunter, for: [s.code], drawn: c.drawn };
        if (l.once_per_year) seen.set(l.cost_id, row);
        mine.push(row);
      }
    }
    const pay = mine.filter((l) => !l.owned && l.amount !== null);
    box.listed = sum(pay);
    box.total = box.complete ? box.listed : null;
    if (!box.complete) failed.add('total');
    totals.total += box.listed;
    totals.applyCost += sum(pay.filter((l) => l.item !== 'tag' || (l.drawn && l.when === 'with application')));
    totals.upfront += sum(pay.filter((l) => l.when === 'with application' || l.when === 'at purchase'));
    totals.lostIfNotDrawn += sum(pay.filter((l) => l.drawn && l.refundable === false && (l.when === 'with application' || l.when === 'at purchase')));
    totals.ifDrawn += sum(pay.filter((l) => l.when === 'only if drawn'));
    (byState[g.state] ||= []).push(box);
    lines.push(...mine);
  }
  const out = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, failed.has(k) || !(selections || []).length ? null : cents(v)]));
  return { ...out, listed: cents(totals.total), lines, shared: lines.filter((l) => l.for.length > 1), swaps, byState, unknown };
}
