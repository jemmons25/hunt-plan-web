// /api/profile (session required) — hunter profiles for the account holder,
// spouse, children, family and partners (spec §20–21).
//   GET                    → { profiles: [Profile] }
//   PUT { profiles: [...] } → { profiles: [Profile] }   replaces the whole list
// Profile = { id, name, relationship, residency, homeState, age, points,
//             species, weapons, statesApplied, desiredDrawPct, budget,
//             vacationDays, longShotTolerance, annualHunt, createdAt, updatedAt }
// Send an existing `id` to keep that profile (and its Five-Year plan); omit it to
// create one. Profiles left out of the list are deleted along with their plans.
//
// The Western planner (/plan/) keeps one more profile per account: the WHP-PROFILE the app repo's planner engine
// reads (hunters in the party, home states, weapons, points in every state's own point systems, parties,
// preferences, saved hunts). Table western_profiles (migrations/0003_western_profiles.sql).
//   GET                    → { profiles, western: WHP-PROFILE | null, westernUpdatedAt }
//   PUT { western }         → stores it (strictly checked: functions/_lib/western-profile.js); `western: null`
//                             deletes it. `profiles` may be sent too; without `profiles` the hunter profiles are
//                             left as they are.
//   PUT { western, baseVersion } → the same, only while `baseVersion` (the westernUpdatedAt last read, null for none) is
//                             still the stored one; else nothing is changed: 409 { code: 'changed_elsewhere', western,
//                             westernUpdatedAt } with the newer record. `profiles` can't be sent in the same request.
import { uuid } from '../_lib/crypto.js';
import { getDb, iso, now, parseJsonColumn } from '../_lib/db.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { LIMITS, rateLimit } from '../_lib/ratelimit.js';
import { requireSession } from '../_lib/session.js';
import { STATE_SLUGS } from '../_lib/states.js';
import { changedElsewhere, readBaseVersion, readRecord, saveFrom, saveStatement } from '../_lib/versioned.js';
import * as v from '../_lib/validate.js';
import { cleanWesternProfile } from '../_lib/western-profile.js';

export const MAX_PROFILES = 20;

// Bucket for this endpoint (kept here so the shared table in _lib/ratelimit.js needs no edit).
Object.assign(LIMITS, { 'profile-write': LIMITS['profile-write'] || { limit: 60, windowSec: 600 } });
const RELATIONSHIPS = ['self', 'spouse', 'child', 'family', 'partner', 'other'];
const TOLERANCE = ['low', 'medium', 'high'];
const HOME_STATE_RE = /^[A-Za-z][A-Za-z -]{0,39}$/;

// Points are either flat { [species]: n } or per state { [stateSlug]: { [species]: n } }
// (the account UI stores them per state). Values are whole numbers 0–99.
function cleanPointValue(value, field, depth) {
  if (depth === 0 && value && typeof value === 'object' && !Array.isArray(value)) {
    return cleanPointMap(value, field, 1);
  }
  return v.integer(value, field, { min: 0, max: 99 });
}

function cleanPointMap(value, field, depth = 0) {
  const obj = v.plainObject(value, field);
  const keys = Object.keys(obj);
  if (keys.length > 100) throw new HttpError(400, `${field} has too many entries`, { field: 'points' });
  const out = {};
  for (const k of keys) {
    const key = v.string(k, field, { max: 60 });
    out[key] = cleanPointValue(obj[k], `${field}.${key}`, depth);
  }
  return out;
}

export function cleanProfile(p, index) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new HttpError(400, `profiles[${index}] must be an object`, { field: 'profiles' });
  // Home state: a state slug (e.g. "oregon"), a postal code, or "other".
  const homeState = v.string(p.homeState, 'homeState', { max: 40, required: false });
  if (homeState && !HOME_STATE_RE.test(homeState)) throw new HttpError(400, 'homeState is not a valid state', { field: 'homeState' });
  return {
    id: typeof p.id === 'string' ? p.id : null,
    name: v.string(p.name, 'name', { max: 80 }),
    residency: v.oneOf(p.residency ?? 'resident', 'residency', ['resident', 'nonresident']),
    homeState: homeState || null,
    points: cleanPointMap(p.points, 'points'),
    prefs: {
      relationship: v.oneOf(p.relationship, 'relationship', RELATIONSHIPS, { required: false }),
      age: v.integer(p.age, 'age', { min: 0, max: 120, required: false }),
      species: v.stringArray(p.species, 'species', { maxItems: 30 }),
      weapons: v.stringArray(p.weapons, 'weapons', { maxItems: 10 }),
      statesApplied: v.stringArray(p.statesApplied, 'statesApplied', { maxItems: STATE_SLUGS.length, allowed: STATE_SLUGS }),
      desiredDrawPct: v.number(p.desiredDrawPct, 'desiredDrawPct', { min: 0, max: 100 }),
      budget: v.number(p.budget, 'budget', { min: 0, max: 1_000_000 }),
      vacationDays: v.integer(p.vacationDays, 'vacationDays', { min: 0, max: 366, required: false }),
      longShotTolerance: v.oneOf(p.longShotTolerance, 'longShotTolerance', TOLERANCE, { required: false }),
      annualHunt: p.annualHunt == null ? null : Boolean(p.annualHunt),
    },
  };
}

