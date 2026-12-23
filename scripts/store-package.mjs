#!/usr/bin/env node
// Store submission package generator (spec §55, §62, §69, §95, §96).
//
//   node scripts/store-package.mjs            → writes store/<state>/ for every live state
//   node scripts/store-package.mjs --check    → only prints warnings, writes nothing
//
// Inputs (all real, nothing typed in here is a number shown to customers):
//   src/states.mjs                         state registry (agency names, live states)
//   site.config.mjs                        SITE.url (set SITE_URL for a custom domain)
//   src/layout.mjs                         DISCLAIMER (spec §53 text)
//   data/app/manifest.json                 what the app sync copied: data years, hunt and video counts
//   data/app/<state>/identity.json         the app's own name, bundle/package IDs, versions, RevenueCat IDs, URLs
//   data/app/<state>/species.json          the app's species list
//   data/app/<state>/sources.json          the app's official agency links and source registry
//   docs/compliance/app-audit.json         the store-compliance audit of the app source (SDKs, permissions, …)
//
// A state with no app (identity.json missing) gets a README only: there is no listing to write.
//
// Character limits below are the commonly documented store limits. They are NOT verified from this
// environment — verify in Play Console / App Store Connect before submission (policies change).

import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE_STATES } from '../src/states.mjs';
import { SITE } from '../site.config.mjs';
import { DISCLAIMER } from '../src/layout.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK_ONLY = process.argv.includes('--check');

export const LIMITS = {
  playTitle: 30,
  playShort: 80,
  playFull: 4000,
  appStoreName: 30,
  appStoreSubtitle: 30,
  appStoreDescription: 4000,
  appStoreKeywords: 100,
  appStorePromo: 170,
};

// Hosts run by each state's wildlife agency (or its licensing system, as linked from the agency's own pages).
// Only links on these hosts are listed as OFFICIAL SOURCES. Anything else the app links to is reported in the
// README for Joe to check, never presented as an agency source.
export const AGENCY_HOSTS = {
  oregon: ['myodfw.com', 'dfw.state.or.us', 'odfw.huntfishoregon.com'],
  idaho: ['idfg.idaho.gov', 'gooutdoorsidaho.com'],
  'new-mexico': ['wildlife.dgf.nm.gov'],
};

// Labels for the app's OFFICIAL_LINKS keys (states/<code>/src/pack/*.js → data/app/<state>/sources.json).
// Order matters: when two keys share a URL, the first label wins.
const LINK_LABELS = [
  ['regs', 'Big game hunting regulations'],
  ['howDrawWorks', 'How the controlled hunt draw works'],
  ['applyHub', 'Controlled hunt applications'],
  ['nonresident', 'Nonresident tag quotas'],
  ['mooseSheepGoat', 'Moose, bighorn sheep and mountain goat rules'],
  ['superHunt', 'Super Hunt drawing'],
  ['points', 'Preference points: how to check and earn them'],
  ['weaponsOdfw', 'Legal hunting methods and weapon restrictions'],
  ['weapons', 'Legal hunting weapons'],
  ['licensing', 'Licenses and hunt applications (agency licensing site)'],
];

const readJson = (rel) => {
  const file = join(ROOT, rel);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    console.warn(`! could not parse ${rel}: ${e.message}`);
    return null;
  }
};

const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
};
export const isAgencyUrl = (slug, url) => {
  const h = hostOf(url);
  return (AGENCY_HOSTS[slug] || []).some((d) => h === d || h.endsWith(`.${d}`));
};
const norm = (u) => String(u || '').replace(/#.*$/, '').replace(/\/+$/, '');

function urlsFor(state, identity) {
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
    // The addresses the app itself opens (identity.js HUNT_PLAN_URLS). The website answers each with a
    // 301 to its page (public/_redirects); scripts/qa.mjs checks they end on a 200.
    inApp: identity?.urls
      ? { privacy: identity.urls.privacy, terms: identity.urls.terms, support: identity.urls.support, marketing: identity.urls.marketing, appleEula: identity.urls.appleEula }
      : null,
  };
}

/** Official agency links for the listing: the app's OFFICIAL_LINKS + source registry, agency hosts only. */
export function officialSources(state, appSources, fallbackSources = []) {
  const out = [];
  const seen = new Set();
  const home = norm(state.agencyUrl);
  const add = (title, url, year) => {
    if (!url || !isAgencyUrl(state.slug, url)) return;
    const key = norm(url);
    if (key === home) return; // the agency homepage is always listed first by sourceBlock
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ title, url, year: year ?? null });
  };
  const links = appSources?.officialLinks || {};
  for (const [key, label] of LINK_LABELS) if (links[key]) add(label, links[key]);
  for (const r of appSources?.registry || []) add(r.title, r.url, r.year);
  for (const r of fallbackSources) add(r.title, r.url, r.year);
  return out;
}

