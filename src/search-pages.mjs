// /search/: ask for hunts in plain words. The page works without JavaScript as a list of ready-made Hunt Explorer links;
// public/js/search.js does the reading (search-core.js) in the visitor's own browser. No question is sent anywhere.
import { esc, pageHead } from './layout.mjs';
import { LIVE_STATES } from './states.mjs';
import { finderStates } from './finder-states.mjs';
import { huntIndex } from './hunt-pages.mjs';
import { glossaryGroups } from './rules-pages.mjs';
import { codeSlug } from './western-slugs.mjs';
import { wordKey } from '../public/js/search-answers.js';

const STYLES = ['/app.css', '/hunts.css', '/finder.css', '/search.css'];
/** The same questions as Hunt Explorer links, for a browser with JavaScript off. */
const READY = [
  ['Nonresident elk hunts in October', '/hunts/?species=elk&res=nonresident&months=10'],
  ['Archery elk hunts', '/hunts/?species=elk&weapons=archery'],
  ['Youth deer hunts', '/hunts/?species=deer&youth=only'],
  ['General season and over-the-counter hunts', '/hunts/?kind=general'],
  ['Hunts with a deadline in the next 30 days', '/hunts/?deadline=30&sort=deadline'],
];

function body() {
  const states = finderStates(LIVE_STATES, { huntCount: (slug) => huntIndex(slug).length })
    .map(({ slug, name, abbr, hasPoints, source, agency, count }) => ({ slug, name, abbr, hasPoints, source, agency, count }));
  return `${pageHead('', 'Search every hunt', `Say what you want in your own words, or type a hunt number. All ${states.length} states are searched at once.`)}
<section class="section sr-page"><div class="wrap">
  <div id="hunt-search" data-states='${esc(JSON.stringify(states))}'>
    <noscript><p class="callout">Searching in your own words needs JavaScript. These searches open in the Hunt Explorer:</p></noscript>
    <ul class="sr-ready">${READY.map(([t, h]) => `<li><a href="${esc(h)}">${esc(t)}</a></li>`).join('')}</ul>
  </div>
</div></section>
<script type="module" src="/js/search.js"></script>`;
}

/** dist/data/glossary-terms.json: where each glossary word is, for a question typed into the search box (search-answers.js). */
export function files() {
  const terms = {};
  for (const g of glossaryGroups().values()) terms[wordKey(g.key)] ||= [g.letter, `g-${codeSlug(g.key) || 'term'}`];
  return [{ path: 'data/glossary-terms.json', content: JSON.stringify(terms) }];
}

export function pages() {
  return [{ path: 'search/', title: 'Search western hunts in plain words', description: 'Type what you want to hunt in your own words, or a hunt number, and search the hunts of 12 western states at once: animal, weapon, dates, residency, cost, deadline and points.', body: body(), bodyClass: 'search-page', styles: STYLES }];
}
