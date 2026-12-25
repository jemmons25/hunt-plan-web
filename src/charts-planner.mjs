// Static pictures for the planner pages (/plan/, /strategy/), drawn at build time from each state's public planner
// record (.cache/western-planner/<slug>/meta.json). Browser charts: public/js/planner-charts.js.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { esc } from './layout.mjs';
import { CHART_ASSETS } from './chart-data.mjs';
import { chartCard } from '../public/js/charts.js';
import { speciesGroup } from '../engine/western/normalize.js';
import { CROSS_STATE } from './western-slugs.mjs';
import { PLANNER_CACHE } from './plan-emit.mjs';

export const PLAN_CSS = '<link rel="stylesheet" href="/plan.css">';

export function metaOf(slug, cache = PLANNER_CACHE) {
  const file = join(cache, slug, 'meta.json');
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const today = () => new Date().toISOString().slice(0, 10);

const COLS = [['deer', 'Deer'], ['elk', 'Elk'], ['pronghorn', 'Pronghorn'], ['moose', 'Moose'], ['bighorn sheep', 'Sheep'], ['mountain goat', 'Goat']];
// The engine's kinds that use points (load.js POINT_KINDS) → [mark, class, words].
const KIND = {
  preference: ['P', 'pk-p', 'Preference points'],
  bonus: ['B', 'pk-b', 'Bonus points'],
  bonus_squared: ['B²', 'pk-b2', 'Bonus points, squared'],
  weighted: ['W', 'pk-w', 'Weighted points'],
  hybrid: ['H', 'pk-h', 'Preference and random (hybrid)'],
  loyalty: ['L', 'pk-p', 'Loyalty points'],
};
const NONE = ['–', 'pk-0', 'No points'];

/** Draw ids the public hunts of one species group name (.cache/western-planner/<slug>/pub-<group>.json). */
function groupDrawIds(slug, meta, group, cache = PLANNER_CACHE) {
  const file = join(cache, slug, `pub-${meta.groups[group].file}.json`);
  if (!existsSync(file)) return new Set();
  return new Set(JSON.parse(readFileSync(file, 'utf8')).hunts.flatMap((h) => (h.draws || []).map((d) => d.draw_id)));
}

/**
 * Point kinds one state runs now for a species and residency: a list, [] for no points, null when nothing covers it.
 * A system that names no species (Nevada's big game bonus points) covers the species whose hunts use its drawings:
 * drawIds(group) returns those hunts' draw ids.
 */
export function pointKindsFor(meta, group, residency, drawIds = () => new Set()) {
  if (!(meta.groups && meta.groups[group])) return null;
  const covers = (a) => {
    if ((a.species || []).length) return a.species.some((x) => speciesGroup(x) === group);
    const ids = drawIds(group);
    return (a.draw_ids || []).some((d) => ids.has(d));
  };
  const systems = ((meta.planner && meta.planner.point_systems) || []).filter((s) => {
    const a = s.applies_to || {};
    return !(s.effective_from && s.effective_from > today()) && (!a.residency || a.residency === 'both' || a.residency === residency)
      && covers(a);
  });
  if (!systems.length) return null;
  return [...new Set(systems.map((s) => s.kind))].filter((k) => KIND[k]);
}

function matrix(entries, residency, title, level) {
  const used = new Set();
  const rows = entries.map(([e, m]) => `<tr><th scope="row"><a href="/${e.slug}/">${esc(e.name)}</a></th>${COLS.map(([g, label]) => {
    const kinds = pointKindsFor(m, g, residency, (x) => groupDrawIds(e.slug, m, x));
    if (!kinds) return '<td><span class="visually-hidden">None listed</span></td>';
    const marks = kinds.length ? kinds.map((k) => KIND[k]) : [NONE];
    marks.forEach((k) => used.add(k));
    return `<td data-tip="${esc(`${e.name} ${label.toLowerCase()}: ${marks.map((k) => k[2]).join('; ')}`)}">${marks.map((k) => `<span class="pk ${k[1]}"><span aria-hidden="true">${k[0]}</span><span class="visually-hidden">${esc(k[2])}</span></span>`).join('')}</td>`;
  }).join('')}</tr>`).join('');
  const key = [...Object.values(KIND), NONE].filter((k) => used.has(k));
  return chartCard({
    title,
    body: `<table class="pk-table"><caption class="visually-hidden">${esc(title)}: point system by state and species</caption><thead><tr><th scope="col">State</th>${COLS.map(([, l]) => `<th scope="col">${l}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
<ul class="ch-legend pk-legend" aria-hidden="true">${key.map((k) => `<li><span class="pk ${k[1]}">${k[0]}</span> ${esc(k[2])}</li>`).join('')}</ul>`,
    level,
  });
}

/** Where points help: each state's point system by species, nonresidents and residents apart. '' without planner data. */
export function pointSystemCharts({ level = 'h3' } = {}) {
  const entries = CROSS_STATE.map((e) => [e, metaOf(e.slug)]).filter(([, m]) => m);
  if (!entries.length) return '';
  const later = entries.filter(([, m]) => ((m.planner && m.planner.point_systems) || []).some((s) => s.effective_from > today())).map(([e]) => e.name);
  return `${CHART_ASSETS}
<div class="chart-grid">${matrix(entries, 'nonresident', 'If you live in another state', level)}${matrix(entries, 'resident', 'If you live in that state', level)}</div>
<p class="chart-note">Two marks mean the state runs two point systems for that species. A blank means none is listed for it.${later.length ? ` ${esc(later.join(' and '))} has printed new point rules for later years; this table shows the rules in force now.` : ''}</p>`;
}
