// Pure helpers for the Western planner page (public/js/western-plan.js). No DOM, so the tests run
// them in Node (tests/western-plan.test.mjs). Nothing here works out a figure: it decides what to load, what is
// locked and how to group what the engine returned.
import { isLicenseSystem, licenseBoxes, licenseLabel, sharedBalance, splitLicensePoints } from './point-types.js';

export const LOCAL_PROFILE = 'hp_western_profile';
export const LOCAL_SETTINGS = 'hp_western_settings';
/** Kinds whose points a hunter enters (the engine's kinds: engine/western/load.js POINT_KINDS). */
export const POINT_KINDS_WITH_POINTS = ['preference', 'bonus', 'bonus_squared', 'weighted', 'hybrid', 'loyalty'];
export const KIND_WORDS = {
  none: 'No points',
  preference: 'Preference points',
  bonus: 'Bonus points',
  bonus_squared: 'Bonus points (squared)',
  weighted: 'Weighted points',
  hybrid: 'Preference and random (hybrid)',
  loyalty: 'Loyalty points',
  other: 'Other',
};
export const MAX_HUNTERS = 12;
export const LONG_YEARS = 20;

/** "included" | "locked": a western state through Access.western, Idaho through Access.states.idaho. */
export function stateAccess(me, slug) {
  const a = me && me.access;
  if (!a) return 'locked';
  if (slug === 'idaho') return a.states && a.states.idaho === 'included' ? 'included' : 'locked';
  return a.western && a.western[slug] === 'included' ? 'included' : 'locked';
}

/** The files to fetch for one state's groups: public parts (static) and, when included, paid parts (API). */
export function partUrls(slug, meta, groups, access) {
  const out = [];
  for (const g of groups) {
    const info = meta && meta.groups ? meta.groups[g] : null;
    if (!info) continue;
    const pub = [];
    const paid = [];
    for (let n = 0; n < (info.pub || 0); n++) pub.push(`/data/w/${slug}/planner/pub-${info.file}-${n}.json`);
    if (access === 'included') for (let n = 0; n < (info.paid || 0); n++) paid.push(`/api/w/planner?${new URLSearchParams({ state: slug, group: info.file, part: String(n) })}`);
    out.push({ group: g, file: info.file, pub, paid });
  }
  return out;
}

/** Merge a group's fetched parts into one { pub, paid } (paid null when any paid part is missing). */
export function mergeParts(group, pubDocs, paidDocs) {
  const pub = { group, hunts: pubDocs.flatMap((d) => (d && Array.isArray(d.hunts) ? d.hunts : [])) };
  if (!paidDocs || !paidDocs.length || paidDocs.some((d) => !d)) return { pub, paid: null };
  const paid = { group, hunts: {}, history: [] };
  for (const d of paidDocs) {
    Object.assign(paid.hunts, d.hunts || {});
    paid.history.push(...(d.history || []));
  }
  return { pub, paid };
}

/** The hunt page of a plan line: western states by the website's hunt code; Idaho's hunts are on its app pack. */
export function huntHref(slug, meta, recordId) {
  const code = meta && meta.codes ? meta.codes[recordId] : null;
  if (!code) return null;
  if (meta.huntPages === false && meta.slug !== 'idaho') return `/${slug}/hunts/`;
  return `/${slug}/hunts/${encodeURIComponent(code)}/`;
}

/**
 * The engine's reasons for a line, for a locked state: the chance words (which read "not published" when the
 * figures are only locked) and anything built on them are left out; everything else is kept word for word.
 */
export function reasonsShown(line, locked) {
  const list = Array.isArray(line && (line.reason || line.why)) ? (line.reason || line.why) : [];
  if (!locked) return list;
  const c = line.chance || {};
  const drop = new Set([c.words, c.combined_note].filter(Boolean));
  return list.filter((r) => !drop.has(r) && !/^That is \d/.test(r) && !/ prints \d+(\.\d+)?% at this level\.$/.test(r)
    && !/^Your \d+(\.\d+)? points are at or above the lowest level/.test(r) && !/more years? of points to reach the lowest level/.test(r)
    && !/^Harvest success /.test(r) && !/^Public land /.test(r));
}

