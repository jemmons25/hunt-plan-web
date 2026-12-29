// The people a visitor plans for, which one the site is showing, and what they keep for each state: who applies
// together, whether that state's party rules are on, preferred units, and who a saved hunt is for.
//
// The people themselves are the hunters of the planner's profile (WHP-PROFILE, my-hunter.js). The person shown is this
// browser's own choice (hp_person); the rest is one small record (hp_party), kept in the account too when signed in
// (/api/party). No DOM here: tests/people.test.mjs runs it in node.

import { licenseSet, splitLicensePoints } from './point-types.js';

export const PERSON = 'hp_person';
export const PARTY = 'hp_party';
export const MAX_UNITS = 60;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const ID = /^[A-Za-z0-9_.:-]{1,80}$/;

/* -------------------------------------------------------------- people -- */

const huntersOf = (profile) => (profile && Array.isArray(profile.hunters) ? profile.hunters : []);
/** Where the person being shown stands in the profile; the first one when nobody was picked or the pick is gone. */
export function activeIndex(profile, id = read(PERSON)) {
  const i = id ? huntersOf(profile).findIndex((h) => isObj(h) && h.id === id) : -1;
  return i < 0 ? 0 : i;
}
/** The person the site is showing, or null when nobody is entered yet. */
export const activeHunter = (profile, id) => { const h = huntersOf(profile)[activeIndex(profile, id)]; return isObj(h) ? h : null; };
/** [{ id, name, home }] of everyone entered. */
export const peopleOf = (profile) => huntersOf(profile).filter((h) => isObj(h) && h.id).map((h, i) => ({ id: h.id, name: h.name || `Hunter ${i + 1}`, home: h.home_state || '' }));
/** An empty list means everyone. */
export const isFor = (who, id) => !Array.isArray(who) || !who.length || !id || who.includes(id);
export const andList = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);

/** The page's address without a hunter in it, so the person picked is the one shown (a shared link's own choice goes). */
export function withoutHunter(href) {
  const u = new URL(href);
  for (const k of ['home', 'res', 'pts', 'held']) u.searchParams.delete(k);
  return u.href;
}

/* -------------------------------------------------- what each state keeps -- */

export const emptyParty = () => ({ version: 1, states: {}, hunts: {} });
const ids = (v) => [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && ID.test(x)))].slice(0, 12);

/** The stored record, with anything that isn't one left out. Never throws. */
export function readParty(text) {
  let v = text;
  if (typeof text === 'string') { try { v = JSON.parse(text); } catch { v = null; } }
  const out = emptyParty();
  if (!isObj(v)) return out;
  if (v.account === true) out.account = true;
  for (const [slug, s] of Object.entries(isObj(v.states) ? v.states : {})) {
    if (!/^[a-z-]{2,20}$/.test(slug) || !isObj(s)) continue;
    const units = (Array.isArray(s.units) ? s.units : []).filter((u) => isObj(u) && typeof u.layer === 'string' && typeof u.unit === 'string')
      .map((u) => ({ layer: u.layer, unit: u.unit, who: ids(u.who) })).slice(0, MAX_UNITS);
    const members = ids(s.members);
    if (units.length || members.length || s.on === true) out.states[slug] = { members, on: s.on === true, units };
  }
  for (const [id, who] of Object.entries(isObj(v.hunts) ? v.hunts : {})) { const w = ids(who); if (w.length && id.length <= 120) out.hunts[id] = w; }
  return out;
}
export const partyIsEmpty = (doc) => !Object.keys(doc.states).length && !Object.keys(doc.hunts).length;
export const stateOf = (doc, slug) => (doc && doc.states[slug]) || { members: [], on: false, units: [] };

