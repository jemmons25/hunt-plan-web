// Two devices (or tabs) signed in to one account. Each one names the version of the record it last read when it saves. If
// another device saved in between, the account changes nothing and answers with the newer record (409 changed_elsewhere);
// this device's own unsent changes are then made again on that one and sent once more. No DOM: tests/two-devices.test.mjs.
import { splitLicensePoints } from './point-types.js';

export const UNSENT_PROFILE = 'hp_unsent_profile';
export const UNSENT_PARTY = 'hp_unsent_party';
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* --------------------------------------------------------------- merging -- */

const keyOf = (x) => (isObj(x) ? x.id ?? x.record_id ?? (x.layer && x.unit ? `${x.layer}|${x.unit}` : JSON.stringify(x)) : JSON.stringify(x));
const byKey = (list) => new Map((Array.isArray(list) ? list : []).map((x) => [keyOf(x), x]));

/**
 * What `mine` and `theirs` each changed since `base`, together. Changed by both: mine when `mineWins`, else theirs.
 * Lists go entry by entry (people by id, hunts by record id). Something one side removed and the other changed counts as
 * changed by both.
 */
export function merge3(base, mine, theirs, mineWins = true) {
  if (same(mine, base) || same(mine, theirs)) return theirs;
  if (same(theirs, base)) return mine;
  const both = (is) => [mine, theirs].some(is) && [mine, theirs].every((x) => x === undefined || is(x));
  if (both(isObj)) {
    // Emptied on one side (its last point box cleared) is not a wish to clear what the other side just put in.
    const [b, m, t] = [isObj(base) ? base : {}, mine || {}, theirs || {}];
    const out = {};
    for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) {
      const v = merge3(b[k], m[k], t[k], mineWins);
      if (v !== undefined) out[k] = v;
    }
    return Object.keys(out).length || (mine && theirs) ? out : undefined;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const [b, m, t] = [byKey(base), byKey(mine), byKey(theirs)];
    const out = [];
    for (const k of new Set([...t.keys(), ...m.keys()])) {
      if (m.has(k) && t.has(k)) out.push(merge3(b.get(k), m.get(k), t.get(k), mineWins));
      else {
        const [left, stays] = m.has(k) ? [m.get(k), mineWins] : [t.get(k), !mineWins];
        if (!b.has(k) || (stays && !same(left, b.get(k)))) out.push(left);
      }
    }
    return out;
  }
  return mineWins ? mine : theirs;
}

/** merge3 for a WHP-PROFILE: per person and per point box. Parties and hunts never name someone who is gone. */
export function mergeProfile(base, mine, theirs, mineWins = true) {
  const all = [base, mine, theirs].map((p) => copy(p) || {});
  // One number for a whole system and one per category are the same points: compared in one form.
  const split = new Set(all.flatMap((p) => (p.hunters || []).flatMap((h) => Object.entries(h.points || {}).filter(([, s]) => Object.keys(s || {}).some((id) => /\.TYPE$/.test(id))).map(([st]) => st))));
  for (const p of all) for (const h of p.hunters || []) for (const st of split) if (h.points && h.points[st]) h.points[st] = splitLicensePoints(st, h.points[st]);
  const out = merge3(...all, mineWins);
  const here = new Set((out.hunters || []).map((h) => h.id));
  const stays = (id) => here.has(id);
  if (out.parties) out.parties = out.parties.map((p) => ({ ...p, hunter_ids: (p.hunter_ids || []).filter(stays) })).filter((p) => p.hunter_ids.length > 1);
  // A hunt planned only for someone who is gone goes too: an empty list would mean everyone.
  if (out.saved_hunts) out.saved_hunts = out.saved_hunts.filter((s) => !(s.hunter_ids || []).length || s.hunter_ids.some(stays)).map((s) => ({ ...s, hunter_ids: (s.hunter_ids || []).filter(stays) }));
  return out;
}

/**
 * `apply(profile)` on another device's record, for the person it was meant for, never for whoever stands first there.
 * Someone the other device removed is put back as this one has them, so what was typed is not lost.
 */
