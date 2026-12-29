// /tools/ — the app's planning tools on the web (engine/tools/, rendered by /js/tools.js).
// Public: what each tool does and how it works, in plain words taken from the app's own logic; which states it
// applies to. Paid (Pro in the apps): the tool itself, which reads draw odds, point tables and applicant counts —
// /js/tools.js loads that data for subscribers and shows the Pro lock otherwise. Overlapping Hunt Pressure uses only
// free fields (season dates, units and tag counts, which Joe made free), so it works for everyone; its odds preview
// is paid.

import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { proLock, stateCtx } from './hunt-common.mjs';
import { publicFields } from './data.mjs';
import { TOOLS, toolAppliesTo, TOOL_STATE_SLUGS, createTools } from '../engine/tools/index.js';
import { CHART_ASSETS, barList, chartCard, splitBar } from '../public/js/charts.js';
import { overlapChart } from '../public/js/tools-charts.js';
import { yearRanges } from '../public/js/finder-core.js';

const STYLES = ['/hunts.css', '/app.css', '/tools.css'];
const toolStates = () => LIVE_STATES.filter((s) => TOOL_STATE_SLUGS.includes(s.slug));

// Plain explanation of each tool: inputs, what it computes (the app's rule), outputs, and state notes.
const EXPLAIN = {
  'draw-odds': {
    inputs: ['A hunt code (for example 237X or 259Y)', 'Your hunter party: each hunter’s points for the species (party points are averaged and rounded the way the agency does: .5 rounds down)', 'Plan year (points grow by one a year from 2027) and residency'],
    computes: [
      'First-choice chance: the app’s draw odds at your party’s points, from the agency’s own table for your residency.',
      'First-choice draw path: whether you are drawing on the 25% random pool or the 75% preference-point pool, where preference beats random (the crossover), and the target point level.',
      'Second-choice odds: only when tags were left after every first-choice applicant was drawn (tags − first-choice applicants, shared among second-choice applicants). Otherwise “Not a true second-choice leftover”.',
      'Combined chance to draw a hunt that year: 1 − (1 − first) × (1 − second). An estimate: second choice does not burn points.',
    ],
    states: { idaho: 'Idaho has no points: the first-choice chance is IDFG’s 2026 first-choice result for your residency, and the second-choice figure is IDFG’s combined (residents and nonresidents) result.' },
  },
  'seed-calculator': {
    inputs: ['A hunt code and the points you applied with', 'After the draw: the published seed number and your application number (or your distance ABOVE the seed)'],
    computes: [
      'Tags and first-choice applicants loaded for the hunt; 75% point-pool tags and 25% random tags.',
      'Preference point pool: the cutoff point group, your point-pool chance, and how many applicants move to the random pool.',
      'Random pool and second-choice leftover pool: average applicant spacing over the 10,000,000 random numbers, the estimated cutoff ABOVE the seed and the base pool odds.',
      'With your distance ABOVE the seed: your estimated position and the draw odds from that position (binomial probability).',
    ],
    states: { idaho: 'Not available in Idaho: IDFG publishes no draw seed and no applicant random numbers.' },
    note: 'Fun estimate only. Actual results depend on the agency’s final applicant data, party applications, nonresident caps, tag rounding and real random-number spacing.',
  },
  'target-hunts': {
    inputs: ['A long-term target hunt code', 'Which hunters in your party apply for it'],
    computes: [
      'Current draw level (the 2027 projected target) and the hunt’s point creep per year: normal 0.04, better 0.085, premium 0.13, Big Three elk 0.17.',
      'Net gain per year (1 − creep), the estimated draw year, years until draw, projected points that year and youth ages that year.',
      'Status: In Range, Short Term (≤ 5 years), Mid Term (≤ 15), Long Term or Uncatchable.',
      'Better path options: same species and weapon, same or lower draw level, similar success, ranked by earlier draw year and lower creep.',
    ],
    states: { idaho: 'Not used in Idaho: no points. Every Idaho controlled hunt is one random drawing.' },
    note: 'The years-to-draw model uses the resident draw levels, as the app does; it is not shown for nonresidents.',
  },
  'overlap-pressure': {
    inputs: ['A hunt code'],
    computes: [
      'Every other hunt whose season overlaps this one in the same hunt area, or in the same unit (Oregon’s 2026 deer areas use the 2025 unit crosswalk only for deer-to-elk and other species; deer-to-deer must be the same 2026 deer area).',
      'Days of overlap, the overlapping hunt’s tags, and the total extra overlapping tags.',
      'Sorted by overlap days, then tags. This is potential tag pressure, not a hunter-density count.',
    ],
    note: 'Seasons, units and tag counts are free. Subscribers also see each overlapping hunt’s target, random-pool odds and second-choice outlook.',
  },
  'second-choice': {
    inputs: ['Species, weapon type and an optional search (code, unit, location or TMA)'],
    computes: [
      'Only hunts that are a real second-choice backup: tags were left after every first-choice applicant was drawn.',
      'Second-choice odds for each, highest first (first 100). Private-land and very low public-land hunts are left out, as in the app.',
      'Second choice does not use or burn points, and is not part of the random pool: your random chance belongs to your first choice.',
    ],
    states: { idaho: 'Idaho’s second-choice figure is IDFG’s own result, residents and nonresidents combined.' },
  },
  'my-hunt-plan': {
    inputs: ['Your hunter party with points (and youth ages and mentor points in Oregon)', 'Plan length (5 or 10 years), species, weapon, bag limit', 'Quick questions: hunter type, what to optimize, point strategy, party strategy, hunt style, season'],
    computes: [
      'For every plan year and species: five first-choice application options with the chance to draw, a second-choice backup at 30%+, and why each fits.',
      'A year is treated as drawn when the first-choice chance is 90%+; only the hunters on that application reset to 0 points the next year. Second choice never resets points.',
      'Point creep, preference/random crossover and target level for the year, a premium deer/elk conflict check, and one major controlled draw a year at most.',
      'Private-name hunts and hunts under 15% public land are left out. “Not interested” and “Show 5 More” work as in the app.',
    ],
    states: { idaho: 'Idaho has no points: options are ranked on IDFG’s first- and second-choice results, and no points are carried or reset.' },
    note: 'My Hunt Plan uses the resident draw tables, as the app does; it is not shown for nonresidents (use the draw odds tool, which reads the nonresident table).',
  },
};

