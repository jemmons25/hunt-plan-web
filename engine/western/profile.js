// Copied from jemmons25/ORHUNTPLAN planner/profile.js at b246335290f9444cbc4357bdd4eca1b1beee21bd by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Hunters, their points in every state (in each state's own point systems), party groups, preferences and
// saved hunts. Plain JSON: device storage is the app's job. Import and export as a text code in the style of
// Oregon's ORHP-POINTS message, prefixed WHP-PROFILE.
import { STATES, WEAPONS, BIG_GAME_GROUPS, toNumber } from './normalize.js';
import { STRATEGY_KEYS } from './strategies.js';

export const PROFILE_FORMAT = 'WHP-PROFILE';
export const PROFILE_VERSION = 1;
export const CERTAINTY_STYLES = ['Conservative 90%+', 'Moderate 75%+', 'Aggressive 40%+']; // Oregon's AI_CERTAINTY_STYLES
export const HUNT_STYLES = ['trophy', 'opportunity', 'balanced'];

let idCounter = 0;
function newId(prefix) {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function defaultPreferences() {
  return {
    species: [], // species groups or the state's own species words
    months: [], // 1-12
    style: 'balanced', // trophy | opportunity | balanced
    certainty: 'Moderate 75%+',
    budget_per_year: null, // US dollars, all states together
    travel: { states: [], avoid_states: [], max_states_per_year: null },
    strategy: 'Balanced 5-Year',
  };
}

export function createProfile(init = {}) {
  return {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    hunters: [],
    parties: [],
    preferences: { ...defaultPreferences(), ...(init.preferences || {}) },
    saved_hunts: [],
    updated_utc: init.updated_utc || new Date().toISOString(),
  };
}

function cleanName(name, index) {
  const n = String(name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60);
  return n || `Hunter ${index + 1}`;
}

/**
 * Points: { <ST>: { <system_id>: number | { <species>: number, _all?: number } } }.
 * A state with no points (Idaho, New Mexico) simply has no entry; the planner says "no points" from that
 * state's planner.json, never from the profile.
 */
export function cleanPoints(points, problems = [], where = 'points') {
  const out = {};
  if (!points || typeof points !== 'object') return out;
  for (const [stRaw, systems] of Object.entries(points)) {
    const st = String(stRaw).toUpperCase();
    if (!STATES.includes(st)) { problems.push(`${where}: unknown state "${stRaw}"`); continue; }
    if (!systems || typeof systems !== 'object') continue;
    const s = {};
    for (const [sys, val] of Object.entries(systems)) {
      if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(sys)) { problems.push(`${where}.${st}: bad system id "${sys}"`); continue; }
      const one = (v, w) => {
        const n = toNumber(v);
        if (n === null || n < 0 || n > 99 || Math.round(n * 1000) !== n * 1000) { problems.push(`${w}: points must be a number from 0 to 99`); return null; }
        return n;
      };
      if (typeof val === 'object' && val !== null) {
        const per = {};
        for (const [sp, v] of Object.entries(val)) {
          const n = one(v, `${where}.${st}.${sys}.${sp}`);
          if (n !== null) per[String(sp).toLowerCase().slice(0, 60)] = n;
        }
        if (Object.keys(per).length) s[sys] = per;
      } else {
        const n = one(val, `${where}.${st}.${sys}`);
        if (n !== null) s[sys] = n;
      }
    }
    if (Object.keys(s).length) out[st] = s;
  }
  return out;
}