/** Long-term lines split by when they are reached: within 20 years, later, or no year (hard to draw). */
export function splitLong(lines, planYear) {
  const within = [];
  const later = [];
  const noYear = [];
  for (const l of lines || []) {
    const y = l.year_reached;
    if (y === null || y === undefined) noYear.push(l);
    else if (y < planYear + LONG_YEARS) within.push(l);
    else later.push(l);
  }
  return { within, later, noYear };
}

/**
 * Draws that use another draw's points and have none of their own. CPW's hybrid draw reads the same preference points
 * as its main draw ("have at least five preference points for that species"), so they are asked for once and kept for both.
 */
export const SAME_POINTS = { CO: { 'CO-HYBRID-DRAW': 'CO-PREF-DEER-ELK-PRONGHORN-BEAR' } };

/** Does a point system apply to this residency ('R' | 'NR')? */
export function systemApplies(sys, residency) {
  const r = String((sys && sys.applies_to && sys.applies_to.residency) || 'both').toLowerCase();
  if (r === 'both') return true;
  return residency === 'R' ? r === 'resident' : r === 'nonresident';
}

/**
 * The points inputs for one hunter in one state: every point system with points that applies to the hunter's
 * residency there, one input per species the system names (narrowed to the species chosen, when any match), or
 * one input for the whole system. A state that keeps points per category has one per category, with the agency's name as `label` (point-types.js). speciesMatches is the engine's (normalize.js). With `today`, a system whose rules
 * start later is left out: it is not used in any drawing yet.
 */
export function pointInputs(meta, hunter, residency, wanted, speciesMatches, today = '') {
  const st = meta.st;
  const held = (hunter.points && hunter.points[st]) || {};
  const out = [];
  const systems = (meta.planner && meta.planner.point_systems) || [];
  const same = SAME_POINTS[st] || {};
  const valueOf = (id, sp) => { const v = held[id]; return v && typeof v === 'object' ? (typeof v[sp] === 'number' ? v[sp] : null) : (typeof v === 'number' ? v : null); };
  for (const sys of systems) {
    if (same[sys.system_id] && systems.some((x) => x.system_id === same[sys.system_id])) continue; // asked under the draw that gives the points
    if (!POINT_KINDS_WITH_POINTS.includes(sys.kind) || !systemApplies(sys, residency)) continue;
    if (today && sys.effective_from && sys.effective_from > today) continue; // rules not in force yet (Colorado's 2028 draws)
    const species = (sys.applies_to && Array.isArray(sys.applies_to.species) ? sys.applies_to.species : []).map((s) => String(s).toLowerCase());
    const narrowed = wanted && wanted.length ? species.filter((s) => wanted.some((w) => speciesMatches(s, w))) : species;
    if (wanted && wanted.length && species.length && !narrowed.length) continue;
    const twin = Object.keys(same).find((k) => same[k] === sys.system_id);
    const shared = sharedBalance(sys.system_id);
    if (shared) {
      // One balance, which an older profile may hold once per animal: shown when they agree.
      const v = held[sys.system_id];
      const n = [...new Set(v && typeof v === 'object' ? Object.values(v) : [v])];
      out.push({ system: { ...sys, ...shared }, species: null, label: shared.label, value: n.length === 1 && typeof n[0] === 'number' ? n[0] : null });
    } else if (!species.length && isLicenseSystem(st, sys.system_id)) out.push(...licenseBoxes(st, sys, null, held, residency, (animal) => !wanted || !wanted.length || wanted.some((w) => speciesMatches(animal, w))));
    else if (!species.length) { const v = held[sys.system_id]; out.push({ system: sys, species: null, value: typeof v === 'number' ? v : null }); }
    else for (const sp of narrowed) out.push(...(licenseBoxes(st, sys, sp, held, residency) || [{ system: sys, species: sp, ...(licenseLabel(sys.system_id, sp) ? { label: licenseLabel(sys.system_id, sp) } : {}), value: valueOf(sys.system_id, sp) ?? (twin ? valueOf(twin, sp) : null) }]));
  }
  return out;
}

/** Point boxes that would read the same get what tells them apart (`sameName`): who the system is for, else its own id. */
export function sameNames(inputs) {
  const label = (x) => `${x.system.agency_name || x.system.system_id}|${x.species || ''}`;
  const about = (x) => { const r = x.system.applies_to && x.system.applies_to.residency; return r && r !== 'both' ? `${r}s` : ''; };
  return inputs.map((x) => {
    const twins = inputs.filter((y) => label(y) === label(x));
    if (twins.length < 2) return x;
    const own = about(x);
    return { ...x, sameName: own && twins.filter((y) => about(y) === own).length === 1 ? own : String(x.system.system_id) };
  });
}

