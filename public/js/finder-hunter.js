// Who is hunting, for the Hunt Finder: home state and points. Kept where the Western planner keeps them, so a point
// entered on either page shows on both: the planner's WHP-PROFILE in this browser (hp_western_profile) and, when
// signed in, in the account (PUT /api/profile { western }). The one number set for every state is the finder's own
// (hp_finder_points); the planner has no such box. Only the box a hunter changed is written, the rest is left alone.

import { api } from './lib.js';
import { LOCAL_PROFILE, withPoint } from './western-plan-lib.js';
import { parsePointsKey, pointsKey } from './finder-fit.js';
import { splitLicensePoints } from './point-types.js';

const LOCAL_ALL = 'hp_finder_points';
const readLocal = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const writeLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

/** { home, held } from a WHP-PROFILE's first hunter. */
export function hunterFrom(profile) {
  const h = profile && Array.isArray(profile.hunters) ? profile.hunters[0] : null;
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

/** The profile with one hunter's changes made: { home } and { held: { key: '5' | '' } } ('' clears, never zero). */
export function withHunter(profile, change) {
  const next = JSON.parse(JSON.stringify(profile));
  const h = next.hunters[0];
  if (change.home !== undefined) h.home_state = change.home || null;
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

  async function write(change) {
    if (!profile || !Array.isArray(profile.hunters) || !profile.hunters.length) {
      const E = await import('/engine/western/index.js'); // only the first time: a new, empty planner profile
      profile = E.createProfile();
      E.addHunter(profile, { name: 'Me', home_state: null, weapons: ['rifle'] });
    }
    profile = withHunter(profile, change);
    writeLocal(LOCAL_PROFILE, profile);
    if (signedIn) {
      clearTimeout(timer);
      timer = setTimeout(() => api('/api/profile', { method: 'PUT', body: { western: profile } }), 1200);
    }
  }

  return {
    read() {
      const all = readLocal(LOCAL_ALL);
      return { home: '', held: {}, ...(hunterFrom(profile) || {}), pts: all && /^\d{1,2}(\.\d{1,3})?$/.test(String(all.pts)) ? String(all.pts) : '' };
    },
    /** Signed in: the account's profile, when it has one (it is the newer truth on every device). */
    async account() {
      const r = await api('/api/profile');
      if (!r.ok) return null; // the account can't be read, so nothing is written to it either
      signedIn = true;
      if (!r.data || !r.data.western) return null;
      profile = r.data.western;
      return hunterFrom(profile);
    },
    save(change) {
      if (change.pts !== undefined) writeLocal(LOCAL_ALL, { pts: change.pts });
      if (change.home !== undefined || change.held) queue = queue.then(() => write(change)).catch(() => {});
    },
  };
}