/** Links the app opens that are NOT on an agency host (reported in the README, never called "official"). */
function nonAgencyLinks(state, appSources) {
  const out = [];
  for (const [key, url] of Object.entries(appSources?.officialLinks || {})) {
    if (url && !isAgencyUrl(state.slug, url)) out.push({ key, url });
  }
  return out;
}

function sourceBlock(state, sources, urls) {
  const lines = [
    `OFFICIAL SOURCES`,
    `The hunt information in this app comes from public information published by the ${state.agency} (${state.agencyShort}). Check every detail with ${state.agencyShort} before you apply or hunt:`,
    `• ${state.agency}: ${state.agencyUrl}`,
  ];
  const home = norm(state.agencyUrl);
  for (const s of sources) {
    if (norm(s.url) === home) continue;
    lines.push(`• ${s.title}: ${s.url}`);
  }
  lines.push(`Every source with its data year: ${urls.sources}`);
  return lines.join('\n');
}

// What the app really does (app-ms app/App.js paywall list :4081, tabs :2826, free limit :146; see
// docs/compliance/app-audit.json). Kept state-aware so no listing promises something its app does not have.
function features(state, ctx) {
  const { hasPoints, hasProjection, videoCount, unitWord } = ctx;
  const f = [
    `• Find Hunts: search ${state.name} hunts by official hunt code, unit, species, weapon and season.`,
    hasPoints
      ? `• Draw odds by preference points for residents and nonresidents, each from ${state.agencyShort}'s own published tables.`
      : `• Draw odds from ${state.agencyShort}'s own published results, resident and nonresident kept separate. ${state.name} has no preference points, and the app never invents point math.`,
  ];
  if (hasProjection) f.push(`• Projected next-year odds, clearly labeled as projections worked out from ${state.agencyShort}'s draw reports — not published numbers.`);
  f.push(
    `• Hunt pages with seasons, tag numbers, harvest statistics, public land and access notes where ${state.agencyShort} publishes them. Missing numbers say "not available" — never estimated.`,
    `• Hunt map of ${state.name} ${unitWord} drawn from ${state.agencyShort} map data.`,
    hasPoints
      ? `• My Plan and Draw App: a multi-year plan for when to spend points and when to keep building, for every hunter in your family.`
      : `• My Plan and Draw App: a multi-year application plan for every hunter in your family.`,
    `• Save hunts, mark target hunts and compare overlapping hunt pressure.`
  );
  if (videoCount > 0) f.push(`• Narrated unit videos for the ${unitWord} that have them (streamed when you open them).`);
  f.push(`• Links to ${state.agencyShort}'s own regulations, licensing and application pages from inside the app.`);
  return f.join('\n');
}

function freeProBlock(store) {
  const manage =
    store === 'play'
      ? 'Manage or cancel any time in Google Play → Payments & subscriptions → Subscriptions.'
      : 'Manage or cancel any time in Settings → your name → Subscriptions.';
  return [
    `FREE AND PRO`,
    `Free: browse and filter every hunt, see resident and nonresident odds, and read three full hunt descriptions every 12 hours.`,
    `Pro (monthly or yearly subscription): unlimited hunt descriptions, the full multi-year Draw App and strategy plans, saved and target hunts, overlapping-hunt pressure, and public land, access, wilderness and travel-management notes. No ads.`,
    `Prices are shown in the app before you buy. Subscriptions renew automatically unless canceled; you are charged at purchase confirmation and at renewal. ${manage}`,
    `[ATTORNEY/STORE REVIEW: confirm renewal wording against current store rules before submission.]`,
  ].join('\n');
}

function linksBlock(urls) {
  return [`Privacy Policy: ${urls.privacy}`, `Terms of Use: ${urls.terms}`, `Support: ${urls.support}`].join('\n');
}

function dataYearLine(state, ctx) {
  return ctx.dataYear
    ? `DATA YEAR: ${ctx.dataYear} (hunt data version ${ctx.dataVersion}). Seasons and rules change — always confirm with ${state.agencyShort} before applying or hunting.`
    : `DATA YEAR: Data Coming Soon — verified ${state.name} hunt data has not been loaded. Do not submit.`;
}