/** A copy of the hunter's points with one value set (a number 0-99) or cleared (null/''): never 0 for blank. */
export function withPoint(points, st, systemId, species, value) {
  const twins = Object.entries(SAME_POINTS[st] || {}).filter(([, main]) => main === systemId).map(([id]) => id);
  return [systemId, ...twins].reduce((p, id) => withOnePoint(p, st, id, species, value), points);
}
function withOnePoint(points, st, systemId, species, value) {
  const p = JSON.parse(JSON.stringify(points || {}));
  const blank = value === null || value === undefined || value === '';
  p[st] = /\.TYPE$/.test(systemId) ? splitLicensePoints(st, p[st] || {}) : p[st] || {};
  if (species) {
    const cur = p[st][systemId] && typeof p[st][systemId] === 'object' ? p[st][systemId] : {};
    if (blank) delete cur[species]; else cur[species] = Number(value);
    if (Object.keys(cur).length) p[st][systemId] = cur; else delete p[st][systemId];
  } else if (blank) delete p[st][systemId];
  else p[st][systemId] = Number(value);
  if (!Object.keys(p[st]).length) delete p[st];
  return p;
}

/** A points value typed by the hunter: '' (blank), or a number 0-99 with at most 3 decimals (the engine's rule). */
export function readPointValue(text) {
  const t = String(text ?? '').trim();
  if (t === '') return { ok: true, value: null };
  if (!/^\d{1,2}(\.\d{1,3})?$/.test(t)) return { ok: false, error: 'Points must be a number from 0 to 99.' };
  return { ok: true, value: Number(t) };
}

/** An age typed by the hunter: '' (blank), or a whole number 0-120. */
export function readAge(text, bad = false) {
  const t = String(text ?? '').trim();
  if (t === '' && !bad) return { ok: true, value: null };
  if (!/^\d{1,3}$/.test(t) || Number(t) > 120) return { ok: false, error: 'Age must be a whole number from 0 to 120. Leave it blank if you’d rather not say.' };
  return { ok: true, value: Number(t) };
}

/** The states ticked when nobody has chosen any: each hunter's home state and every state they hold points in. */
export function startStates(ready, hunters) {
  const own = (s) => (hunters || []).some((h) => h && (h.home_state === s.st || Object.keys((h.points && h.points[s.st]) || {}).length > 0));
  return ready.filter(own).map((s) => s.slug);
}

/* ------------------------------------------------------------- parties -- */

const DECIMALS = { 0: 'the nearest whole number', 3: 'three decimal places', 4: 'four decimal places' };
/** How a state counts a party's points, in plain words, from planner.json's party_rule. '' when it records none.
 * `plain` is plain-text.js plainText (handed in, so the pages that share this file don't load it). */
export function partyRuleWords(rule, plain = String) {
  if (!rule) return '';
  const own = rule.words || rule.agency_words;
  if (own) return plain(own).replace(/^[a-z]/, (c) => c.toUpperCase()).replace(/([^.!?])$/, '$1.');
  const points = {
    average: `The party’s points are averaged${/not rounded/.test(rule.rounding || '') ? ' and not rounded' : ''}.`,
    average_rounded: `The party’s points are averaged and rounded to ${DECIMALS[rule.decimals] || 'a set number of decimals'}.`,
    average_truncated: 'The party’s points are averaged, then rounded down.',
    lowest: 'The whole party is ranked by its member with the fewest points.',
    'not allowed': 'No party applications: each hunter applies alone.',
  }[rule.method] || '';
  return [points, rule.party_size ? `Party size: ${rule.party_size}.` : ''].filter(Boolean).join(' ');
}

/** The calculation behind "party points", in a few words (never the engine's own code word). */
export const PARTY_METHOD = { average: 'the party’s average', average_rounded: 'the party’s average, rounded', average_truncated: 'the party’s average, rounded down', lowest: 'the member with the fewest points' };

/**
 * How many hunters one application may hold in a state, per animal picked: [{ species, max, takes, over, residentsOnly, sameResidency }].
 * max null = the agency's rules we hold name no largest size. Special drawings (raffles, auctions) never set the limit: the
 * drawing with the largest party does. partyLimit and speciesMatches are the engine's.
 */
