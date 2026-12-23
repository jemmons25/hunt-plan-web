import { SITE, ACCESS } from '../site.config.mjs';
import { STATES, LIVE_STATES, SOON_STATES, SOURCE_CATEGORIES, APPS_COVERED } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock, DISCLAIMER } from './layout.mjs';
import { stateData, dataYearOf, changelogEntries } from './site-data.mjs';
import { huntPages, huntTable, huntIndex } from './hunt-pages.mjs';

const mail = `<a href="mailto:${esc(SITE.supportEmail)}">${esc(SITE.supportEmail)}</a>`;
const dataYearLabel = (s) => (dataYearOf(s) ? `${esc(dataYearOf(s))} data` : 'Data Coming Soon');

// App-tier assets for pages with a front-end mount point (ARCHITECTURE).
const app = (name) => `<link rel="stylesheet" href="/app.css">\n<script type="module" src="/js/${name}.js"></script>`;

const fmtDate = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  if (!m) return d ? String(d) : '';
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

const icon = {
  find: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8"/></svg>',
  odds: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  plan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19 9 6l5 9 3-5 3 9z"/></svg>',
  years: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  code: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h10M4 17h7"/><path d="m16 15 2 2 4-4"/></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
};

const stateCard = (s) =>
  s.status === 'available'
    ? `<a class="state-card" href="/${s.slug}/">
        <span class="state-abbr">${s.abbr}</span>
        <span class="state-name">${esc(s.name)}</span>
        <span class="pill ${s.hasPoints ? 'pill-points' : 'pill-random'}">${esc(s.pointSystem)}</span>
        <span class="state-species">${esc(s.species.slice(0, 4).join(' · '))}</span>
        <span class="state-go">Explore ${esc(s.name)} →</span>
      </a>`
    : `<div class="state-card state-soon" aria-label="${esc(s.name)} — coming soon"><span class="state-abbr">${s.abbr}</span><span class="state-name">${esc(s.name)}</span><span class="pill pill-soon">Coming soon</span></div>`;

const comingSoon = (title, text) => `
<div class="empty-state">
  <span class="pill pill-soon">Data Coming Soon</span>
  <h2>${title}</h2>
  <p>${text}</p>
</div>`;

const legalWrap = (inner) => `<section class="section"><div class="wrap prose">${inner}</div></section>`;

// ---------------------------------------------------------------------------

export function pages() {
  const P = [];
  const add = (path, title, description, body, bodyClass, extra = {}) => P.push({ path, title, description, body, bodyClass, ...extra });

  // HOME ---------------------------------------------------------------------
  add(
    '',
    'Home',
    SITE.description,
    `
<section class="hero topo">
  <div class="wrap hero-grid">
    <div>
      <p class="eyebrow">Western draw planning · ${LIVE_STATES.map((s) => s.name).join(' · ')}</p>
      <h1>Draw Smarter.<br>Scout Harder.<br><span class="accent">Hunt More.</span></h1>
      <p class="lead">HuntPlan turns western draw information into an actual hunting strategy: what to apply for, what you can realistically draw, where to build points, and how to plan the next five years — down to the hunt code you enter on the application.</p>
      <div class="cta-row">
        <a class="btn btn-accent" href="/strategy/">Start Planning</a>
        <a class="btn btn-ghost" href="/states/">Explore States</a>
      </div>
    </div>
    <div class="hero-panel" aria-label="Example of a HuntPlan application plan layout">
      <div class="panel-head"><span>Your application plan</span><span class="pill pill-soon">Preview</span></div>
      <ol class="plan-steps">
        ${LIVE_STATES.map(
          (s) => `<li><span class="state-abbr sm">${s.abbr}</span><div><strong>${esc(s.name)}</strong><span>${s.hasPoints ? 'Burn or build points · first &amp; second choice' : 'Random draw · pick odds vs. quality'}</span></div></li>`
        ).join('')}
        <li class="muted-row"><span class="state-abbr sm">+</span><div><strong>Five-Year Plan</strong><span>Coordinate every state, every year</span></div></li>
      </ol>
      <p class="panel-note">Layout preview. Odds and hunt codes appear here once each state’s verified data year is loaded.</p>
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <p class="eyebrow">How it works</p>
    <h2 class="h-section">From giant spreadsheets to a plan you can apply with</h2>
    <div class="steps">
      <div class="step">${icon.find}<h3>Find hunts</h3><p>Filter by state, species, weapon, unit and residency — or jump straight to a hunt code.</p></div>
      <div class="step">${icon.odds}<h3>Understand your odds</h3><p>See how each state actually draws: preference points in Oregon, random draws in Idaho and New Mexico.</p></div>
      <div class="step">${icon.plan}<h3>Build your strategy</h3><p>First choices, realistic second choices, long shots and point-building — balanced across states.</p></div>
      <div class="step">${icon.years}<h3>Plan multiple years</h3><p>Line up when to burn points, when to build, and which annual draws to keep entering.</p></div>
    </div>
  </div>
</section>

<section class="section section-alt">
  <div class="wrap">
    <div class="section-head"><div><p class="eyebrow">States</p><h2 class="h-section">Every state draws differently. HuntPlan treats them that way.</h2></div><a class="link-more" href="/states/">All states →</a></div>
    <div class="state-grid">${STATES.slice(0, 6).map(stateCard).join('')}</div>
  </div>
</section>

<section class="section">
  <div class="wrap split">
    <div>
      <p class="eyebrow">Multi-state strategy</p>
      <h2 class="h-section">One plan across every western state you apply in</h2>
      <p>Most hunters apply in more than one state. HuntPlan coordinates them: which states to build points in, which give you an annual chance, where to take a long shot, and which hunts overlap on the calendar.</p>
      <ul class="checks">
        <li>Point-building states vs. annual random draws</li>
        <li>Overlapping seasons flagged before you apply</li>
        <li>Separate plans for each hunter in your party</li>
      </ul>
    </div>
    <div class="feature-card">
      ${icon.code}
      <h3>Recommendation → official hunt code</h3>
      <p>Every recommendation ends in the hunt code you actually enter on the state application, with the data year and the official source it came from.</p>
      <a class="link-more" href="/methodology/">How we handle data →</a>
    </div>
  </div>
</section>

<section class="section section-dark topo">
  <div class="wrap split">
    <div>
      <p class="eyebrow">Five-Year Plan</p>
      <h2 class="h-section">Know what you’re hunting in 2031 before you apply in 2027</h2>
      <p>Lay out each year: where you expect to draw, where you’re building, and where you’re rolling the dice. Update it as results come in.</p>
      <a class="btn btn-accent" href="/five-year-plan/">See the Five-Year Plan</a>
    </div>
    <div class="timeline" aria-label="Five-year plan concept">
      ${['Build', 'Build', 'Draw', 'Long shot', 'Draw']
        .map((t, i) => `<div class="tl-year"><span class="tl-label">Year ${i + 1}</span><span class="tl-bar tl-${t.replace(' ', '-').toLowerCase()}">${t}</span></div>`)
        .join('')}
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap split">
    <div>
      <p class="eyebrow">Subscriptions</p>
      <h2 class="h-section">Choose one state or unlock multiple states</h2>
      <p>Pay for the states you hunt. Start with one, add more as your plan grows. One account works on the website and in the HuntPlan apps.</p>
      <a class="btn btn-ghost" href="/pricing/">Pricing &amp; plans</a>
    </div>
    <div class="trust">
      ${icon.shield}
      <h3>Sourced from wildlife agencies. Independent of them.</h3>
      <p>HuntPlan’s data comes from the published records of state wildlife agencies, and every figure is tied to its source and data year. HuntPlan is not a government agency and does not replace official regulations.</p>
      <a class="link-more" href="/sources/">Official sources →</a>
    </div>
  </div>
</section>

<section class="section cta-band topo">
  <div class="wrap center">
    <h2 class="h-section">Build your HuntPlan</h2>
    <p class="lead">Stop guessing on application day.</p>
    <a class="btn btn-accent" href="/strategy/">Start Planning</a>
  </div>
</section>
<div class="wrap">${disclaimerBlock()}</div>`,
    'home'
  );

  // STATES -------------------------------------------------------------------
  add(
    'states/',
    'States',
    'HuntPlan state modules for western big game draws: Oregon, Idaho and New Mexico, with more western states coming.',
    `${pageHead('States', 'Western states', 'Each state is its own system with its own draw rules. HuntPlan never forces one state’s logic onto another.')}
<section class="section"><div class="wrap">
  <h2 class="h-sub">Available now</h2>
  <div class="state-grid">${LIVE_STATES.map(stateCard).join('')}</div>
  <h2 class="h-sub">Coming soon</h2>
  <div class="state-grid">${SOON_STATES.map(stateCard).join('')}</div>
  ${disclaimerBlock()}
</div></section>`
  );

  // STATE PAGES ---------------------------------------------------------------
  for (const s of LIVE_STATES) {
    add(
      `${s.slug}/`,
      `${s.name} Hunt Planning`,
      `${s.name} big game draw planning: ${s.pointSystem.toLowerCase()}, hunt codes, draw odds and application strategy. ${s.summary.slice(0, 80)}`,
      `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${s.slug}/`, s.name]])}