/** A copy with one state's part changed. A state with nothing left in it is dropped. */
export function withState(doc, slug, change) {
  const s = { ...stateOf(doc, slug), ...change };
  const states = { ...doc.states, [slug]: s };
  if (!s.members.length && !s.units.length && !s.on) delete states[slug];
  return { ...doc, states };
}
const sameUnit = (a, b) => a.layer === b.layer && a.unit === b.unit;
export function withUnit(doc, slug, unit, on = true) {
  const units = stateOf(doc, slug).units;
  const has = units.some((u) => sameUnit(u, unit));
  if (on === has || (on && units.length >= MAX_UNITS)) return doc;
  return withState(doc, slug, { units: on ? [...units, { layer: unit.layer, unit: unit.unit, who: ids(unit.who) }] : units.filter((u) => !sameUnit(u, unit)) });
}
/** Who a unit is for. Everyone picked is the same as nobody picked: it is for all, also people added later. */
export const withUnitWho = (doc, slug, unit, who) => withState(doc, slug, { units: stateOf(doc, slug).units.map((u) => (sameUnit(u, unit) ? { ...u, who: ids(who) } : u)) });
export function withHuntWho(doc, huntId, who) {
  const hunts = { ...doc.hunts, [huntId]: ids(who) };
  if (!hunts[huntId].length) delete hunts[huntId];
  return { ...doc, hunts };
}
/** Everything with one person taken out. What was kept for them alone is then for everyone. */
export function withoutPerson(doc, id) {
  const drop = (who) => who.filter((x) => x !== id);
  let out = { ...doc, hunts: Object.fromEntries(Object.entries(doc.hunts).map(([k, who]) => [k, drop(who)]).filter(([, who]) => who.length)) };
  for (const [slug, s] of Object.entries(doc.states)) {
    const members = drop(s.members);
    out = withState(out, slug, { members, on: s.on && members.length > 1, units: s.units.map((u) => ({ ...u, who: drop(u.who) })) });
  }
  return out;
}
/** One name on or off in a "who is it for" list. The last name can't be taken off: that would read as everyone. */
export function toggleWho(who, id, all) {
  const now = who.filter((x) => all.includes(x));
  const cur = now.length ? now : all;
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : all.filter((x) => cur.includes(x) || x === id);
  return next.length === all.length ? [] : next.length ? next : cur;
}

/** This browser's record added to the account's: the account's own choices stay, what it doesn't have is added. */
export function mergeParty(account, mine) {
  let out = account;
  for (const [slug, s] of Object.entries(mine.states)) {
    if (!stateOf(out, slug).members.length) out = withState(out, slug, { members: s.members, on: s.on });
    for (const u of s.units) out = withUnit(out, slug, u);
  }
  return { ...out, hunts: { ...mine.hunts, ...out.hunts } };
}

/* --------------------------------------------------------- party rules -- */

/** The people who apply together in a state, in the profile's order. */
export const membersOf = (profile, doc, slug) => { const m = stateOf(doc, slug).members; return huntersOf(profile).filter((h) => isObj(h) && m.includes(h.id)); };
/** True when this state's party rules change what the person shown sees: rules on, two or more in it, and they are one. */
export function partyOn(profile, doc, slug, id) {
  const me = activeHunter(profile, id);
  const list = membersOf(profile, doc, slug);
  return stateOf(doc, slug).on && list.length > 1 && !!me && list.some((h) => h.id === me.id);
}
export const residencyOf = (h, st) => (h.nonresident_alien ? 'NR' : !h.home_state ? '' : h.home_state === st ? 'R' : 'NR');

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/**
 * Where the agency keeps points per license or category (point-types.js): that category's own number, never another's.
 * Asked for the animal alone, only a number all of its categories share. → undefined where points are not kept that way.
 */
function heldByLicense(h, st, id, species, matches) {
  const s = species ? licenseSet(st, id) : null;
  if (!s) return undefined;
  const own = (splitLicensePoints(st, (h.points || {})[st]) || {})[s.id] || {};
  if (id === s.id) return num(own[species]);
  const mine = s.types.filter((x) => matches(x.animal, species)).map((x) => num(own[x.key]));
  if (!mine.length) return undefined;
  return mine.every((n) => n === mine[0]) ? mine[0] : null;
}
/** One person's points under a system id for an animal (or the system's one balance), or null when not entered. */
function heldAt(h, st, id, species, matches) {
  const license = heldByLicense(h, st, id, species, matches);
  if (license !== undefined) return license;
  const v = isObj(h.points) && isObj(h.points[st]) ? h.points[st][id] : undefined;
  if (!isObj(v)) return num(v);
  if (species && num(v[species]) !== null) return v[species];
  // Oregon keeps points per hunt series: buck deer points are never antlerless deer points.
  if (id === 'OR-PREF') { const k = species && Object.keys(v).find((x) => x.toLowerCase() === String(species).toLowerCase()); return k ? num(v[k]) : null; }
  const near = species ? Object.keys(v).filter((k) => matches(k, species) && num(v[k]) !== null) : Object.keys(v).filter((k) => num(v[k]) !== null);
  const vals = [...new Set(near.map((k) => v[k]))];
  return vals.length === 1 ? vals[0] : null; // two different balances: never guess which one is meant
}
/**
 * `refs` from the most exact to the widest: the first one this person has entered. A first ref with no animal is one
 * balance for the whole system. A later one only finds a single number kept for the system, never another animal's points.
 */