export function partySizes(meta, species, size, { partyLimit, speciesMatches }) {
  const systems = ((meta.planner && meta.planner.point_systems) || []).filter((s) => s.party_rule && Object.keys(s.party_rule).length);
  return species.map((sp) => {
    const mine = systems.filter((s) => { const list = (s.applies_to && s.applies_to.species) || []; return !list.length || list.some((x) => speciesMatches(x, sp)); });
    const taking = mine.filter((s) => s.party_rule.method !== 'not allowed');
    if (!mine.length) return null;
    if (!taking.length) return { species: sp, max: 1, takes: false, over: size > 1 };
    const limits = taking.map((s) => partyLimit(s.party_rule, { species: sp }));
    const max = limits.some((l) => !l) ? null : Math.max(...limits.map((l) => l.max));
    return { species: sp, max, takes: max !== 1, over: max !== null && size > max,
      residentsOnly: taking.every((s) => s.party_rule.residents_only === true), sameResidency: taking.every((s) => s.party_rule.same_residency_only === true) };
  }).filter(Boolean);
}

/** One line for a state's party sizes: "up to 4 for deer and elk; no parties for bighorn sheep". */
export function partySizeWords(rows) {
  const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
  const groups = new Map();
  for (const r of rows) {
    const size = !r.takes ? 'no party applications' : r.max === null ? 'parties allowed (our records give no largest size)' : `up to ${r.max} hunters`;
    const who = !r.takes ? '' : r.residentsOnly ? ', residents only' : r.sameResidency ? ', residents and nonresidents apart' : '';
    const k = `${size}|${who}`;
    groups.set(k, [...(groups.get(k) || []), r.species]);
  }
  return [...groups].map(([k, sp]) => { const [size, who] = k.split('|'); return `${size} for ${and(sp)}${who}`; }).join('; ');
}

/**
 * Drawing dates in the order a hunter needs them: dates still to come, soonest first; then drawings whose new date isn't
 * out, by the day the last one fell on; then those with no date; passed dates last.
 */
export function upcomingFirst(draws, today) {
  const lastDay = (d) => { const lp = d.last_published; const v = (lp && typeof lp === 'object' ? lp.apply_close : lp) || ''; return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.slice(5) : ''; };
  const place = (d) => {
    const next = d.apply_close || (d.apply_open >= today ? d.apply_open : '');
    if (next) return next >= today ? [0, next] : [3, next];
    const md = lastDay(d);
    return md ? [1, `${md >= today.slice(5) ? 0 : 1}${md}`] : [2, String(d.name || '')];
  };
  return draws.map((d) => [d, place(d)]).sort(([, a], [, b]) => a[0] - b[0] || (a[0] === 3 ? b[1].localeCompare(a[1]) : a[1].localeCompare(b[1]))).map(([d]) => d);
}

export const US_STATES = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'],
  ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'],
  ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'],
  ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'],
  ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'],
  ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'],
  ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
];

/* ---------------------------------------------------- prices by drawing -- */

/**
 * The joined bundle with three things put right before the engine reads its costs (the engine and its data are the app's):
 * - Montana's license lines carry no name, so the agency's own words from the printed line are used.
 * - A hunt sold both by drawing and over the counter names both tags; only one is ever bought, so the drawing's is left
 *   out where the same license is also sold over the counter.
 * - Montana's $5 application fee is due on the nonresident combination license drawing too, and the app's data leaves it off.
 *   FWP: "there is a $5 nonrefundable application fee for each license or permit you apply for" (2026 deer, elk and antelope
 *   booklet, page 16). Youth combination licenses with a sponsor are sold without a drawing, so they don't get it.
 */
