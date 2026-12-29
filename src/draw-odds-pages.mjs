// /draw-odds/: past draw results across every state at one hunter's points (public/js/draw-odds.js). The static page
// holds free facts only: what the page does, and per state how many hunts have published draw results. No percent, no
// applicant count and no drawn count is written here (scripts/check-paid-text.mjs).
import { esc, pageHead } from './layout.mjs';
import { LIVE_STATES, STATES } from './states.mjs';
import { dataYearOf } from './site-data.mjs';
import { loadHunts } from './data.mjs';
import { finderStates } from './finder-states.mjs';
import { proKindsFor } from './pro-kinds.mjs';
import { westernState } from './western-data.mjs';
import { paidItems, huntIndex } from './hunt-pages.mjs';
import { BIG_GAME_GROUPS } from '../public/js/finder-core.js';

const fmt = (n) => n.toLocaleString('en-US');
const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());

/** Hunts of a state with a draw result in HuntPlan: { odds: a percent can be shown, counts: only who applied }. */
export function oddsCounts(s) {
  if (s.source === 'western') {
    const kinds = proKindsFor(s.slug) || {};
    const st = westernState(s.slug);
    const of = (cur) => (st ? st.hunts : []).filter((h) => (h.current !== false) === cur).map((h) => kinds[h.code] || '');
    const drawn = (list) => list.filter((k) => /:[po]\b/.test(k)).length;
    const now = of(true);
    const odds = drawn(now);
    return { odds, older: odds ? 0 : drawn(of(false)), counts: now.filter((k) => !/:[po]\b/.test(k) && /:[la]\b|\bh\d/.test(k)).length };
  }
  const state = STATES.find((x) => x.slug === s.slug);
  const has = loadHunts(s.slug, s.dataYear).filter((h) => paidItems(state, h).some((t) => /^Draw odds at each|^First-choice applicants/.test(t)));
  return { odds: has.length, older: 0, counts: 0 };
}

export function pages() {
  const states = finderStates(LIVE_STATES, { dataYearOf, huntCount: (slug) => huntIndex(slug).length });
  if (!states.length) return [];
  const rows = states.map((s) => ({ s, n: oddsCounts(s) }));
  const data = states.map((s) => ({ slug: s.slug, name: s.name, abbr: s.abbr || (STATES.find((x) => x.slug === s.slug) || {}).abbr, hasPoints: s.hasPoints, agency: s.agency, source: s.source }));
  const body = `${pageHead('Draw Odds', 'What drew at your points, in every state', 'Pick an animal, your states and your points. See how many hunts drew at that level last time, and open the ones you like.')}
<section class="section do-page"><div class="wrap">
  <form id="do-form" class="do-form" hidden>
    <label>Animal<select name="species">${BIG_GAME_GROUPS.map((g) => `<option value="${esc(g)}"${g === 'elk' ? ' selected' : ''}>${esc(cap(g))}</option>`).join('')}</select></label>
    <label>I apply as<select name="who"><option value="R">A resident</option><option value="NR">A nonresident</option><optgroup label="By home state">${data.map((s) => `<option value="${esc(s.abbr)}">${esc(s.name)} resident</option>`).join('')}</optgroup></select></label>
    <label>My points<input name="pts" inputmode="decimal" maxlength="8" autocomplete="off" placeholder="0 if none"></label>
    <p class="small do-yours"></p>
    <p class="small do-held" hidden></p>
    <p class="do-held do-bad" role="alert" hidden><strong></strong></p>
    <fieldset><legend>States</legend><div class="do-states">${data.map((s) => `<label><input type="checkbox" name="states" value="${esc(s.slug)}"><span>${esc(s.name)}</span></label>`).join('')}</div><p><button type="button" class="btn btn-ghost btn-sm" data-do="every">Pick all</button> <button type="button" class="btn btn-ghost btn-sm" data-do="none">Clear</button></p></fieldset>
  </form>
  <div id="draw-odds" data-states='${esc(JSON.stringify(data))}' aria-live="polite"><noscript><p class="callout">The charts need JavaScript. The table below works without it.</p></noscript></div>
  <h2 class="h-sub">Hunts with published draw results</h2>
  <p>Free to see: how many hunts in each state have a past draw result in HuntPlan. The results themselves are part of <a href="/pricing/">Pro</a>.</p>
  <div class="table-scroll" tabindex="0" role="region" aria-label="Hunts with published draw results by state"><table class="table table-compact"><thead><tr><th scope="col">State</th><th scope="col">Hunts</th><th scope="col">With a draw result</th><th scope="col">Only who applied</th></tr></thead><tbody>${rows.map(({ s, n }) => `<tr><th scope="row"><a href="/${esc(s.slug)}/hunts/">${esc(s.name)}</a></th><td>${fmt(s.count)}</td><td>${n.odds ? fmt(n.odds) : n.older ? `${fmt(n.older)} on last season’s hunt numbers` : 'None'}</td><td>${n.counts ? fmt(n.counts) : '—'}</td></tr>`).join('')}</tbody></table></div>
  <p class="small">“Only who applied” means the agency prints applications or applicants for the hunt, but not how many drew.${rows.some((r) => r.s.slug === 'washington') ? ' Washington’s draw results are not loaded in HuntPlan yet.' : ''} A hunt with no result may be new, sold without a drawing, or not printed by the agency. The counts on <a href="/pricing/#coverage">Plans and prices</a> take in every hunt with any draw figure, so some are a little higher.</p>
  <h2 class="h-sub">More on drawing a tag</h2>
  <p class="unit-links"><a href="/tools/draw-odds/">Party draw odds tool (Oregon and Idaho)</a> · <a href="/points/">My Points</a> · <a href="/draw-systems/">How each state’s draw works</a> · <a href="/hunts/">Hunt Explorer</a></p>
  <p class="small"><strong>Past results are not a promise of a tag.</strong> Applicants, tags and rules change every year. Confirm with the state agency before you apply.</p>
</div></section>
<script type="module" src="/js/charts-ui.js"></script>\n<script type="module" src="/js/draw-odds.js"></script>`;
  return [{
    path: 'draw-odds/', title: 'Draw odds by points for western hunts', bodyClass: 'draw-odds', body,
    description: `Past draw results at your points in ${states.length} western states: how many hunts everyone drew, how many nobody drew, and tags against applicants.`,
    styles: ['/app.css', '/charts.css', '/hunts.css', '/draw-odds.css'],
  }];
}