export function cleanHunter(h, index = 0, problems = []) {
  const where = `hunters[${index}]`;
  const home = String(h.home_state || '').toUpperCase();
  if (home && !/^[A-Z]{2}$/.test(home)) problems.push(`${where}: home_state must be a two-letter state code`);
  const weapons = [...new Set((Array.isArray(h.weapons) ? h.weapons : []).map((w) => String(w).toLowerCase()))];
  const badW = weapons.filter((w) => !WEAPONS.includes(w));
  if (badW.length) problems.push(`${where}: unknown weapon ${badW.join(', ')} (use ${WEAPONS.join(', ')})`);
  const age = toNumber(h.age);
  if (h.age !== undefined && h.age !== null && h.age !== '' && (age === null || age < 0 || age > 120)) problems.push(`${where}: age must be a number`);
  const pastDraws = (Array.isArray(h.past_draws) ? h.past_draws : []).map((p) => ({
    state: String(p.state || '').toUpperCase(), species: String(p.species || '').toLowerCase(), year: toNumber(p.year),
    draw_id: p.draw_id || null, hunt_id: p.hunt_id || null, harvested: p.harvested === true,
  })).filter((p) => STATES.includes(p.state) && p.year);
  return {
    id: String(h.id || newId('h')),
    name: cleanName(h.name, index),
    home_state: home || null,
    age: age,
    youth: h.youth === true, // the state's own youth ages are checked per hunt (hunts.youth), never assumed here
    // Not a U.S. citizen: a nonresident in every state, and the state's nonresident-alien prices where printed (Alaska).
    nonresident_alien: h.nonresident_alien === true,
    weapons: weapons.filter((w) => WEAPONS.includes(w)),
    points: cleanPoints(h.points, problems, `${where}.points`),
    past_draws: pastDraws,
  };
}

export function addHunter(profile, hunter) {
  const problems = [];
  const h = cleanHunter(hunter, profile.hunters.length, problems);
  if (problems.length) throw new Error(problems.join('; '));
  profile.hunters.push(h);
  touch(profile);
  return h;
}

export function updateHunter(profile, id, changes) {
  const i = profile.hunters.findIndex((h) => h.id === id);
  if (i < 0) throw new Error(`No hunter ${id}`);
  const problems = [];
  const h = cleanHunter({ ...profile.hunters[i], ...changes, id }, i, problems);
  if (problems.length) throw new Error(problems.join('; '));
  profile.hunters[i] = h;
  touch(profile);
  return h;
}

/** Set one hunter's points in one state's system (for one species, or the whole system with species null). */
export function setPoints(profile, hunterId, state, systemId, value, species = null) {
  const h = profile.hunters.find((x) => x.id === hunterId);
  if (!h) throw new Error(`No hunter ${hunterId}`);
  const st = String(state).toUpperCase();
  const pts = JSON.parse(JSON.stringify(h.points || {}));
  pts[st] = pts[st] || {};
  if (species) {
    const cur = typeof pts[st][systemId] === 'object' && pts[st][systemId] !== null ? pts[st][systemId] : {};
    cur[String(species).toLowerCase()] = value;
    pts[st][systemId] = cur;
  } else pts[st][systemId] = value;
  const problems = [];
  const clean = cleanPoints(pts, problems, `hunter ${h.name}`);
  if (problems.length) throw new Error(problems.join('; '));
  h.points = clean;
  touch(profile);
  return h;
}

export function addParty(profile, { name, hunter_ids, note = null }) {
  const ids = (hunter_ids || []).filter((id) => profile.hunters.some((h) => h.id === id));
  if (ids.length < 2) throw new Error('A party needs at least two hunters from this profile');
  const p = { id: newId('p'), name: cleanName(name, profile.parties.length).replace(/^Hunter/, 'Party'), hunter_ids: ids, note };
  profile.parties.push(p);
  touch(profile);
  return p;
}

export function setPreferences(profile, prefs) {
  const problems = [];
  profile.preferences = cleanPreferences({ ...profile.preferences, ...prefs }, problems);
  if (problems.length) throw new Error(problems.join('; '));
  touch(profile);
  return profile.preferences;
}

export function cleanPreferences(p, problems = []) {
  const d = defaultPreferences();
  const out = { ...d, ...(p || {}) };
  out.species = [...new Set((out.species || []).map((s) => String(s).toLowerCase()))];
  out.months = [...new Set((out.months || []).map(Number).filter((m) => m >= 1 && m <= 12))].sort((a, b) => a - b);
  if (!HUNT_STYLES.includes(out.style)) { problems.push(`preferences.style must be ${HUNT_STYLES.join(', ')}`); out.style = d.style; }
  if (!CERTAINTY_STYLES.includes(out.certainty)) { problems.push(`preferences.certainty must be one of ${CERTAINTY_STYLES.join(', ')}`); out.certainty = d.certainty; }
  const b = toNumber(out.budget_per_year);
  out.budget_per_year = out.budget_per_year === null || out.budget_per_year === undefined || out.budget_per_year === '' ? null : b;
  if (out.budget_per_year !== null && (b === null || b < 0)) { problems.push('preferences.budget_per_year must be a number of dollars'); out.budget_per_year = null; }
  const t = out.travel || {};
  out.travel = {
    states: [...new Set((t.states || []).map((s) => String(s).toUpperCase()).filter((s) => STATES.includes(s)))],
    avoid_states: [...new Set((t.avoid_states || []).map((s) => String(s).toUpperCase()).filter((s) => STATES.includes(s)))],
    max_states_per_year: toNumber(t.max_states_per_year),
  };
  if (!STRATEGY_KEYS.includes(out.strategy)) { problems.push(`preferences.strategy must be one of ${STRATEGY_KEYS.join(', ')}`); out.strategy = d.strategy; }
  return out;
}