export function readyBundle(bundle) {
  let costs = ((bundle.planner && bundle.planner.costs) || []).map((c) => {
    if (c.name || bundle.state !== 'MT' || c.item !== 'license') return c;
    const m = /^([A-Z][A-Za-z ]*[a-z])\s*(?:-|\$)/.exec((c.source && c.source.quote) || '');
    return m ? { ...c, name: m[1] } : c;
  });
  const mt = bundle.state === 'MT';
  const combos = new Set(costs.filter((c) => mt && c.item === 'license' && /Combination\b.*\bDrawing\b/.test((c.source && c.source.quote) || '')).map((c) => c.cost_id));
  const comboDraws = [...new Set(costs.filter((c) => combos.has(c.cost_id)).flatMap((c) => c.draw_ids || []).filter((d) => /^MT-NR-COMBO-\d{4}$/.test(d)))];
  const base = costs.find((c) => mt && c.item === 'application fee' && c.residency === 'nonresident' && (c.required_for || []).some((x) => /^each license or permit you apply for/.test(x)));
  // One application a year covers a deer and an elk hunt on the same license, so this one has a line of its own.
  const fee = base && combos.size ? { ...base, cost_id: `${base.cost_id}-COMBO`, name: 'Combination license application fee', species: 'deer and elk', once_per_year: true, required_for: ['nonresident combination license drawing'], draw_ids: comboDraws } : null;
  if (fee && !costs.some((c) => c.cost_id === fee.cost_id)) costs = [...costs, fee];
  const applied = (ids) => (fee && ids.some((id) => combos.has(id)) && !ids.includes(fee.cost_id) ? [...ids, fee.cost_id] : ids);
  const byId = new Map(costs.map((c) => [c.cost_id, c]));
  const way = (id, re) => { const c = byId.get(id); const r = c && c.item === 'tag' && (c.required_for || []).find((x) => re.test(x)); return r ? r.replace(re, '').trim() : null; };
  const once = (ids) => {
    const counter = new Set(ids.map((id) => way(id, /\(over the counter\)$/)).filter(Boolean));
    return counter.size ? ids.filter((id) => !counter.has(way(id, /\(drawing\)$/))) : ids;
  };
  for (const h of bundle.hunts) {
    const ids = h.features && h.features.cost_ids;
    if (ids && !Array.isArray(ids)) h.features = { ...h.features, cost_ids: Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, Array.isArray(v) ? applied(once(v)) : v])) };
  }
  if (bundle.planner) bundle.planner = { ...bundle.planner, costs };
  // A step some hunts alone need ("Camp Navajo hunts (note 5)") says so first: the engine passes on its words only.
  for (const [id, d] of bundle.drawsById || []) {
    if (!Array.isArray(d.requires) || !d.requires.some((s) => s.applies_only_to)) continue;
    bundle.drawsById.set(id, { ...d, requires: d.requires.map((s) => (s.applies_only_to ? { ...s, applies_only_to: null, what: `Only for ${s.applies_only_to}: ${s.what}`, ...(s.short ? { short: `Only for ${s.applies_only_to}: ${s.short}` } : {}) } : s)) });
  }
  return bundle;
}

const FEMALE = /antlerless|\bcows?\b|cal(?:f|ves)|\bdoes?\b|fawn|female|\bewes?\b|nanny/gi;
const MALE = /\b(?:bulls?|bucks?|rams?|antlered|either|any|choice|male|billy)\b/i;
/** True when a hunt's own words allow only antlerless (or female) animals: a cow tag is not the price of a bull hunt. */
export function antlerlessOnly({ name, bag_limit: bag, features, season_dates: seasons } = {}) {
  // Wyoming prints the animal in each season's limitations ("Antlerless elk"); New Mexico's bag code for it is "A".
  if (/^A$/.test(String(bag || '').trim())) return true;
  const each = [...new Set((Array.isArray(seasons) ? seasons : []).map((s) => (s && s.limitations) || ''))];
  if (each.length && each.every((t) => femaleWords(t))) return true;
  const words = [name, bag || (features && features.bag)].filter((x) => typeof x === 'string').join(' ');
  return femaleWords(words);
}
function femaleWords(words) {
  const rest = words.replace(FEMALE, ' ');
  return rest !== words && !MALE.test(rest);
}

/** Whether the recorded items include the animal's own tag or license. Without it the sum is licenses and fees only. */
export function hasTagPrice(cost, species) {
  const w = String(species || '').toLowerCase().split(/[ ,]/).pop();
  return !!cost && cost.known && cost.items.some((x) => x.amount > 0 && (x.item === 'tag' || (x.item === 'license' && `${x.species || ''} ${x.name || ''}`.toLowerCase().includes(w))));
}