// ---------------------------------------------------------------------------
// Charts. The overlap example runs the free tool on the public hunt list at build time; the other two draw rules the
// page already prints. Nothing here is a figure a subscriber pays for.

const freeTools = new Map();
function freeToolsFor(slug) {
  if (!freeTools.has(slug)) freeTools.set(slug, createTools(slug, stateCtx(slug).hunts.map((h) => publicFields(h).details || {})));
  return freeTools.get(slug);
}
const oneRange = (h) => {
  const r = yearRanges(h.seasonDatesText || '', 2027);
  return r.length === 1 && r[0].end >= r[0].start ? r[0] : null;
};
const sharedDays = (a, b) => Math.min(a.end, b.end) - Math.max(a.start, b.start) + 1;
/** True when the tool can read most of the state's season dates (it can't read IDFG's "Nov 1 - Nov 24" yet). */
const readsSeasons = (slug) => {
  const t = freeToolsFor(slug);
  return t.HUNTS.filter((h) => t.core.parseSeasonRange(h.seasonDatesText)).length * 2 > t.HUNTS.length;
};

let example;
/**
 * A real hunt to open the overlap tool with: { slug, hunt, result } or null. The first hunt, in code order, with 5 to 8
 * overlapping hunts of two or more species, one season each, whose overlap days match the calendar.
 */
export function overlapExample() {
  if (example !== undefined) return example;
  example = null;
  for (const slug of TOOL_STATE_SLUGS) {
    const t = freeToolsFor(slug);
    for (const hunt of t.HUNTS) {
      const own = oneRange(hunt);
      if (!own || hunt.isGeneral) continue;
      const result = t.overlapPressure({ code: hunt.huntNumber });
      const rows = result.rows;
      if (rows.length < 5 || rows.length > 8 || new Set(rows.map((r) => r.hunt.species)).size < 2) continue;
      if (!rows.every((r) => { const o = oneRange(r.hunt); return o && sharedDays(own, o) === r.overlapDays; })) continue;
      return (example = { slug, hunt, result });
    }
  }
  return example;
}
const exampleChart = (level) => {
  const x = overlapExample();
  return x ? overlapChart({ slug: x.slug, hunt: x.hunt, rows: x.result.visibleRows, hidden: x.result.hiddenCount, level }) : '';
};