// Saved hunts (Oregon's target hunts, across states) -------------------------------------------------------

export function saveHunt(profile, { record_id, hunter_ids = [], note = null, rank = null }) {
  const m = String(record_id || '').match(/^([A-Z]{2}):/);
  if (!m || !STATES.includes(m[1])) throw new Error('record_id must start with the state code, e.g. "MT:410-21:elk"');
  const existing = profile.saved_hunts.find((s) => s.record_id === record_id);
  if (existing) {
    existing.hunter_ids = [...new Set([...existing.hunter_ids, ...hunter_ids])];
    if (note !== null) existing.note = note;
    if (rank !== null) existing.rank = rank;
    touch(profile);
    return existing;
  }
  const s = { record_id, state: m[1], hunter_ids: hunter_ids.filter((id) => profile.hunters.some((h) => h.id === id)), note, rank, saved_utc: new Date().toISOString() };
  profile.saved_hunts.push(s);
  touch(profile);
  return s;
}

export function unsaveHunt(profile, recordId) {
  const n = profile.saved_hunts.length;
  profile.saved_hunts = profile.saved_hunts.filter((s) => s.record_id !== recordId);
  touch(profile);
  return n !== profile.saved_hunts.length;
}

function touch(profile) {
  profile.updated_utc = new Date().toISOString();
}

// Validation, import and export --------------------------------------------------------------------------

/** Checks and cleans a profile object. Returns { profile, problems }. */
export function validateProfile(raw) {
  const problems = [];
  if (!raw || typeof raw !== 'object') return { profile: null, problems: ['not a profile object'] };
  if (raw.format && raw.format !== PROFILE_FORMAT) problems.push(`format must be ${PROFILE_FORMAT}`);
  if (raw.version && Number(raw.version) > PROFILE_VERSION) problems.push(`made by a newer version (${raw.version}); this engine reads version ${PROFILE_VERSION}`);
  const hunters = (Array.isArray(raw.hunters) ? raw.hunters : []).map((h, i) => cleanHunter(h || {}, i, problems));
  const ids = new Set();
  for (const h of hunters) { if (ids.has(h.id)) problems.push(`two hunters share the id ${h.id}`); ids.add(h.id); }
  const parties = (Array.isArray(raw.parties) ? raw.parties : []).map((p, i) => {
    const hid = (p.hunter_ids || []).filter((id) => ids.has(id));
    if (hid.length !== (p.hunter_ids || []).length) problems.push(`parties[${i}]: names a hunter not in this profile`);
    return { id: String(p.id || newId('p')), name: cleanName(p.name, i), hunter_ids: hid, note: p.note || null };
  });
  const saved = (Array.isArray(raw.saved_hunts) ? raw.saved_hunts : []).map((s, i) => {
    const m = String(s.record_id || '').match(/^([A-Z]{2}):/);
    if (!m || !STATES.includes(m[1])) { problems.push(`saved_hunts[${i}]: record_id must start with a state code`); return null; }
    return { record_id: String(s.record_id), state: m[1], hunter_ids: (s.hunter_ids || []).filter((id) => ids.has(id)), note: s.note || null, rank: toNumber(s.rank), saved_utc: s.saved_utc || null };
  }).filter(Boolean);
  const preferences = cleanPreferences(raw.preferences || {}, problems);
  return { profile: { format: PROFILE_FORMAT, version: PROFILE_VERSION, hunters, parties, preferences, saved_hunts: saved, updated_utc: raw.updated_utc || new Date().toISOString() }, problems };
}

