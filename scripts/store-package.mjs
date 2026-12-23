#!/usr/bin/env node
// Store submission package generator (spec §55, §95).
//
//   node scripts/store-package.mjs            → writes store/<state>/ for every live state
//   node scripts/store-package.mjs --check    → only prints warnings, writes nothing
//
// Inputs: src/states.mjs (state registry), site.config.mjs (SITE.url etc.),
// src/layout.mjs (DISCLAIMER, spec §53 text), and data/sources/<state>.json if present.
// Set SITE_URL before running if the custom domain is live, e.g.
//   SITE_URL=https://huntplan.app node scripts/store-package.mjs
//
// Character limits below are the commonly documented store limits. They are NOT
// verified from this environment — verify in Play Console / App Store Connect
// before submission (policies change).

import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE_STATES } from '../src/states.mjs';
import { SITE } from '../site.config.mjs';
import { DISCLAIMER } from '../src/layout.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK_ONLY = process.argv.includes('--check');

const LIMITS = { playTitle: 30, playShort: 80, playFull: 4000, appStoreDescription: 4000, appStoreSubtitle: 30 };

const entitlementId = (slug) => `state_${slug.replace(/-/g, '_')}`;

function urlsFor(state) {
  const u = SITE.url.replace(/\/+$/, '');
  return {
    site: `${u}/`,
    appLanding: `${u}/apps/${state.slug}/`,
    statePage: `${u}/${state.slug}/`,
    sources: `${u}/sources/${state.slug}/`,
    privacy: `${u}/privacy/`,
    privacyChoices: `${u}/privacy-choices/`,
    terms: `${u}/terms/`,
    support: `${u}/support/`,
    deleteAccount: `${u}/delete-account/`,
    disclaimer: `${u}/disclaimer/`,
    pricing: `${u}/pricing/`,
    billingHelp: `${u}/billing-help/`,
    reportData: `${u}/report-data/`,
    marketing: `${u}/apps/${state.slug}/`,
  };
}

function loadSources(state) {
  const file = join(ROOT, 'data', 'sources', `${state.slug}.json`);
  if (!existsSync(file)) return [];
  try {
    const list = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list.filter((s) => s && s.url) : [];
  } catch (e) {
    console.warn(`! ${state.slug}: could not parse ${file}: ${e.message}`);
    return [];
  }
}

function sourceBlock(state, sources, urls) {
  const lines = [`OFFICIAL SOURCES`, `HuntPlan's ${state.name} information is derived from public information published by the ${state.agency} (${state.agencyShort}):`, `• ${state.agency}: ${state.agencyUrl}`];
  // Skip duplicates (e.g. registry placeholders that still point at the agency homepage).
  const seen = new Set([state.agencyUrl.replace(/\/+$/, '')]);
  for (const s of sources) {
    const key = s.url.replace(/\/+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`• ${s.title}${s.year ? ` (${s.year})` : ''}: ${s.url}`);
  }
  lines.push(`Full source list with data years: ${urls.sources}`);
  return lines.join('\n');
}

function features(state) {
  const pointsLine = state.hasPoints
    ? `• Preference-point planning: see the points it has historically taken to draw, decide when to burn points and when to keep building.`
    : `• Built for a ${state.pointSystem.toLowerCase()} draw: odds-to-quality comparisons for every hunt code, with no fake point math.`;
  return [
    `• Search by official hunt code, species, weapon, unit and residency.`,
    pointsLine,
    `• Draw history by residency where verified data is available — never estimated or invented.`,
    `• Strategy recommendations that label hunts realistic, stretch or long shot.`,
    `• Save hunts, compare them side by side, and build a Five-Year Plan.`,
    `• Every hunt links back to its official source and data year.`,
  ].join('\n');
}

function dataYearLine(state) {
  return state.dataYear
    ? `DATA YEAR: ${state.dataYear}. Always confirm current regulations with ${state.agencyShort} before applying.`
    : `DATA YEAR: Data Coming Soon — verified ${state.name} hunt data has not been loaded yet. Do not submit until it is (see store/${state.slug}/README.md).`;
}