export function forPerson(there, mine, who, apply) {
  const has = (p) => ((p && p.hunters) || []).find((h) => isObj(h) && h.id === who);
  if (!who || has(there)) return apply(there);
  const person = has(mine);
  if (!person) return there; // this device took them out afterwards
  return apply({ ...there, hunters: [...(there.hunters || []), copy(person)] });
}

/** Two WHP-PROFILEs of one account share a person: ids are made at random. */
export const sharePerson = (a, b) => ((a && a.hunters) || []).some((h) => h.id && ((b && b.hunters) || []).some((x) => x.id === h.id));

/* --------------------------------------------------------------- sending -- */

/**
 * Keeps one record in step with the account.
 *   put(record, baseVersion, leaving)  → what lib.js api() answers. baseVersion undefined = the server gave none.
 *   from(data)                         → { record, version } out of an answer
 *   get() / set(record)                → this device's copy
 *   merge(base, mine, theirs, mineWins), kept: { key, read(key), write(key, text), ours(box, record) }
 * Changes the account has not confirmed are also kept in this browser, so one that could not be sent (the page closed just
 * as another device saved) is made on the next page; there a box the account has changed since stays as the account has it.
 */
export function createSync({ put, from, get, set, merge, kept }) {
  const token = Math.random().toString(36).slice(2);
  let version;
  let base = null;
  let opened = false;
  let pending = [];
  let line = Promise.resolve();
  let away = null; // { sent, done } of a save made while leaving

  const readBox = () => { try { return JSON.parse(kept.read(kept.key)) || null; } catch { return null; } };
  function keep() {
    if (!opened) return;
    if (pending.length) kept.write(kept.key, JSON.stringify({ token, base, mine: get(), ...(kept.who ? { who: kept.who } : {}) }));
    else { const box = readBox(); if (box && box.token === token) kept.write(kept.key, ''); }
  }
  const replay = (there) => pending.reduce((r, fn) => fn(r), copy(there));

  async function once(leaving) {
    const sent = new Set(pending);
    const record = copy(get());
    const r = await put(record, version, leaving);
    const now = from((r && r.data) || {});
    if (r.ok) {
      if (!version || !now.version || now.version > version) { version = now.version; base = record; }
      pending = pending.filter((fn) => !sent.has(fn));
      keep();
      return r;
    }
    if (r.status !== 409 || !r.data || r.data.code !== 'changed_elsewhere') return r;
    if (!version || !now.version || now.version >= version) {
      const next = now.record ? replay(now.record) : get();
      version = now.version ?? null;
      base = copy(now.record) || null;
      set(next);
      keep();
    }
    return { ...r, conflict: true };
  }
  async function send(leaving, force) {
    if (!pending.length && !force) return { ok: true };
    const r = await once(leaving);
    if (!r.conflict || (force && !pending.length)) return r;
    return pending.length ? once(leaving) : { ok: true };
  }

  return {
    /** The account's record as just read. → the record to show: with what this browser could not send before, if any. */
    open(record, v) {
      version = v;
      base = copy(record) || null;
      opened = true;
      const box = readBox();
      if (record && box && box.token !== token && box.base && box.mine && kept.ours(box, record)) {
        const again = (there) => merge(box.base, box.mine, there, false);
        if (!same(again(record), record)) {
          pending.unshift(again);
          kept.write(kept.key, JSON.stringify({ ...box, token })); // this page's now, to clear once the account has it
        } else kept.write(kept.key, '');
      }
      return record && pending.length ? replay(record) : record;
    },
    /** `fn(record)` → the record with a change made. Call it after this device's own copy has the change. */
    add(fn) { pending.push(fn); keep(); },
    /** The account can't be used: nothing is sent. */
    drop() { pending = []; },
    waiting: () => pending.length > 0,
    base: () => base,
    /** One save at a time. `force` sends the record also when no change is waiting. */
    push(force = false) { const r = line.then(() => send(false, force)); line = r.catch(() => {}); return r; },
    /** The page is being left or hidden: sent at once, not behind a save that may never end. */
    leave() {
      if (!pending.length) return Promise.resolve({ ok: true });
      if (away && pending.every((fn) => away.sent.has(fn))) return away.done;
      const now = { sent: new Set(pending), done: null };
      away = now;
      now.done = send(true).finally(() => { if (away === now) away = null; });
      return now.done;
    },
  };
}