// FNV-1a, so a code cut short when copied from a message is caught instead of read wrongly.
function checksum(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** The text a hunter sends to another phone or the website (same shape as Oregon's ORHP-POINTS message). */
export function exportProfileCode(profile, { appName = 'Western HuntPlan' } = {}) {
  const { profile: clean, problems } = validateProfile(profile);
  if (problems.length) throw new Error(`Profile has problems: ${problems.join('; ')}`);
  const payload = { type: PROFILE_FORMAT, version: PROFILE_VERSION, hunters: clean.hunters, parties: clean.parties, preferences: clean.preferences, saved_hunts: clean.saved_hunts };
  const body = encodeURIComponent(JSON.stringify(payload));
  return [
    `${appName} Profile`,
    `Copy this text, then open ${appName} > My Points > Import.`,
    `${PROFILE_FORMAT}:${checksum(body)}:${body}`,
  ].join('\n');
}

/** Reads a WHP-PROFILE code from any text (a pasted message). Throws plain-words errors. */
export function importProfileCode(text) {
  const raw = String(text || '').trim();
  const m = raw.match(/WHP-PROFILE:([0-9a-z]+):([^\s]+)/);
  if (!m) {
    if (/ORHP-POINTS:/.test(raw)) throw new Error('This is an Oregon HuntPlan points code (ORHP-POINTS). Use importOregonPointsCode for it.');
    throw new Error('No Western HuntPlan profile code (WHP-PROFILE) found.');
  }
  if (checksum(m[2]) !== m[1]) throw new Error('The profile code is incomplete or changed (its check does not match). Copy the whole message again.');
  let decoded;
  try { decoded = JSON.parse(decodeURIComponent(m[2])); } catch (e) { throw new Error('The profile code could not be read.'); }
  if (!decoded || decoded.type !== PROFILE_FORMAT || !Array.isArray(decoded.hunters)) throw new Error('This is not a valid Western HuntPlan profile code.');
  const { profile, problems } = validateProfile({ ...decoded, format: PROFILE_FORMAT });
  if (problems.length) throw new Error(`The profile code has problems: ${problems.join('; ')}`);
  if (!profile.hunters.length) throw new Error('No hunters were found in that profile code.');
  return profile;
}

/**
 * Oregon's own ORHP-POINTS code, read the way Oregon reads it (oregon/App.js parsePointsShareText), so the
 * Oregon points carry into the Western profile. The points stay under Oregon's own keys ("OR": {"ODFW-PREF": {...}}).
 */
export function importOregonPointsCode(text, { systemId = 'OR-PREF' } = {}) {
  const m = String(text || '').match(/ORHP-POINTS:([^\s]+)/);
  if (!m) throw new Error('No Oregon HuntPlan points code found.');
  let decoded;
  try { decoded = JSON.parse(decodeURIComponent(m[1])); } catch (e) { throw new Error('The points code could not be read.'); }
  if (!decoded || !Array.isArray(decoded.hunters)) throw new Error('This is not a valid Oregon HuntPlan points message.');
  const KEY_TO_SPECIES = { buckDeer: 'buck deer', elk: 'elk', pronghorn: 'pronghorn', antlerlessDeer: 'antlerless deer', springBear: 'spring bear', bighornSheep: 'bighorn sheep', rockyMountainGoat: 'rocky mountain goat' };
  return decoded.hunters.map((h, i) => {
    const per = {};
    for (const [k, sp] of Object.entries(KEY_TO_SPECIES)) { const n = toNumber(h.points && h.points[k]); if (n !== null) per[sp] = n; }
    return cleanHunter({ name: h.name, home_state: null, weapons: [], points: { OR: { [systemId]: per } } }, i);
  });
}

export function hunterById(profile, id) {
  return profile.hunters.find((h) => h.id === id) || null;
}

export function partyMembers(profile, partyId) {
  const p = profile.parties.find((x) => x.id === partyId);
  return p ? p.hunter_ids.map((id) => hunterById(profile, id)).filter(Boolean) : [];
}

export const SPECIES_CHOICES = BIG_GAME_GROUPS;
