// Copied from jemmons25/ORHUNTPLAN planner/suggest.js at f00516d811afaeb371658e1170ededc86954ef94 by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// Suggestions: hunts the hunter didn't search for, across states, ranked by their preferences. Each one says
// why, in plain words from the records. A hunt needing a weapon the hunter doesn't use is still shown, flagged
// "Not one of your weapons: <weapon>". A hunt with a step first (draws.json `requires`) shows the step.
import { evaluateHunt } from './evaluate.js';
import { reasonsFor, scoreHunt, stepWords } from './score.js';
import { BIG_GAME_GROUPS, speciesMatches } from './normalize.js';

/**
 * bundles: { ST: bundle }; profile: from profile.js.
 * opts: { hunterId, today, exclude: [record_id] (already searched or shown), limit = 20, perGroup = 3,
 *         includeOtherWeapons = true, strategy }.
 */
export function suggestHunts(bundles, profile, opts = {}) {
  const hunter = profile.hunters.find((h) => h.id === opts.hunterId) || profile.hunters[0];
  if (!hunter) throw new Error('The profile has no hunters');
  const prefs = profile.preferences || {};
  const strategy = opts.strategy || prefs.strategy;
  const exclude = new Set([...(opts.exclude || []), ...profile.saved_hunts.map((s) => s.record_id)]);
  const travel = prefs.travel || {};
  const limit = opts.limit || 20;
  const perGroup = opts.perGroup || 3;
  const rows = [];
  const left = { avoided_state: 0, earlier_year: 0, not_open: 0, youth_only: 0, species: 0, weapon: 0, excluded: 0 };
  for (const st of Object.keys(bundles)) {
    if ((travel.avoid_states || []).includes(st)) { left.avoided_state += 1; continue; } // a state (its hunts are not read)
    const bundle = bundles[st];
    if (!bundle) continue;
    for (const hunt of bundle.hunts) {
      if (hunt.plan_for === false) { left.earlier_year += 1; continue; } // kept for history, not for this plan year
      if (exclude.has(hunt.record_id)) { left.excluded += 1; continue; }
      const wanted = prefs.species && prefs.species.length ? prefs.species : BIG_GAME_GROUPS;
      if (!wanted.some((s) => speciesMatches(hunt.species, s))) { left.species += 1; continue; }
      const ev = evaluateHunt(bundle, hunt, { hunter, today: opts.today });
      if (ev.open.open === false) { left.not_open += 1; continue; }
      if (ev.youth.youth_only && !ev.youth.eligible) { left.youth_only += 1; continue; }
      if (ev.weapon.match === false && opts.includeOtherWeapons === false) { left.weapon += 1; continue; }
      const s = scoreHunt(ev, prefs, strategy);
      rows.push({ ev, s });
    }
  }
  rows.sort((a, b) => b.s.score - a.s.score || a.ev.record_id.localeCompare(b.ev.record_id));
  const perKey = new Map();
  const out = [];
  for (const { ev, s } of rows) {
    const key = `${ev.state}|${ev.species_group}`;
    const n = perKey.get(key) || 0;
    if (n >= perGroup) continue;
    perKey.set(key, n + 1);
    out.push({
      record_id: ev.record_id, state: ev.state, agency: ev.agency, hunt_id: ev.hunt_id, name: ev.name, species: ev.species, area_text: ev.area_text,
      residency: ev.residency, weapon_flag: ev.weapon.flag, weapon_words: ev.weapon.words,
      why: reasonsFor(ev, prefs),
      steps: stepWords(ev), steps_note: ev.steps_note, steps_not_recorded: ev.steps_not_recorded,
      step_draws: ev.step_draws.map((d) => ({ draw_id: d.draw_id, name: d.name, chance: d.chance ? d.chance.words : null, deadline: d.deadline })),
      chance: ev.chance, years_until: ev.years_until, deadlines: ev.deadlines, cost: ev.cost,
      points_prompt: ev.chance && ev.chance.status === 'points_not_entered' ? ev.chance.points_prompt : null,
      ranking: { score: s.score, computed_label: s.label, what: s.what },
      record_ids: ev.record_ids,
    });
    if (out.length >= limit) break;
  }
  return { hunter_id: hunter.id, suggestions: out, considered: rows.length, left_out: left };
}
