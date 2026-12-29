// /api/party (session required): what an account keeps for each state on My Points (public/js/people.js).
//   GET            → { party: Party | null, updatedAt }
//   PUT { party, baseVersion? }  → { party, updatedAt }   replaces it. With `baseVersion` (the updatedAt last read, null for
//                    none) only when that is still the stored one; else 409 { code: 'changed_elsewhere', party, updatedAt }
// Party = { version: 1, states: { <slug>: { members: [hunterId], on, units: [{ layer, unit, who: [hunterId] }] } },
//           hunts: { <saved hunt id>: [hunterId] } }. An empty `who` means everyone. Table party_prefs (migration 0006).
import { getDb, iso, now } from '../_lib/db.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { LIMITS, rateLimit } from '../_lib/ratelimit.js';
import { requireSession } from '../_lib/session.js';
import { STATE_SLUGS } from '../_lib/states.js';
import { changedElsewhere, readBaseVersion, readRecord, saveFrom, saveStatement } from '../_lib/versioned.js';

Object.assign(LIMITS, { 'party-write': LIMITS['party-write'] || { limit: 120, windowSec: 600 } });

const MAX = { people: 12, units: 60, hunts: 1000, bytes: 120 * 1024 };
const ID = /^[A-Za-z0-9_.:-]{1,80}$/;
const LAYER = /^[a-z][a-z-]{0,39}$/;
const HUNT = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,119}$/;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL = /[\u0000-\u001f\u007f]/;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const bad = (message) => new HttpError(400, message, { field: 'party', code: 'invalid_party' });

function idList(v, where) {
  if (!Array.isArray(v) || v.length > MAX.people || v.some((x) => typeof x !== 'string' || !ID.test(x))) throw bad(`${where} must be a list of people`);
  return [...new Set(v)];
}
function onlyKeys(o, keys, where) {
  if (!isObj(o)) throw bad(`${where} must be an object`);
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw bad(`${where} has a field that is not known`);
}

export function cleanParty(p) {
  onlyKeys(p, ['version', 'states', 'hunts'], 'party');
  if (p.version !== 1) throw bad('party.version is not known');
  const out = { version: 1, states: {}, hunts: {} };
  if (!isObj(p.states) || !isObj(p.hunts)) throw bad('party.states and party.hunts must be objects');
  for (const [slug, s] of Object.entries(p.states)) {
    if (!STATE_SLUGS.includes(slug)) throw bad('party.states has a state that is not known');
    onlyKeys(s, ['members', 'on', 'units'], `party.states.${slug}`);
    if (typeof s.on !== 'boolean') throw bad(`party.states.${slug}.on must be true or false`);
    if (!Array.isArray(s.units) || s.units.length > MAX.units) throw bad(`party.states.${slug} keeps up to ${MAX.units} units`);
    const units = s.units.map((u) => {
      onlyKeys(u, ['layer', 'unit', 'who'], 'a unit');
      if (typeof u.layer !== 'string' || !LAYER.test(u.layer)) throw bad('a unit’s map is not valid');
      if (typeof u.unit !== 'string' || !u.unit || u.unit.length > 120 || CONTROL.test(u.unit)) throw bad('a unit is not valid');
      return { layer: u.layer, unit: u.unit, who: idList(u.who, 'a unit’s people') };
    });
    out.states[slug] = { members: idList(s.members, `party.states.${slug}.members`), on: s.on, units };
  }
  const hunts = Object.entries(p.hunts);
  if (hunts.length > MAX.hunts) throw bad(`party.hunts keeps up to ${MAX.hunts} hunts`);
  for (const [id, who] of hunts) {
    if (!HUNT.test(id) || RESERVED.has(id)) throw bad('party.hunts has a hunt that is not valid');
    out.hunts[id] = idList(who, 'a hunt’s people');
  }
  return out;
}

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    const { data, version } = await readRecord(getDb(context.env), 'party_prefs', user.id);
    return json({ party: data, updatedAt: version });
  },

  async PUT(context) {
    const { user } = await requireSession(context);
    await rateLimit(context, 'party-write', user.id);
    const body = await readJson(context.request, MAX.bytes);
    const party = cleanParty(body && body.party);
    const base = readBaseVersion(body);
    const db = getDb(context.env);
    if (base === undefined) {
      const row = await saveStatement(db, 'party_prefs', user.id, party, now()).first();
      return json({ party, updatedAt: iso(row.updated_at) });
    }
    const r = await saveFrom(db, 'party_prefs', user.id, party, now(), base);
    return r.ok ? json({ party, updatedAt: r.version }) : changedElsewhere({ party: r.data, updatedAt: r.version });
  },
});
