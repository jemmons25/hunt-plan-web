// /plan/: the Western planner. Plan hunts across the western states for the next 20 years: the app repo's own
// planner engine (engine/western, copied by scripts/sync-western-planner.mjs) runs in the browser
// (public/js/western-plan.js) on the inputs src/plan-emit.mjs writes.
//
// The static page lists each state's point systems in the agency's own words (public planner.json fields, from
// .cache/western-planner/<slug>/meta.json), so it is useful without JavaScript. Nothing paid is read here.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { CROSS_STATE } from './western-slugs.mjs';
import { PLANNER_CACHE } from './plan-emit.mjs';

const STYLES = ['/hunts.css', '/app.css', '/plan.css'];

// The engine's own kinds (engine/western/load.js POINT_KINDS), in plain words.
export const KIND_WORDS = {
  none: 'No points',
  preference: 'Preference points',
  bonus: 'Bonus points',
  bonus_squared: 'Bonus points (squared)',
  weighted: 'Weighted points',
  hybrid: 'Preference and random (hybrid)',
  loyalty: 'Loyalty points',
  other: 'Other',
};

function metaOf(slug) {
  const file = join(PLANNER_CACHE, slug, 'meta.json');
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function stateCard(entry, meta) {
  if (!meta) {
    return `<article class="wp-state-card"><h3>${esc(entry.name)}</h3><p class="small"><span class="pill pill-soon">Data Coming Soon</span></p></article>`;
  }
  const systems = (meta.planner && meta.planner.point_systems) || [];
  const kinds = [...new Set(systems.map((s) => s.kind))];
  return `<article class="wp-state-card">
    <h3>${esc(entry.name)}</h3>
    <p class="small">${esc(meta.agency)}</p>
    <p class="wp-kinds">${kinds.map((k) => `<span class="chip chip-sm">${esc(KIND_WORDS[k] || k)}</span>`).join(' ')}</p>
    <details><summary>${systems.length} point system${systems.length === 1 ? '' : 's'}</summary>
      <ul class="wp-systems">${systems.map((s) => `<li><strong>${esc(s.agency_name || s.system_id)}</strong> <span class="small">(${esc(KIND_WORDS[s.kind] || s.kind)}${s.applies_to && s.applies_to.residency && s.applies_to.residency !== 'both' ? `, ${esc(s.applies_to.residency)}s` : ''})</span></li>`).join('')}</ul>
    </details>
  </article>`;
}

function body() {
  const metas = CROSS_STATE.map((e) => [e, metaOf(e.slug)]);
  const states = metas.map(([e, m]) => ({ slug: e.slug, st: e.st.toUpperCase(), name: e.name, ready: !!m }));
  return `${crumbs([['/', 'Home'], ['/plan/', 'Western planner']])}
${pageHead('Western planner', 'Plan your western hunts for the next 20 years', 'Tell us who is in your party, where you live, your points in every state and what you want to hunt. The planner lays out what to apply for this year, where to build points, every deadline and what it costs, from each agency’s own records.')}
<section class="section section-tight"><div class="wrap">
  <div id="western-plan" data-states='${esc(JSON.stringify(states))}'>
    <div class="empty-state">
      <h2>The planner needs JavaScript</h2>
      <p>The Western planner runs in your browser. Turn on JavaScript to enter your hunters and points and build a plan. Your entries stay in this browser, and in your account when you <a href="/account/">sign in</a>.</p>
    </div>
  </div>
  <h2 class="h-sub">How each state draws</h2>
  <p>Every state runs its own drawing. These are the point systems the planner reads, named the way each agency names them.</p>
  <div class="wp-state-grid">${metas.map(([e, m]) => stateCard(e, m)).join('\n')}</div>
  <div class="callout">
    <p><strong>Free:</strong> deadlines, costs, point systems, point-only purchases, same-year rules and hunts that fit your weapons, months and species.</p>
    <p><span class="pill pill-pro">Pro</span> <strong>With a subscription:</strong> draw chances at your points, years until your points reach a hunt, earlier years’ results, and a full plan that picks what to apply for each year.</p>
  </div>
  <p class="small">Planning Oregon? The <a href="/five-year-plan/">Five-Year Planner</a> uses OR HuntPlan’s own draw math.</p>
  ${disclaimerBlock()}
</div></section>
<script type="module" src="/js/western-plan.js"></script>`;
}

export function pages() {
  return [{
    path: 'plan/',
    title: 'Western planner — plan hunts across the western states for 20 years',
    description: 'Plan western hunting applications across Alaska, Arizona, California, Colorado, Idaho, Montana, Nevada, New Mexico, Utah, Washington and Wyoming: points in every state, deadlines, costs and same-year rules from each agency.',
    body: body(),
    bodyClass: 'western-plan',
    styles: STYLES,
  }];
}

export default pages;
