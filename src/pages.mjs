import { SITE, ACCESS } from '../site.config.mjs';
import { STATES, LIVE_STATES, SOON_STATES, SOURCE_CATEGORIES, APPS_COVERED, APP_SCREENS } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock, hasRoute, DISCLAIMER } from './layout.mjs';
import { searchBox, STEPS } from './nav.mjs';
import { stateData, dataYearOf, changelogEntries } from './site-data.mjs';
import { finderStates as finderStateList } from './finder-states.mjs';
import { youthCounts, youthHuntsPage } from './youth-hunts.mjs';
import { homeFacts } from './home-facts.mjs';
import { appData, appManifest, guidePages, guideSummary, officialLinks, extLink, isPublicUrl, ODDS_LEVELS } from './guide-pages.mjs';
// Western states (src/western/states profiles): their state pages, /states/ and /draw-systems/ are in src/state-pages.mjs.
import { stateCardHtml, stateCounts, isWesternEntry, sourceFilesOf, deadlineRows, deadlinesTable, nextDeadline } from './state-pages.mjs';
import { STATE_PAGE_STYLES, fold, keyFigures, tourFeature } from './charts-statepage.mjs';
import { westernState } from './western-data.mjs';
import { applyDeadlines } from './deadlines-pages.mjs';
import { CHART_ASSETS, deadlineChart, stateCharts, westSeasonChart, statesBarChart } from './chart-data.mjs';
import { featuredTourHtml, mapCounts, pointTable, tracedLineHtml, westMap } from './charts-home.mjs';
import { PLAN_CSS, pointSystemCharts } from './charts-planner.mjs';
import { CHARTS_UI, PRICING_STYLES, coverageChart, coverageRows, featuredTour, stateCoverageChart } from './charts-pricing.mjs';
import { TRUST_ASSETS, TRUST_CSS, bestTrace, coverageChart as fieldCoverageChart, dateWords, freshChart, loadedChart, publishedDate, sourceCardFacts, stateCoverageChart as stateFieldChart, traceFigure, trustStats } from './charts-trust.mjs';

// Hunt, unit and video pages live in src/hunt-pages.mjs (another area). Load it as a
// namespace so the build keeps working while its exports change: extraPages() (the
// /<state>/hunts/, /units/, /videos/ pages) and the older huntPages()/huntTable()/huntIndex().
let HP = {};
try {
  HP = await import('./hunt-pages.mjs');
} catch (err) {
  if (!(err && err.code === 'ERR_MODULE_NOT_FOUND' && String(err.message).includes('hunt-pages'))) throw err;
}
// Section modules written by other areas, each exporting pages() → [{path, ...}]. Each is optional: a module
// that does not exist yet is skipped, so the build works while they are written. Any other error is real and
// stops the build. Their pages are added after this file's own; a duplicate path is skipped (first one wins).
const SECTION_MODULES = ['./map-pages.mjs', './tools-pages.mjs', './learn-pages.mjs', './link-pages.mjs', './rules-pages.mjs', './deadlines-pages.mjs', './western-hunt-pages.mjs', './plan-pages.mjs', './state-pages.mjs', './dashboard-pages.mjs', './calendar-pages.mjs', './data-quality-pages.mjs', './western-map-pages.mjs', './unit-view.mjs', './program-pages.mjs', './compare-pages.mjs', './search-pages.mjs', './start-pages.mjs', './party-plan-pages.mjs', './draw-odds-pages.mjs', './draw-system-pages.mjs'];
const SECTIONS = [];
const PROFILE = typeof process !== 'undefined' && process.env.HUNTPLAN_BUILD_PROFILE === '1'; // build.mjs profile output
for (const spec of SECTION_MODULES) {
  try {
    SECTIONS.push([spec, await import(spec)]);
  } catch (err) {
    const file = spec.slice(2);
    if (!(err && err.code === 'ERR_MODULE_NOT_FOUND' && String(err.message).includes(file))) throw err;
  }
}

/** Section modules that also write data files export emit(outDir); build.mjs calls this once after the pages. */
export function emitSections(out) {
  for (const [, mod] of SECTIONS) if (typeof mod.emit === 'function') mod.emit(out);
}

/** Static non-page files from section modules that export files() → [{ path, content }] (e.g. dist/deadlines/*.ics). */
export function sectionFiles() {
  return SECTIONS.flatMap(([, mod]) => (typeof mod.files === 'function' ? mod.files() : []));
}

const huntIndex = (slug) => (typeof HP.huntIndex === 'function' ? HP.huntIndex(slug) : []);
const huntTable = (s) => (typeof HP.huntTable === 'function' ? HP.huntTable(s) : '');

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

// ---------------------------------------------------------------------------
// App facts (data/app/, synced from the app repo). Every figure below is read from there.

const fmtNum = (n) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('en-US') : n == null ? '' : String(n));
const appOf = (s) => appData(s.slug);
const appNameOf = (s) => (appOf(s) && appOf(s).identity && appOf(s).identity.appName) || (s.app && s.app.name) || `HuntPlan ${s.name}`;
const appStoreUrl = (id) => (id ? `https://apps.apple.com/app/id${encodeURIComponent(id)}` : null);
const speciesOf = (s) => {
  const sp = appOf(s) && appOf(s).species;
  return sp && Array.isArray(sp.SPECIES) ? { list: sp.SPECIES, meta: sp.SPECIES_META || {} } : { list: s.species || [], meta: {} };
};
const speciesTags = (s) => {
  const { list, meta } = speciesOf(s);
  return `<ul class="tags">${list.map((x) => `<li title="${esc((meta[x] && meta[x].plain) || '')}">${esc((meta[x] && meta[x].label) || x)}</li>`).join('')}</ul>`;
};
/** Counts from the app sync manifest: { hunts, huntLines, units, videos, videoParts, dataVersion, ... } or null. */
const countsOf = (s) => {
  const d = appOf(s);
  if (!d) return null;
  const e = d.entry;
  return {
    hunts: e.huntCount ?? e.huntsShownInApp,
    huntLines: e.huntCount,
    units: e.unitCount,
    videos: e.videoCount,
    videoParts: e.videoPartCount,
    sources: e.sourceCount,
    dataVersion: e.dataVersion,
    appVersion: e.appVersion,
    build: e.build,
    verifiedAt: e.verifiedAt,
  };
};
/** One label per video part, in the app's order (e.g. "Hunts & Draw Odds", "The Land", "Getting In & Camping").
 *  Where a part's title differs only by its leading species word ("Elk Hunts…", "Deer Hunts…"), that word is dropped. */
