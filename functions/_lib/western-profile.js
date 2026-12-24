// Strict validation of a Western planner profile (WHP-PROFILE, the app repo's planner engine format:
// engine/western/profile.js) before it is stored in D1 (migrations/0003_western_profiles.sql, PUT /api/profile).
//
// Two steps: (1) the shape is checked here, key by key, with hard limits on every list and string, so nothing
// unexpected or oversized is stored; (2) the engine's own validateProfile reads it, and any problem it reports is
// a 400 (the stored profile is the engine's cleaned copy).
import { validateProfile, PROFILE_FORMAT, PROFILE_VERSION, CERTAINTY_STYLES, HUNT_STYLES } from '../../engine/western/profile.js';
import { STRATEGY_KEYS } from '../../engine/western/strategies.js';
import { STATES, WEAPONS } from '../../engine/western/normalize.js';
import { HttpError } from './http.js';

export const WESTERN_LIMITS = Object.freeze({ hunters: 12, parties: 6, saved: 200, pastDraws: 50, statesWithPoints: 15, systemsPerState: 25, speciesPerSystem: 40, species: 30, maxBytes: 64 * 1024 });

const bad = (where, message) => new HttpError(400, `western.${where}: ${message}`, { field: 'western', code: 'invalid_western_profile' });
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const CONTROL = /[\u0000-\u001f\u007f]/;
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const SYSTEM_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
// Object keys taken from the request are never one of these (they would reach Object.prototype paths in copies).
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function keysOnly(obj, allowed, where) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) throw bad(where, `unknown field "${String(k).slice(0, 40)}"`);
}
function str(v, where, { max = 80, nullable = true, re = null } = {}) {
  if (v === undefined || v === null) { if (nullable) return; throw bad(where, 'is required'); }
  if (typeof v !== 'string') throw bad(where, 'must be text');
  if (v.length > max) throw bad(where, `must be at most ${max} characters`);
  if (CONTROL.test(v)) throw bad(where, 'contains invalid characters');
  if (re && !re.test(v)) throw bad(where, 'is not valid');
}
function num(v, where, { min, max, nullable = true, int = false } = {}) {
  if (v === undefined || v === null || v === '') { if (nullable) return; throw bad(where, 'is required'); }
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (int && !Number.isInteger(v))) throw bad(where, `must be a ${int ? 'whole ' : ''}number from ${min} to ${max}`);
}
function bool(v, where) {
  if (v !== undefined && v !== null && typeof v !== 'boolean') throw bad(where, 'must be true or false');
}
function list(v, where, max) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw bad(where, 'must be a list');
  if (v.length > max) throw bad(where, `has more than ${max} items`);
  return v;
}

function checkPoints(points, where) {
  if (points === undefined || points === null) return;
  if (!isObj(points)) throw bad(where, 'must be an object');
  const states = Object.keys(points);
  if (states.length > WESTERN_LIMITS.statesWithPoints) throw bad(where, 'has too many states');
  for (const st of states) {
    if (!STATES.includes(st)) throw bad(`${where}.${String(st).slice(0, 10)}`, 'is not a planner state');
    const systems = points[st];
    if (!isObj(systems)) throw bad(`${where}.${st}`, 'must be an object');
    const ids = Object.keys(systems);
    if (ids.length > WESTERN_LIMITS.systemsPerState) throw bad(`${where}.${st}`, 'has too many point systems');
    for (const id of ids) {
      if (!SYSTEM_RE.test(id) || RESERVED_KEYS.has(id)) throw bad(`${where}.${st}`, 'has a point system id that is not valid');
      const val = systems[id];
      if (isObj(val)) {
        const sp = Object.keys(val);
        if (sp.length > WESTERN_LIMITS.speciesPerSystem) throw bad(`${where}.${st}.${id}`, 'has too many species');
        for (const s of sp) {
          str(s, `${where}.${st}.${id} species`, { max: 60, nullable: false });
          if (RESERVED_KEYS.has(s)) throw bad(`${where}.${st}.${id}`, 'has a species name that is not valid');
          num(val[s], `${where}.${st}.${id}.${s.slice(0, 30)}`, { min: 0, max: 99, nullable: false });
        }
      } else num(val, `${where}.${st}.${id}`, { min: 0, max: 99, nullable: false });
    }
  }
}

