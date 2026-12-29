// The hunter's home state, animals and points for /dashboard/ and /points/. They live where the Western planner and the
// Hunt Explorer keep them: the person being shown (people.js, the first hunter until someone else is picked) and the species of the planner's profile (hp_western_profile, format
// WHP-PROFILE) in this browser and, when signed in, in the account (PUT /api/profile { western }).
//
// Reading never changes anything. A change is made on a copy of the stored profile and touches only that field, so
// other hunters, parties, saved hunts and settings stay. A profile this version can't read is never overwritten without
// a copy of it being kept first (BACKUP); one written by a newer version is not written at all.
import { activeHunter, activeIndex } from './people.js';
import { inLicenseOrder, licenseLabel, residentsOnly, splitLicensePoints } from './point-types.js';
import { UNSENT_PROFILE, createSync, forPerson, mergeProfile, sharePerson } from './two-devices.js';
import { LOCAL_PROFILE, MAX_HUNTERS, SAME_POINTS, pointInputs, sameNames, withPoint } from './western-plan-lib.js';

export const BACKUP = 'hp_western_profile_backup';
export const LOCAL_STATES = 'hp_dash_states';
const FORMAT = 'WHP-PROFILE';
const VERSION = 1;
const copy = (x) => JSON.parse(JSON.stringify(x));
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/** The animals offered first, in the planner's own group words. */
export const ANIMALS = [['deer', 'Deer'], ['elk', 'Elk'], ['pronghorn', 'Pronghorn'], ['moose', 'Moose'], ['bighorn sheep', 'Bighorn sheep'], ['mountain goat', 'Mountain goat'], ['bear', 'Bear'], ['turkey', 'Turkey'], ['bison', 'Bison'], ['mountain lion', 'Mountain lion'], ['javelina', 'Javelina']];

/**
 * What a stored text holds: { status, profile }. 'empty' (nothing stored), 'ok', 'newer' (made by a newer version: shown
 * but never written) or 'broken' (not a profile: a copy is kept before anything is written).
 */
export function readStored(text) {
  if (text === null || text === undefined || text === '' || text === 'null') return { status: 'empty', profile: null };
  let v;
  try { v = typeof text === 'string' ? JSON.parse(text) : text; } catch { return { status: 'broken', profile: null }; }
  if (!isObj(v) || (v.format && v.format !== FORMAT)) return { status: 'broken', profile: null };
  if (Number(v.version) > VERSION) return { status: 'newer', profile: v };
  if (v.hunters !== undefined && !Array.isArray(v.hunters)) return { status: 'broken', profile: null };
  return { status: 'ok', profile: v };
}

/** { home, species, points } of the person shown; every missing part reads as "not entered". */
export function choicesOf(profile) {
  const h = activeHunter(profile) || {};
  const prefs = (profile && isObj(profile.preferences) && profile.preferences) || {};
  return {
    home: /^[A-Z]{2}$/.test(h.home_state || '') ? h.home_state : '',
    species: Array.isArray(prefs.species) ? prefs.species.filter((s) => typeof s === 'string') : [],
    points: isObj(h.points) ? h.points : {},
    nra: h.nonresident_alien === true,
  };
}

/** True once a hunter has told us enough for a useful dashboard. */
export const isSetUp = (c) => !!c.home && c.species.length > 0;

/**
 * The profile with a change made: { home, species, point: { st, system, species, value } }. `species` replaces the
 * animals offered on this page and keeps any other the planner holds (doves, ducks). `blank` makes a new planner profile.
 * People: `name` renames the person shown, `add` { id, name } puts one more in, `remove` (an id) takes one out, with their
 * place in the planner's parties and hunts. The last person is never removed. `who` (an id) is the person changed; without
 * it, the one shown.
 */