function playDescription(state, ctx, urls, sources) {
  return [
    `${ctx.appName} is an independent ${state.name} big game draw-odds and hunt-planning app.`,
    ``,
    `IMPORTANT: ${DISCLAIMER}`,
    ``,
    sourceBlock(state, sources, urls),
    ``,
    `WHAT YOU GET`,
    features(state, ctx),
    ``,
    `SPECIES: ${ctx.species.join(', ')}`,
    dataYearLine(state, ctx),
    ``,
    freeProBlock('play'),
    ``,
    `Your hunters, ${ctx.hasPoints ? 'points, ' : ''}saved hunts and plans stay on your phone. ${ctx.appName} has no account to create.`,
    ``,
    linksBlock(urls),
    ``,
  ].join('\n');
}

function appStoreDescription(state, ctx, urls, sources) {
  return [
    `${ctx.appName} is an independent ${state.name} big game draw-odds and hunt-planning app.`,
    ``,
    `WHAT YOU GET`,
    features(state, ctx),
    ``,
    `SPECIES: ${ctx.species.join(', ')}`,
    dataYearLine(state, ctx),
    ``,
    sourceBlock(state, sources, urls),
    ``,
    DISCLAIMER,
    ``,
    freeProBlock('apple'),
    ``,
    `Your hunters, ${ctx.hasPoints ? 'points, ' : ''}saved hunts and plans stay on your iPhone. ${ctx.appName} has no account to create.`,
    ``,
    linksBlock(urls),
    `Apple Standard EULA: ${urls.inApp?.appleEula || 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/'}`,
    ``,
  ].join('\n');
}

function keywords(state, ctx) {
  const words = [state.name.toLowerCase(), 'hunting', 'draw odds', 'controlled hunt', 'hunt planner', state.agencyShort.toLowerCase()];
  for (const s of ctx.species) words.push(s.toLowerCase());
  const out = [];
  for (const w of words) {
    if (out.includes(w)) continue;
    if ([...out, w].join(',').length > LIMITS.appStoreKeywords) break;
    out.push(w);
  }
  return out.join(',');
}

function reviewNotes(state, ctx, urls, store) {
  const on = store === 'apple' ? ctx.purchasesOnIos : ctx.purchasesOnAndroid;
  const pro = on
    ? store === 'apple'
      ? `Pro is an auto-renewing subscription (${ctx.productIds.join(', ')}). To see Pro, buy it with a sandbox account: More tab → Get ${ctx.appName} Pro → Continue with Monthly Pro. "Already subscribed? Restore Purchases" is on the same screen.`
      : `Pro is an auto-renewing Google Play subscription (${ctx.productIds.join(', ')}). License testers can buy it without being charged: More tab → Get ${ctx.appName} Pro → Continue with Monthly Pro. "Already subscribed? Restore Purchases" is on the same screen.`
    : `[NOT READY: in-app purchases are switched off in this build because the RevenueCat ${store === 'apple' ? 'iOS' : 'Android'} SDK key is empty. Do not submit until it is set and a test purchase has worked.]`;
  return [
    `${ctx.appName} — notes for ${store === 'apple' ? 'App Review (App Store Connect → App Review Information → Notes)' : 'Play Console → App content → App access'}`,
    ``,
    `No sign-in: ${ctx.appName} has no accounts, so no demo account is needed. All planning data is stored on the device.`,
    `Free features work without buying anything. ${pro}`,
    `There is no reviewer code, promo code or hidden unlock in this build.`,
    `${ctx.appName} is an independent planning app. It is not affiliated with the ${state.agency} or any government agency, and the app says so in the footer of Home, Find Hunts, Guide and More ("Not affiliated with ${state.agencyShort}"). Official agency links: More → Official ${state.name} regulations, and the Guide topics. Source list with data years: ${urls.sources}`,
    `Data year: ${ctx.dataYear ?? 'not loaded'} (data version ${ctx.dataVersion}).`,
    `Privacy Policy: ${urls.privacy} · Support: ${urls.support}`,
    ``,
    `[Joe: re-read the menu names above on the build you submit; change them here (scripts/store-package.mjs reviewNotes) if a screen moved. See docs/compliance/REVIEWER-ACCESS.md.]`,
    ``,
  ].join('\n');
}