function subscriptionBlock(urls, store) {
  const manage =
    store === 'play'
      ? 'Manage or cancel any time in Google Play → Payments & subscriptions.'
      : 'Manage or cancel any time in Settings → [your name] → Subscriptions.';
  return [
    `SUBSCRIPTIONS`,
    `Free: state overviews, official sources and planning education. Paid plans unlock full hunt data, draw history, strategy, saved hunts, comparison and the Five-Year Planner for the state(s) in your plan. Prices are shown in the app before you buy. Subscriptions renew automatically unless cancelled at least 24 hours before the end of the current period. ${manage}`,
    `One HuntPlan account works on the web, iPhone and Android.`,
    `[ATTORNEY/STORE REVIEW: confirm renewal wording against current store rules before submission.]`,
  ].join('\n');
}

function linksBlock(urls) {
  return [
    `Privacy Policy: ${urls.privacy}`,
    `Terms of Use: ${urls.terms}`,
    `Support: ${urls.support}`,
    `Delete your account: ${urls.deleteAccount}`,
  ].join('\n');
}

function playDescription(state, urls, sources) {
  return [
    `HuntPlan ${state.name} — ${SITE.tagline}`,
    ``,
    state.summary,
    ``,
    `IMPORTANT: ${DISCLAIMER}`,
    ``,
    sourceBlock(state, sources, urls),
    ``,
    `WHAT YOU GET`,
    features(state),
    ``,
    `SPECIES: ${(state.species || []).join(', ')}`,
    dataYearLine(state),
    ``,
    subscriptionBlock(urls, 'play'),
    ``,
    linksBlock(urls),
    ``,
  ].join('\n');
}

function appStoreDescription(state, urls, sources) {
  return [
    state.summary,
    ``,
    `WHAT YOU GET`,
    features(state),
    ``,
    `SPECIES: ${(state.species || []).join(', ')}`,
    dataYearLine(state),
    ``,
    sourceBlock(state, sources, urls),
    ``,
    DISCLAIMER,
    ``,
    subscriptionBlock(urls, 'apple'),
    ``,
    linksBlock(urls),
    ``,
  ].join('\n');
}

function readme(state, urls, meta) {
  const blank = '☐';
  return `# Store package — HuntPlan ${state.name}

Generated by \`node scripts/store-package.mjs\` on ${meta.generatedAt}. Do not hand-edit the .txt/.json files — change
\`src/states.mjs\`, \`site.config.mjs\` or \`data/sources/${state.slug}.json\` and re-run the script.

**No one can guarantee store approval.** This package removes known problems; it is not an approval.

## Files

| File | Paste into |
|---|---|
| \`play-title.txt\` / \`play-short-description.txt\` / \`play-description.txt\` | Play Console → Grow → Store presence → Main store listing |
| \`app-store-description.txt\` / \`app-store-subtitle.txt\` | App Store Connect → App → version → Description / Subtitle |
| \`urls.json\` | Every URL field in both consoles (privacy, support, account deletion, marketing) |

Lengths: Play title ${meta.lengths.playTitle}/${LIMITS.playTitle}, short ${meta.lengths.playShort}/${LIMITS.playShort}, full ${meta.lengths.playFull}/${LIMITS.playFull}; App Store description ${meta.lengths.appStore}/${LIMITS.appStoreDescription}.
(Limits are commonly documented values — verify in Play Console / App Store Connect before submission (policies change).)

## Identifiers (fill in from the real app build — audit the app build before submitting)

| Item | Value |
|---|---|
| Android package ID | TO FILL (from the app's build.gradle) |
| iOS bundle ID | TO FILL (from Xcode) |
| Version / build / version code | TO FILL |
| RevenueCat entitlement | \`${entitlementId(state.slug)}\` (and \`all_states\`) |
| RevenueCat offering | TO FILL (see docs/REVENUECAT.md) |
| Store product IDs | TO FILL |
| Data year | ${state.dataYear ?? 'Data Coming Soon (not ready to submit)'} |
| Target SDK (Android) | TO FILL — check current Play requirement |

## URLs

${Object.entries(urls).map(([k, v]) => `- ${k}: ${v}`).join('\n')}

## Pre-submission checklist (full list: docs/compliance/RELEASE-READINESS.md)

- ${blank} Verified ${state.name} data loaded (\`dataYear\` set in src/states.mjs) — currently: ${state.dataYear ? 'yes' : '**NO**'}
- ${blank} Every URL above opens logged out, in a private window, with HTTPS and no redirect to login/home
- ${blank} Store description contains the official-source block and the non-affiliation disclaimer (generated — confirm after pasting)
- ${blank} Government-information declaration answered in Play Console (verify current form)
- ${blank} Data Safety / App Privacy answers match docs/compliance/*.md **and the actual app build**
- ${blank} Reviewer account works (docs/compliance/REVIEWER-ACCESS.md)
- ${blank} In-app account deletion path + ${urls.deleteAccount}
- ${blank} In-app access to sources, data year and disclaimer (spec §56)
- ${blank} Screenshots: phone (and tablet if the app supports tablets), feature graphic (Play), app icon — no placeholder content
- ${blank} Store policy assumptions re-verified (docs/compliance/POLICY-VERIFICATION.md) and date recorded
`;
}

