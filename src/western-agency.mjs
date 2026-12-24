// The agency's current name as the site writes it. A western state's profile (src/western/states/<slug>.mjs)
// carries the name the agency uses today (New Mexico: "New Mexico Department of Wildlife", NMDOW); the imported
// data's manifest and planner can still carry an older name. Pages use the profile's name everywhere the site
// writes the agency's name itself. Quoted agency lines and HuntPlan's computed_label text are left as they are.
import { STATES } from './states.mjs';

const BY_SLUG = new Map(STATES.map((s) => [s.slug, s]));

/** Full agency name for a state slug: the profile's, else `fallback`. */
export function agencyName(slug, fallback = null) {
  const s = BY_SLUG.get(slug);
  return (s && s.agency) || fallback || null;
}

/** Short agency name (ODFW, NMDOW, ...): the profile's, else `fallback`. */
export function agencyShortName(slug, fallback = null) {
  const s = BY_SLUG.get(slug);
  return (s && s.agencyShort) || fallback || null;
}