const videoPartTitles = (s) => {
  const v = appOf(s) && appOf(s).videos;
  const byIndex = [];
  for (const x of (v && v.videos) || []) (x.parts || []).forEach((p, i) => p.title && (byIndex[i] ||= new Set()).add(p.title));
  return byIndex.map((set) => {
    const t = [...set];
    if (t.length === 1) return t[0];
    const tails = new Set(t.map((x) => x.replace(/^\S+\s+/, '')));
    return tails.size === 1 ? [...tails][0] : t.join(' / ');
  });
};
const videoSpeciesCounts = (s) => {
  const v = appOf(s) && appOf(s).videos;
  const out = {};
  for (const x of (v && v.videos) || []) out[x.species] = (out[x.species] || 0) + 1;
  return out;
};
/** The app's own key-date lines: the Guide's calendar step and the leftover-tag line. */
const keyDates = (s) => {
  const d = appOf(s);
  if (!d) return [];
  const out = [];
  const step = ((d.guide && d.guide.DRAW_STEPS) || []).find((x) => x.icon === 'ic_calendar');
  if (step) out.push([step.title, step.text]);
  const left = d.text && d.text.TEXT && d.text.TEXT.leftoverTags;
  if (left) out.push(['Leftover tags', left]);
  return out;
};
// Source-record notes are written for the app's maintainers; keep the plain description only
// (drop parentheticals, app file and field names, and internal decision numbers).
const cleanInternal = (t) =>
  String(t || '')
    .replace(/\s*\([^()]*\)/g, '')
    .replace(/\b(in|from|into)?\s*[\w./-]+\.(json|js|md|mjs)\b[^.;,:]*/gi, '')
    .replace(/\bIDHUNTPLAN\b/g, 'the source files')
    .replace(/\s*[:;,]\s*(?=[.;,:]|$)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
const appNames0 = () => APPS_COVERED.filter((a) => a.state).map((a) => a.name).join(' and ');
const huntsLabel = (c) => (c ? `${fmtNum(c.hunts)} hunts` : '');

const stateCard = (s) => {
  if (s.status === 'available' && isWesternEntry(s)) return stateCardHtml(s);
  if (s.status !== 'available')
    return `<div class="state-card state-soon" aria-label="${esc(s.name)} — coming soon"><span class="state-abbr">${s.abbr}</span><span class="state-name">${esc(s.name)}</span><span class="pill pill-soon">Coming soon</span></div>`;
  const c = countsOf(s);
  const line = c
    ? [huntsLabel(c), c.units ? `${fmtNum(c.units)} units` : '', c.videos ? `${fmtNum(c.videos)} unit videos` : ''].filter(Boolean).join(' · ')
    : 'Data Coming Soon';
  return `<a class="state-card" href="/${s.slug}/">
        <span class="state-abbr">${s.abbr}</span>
        <span class="state-name">${esc(s.name)}</span>
        <span class="pill ${s.hasPoints ? 'pill-points' : 'pill-random'}">${esc(s.pointSystem)}</span>
        <span class="state-species">${esc(line)}</span>
        <span class="state-go">Explore ${esc(s.name)} →</span>
      </a>`;
};

const comingSoon = (title, text) => `
<div class="empty-state">
  <span class="pill pill-soon">Data Coming Soon</span>
  <h2>${title}</h2>
  <p>${text}</p>
</div>`;

// Real app screens (src/states.mjs APP_SCREENS, files in public/img/app/<state>/) --------------------------
const screensOf = (slug) => (APP_SCREENS[slug] && APP_SCREENS[slug].screens) || [];
const phoneFig = (slug, sc, { caption = true, eager = false } = {}) => `<figure class="phone">
  <div class="phone-frame"><div class="phone-screen"><img src="/img/app/${esc(slug)}/${esc(sc.file)}" width="${sc.w}" height="${sc.h}" alt="${esc(sc.alt)}" loading="${eager ? 'eager' : 'lazy'}" decoding="async"></div></div>
  ${caption ? `<figcaption><strong>${esc(sc.title)}</strong>${esc(sc.caption)}</figcaption>` : ''}
</figure>`;
// A scrollable row of phones. `pick` = screen file names in order (default: all). `fit` = a wrapping grid instead.
const phoneGallery = (slug, label, { pick = null, fit = false, caption = true } = {}) => {
  const all = screensOf(slug);
  const list = pick ? pick.map((f) => all.find((x) => x.file === f)).filter(Boolean) : all;
  if (!list.length) return '';
  const scroll = !fit && list.length > 3;
  return `${scroll ? '<p class="gallery-hint" aria-hidden="true">Swipe or scroll for more screens →</p>' : ''}<div class="phone-gallery${fit ? ' fit' : ''}"${scroll ? ` tabindex="0" role="region" aria-label="${esc(label)}"` : ''}>${list
    .map((sc) => phoneFig(slug, sc, { caption }))
    .join('')}</div>`;
};
const screensNote = (slug, appName) =>
  APP_SCREENS[slug] ? `<p class="screens-note">Real screens of ${esc(appName)}: ${esc(APP_SCREENS[slug].shot)}, rendered from the app’s own code in a phone-sized test browser (fonts differ slightly from a phone).</p>` : '';
// "Download on the App Store" as a styled text button (not Apple's badge artwork).
const storeButton = (url, appName) =>
  url
    ? `<a class="btn btn-store" href="${esc(url)}" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3a1 1 0 0 1 1 1v9.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-5 5a1 1 0 0 1-1.4 0l-5-5a1 1 0 1 1 1.4-1.4L11 13.6V4a1 1 0 0 1 1-1ZM5 19h14a1 1 0 1 1 0 2H5a1 1 0 1 1 0-2Z"/></svg><span><small>Download on the</small>App Store</span></a>`
    : '';
const MARKETING_CSS = { styles: ['/marketing.css'] };

const legalWrap = (inner) => `<section class="section"><div class="wrap prose">${inner}</div></section>`;

// ---------------------------------------------------------------------------

export function pages() {
  const P = [];
  const add = (path, title, description, body, bodyClass, more = {}) => P.push({ path, title, description, body, bodyClass, ...more });

  // Pages from src/hunt-pages.mjs extraPages(), built first so this file can link to them
  // only when they exist (no dead links while that module is in progress).
  let extra = [];
  if (typeof HP.extraPages === 'function') {
    const r = HP.extraPages();
    extra = Array.isArray(r) ? r : [];
  }
  const extraPaths = new Set(extra.map((p) => p && p.path));
  const hasPage = (path) => extraPaths.has(path);

  // Shared app facts for this build -----------------------------------------
  const OR = LIVE_STATES.find((s) => s.slug === 'oregon');
  const orApp = OR && appOf(OR);
  const orId = (orApp && orApp.identity) || {};
  const orStore = appStoreUrl(orId.appStoreId);
  const statesWithApp = LIVE_STATES.filter((s) => appOf(s));
  const syncedAt = (appManifest() || {}).syncedAt || null;
  const priceLine = 'OR HuntPlan Pro: $1.99 a month or $12.99 a year, in the app';

  // HOME ---------------------------------------------------------------------
  // Western HuntPlan: every figure is a count of records this build holds (src/home-facts.mjs). The body is built
  // last (see the end of pages()), once every section module has added its pages, so it links only to pages that exist.
  const homeCounts = statesWithApp.map((s) => [s, countsOf(s)]);
  const totalVideos = homeCounts.reduce((n, [, c]) => n + (c.videos || 0), 0);
  const orVideoSpecies = OR ? videoSpeciesCounts(OR) : {};
  const ID = LIVE_STATES.find((s) => s.slug === 'idaho');
  const facts = homeFacts(
    [OR, ID]
      .filter((s) => s && countsOf(s))
      .map((s) => ({ slug: s.slug, st: s.abbr, name: s.name, agency: s.agency, hunts: countsOf(s).hunts, kinds: s.slug === 'oregon' ? [s.pointSystem] : null }))
  );
  const T = facts.totals;
  const orName = orId.appName || 'OR HuntPlan';
  const idName = ID && appOf(ID) ? appNameOf(ID) : null;
  const idReleased = !!(ID && ID.app && ID.app.released);
  // One hunt count on the page: the hunts the Hunt Finder lists (each agency's latest regulations), as on the map.
  const map = mapCounts();
  const hunts = map.total || T.hunts;
  const homeDescription = `Western HuntPlan: plan out-of-state hunts in ${T.states} western states — ${fmtNum(hunts)} hunts, every draw deadline, each state’s point system and rules, and a 20-year plan, from each wildlife agency’s own records.`;
  add(
    '',
    'Home',
    homeDescription,
    (paths) => {
      const has = (href) => paths.has(String(href).replace(/^\/+|[?#].*$/g, ''));
      const go = (href, label, cls = 'link-more') => (has(href) ? `<a${cls ? ` class="${cls}"` : ''} href="${href}">${label}</a>` : cls ? '' : label);
      const stateHref = (slug) => [`/${slug}/`, `/${slug}/hunts/`, `/${slug}/rules/`].find(has) || '/states/';
      const compareHref = ['/draw-systems/', '/states/compare/', '/compare/', '/states/draw-systems/'].find(has) || null;
      const plural = (n, one, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;
      const asOf = facts.generated ? fmtDate(facts.generated) : '';

      const trace = tracedLineHtml();
      const tour = totalVideos ? featuredTourHtml() : '';
      const more = [
        [has('/rules/'), '/rules/', 'Rules by state', `${plural(T.regulations, 'section')} in the agencies’ own words`],
        [has('/glossary/'), '/glossary/', 'Glossary', `${plural(T.glossary, 'term')}, each state’s kept separate`],
        [compareHref, compareHref, 'Draw systems', 'How each state picks who draws'],
        [has('/states/'), '/states/', 'All states', `${T.states} states, one page each`],
      ].filter(([ok]) => ok);

      return `
<section class="hero topo home-hero">
  <div class="wrap home-hero-grid">
    <div class="home-hero-copy">
      <p class="eyebrow">${esc(SITE.tagline)}</p>
      <h1>${fmtNum(hunts)} hunts.<br>${T.states} western states.<br><span class="accent">One plan.</span></h1>
      <p class="lead">Find a hunt, see its season, tags and draw deadline, and plan your points across states. Every number comes from the state wildlife agency’s own records.</p>
      ${has('/start/') ? '<a class="btn btn-accent home-start" href="/start/">Find my hunts: answer a few questions</a>' : ''}
    </div>
    ${has('/search/') ? `<div class="cta-row home-hero-cta">${searchBox('home')}</div>` : ''}
    ${westMap(map)}
  </div>
</section>
<script type="module" src="/js/home-map.js"></script>

<section class="section" aria-labelledby="home-steps">
  <div class="wrap">
    <h2 class="h-section" id="home-steps">Plan your hunt in four steps</h2>
    <ol class="home-steps">${STEPS.filter((x) => has(x.href)).map((x) => `<li><h3>${esc(x.label)}</h3><p>${esc(x.about)}</p><a class="btn btn-accent btn-sm" href="${x.href}">${esc(x.go)}</a>${has(x.also[0]) ? `<a class="hs-also" href="${x.also[0]}">${esc(x.also[1])}</a>` : ''}</li>`).join('')}</ol>
    ${has('/party-plan/') ? '<p><b>Hunt with friends or family?</b> Make one 20-year plan for everyone. <a href="/party-plan/">Make a party plan</a></p>' : ''}
  </div>
</section>

<section class="section-dark topo" aria-labelledby="home-how">
  <div class="wrap">
    <h2 class="h-section" id="home-how">Apply this year. Build points. Land the long hunt.</h2>
    <ol class="home-road">
      <li><span class="hr-when">Short: now to 4 years</span><h3>Hunt without points</h3><p>See the hunts sold over the counter and the draws where nobody has points.</p>${go('/start/?show=1&when=short', 'See hunts with no points')}</li>
      <li><span class="hr-when">Medium: 5 to 10 years</span><h3>Hunt where your points reach</h3><p>See what each points plan costs a year, and all the way to the tag.</p>${go('/start/?show=1&when=medium', 'See medium plans')}</li>
      <li><span class="hr-when">Long: 11 years and up</span><h3>Hold for the big one</h3><p>Add up 20 years of licenses, points and the tag before you start.</p>${go('/start/?show=1&when=long', 'See what a long plan costs')}</li>
    </ol>
    <p class="panel-note">The planner reads each state’s point rules and the agency’s latest draw results. It never forecasts next year’s numbers.</p>
  </div>
</section>

<section class="section section-alt" aria-labelledby="home-charts">
  <div class="wrap">
    ${CHART_ASSETS}
    <h2 class="h-section" id="home-charts">When to hunt, how to draw, when to apply</h2>
    <div class="chart-grid">
      ${westSeasonChart()}
      ${pointTable(facts.states, stateHref)}
      <div class="home-side">
      ${deadlineChart(applyDeadlines(), { title: 'Next application deadlines' })}
      <ul class="home-more">${more.map(([, href, h, p]) => `<li><a href="${href}"><strong>${esc(h)}</strong><span>${esc(p)}</span></a></li>`).join('')}</ul>
      </div>
    </div>
  </div>
</section>

${tour ? `<section class="section" aria-labelledby="home-video">
  <div class="wrap split home-video">
    <div>
      <h2 class="h-section" id="home-video">Watch the unit before you spend a point</h2>
      <p>${OR ? esc(OR.name) : ''} has ${fmtNum(totalVideos)} narrated map tours: ${esc(
        Object.entries(orVideoSpecies)
          .map(([sp, n]) => (sp === 'deer' ? `${fmtNum(n)} deer hunt areas` : `${fmtNum(n)} ${sp} units`))
          .join(' and ')
      )}. Each one shows the hunts, the land, and how to get in and camp.</p>
      ${OR && has(`/${OR.slug}/videos/`) ? `<a class="btn btn-ghost btn-ghost-dark" href="/${OR.slug}/videos/">See all ${fmtNum(totalVideos)} tours</a>` : ''}
    </div>
    ${tour}
  </div>
</section>` : ''}

${
  screensOf('oregon').length
    ? `<section class="screens-section section-alt" aria-labelledby="see-the-app">
  <div class="wrap">
    <div class="screens-head">
      <div>
        <h2 class="h-section" id="see-the-app">${esc(orName)} on your phone</h2>
        <p>Oregon has the full HuntPlan app today.${idName ? ` ${esc(idName)} is built from the same code${idReleased ? '.' : ' and is not released yet.'}` : ''} Every other state is here on the website.</p>
      </div>
      ${storeButton(orStore, orName)}
    </div>
    ${phoneGallery('oregon', `${orName} screens`, { pick: ['find-hunts.webp', 'hunt-detail.webp', 'draw-odds.webp', 'unit-video.webp', 'my-hunt-plan.webp'] })}
    ${screensNote('oregon', orName)}
  </div>
</section>`
    : ''
}

${trace ? `<section class="section" aria-labelledby="home-trace">
  <div class="wrap">
    <h2 class="h-section" id="home-trace">Every number comes from the state agency</h2>
    <details class="home-fold"><summary>See one number traced back to the agency’s own line</summary>
    ${trace}
    </details>
    <p class="home-under">If the agency didn’t publish a number, the page says “Not published”. If HuntPlan works one out from the agency’s counts, it says so. Resident and nonresident figures stay separate, as the agency prints them.${asOf ? ` Records imported ${esc(asOf)}.` : ''} <a href="/sources/">Official sources</a> · <a href="/methodology/">How we check the data</a></p>
  </div>
</section>` : ''}

<section class="section cta-band topo" aria-labelledby="home-price">
  <div class="wrap split">
    <div>
      <h2 class="h-section" id="home-price">Free to plan. Pro for the odds.</h2>
      <p>Hunts, seasons, tags, deadlines, fees, point rules and regulations are free for every state. Draw odds at your points, earlier years’ results and harvest success are Pro.</p>
    </div>
    <div>
      <p><strong>${esc(priceLine)}</strong>, billed by Apple or Google. Pro for the other western states comes with the all-states access, which has no price yet.</p>
      <div class="cta-row">
        ${go('/hunts/', 'Find a hunt', 'btn btn-accent')}
        <a class="btn btn-ghost" href="/pricing/">Pricing &amp; plans</a>
      </div>
    </div>
  </div>
</section>
<div class="wrap">${disclaimerBlock()}</div>`;
    },
    'home',
    { styles: ['/marketing.css', '/home.css'] }
  );

  // STATES: /states/ and /draw-systems/ are in src/state-pages.mjs.

  // STATE PAGES (Oregon, Idaho; the western states' pages are in src/state-pages.mjs) ---------------------
  for (const s of LIVE_STATES.filter((x) => !isWesternEntry(x))) {
    const d = appOf(s);
    const c = countsOf(s);
    const name = appNameOf(s);
    const steps = (d && d.guide && d.guide.DRAW_STEPS) || [];
    const honesty = (d && d.guide && d.guide.DATA_HONESTY) || [];
    const dates = keyDates(s);
    const links = officialLinks(s.slug);
    const drawTopic = d && d.guide && (d.guide.GUIDE_TOPICS || []).find((t) => t.key === 'draw');
    const nrBullets = (d && d.rules && d.rules.nonResident && d.rules.nonResident.nonResidentStateInfoBullets) || [];
    const huntLinks = [
      hasPage(`${s.slug}/hunts/`) ? `<a class="btn btn-accent btn-sm" href="/${s.slug}/hunts/">All ${c ? esc(fmtNum(c.hunts)) + ' ' : ''}${esc(s.name)} hunts</a>` : '',
      hasPage(`${s.slug}/map/`) ? `<a class="btn btn-ghost btn-sm" href="/${s.slug}/map/">${esc(s.name)} unit map</a>` : '',
      hasPage(`${s.slug}/premium-hunts/`) ? `<a class="btn btn-ghost btn-sm" href="/${s.slug}/premium-hunts/">Premium Hunts</a>` : '',
      d && d.guide ? `<a class="btn btn-ghost btn-sm" href="/${s.slug}/guide/">Guide</a>` : '',
      d && d.guide ? `<a class="btn btn-ghost btn-sm" href="/${s.slug}/rules/">Rules</a>` : '',
    ].filter(Boolean);
    // Idaho's draws are in the shared draw records, with dates; Oregon's only dates are the app's own lines (no year printed).
    const draws = (westernState(s.slug) || {}).draws || [];
    const dated = deadlineRows(draws);
    const apply = steps.find((x) => x.icon === 'ic_calendar');
    const next = dated.length ? nextDeadline(s, dated) : apply ? { title: 'Application deadline', date: apply.title, text: apply.text, href: '#deadlines', link: 'Key dates' } : null;
    const band = c
      ? keyFigures({
          next,
          figures: [
            { label: 'Hunts', value: fmtNum(c.hunts), href: hasPage(`${s.slug}/hunts/`) ? `/${s.slug}/hunts/` : '', link: 'See them' },
            { label: 'Units', value: fmtNum(c.units), href: hasPage(`${s.slug}/units/`) ? `/${s.slug}/units/` : '', link: 'Browse units' },
            c.videos
              ? { label: 'Narrated unit videos', value: fmtNum(c.videos), href: hasPage(`${s.slug}/videos/`) ? `/${s.slug}/videos/` : '', link: `Watch all ${fmtNum(c.videoParts)} parts` }
              : { label: 'Dated draws and sales', value: dated.length ? fmtNum(dated.length) : '', href: '#deadlines', link: 'See the dates' },
            { label: 'Species', value: fmtNum(speciesOf(s).list.length), href: '#hunts', link: 'Hunts for each' },
          ],
          actions: huntLinks.join(' '),
          note: `${c.huntLines !== c.hunts ? `The app’s data has ${esc(fmtNum(c.huntLines))} hunt lines. The app does not show ${esc(fmtNum(c.huntLines - c.hunts))} of them, so neither does this site. ` : ''}Data year ${esc(dataYearOf(s) || '')} · app data ${esc(c.dataVersion || '')}.${c.videos ? '' : ' No narrated unit videos yet.'} See <a href="/data-status/">Data status</a>.`,
        })
      : '';
    const points = (l) => `<ul class="checks">${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    add(
      `${s.slug}/`,
      `${s.name} Hunt Planning`,
      d
        ? `${s.name} hunt planning from ${name}: ${c ? `${fmtNum(c.hunts)} hunts, ${fmtNum(c.units)} units` : ''}${c && c.videos ? `, ${fmtNum(c.videos)} narrated unit videos` : ''}, ${s.hasPoints ? 'preference-point' : 'random, no-points'} draw rules and official ${s.agencyShort} sources.`
        : `${s.name} big game draw planning. ${s.name} data is coming soon.`,
      `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${s.slug}/`, s.name]])}
${pageHead(`${esc(s.agencyShort)} draw · ${dataYearLabel(s)}${d ? ` · ${esc(name)}` : ''}`, `${esc(s.name)} hunt planning`, esc(s.summary))}
${band}
<section class="section sp-main"><div class="wrap">
  ${!s.hasPoints ? `<div class="callout"><strong>No Preference Point System.</strong> ${esc(s.name)} does not use preference or bonus points for its draw. Every application is a fresh chance each year.</div>` : ''}
  ${stateCharts({ ...s, dataYear: dataYearOf(s) })}
</div></section>
${tourFeature(s)}
<section class="section sp-main"><div class="wrap">
  ${dates.length || dated.length ? `<h2 class="h-sub" id="deadlines">Key dates</h2>` : ''}
  ${dates.length ? `<dl class="facts">${dates.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
  ${dated.length ? `${deadlinesTable(s, dated, draws.length - dated.length)}<p class="cta-row"><a class="btn btn-sm btn-ghost btn-ghost-dark" href="/${s.slug}/draws/">Every ${esc(s.name)} draw</a> <a class="btn btn-sm btn-ghost btn-ghost-dark" href="/deadlines/${s.slug}.ics" download>${esc(s.name)} dates for your calendar (.ics)</a></p>` : ''}
  <h2 class="h-sub" id="draw">How ${esc(s.name)} draws</h2>
  ${
    steps.length
      ? `<div class="steps sp-steps">${steps.map((st) => `<div class="step"><h3>${esc(st.title)}</h3><p>${esc(st.text)}</p></div>`).join('')}</div>`
      : `<dl class="facts">${s.drawFacts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`
  }
</div>
<div class="wrap state-layout sp-layout">
  <div style="min-width:0">
    ${drawTopic ? (drawTopic.sections || []).filter((sec) => (sec.points || []).length).map((sec) => fold(sec.heading, points(sec.points), { count: `${sec.points.length} ${sec.points.length === 1 ? 'rule' : 'rules'}` })).join('') : ''}
    ${nrBullets.length ? fold('Nonresidents', points(nrBullets), { count: `${nrBullets.length} ${nrBullets.length === 1 ? 'rule' : 'rules'}` }) : ''}
    ${hasRoute(`/draw-systems/${s.slug}/`) ? `<p><a href="/draw-systems/${s.slug}/">How the ${esc(s.name)} draw works, step by step →</a></p>` : ''}
    ${d && d.guide ? `<p><a href="/${s.slug}/guide/draw-rules/">Full ${esc(s.name)} draw rules${d.rules && d.rules.rulesMarkdown ? ', with the agency’s own words' : ''} →</a></p>` : ''}
    <p class="small">Draw rules as the ${esc(d ? name : 'HuntPlan')} app applies them. Confirm current rules with the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a> before applying.</p>
    <h2 class="h-sub" id="hunts">${esc(s.name)} hunts</h2>
    ${huntTable(s) || comingSoon(`${esc(s.name)} hunt data is being verified`, `Hunt codes, quotas and draw odds will appear here once the data year is verified against ${esc(s.agencyShort)} sources. HuntPlan never shows estimated or placeholder hunts.`)}
    ${d && d.guide ? `<h2 class="h-sub">The ${esc(s.name)} guide</h2>${guideSummary(s)}` : ''}
    ${honesty.length ? `<h2 class="h-sub">Where the numbers come from</h2><ul class="checks">${honesty.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  </div>
  <aside class="side">
    <div class="side-card"><h3>Species</h3>${speciesTags(s)}</div>
    ${hasRoute(`/${s.slug}/access/`) ? `<div class="side-card"><h3>Access and youth</h3><a href="/${s.slug}/access/">Places to hunt →</a><a href="/${s.slug}/youth/">Youth programs →</a><a href="/youth/hunts/?states=${s.slug}">Youth hunts →</a></div>` : ''}
    <div class="side-card"><h3>Data year</h3><p>${dataYearLabel(s)}</p><a href="/data-status/">Data status</a></div>
    ${links.length ? `<div class="side-card"><h3>Official ${esc(s.agencyShort)} links</h3>${links.map(([l, u]) => extLink(u, l)).join('')}</div>` : ''}
    <div class="side-card"><h3>Official sources</h3><p>${esc(s.agency)}</p><a href="/sources/${s.slug}/">${esc(s.name)} sources →</a></div>
    <div class="side-card"><h3>${esc(d ? name : `${s.name} app`)}</h3>${d ? `<p>${esc(s.app && s.app.released ? 'On the App Store' : 'Not yet in a store')}</p>` : '<p>No app yet</p>'}<a href="/apps/${s.slug}/">${esc(d ? name : `HuntPlan ${s.name}`)} →</a></div>
  </aside>
</div>
<div class="wrap">${disclaimerBlock()}</div></section>
<script type="module" src="/js/state-page.js"></script>`,
      'state-page',
      { styles: STATE_PAGE_STYLES }
    );
  }

  // HUNT FINDER / STRATEGY / FIVE-YEAR / ACCOUNT (app tier) --------------------
  // Oregon and Idaho from their app packs, plus every western state in this build (src/finder-states.mjs).
  const finderStates = finderStateList(LIVE_STATES, { dataYearOf, huntCount: (slug) => huntIndex(slug).length });
  // The Five-Year Planner keeps its own list (the app-pack states), as before.
  const plannerStates = LIVE_STATES.map((s) => ({ slug: s.slug, name: s.name, hasPoints: !!s.hasPoints, species: s.species, dataYear: dataYearOf(s) }));
  const statesWithHunts = finderStates;
  const finderStateLink = (s) => {
    if (hasPage(`${s.slug}/hunts/`)) return `/${s.slug}/hunts/`;
    if (s.source === 'app') return `/${s.slug}/#hunts`;
    return null;
  };
  add(
    'hunts/',
    `Hunt Explorer: search hunts in ${finderStates.length} western states`,
    `Search ${fmtNum(T.hunts)} western hunts in ${finderStates.length} states at once by species, weapon, residency, season month, tags, deadline or official hunt code, from each wildlife agency’s own records.`,
    `${pageHead('Hunt Explorer', 'Find hunts in every western state', 'Pick an animal, a weapon and your states, then slide draw chance, harvest success, trophy figures and public land until only the hunts you want are left. You can also type a hunt code or words such as elk muzzleloader.')}
<section class="section hf-page"><div class="wrap">
  <div id="hunt-finder" data-states='${esc(JSON.stringify(finderStates))}'>
    ${
      statesWithHunts.length
        ? `<h2 class="h-sub">Browse hunts by state</h2><ul class="checks">${statesWithHunts
            .map((s) => {
              const href = finderStateLink(s);
              const label = `${esc(s.name)} hunts`;
              const year = s.source === 'app' ? dataYearLabel(LIVE_STATES.find((x) => x.slug === s.slug)) : s.dataYear ? `${esc(s.dataYear)} data` : '';
              return `<li>${href ? `<a href="${href}">${label}</a>` : label}${year ? ` · ${year}` : ''} · ${fmtNum(s.count)} hunt codes</li>`;
            })
            .join('')}</ul><p class="small">Search, filters, saving and comparison need JavaScript turned on.</p>`
        : comingSoon('Hunt data is being verified', 'The Hunt Explorer fills in as each state’s data year is verified against official agency sources. Every hunt will show its hunt code, data year and source.')
    }
  </div>
  <p class="small"><a href="/compare/">Compare hunts side by side →</a></p>
  ${disclaimerBlock()}
</div></section>
${app('hunt-finder')}
<link rel="stylesheet" href="/finder.css">
${CHART_ASSETS}`
  );

  // Every youth hunt, in the same finder (src/youth-hunts.mjs).
  if (finderStates.length) {
    const appHunts = (slug) => huntIndex(slug).map((e) => e.hunt);
    const p = youthHuntsPage(finderStates.map((s) => ({ ...s, youth: youthCounts(s, appHunts) })));
    add('youth/hunts/', p.title, p.description, `${p.body}
${app('hunt-finder')}
<link rel="stylesheet" href="/finder.css">
${CHART_ASSETS}`);
  }

  add(
    'strategy/',
    'Strategy',
    'How HuntPlan builds a multi-state western draw strategy: first choices, second choices, long shots, point building and annual opportunity.',
    `${pageHead('Strategy', 'The strategy is the product', 'Draw numbers are the input. Turning them into a list you can apply with is the job.')}
<section class="section"><div class="wrap">
  <h2>Where do points matter?</h2>
  <p>Start here. A state that saves your points rewards a long plan. A state with no points gives everyone a new chance each year.</p>
  ${PLAN_CSS}${pointSystemCharts()}
  <h2 class="h-sub">Three kinds of applications</h2>
  <div class="steps three">
    <div class="step"><h3>Realistic draws</h3><p>Hunts you can expect to draw in the next year or two, based on how each state’s draw actually works.</p></div>
    <div class="step"><h3>Long shots</h3><p>Quality hunts worth an application every year, such as Oregon Premium Hunts, New Mexico top units and Idaho trophy hunts.</p></div>
    <div class="step"><h3>Point building</h3><p>Where to build points, how many it took in past draws, and when to stop building and use them.</p></div>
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
      ? `<div class="callout"><strong>Strategy tools.</strong> Personalized recommendations use verified hunt data and are included with a state subscription. Build yours in the <a href="/plan/">Application Planner</a> for 11 western states, or the <a href="/five-year-plan/">Five-Year Plan</a> for Oregon.</div>`
      : comingSoon('Strategy tools open with the first verified data year', 'Personalized recommendations require verified hunt data. They’ll be available to subscribers as each state’s data is loaded.')
  }
  ${disclaimerBlock()}
</div></section>`
  );

  // This planner's engine reads the states that have their own app data; /plan/ covers the other western states.
  const fiveStates = plannerStates.filter((s) => statesWithApp.some((x) => x.slug === s.slug));
  const fiveNames = fiveStates.map((s) => s.name).join(' and ');
  add(
    'five-year-plan/',
    'Five-Year Plan',
    'Plan your western hunting applications five years out: point building, expected draws and annual long shots.',
    `${pageHead('Five-Year Plan', 'Plan the next five years', `Most great hunts take years to set up. Lay out ${fiveNames}, one column per year.`)}
<section class="section section-tight"><div class="wrap">
  <ul class="fy-get">
    <li><strong>Year by year</strong> What each hunter does in each state, every year.</li>
    <li><strong>Points in view</strong> The points you hold each year, and the year the plan uses them.</li>
    <li><strong>No surprises</strong> Season overlaps flagged across states.</li>
  </ul>
  <div class="callout fy-pro"><p><span class="pill pill-pro">Pro</span> <strong>The finished plan needs a paid plan that covers ${esc(fiveNames.replace(' and ', ' or '))}.</strong> You can fill in the form for free, but the years stay locked until then. <a href="/pricing/">See plans</a></p>
    <p>Free instead: the <a href="/plan/">Application Planner</a> covers 11 other western states, with deadlines and costs. Your Oregon points stay on <a href="/points/">My Points</a>.</p></div>
  <details class="fy-sample" open><summary>See what a plan looks like</summary>
    <p class="small">An example with a made-up hunter who has 3 Oregon elk points. Your own plan names each hunt and shows the agency’s draw results for it.</p>
    <div class="fy-wrap"><table class="table table-stack"><caption class="visually-hidden">Example five-year plan</caption><thead><tr><th scope="col">Year</th><th scope="col">Oregon elk</th><th scope="col">Idaho elk</th></tr></thead><tbody>
      ${['Build a point|3 points held', 'Build a point|4 points held', 'Use points: the hunt you are saving for|5 points held', 'Start again|0 points held if drawn', 'Build a point|1 point held'].map((x, i) => { const [a, b] = x.split('|'); return `<tr><th scope="row">Year ${i + 1}</th><td data-label="Oregon elk"><strong>${a}</strong><br><span class="small">${b}</span></td><td data-label="Idaho elk"><strong>Apply</strong><br><span class="small">Random draw, no points</span></td></tr>`; }).join('')}
    </tbody></table></div>
  </details>
  <div id="planner" data-states='${esc(JSON.stringify(fiveStates))}'>
    <div class="empty-state">
      <h2>Your Five-Year Plan</h2>
      <p>The planner runs in your browser. Turn on JavaScript, then add a hunter to build a plan. Draw odds in the plan come with a state subscription. Entries stay in this browser, or in your account when you <a href="/account/">sign in</a>.</p>
    </div>
  </div>
  ${PLAN_CSS}${CHART_ASSETS}
</div><div class="wrap">${disclaimerBlock()}</div></section>
${app('planner')}`
  );

  add(
    'account/',
    'Account',
    'Sign in to your HuntPlan account, manage state access, hunter profiles, saved hunts and account deletion.',
    `${pageHead('Account', 'Your HuntPlan website account', `Your website account for HuntPlan’s planning tools. The ${esc(appNames0())} apps don’t use an account: they keep your data on your device and your subscription with Apple or Google.`)}
<section class="section"><div class="wrap narrow">
  <div id="account-app" data-hunter-states='${esc(JSON.stringify(fiveStates))}'>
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
  const pricedApps = statesWithApp.filter((s) => s.app && s.app.released);
  const idApp = statesWithApp.find((s) => !(s.app && s.app.released));
  const westernNames = (() => {
    const n = facts.states.filter((r) => !r.appPack).map((r) => r.name);
    return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n.join('');
  })();
  // What Pro holds today, counted from the build's own paid records (src/charts-pricing.mjs). Counts of hunts only.
  const cover = coverageRows();
  const orCover = cover.find((r) => r.slug === 'oregon');
  const restCover = cover.filter((r) => r.slug !== 'oregon');
  const restWith = (k) => {
    const l = restCover.filter((r) => k(r) > 0);
    return [fmtNum(l.reduce((n, r) => n + k(r), 0)), l.length];
  };
  const [restDraw, restDrawStates] = restWith((r) => r.full);
  const [restYears, restYearStates] = restWith((r) => r.years);
  const [restHarvest, restHarvestStates] = restWith((r) => r.harvest);
  add(
    'pricing/',
    'Pricing & Plans',
    `${priceLine}. What stays free in every state, what Pro includes, renewal terms, and Pro for the other western states.`,
    `${pageHead('Pricing &amp; Plans', 'Free to start. Pro when you’re ready.', 'The price of the HuntPlan app you can buy today, what stays free in every state, and how Pro works for the other western states.')}
<section class="section section-offers"><div class="wrap">
  <div class="offers">
    <article class="offer"><h2>HuntPlan website</h2><p class="offer-price">Free</p><p class="offer-sub">Every western state, on this website.</p>
      <ul class="checks"><li><strong>${esc(fmtNum(T.hunts))} hunts</strong> in ${esc(T.huntStates)} states: seasons, weapons and tag counts as published</li><li>Draw deadlines, fees, point rules and regulations</li>${totalVideos ? `<li>${esc(fmtNum(totalVideos))} narrated Oregon map tours</li>` : ''}<li>The Application Planner</li><li>The <a href="/party-plan/">20-year party plan</a>, using hunts with no drawing</li></ul>
      <a class="btn btn-ghost btn-ghost-dark" href="/hunts/">Find a hunt</a></article>
    <article class="offer offer-main"><h2>${esc(orName)} Pro</h2><p class="offer-price">$1.99 <small>/ month</small></p><p class="offer-sub">or <strong>$12.99 / year</strong>. Oregon, in the app.</p>
      <ul class="checks">${orCover ? `<li><strong>Odds at your points.</strong> ${esc(fmtNum(orCover.full))} of ${esc(fmtNum(orCover.hunts))} Oregon hunts have draw results</li><li><strong>Harvest success</strong> for ${esc(fmtNum(orCover.harvest))} hunts</li>` : ''}<li><strong>My Hunt Plan.</strong> A 5- or 10-year plan with first and second choices</li><li>Party planning and saved hunts</li></ul>
      ${orStore ? storeButton(orStore, orName) : ''}</article>
    <article class="offer"><h2>All states (Western access)</h2><p class="offer-price">No price yet</p><p class="offer-sub">Pro for every western state, on this website.</p>
      ${restDrawStates ? `<ul class="checks"><li><strong>Draw results</strong> for ${esc(restDraw)} hunts in ${esc(restDrawStates)} states outside Oregon</li><li><strong>Two or more years</strong> of results for ${esc(restYears)} hunts in ${esc(restYearStates)} states</li><li><strong>Harvest success</strong> for ${esc(restHarvest)} hunts in ${esc(restHarvestStates)} states</li></ul>` : ''}
      ${cover.length ? '<a class="btn btn-ghost btn-ghost-dark" href="#coverage">Check your state</a>' : ''}</article>
  </div>
  <p class="offer-terms">Subscriptions renew automatically until cancelled. <a href="#terms">Read the renewal terms</a> or <a href="/billing-help/">how to cancel</a>.</p>
</div></section>
${
  cover.length
    ? `<section class="section section-alt" id="coverage"><div class="wrap">
  <h2 class="h-section">What Pro covers in your state</h2>
  <p>These counts come from the agency records HuntPlan holds. They are redrawn each time the data is updated.</p>
  ${coverageChart(cover, { soldIn: pricedApps.map((s) => s.slug) })}
</div></section>`
    : ''
}
<section class="section section-dark topo" aria-labelledby="pro-screens"><div class="wrap">
  <h2 class="h-section" id="pro-screens">What it looks like</h2>
  ${phoneGallery('oregon', `${orName} screens`, { pick: ['find-hunts.webp', 'draw-odds.webp', 'my-hunt-plan.webp', 'hunt-map.webp'], fit: true })}
  ${screensNote('oregon', orName)}
  <p class="cta-row"><a class="btn btn-ghost" href="/apps/oregon/">See every screen</a></p>
</div></section>
<section class="section"><div class="wrap">
  <h2 class="h-sub" id="terms">${esc(orId.appName || 'OR HuntPlan')} Pro — in-app subscription</h2>
  <div class="plans">
    <div class="plan"><h3>${esc(orId.appNameSpaced || 'OR Hunt Plan')} Pro Monthly</h3><p class="price">$1.99 / month</p><p>Billed by Apple or Google through the app. Product <code>${esc((orId.productIds && orId.productIds.monthly) || '')}</code>.</p></div>
    <div class="plan plan-featured"><h3>${esc(orId.appNameSpaced || 'OR Hunt Plan')} Pro Yearly</h3><p class="price">$12.99 / year</p><p>Billed by Apple or Google through the app. Product <code>${esc((orId.productIds && orId.productIds.yearly) || '')}</code>.</p></div>
  </div>
  <p class="small">In-app prices in US dollars for ${esc(pricedApps.map((s) => appNameOf(s)).join(', ') || 'OR HuntPlan')}. The app shows the price from your App Store or Google Play storefront before you confirm, which can differ by country and include local taxes. ${statesWithApp
    .filter((s) => !(s.app && s.app.released))
    .map((s) => `${esc(appNameOf(s))} is not yet in a store, so it has no price yet.`)
    .join(' ')}</p>
  <div class="callout">
    <strong>Renewal terms.</strong> Subscriptions renew automatically unless canceled in your Apple account or Google Play account. You are charged at purchase confirmation and at renewal. You can manage or cancel your subscription in your App Store or Google Play account settings; cancel at least 24 hours before the end of the current period to avoid the next charge. Deleting the app does not cancel a subscription. ${orStore ? `Have an App Store promo or offer code? <a href="${esc(orId.urls && orId.urls.appStoreRedeem ? orId.urls.appStoreRedeem : orStore)}" rel="noopener">Redeem it through Apple</a>, then tap Restore Purchases in the app.` : ''}
  </div>

  <h2 class="h-sub">What’s free and what Pro adds</h2>
  <div class="plans">
    <div class="plan"><h3>Free</h3><ul class="checks">${ACCESS.public.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <div class="plan plan-featured"><h3>Pro</h3><ul class="checks">${ACCESS.paid.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
  </div>

  <h2 class="h-sub">Pro for the other western states</h2>
  <p>${esc(orId.appName || 'OR HuntPlan')} is the HuntPlan app you can buy today, and its Pro is priced above.${idApp ? ` ${esc(appNameOf(idApp))} is built but not released, so it has no price yet.` : ''} ${esc(westernNames)} are on this website now: hunts, seasons, tags, deadlines, fees, point rules and regulations are free.</p>
  <p>Pro data for those states — draw odds at your points, earlier years’ draw results and harvest success — comes with HuntPlan’s all-states (Western) access. <strong>That access has no price yet.</strong> When it goes on sale, its price, billing period and included states show here, read from the store. HuntPlan never lists a price before it is set. Existing ${esc(orId.appName || 'OR HuntPlan')} Pro subscribers keep what they bought.</p>
  <div id="plans" data-src="/api/offerings">
    <div class="plans">
      <div class="plan"><h3>${esc(orId.appNameSpaced || 'OR Hunt Plan')} Pro</h3><p>Oregon, in the ${esc(orId.appName || 'OR HuntPlan')} app.</p><p class="price">$1.99 / month or $12.99 / year</p></div>
      <div class="plan plan-featured"><h3>All states (Western access)</h3><p>Pro for every western state on HuntPlan, on this website.</p><p class="price">No price yet</p></div>
    </div>
  </div>
  <p>Have a promo code for this website? <a href="/account/#promo">Enter it on your Account page</a>.</p>
  <div class="callout">
    <strong>Before you subscribe.</strong> Every plan shows its exact price, billing period, included states and renewal terms before purchase. Subscriptions renew automatically until cancelled; you can cancel any time through the store or account you subscribed with. See <a href="/billing-help/">Subscription &amp; billing help</a>, the <a href="/terms/">Terms of Use</a>${orId.urls && orId.urls.appleEula ? `, Apple’s <a href="${esc(orId.urls.appleEula)}" rel="noopener">standard EULA</a> for App Store purchases` : ''} and the <a href="/privacy/">Privacy Policy</a>.
  </div>
</div></section>
${CHARTS_UI}
${app('pricing')}`,
    'page-pricing',
    PRICING_STYLES
  );

  // SOURCES ------------------------------------------------------------------
  add(
    'sources/',
    'Official Data Sources',
    `The official state wildlife agency sources behind HuntPlan data for ${LIVE_STATES.map((s) => s.name).join(', ')}.`,
    `${pageHead('Sources', 'Official data sources', 'HuntPlan data comes from state wildlife agencies. These are the agencies, and the authorities you should always confirm with.')}
<section class="section section-tight"><div class="wrap">
  ${traceFigure(bestTrace([bestTrace()]) || bestTrace())}
  <h2 class="h-sub">Pick a state to see its files</h2>
  <div class="source-grid">
  ${LIVE_STATES.map(
    (s) => `<div class="source-card"><span class="state-abbr">${s.abbr}</span><h2>${esc(s.name)}</h2><p>${esc(s.agency)}</p><p><a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agencyUrl.replace(/^https:\/\//, '').replace(/\/$/, ''))}</a></p>${sourceCardFacts(s)}<a class="link-more" href="/sources/${s.slug}/">All ${esc(s.name)} sources →</a></div>`
  ).join('')}
  </div>
  <h2 class="h-sub">When the agencies published them</h2>
  ${TRUST_ASSETS}
  ${freshChart()}
  ${disclaimerBlock()}
</div></section>`,
    undefined,
    TRUST_CSS
  );

  // The charts at the top of a state's sources page (src/charts-trust.mjs).
  const sourceCharts = (s) => `${TRUST_ASSETS}
  ${traceFigure(s.slug)}
  <h2 class="h-sub">What is in ${esc(s.name)}’s files</h2>
  ${stateFieldChart(s)}
  ${freshChart({ only: s.slug })}`;
  const pubText = (v) => (publishedDate(v) ? esc(dateWords(publishedDate(v))) : '<span class="small">Not stated</span>');
  for (const s of LIVE_STATES) {
    if (isWesternEntry(s)) {
      // Western states: the profile's sources (src/western/states/<slug>.mjs), then every agency file the draw
      // records cite (data/western/draw-sources.json) and the count of files behind the hunt pages.
      const { drawFiles, huntFileCount } = sourceFilesOf(s.slug);
      const draws = Object.entries(drawFiles);
      const pub = (v) => (v && v !== 'not stated' ? esc(/^\d{4}-\d{2}$/.test(v) ? dateWords(publishedDate(v)) : fmtDate(v) || v) : '<span class="small">Not stated</span>');
      add(
        `sources/${s.slug}/`,
        `${s.name} Official Sources`,
        `Official ${s.agency} sources behind HuntPlan’s ${s.name} draw rules, deadlines, hunts and regulations.`,
        `${crumbs([['/', 'Home'], ['/sources/', 'Sources'], [`/sources/${s.slug}/`, s.name]])}
${pageHead(`${s.name} · ${dataYearLabel(s)}`, `${esc(s.name)} official sources`, `Primary source: <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>.`)}
<section class="section section-tight"><div class="wrap">
  ${sourceCharts(s)}
  <h2 class="h-sub" id="rules">The draw rules on the ${esc(s.name)} page</h2>
  <p>Every line of the <a href="/${s.slug}/">${esc(s.name)} page</a>’s draw facts, strategy notes and gaps comes from these ${esc(s.agencyShort)} documents.</p>
  <table class="table table-stack sp-source-table"><thead><tr><th>Document</th><th>Published</th></tr></thead><tbody>${(s.sources || [])
    .map((x) => `<tr><td>${extLink(x.url, x.label)}</td><td data-label="Published">${pub(x.published)}</td></tr>`)
    .join('')}</tbody></table>
  ${
    draws.length
      ? `<h2 class="h-sub" id="draws">Draws and deadlines</h2>
  <p class="small">The ${esc(fmtNum(draws.length))} ${esc(s.agencyShort)} files the ${hasPage(`${s.slug}/draws/`) ? `<a href="/${s.slug}/draws/">${esc(s.name)} draw records</a>` : `${esc(s.name)} draw records`} cite, with the date each was published and read.</p>
  <table class="table table-stack"><thead><tr><th>Document</th><th>Published</th><th>Read</th></tr></thead><tbody>${draws
    .map(([file, f]) => `<tr><td>${f.url && isPublicUrl(f.url) ? extLink(f.url, f.title || file) : esc(f.title || file)}</td><td data-label="Published">${pub(f.published)}</td><td data-label="Read">${esc(fmtDate(f.retrieved_utc || f.retrieved) || '')}</td></tr>`)
    .join('')}</tbody></table>`
      : ''
  }
  ${huntFileCount && hasPage(`${s.slug}/hunts/`) ? `<h2 class="h-sub" id="hunts">Hunts</h2><p>Each <a href="/${s.slug}/hunts/">${esc(s.name)} hunt page</a> links the ${esc(s.agencyShort)} files its lines come from: ${esc(fmtNum(huntFileCount))} agency files and pages in all.</p>` : ''}
  <p class="small">When sources disagree, HuntPlan follows the agency’s current-year regulations and flags the conflict rather than guessing. See <a href="/methodology/">Data methodology</a> and <a href="/data-status/">Data status</a>. Found a problem? <a href="/report-data/">Report incorrect data</a>.</p>
  ${disclaimerBlock()}
</div></section>`,
        undefined,
        TRUST_CSS
      );
      continue;
    }
    const d = appOf(s);
    const reg = stateData(s.slug).sources;
    const appReg = (d && d.sources && Array.isArray(d.sources.registry) && d.sources.registry) || reg.filter((x) => /-app-/.test(x.id || ''));
    const curated = reg.filter((x) => !/-app-/.test(x.id || ''));
    const L = (d && d.guide && d.guide.OFFICIAL_LINKS) || {};
    const TL = (d && d.text && d.text.TOOL_LINKS) || {};
    const honesty = (d && d.guide && d.guide.DATA_HONESTY) || [];
    const rec = d && d.sources && d.sources.sourceRecord && d.sources.sourceRecord.files ? Object.values(d.sources.sourceRecord.files) : [];
    const fileMeta = (d && d.sources && d.sources.fileMetadata) || {};
    const metaDocs = Object.values(fileMeta)
      .map((m) => {
        const x = m && (m.meta || m.metadata) ? { ...(m.meta || m.metadata), ...m } : m || {};
        const url = x.url || x.source_url || x.sourceUrl || null;
        const title = typeof x.source === 'string' ? x.source : typeof x.what === 'string' ? x.what : null;
        const clean = title ? cleanInternal(title.split(';')[0].replace(/\s*uploaded by user/i, '')) : null;
        return clean ? { title: clean, url: isPublicUrl(url) ? url : null, published: typeof x.published === 'string' ? x.published : null } : null;
      })
      .filter(Boolean)
      .filter((x, i, a) => a.findIndex((y) => y.title === x.title) === i);
    // Agency links the app itself uses, per category (never the private app repository).
    const catExtra = {
      regulations: L.regs ? [[`${s.agencyShort} big game regulations (opened from the app)`, L.regs]] : [],
      'hunt-codes': L.regs ? [[`Hunt numbers are printed in the ${s.agencyShort} regulations`, L.regs]] : [],
      quotas: L.regs ? [[`Tag numbers are printed in the ${s.agencyShort} regulations`, L.regs]] : [],
      'draw-results': TL.controlledHuntNavigation ? [[`${s.agencyShort} controlled hunt information`, TL.controlledHuntNavigation]] : [],
      deadlines: L.applyHub ? [[`${s.agencyShort}: apply for a controlled hunt`, L.applyHub]] : [],
      units: [],
    };
    const srcCell = (key) => {
      const rows = [];
      for (const x of appReg.filter((y) => y.category === key)) {
        rows.push(
          isPublicUrl(x.url)
            ? `${extLink(x.url, x.title)}${x.year ? ` (${esc(x.year)})` : ''}`
            : `${esc(String(x.title || '').replace(/\s*\([^)]*\.json[^)]*\)/g, ''))}${x.year ? ` (${esc(x.year)})` : ''} <span class="small">— held in the app’s data</span>`
        );
      }
      for (const [label, url] of catExtra[key] || []) rows.push(extLink(url, label));
      if (key === 'units' && hasPage(`${s.slug}/units/`)) rows.push(`<a href="/${s.slug}/units/">${esc(s.name)} units, with the official map links the app uses</a>`);
      if (key === 'deadlines') for (const [k, v] of keyDates(s)) rows.push(`<span class="small"><strong>${esc(k)}:</strong> ${esc(v)}</span>`);
      // Curated registry entries only where the app has nothing for the category.
      if (!rows.length)
        for (const x of curated.filter((y) => y.category === key)) rows.push(`${extLink(x.url, x.title || x.url)}${x.year ? ` (${esc(x.year)})` : ''}`);
      return rows.length ? rows.join('<br>') : `<a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agencyShort)}</a>`;
    };
    add(
      `sources/${s.slug}/`,
      `${s.name} Official Sources`,
      `Official ${s.agency} sources for ${s.name} regulations, hunt codes, draw data, quotas and harvest statistics used by HuntPlan.`,
      `${crumbs([['/', 'Home'], ['/sources/', 'Sources'], [`/sources/${s.slug}/`, s.name]])}
${pageHead(`${s.name} · ${dataYearLabel(s)}`, `${esc(s.name)} official sources`, `Primary source: <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>.`)}
<section class="section section-tight"><div class="wrap">
  ${sourceCharts(s)}
  <h2 class="h-sub">Where each kind of information comes from</h2>
  ${!d ? comingSoon(`${esc(s.name)} sources are listed with the verified data`, `Each source document will be listed here with its address, date and what it was used for once ${esc(s.name)} data is loaded from ${esc(s.agencyShort)}.`) : ''}
  <table class="table">
    <thead><tr><th>Information</th><th>What it covers</th><th>Source</th></tr></thead>
    <tbody>${SOURCE_CATEGORIES.map(([k, v, key]) => `<tr><td><strong>${esc(k)}</strong></td><td>${esc(v)}</td><td>${srcCell(key)}</td></tr>`).join('')}</tbody>
  </table>
  ${honesty.length ? `<h2 class="h-sub">Where the numbers come from</h2><ul class="checks">${honesty.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  ${
    rec.length
      ? `<h2 class="h-sub">Every agency file the app was built from</h2>
  <p class="small">The ${esc(appNameOf(s))} source record: ${fmtNum(rec.length)} ${esc(s.agencyShort)} files, each with its address, the date the agency published it, the date it was read and what it was used for. Updated each year from the new files.</p>
  <table class="table table-stack"><thead><tr><th>Document</th><th>Published</th><th>Read</th><th>Used for</th></tr></thead><tbody>${rec
    .map(
      (f) => `<tr><td>${extLink(f.final_url || f.url, f.title || f.file)}</td><td data-label="Published">${pubText(f.published)}</td><td data-label="Read">${esc(fmtDate(f.retrieved_utc) || '')}</td><td class="small" data-label="Used for">${esc(cleanInternal(f.used_for))}</td></tr>`
    )
    .join('')}</tbody></table>`
      : ''
  }
  ${
    metaDocs.length
      ? `<h2 class="h-sub">Agency documents named in the app’s data files</h2><ul class="doc-list">${metaDocs
          .map((m) => `<li>${m.url ? extLink(m.url, m.title) : esc(m.title)}${m.published ? ` <span class="small">· published ${esc(m.published)}</span>` : ''}</li>`)
          .join('')}</ul>`
      : ''
  }
  ${
    officialLinks(s.slug).length
      ? `<h2 class="h-sub">Official links in the app</h2><ul>${officialLinks(s.slug)
          .map(([l, u, host]) => `<li>${extLink(u, l)} <span class="small">· ${esc(host)}</span></li>`)
          .join('')}</ul>`
      : ''
  }
  <p class="small">When sources disagree, HuntPlan follows the agency’s current-year regulations and flags the conflict rather than guessing. See <a href="/methodology/">Data methodology</a> and <a href="/data-status/">Data status</a>. Found a problem? <a href="/report-data/">Report incorrect data</a>.</p>
  ${disclaimerBlock()}
</div></section>`,
      undefined,
      TRUST_CSS
    );
  }

  // APP PAGES ----------------------------------------------------------------
  // The Pro list exactly as OR HuntPlan's paywall prints it (oregon/App.js renderPaywall).
  const OR_PAYWALL = ['Unlimited full hunt descriptions', 'Full multi-year Draw App', 'Strategy for 5-year and 10-year plans', 'Target hunts and saved hunt planning', 'Overlapping hunt pressure', 'Target, 50% Level, and projected 2027 draw odds', 'Youth and mentor point planning', 'Public land, access, wilderness, and TMA notes', 'No locked hunt data', 'No ads'];
  const appStatus = (s) => {
    const d = appOf(s);
    if (!d) return 'No app yet';
    const id = d.identity || {};
    return id.appStoreId ? 'On the App Store' : 'Not yet in a store';
  };
  // States with no app: say so, and point to their data on the website. Never a store link.
  const webStates = LIVE_STATES.filter((s) => !appOf(s) && isWesternEntry(s)).map((s) => [s, stateCounts(s)]).sort((a, b) => (b[1].hunts || 0) - (a[1].hunts || 0));
  const webMost = Math.max(1, ...webStates.map(([, w]) => w.hunts || 0));
  add(
    'apps/',
    'HuntPlan Apps',
    `HuntPlan apps: ${statesWithApp.map((s) => `${appNameOf(s)} (${s.app && s.app.released ? 'on the App Store' : 'built, not released yet'})`).join(', ')}. Every other western state is on the HuntPlan website.`,
    `${pageHead('Apps', 'HuntPlan apps', 'One app per state, each built the same way: the same screens, the same plain words, the state’s own data and rules.')}
<section class="section"><div class="wrap">
<div class="callout"><strong>Where each state stands.</strong> ${statesWithApp
      .map((s) => (s.app && s.app.released ? `${esc(appNameOf(s))} is on the App Store, with Pro in the app.` : `${esc(appNameOf(s))} is built and in testing, not released yet.`))
      .join(' ')} Every other western state — ${esc(facts.states.filter((r) => !r.appPack).map((r) => r.name).join(', '))} — is on this website: hunts, deadlines, point rules and regulations are free, and Pro odds come with HuntPlan’s all-states (Western) access, which has no price yet. <a href="/pricing/">Pricing</a></div>
${LIVE_STATES.filter((s) => appOf(s) || !isWesternEntry(s)).map((s) => {
  const d = appOf(s);
  const c = countsOf(s);
  const name = d ? appNameOf(s) : `HuntPlan ${s.name}`;
  const id = (d && d.identity) || {};
  const store = appStoreUrl(id.appStoreId);
  const shots = screensOf(s.slug).length;
  const pick = s.slug === 'oregon' ? ['find-hunts.webp', 'hunt-detail.webp', 'unit-video.webp'] : screensOf(s.slug).slice(0, 3).map((x) => x.file);
  return `<article class="app-row">
  <div>
    <span class="status-pill${store ? ' live' : ''}">${esc(store ? 'On the App Store' : d ? 'Coming soon' : 'No app yet')}</span>
    <h2 style="margin-top:.5em">${esc(name)}</h2>
    <p>${esc(d ? `${s.pointSystem} · ${fmtNum(c.hunts)} hunts${c.units ? ` · ${fmtNum(c.units)} units` : ''}${c.videos ? ` · ${fmtNum(c.videos)} narrated unit videos` : ''}` : 'Data Coming Soon')}${d ? ` · version ${esc(c.appVersion)} (${esc(c.build)})` : ''}</p>
    ${!store ? `<p class="small">${esc(appStatus(s))}${d ? '. Built and in testing; store links appear here when it is published.' : ''}</p>` : ''}
    <p class="cta-row">${storeButton(store, name)}<a class="btn btn-ghost btn-ghost-dark" href="/apps/${s.slug}/">App details</a></p>
  </div>
  ${shots ? phoneGallery(s.slug, `${name} screens`, { pick, fit: true }) : '<div></div>'}
</article>`;
}).join('')}
<h2 class="h-section" id="website">No app yet: use the website</h2>
<p>These states have no app. Their hunts, seasons, tags, deadlines and rules are free here. The bars compare the number of hunts.</p>
<ul class="web-states">${webStates
      .map(([s, w]) => `<li><span class="state-abbr" aria-hidden="true">${esc(s.abbr)}</span><div><h3>${esc(s.name)}</h3><p>${w.source ? `<strong>${esc(fmtNum(w.hunts))} hunts</strong> · ${esc(fmtNum(w.draws))} draws · ` : ''}${esc(s.pointSystem)}</p></div>${w.source ? `<span class="cv-track" aria-hidden="true"><span class="c-usfs" style="width:${Math.round((w.hunts / webMost) * 1000) / 10}%"></span></span>` : ''}<div class="web-links"><a href="/${s.slug}/">${esc(s.name)} on the website</a><a href="/apps/${s.slug}/">Details<span class="visually-hidden"> for ${esc(s.name)}</span></a></div></li>`)
      .join('')}</ul>
${disclaimerBlock()}</div></section>`,
    undefined,
    PRICING_STYLES
  );

  for (const s of LIVE_STATES) {
    if (!appOf(s) && isWesternEntry(s)) {
      // A western state with no app: the website has its data. No store link, price or screens are shown.
      const w = stateCounts(s);
      const st = w.source ? westernState(s.slug) : null;
      const go = [
        [`/${s.slug}/`, `${s.name} overview`],
        [`/${s.slug}/hunts/`, w.hunts != null ? `${fmtNum(w.hunts)} ${s.name} hunts` : `${s.name} hunts`],
        [`/${s.slug}/draws/`, 'Draws and deadlines'],
        [`/${s.slug}/rules/`, 'Rules'],
        [`/${s.slug}/glossary/`, 'Glossary'],
        ['/plan/', 'Application Planner'],
      ].filter(([href]) => st || href === `/${s.slug}/`);
      add(
        `apps/${s.slug}/`,
        `HuntPlan ${s.name}`,
        `HuntPlan ${s.name}: no app yet. The website has ${s.name}’s hunts, draws, deadlines and rules from ${s.agencyShort}’s own files.`,
        `${crumbs([['/', 'Home'], ['/apps/', 'Apps'], [`/apps/${s.slug}/`, s.name]])}
${pageHead(`${esc(s.name)} · No app yet`, `HuntPlan ${esc(s.name)}`, esc(s.summary))}
<section class="section"><div class="wrap state-layout">
  <div>
    <div class="callout"><strong>No app yet — the website has the data.</strong> There is no ${esc(s.name)} HuntPlan app in a store or in testing. ${st ? `Everything HuntPlan has for ${esc(s.name)} is on this website: ${esc(fmtNum(w.hunts))} hunts, ${esc(fmtNum(w.draws))} draws and sales, ${esc(fmtNum(w.rules))} rules sections and ${esc(fmtNum(w.glossary))} glossary terms, from ${esc(s.agency)}’s own files.` : `${esc(s.name)} data is not in this build yet.`}</div>
    <h2 class="h-sub">${esc(s.name)} on the website</h2>
    <p class="cta-row">${go.map(([href, label], i) => `<a class="btn ${i ? 'btn-ghost btn-ghost-dark' : 'btn-accent'} btn-sm" href="${href}">${esc(label)}</a>`).join(' ')}</p>
    <h2 class="h-sub">Free and paid on the website</h2>
    ${stateCoverageChart(s.slug)}
    <p>Hunts, seasons, weapons, tag counts, draws, deadlines, fees and rules are free. Draw odds by residency and point level, applicants, history and harvest are part of the HuntPlan all-states plan. See <a href="/pricing/">Pricing</a>.</p>
    <h2 class="h-sub">Data year and official sources</h2>
    <p>${dataYearLabel(s)}. Information comes from the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>. See all <a href="/sources/${s.slug}/">${esc(s.name)} sources</a> and <a href="/data-status/">Data status</a>.</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side"><div class="side-card"><h3>Website links</h3><a href="/privacy/">Privacy Policy</a><a href="/terms/">Terms of Use</a><a href="/support/">Support</a><a href="/disclaimer/">Government disclaimer</a></div>
  <div class="side-card"><h3>Apps you can use</h3><a href="/apps/">All HuntPlan apps →</a></div></aside>
</div></section>
${CHARTS_UI}`,
        undefined,
        PRICING_STYLES
      );
      continue;
    }
    const d = appOf(s);
    const c = countsOf(s);
    const id = (d && d.identity) || {};
    const name = appNameOf(s);
    const store = appStoreUrl(id.appStoreId);
    const isOr = s.slug === 'oregon';
    const consts = (d && d.rules && d.rules.constants) || {};
    const features = d
      ? [
          ['Find Hunts', 'Plain questions — who is hunting, what animal, how you hunt, how sure you want to be — and hunts grouped by your chance, with a one-sentence reason for each.'],
          ['Hunt pages', `The agency’s official hunt description, season, bag limit, tags, weapon rules, public land and access notes${c.videos ? ', and the unit’s narrated video tour' : ''}.`],
          ['Your odds', s.hasPoints ? 'Odds for your own points and residency from ODFW’s draw reports, in five plain words with the percent.' : `${consts.NO_POINTS_TEXT || 'No points (random draw)'}: IDFG’s own resident and nonresident first-choice results, in five plain words with the percent.`],
          ['My Hunt Plan', 'Year-by-year plan with first and second choices: hunt as soon as I can, hunt every year, save for a top hunt, balanced 5 or 10 years, youth hunter first.', true],
          ['Hunters and party', 'Family and friends, points, youth, weapons.', true],
          ['Draw applications', isOr ? 'Each hunter’s five choices with second-choice odds.' : 'Each hunter’s first and second choice, with second-choice results.', true],
          ...(isOr ? [['Premium Hunts', 'Long-shot premium tag drawings.', true]] : []),
          ['Saved and target hunts', 'Compare and track targets.', true],
          ['All Hunts', 'Every hunt with full odds tables and history.', true],
          ['Tools and research', isOr ? 'Maps, TMA library, access permits, seed calculator.' : `Maps, access programs and motorized hunting rule. ${consts.SEED_NOT_AVAILABLE || ''}`.trim(), true],
          ['Guide', 'How the draw works, reading your chance, who can apply, words you will see, weapon guide. Free.'],
        ]
      : [];
    const versionRows = d
      ? [
          ['App', `${id.appName || name}${id.expoName ? ` (${id.expoName})` : ''}`],
          ['Version', `${id.appVersion || c.appVersion} (iOS build ${id.iosBuildNumber || c.build}${id.androidVersionCode != null ? `, Android version code ${id.androidVersionCode}` : ''})`],
          ['Bundle / package', id.iosBundleIdentifier === id.androidPackage ? id.iosBundleIdentifier : [id.iosBundleIdentifier, id.androidPackage].filter(Boolean).join(' / ')],
          ['Data version', id.dataVersion || c.dataVersion],
          ['Data year', String(dataYearOf(s) || '')],
          ['Data checked', c.verifiedAt ? fmtDate(c.verifiedAt) : ''],
        ].filter(([, v]) => v)
      : [];
    add(
      `apps/${s.slug}/`,
      d ? `${name} App` : `HuntPlan ${s.name} App`,
      d
        ? `${name}: ${s.name} draw odds and hunt planning app — ${fmtNum(c.hunts)} hunts, ${s.hasPoints ? 'preference points' : 'random draw, no points'}${c.videos ? `, ${fmtNum(c.videos)} narrated unit videos` : ''}. Independent service, not affiliated with ${s.agencyShort}.`
        : `HuntPlan ${s.name}: no app yet. ${s.name} data is coming soon.`,
      `${crumbs([['/', 'Home'], ['/apps/', 'Apps'], [`/apps/${s.slug}/`, d ? name : s.name]])}
${pageHead(`${esc(s.name)} · ${esc(store ? appStatus(s) : d ? 'Coming soon' : appStatus(s))}`, d ? `${esc(name)}` : `HuntPlan ${esc(s.name)}`, d ? `The ${esc(s.name)} draw-odds and hunt planning app. ${esc(s.summary)}` : esc(s.summary))}
${
  d && screensOf(s.slug).length
    ? `<section class="screens-section" aria-labelledby="screens-${s.slug}"><div class="wrap">
  <div class="screens-head">
    <div>
      <p class="eyebrow">${store ? 'Screens' : 'Coming soon · screens from the build in testing'}</p>
      <h2 class="h-section" id="screens-${s.slug}">${esc(name)}, screen by screen</h2>
      <p>${store ? `What you see in ${esc(name)}, with a sample hunter’s points.` : `${esc(name)} is built and in testing. It is not in a store yet; these are its real screens, and they can still change before release.`}</p>
    </div>
    ${storeButton(store, name)}
  </div>
  ${phoneGallery(s.slug, `${name} screens`)}
  ${screensNote(s.slug, name)}
</div></section>`
    : ''
}
<section class="section"><div class="wrap state-layout">
  <div>
    ${
      !d
        ? comingSoon(`There is no ${esc(s.name)} app yet`, `A ${esc(s.name)} HuntPlan app will be built only after ${esc(s.name)} data is loaded from ${esc(s.agencyShort)}’s own reports. HuntPlan never ships estimated or placeholder hunts.`)
        : `
    <h2 class="h-sub">Get the app</h2>
    ${
      store
        ? `<p class="cta-row">${storeButton(store, name)}</p><p class="small">Android: ${esc(name)} is built for Android (package ${esc(id.androidPackage || '')}); no Google Play listing link is recorded in the app data yet.</p>`
        : `<div class="callout"><strong>${esc(name)} is coming soon.</strong> Version ${esc(id.appVersion || '')} (build ${esc(id.iosBuildNumber || '')}) is built and its data is loaded, but it has not been submitted to the App Store or Google Play. Store links will appear here when it is published.</div>`
    }
    <h2 class="h-sub">Version</h2>
    <dl class="facts">${versionRows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <h2 class="h-sub">Features</h2>
    <ul class="feature-grid">${features
      .map(([k, v, pro]) => `<li><h3>${esc(k)}${pro ? '<span class="tag-pro">Pro</span>' : ''}</h3><p>${esc(v)}</p></li>`)
      .join('')}</ul>
    ${c.videos ? `<p>${esc(fmtNum(c.videos))} narrated unit videos (${esc(fmtNum(c.videoParts))} parts): ${esc(videoPartTitles(s).join(' · '))}.${hasPage(`${s.slug}/videos/`) ? ` <a href="/${s.slug}/videos/">Watch them →</a>` : ''}</p>` : `<p class="small">No unit videos for ${esc(s.name)} yet.</p>`}
    ${featuredTour(s.slug)}
    <h2 class="h-sub">Supported species</h2>${speciesTags(s)}
    <h2 class="h-sub">Free and Pro</h2>
    ${stateCoverageChart(s.slug)}
    <p>Free: Hunt Finder cards (odds for your points and residency, seasons, rules, tags), the Guide, and three full hunt pages every 12 hours. Pro (entitlement <code>${esc(id.entitlement || 'pro')}</code>) unlocks the rest.</p>
    ${isOr ? `<h3>What ${esc(name)} Pro includes, as the app lists it</h3><ul class="checks">${OR_PAYWALL.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${
      store
        ? `<p><strong>${esc(id.appNameSpaced || name)} Pro Monthly: $1.99 per month. ${esc(id.appNameSpaced || name)} Pro Yearly: $12.99 per year.</strong> In-app prices in US dollars; the app shows your storefront’s price before you confirm. Subscriptions renew automatically unless canceled in your Apple account or Google Play account. You are charged at purchase confirmation and at renewal. Manage or cancel in your App Store or Google Play account settings. See <a href="/pricing/">Pricing</a> and <a href="/billing-help/">Billing help</a>.</p>`
        : `<p>${esc(name)} uses the same Pro plan design (products <code>${esc((id.productIds && id.productIds.monthly) || '')}</code> and <code>${esc((id.productIds && id.productIds.yearly) || '')}</code>). It has no price until it is in a store.</p>`
    }
    <h2 class="h-sub">Data year and official sources</h2>
    <p>${dataYearLabel(s)}. Information in this app comes from the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>’s published regulations, draw results and harvest reports. See all <a href="/sources/${s.slug}/">${esc(s.name)} sources</a> and <a href="/data-status/">Data status</a>.</p>
    ${(d.guide && d.guide.DATA_HONESTY || []).length ? `<ul class="checks">${d.guide.DATA_HONESTY.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <h2 class="h-sub">Privacy</h2>
    <p>${esc(name)} has no account login. Your hunters, points, saved hunts and plans stay on your device. Purchases go through Apple or Google and RevenueCat${c.videos ? '; unit videos stream from Cloudflare' : ''}. Details: <a href="/privacy/">Privacy Policy</a>.</p>`
    }
    ${disclaimerBlock()}
  </div>
  <aside class="side"><div class="side-card"><h3>App links</h3>
    <a href="/privacy/">Privacy Policy</a><a href="/privacy-choices/">Privacy choices</a><a href="/terms/">Terms of Use</a>${id.urls && id.urls.appleEula ? extLink(id.urls.appleEula, 'Apple EULA') : ''}<a href="/support/">Support</a><a href="/delete-account/">Data deletion</a><a href="/disclaimer/">Government disclaimer</a>
  </div>
  <div class="side-card"><h3>${esc(s.name)}</h3><a href="/${s.slug}/">${esc(s.name)} overview →</a>${d && d.guide ? `<a href="/${s.slug}/guide/">${esc(s.name)} guide →</a>` : ''}</div></aside>
</div></section>
${CHARTS_UI}`,
      undefined,
      PRICING_STYLES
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
  const log = changelogEntries().filter((e, i, a) => a.findIndex((x) => x.date === e.date && x.state === e.state && x.summary === e.summary) === i);
  const stateName = (slug) => (STATES.find((x) => x.slug === slug) || {}).name || slug;
  add(
    'data-status/',
    'Data Status',
    'Which HuntPlan state data years are verified, when they were last checked, and what changed.',
    `${pageHead('Data', 'Data status', 'What is loaded for each state, how much the agencies publish, how fresh their files are, and what changed.')}
<section class="section section-tight"><div class="wrap">
  ${TRUST_ASSETS}
  ${trustStats()}
  <h2 class="h-sub">What we hold</h2>
  ${loadedChart()}
  ${fieldCoverageChart()}
  ${freshChart()}
  ${traceFigure(bestTrace())}
  <p><a href="/data-quality/">Data quality: what is missing, doubtful or waiting to be read →</a></p>
  <h2 class="h-sub" id="states">State by state</h2>
  <table class="table tr-states">
    <thead><tr><th>State</th><th>Data year</th><th>Status</th><th>Last checked</th><th>Sources</th></tr></thead>
    <tbody>${LIVE_STATES.map((s) => {
      const d = stateData(s.slug);
      const y = dataYearOf(s);
      const info = d.years.find((x) => String(x.year) === String(y)) || {};
      if (isWesternEntry(s)) {
        const st = westernState(s.slug);
        const m = (st && st.manifest) || {};
        return `<tr><td><a href="/${s.slug}/">${esc(s.name)}</a></td><td>${st && y ? esc(y) : 'Data Coming Soon'}</td><td>${st ? `Imported from the agency’s files. ${esc(/problems: 0$/.test(m.check || '') ? 'The import check found no problems.' : String(m.check || '').replace(/^.*;\s*/, '') || 'Import check not run.')}` : 'Not in this build'}</td><td>${m.generated ? esc(fmtDate(m.generated)) : '—'}</td><td><a href="/sources/${s.slug}/">${esc(s.agencyShort)} files</a></td></tr>`;
      }
      return `<tr><td><a href="/${s.slug}/">${esc(s.name)}</a></td><td>${y ? esc(y) : 'Data Coming Soon'}</td><td>${y ? esc(String(info.status || 'Loaded').replace(/^./, (c) => c.toUpperCase())) : 'No verified data loaded yet'}</td><td>${info.verifiedAt ? esc(fmtDate(info.verifiedAt)) : '—'}</td><td><a href="/sources/${s.slug}/">${esc(s.agencyShort)} files</a></td></tr>`;
    }).join('')}</tbody>
  </table>
  <h2 class="h-sub" id="app-sync">App data sync</h2>
  ${
    appManifest() && (appManifest().states || []).length
      ? `<p>All hunt data on this website is copied, unchanged, from the HuntPlan apps. When the apps’ data is updated, the website is rebuilt from it.${appManifest().syncedAt ? ` Last sync: ${esc(fmtDate(appManifest().syncedAt))} (${esc(String(appManifest().syncedAt).slice(11, 16))} UTC).` : ''}</p>
  <details class="tr-more"><summary>App versions, data versions and sync dates</summary>
  <table class="table">
    <thead><tr><th>State</th><th>App</th><th>Version (build)</th><th>Data version</th><th>Data checked</th><th>Hunts</th><th>Units</th><th>Videos</th><th>Synced</th><th>Commit</th></tr></thead>
    <tbody>${(appManifest().states || [])
      .map((m) => {
        const o = m.origin || {};
        return `<tr><td>${STATES.some((x) => x.slug === m.slug) ? `<a href="/${esc(m.slug)}/">${esc(m.stateName || stateName(m.slug))}</a>` : esc(m.stateName || m.slug)}</td><td><a href="/apps/${esc(m.slug)}/">${esc(m.appName || '')}</a></td><td>${esc(m.appVersion || '')} (${esc(m.build || '')})</td><td><code>${esc(m.dataVersion || '')}</code></td><td>${esc(fmtDate(m.verifiedAt) || '—')}</td><td>${esc(fmtNum(m.huntsShownInApp ?? m.huntCount))}${m.huntCount !== m.huntsShownInApp && m.huntsShownInApp != null ? ` <span class="small">of ${esc(fmtNum(m.huntCount))}</span>` : ''}</td><td>${esc(fmtNum(m.unitCount))}</td><td>${m.videoCount ? `${esc(fmtNum(m.videoCount))} <span class="small">(${esc(fmtNum(m.videoPartCount))} parts)</span>` : '—'}</td><td>${esc(fmtDate(o.syncedAt) || '—')}</td><td><code>${esc(String(o.commit || '').slice(0, 7) || '—')}</code></td></tr>`;
      })
      .join('')}</tbody>
  </table>
  <p class="small">“Hunts” counts the hunts each app shows; where it differs, the second number is every hunt line in the app’s data. The commit is the app-data revision the website was built from.</p></details>`
      : comingSoon('No app data synced yet', 'This table lists each app’s version, build and data version once the apps’ data is synced to the website.')
  }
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
</div></section>`,
    undefined,
    TRUST_CSS
  );

  // SUPPORT ------------------------------------------------------------------
  const appNames = APPS_COVERED.filter((a) => a.state).map((a) => a.name);
  const releasedNames = APPS_COVERED.filter((a) => a.state && a.released).map((a) => a.name);
  const eula = orId.urls && orId.urls.appleEula;
  const faqs = [
    ['Contact support', `Email ${mail}. Include the app name (${esc(appNames.join(' or '))}), your device and app version, and a screenshot if something looks wrong.`],
    ['Restore purchases', `In the app, open the Pro screen and tap <strong>Already subscribed? Restore Purchases</strong>. Use the same Apple ID or Google account you subscribed with. The apps have no HuntPlan login: your subscription belongs to your App Store or Google Play account.`],
    ['Pro missing after purchase', 'Tap Restore Purchases on the Pro screen, then fully close and reopen the app. If Pro still shows locked, email us the date of purchase and the receipt from Apple or Google and we’ll help.'],
    ['Promo or offer codes (iPhone)', `Redeem an App Store promo or offer code through Apple${orId.urls && orId.urls.appStoreRedeem ? ` (<a href="${esc(orId.urls.appStoreRedeem)}" rel="noopener">Redeem App Store Promo Code</a>)` : ''}. If Pro does not unlock on its own afterward, tap Restore Purchases.`],
    ['Manage or cancel a subscription', 'Use <strong>Manage Subscription</strong> in the app, or cancel in your Apple account (Settings → your name → Subscriptions) or Google Play (Play Store → profile → Payments &amp; subscriptions → Subscriptions). Deleting the app, or clearing its data, does not cancel a subscription.'],
    ['Your points, hunters and saved hunts', 'They are stored on your device, not on a HuntPlan server. Deleting the app or clearing its storage removes them. The app can share your points as text so you can move them to another device.'],
    ['Delete your data', 'See <a href="/delete-account/">Account &amp; data deletion</a>. In the apps, your data is on your device; a website account can be deleted in <a href="/account/">Account → Delete Account</a>.'],
    ['A number looks wrong', 'Every hunt, season, tag and odds figure comes from the agency’s published tables. Use the <a href="/report-data/">data report form</a> and it will be checked against the official source. See what’s loaded on <a href="/data-status/">Data status</a>.'],
    ['Odds say “Odds not available”', 'The agency published no result for that hunt at your point level or residency, so the app says so instead of guessing. A general-season (over-the-counter) hunt shows “No draw needed”.'],
    ['Draw rules or hunt number questions', 'The apps show the official hunt number and the agency’s rules in plain words — see the <a href="/oregon/guide/">Oregon</a> and <a href="/idaho/guide/">Idaho</a> guides. The issuing agency is the authority: see <a href="/sources/">Official sources</a>.'],
    ['Unit videos won’t play', 'Unit videos are not stored in the app: they stream over the internet from Cloudflare when you open a hunt that has one, so they need a working connection. If one still won’t play, email us the hunt number.'],
    ['App installation & technical problems', 'Update to the latest app version and your device’s latest OS. If the problem continues, email us your device model, OS version and a screenshot.'],
    ['Website account and sign-in', 'On <a href="/account/">Sign in</a>, choose “Forgot password” and enter your account email. We email a single-use reset link that expires after a short time. The website account is separate from the apps today.'],
  ];
  add(
    'support/',
    'Support Center',
    `Help with ${appNames.join(', ')} and the HuntPlan website: subscriptions, restore purchases, data and deletion.`,
    `${pageHead('Support', 'Support Center', `Help with ${esc(appNames.join(', '))} and the HuntPlan website. Email ${mail}.`)}
<section class="section"><div class="wrap narrow">
  <div class="faq">${faqs.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  <p class="small">Apps: ${APPS_COVERED.filter((a) => a.state).map((a) => `<a href="/apps/${a.state}/">${esc(a.name)}</a>${a.released ? '' : ' (not yet in a store)'}`).join(' · ')} · <a href="/privacy/">Privacy Policy</a> · <a href="/terms/">Terms of Use</a>${eula ? ` · ${extLink(eula, 'Apple EULA')}` : ''}</p>
</div></section>`
  );

  add(
    'contact/',
    'Contact',
    'Contact the HuntPlan team.',
    `${pageHead('Contact', 'Contact HuntPlan', '')}
${legalWrap(`<p>Email: ${mail}</p><p>Privacy questions, support requests and data requests all go to this address. For app questions, include the app name and version (shown in the app).</p><ul><li><a href="/support/">Support Center</a></li><li><a href="/report-data/">Report incorrect data</a></li><li><a href="/delete-account/">Account &amp; data deletion</a></li></ul>`)}`
  );

  add(
    'billing-help/',
    'Subscription & Billing Help',
    'Manage, restore and cancel HuntPlan app subscriptions on the App Store and Google Play.',
    `${pageHead('Billing', 'Subscription &amp; billing help', '')}
${legalWrap(`
<h2>How subscriptions work</h2><p>${esc(releasedNames.join(', ') || 'OR HuntPlan')} Pro is an in-app subscription sold through the Apple App Store or Google Play: $1.99 a month or $12.99 a year (US prices; the app shows your storefront’s price before you confirm). Subscriptions renew automatically unless canceled in your Apple account or Google Play account. You are charged at purchase confirmation and at renewal.</p>
<h2>Manage or cancel</h2>
<ul><li><strong>In the app:</strong> Pro screen → Manage Subscription.</li><li><strong>Apple App Store:</strong> Settings → your name → Subscriptions.</li><li><strong>Google Play:</strong> Play Store → profile → Payments &amp; subscriptions → Subscriptions.</li></ul>
<p>Deleting the app, clearing its data or sending a data request does not cancel a subscription — cancel it in the store.</p>
<h2>Restore purchases</h2><p>In the app, tap <strong>Already subscribed? Restore Purchases</strong> on the Pro screen. Use the same Apple ID or Google account you subscribed with. RevenueCat checks the purchase with Apple or Google and unlocks Pro.</p>
<h2>Promo codes</h2><p>App Store promo and offer codes are redeemed through Apple. If Pro does not unlock on its own afterward, tap Restore Purchases.</p>
<h2>Refunds</h2><p>App Store and Google Play purchases are refunded by Apple or Google under their policies. HuntPlan cannot issue refunds for store purchases.</p>
<h2>Website plans</h2><p>HuntPlan multi-state plans for the website are announced at launch. Their exact price, billing period, included states and renewal terms will be shown before purchase. See <a href="/pricing/">Pricing</a>.</p>
<p>Questions: ${mail}.</p>`)}`
  );

  // LEGAL ----------------------------------------------------------------------
  // Shared attorney-review marker (HTML comment — not visible on the page).
  const attorneyNote = (page) =>
    `<!-- INTERNAL — ATTORNEY REVIEW REQUIRED: the ${page} text below was drafted to match the system as built: the shipped OR HuntPlan app (local on-device storage, no accounts, Apple/Google billing + RevenueCat, unit videos streamed from Cloudflare R2, per the app's privacy.html of December 3, 2026) and the HuntPlan website (Cloudflare D1 accounts, hashed passwords, hp_session cookie, RevenueCat, transactional email, data reports, hard deletion). Have counsel review it, and re-check it whenever data collection changes (for example if the apps add accounts), before relying on it for store submission. -->`;
  const appsCovered = `<ul>${APPS_COVERED.map((a) => {
    if (!a.state) return `<li>${esc(a.name)} (${esc(SITE.url.replace(/^https:\/\//, ''))}) and its public pages</li>`;
    const st = STATES.find((x) => x.slug === a.state);
    const ident = (st && appOf(st) && appOf(st).identity) || {};
    return `<li><strong>${esc(a.name)}</strong> for ${esc(a.platforms.join(' and '))}${ident.androidPackage ? ` — app package ${esc(ident.androidPackage)}` : ''}${a.released ? '' : ' — built, not yet released in a store'}</li>`;
  }).join('')}</ul>`;

  add(
    'privacy/',
    'Privacy Policy',
    `HuntPlan Privacy Policy for ${appNames.join(', ')} and the HuntPlan website: what is collected, how it is used and your choices.`,
    `${attorneyNote('Privacy Policy')}
${pageHead('Legal', 'Privacy Policy', `Effective ${esc(SITE.policyEffectiveDate)} · Last updated ${esc(SITE.policyRevisedDate)} · Privacy contact: ${mail}`)}
${legalWrap(`
<p>This Privacy Policy explains how ${esc(SITE.legalEntity)} (“HuntPlan,” “we”) handles information when you use the HuntPlan mobile apps for Android and iOS, the HuntPlan website, and the related support and privacy pages. Developer/Publisher: ${esc(SITE.publisher)}.</p>
<h2 id="apps-covered">Apps covered by this policy</h2>
${appsCovered}
<h2 id="summary">1. Summary</h2>
<ul>
<li>The apps are hunting planning and draw-odds reference apps. They store your hunting preferences, selected hunts, point values and planning settings on your device. The apps have no HuntPlan account login, no server account database and no password system.</li>
<li>The apps use Apple App Store and Google Play purchase services and RevenueCat to manage subscriptions and purchase status.</li>
<li><strong>We do not sell personal information.</strong> HuntPlan is not an advertising or data-broker service. No targeted ads: the apps contain no third-party advertising SDKs.</li>
<li>The website offers an optional HuntPlan account, described in section 8. The apps do not need it. If you subscribe in an app, you can choose to link that app subscription to a website account so it also unlocks the website (<a href="#app-links">section 8</a>). Linking sends the website only the app’s anonymous RevenueCat ID, never your planning data.</li>
</ul>

<h2 id="app-data">2. Information you provide or save in the apps</h2>
<p>Depending on how you use the apps, they let you enter or save:</p>
<ul><li>Hunting preference points (states with points).</li><li>Hunters and party members you add, saved hunts, selected units, favorites and planning choices.</li><li>Species, weapon, residency, draw-planning and filter preferences.</li><li>Support communications you choose to send by email.</li></ul>
<p>The apps store this planning data in local storage on your device. It is not sent to a HuntPlan server.</p>

<h2 id="purchases">3. Subscriptions and purchases</h2>
<p>The apps offer paid subscription features (Pro). Purchases are processed through the Apple App Store or Google Play, and RevenueCat manages purchase status and subscription entitlements.</p>
<p>HuntPlan does not receive your full credit card or bank card number when purchases are processed by Apple or Google. HuntPlan, RevenueCat, Apple or Google may process purchase-related information such as the product purchased, subscription status, entitlement status, transaction or purchase identifiers, expiration date, app user ID or installation identifier, platform, and diagnostics needed to validate or restore purchases.</p>
<p>Subscription cancellation is handled through your Apple App Store account or Google Play account. Deleting local app data or submitting a data request does not automatically cancel an Apple or Google subscription.</p>

<h2 id="technical">4. Automatically processed technical information</h2>
<p>The apps, the app stores, RevenueCat and our hosting providers may process limited technical information needed to operate, secure, validate and support the apps, including:</p>
<ul>
<li>Device type, operating system, app version, platform, and installation/app identifiers.</li>
<li>Purchase and subscription entitlement records.</li>
<li>IP address, browser/device information, and standard server logs when you visit HuntPlan webpages hosted by Cloudflare.</li>
<li>IP address, device/app information, and standard server logs when an app loads unit and hunt-area videos, their thumbnails, or the video list from Cloudflare.</li>
<li>Technical diagnostics related to purchase validation, restore-purchase functionality, or support requests.</li>
</ul>
<p id="videos">The apps include narrated unit and hunt-area videos. The videos are not stored in the app; they are streamed over the internet from Cloudflare when you open a hunt that has a video and when you play one. These requests identify which video file is being loaded, as any video stream does. The apps do not send your saved hunts, preference points or other planning data with them, and HuntPlan does not keep a viewing history.</p>
<p>The apps do not include Firebase, Supabase, Sentry, Crashlytics, Google Analytics, third-party ad SDKs, location services, push notifications, or camera, microphone or photo-library access. If any of these are added later, this policy and the App Store and Google Play privacy answers will be updated before release.</p>

<h2 id="location">5. Location and mapping</h2>
<p>The apps do not ask for your device location and do not collect location in the background. They show hunting map links, unit information, land ownership information and public map resources, but they do not collect or store your precise device location. The website does not collect your device’s location either.</p>

<h2 id="use">6. How information is used</h2>
<ul><li>To provide hunting research, draw-odds, filtering and planning features.</li><li>To save app preferences and planning data on your device.</li><li>To process, validate, restore and manage subscriptions.</li><li>To provide customer support and review reported data errors.</li><li>For website accounts: to create and secure your account, keep you signed in, store your profiles, saved hunts and plans, and send account emails you ask for, such as password resets.</li><li>To maintain security, prevent abuse and comply with app-store requirements.</li><li>To operate the public privacy, terms and support webpages.</li></ul>
<p>We do not sell your personal information and do not use or share it for targeted advertising.</p>

<h2 id="providers">7. Third-party services</h2>
<ul>
<li><strong>Google Play Billing / Google Play</strong> — processes Android purchases and subscription management.</li>
<li><strong>Apple App Store / StoreKit</strong> — processes iOS purchases and subscription management.</li>
<li><strong>RevenueCat</strong> — manages subscription entitlements, purchase validation and restore-purchase status. For website accounts, your HuntPlan account ID is the RevenueCat customer ID. When you link an app subscription to a website account, the website asks RevenueCat for the subscription status of that app’s RevenueCat ID. RevenueCat never receives a password.</li>
<li><strong>Cloudflare Pages</strong> — hosts the HuntPlan website, including this Privacy Policy.</li>
<li><strong>Cloudflare R2</strong> — stores and delivers the unit and hunt-area videos and thumbnails shown in the apps.</li>
<li><strong>Cloudflare D1</strong> — the website’s database for website accounts, profiles, saved hunts, plans and data reports.</li>
<li><strong>A transactional email provider</strong> — delivers website password-reset and other account emails. It receives your email address and the message.</li>
<li><strong>U.S. Geological Survey (The National Map)</strong> — sends the background pictures for the website’s detailed unit map. Your browser asks for them only when you open that map, so the USGS receives your IP address and which part of the map you are looking at.</li>
<li><strong>State wildlife agency and map resources</strong> — external links open official public resources in your browser, under those sites’ own policies.</li>
</ul>
<p>These providers process information under their own privacy policies and terms.</p>

<h2 id="website-account">8. The HuntPlan website and website accounts</h2>
<ul>
<li><strong>Account information:</strong> if you create a website account, your email address and password. Passwords are never stored in readable form — we store only a salted, one-way hash — and we record when the account was created.</li>
<li><strong>Hunter profiles and plans:</strong> information you choose to enter on the website, such as profile names, residency, the points you report holding, saved hunts with notes, preferred units, who applies together as a party in each state, Five-Year Plans, and a 20-year party plan with the names, home states, years, hunts, prices, budget and results you put in it. You can enter other people you hunt with; enter only what they are happy for you to keep, and a nickname works just as well as a name. Points are what you tell us; HuntPlan does not connect to agency accounts.</li>
<li id="shared-plans"><strong>Party plan links:</strong> your 20-year party plan is private unless you make a link to share it. Anyone who has the link can see the plan as it is saved now, without signing in: its name, each person’s first name, and the hunts, points to buy and prices from this year on. The link does not show home states, your budget, your results or your email address. You can turn the link off or replace it at any time, and the old link then stops working. We keep only a one-way hash of the link’s secret part and when you made it.</li>
<li><strong>Subscription information:</strong> which plan and states your website account can use, from RevenueCat.</li>
<li id="app-links"><strong>Linked app subscriptions:</strong> if you choose to link an app subscription to your website account (the app opens the website’s <a href="/link/">Link your app</a> page and you sign in), we store, with your account: the app’s RevenueCat app user ID — an anonymous ID RevenueCat gave that app installation, not your name, email or Apple or Google account — the date you linked it, which state’s app it came from, the store it was bought through (Apple or Google, as RevenueCat reports it), when we last checked it with RevenueCat, and whether it had an active Pro subscription and which plan at that check. We use this only to unlock the same states on the website while that app subscription is active, and to re-check it when it renews, lapses or is restored on a new device. The ID travels in the part of the link after “#”, which browsers do not send to servers or logs, and the website never shows the full ID back to a browser. One app ID can be linked to only one website account; linking it from another account moves it there. Linking does not send your hunters, points, saved hunts or plans from the app, and it does not change or cancel the subscription, which stays with Apple or Google.</li>
<li id="promo-codes"><strong>Promo codes:</strong> if you use a HuntPlan promo code on the website, we store with your account which code you used, when you used it and when its access ends.</li>
<li><strong>Data reports:</strong> when you use <a href="/report-data/">Report incorrect data</a>, we store the state, hunt code, year, issue, your explanation, any source link and — only if you provide it — your email address.</li>
<li><strong>Cookies:</strong> when you sign in to the website we set one cookie, <code>hp_session</code>, that keeps you signed in. It is strictly necessary, HttpOnly and Secure, and is removed when you sign out or delete your account. The website uses no advertising cookies, analytics cookies or cross-site tracking, and no third-party analytics or crash-reporting tools.</li>
<li id="browser-storage"><strong>Kept in your browser:</strong> the website also remembers things on your own device, such as your points, saved and compared hunts, saved searches, color choice and the last few hunts you looked at. The list of hunts you looked at is never sent to us. Clear your browser’s site data to remove them.</li>
</ul>

<h2 id="retention">9. Data retention</h2>
<ul>
<li><strong>App planning data:</strong> remains on your device until you delete it, clear app storage, uninstall the app, or use the app’s reset or delete controls.</li>
<li><strong>Subscription and transaction records:</strong> retained by Apple, Google, RevenueCat and/or HuntPlan as needed for subscription validation, accounting, fraud prevention, support and legal compliance.</li>
<li><strong>Website account, profiles, saved hunts and plans:</strong> kept while your account is open and deleted when you delete it. You can delete a party plan by itself; its link stops working with it. Sessions and password-reset links expire automatically.</li>
<li><strong>Linked app subscriptions:</strong> kept while your account is open, including after the app subscription lapses (so a renewal unlocks the website again without linking again). Deleted when you unlink the app or delete your account. Unlinking or deleting does not delete the app’s RevenueCat record or your purchase, which Apple, Google and RevenueCat keep as described above.</li>
<li><strong>Promo codes you used:</strong> kept while your account is open. When you delete your account we keep only that the code was used and when, no longer connected to you, so its limit on uses still holds.</li>
<li><strong>Data reports:</strong> kept while they help us maintain accurate data. A report sent while you are signed in is linked to your account and is deleted with it.</li>
<li><strong>Support emails:</strong> retained as needed to respond to requests and keep support records.</li>
<li><strong>Website/server logs and backups:</strong> retained by our hosting provider under its operational and security practices; database recovery copies expire within 30 days.</li>
</ul>

<h2 id="choices">10. Your choices and deletion requests</h2>
<p>You can clear app data with your device’s app storage controls or by uninstalling the app. You can delete a website account in <a href="/account/">Account → Delete Account</a>, and unlink an app subscription at any time in <a href="/account/#apps">Account → Apps linked</a>. For help with data access or deletion, see <a href="/privacy-choices/">Privacy choices</a> and <a href="/delete-account/">Account &amp; data deletion</a>, or email ${mail}.</p>
<p>If you have an active subscription, cancel it separately through Google Play or Apple. HuntPlan cannot cancel store subscriptions from a privacy email request. Depending on where you live, you may have additional rights under local law; contact us to use them.</p>

<h2 id="security">11. Security</h2><p>HuntPlan uses commercially reasonable safeguards, including HTTPS/TLS for webpages and video streams, app-store purchase processing through Apple, Google and RevenueCat, hashed website passwords and HttpOnly, Secure session cookies. No method of transmission or storage is 100% secure.</p>
<h2 id="children">12. Children’s privacy</h2><p>HuntPlan is intended for hunting research and planning and is not directed to children. Website accounts are for users 13 and older. Youth hunters should use HuntPlan with a parent or guardian. Users should follow applicable laws and app-store age requirements.</p>
<h2 id="changes">13. Changes to this policy</h2><p>We update this policy when the apps, the website, subscriptions or legal requirements change, and revise the “Last updated” date above when material changes are made.</p>
<h2 id="contact">14. Contact</h2><p>Privacy questions, support requests and data requests: ${mail}.</p>`)}`
  );

  add(
    'privacy-choices/',
    'Privacy Choices',
    'Access, correct, export or delete your HuntPlan information, in the apps and on the website.',
    `${attorneyNote('Privacy Choices')}
${pageHead('Legal', 'Privacy choices', `Your choices for ${esc(appNames.join(', '))} and the HuntPlan website.`)}
${legalWrap(`
<h2 id="apps">In the apps</h2>
<ul>
<li><strong>Your data is on your device.</strong> Points, hunters, saved hunts and plans are kept in the app’s local storage, not on a HuntPlan server. There is no app account to delete.</li>
<li><strong>Delete it:</strong> use the app’s reset or delete controls, clear the app’s storage in your device settings, or uninstall the app.</li>
<li><strong>Purchases:</strong> Apple, Google and RevenueCat keep subscription records. To ask about the RevenueCat record for your purchases, email ${mail}.</li>
<li><strong>App subscription linked to the website:</strong> optional. If you linked one, unlink it any time in <a href="/account/#apps">Account → Apps linked</a>; the website then deletes the app’s RevenueCat ID and link details. See <a href="/privacy/#app-links">Privacy Policy, section 8</a>.</li>
<li><strong>Location, camera, microphone, photos, notifications:</strong> the apps do not ask for them.</li>
</ul>
<h2 id="delete-account">Account and data deletion</h2>
<p>Website account: <a href="/account/">Account → Delete Account</a>, or email ${mail} from your account address with the subject “Delete my account.” App data: delete it on your device as above, or email us for help. Full details: <a href="/delete-account/">Account &amp; data deletion</a>.</p>
<p><strong>Deleting data does not cancel an Apple or Google subscription.</strong> Cancel it in your App Store or Google Play account.</p>
<h2 id="website">On the website</h2>
<ul>
<li><strong>Access or export your data:</strong> email ${mail} from your account email and we’ll send a copy of your account, profiles, saved hunts and plans within 30 days.</li>
<li><strong>Correct your data:</strong> edit your hunter profiles, saved hunts and plans in <a href="/account/">Account</a>, or email us.</li>
<li><strong>Data reports:</strong> to remove an email address you included in a data report, email us.</li>
<li><strong>Email:</strong> HuntPlan sends only account emails you request, such as password resets. No marketing email.</li>
<li><strong>Cookies:</strong> only the strictly necessary sign-in cookie, so there are no tracking cookies to opt out of. Signing out removes it.</li>
<li><strong>Hunts you looked at:</strong> the last few are kept only in this browser. Open the search box in the header and press “Clear recent hunts” to remove them.</li>
</ul>
<h2 id="selling">Selling and advertising</h2>
<p>We don’t sell personal information or share it for targeted advertising, in the apps or on the website, so there’s nothing to opt out of.</p>
<p>See the full <a href="/privacy/">Privacy Policy</a>.</p>`)}`
  );

  add(
    'delete-account/',
    'Account & Data Deletion',
    'How to delete your HuntPlan app data and your HuntPlan website account.',
    `${attorneyNote('Account Deletion')}
${pageHead('Account deletion', 'Delete your HuntPlan data', `How to delete your data from ${esc(appNames.join(', '))} and your HuntPlan website account.`)}
${legalWrap(`
<h2 id="apps">${esc(appNames.join(' and '))}</h2>
<p>The apps have no HuntPlan account. Everything you enter — points, hunters, saved hunts, plans and preferences — is stored on your device only. To delete it:</p>
<ol><li>Use the app’s reset or delete controls, or</li><li>clear the app’s storage in your device settings, or</li><li>uninstall the app.</li></ol>
<p>Purchase records are held by Apple or Google and by RevenueCat. To ask us to delete the RevenueCat record for your purchases, email ${mail} with the date of purchase and the store you used. You don’t need the app installed.</p>
<h2 id="website">Website account — on the website</h2>
<ol><li><a href="/account/">Sign in</a> to HuntPlan.</li><li>Go to <strong>Account → Delete Account</strong>.</li><li>Type <strong>DELETE</strong> to confirm. Your account is deleted right away and you are signed out.</li></ol>
<h2 id="email">Website account — by email</h2>
<p>Email ${mail} from the address on your account with the subject “Delete my account.” We’ll confirm and complete the deletion within 30 days.</p>
<h2>What gets deleted from a website account</h2>
<ul><li>Your account, email address and password hash</li><li>Your hunter profiles, saved hunts and notes, preferred units, parties, Five-Year Plans, and your 20-year party plan with its link</li><li>Your sign-in sessions and any password-reset links</li><li>Your stored subscription status, and we ask RevenueCat to delete your subscriber record</li><li>Any app subscriptions you linked to the account (the app’s RevenueCat ID and link details). The app keeps its own purchase: its RevenueCat record is not deleted, and you can link it to another account later.</li></ul>
<p>Deletion is permanent — accounts are deleted, not deactivated, and can’t be restored.</p>
<h2>What may be kept, and why</h2>
<ul>
<li><strong>Purchase records:</strong> Apple, Google and RevenueCat keep transaction records under their policies. Records needed for tax and accounting may be kept as long as the law requires, then deleted.</li>
<li><strong>Promo codes:</strong> that a code was used and when, no longer connected to you.</li>
<li><strong>Recovery copies:</strong> our hosting provider’s database recovery copies expire within 30 days.</li>
<li><strong>Data reports:</strong> reports of incorrect hunt data are kept to maintain accurate data. Reports you sent while signed in, or with your account’s email address, are deleted with the account. Email us to remove an email address you included in one.</li>
<li><strong>Support emails</strong> you sent us; ask and we’ll delete them too.</li>
</ul>
<h2>Subscriptions are separate</h2>
<p><strong>Deleting your data or account does not cancel an App Store or Google Play subscription.</strong> Cancel it first in the store — see <a href="/billing-help/">Billing help</a>.</p>`)}`
  );

  add(
    'terms/',
    'Terms of Use',
    `HuntPlan Terms of Use for ${appNames.join(', ')} and the HuntPlan website.`,
    `${attorneyNote('Terms of Use')}
${pageHead('Legal', 'Terms of Use', `Effective ${esc(SITE.policyEffectiveDate)} · Last revised ${esc(SITE.policyRevisedDate)}`)}
${legalWrap(`
<p>These terms govern your use of the HuntPlan apps (${esc(appNames.join(', '))}) and the HuntPlan website, operated by ${esc(SITE.legalEntity)} (developer/publisher: ${esc(SITE.publisher)}). By using HuntPlan you agree to them.${eula ? ` If you use an app from the Apple App Store, Apple’s <a href="${esc(eula)}" rel="noopener">Licensed Application End User License Agreement</a> also applies.` : ''}</p>
<h2>1. Planning information, not regulations</h2>
<p>HuntPlan provides planning information and analysis based on information published by state wildlife agencies. Hunting regulations, seasons, hunt codes, quotas and draw rules change and can contain errors. <strong>Official agency regulations always control.</strong> You are responsible for confirming current, legal requirements with the applicable agency before applying or hunting.</p>
<h2>2. Not a government service</h2><p>${esc(DISCLAIMER)}</p>
<h2>3. No guarantee of draw results</h2><p>Draw odds come from the agencies’ past draw results and do not guarantee you will draw any tag or license. Anything labeled as a projection (such as Oregon 2027 odds) is HuntPlan’s projection from those results, not a published number, and any percent marked “worked out” is HuntPlan’s arithmetic on the agency’s counts.</p>
<h2>4. Your data and accounts</h2><p>The apps store your planning data on your device; you are responsible for your device and its backups. If you create a website account, keep your login secure and your information accurate; you are responsible for activity under your account.</p>
<h2>5. Subscriptions</h2><p>Pro is an auto-renewing subscription. ${esc(releasedNames.join(', ') || 'OR HuntPlan')} Pro is $1.99 a month or $12.99 a year (US prices; the app shows your storefront’s price before you confirm). You are charged at purchase confirmation and at renewal, and the subscription renews automatically unless canceled in your Apple account or Google Play account. Manage or cancel it in your App Store or Google Play account settings. Purchases through Apple or Google are also governed by their terms, and refunds for those purchases are handled by them. The free plan includes the Hunt Finder cards, the Guide and three full hunt pages every 12 hours.</p>
<h2>6. Acceptable use</h2><p>Don’t scrape, resell or redistribute HuntPlan data or analysis; don’t share paid access; don’t interfere with the service or attempt to access paid features without a subscription.</p>
<h2>7. Intellectual property</h2><p>HuntPlan’s software, design, videos, analysis and compilations are owned by ${esc(SITE.legalEntity)}. Underlying government records remain public information.</p>
<h2>8. Limitation of liability</h2><p>HuntPlan is provided “as is.” To the extent permitted by law, ${esc(SITE.legalEntity)} is not liable for indirect or consequential losses, including missed application deadlines, unsuccessful draws, citations or travel costs, arising from use of the service.</p>
<h2>9. Changes and termination</h2><p>We may update these terms and will post the revised date above. You may stop using HuntPlan at any time and delete your data as described in <a href="/delete-account/">Account &amp; data deletion</a>.</p>
<h2>10. Governing law</h2><p>These terms are governed by the laws of the State of ${esc(SITE.governingState)}, USA.</p>
<h2>Contact</h2><p>${mail}</p>`)}`
  );

  // Hunt / unit / video pages (src/hunt-pages.mjs) and the state guides (src/guide-pages.mjs).
  // A path is written once: pages added here first win over a later duplicate.
  const seen = new Set(P.map((p) => p.path));
  const addAll = (list) => {
    for (const p of Array.isArray(list) ? list : []) {
      if (!p || typeof p.path !== 'string' || seen.has(p.path)) continue;
      seen.add(p.path);
      P.push(p);
    }
  };
  addAll(extra);
  if (typeof HP.huntPages === 'function') addAll(HP.huntPages());
  addAll(guidePages());
  for (const [spec, mod] of SECTIONS) {
    if (typeof mod.pages !== 'function') throw new Error(`${spec} must export pages()`);
    const t = PROFILE && performance.now();
    const list = mod.pages();
    if (PROFILE) console.log(`[profile] ${spec}: ${Array.isArray(list) ? list.length : 0} pages in ${Math.round(performance.now() - t)} ms, rss ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
    addAll(list);
  }
  // Pages whose body links only to routes that exist (the homepage): built now that every path is known.
  const paths = new Set(P.map((p) => p.path));
  for (const p of P) if (typeof p.body === 'function') p.body = p.body(paths);
  return P;
}