function noticesCheck(state, ctx, audit) {
  const s = audit?.shared || {};
  const app = audit?.apps?.[state.slug] || {};
  const map = app.mapAttribution?.value || 'TO-VERIFY';
  const mentionsAgencyMap = /ODFW/.test(s.notices?.value || '');
  const mapNoticeOk = state.slug === 'oregon' ? mentionsAgencyMap : false;
  const row = (ok, item, evidence) => `| ${ok === true ? 'pass' : ok === false ? '**fail**' : 'needs Joe'} | ${item} | ${evidence} |`;
  return `# Third-party notices check — ${ctx.appName}

Generated by \`node scripts/store-package.mjs\` from \`docs/compliance/app-audit.json\` (audit of ${audit?.repo || 'the app repo'}
@ \`${(audit?.commit || '').slice(0, 7)}\`, ${audit?.auditedOn || '?'}). Re-run after the app changes.

| Status | Item | Evidence |
|---|---|---|
${row(true, 'Tabler Icons (MIT) credited', 'app-ms app/THIRD_PARTY_NOTICES.md:3; in-app line app/App.js:5872')}
${row(true, 'game-icons.net (CC BY 3.0, Lorc, Delapouite and contributors) credited in the app — CC BY needs visible attribution', 'app/THIRD_PARTY_NOTICES.md:4; app/App.js:5872')}
${row(mapNoticeOk, `Map boundary data credited: ${map}`, state.slug === 'oregon' ? 'app/THIRD_PARTY_NOTICES.md:7-11 (ODFW layers); in-app MAP_SOURCE_NOTE from the pack' : `app/THIRD_PARTY_NOTICES.md names ODFW only; ${state.slug === 'idaho' ? 'states/id/data/map/map_sources.json:2,7' : 'no pack'} — add ${/^[AEIOU]/.test(state.name) ? 'an' : 'a'} ${state.name} notice file to the pack`)}
${row(null, 'Open-source licences of the npm packages in the build (Expo, React Native, RevenueCat SDK, AsyncStorage, expo-video — all MIT/BSD-style per their package.json)', 'No licence screen in the app. TO-VERIFY whether you want one (e.g. generate a list with `npx license-checker --production` on the PC) — attorney question, not a store rule checked here')}
${row(true, `Agency non-affiliation line in the app ("Not affiliated with ${state.agencyShort}")`, 'app/App.js:5871 — shown with the data footer')}
${row(true, 'Hero illustrations and topo texture', 'made for the project, no third-party licence (app/THIRD_PARTY_NOTICES.md:5)')}
`;
}

