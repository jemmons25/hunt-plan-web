// What /dashboard/ shows, as pure functions (tests/dashboard.test.mjs). Every date, tag count and name is the agency's
// own, from the public files; nothing here scores or predicts.
import { nextDates, sortDay } from './species-dates.js';
import { residencyIn } from './my-hunter.js';

/**
 * The next deadlines for the followed states and animals: { rows, waiting }. A drawing that covers two of the animals is
 * one row naming both. Drawings for some hunters only (landowners, youth) and raffles are left to /deadlines/.
 * `waiting` = drawings whose next date the agency has not posted.
 */
export function deadlineRows(dates, states, c, follow, today) {
  const rows = [];
  let waiting = 0;
  const lastDates = []; // of those, the ones whose last date is known
  for (const s of states.filter((x) => follow.includes(x.slug))) {
    const d = dates.states[s.slug];
    if (!d) continue;
    if (d.lines) { for (const l of d.lines) rows.push({ slug: s.slug, state: s.name, name: l.title, text: l.text, line: true, sort: sortDay(l.text, today) }); continue; }
    const seen = new Map();
    for (const species of c.species) {
      for (const r of nextDates(d.draws, { species, res: residencyIn(c, s.st), today, now: new Date() })) {
        if (r.special) continue;
        if (seen.has(r.key)) { seen.get(r.key).species.push(species); continue; }
        seen.set(r.key, { ...r, slug: s.slug, state: s.name, species: [species] });
      }
    }
    for (const r of seen.values()) { if (['open', 'ahead', 'printed'].includes(r.status)) rows.push(r); else { waiting += 1; if (r.status === 'last') lastDates.push(r); } }
  }
  return { rows: rows.sort((a, b) => a.sort.localeCompare(b.sort) || a.state.localeCompare(b.state) || a.name.localeCompare(b.name)), waiting, lastDates: lastDates.sort((a, b) => a.sort.localeCompare(b.sort) || a.state.localeCompare(b.state)) };
}

/** A saved hunt's state, number and page, from its id (functions/api/saved-hunts.js), or from a planner record id. */
export function savedHunt(id, states) {
  const s = String(id || '');
  let m = /^w:([a-z-]+):([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(s);
  const of = (slug, code) => { const st = states.find((x) => x.slug === slug); return st ? { slug, state: st.name, code: code.toUpperCase(), href: `/${slug}/hunts/${encodeURIComponent(code)}/` } : null; };
  if (m) return of(m[1], m[2]);
  const st = [...states].sort((a, b) => b.slug.length - a.slug.length).find((x) => s.startsWith(`${x.slug}-`));
  m = st && /^\d{4}-([a-z0-9-]+)$/i.exec(s.slice(st.slug.length + 1));
  if (m) return of(st.slug, m[1].toLowerCase());
  m = /^([A-Z]{2}):([^:]+)/.exec(s); // the planner's own list: the state and hunt number, without a page link
  const by = m && states.find((x) => x.st === m[1]);
  return by ? { slug: by.slug, state: by.name, code: m[2], href: `/hunts/?${new URLSearchParams({ states: by.slug, code: m[2] })}` } : null;
}

/** The most-tags lists for the followed states and animals: [{ slug, state, species, year, hunts }], at most `limit`. */
export function lookRows(look, states, c, follow, limit = 4) {
  const out = [];
  if (!c.home) return out;
  const order = states.filter((s) => follow.includes(s.slug)).sort((a, b) => (b.st === c.home) - (a.st === c.home));
  for (const species of c.species) {
    for (const s of order) {
      const hunts = (((look[s.slug] || {})[species] || {})[residencyIn(c, s.st)] || []);
      if (hunts.length) out.push({ slug: s.slug, st: s.st, state: s.name, species, res: residencyIn(c, s.st), hunts });
    }
  }
  // One list per animal first, so the second animal is not pushed out by the first one's many states.
  const turn = new Map();
  return out.map((x) => { const n = turn.get(x.species) || 0; turn.set(x.species, n + 1); return [n, x]; }).sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, limit);
}

/** Saved Five-Year plans → one line per hunter: [{ plan, hunter, year, apps: [{ id, code, name }] }] for the next planned year. */
export function planLines(plans, year) {
  const out = [];
  const seen = new Set();
  for (const p of Array.isArray(plans) ? plans : []) {
    const rec = (p && p.plan) || {};
    for (const h of (rec.result && Array.isArray(rec.result.hunters) && rec.result.hunters) || []) {
      if (h.hunterId && seen.has(h.hunterId)) continue; // one plan is stored once for each of its hunters
      seen.add(h.hunterId);
      const next = (h.years || []).find((y) => Number(y.year) >= year);
      const apps = ((next && next.applications) || []).filter((a) => a && a.huntId).map((a) => ({ id: a.huntId, code: a.huntCode || null, name: a.huntName || null }));
      out.push({ plan: rec.name || 'My plan', hunter: h.name || 'Hunter', year: next ? next.year : null, apps });
    }
  }
  return out;
}
