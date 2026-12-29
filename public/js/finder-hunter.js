// Who is hunting, for the Hunt Finder: home state and points. Kept where the Western planner keeps them, so a point
// entered on either page shows on both: the planner's WHP-PROFILE in this browser (hp_western_profile) and, when
// signed in, in the account (PUT /api/profile { western }). The one number set for every state is the finder's own
// (hp_finder_points); the planner has no such box. Only the box a hunter changed is written, the rest is left alone.

import { api } from './lib.js';
import { activeHunter, activeIndex, peopleOf } from './people.js';
import { LOCAL_PROFILE, withPoint } from './western-plan-lib.js';
import { parsePointsKey, pointsKey } from './finder-fit.js';
import { splitLicensePoints } from './point-types.js';
import { UNSENT_PROFILE, createSync, forPerson, mergeProfile, sharePerson } from './two-devices.js';
import { BIG_GAME_GROUPS } from './finder-core.js';

/** Where the one number for every state is kept: the first person's in the old place, anyone else's under their own id. */
export function allPointsKey(profile, id) {
  const i = activeIndex(profile, id);
  return i > 0 ? `hp_finder_points.${profile.hunters[i].id}` : 'hp_finder_points';
}
const readLocal = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const writeLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

/** { home, held } of the person shown (people.js) in a WHP-PROFILE. */
export function hunterFrom(profile, id) {
  const h = activeHunter(profile, id);
  if (!h) return null;
  const held = {};
  for (const [st, systems] of Object.entries(h.points || {})) {
    for (const [id, v] of Object.entries(splitLicensePoints(st, systems || {}))) {
      if (typeof v === 'number') held[pointsKey(st, id)] = String(v);
      else for (const [species, n] of Object.entries(v || {})) if (typeof n === 'number') held[pointsKey(st, id, species)] = String(n);
    }
  }
  return { home: h.home_state || '', held };
}

/**
 * The profile with one hunter's changes made: { home } and { held: { key: '5' | '' } } ('' clears, never zero).
 * { prefs: { species, budget, states } } is everyone's: the animals, yearly budget and states (postal codes) picked.
 * `who` is the person it is for; without it, the one shown.
 */
export function withHunter(profile, change) {
  const next = JSON.parse(JSON.stringify(profile));
  const h = next.hunters[activeIndex(next, change.who)];
  if (change.home !== undefined) h.home_state = change.home || null;
  if (change.prefs) {
    const { species, budget, states } = change.prefs;
    const was = next.preferences || {};
    next.preferences = {
      ...was,
      // The birds and small game picked in the planner stay: /start/ only asks about big game.
      ...(species ? { species: [...species, ...(was.species || []).filter((g) => !BIG_GAME_GROUPS.includes(g))] } : {}),
      ...(budget !== undefined ? { budget_per_year: budget } : {}),
      ...(states ? { travel: { ...(was.travel || {}), states } } : {}),
    };
  }
  for (const [key, v] of Object.entries(change.held || {})) {
    const k = parsePointsKey(key);
    if (k) h.points = withPoint(h.points, k.st, k.system, k.species || null, v);
  }
  next.updated_utc = new Date().toISOString();
  return next;
}

export function createHunterStore() {
  let profile = readLocal(LOCAL_PROFILE);
  let signedIn = false;
  let timer = null;
  let queue = Promise.resolve();
  let asked = false; // the account has answered, or can't
  const sync = createSync({
    // Changes made before the account answered wait in here too: they are made on its copy.
    put: (western, baseVersion, leaving) => api('/api/profile', { method: 'PUT', body: { western, baseVersion }, keepalive: !!leaving }),
    from: (d) => ({ record: d.western, version: d.westernUpdatedAt }),
    get: () => profile,
    set: (p) => { profile = p; writeLocal(LOCAL_PROFILE, p); },
    merge: mergeProfile,
    kept: { key: UNSENT_PROFILE, read: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, write: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } }, ours: (box, there) => sharePerson(box.base, there) },
  });
  const send = () => { clearTimeout(timer); return sync.push(); };
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (signedIn) sync.leave(); });

  async function write(change) {
    if (!profile || !Array.isArray(profile.hunters) || !profile.hunters.length) {
      const E = await import('/engine/western/index.js'); // only the first time: a new, empty planner profile
      profile = E.createProfile();
      E.addHunter(profile, { name: 'Me', home_state: null, weapons: ['rifle'] });
    }
    change = { ...change, who: (activeHunter(profile) || {}).id };
    profile = withHunter(profile, change);
    writeLocal(LOCAL_PROFILE, profile);
    if (asked && !signedIn) return;
    const live = asked;
    const { who } = change;
    // Before the account has answered this may be someone entered here before signing in: then it is for the person shown.
    const theirs = (there) => (change.home !== undefined || !!change.held) && (live || !there.hunters.length || sharePerson(profile, there));
    sync.add((there) => (theirs(there) ? forPerson(there, profile, who, (p) => withHunter(p, change)) : withHunter(there, change)));
    if (signedIn) {
      clearTimeout(timer);
      timer = setTimeout(send, 1200);
    }
  }

  return {
    profile: () => profile,
    read(id) {
      const all = readLocal(allPointsKey(profile, id));
      return { home: '', held: {}, ...(hunterFrom(profile, id) || {}), pts: all && /^\d{1,2}(\.\d{1,3})?$/.test(String(all.pts)) ? String(all.pts) : '' };
    },
    /**
     * True when the hunter in a page's address is one of the people entered here. Pages write who they are for into their
     * own address, so on a reload or the Back button it is not someone else's link: the person shown now is used.
     * `states` = the postal codes a page can name; a home elsewhere is written as "nonresident" there.
     */
    isOurs(link, states = null) {
      const flat = (w) => JSON.stringify([w.pts === '' ? '' : Number(w.pts), Object.entries(w.held || {}).filter(([, v]) => v !== '' && v !== null).map(([k, v]) => [k, Number(v)]).sort()]);
      const people = peopleOf(profile);
      return (people.length ? people : [{ id: undefined }]).map((p) => this.read(p.id)).some((w) => flat(w) === flat(link)
        && (w.home === link.home || (!!states && !link.home && link.res === 'nonresident' && !!w.home && !states.includes(w.home))));
    },
    /** Signed in: the account's profile, when it has one (it is the newer truth on every device). */
    async account() {
      const r = await api('/api/profile');
      await queue; // a change being kept right now is waiting in `sync` once this ends
      asked = true;
      if (!r.ok) { sync.drop(); return null; } // the account can't be read, so nothing is written to it either
      signedIn = true;
      const there = sync.open((r.data && r.data.western) || null, r.data ? r.data.westernUpdatedAt : undefined);
      if (there) profile = there;
      if (sync.waiting()) { writeLocal(LOCAL_PROFILE, profile); send(); }
      if (!there) return null;
      return hunterFrom(profile);
    },
    /** Signed in to an account with nobody in it yet: the people entered in this browser go with it. */
    carry() {
      if (!signedIn || !profile || !(profile.hunters || []).length || sync.waiting()) return;
      sync.add((there) => (there && (there.hunters || []).length ? there : profile));
      send();
    },
    save(change) {
      if (change.pts !== undefined) writeLocal(allPointsKey(profile), { pts: change.pts });
      if (change.home !== undefined || change.held || change.prefs) queue = queue.then(() => write(change)).catch(() => {});
      return queue; // the party's own points are read again once these are kept
    },
  };
}