function readme(state, ctx, urls, meta, sources, offHost, audit) {
  const app = audit?.apps?.[state.slug] || {};
  const sh = audit?.shared || {};
  const a = sh.android || {};
  const st = (v) => (v === true ? 'pass' : v === false ? '**fail**' : 'needs Joe');
  const rc = app.revenueCat || {};
  const ver = `${ctx.appVersion} (iOS build ${ctx.iosBuild}, Android versionCode ${ctx.androidVersionCode})`;
  return `# Store package — ${ctx.appName} (${state.name})

Generated by \`node scripts/store-package.mjs\` on ${meta.generatedAt} from the app's own synced data
(\`data/app/${state.slug}/\`, app repo commit \`${(meta.commit || '').slice(0, 7)}\`) and \`docs/compliance/app-audit.json\`.
Do not hand-edit the generated files — change the inputs and re-run.

**No one can guarantee store approval.** This package removes known problems; it is not an approval.
Status words below come from the app source: **pass**, **fail** (must change before submitting), **needs Joe**
(a console setting, account or decision only Joe can make or confirm).

## Files

| File | Paste into |
|---|---|
| \`play-title.txt\` · \`play-short-description.txt\` · \`play-description.txt\` | Play Console → Grow → Store presence → Main store listing |
| \`app-store-name.txt\` · \`app-store-subtitle.txt\` · \`app-store-keywords.txt\` · \`app-store-promotional-text.txt\` · \`app-store-description.txt\` | App Store Connect → the app → App Information / version page |
| \`review-notes-apple.txt\` · \`review-notes-play.txt\` | App Review Information → Notes · Play Console → App content → App access |
| \`third-party-notices-check.md\` | Checklist only |
| \`urls.json\` | Every URL and ID field in both consoles |

Lengths (limit): Play title ${meta.lengths.playTitle}/${LIMITS.playTitle}, short ${meta.lengths.playShort}/${LIMITS.playShort}, full ${meta.lengths.playFull}/${LIMITS.playFull}; App Store name ${meta.lengths.appStoreName}/${LIMITS.appStoreName}, subtitle ${meta.lengths.appStoreSubtitle}/${LIMITS.appStoreSubtitle}, keywords ${meta.lengths.keywords}/${LIMITS.appStoreKeywords}, promotional text ${meta.lengths.promo}/${LIMITS.appStorePromo}, description ${meta.lengths.appStore}/${LIMITS.appStoreDescription}.
(Commonly documented limits — verify in Play Console / App Store Connect before submission; policies change.)

## Identity (spec §62, §69)

| Item | Value | From |
|---|---|---|
| Store name | ${ctx.appName} | \`APP_NAME\` (${app.appName?.from || 'identity.js'}) |
| Home-screen name | ${ctx.expoName} | ${app.homeScreenName?.from || 'app.json expo.name'} — differs from the store name; Joe decides whether to keep it |
| iOS bundle ID | \`${ctx.bundleId}\` | ${app.bundleId?.from || 'app.json'}${app.bundleId?.value?.includes('proposed') ? ' — **proposed, not registered**' : ''} |
| Android package | \`${ctx.androidPackage}\` | ${app.androidPackage?.from || 'app.json'} |
| Version | ${ver} | app.json${app.versionCodeNote ? ` — ${app.versionCodeNote}` : ''} |
| App Store app ID | ${ctx.appStoreId || '**missing** (no App Store Connect app yet)'} | ${app.ascAppId?.from || 'eas.json'} |
| EAS project | ${app.easProjectId?.value || '?'} | ${app.easProjectId?.from || ''} |
| Data year / version | ${ctx.dataYear ?? 'none'} / \`${ctx.dataVersion}\` | data/app/manifest.json, app.json extra.dataVersion |
| Hunts in the app | ${ctx.huntsShown ?? 'not recorded'} | data/app/manifest.json (\`huntsShownInApp\`) |
| Audited version | ${app.audited ? `${app.audited.appVersion} (${app.audited.iosBuildNumber} / ${app.audited.androidVersionCode})` : 'not audited'} | docs/compliance/app-audit.json — ${meta.auditCurrent ? 'matches the synced app' : '**the app changed since the audit: re-audit**'} |

## Website URLs

| Field | URL |
|---|---|
| Privacy Policy (both consoles) | ${urls.privacy} |
| Support | ${urls.support} |
| Marketing / app landing page | ${urls.appLanding} |
| Terms of Use | ${urls.terms} |
| Official sources | ${urls.sources} |
| Privacy choices | ${urls.privacyChoices} |
| Data deletion (Play Data safety deletion URL) | ${urls.deleteAccount} (website accounts; the app keeps its data on the device; see also ${urls.privacyChoices}) |

The app itself opens ${urls.inApp ? `\`${urls.inApp.privacy}\`, \`${urls.inApp.terms}\` and \`${urls.inApp.support}\`` : 'no website pages'}; the website
redirects each to its page (public/_redirects), checked by \`npm run qa\`.

## Official sources in the listing (spec §55)

${sources.length ? sources.map((s) => `- ${s.title}: ${s.url}`).join('\n') : '- **none on an agency host — fill data/app sources before submitting**'}

${offHost.length ? `Links the app opens that are **not** on ${/^[AEIOU]/.test(state.agencyShort) ? 'an' : 'a'} ${state.agencyShort} host (not listed above; Joe confirms each is the right page):\n${offHost.map((l) => `- \`${l.key}\`: ${l.url}`).join('\n')}\n` : ''}
## Billing (RevenueCat)

| Item | Value | Status |
|---|---|---|
| Entitlement checked by the app | ${rc.entitlement?.value || ctx.entitlement} | ${rc.websiteConflict ? '**needs Joe** — ' + rc.websiteConflict : 'pass — the website maps it (functions/_lib/entitlements.js APP_ENTITLEMENTS)'} |
| Store products | ${ctx.productIds.join(', ')} | needs Joe — must exist with these exact IDs in App Store Connect, Play Console and RevenueCat |
| Offering | ${rc.offering?.value || audit?.apps?.oregon?.revenueCat?.offering?.value || 'no offering ID in code'} | needs Joe — mark it Current in RevenueCat |
| iOS public SDK key | ${rc.iosPublicKey?.value || '?'} | ${/EMPTY/.test(rc.iosPublicKey?.value || '') ? '**fail**' : 'pass'} |
| Android public SDK key | ${rc.androidPublicKey?.value || '?'} | ${/EMPTY/.test(rc.androidPublicKey?.value || '') ? '**fail** (Android Pro cannot be bought)' : 'pass'} |
| Paywall copy matches this state | ${app.paywallAccuracy?.note || ''} | ${app.paywallAccuracy?.status === 'pass' ? 'pass' : '**fail**'} |

## Technical (from docs/compliance/app-audit.json)

| Item | Value | Status |
|---|---|---|
| Expo SDK / React Native | ${sh.expoSdk?.value || '?'} / ${sh.reactNative?.value || '?'} | pass |
| Android targetSdk / compileSdk / minSdk | ${a.targetSdk?.value ?? '?'} / ${a.compileSdk?.value ?? '?'} / ${a.minSdk?.value ?? '?'} (Expo/React Native defaults, no override) | needs Joe — confirm in the AAB and against Play's current requirement |
| 16 KB page size | NDK ${a.ndkVersion?.value || '?'}, uncompressed native libs | needs Joe — ${a.sixteenKbPageSize?.status || ''} |
| Build format / signing | .aab via EAS; EAS-managed key | needs Joe — Play App Signing + upload key registered |
| Android permissions (expected) | ${(a.permissionsFromTemplate?.value || []).join(', ')} + library permissions | **needs Joe** — SYSTEM_ALERT_WINDOW and storage are unused; consider android.blockedPermissions; read the merged manifest |
| Runtime permissions | ${a.runtimePermissionsRequested?.value || '?'} | pass |
| iOS privacy manifest | ${sh.ios?.privacyManifestInAppConfig?.value || '?'}; React Native aggregates Required Reason APIs at pod install | needs Joe — Xcode privacy report on the archive |
| Encryption export | ${sh.ios?.encryption?.value || '?'} | pass |
| iPad | ${sh.ios?.tablet?.value || '?'} | pass |
| Accounts / Sign in with Apple / account deletion in app | ${sh.accounts?.value || '?'} | pass (nothing to delete in-app; data is local) — re-check if accounts or "Use my Pro on the website" ship |
| Tracking / ads / analytics | ${sh.notFound?.value || '?'} | pass from source — TO-VERIFY RevenueCat defaults |
| Videos | ${app.videos?.value || '?'} | ${/yes/.test(app.videos?.value || '') ? 'disclosed in the published policy (Cloudflare R2)' : 'pass'} |
${(app.otherBlockers || []).map((b) => `| Other | ${b} | **fail** / needs Joe |`).join('\n')}

## Store assets (spec §96) — make from the real build, no placeholder data

- ☐ App icon 1024×1024 (App Store) and 512×512 (Play) from \`states/${app.pack ? app.pack.split('/')[1] : '?'}/assets/icon.png\`${state.slug === 'idaho' ? ' — **current Idaho art is temporary**' : ''}
- ☐ Play feature graphic 1024×500 — one HuntPlan brand system, ${state.name} named
- ☐ Phone screenshots: Home, Find Hunts, a hunt page with odds, My Plan / Draw App, the hunt map, the paywall (free and Pro)
- ☐ iPad / tablet screenshots: not needed while \`supportsTablet\` is false (verify Play's tablet rules if the app is offered on tablets)
- ☐ Promotional text (App Store): \`app-store-promotional-text.txt\`
- ☐ Website screenshots and social image for \`/apps/${state.slug}/\`
(Pixel sizes are commonly documented values — verify in each console.)

## Pre-submission checklist (full list with statuses: docs/compliance/RELEASE-READINESS.md)

- ☐ Data year ${ctx.dataYear ?? 'NOT LOADED'} confirmed against ${state.agencyShort}; \`npm run validate\` clean
- ☐ Every URL above opens logged out, in a private window, over HTTPS (\`npm run qa\`)
- ☐ Description pasted with the official-source block and the non-affiliation disclaimer
- ☐ Play: Data safety from docs/compliance/GOOGLE-PLAY-DATA-SAFETY.md; App access from review-notes-play.txt; Ads = no ads; government-app declaration = not a government app; content rating; target audience 18+
- ☐ Apple: App Privacy from docs/compliance/APPLE-APP-PRIVACY.md; review notes; subscription group, products and their review screenshots
- ☐ Sandbox / license-tester purchase and Restore Purchases work on the build being submitted
- ☐ Store policy assumptions re-verified (docs/compliance/POLICY-VERIFICATION.md) and the date recorded
`;
}