export function withChoices(profile, change, blank) {
  const next = profile ? copy(profile) : blank();
  if (!Array.isArray(next.hunters)) next.hunters = [];
  if (!isObj(next.hunters[0])) next.hunters[0] = blank().hunters[0];
  const h = next.hunters[activeIndex(next, change.who)];
  if (change.name) h.name = change.name;
  if (change.add && next.hunters.length < MAX_HUNTERS && !next.hunters.some((x) => x.id && x.id === change.add.id)) next.hunters.push({ ...blank().hunters[0], ...change.add });
  if (change.remove && next.hunters.length > 1) {
    const stays = (id) => id !== change.remove;
    next.hunters = next.hunters.filter((x) => stays(x.id));
    if (Array.isArray(next.parties)) next.parties = next.parties.map((p) => ({ ...p, hunter_ids: (p.hunter_ids || []).filter(stays) })).filter((p) => p.hunter_ids.length > 1);
    // A hunt planned for this person alone goes too: an empty list would mean everyone.
    if (Array.isArray(next.saved_hunts)) next.saved_hunts = next.saved_hunts.filter((s) => !(s.hunter_ids || []).length || s.hunter_ids.some(stays)).map((s) => ({ ...s, hunter_ids: (s.hunter_ids || []).filter(stays) }));
  }
  if (change.home !== undefined) h.home_state = change.home || null;
  if (change.species) {
    if (!isObj(next.preferences)) next.preferences = blank().preferences;
    const offered = new Set(ANIMALS.map(([k]) => k));
    const kept = (Array.isArray(next.preferences.species) ? next.preferences.species : []).filter((s) => !offered.has(s));
    next.preferences.species = [...new Set([...change.species, ...kept])];
  }
  if (change.point) { const p = change.point; h.points = withPoint(h.points, p.st, p.system, p.species || null, p.value); }
  next.updated_utc = new Date().toISOString();
  return next;
}

/**
 * The home state and points of My Points as a hunter of the Five-Year Plan and the account page, whose states are
 * [{ slug, st?, name, hasPoints, species }] and whose points are { oregon: { Elk: 3 } }. Null when there is nothing to use.
 */
export function hunterFromMyPoints(profile, states) {
  const c = choicesOf(profile);
  const codes = { oregon: 'OR', idaho: 'ID' };
  const points = {};
  for (const s of states) {
    if (!s.hasPoints) continue;
    const held = Object.values(c.points[codes[s.slug]] || {}).filter(isObj);
    for (const sp of s.species || []) {
      const v = held.map((x) => x[sp.toLowerCase()]).find((x) => Number.isInteger(x) && x >= 0);
      if (v !== undefined) (points[s.slug] ||= {})[sp] = v;
    }
  }
  if (!c.home && !Object.keys(points).length) return null;
  const home = states.find((s) => codes[s.slug] === c.home);
  const h = activeHunter(profile) || {};
  const homeState = home ? home.slug : c.home ? 'other' : null;
  return { name: typeof h.name === 'string' && h.name.trim() ? h.name.trim() : 'Me', homeState, residency: home ? 'resident' : 'nonresident', points };
}

/** Points typed for a hunter: '' (blank) or a whole number 0-99, the same limits as My Points. Never changed for them. */
export function readWholePoints(text, bad = false) {
  const t = String(text ?? '').trim();
  if (t === '' && !bad) return { ok: true, value: null };
  if (!/^\d{1,2}$/.test(t)) return { ok: false, error: 'Points must be a whole number from 0 to 99. Leave the box blank if you don’t know.' };
  return { ok: true, value: Number(t) };
}

/** 'R', 'NR', or '' while the home state is not entered. */
export const residencyIn = (c, st) => (c.nra ? 'NR' : !c.home ? '' : c.home === st ? 'R' : 'NR');

/** The states to follow: the ones picked, else home, the planner's states and every state with points; else all. */
export function statesToFollow(c, all, picked, planner) {
  const known = (list) => (Array.isArray(list) ? list.filter((s) => all.some((x) => x.slug === s)) : []);
  if (known(picked).length) return known(picked);
  const own = all.filter((s) => s.st === c.home || c.points[s.st] || known(planner).includes(s.slug)).map((s) => s.slug);
  return own.length ? own : all.map((s) => s.slug);
}