const poolChart = () => chartCard({
  title: 'Oregon gives 75% of a hunt’s tags to points',
  sub: 'How each controlled hunt’s tags are split between first-choice applicants',
  body: splitBar([{ label: 'Most preference points first', cls: 'c-usfs', value: 75 }, { label: 'Drawn at random', cls: 'c-blm', value: 25 }], { label: 'Share of the tags' }),
  note: 'Bighorn sheep, mountain goat and Premium Hunts are random draws and don’t use points.',
});
const creepChart = () => chartCard({
  title: 'How fast the draw level climbs in this tool',
  sub: 'Point creep the tool assumes for each kind of hunt, in points a year',
  body: barList([['Normal hunt', 0.04], ['Better hunt', 0.085], ['Premium hunt', 0.13], ['Big Three elk hunt', 0.17]].map(([label, value]) => ({ label, value, tip: `${label}: ${value} points a year` })), { format: (n) => String(n) }),
  note: 'These are HuntPlan’s planning assumptions, not agency figures. You gain one point a year, so your net gain is 1 minus the creep.',
});
const TOOL_CHARTS = { 'draw-odds': poolChart, 'seed-calculator': poolChart, 'target-hunts': creepChart };

const svg = (d) => `<svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  'draw-odds': svg('<path d="M4 20V11M10 20V4M16 20v-7M22 20H2"/>'),
  'seed-calculator': svg('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>'),
  'target-hunts': svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/>'),
  'overlap-pressure': svg('<path d="M3 6h11M8 12h13M5 18h9"/>'),
  'second-choice': svg('<path d="M4 6h10M4 12h6M4 18h4"/><path d="m14 15 3 3 5-6"/>'),
  'my-hunt-plan': svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
};

const lockItems = {
  'draw-odds': ['First-choice chance at your party’s points', 'Random vs preference path and crossover', 'Second-choice and combined odds'],
  'seed-calculator': ['Point-pool cutoff group and your point-pool chance', 'Random-pool and leftover seed estimates', 'Your odds from your distance ABOVE the seed'],
  'target-hunts': ['Estimated draw year with point creep', 'Status and projected points', 'Better path options'],
  'overlap-pressure': ['Target, random-pool odds and second-choice outlook for each overlapping hunt'],
  'second-choice': ['Every real second-choice hunt with its odds'],
  'my-hunt-plan': ['Five application options a year with draw chances', 'Point resets and second-choice backups', 'Advisor notes for each year'],
};

function statesLine(tool) {
  return toolStates()
    .map((s) => `<li><strong>${esc(s.name)}:</strong> ${toolAppliesTo(tool, s.slug) ? 'available' : 'does not apply'}${EXPLAIN[tool.key]?.states?.[s.slug] ? ` — ${esc(EXPLAIN[tool.key].states[s.slug])}` : ''}${tool.key === 'overlap-pressure' && !readsSeasons(s.slug) ? `. It can’t read ${esc(s.agencyShort)}’s season dates yet, so no overlaps show.` : ''}</li>`)
    .join('');
}

function toolBody(tool) {
  const ex = EXPLAIN[tool.key] || { inputs: [], computes: [] };
  const states = toolStates().map((s) => ({ slug: s.slug, name: s.name, agency: s.agencyShort || s.agency, applies: toolAppliesTo(tool, s.slug), hasPoints: !!s.hasPoints }));
  const lockState = { name: states.filter((s) => s.applies).map((s) => s.name).join(' or ') || 'state' };
  const free = tool.key === 'overlap-pressure';
  const ex0 = free ? overlapExample() : null;
  return `${crumbs([['/', 'Home'], ['/tools/', 'Tools'], [`/tools/${tool.key}/`, tool.title]])}
