// /plan/: the Western planner. Plan hunts across the western states for the next 20 years: the app repo's own
// planner engine (engine/western, copied by scripts/sync-western-planner.mjs) runs in the browser
// (public/js/western-plan.js) on the inputs src/plan-emit.mjs writes.
//
// The static page lists each state's point systems in the agency's own words (public planner.json fields, from
// .cache/western-planner/<slug>/meta.json), so it is useful without JavaScript. Nothing paid is read here.
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { CROSS_STATE } from './western-slugs.mjs';
import { metaOf, pointSystemCharts } from './charts-planner.mjs';
import { planPreview } from '../public/js/planner-charts.js';

const STYLES = ['/hunts.css', '/app.css', '/charts.css', '/plan.css'];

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

/** Which hunts a system covers, in the record's own words. */
const coversOf = (s) => {
  const a = s.applies_to || {};
  const words = typeof a.hunts === 'string' && !/_/.test(a.hunts) ? a.hunts : Array.isArray(a.species) ? a.species.join(', ') : typeof a.species === 'string' ? a.species : '';
  return words.length > 140 ? '' : words;
};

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
    <details><summary>${systems.length} ${systems.length === 1 ? 'way' : 'ways'} to get a tag</summary>
      <ul class="wp-systems">${systems.map((s) => `<li><strong>${esc(s.agency_name || s.system_id)}</strong> <span class="small">${[(KIND_WORDS[s.kind] || s.kind || '').toLowerCase() === String(s.agency_name || '').toLowerCase() ? '' : KIND_WORDS[s.kind] || s.kind, coversOf(s), s.applies_to && s.applies_to.residency && s.applies_to.residency !== 'both' ? `${s.applies_to.residency}s` : ''].filter(Boolean).map((x) => esc(x)).join(', ')}</span></li>`).join('')}</ul>
    </details>
  </article>`;
}

function body() {
  const metas = CROSS_STATE.map((e) => [e, metaOf(e.slug)]);
  const states = metas.map(([e, m]) => ({ slug: e.slug, st: e.st.toUpperCase(), name: e.name, ready: !!m }));
  return `${crumbs([['/', 'Home'], ['/plan/', 'Application Planner']])}
${pageHead('Application Planner', 'Plan your western hunts for the next 20 years', 'Pick your states and species. See every deadline and what each hunt costs, from each agency’s own records. With Pro, see what to apply for each year and when your points reach a hunt.')}
<section class="section section-tight"><div class="wrap">
  <div id="western-plan" data-states='${esc(JSON.stringify(states))}'>
    <div class="empty-state">
      <h2>The planner needs JavaScript</h2>
      <p>The Application Planner runs in your browser. Turn on JavaScript to enter your hunters and points and build a plan. Your entries stay in this browser, and in your account when you <a href="/account/">sign in</a>.</p>
    </div>
    ${planPreview()}
  </div>
  <h2 class="h-sub">Where do points matter?</h2>
  <p>Every state runs its own drawing. Some save your points for later years, and some draw everyone at random.</p>
  ${pointSystemCharts()}
  <details class="wp-all-systems"><summary>Every point system, by the agency’s own name</summary>
    <div class="wp-state-grid">${metas.map(([e, m]) => stateCard(e, m)).join('\n')}</div>
  </details>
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
    title: 'Application Planner: a 20-year hunt plan across the western states',
    description: 'Plan western hunting applications across Alaska, Arizona, California, Colorado, Idaho, Montana, Nevada, New Mexico, Utah, Washington and Wyoming: points in every state, deadlines, costs and same-year rules from each agency.',
    body: body(),
    bodyClass: 'western-plan',
    styles: STYLES,
  }];
}

export default pages;