function out(row) {
  const prefs = parseJsonColumn(row.prefs, {});
  return {
    id: row.id,
    name: row.name,
    residency: row.residency,
    homeState: row.home_state,
    points: parseJsonColumn(row.points, {}),
    relationship: prefs.relationship ?? null,
    age: prefs.age ?? null,
    species: prefs.species ?? [],
    weapons: prefs.weapons ?? [],
    statesApplied: prefs.statesApplied ?? [],
    desiredDrawPct: prefs.desiredDrawPct ?? null,
    budget: prefs.budget ?? null,
    vacationDays: prefs.vacationDays ?? null,
    longShotTolerance: prefs.longShotTolerance ?? null,
    annualHunt: prefs.annualHunt ?? null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

async function list(db, userId) {
  const { results } = await db
    .prepare('SELECT * FROM hunter_profiles WHERE user_id = ? ORDER BY position, created_at')
    .bind(userId)
    .all();
  return results.map(out);
}

async function westernOf(db, userId) {
  const { data, version } = await readRecord(db, 'western_profiles', userId);
  return { western: data, westernUpdatedAt: version };
}

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    const db = getDb(context.env);
    return json({ profiles: await list(db, user.id), ...(await westernOf(db, user.id)) });
  },

  async PUT(context) {
    const { user } = await requireSession(context);
    // Each PUT writes up to ~200 KB to D1; a cap per account keeps a script from burning the database's writes.
    await rateLimit(context, 'profile-write', user.id);
    const db = getDb(context.env);
    const body = await readJson(context.request, 160 * 1024);
    const hasWestern = Object.prototype.hasOwnProperty.call(body, 'western');
    const hasProfiles = body.profiles !== undefined;
    if ((hasProfiles || !hasWestern) && !Array.isArray(body.profiles)) throw new HttpError(400, 'profiles must be a list', { field: 'profiles' });
    if (hasProfiles && body.profiles.length > MAX_PROFILES) throw new HttpError(400, `At most ${MAX_PROFILES} hunter profiles`, { field: 'profiles' });
    // Check everything before writing anything, then write in one batch: a bad hunter profile must not leave a
    // new Western profile stored (or the other way round).
    const profiles = hasProfiles ? body.profiles.map(cleanProfile) : null;
    const western = hasWestern && body.western !== null ? cleanWesternProfile(body.western) : null;
    const base = hasWestern ? readBaseVersion(body) : undefined;
    if (base !== undefined && hasProfiles) throw new HttpError(400, 'Send western with baseVersion on its own', { field: 'baseVersion' });
    const stmts = [];
    const t = now();
    if (base !== undefined) {
      const r = await saveFrom(db, 'western_profiles', user.id, western, t, base);
      if (!r.ok) return changedElsewhere({ western: r.data, westernUpdatedAt: r.version });
      return json({ profiles: await list(db, user.id), western, westernUpdatedAt: r.version });
    }
    if (hasWestern) stmts.push(saveStatement(db, 'western_profiles', user.id, western, t));
    if (!profiles) {
      // The version of this very save, never one another device made a moment later.
      const [done] = await db.batch(stmts);
      return json({ profiles: await list(db, user.id), western, westernUpdatedAt: western ? iso(done.results[0].updated_at) : null });
    }

    const { results } = await db.prepare('SELECT id FROM hunter_profiles WHERE user_id = ?').bind(user.id).all();
    const owned = new Set(results.map((r) => r.id));
    const keep = new Set();
    profiles.forEach((p, position) => {
      // Only ids this user already owns are honoured; anything else becomes a new profile.
      const id = p.id && owned.has(p.id) && !keep.has(p.id) ? p.id : uuid();
      keep.add(id);
      const points = JSON.stringify(p.points);
      const prefs = JSON.stringify(p.prefs);
      if (owned.has(id)) {
        stmts.push(
          db
            .prepare('UPDATE hunter_profiles SET name = ?, residency = ?, home_state = ?, points = ?, prefs = ?, position = ?, updated_at = ? WHERE id = ? AND user_id = ?')
            .bind(p.name, p.residency, p.homeState, points, prefs, position, t, id, user.id),
        );
      } else {
        stmts.push(
          db
            .prepare('INSERT INTO hunter_profiles (id, user_id, name, residency, home_state, points, prefs, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(id, user.id, p.name, p.residency, p.homeState, points, prefs, position, t, t),
        );
      }
    });
    for (const id of owned) {
      if (!keep.has(id)) {
        stmts.push(db.prepare('DELETE FROM plans WHERE user_id = ? AND profile_id = ?').bind(user.id, id));
        stmts.push(db.prepare('DELETE FROM hunter_profiles WHERE id = ? AND user_id = ?').bind(id, user.id));
      }
    }
    if (stmts.length) await db.batch(stmts);
    return json({ profiles: await list(db, user.id), ...(await westernOf(db, user.id)) });
  },
});
