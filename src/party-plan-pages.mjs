// /party-plan/: one 20-year plan for everyone who hunts together, and /party-plan/shared/, a plan opened from a link.
// public/js/party-plan.js does the work in the visitor's browser. docs/PARTY-PLAN.md.
import { esc, pageHead } from './layout.mjs';
import { startStates } from './start-pages.mjs';

const STYLES = ['/app.css', '/hunts.css', '/hunt-top.css', '/start.css', '/party-plan.css'];

export function pages() {
  const states = startStates().map(({ slug, name, abbr, hasPoints, source, agency, animals }) => ({ slug, name, abbr, hasPoints, source, agency, animals }));
  const names = states.map(({ slug, name }) => ({ slug, name }));
  return [{
    path: 'party-plan/',
    title: '20-year party plan: hunt the West with your party',
    description: 'One 20-year hunting plan for your whole party. See the years you can hunt together, what each person buys and pays, and who has to apply by when.',
    bodyClass: 'party-plan-page',
    styles: STYLES,
    body: `${pageHead('', '20-year party plan', 'One plan for everyone you hunt with. See which years you can hunt together, which points each person needs, and what each person pays.')}
<section class="section pp-page"><div class="wrap">
  <div id="party-plan" data-states='${esc(JSON.stringify(states))}'>
    <noscript><div class="callout"><p>The plan needs JavaScript. Without it, see <a href="/deadlines/">every deadline</a> and <a href="/draw-systems/">how each draw works</a>, party rules included.</p></div></noscript>
    <p class="st-wait" role="status">Opening your plan…</p>
  </div>
</div></section>
<script type="module" src="/js/party-plan.js"></script>`,
  }, {
    path: 'party-plan/shared/',
    title: 'A shared hunting plan',
    description: 'A 20-year hunting plan someone in the party shared.',
    noindex: true,
    bodyClass: 'party-plan-page',
    styles: STYLES,
    body: `${pageHead('', 'A shared hunting plan', 'The years, the hunts and what each person pays.')}
<section class="section pp-page"><div class="wrap">
  <div id="party-shared" data-states='${esc(JSON.stringify(names))}' aria-live="polite"><p class="st-wait" role="status">Opening the plan…</p></div>
</div></section>
<script type="module" src="/js/party-plan-shared.js"></script>`,
  }];
}