/** Checks a WHP-PROFILE object strictly and returns the engine's cleaned copy. Throws HttpError(400). */
export function cleanWesternProfile(raw) {
  if (!isObj(raw)) throw bad('profile', 'must be an object');
  keysOnly(raw, ['format', 'type', 'version', 'hunters', 'parties', 'preferences', 'saved_hunts', 'updated_utc'], 'profile');
  if (raw.format !== undefined && raw.format !== PROFILE_FORMAT) throw bad('format', `must be ${PROFILE_FORMAT}`);
  if (raw.type !== undefined && raw.type !== PROFILE_FORMAT) throw bad('type', `must be ${PROFILE_FORMAT}`);
  if (raw.version !== undefined && raw.version !== PROFILE_VERSION) throw bad('version', `must be ${PROFILE_VERSION}`);
  str(raw.updated_utc, 'updated_utc', { max: 40 });

  const hunters = list(raw.hunters, 'hunters', WESTERN_LIMITS.hunters);
  hunters.forEach((h, i) => {
    const w = `hunters[${i}]`;
    if (!isObj(h)) throw bad(w, 'must be an object');
    keysOnly(h, ['id', 'name', 'home_state', 'age', 'youth', 'nonresident_alien', 'weapons', 'points', 'past_draws'], w);
    str(h.id, `${w}.id`, { re: ID_RE });
    str(h.name, `${w}.name`, { max: 60 });
    str(h.home_state, `${w}.home_state`, { max: 2, re: /^[A-Za-z]{2}$/ });
    num(h.age, `${w}.age`, { min: 0, max: 120, int: true });
    bool(h.youth, `${w}.youth`);
    bool(h.nonresident_alien, `${w}.nonresident_alien`);
    for (const [j, x] of list(h.weapons, `${w}.weapons`, WEAPONS.length).entries()) {
      if (typeof x !== 'string' || !WEAPONS.includes(x.toLowerCase())) throw bad(`${w}.weapons[${j}]`, `must be one of ${WEAPONS.join(', ')}`);
    }
    checkPoints(h.points, `${w}.points`);
    list(h.past_draws, `${w}.past_draws`, WESTERN_LIMITS.pastDraws).forEach((p, j) => {
      const pw = `${w}.past_draws[${j}]`;
      if (!isObj(p)) throw bad(pw, 'must be an object');
      keysOnly(p, ['state', 'species', 'year', 'draw_id', 'hunt_id', 'harvested'], pw);
      str(p.state, `${pw}.state`, { max: 2, nullable: false, re: /^[A-Za-z]{2}$/ });
      str(p.species, `${pw}.species`, { max: 60 });
      num(p.year, `${pw}.year`, { min: 1950, max: 2100, int: true, nullable: false });
      str(p.draw_id, `${pw}.draw_id`, { max: 120 });
      str(p.hunt_id, `${pw}.hunt_id`, { max: 120 });
      bool(p.harvested, `${pw}.harvested`);
    });
  });
  const ids = new Set(hunters.map((h) => h.id).filter(Boolean));
  list(raw.parties, 'parties', WESTERN_LIMITS.parties).forEach((p, i) => {
    const w = `parties[${i}]`;
    if (!isObj(p)) throw bad(w, 'must be an object');
    keysOnly(p, ['id', 'name', 'hunter_ids', 'note'], w);
    str(p.id, `${w}.id`, { re: ID_RE });
    str(p.name, `${w}.name`, { max: 60 });
    str(p.note, `${w}.note`, { max: 500 });
    const members = list(p.hunter_ids, `${w}.hunter_ids`, WESTERN_LIMITS.hunters);
    for (const m of members) { str(m, `${w}.hunter_ids`, { re: ID_RE, nullable: false }); if (!ids.has(m)) throw bad(w, 'names a hunter not in this profile'); }
    if (members.length < 2) throw bad(w, 'needs at least two hunters');
  });
  const prefs = raw.preferences;
  if (prefs !== undefined && prefs !== null) {
    if (!isObj(prefs)) throw bad('preferences', 'must be an object');
    keysOnly(prefs, ['species', 'months', 'style', 'certainty', 'budget_per_year', 'travel', 'strategy'], 'preferences');
    for (const s of list(prefs.species, 'preferences.species', WESTERN_LIMITS.species)) str(s, 'preferences.species', { max: 60, nullable: false });
    for (const m of list(prefs.months, 'preferences.months', 12)) num(m, 'preferences.months', { min: 1, max: 12, int: true, nullable: false });
    if (prefs.style !== undefined && !HUNT_STYLES.includes(prefs.style)) throw bad('preferences.style', `must be ${HUNT_STYLES.join(', ')}`);
    if (prefs.certainty !== undefined && !CERTAINTY_STYLES.includes(prefs.certainty)) throw bad('preferences.certainty', `must be one of ${CERTAINTY_STYLES.join(', ')}`);
    if (prefs.strategy !== undefined && !STRATEGY_KEYS.includes(prefs.strategy)) throw bad('preferences.strategy', `must be one of ${STRATEGY_KEYS.join(', ')}`);
    num(prefs.budget_per_year, 'preferences.budget_per_year', { min: 0, max: 1_000_000 });
    if (prefs.travel !== undefined && prefs.travel !== null) {
      if (!isObj(prefs.travel)) throw bad('preferences.travel', 'must be an object');
      keysOnly(prefs.travel, ['states', 'avoid_states', 'max_states_per_year'], 'preferences.travel');
      for (const k of ['states', 'avoid_states']) for (const s of list(prefs.travel[k], `preferences.travel.${k}`, STATES.length)) {
        if (typeof s !== 'string' || !STATES.includes(s.toUpperCase())) throw bad(`preferences.travel.${k}`, 'names a state the planner does not cover');
      }
      num(prefs.travel.max_states_per_year, 'preferences.travel.max_states_per_year', { min: 0, max: STATES.length, int: true });
    }
  }
  list(raw.saved_hunts, 'saved_hunts', WESTERN_LIMITS.saved).forEach((s, i) => {
    const w = `saved_hunts[${i}]`;
    if (!isObj(s)) throw bad(w, 'must be an object');
    keysOnly(s, ['record_id', 'state', 'hunter_ids', 'note', 'rank', 'saved_utc'], w);
    str(s.record_id, `${w}.record_id`, { max: 200, nullable: false, re: /^[A-Z]{2}:/ });
    str(s.state, `${w}.state`, { max: 2 });
    for (const m of list(s.hunter_ids, `${w}.hunter_ids`, WESTERN_LIMITS.hunters)) str(m, `${w}.hunter_ids`, { re: ID_RE, nullable: false });
    str(s.note, `${w}.note`, { max: 500 });
    num(s.rank, `${w}.rank`, { min: 0, max: 10_000 });
    str(s.saved_utc, `${w}.saved_utc`, { max: 40 });
  });

  let result;
  try {
    result = validateProfile({ ...raw, format: PROFILE_FORMAT });
  } catch {
    throw bad('profile', 'could not be read');
  }
  if (result.problems.length) throw new HttpError(400, `western: ${result.problems.slice(0, 5).join('; ')}`, { field: 'western', code: 'invalid_western_profile' });
  const clean = { ...result.profile, updated_utc: typeof raw.updated_utc === 'string' ? raw.updated_utc : result.profile.updated_utc };
  if (JSON.stringify(clean).length > WESTERN_LIMITS.maxBytes) throw bad('profile', 'is too large');
  return clean;
}