${pageHead(`${s.agencyShort} draw · ${dataYearLabel(s)}`, `${esc(s.name)} hunt planning`, esc(s.summary))}
<section class="section"><div class="wrap state-layout">
  <div>
    ${!s.hasPoints ? `<div class="callout"><strong>No Preference Point System.</strong> ${esc(s.name)} does not use preference or bonus points for its draw. Every application is a fresh chance each year.</div>` : ''}
    <h2 class="h-sub">How ${esc(s.name)} draws</h2>
    <dl class="facts">${s.drawFacts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <p class="small">Draw rules summarized for planning. Confirm current rules with the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a> before applying.</p>
    <h2 class="h-sub">How HuntPlan plans ${esc(s.name)}</h2>
    <ul class="checks">${s.strategyNotes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
    <h2 class="h-sub" id="hunts">${esc(s.name)} hunts</h2>
    ${huntTable(s) || comingSoon(`${esc(s.name)} hunt data is being verified`, `Hunt codes, quotas and draw odds will appear here once the data year is verified against ${esc(s.agencyShort)} sources. HuntPlan never shows estimated or placeholder hunts.`)}
  </div>
  <aside class="side">
    <div class="side-card"><h3>Species</h3><ul class="tags">${s.species.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <div class="side-card"><h3>Data year</h3><p>${dataYearLabel(s)}</p><a href="/methodology/">How data years work</a></div>
    <div class="side-card"><h3>Official sources</h3><p>${esc(s.agency)}</p><a href="/sources/${s.slug}/">${esc(s.name)} sources →</a></div>
    <div class="side-card"><h3>${esc(s.name)} app</h3><a href="/apps/${s.slug}/">HuntPlan ${esc(s.name)} →</a></div>
  </aside>
</div>
<div class="wrap">${disclaimerBlock()}</div></section>`
    );
  }

  // HUNT FINDER / STRATEGY / FIVE-YEAR / ACCOUNT (app tier) --------------------
  const finderStates = LIVE_STATES.map((s) => ({ slug: s.slug, name: s.name, hasPoints: !!s.hasPoints, species: s.species, dataYear: dataYearOf(s) }));
  const statesWithHunts = LIVE_STATES.filter((s) => huntIndex(s.slug).length);
  add(
    'hunts/',
    'Hunt Finder',
    'Search western draw hunts by state, species, weapon, unit or official hunt code.',
    `${pageHead('Hunt Finder', 'Find hunts by state, species or hunt code', 'Search by the hunt code printed in the regulations, or filter by state, species, weapon, unit and residency.')}
<section class="section"><div class="wrap">
  <div id="hunt-finder" data-states='${esc(JSON.stringify(finderStates))}'>
    ${
      statesWithHunts.length
        ? `<h2 class="h-sub">Browse hunts by state</h2><ul class="checks">${statesWithHunts
            .map((s) => `<li><a href="/${s.slug}/#hunts">${esc(s.name)} hunts</a> · ${dataYearLabel(s)} · ${huntIndex(s.slug).length} hunt codes</li>`)
            .join('')}</ul><p class="small">Search, filters, saving and comparison need JavaScript turned on.</p>`
        : comingSoon('Hunt data is being verified', 'The Hunt Finder fills in as each state’s data year is verified against official agency sources. Every hunt will show its hunt code, data year and source.')
    }
  </div>
  <p class="small"><a href="/hunts/compare/">Compare saved hunts →</a></p>
  ${disclaimerBlock()}
</div></section>
${app('hunt-finder')}`
  );

  add(
    'hunts/compare/',
    'Compare Hunts',
    'Compare western draw hunts side by side: hunt code, season, units, weapon and — for subscribers — odds and quotas.',
    `${crumbs([['/', 'Home'], ['/hunts/', 'Hunt Finder'], ['/hunts/compare/', 'Compare']])}
${pageHead('Hunt Finder', 'Compare hunts', 'Put hunts side by side before you choose your first, second and long-shot applications.')}
<section class="section"><div class="wrap">
  <div id="compare">
    <div class="empty-state">
      <h2>Pick hunts to compare</h2>
      <p>Add hunts from the <a href="/hunts/">Hunt Finder</a> or your saved hunts, then compare them here. Comparison needs JavaScript and, for odds and quotas, a subscription to that state.</p>
    </div>
  </div>
  ${disclaimerBlock()}
</div></section>
${app('compare')}`
  );

  add(
    'strategy/',
    'Strategy',
    'How HuntPlan builds a multi-state western draw strategy: first choices, second choices, long shots, point building and annual opportunity.',
    `${pageHead('Strategy', 'The strategy is the product', 'The statistics are the input. HuntPlan’s job is to turn them into decisions you can apply with.')}
<section class="section"><div class="wrap">
  <div class="steps three">
    <div class="step"><h3>Realistic draws</h3><p>Hunts you can expect to draw in the next year or two, based on how each state’s draw actually works.</p></div>
    <div class="step"><h3>Long shots</h3><p>Quality hunts worth an application every year — Oregon Premium Hunts, New Mexico top units, Idaho trophy hunts.</p></div>
    <div class="step"><h3>Point building</h3><p>Where to build points, how many it historically took, and when to stop building and burn them.</p></div>
  </div>
  <h2 class="h-sub">Questions HuntPlan answers</h2>
  <ul class="checks two-col">
    <li>What hunts should I apply for?</li><li>What can I realistically draw?</li>
    <li>What should be my first choice?</li><li>Are there useful second-choice opportunities?</li>
    <li>Which states should I build points in?</li><li>Which states give me annual opportunities?</li>
    <li>Where should I take long-shot chances?</li><li>Which hunts overlap?</li>
    <li>How do I coordinate several state applications?</li><li>What hunt code do I actually enter?</li>
  </ul>
  ${
    statesWithHunts.length
      ? `<div class="callout"><strong>Strategy tools.</strong> Personalized recommendations use verified hunt data and are included with a state subscription. Build yours in the <a href="/five-year-plan/">Five-Year Planner</a>.</div>`
      : comingSoon('Strategy tools open with the first verified data year', 'Personalized recommendations require verified hunt data. They’ll be available to subscribers as each state’s data is loaded.')
  }
  ${disclaimerBlock()}
</div></section>`
  );

  add(
    'five-year-plan/',
    'Five-Year Plan',
    'Plan your western hunting applications five years out: point building, expected draws and annual long shots.',
    `${pageHead('Five-Year Plan', 'Plan the next five years', 'Most great western hunts take years to set up. The Five-Year Plan lays out each year across every state you apply in.')}
<section class="section"><div class="wrap split">
  <div>
    <ul class="checks">
      <li>Year-by-year view of every state and hunter</li>
      <li>Projected point totals in point states</li>
      <li>Annual random-draw entries kept in the plan</li>
      <li>Season overlaps flagged across states</li>
      <li>Updates as each year’s draw results come in</li>
    </ul>
  </div>
  <div id="planner" data-states='${esc(JSON.stringify(finderStates))}'>
    <div class="empty-state">
      <h2>Your Five-Year Plan</h2>
      <p>The planner runs in your browser and saves to your HuntPlan account. Turn on JavaScript and <a href="/account/">sign in</a> to build a plan. It uses verified data only — never projections dressed up as facts. Where data hasn’t been verified, it shows Data Coming Soon.</p>
    </div>
  </div>
</div><div class="wrap">${disclaimerBlock()}</div></section>
${app('planner')}`
  );

  add(
    'account/',
    'Account',
    'Sign in to your HuntPlan account, manage state access, hunter profiles, saved hunts and account deletion.',
    `${pageHead('Account', 'Your HuntPlan account', 'One account works on the website and in every HuntPlan app.')}
<section class="section"><div class="wrap narrow">
  <div id="account-app">
    <div class="empty-state">
      <h2>Sign in to HuntPlan</h2>
      <p>Signing in, creating an account and managing your access need JavaScript turned on in your browser.</p>
    </div>
    <h2 class="h-sub">What your account includes</h2>
    <ul class="checks">
      <li>My Access — which states your subscription includes</li>
      <li>Hunter profiles for you and your party</li>
      <li>Saved hunts and your Five-Year Plan</li>
      <li>Account → Delete Account, which permanently deletes your account and data</li>
    </ul>
    <h2 class="h-sub">States</h2>
    <table class="table"><thead><tr><th>State</th><th>Access</th></tr></thead><tbody>
    ${STATES.slice(0, 5).map((s) => `<tr><td>${esc(s.name)}</td><td>${s.status === 'available' ? 'Available by subscription' : 'Coming soon'}</td></tr>`).join('')}
    </tbody></table>
  </div>
  <p class="small">Need help? Visit the <a href="/support/">Support Center</a>. To delete an account, see <a href="/delete-account/">Delete your account</a>.</p>
</div></section>
${app('account')}`
  );

  add(
    'account/reset/',
    'Reset Password',
    'Choose a new password for your HuntPlan account.',
    `${pageHead('Account', 'Reset your password', '')}
<section class="section"><div class="wrap narrow">
  <div id="reset-app">
    <div class="empty-state">
      <h2>Choose a new password</h2>
      <p>Open the link from your password-reset email in a browser with JavaScript turned on. Reset links expire; if yours has, request a new one from <a href="/account/">Sign in</a> → Forgot password.</p>
    </div>
  </div>
  <p class="small">Didn’t ask for a reset? You can ignore the email — your password stays the same. Questions: ${mail}.</p>
</div></section>
${app('account')}`,
    undefined,
    { noindex: true }
  );

  // PRICING ------------------------------------------------------------------
  add(
    'pricing/',
    'Pricing & Plans',
    'HuntPlan subscription options: unlock one western state or several.',
    `${pageHead('Pricing &amp; Plans', 'Choose one state or unlock multiple states', 'Pay for the states you hunt. Add more any time.')}
<section class="section"><div class="wrap">
  <div id="plans" data-src="/api/offerings">
    <div class="plans">
      <div class="plan"><h3>Single state</h3><p>Full access to one HuntPlan state: hunt data, odds, strategy and the Five-Year Plan for that state.</p><p class="price">Price shown before purchase</p></div>
      <div class="plan plan-featured"><h3>Multi-state</h3><p>Unlock several states and plan across all of them in one place.</p><p class="price">Price shown before purchase</p></div>
    </div>
  </div>
  <h2 class="h-sub">What’s free and what’s included</h2>
  <div class="split">
    <div><h3>Free, no account needed</h3><ul class="checks">${ACCESS.public.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <div><h3>Included with a state subscription</h3><ul class="checks">${ACCESS.paid.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
  </div>
  <div class="callout">
    <strong>Before you subscribe.</strong> Every plan shows its exact price, billing period, included states and renewal terms before purchase. Subscriptions renew automatically until cancelled; you can cancel any time through the store or account you subscribed with. See <a href="/billing-help/">Subscription &amp; billing help</a>, the <a href="/terms/">Terms of Use</a> and the <a href="/privacy/">Privacy Policy</a>.
  </div>
</div></section>
${app('pricing')}`
  );

  // SOURCES ------------------------------------------------------------------
  add(
    'sources/',
    'Official Data Sources',
    'The official state wildlife agency sources behind HuntPlan data for Oregon, Idaho and New Mexico.',
    `${pageHead('Sources', 'Official data sources', 'HuntPlan data comes from state wildlife agencies. These are the agencies, and the authorities you should always confirm with.')}
<section class="section"><div class="wrap">
  <div class="source-grid">
  ${LIVE_STATES.map(
    (s) => `<div class="source-card"><span class="state-abbr">${s.abbr}</span><h2>${esc(s.name)}</h2><p>${esc(s.agency)}</p><p><a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agencyUrl.replace(/^https:\/\//, '').replace(/\/$/, ''))}</a></p><a class="link-more" href="/sources/${s.slug}/">All ${esc(s.name)} sources →</a></div>`
  ).join('')}
  </div>
  ${disclaimerBlock()}
</div></section>`
  );

  for (const s of LIVE_STATES) {
    const reg = stateData(s.slug).sources;
    const known = new Set(SOURCE_CATEGORIES.map((c) => c[2]));
    const other = reg.filter((x) => !known.has(x.category));
    const srcCell = (key) => {
      const hits = reg.filter((x) => x.category === key);
      return hits.length
        ? hits
            .map((x) => `<a href="${esc(x.url)}" rel="noopener">${esc(x.title || x.url)}</a>${x.year ? ` (${esc(x.year)})` : ''}${x.retrievedAt ? `<br><span class="small">Retrieved ${esc(fmtDate(x.retrievedAt))}</span>` : ''}`)
            .join('<br>')
        : `Listed with the verified data year · <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agencyShort)}</a>`;
    };
    add(
      `sources/${s.slug}/`,
      `${s.name} Official Sources`,
      `Official ${s.agency} sources for ${s.name} regulations, hunt codes, draw data, quotas and harvest statistics used by HuntPlan.`,
      `${crumbs([['/', 'Home'], ['/sources/', 'Sources'], [`/sources/${s.slug}/`, s.name]])}
${pageHead(`${s.name} · ${dataYearLabel(s)}`, `${esc(s.name)} official sources`, `Primary source: <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>.`)}
<section class="section"><div class="wrap">
  <table class="table">
    <thead><tr><th>Information</th><th>What it covers</th><th>Source document</th></tr></thead>
    <tbody>${SOURCE_CATEGORIES.map(([k, v, key]) => `<tr><td><strong>${esc(k)}</strong></td><td>${esc(v)}</td><td>${srcCell(key)}</td></tr>`).join('')}</tbody>
  </table>
  ${
    other.length
      ? `<h2 class="h-sub">Other sources</h2><ul>${other.map((x) => `<li><a href="${esc(x.url)}" rel="noopener">${esc(x.title || x.url)}</a>${x.publisher ? ` — ${esc(x.publisher)}` : ''}</li>`).join('')}</ul>`
      : ''
  }
  <p class="small">${reg.length ? `${reg.length} source document${reg.length === 1 ? '' : 's'} in the HuntPlan source registry for ${esc(s.name)}. ` : ''}When sources disagree, HuntPlan follows the agency’s current-year regulations and flags the conflict rather than guessing. See <a href="/methodology/">Data methodology</a> and <a href="/data-status/">Data status</a>. Found a problem? <a href="/report-data/">Report incorrect data</a>.</p>
  ${disclaimerBlock()}
</div></section>`
    );
  }

  // APP PAGES ----------------------------------------------------------------
  add(
    'apps/',
    'HuntPlan Apps',
    'HuntPlan mobile apps for western state hunt planning.',
    `${pageHead('Apps', 'HuntPlan apps', 'Each state has its own HuntPlan app, all using one HuntPlan account.')}
<section class="section"><div class="wrap"><div class="source-grid">
${LIVE_STATES.map((s) => `<a class="source-card" href="/apps/${s.slug}/"><span class="state-abbr">${s.abbr}</span><h2>HuntPlan ${esc(s.name)}</h2><p>${esc(s.pointSystem)} · ${esc(s.species.slice(0, 3).join(', '))}</p><span class="link-more">App details →</span></a>`).join('')}
</div></div></section>`
  );

  for (const s of LIVE_STATES) {
    add(
      `apps/${s.slug}/`,
      `HuntPlan ${s.name} App`,
      `HuntPlan ${s.name}: ${s.name} draw planning app with hunt codes, odds and strategy. Independent service, not affiliated with ${s.agencyShort}.`,
      `${crumbs([['/', 'Home'], ['/apps/', 'Apps'], [`/apps/${s.slug}/`, s.name]])}
${pageHead(`HuntPlan ${s.name}`, `HuntPlan ${esc(s.name)} app`, esc(s.summary))}
<section class="section"><div class="wrap state-layout">
  <div>
    <h2 class="h-sub">Features</h2>
    <ul class="checks"><li>Search ${esc(s.name)} hunts by official hunt code</li><li>${s.hasPoints ? 'Preference-point planning and target points' : 'Random-draw odds — no preference point system'}</li><li>Application strategy and saved hunts</li><li>Five-Year Planner across states</li><li>Data year and official source on every hunt</li></ul>
    <h2 class="h-sub">Supported species</h2><ul class="tags">${s.species.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h2 class="h-sub">Data year</h2><p>${dataYearLabel(s)}</p>
    <h2 class="h-sub">Official sources</h2><p>Information in this app is derived from the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>. See all <a href="/sources/${s.slug}/">${esc(s.name)} sources</a>.</p>
    <h2 class="h-sub">Subscriptions</h2><p>Full ${esc(s.name)} access requires a subscription, which renews automatically until cancelled. See <a href="/pricing/">Pricing</a> and <a href="/billing-help/">Billing help</a>.</p>
    <h2 class="h-sub">Get the app</h2><p>Store links will appear here when the app is published.</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side"><div class="side-card"><h3>App links</h3>
    <a href="/privacy/">Privacy Policy</a><a href="/terms/">Terms of Use</a><a href="/support/">Support</a><a href="/delete-account/">Delete account</a><a href="/disclaimer/">Government disclaimer</a>
  </div></aside>
</div></section>`
    );
  }

  // COMPLIANCE CENTER ---------------------------------------------------------
  const compLinks = [
    ['/privacy/', 'Privacy Policy', 'What we collect, why, and your choices.'],
    ['/privacy-choices/', 'Privacy Choices', 'Access, correct or delete your information.'],
    ['/delete-account/', 'Account Deletion', 'Delete your HuntPlan account and data.'],
    ['/terms/', 'Terms of Use', 'The rules for using HuntPlan.'],
    ['/support/', 'Support', 'Help with accounts, subscriptions and data.'],
    ['/contact/', 'Contact', 'Reach the HuntPlan team.'],
    ['/billing-help/', 'Subscription & Billing Help', 'Manage, restore or cancel subscriptions.'],
    ['/disclaimer/', 'Government Information Disclaimer', 'HuntPlan is not a government agency.'],
    ['/sources/', 'Official Data Sources', 'The agencies behind HuntPlan data.'],
    ['/methodology/', 'Data Methodology', 'How data is collected, verified and dated.'],
    ['/data-status/', 'Data Status', 'Which data years are verified, and when.'],
    ['/report-data/', 'Report Incorrect Data', 'Send a correction for a hunt.'],
  ];
  add(
    'compliance/',
    'Compliance & Support Center',
    'HuntPlan privacy, account deletion, terms, support, official sources and government information disclaimer.',
    `${pageHead('Compliance', 'Compliance &amp; Support Center', 'Permanent public pages for HuntPlan customers, app reviewers and anyone who wants to know how HuntPlan works.')}
<section class="section"><div class="wrap"><div class="link-grid">
${compLinks.map(([h, t, d]) => `<a class="link-card" href="${h}"><strong>${esc(t)}</strong><span>${esc(d)}</span></a>`).join('')}
</div></div></section>`
  );

  add(
    'disclaimer/',
    'Government Information Disclaimer',
    'HuntPlan is an independent service and is not affiliated with any state or federal wildlife agency.',
    `${pageHead('Disclaimer', 'Government information disclaimer', '')}
${legalWrap(`
<p class="callout"><strong>${esc(DISCLAIMER)}</strong></p>
<h2>What HuntPlan is</h2>
<p>HuntPlan is a privately operated planning service. It organizes publicly available information published by state wildlife agencies and adds analysis and strategy to help hunters decide where and how to apply.</p>
<h2>What HuntPlan is not</h2>
<ul><li>HuntPlan is not a government agency and does not represent any agency.</li><li>HuntPlan does not sell licenses or tags and does not submit draw applications.</li><li>HuntPlan does not replace official regulations. If HuntPlan and an official agency publication differ, the official publication controls.</li></ul>
<h2>Where the information comes from</h2>
<p>Government-derived information comes from the agencies listed on <a href="/sources/">Official data sources</a>: ${LIVE_STATES.map((s) => `<a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>`).join(', ')}.</p>
<h2>Always verify</h2>
<p>Seasons, hunt codes, quotas, boundaries and rules change. Confirm everything with the applicable agency before applying or hunting. If you find a mismatch, please <a href="/report-data/">report it</a>.</p>`)}`
  );

  add(
    'methodology/',
    'Data Methodology',
    'How HuntPlan collects, verifies, dates and corrects hunting data.',
    `${pageHead('Methodology', 'Data methodology', 'The hunting data is the input. Here’s how we make sure the input is right.')}
${legalWrap(`
<h2>Primary sources first</h2><p>HuntPlan uses official agency publications — regulations, draw results, quotas and harvest reports — as primary sources. Secondary sources are never used to override an agency’s current-year publication.</p>
<h2>Every figure has a data year and a source</h2><p>Each hunt, odds figure and quota is stored with the year it applies to and the document it came from. Pages display the data year so you always know what you’re looking at.</p>
<h2>Hunt codes are the key</h2><p>Every hunt is tied to the official hunt code you enter on your application. HuntPlan tracks hunt codes by year, because codes can be added, retired or reused.</p>
<h2>State-specific draw logic</h2><p>Oregon, Idaho and New Mexico draw differently, and HuntPlan models each one separately. Idaho and New Mexico have no preference point system and are never shown with points.</p>
<h2>No invented numbers</h2><p>If verified data isn’t available, HuntPlan shows <strong>Data Coming Soon</strong>. We do not estimate, fill in or display placeholder hunts, odds or applicant counts.</p>
<h2>Conflicts and corrections</h2><p>When sources conflict, HuntPlan follows the current-year official regulations and marks the hunt for review. Reported errors are checked against the source and corrected. <a href="/report-data/">Report incorrect data</a>.</p>
<h2>Data status</h2><p>See which data year is loaded for each state, when it was last verified and what changed on the <a href="/data-status/">Data status</a> page.</p>`)}`
  );

  add(
    'report-data/',
    'Report Incorrect Hunt Data',
    'Report incorrect hunt data on HuntPlan so it can be verified and corrected.',
    `${pageHead('Data corrections', 'Report incorrect hunt data', 'Spotted a wrong hunt code, date, quota or odds figure? Tell us and we’ll check it against the official source.')}
<section class="section"><div class="wrap narrow">
<form class="form" id="report-form" data-email="${esc(SITE.supportEmail)}" action="mailto:${esc(SITE.supportEmail)}" method="post" enctype="text/plain">
  <label>State<select name="state" required>${LIVE_STATES.map((s) => `<option value="${s.slug}">${esc(s.name)}</option>`).join('')}</select></label>
  <label>Hunt code<input name="huntCode" required></label>
  <label>Data year<input name="year" inputmode="numeric" pattern="[0-9]{4}"></label>
  <label>Issue<select name="issue"><option>Hunt code</option><option>Season dates</option><option>Quota / tags</option><option>Draw odds / applicants</option><option>Unit or boundary</option><option>Other</option></select></label>
  <label class="full">What’s wrong?<textarea name="explanation" rows="5" required></textarea></label>
  <label class="full">Source link (optional)<input name="source" type="url" placeholder="https://"></label>
  <label class="full">Your email (optional, so we can follow up)<input name="email" type="email" autocomplete="email"></label>
  <button class="btn btn-accent" type="submit">Send report</button>
  <p class="form-status small" role="status" aria-live="polite"></p>
</form>
<p class="small">Reports are stored so we can check them against the official source. If you include your email, we use it only to follow up on this report. You can also email ${mail} directly. See the <a href="/privacy/">Privacy Policy</a>.</p>
</div></section>
${app('report')}`
  );

  // DATA STATUS (spec §83) -------------------------------------------------------
  const log = changelogEntries();
  const stateName = (slug) => (STATES.find((x) => x.slug === slug) || {}).name || slug;
  add(
    'data-status/',
    'Data Status',
    'Which HuntPlan state data years are verified, when they were last checked, and what changed.',
    `${pageHead('Data', 'Data status', 'Which data years are loaded for each state, when they were last verified against official sources, and what changed.')}
<section class="section"><div class="wrap">
  <table class="table">
    <thead><tr><th>State</th><th>Data year</th><th>Status</th><th>Last verified</th><th>Sources</th></tr></thead>
    <tbody>${LIVE_STATES.map((s) => {
      const d = stateData(s.slug);
      const y = dataYearOf(s);
      const info = d.years.find((x) => String(x.year) === String(y)) || {};
      return `<tr><td><a href="/${s.slug}/">${esc(s.name)}</a></td><td>${y ? esc(y) : 'Data Coming Soon'}</td><td>${y ? esc(info.status || 'Loaded') : 'No verified data loaded yet'}</td><td>${info.verifiedAt ? esc(fmtDate(info.verifiedAt)) : '—'}</td><td><a href="/sources/${s.slug}/">${d.sources.length ? `${d.sources.length} in registry` : esc(s.agencyShort)}</a></td></tr>`;
    }).join('')}</tbody>
  </table>
  <h2 class="h-sub">Data changelog</h2>
  ${
    log.length
      ? `<ul class="changelog">${log
          .map((e) => `<li><strong>${esc(fmtDate(e.date))}</strong> · ${esc(stateName(e.state))}${e.year ? ` ${esc(e.year)}` : ''} — ${esc(e.summary)}</li>`)
          .join('')}</ul>`
      : comingSoon('No verified data loaded yet', 'Entries appear here as each state’s data year is verified against official agency sources, with the date it was loaded.')
  }
  <p class="small">Website build ${esc(SITE.version)}. How verification works: <a href="/methodology/">Data methodology</a>. Found a problem? <a href="/report-data/">Report incorrect data</a>.</p>
  ${disclaimerBlock()}
</div></section>`
  );

  // SUPPORT ------------------------------------------------------------------
  const faqs = [
    ['Contact support', `Email ${mail}. We answer every message, usually within two business days.`],
    ['Login problems / reset password', 'On <a href="/account/">Sign in</a>, choose “Forgot password” and enter your account email. We email a single-use reset link that expires after a short time. If it doesn’t arrive within a few minutes, check spam, then contact support from the email address on your account.'],
    ['Subscription help', 'See <a href="/billing-help/">Subscription &amp; billing help</a> for plans, renewals and receipts.'],
    ['Restore purchases', 'In the app, open Account → Restore Purchases while signed in to the same HuntPlan account and the same Apple or Google account you subscribed with. Your HuntPlan account is the customer ID for subscriptions, so access follows your account across the website and apps.'],
    ['Access missing after purchase', 'Sign in with the same HuntPlan account you purchased with, then check <a href="/account/">Account → My Access</a>. In the app, use Restore Purchases. If a state still shows locked, email us your receipt and we’ll fix it.'],
    ['Add a state', 'Open <a href="/account/">Account → My Access</a> or <a href="/pricing/">Pricing</a> and choose the state or multi-state plan you want.'],
    ['Cancel a subscription', 'Cancel in the store you subscribed through (App Store or Google Play). For website purchases, email support from your account address and we’ll cancel it. Deleting the app — or your HuntPlan account — does not cancel a store subscription.'],
    ['Account deletion', 'Signed in: <a href="/account/">Account → Delete Account</a>. Not signed in or no app installed: see <a href="/delete-account/">Delete your account</a>.'],
    ['Report incorrect hunt data', 'Use the <a href="/report-data/">data report form</a>. See what’s loaded on <a href="/data-status/">Data status</a>.'],
    ['Draw data or hunt code questions', 'HuntPlan shows the official hunt code and source for each hunt. For rule questions, the issuing agency is the authority — see <a href="/sources/">Official sources</a>.'],
    ['App installation & technical problems', 'Update to the latest app version and your device’s latest OS. If the problem continues, email us your device model, OS version and a screenshot.'],
  ];
  add(
    'support/',
    'Support Center',
    'Get help with your HuntPlan account, subscription, data and apps.',
    `${pageHead('Support', 'Support Center', `Questions about your account, subscription or hunt data? Email ${mail}.`)}
<section class="section"><div class="wrap narrow">
  <div class="faq">${faqs.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
</div></section>`
  );

  add(
    'contact/',
    'Contact',
    'Contact the HuntPlan team.',
    `${pageHead('Contact', 'Contact HuntPlan', '')}
${legalWrap(`<p>Email: ${mail}</p><p>For account, subscription, privacy and data questions, email is the fastest way to reach us. Please include the email address on your HuntPlan account.</p><ul><li><a href="/support/">Support Center</a></li><li><a href="/report-data/">Report incorrect data</a></li><li><a href="/delete-account/">Delete your account</a></li></ul>`)}`
  );

  add(
    'billing-help/',
    'Subscription & Billing Help',
    'Manage, restore and cancel HuntPlan subscriptions on the App Store, Google Play and the web.',
    `${pageHead('Billing', 'Subscription &amp; billing help', '')}
${legalWrap(`
<h2>How subscriptions work</h2><p>A HuntPlan subscription unlocks one or more states. The exact price, billing period, included states and renewal terms are shown before you confirm a purchase. Subscriptions renew automatically at the end of each period unless cancelled at least 24 hours before renewal.</p>
<h2>Manage or cancel</h2>
<ul><li><strong>Apple App Store:</strong> Settings → your name → Subscriptions → HuntPlan.</li><li><strong>Google Play:</strong> Play Store → profile → Payments &amp; subscriptions → Subscriptions → HuntPlan.</li><li><strong>Website purchases:</strong> your plan is shown in <a href="/account/">Account → My Access</a>. To cancel, email ${mail} from your account address.</li></ul>
<p>Deleting the app or your account does not cancel a store subscription — cancel it in the store first.</p>
<h2>Restore purchases</h2><p>In the app, go to Account → Restore Purchases. Use the same store account and HuntPlan account you subscribed with.</p>
<h2>Refunds</h2><p>App Store and Google Play purchases are refunded by Apple or Google under their policies. For website purchases, contact ${mail}.</p>`)}`
  );

  // LEGAL ----------------------------------------------------------------------
  // Shared attorney-review marker (HTML comment — not visible on the page).
  const attorneyNote = (page) =>
    `<!-- INTERNAL — ATTORNEY REVIEW REQUIRED: the ${page} text below was drafted to match the system as built (Cloudflare D1 accounts, hashed passwords, hp_session cookie, RevenueCat, transactional email, data reports, hard deletion). Have counsel review it, and re-check it whenever data collection changes, before relying on it for store submission. -->`;
  const appsCovered = `<ul>${APPS_COVERED.map(
    (a) => `<li>${esc(a.name)}${a.name === 'HuntPlan website' ? ` (${esc(SITE.url.replace(/^https:\/\//, ''))})` : ` (${esc(a.platforms.join(' and '))})`}</li>`
  ).join('')}</ul>`;

  add(
    'privacy/',
    'Privacy Policy',
    'HuntPlan Privacy Policy: what information HuntPlan collects, how it is used and your choices.',
    `${attorneyNote('Privacy Policy')}
${pageHead('Legal', 'Privacy Policy', `Effective ${esc(SITE.policyEffectiveDate)} · Last revised ${esc(SITE.policyRevisedDate)}`)}
${legalWrap(`
<p>This policy explains what information ${esc(SITE.legalEntity)} (“HuntPlan,” “we”) collects through the HuntPlan website and HuntPlan apps, why, and the choices you have.</p>
<h2 id="apps-covered">Apps covered by this policy</h2>
<p>This policy covers the HuntPlan website and every HuntPlan state app. All of them use the same HuntPlan account.</p>
${appsCovered}
<h2>Information we collect</h2>
<ul>
<li><strong>Account information:</strong> your email address and password when you create an account. Passwords are never stored in readable form — we store only a salted, one-way hash. We also record when your account was created.</li>
<li><strong>Hunter profiles and plans:</strong> information you choose to enter, such as profile names, residency, the points you report holding, saved hunts with any notes, and Five-Year Plans. Points are what you tell us; HuntPlan does not connect to agency accounts.</li>
<li><strong>Subscription information:</strong> which plan and states you have access to, and when it renews or expires. This comes from RevenueCat, our subscription service, which receives purchase information from Apple, Google or our web payment processor. We do not receive your full card number.</li>
<li><strong>Data reports:</strong> when you use <a href="/report-data/">Report incorrect data</a>, we store the state, hunt code, year, issue, your explanation, any source link and — only if you provide it — your email address.</li>
<li><strong>Support messages:</strong> what you send us by email.</li>
<li><strong>Technical information:</strong> our hosting provider, Cloudflare, processes standard request information (such as IP address, browser type, page requested and time) to deliver the site and protect it from abuse.</li>
</ul>
<h2>Cookies</h2>
<p>When you sign in, we set one cookie, <code>hp_session</code>, that keeps you signed in. It is strictly necessary for your account to work, is marked HttpOnly and Secure, and is removed when you sign out or delete your account. The HuntPlan website does not use advertising cookies, analytics cookies or cross-site tracking.</p>
<h2>Analytics and diagnostics</h2>
<p>The HuntPlan website does not use third-party analytics or crash-reporting tools. If an app or the website adds one, we will update this policy, and the app’s store privacy details, first.</p>
<h2>How we use information</h2>
<ul><li>To create and secure your account and keep you signed in.</li><li>To store your hunter profiles, saved hunts and plans.</li><li>To check your subscription and unlock the states you’ve paid for on the website and in the apps.</li><li>To send account emails you ask for, such as password-reset links.</li><li>To review and correct reported data errors and answer support requests.</li><li>To keep the service secure and working.</li></ul>
<p>We do not sell your personal information and do not use it for targeted advertising.</p>
<h2>Service providers</h2>
<p>These providers process data on our behalf, only to provide their service to us:</p>
<ul>
<li><strong>Cloudflare</strong> — website hosting, security and our database (Cloudflare D1), which stores accounts, profiles, saved hunts, plans and data reports.</li>
<li><strong>RevenueCat</strong> — subscription management. Your HuntPlan account ID is used as your RevenueCat customer ID so the same subscription works on the website, iOS and Android. RevenueCat does not receive your password.</li>
<li><strong>Apple, Google and our web payment processor</strong> — payment for subscriptions, under their own privacy policies.</li>
<li><strong>A transactional email provider</strong> — delivers password-reset and other account emails. It receives your email address and the message.</li>
</ul>
<h2>Location</h2><p>The HuntPlan website does not collect your device’s location. If a HuntPlan app adds a map feature that asks for location, it will ask your permission first, and you can turn it off in your device settings at any time.</p>
<h2>Security</h2><p>Data is encrypted in transit (HTTPS). Passwords are hashed. Session cookies are HttpOnly and Secure. Access to account data is limited to what’s needed to operate the service.</p>
<h2>Retention</h2>
<ul>
<li><strong>Account, profiles, saved hunts and plans:</strong> kept while your account is open, and deleted when you delete your account.</li>
<li><strong>Password-reset links and sessions:</strong> expire automatically and are deleted with your account.</li>
<li><strong>Data reports:</strong> kept while they help us maintain accurate data. Reports aren’t linked to your account; to remove an email address you included in a report, contact us.</li>
<li><strong>Purchase records:</strong> Apple, Google and our web payment processor keep their own transaction records under their policies, and records needed for tax and accounting may be kept as long as the law requires.</li>
<li><strong>Backups and logs:</strong> our hosting provider’s database recovery copies and request logs are kept for a limited period (up to 30 days for database recovery copies) and then expire.</li>
</ul>
<h2>Deletion</h2><p>You can delete your account at any time in <a href="/account/">Account → Delete Account</a>, in the apps, or by email. Deletion is permanent: we delete your account and all of its rows — profiles, saved hunts, plans, sessions and reset tokens — and ask RevenueCat to delete your subscriber record. Deleting your account does not cancel an App Store or Google Play subscription. Details: <a href="/delete-account/">Delete your account</a>.</p>
<h2>Your choices and rights</h2><p>You can access, correct, export or delete your information. See <a href="/privacy-choices/">Privacy choices</a>. Depending on where you live, you may have additional rights under local law; contact us to use them.</p>
<h2>Children</h2><p>HuntPlan is intended for users 13 and older and is not directed to children under 13. Youth hunters should use HuntPlan with a parent or guardian.</p>
<h2>Changes</h2><p>If we change this policy, we’ll update the revised date above and, for significant changes, notify account holders by email.</p>
<h2>Contact</h2><p>${esc(SITE.legalEntity)} · ${mail}</p>`)}`
  );

  add(
    'privacy-choices/',
    'Privacy Choices',
    'Access, correct, export or delete your HuntPlan information.',
    `${attorneyNote('Privacy Choices')}
${pageHead('Legal', 'Privacy choices', '')}
${legalWrap(`
<ul>
<li><strong>Access or export your data:</strong> email ${mail} from your account email and we’ll send a copy of your account, profiles, saved hunts and plans within 30 days.</li>
<li><strong>Correct your data:</strong> edit your hunter profiles, saved hunts and plans in <a href="/account/">Account</a>, or email us.</li>
<li><strong>Delete your account and data:</strong> <a href="/account/">Account → Delete Account</a>, or see <a href="/delete-account/">Delete your account</a> for other ways.</li>
<li><strong>Data reports:</strong> to remove an email address you included in a data report, email us.</li>
<li><strong>Email:</strong> HuntPlan sends account emails you request, such as password resets. We don’t send marketing email; if we ever do, it will include an unsubscribe link.</li>
<li><strong>Cookies:</strong> HuntPlan uses only the strictly necessary sign-in cookie, so there are no tracking cookies to opt out of. Signing out removes it.</li>
<li><strong>Selling or sharing for advertising:</strong> we don’t sell personal information or share it for targeted advertising, so there’s nothing to opt out of.</li>
<li><strong>Location:</strong> the website doesn’t collect location. In apps, turn location permission off in your device settings.</li>
</ul>
<p>See the full <a href="/privacy/">Privacy Policy</a>.</p>`)}`
  );

  add(
    'delete-account/',
    'Delete Your Account',
    'How to delete your HuntPlan account and associated data.',
    `${attorneyNote('Account Deletion')}
${pageHead('Account deletion', 'Delete your HuntPlan account', 'This page explains how to permanently delete your HuntPlan account and the data associated with it.')}
${legalWrap(`
<h2>Option 1 — on the website or in the app</h2>
<ol><li><a href="/account/">Sign in</a> to HuntPlan.</li><li>Go to <strong>Account → Delete Account</strong>.</li><li>Type <strong>DELETE</strong> to confirm. Your account is deleted right away and you are signed out.</li></ol>
<h2>Option 2 — by email</h2>
<p>Email ${mail} from the address on your account with the subject “Delete my account.” We’ll confirm and complete the deletion within 30 days. You don’t need the app installed.</p>
<h2>What gets deleted</h2>
<ul><li>Your account, email address and password hash</li><li>Your hunter profiles, saved hunts and notes, and Five-Year Plans</li><li>Your sign-in sessions and any password-reset links</li><li>Your stored subscription status, and we ask RevenueCat to delete your subscriber record</li></ul>
<p>Deletion is permanent — accounts are deleted, not deactivated, and can’t be restored.</p>
<h2>What may be kept, and why</h2>
<ul>
<li><strong>Purchase records:</strong> Apple, Google and our web payment processor keep their own transaction records under their policies. Records needed for tax and accounting may be kept as long as the law requires, then deleted.</li>
<li><strong>Recovery copies:</strong> our hosting provider’s database recovery copies expire within 30 days.</li>
<li><strong>Data reports:</strong> reports of incorrect hunt data aren’t linked to your account and are kept to maintain accurate data. Email us to remove an email address you included in one.</li>
<li><strong>Support emails</strong> you sent us; ask and we’ll delete them too.</li>
</ul>
<h2>Subscriptions are separate</h2>
<p><strong>Deleting your account does not cancel an App Store or Google Play subscription.</strong> Cancel it first in the store — see <a href="/billing-help/">Billing help</a>.</p>`)}`
  );

  add(
    'terms/',
    'Terms of Use',
    'HuntPlan Terms of Use.',
    `${pageHead('Legal', 'Terms of Use', `Effective ${esc(SITE.policyEffectiveDate)} · Last revised ${esc(SITE.policyRevisedDate)}`)}
${legalWrap(`
<p>These terms govern your use of the HuntPlan website and apps, operated by ${esc(SITE.legalEntity)}. By using HuntPlan you agree to them.</p>
<h2>1. Planning information, not regulations</h2>
<p>HuntPlan provides planning information and analysis based on information published by state wildlife agencies. Hunting regulations, seasons, hunt codes, quotas and draw rules change and can contain errors. <strong>Official agency regulations always control.</strong> You are responsible for confirming current, legal requirements with the applicable agency before applying or hunting.</p>
<h2>2. Not a government service</h2><p>${esc(DISCLAIMER)}</p>
<h2>3. No guarantee of draw results</h2><p>Draw odds and recommendations are based on historical data and do not guarantee you will draw any tag or license.</p>
<h2>4. Accounts</h2><p>Keep your login secure and your information accurate. You are responsible for activity under your account. One account per person; plans for additional hunters in your party may be added as the service allows.</p>
<h2>5. Subscriptions</h2><p>Paid plans unlock the states described at purchase. Price, billing period and renewal terms are shown before you buy. Subscriptions renew automatically until cancelled. Purchases through Apple or Google are also governed by their terms, and refunds for those purchases are handled by them.</p>
<h2>6. Acceptable use</h2><p>Don’t scrape, resell or redistribute HuntPlan data or analysis; don’t share your account; don’t interfere with the service or attempt to access paid features without a subscription.</p>
<h2>7. Intellectual property</h2><p>HuntPlan’s software, design, analysis and compilations are owned by ${esc(SITE.legalEntity)}. Underlying government records remain public information.</p>
<h2>8. Limitation of liability</h2><p>HuntPlan is provided “as is.” To the extent permitted by law, ${esc(SITE.legalEntity)} is not liable for indirect or consequential losses, including missed application deadlines, unsuccessful draws, citations or travel costs, arising from use of the service.</p>
<h2>9. Changes and termination</h2><p>We may update these terms and will post the revised date above. We may suspend accounts that violate them. You may stop using HuntPlan and <a href="/delete-account/">delete your account</a> at any time.</p>
<h2>10. Governing law</h2><p>These terms are governed by the laws of the State of ${esc(SITE.governingState)}, USA.</p>
<h2>Contact</h2><p>${mail}</p>`)}`
  );

  P.push(...huntPages());
  return P;
}