${pageHead('Planning tools', esc(tool.title), esc(tool.summary))}
<section class="section section-tight"><div class="wrap state-layout">
  <div class="hunt-main">
    <div id="tool-app" class="tool-app" data-tool="${esc(tool.key)}" data-states='${esc(JSON.stringify(states))}'${ex0 ? ` data-example="${esc(ex0.hunt.huntNumber)}" data-example-state="${esc(ex0.slug)}"` : ''} aria-live="polite">
      ${free ? `<div class="tool-example"><p class="small">Loading hunts…</p>${exampleChart('h2')}</div>` : proLock(tool.title, lockItems[tool.key] || [], lockState, 'tool-lock')}
    </div>
    <h2 class="h-sub">How it works</h2>
    ${TOOL_CHARTS[tool.key] ? TOOL_CHARTS[tool.key]() : ''}
    <div class="tool-explain">
      <div><h3>You enter</h3><ul>${ex.inputs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <div><h3>It works out</h3><ul>${ex.computes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    </div>
    ${ex.note ? `<p class="small">${esc(ex.note)}</p>` : ''}
    <h2 class="h-sub">States</h2>
    <ul class="link-list">${statesLine(tool)}</ul>
    <p class="small">Same math as the ${esc(tool.app)} screen in the HuntPlan apps, run on the same app data. Numbers come only from the agencies’ published data; anything they did not publish says so.</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side">
    <div class="side-card"><h3>Planning tools</h3>${TOOLS.map((t) => (t.key === tool.key ? `<span aria-current="page"><strong>${esc(t.title)}</strong></span>` : `<a href="/tools/${esc(t.key)}/">${esc(t.title)}</a>`)).join('')}<a href="/tools/">All tools →</a></div>
    <div class="side-card"><h3>More planning</h3><a href="/hunts/">Hunt Explorer</a><a href="/five-year-plan/">Five-Year Planner</a><a href="/pricing/">Plans &amp; pricing</a></div>
  </aside>
</div></section>
${CHART_ASSETS}
<script type="module" src="/js/tools.js"></script>`;
}

function indexBody() {
  return `${crumbs([['/', 'Home'], ['/tools/', 'Tools']])}
${pageHead('Planning tools', 'Draw planning tools', 'The HuntPlan apps’ planning tools on the web: draw odds for your party, the seed calculator, years to draw, overlapping hunt pressure, second-choice search and the My Hunt Plan advisor. Included with a subscription, the same as Pro in the apps.')}
<section class="section section-tight"><div class="wrap">
  ${exampleChart() ? `<div class="tool-feature">
    <div><p class="tool-feature-tag"><span class="chip">Free</span></p><h2>Overlapping Hunt Pressure</h2>
      <p>Type a hunt code and see every other hunt open in the same ground at the same time, with its tag number. No account needed.</p>
      <p><a class="btn btn-accent" href="/tools/overlap-pressure/">Check your hunt</a></p></div>
    ${exampleChart()}
  </div>` : ''}
  <h2 class="h-sub">All planning tools</h2>
  <div class="tool-grid">
    ${TOOLS.map((t) => `<a class="link-card tool-card" href="/tools/${esc(t.key)}/">
      ${ICONS[t.key] || ''}<h3>${esc(t.title)}</h3>
      <p>${esc(t.summary)}</p>
      <p class="tool-card-states">${toolStates().map((s) => `<span class="chip chip-sm${toolAppliesTo(t, s.slug) ? '' : ' chip-off'}">${esc(s.name)}${toolAppliesTo(t, s.slug) ? '' : ': does not apply'}</span>`).join(' ')}${t.key === 'overlap-pressure' ? ' <span class="chip chip-sm">Free</span>' : ' <span class="pill pill-pro">Pro</span>'}</p>
    </a>`).join('\n    ')}
  </div>
  <div class="callout">
    <p><strong>Subscribers:</strong> sign in with your HuntPlan account to use the tools. Your hunters, target hunts and plan choices in these tools are kept on this device.</p>
    <p>Idaho has no preference points, so the Seed Calculator and the years-to-draw tool do not apply there, as in the Idaho app.</p>
  </div>
  ${disclaimerBlock()}
</div></section>
${CHART_ASSETS}`;
}

/** /tools/ and /tools/<key>/ for every tool. */
export function pages() {
  const out = [{
    path: 'tools/',
    title: 'Hunt draw planning tools — draw odds, seed calculator, My Hunt Plan',
    description: 'HuntPlan planning tools on the web: first, second and combined draw odds for your party, the seed calculator, years to draw with point creep, overlapping hunt pressure, second-choice search and the My Hunt Plan advisor.',
    body: indexBody(),
    bodyClass: 'tools',
    styles: STYLES,
  }];
  for (const t of TOOLS) {
    out.push({
      path: `tools/${t.key}/`,
      title: `${t.title} — HuntPlan planning tools`,
      description: `${t.summary} Same math as the HuntPlan apps.`,
      body: toolBody(t),
      bodyClass: 'tools',
      styles: STYLES,
    });
  }
  return out;
}

export default pages;