export function memberPoints(h, st, refs, matches) {
  for (const [i, [id, species]] of refs.entries()) {
    if (i && !species) { const one = num(((h.points || {})[st] || {})[id]); if (one !== null) return one; continue; }
    const v = heldAt(h, st, id, species, matches);
    if (v !== null) return v;
  }
  return null;
}

/** Nevada takes parties only "for mule deer, antlerless elk and antelope with horns shorter than ears" (its rule's only_for). */
const NEVADA = /mule deer|antlerless|shorter than ears|does?\b/i;
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

/**
 * What a state's party rule does with these members in one drawing.
 *   state    one entry of /data/w/party.json { st, agency, systems: [{ system_id, kind, species, res, rule }] }
 *   ask      { system (id or null for a drawing without points), species, refs: [[id, species]], tags, tagsR, tagsNR, open: { R, NR }, words, points? }
 *   E        the engine's { partyPoints, partyLimit, speciesMatches } (engine/western), handed in
 * → { ok: true, points, exact, note, each } | { ok: false, reason } | { ok: null, reason } when it can't be said.
 */
export function partyResult(state, members, ask, E) {
  const { st, agency } = state;
  const said = (reason) => `${cap(reason.replace(/^the agency\b/, agency))}.`;
  const res = members.map((h) => residencyOf(h, st));
  const lacking = members.filter((h, i) => !res[i]).map((h) => h.name);
  // One member the hunt is closed to keeps the whole party out.
  for (const [r, word] of [['R', 'residents'], ['NR', 'nonresidents']]) {
    const out = members.filter((h, i) => res[i] === r).map((h) => h.name);
    if (members.length > 1 && out.length && ask.open && ask.open[r] === false) return { ok: false, reason: `This hunt is not open to ${word}, so ${andList(out)} can’t be in the party.` };
  }
  // The agency's own tag number for one residency, where a party needs a tag for everyone in it.
  const short = [['R', ask.tagsR, 'resident'], ['NR', ask.tagsNR, 'nonresident']].map(([r, tags, word]) => ({ n: res.filter((x) => x === r).length, tags: num(tags), word })).find((x) => x.tags !== null && x.tags > 0 && x.n > x.tags);
  const tooFew = short && `This hunt has ${short.tags} ${short.word} ${short.tags === 1 ? 'tag' : 'tags'}, and ${short.n} in your party are ${short.word}s. ${agency} needs a tag for everyone in the party.`;
  const sys = ask.system ? state.systems.find((s) => s.system_id === ask.system) : null;
  if (ask.system && !sys) return { ok: null, reason: `HuntPlan has no party rule from ${agency} for these points.` };
  const never = members.length > 1 && !ask.system && state.systems.find((s) => s.no_parties && s.species.some((x) => x === String(ask.species || '').toLowerCase()));
  if (never) return { ok: false, reason: `${agency} takes no party applications for ${never.species.join(' or ')}.` };
  if (st === 'OR' && members.length > 1 && /\bpremium\b/i.test(ask.words || '')) return { ok: false, reason: `${agency} takes no party applications for premium hunts.` };
  if (!ask.system) {
    // No points: only the party's size and who is in it can keep it out.
    const mine = state.systems.filter((s) => s.kind === 'none' && s.rule && s.rule.method !== 'not allowed' && s.species.some((x) => E.speciesMatches(x, ask.species)));
    const rules = mine.filter((s) => s.res === 'both' || res.every((r) => !r || (s.res === 'resident') === (r === 'R')));
    if (!rules.length) return { ok: null, reason: `HuntPlan has no party rule from ${agency} for this drawing.` };
    const no = rules.map((s) => E.partyPoints({ kind: 'none', party_rule: s.rule }, members.map(() => 0), { species: ask.species, tags: ask.tags ?? null, residencies: res.filter(Boolean) })).filter((x) => x.refused);
    if (no.length === rules.length) return { ok: false, reason: said(no[0].reason) };
    // The agency's sizes go animal by animal and leave this one out (Idaho's turkey): nothing is said for it.
    const sizes = (r) => [r.max_group_size, r.max_hunters_by_species].some(isObj);
    if (rules.every((s) => sizes(s.rule) && !E.partyLimit(s.rule, { species: ask.species }))) return { ok: null, noSize: true, reason: `${agency}’s rule in HuntPlan names no party size for ${ask.species}. Check with ${agency} before you apply together.` };
    if (lacking.length && rules.some((s) => s.rule.same_residency_only || s.rule.residents_only)) return { ok: null, reason: `Choose a home state for ${andList(lacking)} first.` };
    // "If the group is larger than the tags, nobody on it can draw": the hunt's own printed number.
    if (rules.every((s) => s.rule.kind === 'all_or_none') && num(ask.tags) !== null && ask.tags > 0 && members.length > ask.tags) return { ok: false, reason: `This hunt has ${ask.tags} ${ask.tags === 1 ? 'tag' : 'tags'}. ${agency} needs a tag for everyone in the party.` };
    if (tooFew && rules.every((s) => s.rule.kind === 'all_or_none')) return { ok: false, reason: tooFew };
    return { ok: true, points: null, each: [] };
  }
  const rule = sys.rule;
  if (!rule) return { ok: null, reason: `HuntPlan has no party rule from ${agency} for these points.` };
  if (rule.only_for && !NEVADA.test(ask.words || ask.species || '')) return { ok: false, reason: `${agency} takes parties only for ${rule.only_for}.` };
  const mixed = new Set(res.filter(Boolean)).size > 1;
  if (rule.only_for && mixed && !/mule deer/i.test(ask.words || ask.species || '')) return { ok: false, reason: `${agency} lets residents and nonresidents share a party for mule deer only.` };
  // `ask.points`: the members' points in another year (party-years.js), in the members' order.
  const each = members.map((h, i) => ({ name: h.name, points: ask.points ? ask.points[i] : memberPoints(h, st, ask.refs, E.speciesMatches) }));
  const r = E.partyPoints({ kind: sys.kind, party_rule: rule }, each.map((x) => x.points), { species: ask.species, tags: ask.tags ?? null, residencies: res.filter(Boolean) });
  if (r.refused) return { ok: false, reason: said(r.reason), each };
  // Everyone draws or no one does. California pairs for elk and pronghorn may be split, so it is not in this list.
  if ((rule.all_or_none || rule.never_more_than_permits || ['OR', 'UT', 'CO'].includes(st)) && num(ask.tags) !== null && ask.tags > 0 && members.length > ask.tags) return { ok: false, reason: `This hunt has ${ask.tags} ${ask.tags === 1 ? 'tag' : 'tags'}. ${agency} needs a tag for everyone in the party.`, each };
  if (tooFew && (rule.all_or_none || rule.never_more_than_permits || ['OR', 'UT', 'CO'].includes(st))) return { ok: false, reason: tooFew, each };
  if (lacking.length) return { ok: null, reason: `Choose a home state for ${andList(lacking)} first.`, each };
  if (sys.res !== 'both' && res.some((x) => (x === 'R') !== (sys.res === 'resident'))) return { ok: null, reason: `These points are for ${sys.res}s only, and ${agency}’s rule doesn’t say how a mixed party counts.`, each };
  const missing = each.filter((x) => x.points === null).map((x) => x.name);
  if (missing.length) return { ok: null, reason: `Enter points for ${andList(missing)} to work out the party’s.`, each, missing };
  if (num(r.points) === null) return { ok: null, reason: r.reason ? `${cap(r.reason)}.` : 'The party’s points can’t be worked out.', each };
  const points = Math.round((r.points_for_figures ?? r.points) * 1e4) / 1e4;
  return { ok: true, points, each, method: rule.method, decimals: rule.decimals ?? null, note: r.half_not_stated ? `The average is ${r.points}. ${agency} doesn’t print which way a half rounds, so HuntPlan uses the lower.` : null };
}

/**
 * The party in every state where its rules are on, for the draw figures (finder-fit.js): { key, states: { ST: { state,
 * members } }, E }, or null. `rules` = /data/w/party.json.
 */
export function partyContext(profile, doc, rules, E, id) {
  const states = {};
  for (const s of Object.values((rules && rules.states) || {})) if (partyOn(profile, doc, s.slug, id)) states[s.st] = { state: s, members: membersOf(profile, doc, s.slug) };
  if (!Object.keys(states).length) return null;
  return { states, E, bySlug: Object.fromEntries(Object.entries(states).map(([st, x]) => [x.state.slug, st])), key: JSON.stringify(Object.entries(states).map(([st, x]) => [st, x.members.map((h) => [h.id, h.home_state, (h.points || {})[st]])])) };
}
