// /start/: a few questions (states, animals, home state, yearly budget, how soon), then short, medium and long plans with
// what each costs from the first year to the tag. public/js/start.js does the work in the visitor's browser; no answer is
// sent anywhere. docs/START.md.
import { esc, pageHead } from './layout.mjs';
import { LIVE_STATES } from './states.mjs';
import { finderStates } from './finder-states.mjs';
import { huntIndex } from './hunt-pages.mjs';
import { westernState } from './western-data.mjs';
import { LABELS, RULES } from './points-data.mjs';
import { BIG_GAME_GROUPS, speciesGroup } from '../public/js/finder-core.js';

const STYLES = ['/app.css', '/hunts.css', '/finder.css', '/hunt-top.css', '/charts.css', '/start.css'];

/** Each state's name, whether it has points, its draw in one line, and the big game animals it lists hunts for. */
export function startStates() {
  return finderStates(LIVE_STATES, { huntCount: (slug) => huntIndex(slug).length }).map(({ slug, name, abbr, hasPoints, source, agency }) => {
    const rows = source === 'western' ? westernState(slug).hunts.filter((h) => h.current !== false) : huntIndex(slug).map((e) => e.hunt);
    const has = new Set(rows.map((h) => speciesGroup(h.species)));
    return { slug, name, abbr, hasPoints, source, agency, rule: RULES[slug] || '', kinds: Object.fromEntries(Object.entries(LABELS).filter(([id]) => id.startsWith(`${abbr}-`))), animals: BIG_GAME_GROUPS.filter((g) => has.has(g)) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

function body() {
  const states = startStates();
  const none = states.filter((s) => !s.hasPoints);
  const names = (list) => list.map((s) => `<a href="/${s.slug}/">${esc(s.name)}</a>`).join(', ');
  return `${pageHead('', 'Find my hunts', 'Answer a few questions. You get hunts for the next few years, plans for 5 to 10 years, and what a long plan costs from the first year to the tag.')}
<section class="section st-page"><div class="wrap">
  <div id="start" data-states='${esc(JSON.stringify(states))}'>
    <noscript><div class="callout"><p>The questions need JavaScript. Without it, start here:</p></div></noscript>
    <ul class="st-plain">
      <li><strong>Short: no points.</strong> ${names(none)} have no points at all. Every state also has <a href="/hunts/?kind=general">hunts with no drawing</a>.</li>
      <li><strong>Medium and long: points.</strong> ${names(states.filter((s) => s.hasPoints))} have points. See <a href="/draw-systems/">how each draw works</a>.</li>
      <li><strong>Cost.</strong> Every <a href="/hunts/">hunt page</a> shows its license, application and tag price.</li>
    </ul>
  </div>
</div></section>
<script type="module" src="/js/charts-ui.js"></script>
<script type="module" src="/js/start.js"></script>`;
}

export function pages() {
  return [{
    path: 'start/',
    title: 'Find my hunts: short, medium and long western hunting plans',
    description: 'Pick your states, animals and yearly budget. See western hunts with no points, plans for 5 to 10 years, and what a long points plan costs from the first license to the tag.',
    body: body(),
    bodyClass: 'start-page',
    styles: STYLES,
  }];
}