const licenseName = (x) => `${x.name}${x.species && !String(x.name).toLowerCase().includes(String(x.species).toLowerCase()) ? ` (${x.species})` : ''}`;
/** What each license the hunter could buy instead would make the hunt cost: [{ name, amount, total }]. */
export function insteadOf(cost) {
  if (!cost || !cost.known) return [];
  const total = cost.to_apply.total + cost.if_drawn.total;
  // Only a license that adds an animal is worth offering (Montana's Big Game Combination adds deer).
  return (cost.or_instead || []).filter((x) => x.species).map((alt) => {
    const same = cost.items.filter((x) => x.item === 'license' && x.amount <= alt.amount && x.species).sort((a, b) => b.amount - a.amount)[0];
    return same ? { name: licenseName(alt), amount: alt.amount, total: total - same.amount + alt.amount } : null;
  }).filter(Boolean);
}

/**
 * What a hunt costs in full (licenses, fees and the tag), per drawing, for one hunter and species. Keyed by the drawing's
 * series (species-dates.js seriesOf). Each holds up to two prices, so a cow tag never stands for a bull hunt:
 * { hunts, prices: [{ antlerless, hunts, low, high, items, instead, complete }] }.
 */
export function pricesByDraw(bundle, hunter, species, today, { evaluateHunt, speciesMatches, seriesOf }) {
  const out = new Map();
  for (const h of bundle.hunts) {
    if (h.stub || h.plan_for === false || !speciesMatches(h.species, species)) continue;
    const ev = evaluateHunt(bundle, h, { hunter, today });
    if (ev.open.open === false || (ev.youth.youth_only && !ev.youth.eligible)) continue;
    for (const { draw_id: id } of ev.main_draws) {
      const key = seriesOf(id);
      if (!out.has(key)) out.set(key, { hunts: 0, prices: [] });
      const row = out.get(key);
      row.hunts += 1;
      if (!ev.cost.known) continue;
      let total = ev.cost.to_apply.total + ev.cost.if_drawn.total;
      let items = ev.cost.items.filter((x) => x.amount > 0);
      let instead = insteadOf(ev.cost);
      // Wyoming's regular and special drawings share hunts; each has its own license price.
      if (bundle.state === 'WY') {
        const special = /-SPECIAL$/.test(key) && ev.cost.or_instead.find((x) => /\(special\)/.test(x.name));
        if (special) { items = items.map((x) => (/\(regular\)/.test(x.name) ? special : x)); total = items.reduce((n, x) => n + x.amount, 0); }
        instead = [];
      }
      const tag = items.find((x) => x.item === 'tag');
      const antlerless = antlerlessOnly(h) || !!(tag && femaleWords(tag.name));
      const complete = hasTagPrice(ev.cost, ev.species);
      let p = row.prices.find((x) => x.antlerless === antlerless && x.complete === complete);
      if (!p) { p = { antlerless, complete, hunts: 0, low: Infinity, high: 0 }; row.prices.push(p); }
      p.hunts += 1;
      p.high = Math.max(p.high, total);
      if (total < p.low) Object.assign(p, { low: total, items: items.map((x) => ({ name: /^each /i.test(x.name) ? x.item : licenseName(x), amount: x.amount })).sort((a, b) => b.amount - a.amount), instead });
    }
  }
  for (const row of out.values()) {
    if (row.prices.some((p) => p.complete)) row.prices = row.prices.filter((p) => p.complete);
    row.prices.sort((a, b) => a.antlerless - b.antlerless);
    // One price for every hunt in the drawing needs no split (Montana's combination licenses).
    const [one, two] = row.prices;
    if (two && row.prices.length === 2 && one.complete === two.complete && one.low === two.low && one.high === two.high) row.prices = [{ ...one, antlerless: false, hunts: one.hunts + two.hunts }];
  }
  return out;
}

/** The engine's ranked suggestions, at most `perGroup` a state and species, never all cow tags where other hunts exist. */
export function mixSuggestions(ranked, isAntlerless, { limit = 12, perGroup = 3, groupOf = (x) => x } = {}) {
  const groups = new Map();
  for (const s of ranked) {
    const k = `${s.state}|${groupOf(s.species)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const keep = new Set();
  for (const all of groups.values()) {
    const top = all.slice(0, perGroup);
    if (top.every(isAntlerless)) {
      const others = all.filter((s) => !isAntlerless(s)).slice(0, perGroup - 1);
      top.splice(perGroup - others.length, others.length, ...others);
    }
    top.forEach((s) => keep.add(s));
  }
  return ranked.filter((s) => keep.has(s)).slice(0, limit);
}