/** The point boxes for one state: [{ system, species, value, sameName? }]. With no home state, every system is shown. */
export function boxesFor(state, c, wanted, matches, today) {
  const covers = (sys) => !sys.only || !wanted.length || sys.only.some((s) => wanted.some((w) => matches(s, w)));
  const meta = { st: state.st, planner: { point_systems: state.systems.filter(covers) } };
  const res = residencyIn(c, state.st);
  const lists = (res ? [res] : ['R', 'NR']).map((r) => pointInputs(meta, { points: c.points }, r, wanted, matches, today));
  const seen = new Set();
  const all = lists.flat().filter((x) => { const k = `${x.system.system_id}|${x.species}`; return !seen.has(k) && seen.add(k); });
  // One balance for the whole system, but the planner may hold it once per animal: show it when they agree.
  for (const x of all) {
    const v = (c.points[state.st] || {})[x.system.system_id];
    if (x.species === null && x.value === null && isObj(v)) { const n = [...new Set(Object.values(v))]; if (n.length === 1 && typeof n[0] === 'number') x.value = n[0]; }
  }
  return sameNames(all);
}

/** Points held, by state: [{ slug, name, items: [{ label, value }] }], only what was entered. */
export function pointsHeld(states, c) {
  return states.map((s) => {
    const mine = isObj(c.points[s.st]) ? splitLicensePoints(s.st, c.points[s.st]) : {};
    const items = Object.entries(mine).flatMap(([id, v]) => {
      const main = (SAME_POINTS[s.st] || {})[id];
      if (main && mine[main] !== undefined) return []; // the same points, kept for a second draw
      const sys = s.systems.find((x) => x.system_id === id);
      const kind = sys ? sys.label || sys.agency_name : '';
      const twice = (sp) => s.systems.filter((x) => (x.applies_to.species || []).includes(sp)).length > 1;
      return isObj(v) ? inLicenseOrder(id, Object.entries(v)).filter(([sp]) => residencyIn(c, s.st) !== 'NR' || !residentsOnly(id, sp)).map(([sp, n]) => ({ label: licenseLabel(id, sp) || (twice(sp) && kind ? `${sp}, ${kind.toLowerCase()}` : sp), value: n })) : [{ label: kind || id, value: v }];
    }).filter((x) => typeof x.value === 'number');
    return { slug: s.slug, name: s.name, items };
  }).filter((s) => s.items.length);
}

/** The people of `from` with a home state or points of their own who are not in `into` (by id, or by name and home state). */
export function newPeople(from, into) {
  const list = (p) => (p && Array.isArray(p.hunters) ? p.hunters.filter(isObj) : []);
  const name = (h) => String(h.name || '').trim().toLowerCase();
  const said = (h) => /^[A-Z]{2}$/.test(h.home_state || '') || (isObj(h.points) && Object.values(h.points).some((x) => isObj(x) && Object.keys(x).length));
  return list(from).filter((h) => said(h) && !list(into).some((x) => (x.id && x.id === h.id) || (name(x) === name(h) && x.home_state === h.home_state && JSON.stringify(x.points || {}) === JSON.stringify(h.points || {}))));
}

/* ------------------------------------------------------------------ store -- */

/**
 * The one place that reads and writes. `io` = { get, set (localStorage), account: { load, save } | null, blank }.
 * account.load() → { ok, western, version }; a failed load means nothing is ever written to the account.
 * account.save(profile, leaving, version) → lib.js api()'s answer. When another device saved in between, this one's changes
 * are made again on the newer profile (two-devices.js).
 */