function readmeNoApp(state, urls, meta) {
  return `# Store package — ${state.name}

Generated by \`node scripts/store-package.mjs\` on ${meta.generatedAt}.

**There is no ${state.name} HuntPlan app.** The app repo has no \`states/<code>/\` pack for ${state.name}
(data/app/manifest.json lists ${meta.packs.join(', ') || 'no packs'}), so there is no store listing, identity, billing or
technical record to write. The website shows ${state.name} as **Data Coming Soon**.

When a ${state.name} pack is added to the app repo and synced, re-run this script: it writes the full package.

Website pages that already exist for ${state.name}:
- ${urls.statePage}
- ${urls.sources}
`;
}

const audit = readJson('docs/compliance/app-audit.json');
const manifest = readJson('data/app/manifest.json');
const packs = (manifest?.states || []).map((s) => s.slug);

const out = [];
for (const state of LIVE_STATES) {
  const warn = [];
  const identityFile = readJson(`data/app/${state.slug}/identity.json`);
  const identity = identityFile?.identity || null;
  const dir = join(ROOT, 'store', state.slug);
  const meta = { generatedAt: new Date().toISOString().slice(0, 10), commit: manifest?.commit || '', packs };
  const urls = urlsFor(state, identity);

  if (!identity) {
    warn.push(`no app for ${state.name} (no data/app/${state.slug}/identity.json) — README only, no listing`);
    if (!CHECK_ONLY) {
      mkdirSync(dir, { recursive: true });
      // Listing files from an earlier run described an app that does not exist.
      for (const f of ['play-title.txt', 'play-short-description.txt', 'play-description.txt', 'app-store-subtitle.txt', 'app-store-description.txt', 'app-store-name.txt', 'app-store-keywords.txt', 'app-store-promotional-text.txt', 'review-notes-apple.txt', 'review-notes-play.txt', 'third-party-notices-check.md', 'urls.json']) {
        rmSync(join(dir, f), { force: true });
      }
      writeFileSync(join(dir, 'README.md'), readmeNoApp(state, urls, meta));
    }
    out.push({ state: state.slug, warn });
    continue;
  }

  const m = (manifest?.states || []).find((s) => s.slug === state.slug) || {};
  const speciesFile = readJson(`data/app/${state.slug}/species.json`);
  const appSources = readJson(`data/app/${state.slug}/sources.json`);
  const registry = readJson(`data/sources/${state.slug}.json`) || [];
  const honesty = (appSources?.dataHonesty || []).join(' ');
  const appAudit = audit?.apps?.[state.slug];
  const rc = appAudit?.revenueCat || {};
  const ctx = {
    appName: identity.appName,
    expoName: identity.expoName,
    appVersion: identity.appVersion,
    iosBuild: identity.iosBuildNumber,
    androidVersionCode: identity.androidVersionCode,
    bundleId: identity.iosBundleIdentifier,
    androidPackage: identity.androidPackage,
    appStoreId: identity.appStoreId,
    dataVersion: identity.dataVersion,
    entitlement: identity.entitlement,
    productIds: Object.values(identity.productIds || {}),
    species: speciesFile?.species?.SPECIES || state.species || [],
    dataYear: Array.isArray(m.years) && m.years.length ? Math.max(...m.years) : null,
    huntsShown: m.huntsShownInApp ?? m.huntCount ?? null,
    videoCount: m.videoCount || 0,
    hasPoints: !!state.hasPoints,
    // Projections only where the app's own data-honesty text says it has them.
    hasProjection: /projection/i.test(honesty) && !/no \d{4} projection/i.test(honesty),
    unitWord: state.slug === 'oregon' ? 'units and hunt areas' : 'game management units',
    purchasesOnIos: !!rc.iosPublicKey && !/EMPTY/.test(rc.iosPublicKey.value || ''),
    purchasesOnAndroid: !!rc.androidPublicKey && !/EMPTY/.test(rc.androidPublicKey.value || ''),
  };
  meta.auditCurrent =
    !!appAudit?.audited &&
    appAudit.audited.appVersion === ctx.appVersion &&
    String(appAudit.audited.iosBuildNumber) === String(ctx.iosBuild) &&
    Number(appAudit.audited.androidVersionCode) === Number(ctx.androidVersionCode) &&
    (audit?.commit || '') === (manifest?.commit || '');

  const sources = officialSources(state, appSources, registry);
  const offHost = nonAgencyLinks(state, appSources);
  const play = playDescription(state, ctx, urls, sources);
  const apple = appStoreDescription(state, ctx, urls, sources);
  const playTitle = ctx.appName;
  const playShort = `${state.name} draw odds, hunt codes & hunt planning. Not a government app.`;
  const appStoreName = ctx.appName;
  const subtitle = `${state.name} hunt draw planner`;
  const kw = keywords(state, ctx);
  const promo = `${state.name} draw odds and hunt planning from ${state.agencyShort}'s own published data. Independent — not affiliated with ${state.agencyShort}.`;
  meta.lengths = {
    playTitle: playTitle.length,
    playShort: playShort.length,
    playFull: play.length,
    appStore: apple.length,
    appStoreName: appStoreName.length,
    appStoreSubtitle: subtitle.length,
    keywords: kw.length,
    promo: promo.length,
  };

  const L = meta.lengths;
  if (L.playTitle > LIMITS.playTitle) warn.push(`Play title ${L.playTitle} > ${LIMITS.playTitle}`);
  if (L.playShort > LIMITS.playShort) warn.push(`Play short description ${L.playShort} > ${LIMITS.playShort}`);
  if (L.playFull > LIMITS.playFull) warn.push(`Play description ${L.playFull} > ${LIMITS.playFull}`);
  if (L.appStore > LIMITS.appStoreDescription) warn.push(`App Store description ${L.appStore} > ${LIMITS.appStoreDescription}`);
  if (L.appStoreName > LIMITS.appStoreName) warn.push(`App Store name ${L.appStoreName} > ${LIMITS.appStoreName}`);
  if (L.appStoreSubtitle > LIMITS.appStoreSubtitle) warn.push(`App Store subtitle ${L.appStoreSubtitle} > ${LIMITS.appStoreSubtitle}`);
  if (L.keywords > LIMITS.appStoreKeywords) warn.push(`App Store keywords ${L.keywords} > ${LIMITS.appStoreKeywords}`);
  if (L.promo > LIMITS.appStorePromo) warn.push(`App Store promotional text ${L.promo} > ${LIMITS.appStorePromo}`);
  if (!ctx.dataYear) warn.push('no data year in data/app/manifest.json — NOT ready for submission');
  if (!sources.length) warn.push('no official source on an agency host — NOT ready for submission');
  if (!appAudit) warn.push(`docs/compliance/app-audit.json has no record for ${state.slug} — audit the app`);
  else if (!meta.auditCurrent) warn.push(`app changed since the compliance audit (audited ${appAudit.audited.appVersion}/${appAudit.audited.iosBuildNumber}, commit ${(audit.commit || '').slice(0, 7)}; synced ${ctx.appVersion}/${ctx.iosBuild}, commit ${(manifest?.commit || '').slice(0, 7)}) — re-audit`);
  if (!ctx.purchasesOnIos) warn.push('iOS RevenueCat SDK key empty — iOS purchases off; do not submit to the App Store');
  if (!ctx.purchasesOnAndroid) warn.push('Android RevenueCat SDK key empty — Android purchases off; do not submit to Google Play');
  if (appAudit?.paywallAccuracy?.status === 'fail') warn.push('paywall copy promises features this state does not have (app-audit.json paywallAccuracy)');
  if (!ctx.appStoreId) warn.push('no App Store app ID yet');
  if (/\.pages\.dev/.test(SITE.url)) warn.push(`SITE_URL is ${SITE.url} — set SITE_URL before final submission if a custom domain is used`);

  if (!CHECK_ONLY) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'play-title.txt'), playTitle + '\n');
    writeFileSync(join(dir, 'play-short-description.txt'), playShort + '\n');
    writeFileSync(join(dir, 'play-description.txt'), play);
    writeFileSync(join(dir, 'app-store-name.txt'), appStoreName + '\n');
    writeFileSync(join(dir, 'app-store-subtitle.txt'), subtitle + '\n');
    writeFileSync(join(dir, 'app-store-keywords.txt'), kw + '\n');
    writeFileSync(join(dir, 'app-store-promotional-text.txt'), promo + '\n');
    writeFileSync(join(dir, 'app-store-description.txt'), apple);
    writeFileSync(join(dir, 'review-notes-apple.txt'), reviewNotes(state, ctx, urls, 'apple'));
    writeFileSync(join(dir, 'review-notes-play.txt'), reviewNotes(state, ctx, urls, 'play'));
    writeFileSync(join(dir, 'third-party-notices-check.md'), noticesCheck(state, ctx, audit));
    writeFileSync(
      join(dir, 'urls.json'),
      JSON.stringify(
        {
          state: state.slug,
          name: state.name,
          appName: ctx.appName,
          homeScreenName: ctx.expoName,
          iosBundleId: ctx.bundleId,
          androidPackage: ctx.androidPackage,
          appVersion: ctx.appVersion,
          iosBuildNumber: ctx.iosBuild,
          androidVersionCode: ctx.androidVersionCode,
          appStoreId: ctx.appStoreId ?? null,
          dataYear: ctx.dataYear,
          dataVersion: ctx.dataVersion,
          agency: { name: state.agency, short: state.agencyShort, url: state.agencyUrl },
          officialSources: sources,
          revenueCat: { entitlement: ctx.entitlement, entitlementAliases: identity.entitlementAliases || [], products: identity.productIds || {} },
          urls,
          appRepoCommit: manifest?.commit || null,
          generatedAt: meta.generatedAt,
        },
        null,
        2
      ) + '\n'
    );
    writeFileSync(join(dir, 'README.md'), readme(state, ctx, urls, meta, sources, offHost, audit));
  }
  out.push({ state: state.slug, warn });
}

for (const { state, warn } of out) {
  console.log(`${CHECK_ONLY ? 'checked' : 'wrote store/' + state + '/'}${warn.length ? '' : ' ✓'}`);
  for (const w of warn) console.log(`  ! ${w}`);
}
