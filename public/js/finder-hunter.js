// Who is hunting, for the Hunt Finder: home state and points. Kept where the Western planner keeps them, so a point
// entered on either page shows on both: the planner's WHP-PROFILE in this browser (hp_western_profile) and, when
// signed in, in the account (PUT /api/profile { western }). The one number set for every state is the finder's own
// (hp_finder_points); the planner has no such box. Only the box a hunter changed is written, the rest is left alone.

import { api } from './lib.js';
import { activeHunter, activeIndex, peopleOf } from './people.js';
import { LOCAL_PROFILE, withPoint } from './western-plan-lib.js';
import { parsePointsKey, pointsKey } from './finder-fit.js';
import { splitLicensePoints } from './point-types.js';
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
 */
export function withHunter(profile, change) {
  const next = JSON.parse(JSON.stringify(profile));
  const h = next.hunters[activeIndex(next)];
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
  const early = []; // changes made before it did: they are made on the account's copy too
  let unsent = false;
  const send = (more = {}) => { clearTimeout(timer); unsent = false; return api('/api/profile', { method: 'PUT', body: { western: profile }, ...more }); };
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (unsent) send({ keepalive: true }); });

  async function write(change) {
    if (!profile || !Array.isArray(profile.hunters) || !profile.hunters.length) {
      const E = await import('/engine/western/index.js'); // only the first time: a new, empty planner profile
      profile = E.createProfile();
      E.addHunter(profile, { name: 'Me', home_state: null, weapons: ['rifle'] });
    }
    profile = withHunter(profile, change);
    writeLocal(LOCAL_PROFILE, profile);
    if (!asked) early.push(change);
    if (signedIn) {
      clearTimeout(timer);
      unsent = true;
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
      await queue; // a change being kept right now is in `early` once this ends
      asked = true;
      if (!r.ok) return null; // the account can't be read, so nothing is written to it either
      signedIn = true;
      if (!r.data || !r.data.western) { if (early.length) send(); return null; }
      profile = r.data.western;
      if (early.length) { for (const c of early) profile = withHunter(profile, c); writeLocal(LOCAL_PROFILE, profile); send(); }
      return hunterFrom(profile);
    },
    save(change) {
      if (change.pts !== undefined) writeLocal(allPointsKey(profile), { pts: change.pts });
      if (change.home !== undefined || change.held || change.prefs) queue = queue.then(() => write(change)).catch(() => {});
      return queue; // the party's own points are read again once these are kept
    },
  };
}