const out = [];
for (const state of LIVE_STATES) {
  const urls = urlsFor(state);
  const sources = loadSources(state);
  const play = playDescription(state, urls, sources);
  const apple = appStoreDescription(state, urls, sources);
  const playTitle = `HuntPlan ${state.name}`;
  const playShort = `${state.name} draw planning: hunt codes, odds history & strategy. Not a gov app.`;
  const subtitle = `${state.name} hunt draw planner`;
  const lengths = { playTitle: playTitle.length, playShort: playShort.length, playFull: play.length, appStore: apple.length };

  const warn = [];
  if (lengths.playTitle > LIMITS.playTitle) warn.push(`Play title ${lengths.playTitle} chars > ${LIMITS.playTitle}`);
  if (lengths.playShort > LIMITS.playShort) warn.push(`Play short description ${lengths.playShort} chars > ${LIMITS.playShort}`);
  if (lengths.playFull > LIMITS.playFull) warn.push(`Play description ${lengths.playFull} chars > ${LIMITS.playFull}`);
  if (lengths.appStore > LIMITS.appStoreDescription) warn.push(`App Store description ${lengths.appStore} chars > ${LIMITS.appStoreDescription}`);
  if (subtitle.length > LIMITS.appStoreSubtitle) warn.push(`App Store subtitle ${subtitle.length} chars > ${LIMITS.appStoreSubtitle}`);
  if (!state.dataYear) warn.push('no verified data year — NOT ready for submission');
  if (!sources.some((x) => x.url.replace(/\/+$/, '') !== state.agencyUrl.replace(/\/+$/, '')))
    warn.push(`data/sources/${state.slug}.json has no specific document URLs yet — only the agency homepage is listed`);
  if (/\.pages\.dev/.test(SITE.url)) warn.push(`SITE_URL is ${SITE.url} — set SITE_URL to the custom domain before final submission if one is used`);

  const meta = { generatedAt: new Date().toISOString().slice(0, 10), lengths };
  if (!CHECK_ONLY) {
    const dir = join(ROOT, 'store', state.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'play-title.txt'), playTitle + '\n');
    writeFileSync(join(dir, 'play-short-description.txt'), playShort + '\n');
    writeFileSync(join(dir, 'play-description.txt'), play);
    writeFileSync(join(dir, 'app-store-subtitle.txt'), subtitle + '\n');
    writeFileSync(join(dir, 'app-store-description.txt'), apple);
    writeFileSync(
      join(dir, 'urls.json'),
      JSON.stringify(
        {
          state: state.slug,
          name: state.name,
          dataYear: state.dataYear ?? null,
          agency: { name: state.agency, short: state.agencyShort, url: state.agencyUrl },
          sources: sources.map((s) => ({ id: s.id, title: s.title, url: s.url, year: s.year ?? null })),
          entitlements: [entitlementId(state.slug), 'all_states'],
          urls,
          generatedAt: meta.generatedAt,
        },
        null,
        2
      ) + '\n'
    );
    writeFileSync(join(dir, 'README.md'), readme(state, urls, meta));
  }
  out.push({ state: state.slug, warn });
}

for (const { state, warn } of out) {
  console.log(`${CHECK_ONLY ? 'checked' : 'wrote store/' + state + '/'}${warn.length ? '' : ' ✓'}`);
  for (const w of warn) console.log(`  ! ${w}`);
}