export function createStore(io) {
  let stored = readStored(io.get(LOCAL_PROFILE));
  let account = false;
  let timer = null;
  const sync = createSync({
    put: (western, version, leaving) => io.account.save(western, leaving, version),
    from: (d) => ({ record: d.western, version: d.westernUpdatedAt }),
    get: () => stored.profile,
    set: (p) => { stored = readStored(p); io.set(LOCAL_PROFILE, JSON.stringify(p)); },
    merge: mergeProfile,
    kept: { key: UNSENT_PROFILE, read: io.get, write: io.set, ours: (box, there) => sharePerson(box.base, there) },
  });
  /** A change as it is made again on another device's profile: only what it really changed, for the person it was made for. */
  function again(change, before, after) {
    const was = choicesOf(before);
    const c = { ...change, who: (activeHunter(before) || activeHunter(after) || {}).id };
    if (c.home === was.home) delete c.home;
    const offered = was.species.filter((x) => ANIMALS.some(([k]) => k === x));
    if (c.species && c.species.length === offered.length && c.species.every((x) => offered.includes(x))) delete c.species;
    const make = (p) => withChoices(p, c, io.blank);
    return (there) => (c.name || c.home !== undefined || c.point ? forPerson(there, stored.profile, c.who, make) : make(there));
  }
  return {
    status: () => stored.status,
    choices: () => choicesOf(stored.profile),
    profile: () => stored.profile,
    signedIn: () => account,
    /** The account's profile is the newer truth on every device; without one there, this browser's is used. */
    async connect() {
      if (!io.account) return { ok: true };
      const r = await io.account.load();
      if (!r.ok) return r;
      account = true;
      if (r.western) {
        stored = readStored(r.western);
        const now = sync.open(stored.status === 'ok' ? stored.profile : null, r.version);
        if (now) stored = { status: 'ok', profile: now };
        if (sync.waiting()) sync.push(); // what the last page could not send
        // The hunt pages and the header read this browser's copy. An older copy of the same people is brought up to date;
        // people entered here before signing in are left alone.
        const here = readStored(io.get(LOCAL_PROFILE));
        const first = (p) => p && Array.isArray(p.hunters) && p.hunters[0] && p.hunters[0].id;
        const others = stored.status === 'ok' && here.status === 'ok' ? newPeople(here.profile, stored.profile) : [];
        if (stored.status === 'ok' && (here.status === 'empty' || (here.status === 'ok' && first(here.profile) && first(here.profile) === first(stored.profile)) || (here.status === 'ok' && !others.length))) io.set(LOCAL_PROFILE, JSON.stringify(stored.profile));
        // People entered here before signing in are only offered: a copy is kept, because the next change writes over this browser's.
        else if (others.length) { io.set(BACKUP, String(io.get(LOCAL_PROFILE))); return { ok: true, others }; }
      } else if (stored.status === 'ok' && newPeople(stored.profile, null).length) {
        // Nothing in the account yet: what was entered here before signing in goes there now, not at the next change.
        const [mine, text] = [stored.profile, String(io.get(LOCAL_PROFILE))];
        sync.open(null, r.version);
        const sent = await sync.push(true);
        // Another device made one a moment ago: it is used, and the people entered here are offered as above.
        const others = sent.conflict ? newPeople(mine, stored.profile) : [];
        if (others.length) { io.set(BACKUP, text); return { ok: true, others }; }
      } else sync.open(null, r.version);
      return { ok: true };
    },
    /** Saves here at once, and in the account soon after. onSaved({ where, ok, error }) hears about both. */
    change(change, onSaved = () => {}) {
      if (!account) stored = readStored(io.get(LOCAL_PROFILE)); // another tab may have changed it
      if (stored.status === 'newer') { onSaved({ where: 'browser', ok: false, error: 'Your saved profile was made by a newer version of HuntPlan. Reload the page and try again.' }); return false; }
      if (stored.status === 'broken') io.set(BACKUP, String(io.get(LOCAL_PROFILE)));
      const before = stored.profile;
      const next = withChoices(before, change, io.blank);
      stored = { status: 'ok', profile: next };
      const ok = io.set(LOCAL_PROFILE, JSON.stringify(next));
      onSaved({ where: 'browser', ok, error: ok ? null : 'This browser blocks saving, so your entries last only until you leave this page.' });
      if (account) {
        sync.add(again(change, before, next));
        clearTimeout(timer);
        timer = setTimeout(() => sync.push().then((r) => onSaved({ where: 'account', ok: r.ok, error: r.error })), 500);
      }
      return true;
    },
    flush() { clearTimeout(timer); return sync.leave(); },
  };
}
