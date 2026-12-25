# HuntPlan handoff (spec §112–113)

Status as of 2026-12-23. The website was finished by several engineers working in parallel; the **"Verified"**
section lists only what a command run in this environment proved. Re-run `npm run build`, `npm test` and
`npm run qa` yourself and paste the results into the QA table before relying on it.

## Where to find everything

| You need | Document |
|---|---|
| Overview & routes | `README.md` |
| How the parts fit together | `docs/ARCHITECTURE.md` |
| Full product/compliance spec | `docs/SPEC.md` |
| Windows install, env vars, Cloudflare deploy, updates, rollback | `docs/INSTALL.md` |
| RevenueCat setup & testing | `docs/REVENUECAT.md` |
| App subscribers on the website ("Use my Pro on the website") | `docs/APP-LINK.md` |
| Automatic updates from the app repo (setup, failures, rollback) | `docs/AUTO-SYNC.md` |
| What the app-data sync copies, public vs paid | `docs/APP-DATA.md` |
| File to add to the app repo | `app-repo-hooks/README.md` |
| Data import / yearly update (CSV, for states without an app) | `docs/DATA.md` |
| Adding a state | `docs/ADD-A-STATE.md` |
| **Store-compliance audit of the apps (every fact with file:line)** | `docs/compliance/app-audit.json` |
| Google Play Data Safety matrix | `docs/compliance/GOOGLE-PLAY-DATA-SAFETY.md` |
| Apple App Privacy matrix + privacy manifest | `docs/compliance/APPLE-APP-PRIVACY.md` |
| Release checklists with pass / fail / needs Joe per app | `docs/compliance/RELEASE-READINESS.md` |
| How reviewers reach Pro (and the `OREGON2026` flag) | `docs/compliance/REVIEWER-ACCESS.md` |
| Policy assumptions to re-check before each release | `docs/compliance/POLICY-VERIFICATION.md` |
| Rejection log | `docs/compliance/REJECTION-LOG.md` |
| Official source inventory | `data/sources/<state>.json` → `/sources/<state>/` |
| Store submission packages (listing text, review notes, IDs, URLs, notices check) | `store/<state>/` — `node scripts/store-package.mjs` |
| **12-state audit, December 2026: findings, fixes, open items** | `docs/AUDIT-2026-12.md` |
| Data changelog | `data/CHANGELOG.json` |

## What's built

- Static public website: every route is a real page (states, hunts, units, guide, sources, apps, compliance,
  privacy, terms, support, delete-account, 404). Legacy app links `/privacy.html`, `/terms.html`, `/support.html`,
  `/privacy-choices.html` redirect to the new pages (`public/_redirects`).
- App data flow: the apps (`jemmons25/ORHUNTPLAN`, `multi-state`) are the source of truth;
  `scripts/sync-app-data.mjs` copies each state pack into `data/` (Oregon and Idaho today), and
  `.github/workflows/sync-and-deploy.yml` syncs → validates → tests → builds → QA → deploys (`docs/AUTO-SYNC.md`).
- Accounts, sessions, saved hunts, hunter profiles, plans, data reports, real account deletion (D1:
  `migrations/0001_init.sql`), RevenueCat entitlements, and linking app purchases to a website account
  (`migrations/0002_app_links.sql`, `functions/api/link-app.js`, `docs/APP-LINK.md`).
- Public vs paid: tag counts are public; draw odds, point tables, projections, history and harvest stats are paid
  (`docs/APP-DATA.md`).
- **Store compliance from the real app source** (new): `docs/compliance/app-audit.json` records the audited
  versions, SDKs with exact lockfile versions, Android SDK levels, expected permissions, iOS privacy-manifest
  status, billing IDs and blockers; the matrices, checklists and `store/` packages are generated or written from it.

## What's verified (in this environment, 2026-12-23)

- `node scripts/store-package.mjs` writes `store/oregon/` and `store/idaho/` from the synced app data (real app
  names, species, data year, agency-hosted source links, disclaimer) and a README-only `store/new-mexico/` (no app).
  All texts are within the commonly documented limits; the script prints the blockers listed below.
- `node build.mjs` built 1,733 pages; every compliance page exists (`/privacy/`, `/privacy-choices/`, `/terms/`,
  `/support/`, `/delete-account/`, `/disclaimer/`, `/apps/oregon/`, `/apps/idaho/`, `/sources/oregon/`,
  `/sources/idaho/`, `/pricing/`).
- `npm run qa` on that build: **7 problems**, none on a compliance page — `/oregon/map/` and `/idaho/map/` were 404
  while the map pages were still being built, and 5 heading-order accessibility warnings. Re-run after the lead's
  final merge.
- Other areas (API, engine, front-end): see their own test/QA output.

## Open items for Joe

Grouped by what blocks what. "Store" items block a submission; "Website" items block going live.

### A. Website go-live

1. **Deploy secrets.** Follow `docs/AUTO-SYNC.md` steps 1–5 and `docs/INSTALL.md` §5: GitHub secrets
   `APP_REPO_TOKEN` (read-only on ORHUNTPLAN), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` in `hunt-plan-web`;
   `WEBSITE_DISPATCH_TOKEN` in ORHUNTPLAN; then the server secrets `SESSION_SECRET` (required),
   `REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_AUTH`, `EMAIL_API_KEY`, `EMAIL_FROM`, pushed with
   **Actions → Set Cloudflare Pages secrets**. Copy `app-repo-hooks/.github/workflows/notify-website.yml` into
   ORHUNTPLAN on `multi-state`. Turn off Cloudflare's own automatic production builds.
2. **D1 database id.** `npx wrangler d1 create huntplan`, put the printed id in `wrangler.toml` in place of the
   all-zero placeholder (it is not a secret), merge it. Until then deploys go out without the database (sign-in and
   saved hunts say "unavailable"). The workflow applies `migrations/0001` and `0002`.
3. **GitHub App** — authorize the Cloudflare Pages GitHub App on `hunt-plan-web` if you use preview deployments
   (`docs/INSTALL.md` §6).
4. **First run:** Actions → **Sync app data and deploy** → Run workflow; check it goes green; open the compliance
   URLs logged out on a phone.
5. **Never run `tooling/pc_build/site/publish_privacy.ps1` again** once the website is live. It deploys a five-page
   site to the same Cloudflare project (`hunt-plan`, branch `main`) and would replace the whole website. The app's
   `/privacy.html` link now lands on the website's `/privacy/`.
6. **Support email and legal entity** — set `SUPPORT_EMAIL` (defaults to your Gmail, the same address the app's
   "Report Issue" button uses) and `LEGAL_ENTITY` / `GOVERNING_STATE` to your business name and state.
7. **Official source registry** — `data/sources/oregon.json` and `idaho.json` each still have 7 placeholder rows
   ("agency homepage; exact document not yet recorded"). Replace them with exact ODFW / IDFG documents (the apps'
   own records have them: `data/app/<state>/sources.json`, `states/id/SOURCES.md`, `states/or/data/map/SOURCES.md`).

### B. Billing (RevenueCat)

8. **RevenueCat keys.** Website: `REVENUECAT_SECRET_KEY` + webhook (`docs/REVENUECAT.md`). **Oregon Android:** the
   public `goog_…` key is empty in `states/or/data/purchasesAndroid.json`, so Android Pro cannot be bought — create
   the Play products `orhuntplan_pro_monthly` / `orhuntplan_pro_yearly`, attach them to entitlement `pro`, paste the
   key, rebuild. **Idaho:** both keys empty (`states/id/src/pack/identity.js`, `states/id/data/purchasesAndroid.json`).
9. **Idaho entitlement ID.** The Idaho app checks entitlement `pro`, the same ID as Oregon, and the website maps
   `pro` to Oregon. If Idaho goes in the same RevenueCat project, Idaho buyers would unlock Oregon on the website.
   Give Idaho its own entitlement (e.g. `state_idaho`) or its own RevenueCat project, change
   `REVENUECAT_ENTITLEMENT` in `states/id/src/pack/identity.js`, and add it to `APP_ENTITLEMENTS` in
   `functions/_lib/entitlements.js`.
10. **Test purchases** on each build you submit: buy, reinstall, Restore Purchases (`REVIEWER-ACCESS.md`).

### C. App subscribers unlocked on the website ("app link release")

11. The website side is built (`docs/APP-LINK.md`). The apps need **one new build** with a
    **Use my Pro on the website** button that opens `https://hunt-plan.pages.dev/link/#rc=<RevenueCat App User ID>&s=OR`
    in the system browser — without changing `Purchases.configure` (no `logIn`), or existing subscribers move to a
    new customer. This is a core change in the app repo (your call under its CLAUDE.md: it adds a row, it does not
    redesign a screen).
12. **Before that build ships:** it sends the app's RevenueCat ID to HuntPlan's server, so update the Privacy Policy,
    Play Data safety (add "Device or other IDs" → collected, optional, linked) and Apple App Privacy (Identifiers),
    as written in `GOOGLE-PLAY-DATA-SAFETY.md` §C and `APPLE-APP-PRIVACY.md` §D, and re-check the account-deletion
    rules (`POLICY-VERIFICATION.md` #3).

### D. Legal

13. **Attorney review** — Privacy Policy (now covering the website and both apps), Terms of Use, subscription and
    auto-renewal wording (store texts carry an `[ATTORNEY/STORE REVIEW]` line — remove it once approved), Data
    Safety and App Privacy answers, retention statements on `/delete-account/`, hunter-profile names (other people's
    names), whether user-initiated support emails must be declared, and whether the app needs an open-source licence
    screen.
14. **Email provider** — pick one, verify your sending domain, set `EMAIL_API_KEY` and `EMAIL_FROM`. Until then
    password-reset emails are only logged.

### E. OR HuntPlan store items (from `docs/compliance/RELEASE-READINESS.md`)

15. **Support code `OREGON2026`:** already removed in build 159 (`app/App.js:3094-3096`). Mark item 5 in
    `app/platform/PLATFORM_PLAN.md` done; never give the code to a reviewer; do not add a reviewer bypass.
16. **Android build checks** on the real AAB: target SDK (36 from Expo SDK 55 defaults) against Play's current
    requirement; 16 KB page size (Play Console → App bundle explorer, 16 KB emulator); merged manifest — the SDK 55
    template adds `SYSTEM_ALERT_WINDOW`, `VIBRATE` and two storage permissions that no app code uses; decide whether
    to add `"blockedPermissions"` to `states/or/app.json` (and `states/id/app.json`); Play App Signing / upload key;
    versionCode above everything already uploaded (`app.json` has 138; the old notes say 121).
17. **iOS:** Xcode privacy report on the archive (no `ios.privacyManifests` in `app.json`; React Native adds the
    Required Reason APIs at `pod install`); check RevenueCat's own App Privacy / Data Safety guidance for SDK 9.15.2
    and fill the TO-VERIFY rows.
18. **Console declarations:** Data safety, App Privacy, ads (none), government-app (not one), content rating,
    target audience (adults), App access / review notes — paste from `store/oregon/`.
19. **Estimated nonresident cap:** the shipped nonresident odds text can show "estimated nonresident cap: N tags"
    computed as a percentage of total tags (`states/or/plugins/nonResident/index.js:28-35,91-98`). That is an
    estimate; decide whether it stays (labelled) or goes in the next Oregon build.
20. **2027 data:** the app carries the 2026 hunt list; ODFW adopted the 2027 regulations Sept 18, 2026. Refresh before
    the 2027 application deadline.
21. **Store assets** — icon, feature graphic, phone screenshots from the real build (list in `store/oregon/README.md`).
22. **Store names** — the store name is "OR HuntPlan" but the home-screen name is "Oregon Hunt Plan"
    (`states/or/app.json` `expo.name`). Keep or align — your call.

### F. Idaho store setup (ID HuntPlan)

23. Register `com.mwelectric.idhuntplan` (or choose another), create the Idaho **EAS project** (add
    `extra.eas.projectId`), the **App Store Connect app** (replace `NEEDS_JOE_IDAHO_APP_STORE_CONNECT_APP_ID` in
    `states/id/eas.json`) and the **Play app**.
24. RevenueCat app, products `idhuntplan_pro_monthly` / `_yearly`, keys, and the entitlement ID (item 9).
25. **Core fixes before an Idaho store build** (listed with exact changes in `states/id/SAMENESS.md` §7): the
    shared paywall promises "projected 2027 draw odds" and "Youth and mentor point planning", which Idaho does not
    have (`app/App.js:4081`); "Public land 0%" bar; "OR" in the top bar; "Report Issue" email subject says
    "OR Hunt Plan" (`app/App.js:5182`).
26. Real Idaho icon and splash (current art is temporary); an Idaho third-party notice for IDFG map data
    (`store/idaho/third-party-notices-check.md`).
27. Confirm the website's privacy, terms and support pages cover Idaho (they list ID HuntPlan; the old published
    privacy.html covers Oregon only — so the website must be live before Idaho is submitted).
28. Then re-run `node scripts/store-package.mjs` and walk `docs/compliance/RELEASE-READINESS.md` → ID HuntPlan.

### G. New Mexico

29. **New Mexico data:** there is no New Mexico pack in the app repo and no verified data; the website shows
    "Data Coming Soon" and `store/new-mexico/` has no listing. Either build a `states/nm/` pack in the app repo
    (then the sync picks it up), or import official NMDGF documents with `docs/DATA.md` and fill
    `data/sources/new-mexico.json` with exact document URLs.

### H. Optional

30. **Custom domain** — then set `SITE_URL`, re-run the store package script, and update the URLs in Play Console,
    App Store Connect and RevenueCat. The shipped apps open `hunt-plan.pages.dev/*.html` by hard-coded address, so
    keep `hunt-plan.pages.dev` serving (or redirecting) for as long as those builds are installed.
31. **Reviewer website account** — only needed once an app links to the website (`REVIEWER-ACCESS.md`).

## When the app changes

The compliance audit is pinned to app repo commit `b34c357` (OR HuntPlan 2.1.5 (159), ID HuntPlan 1.0.0 (1)).
`node scripts/store-package.mjs` warns "app changed since the compliance audit — re-audit" when the synced app moves
on. Then re-read `app/package.json`, `app/package-lock.json`, `states/<code>/app.json`, `eas.json` and
`identity.js`, update `docs/compliance/app-audit.json`, and re-run the script.

## QA results

| Check | Result | Date |
|---|---|---|
| `npm run build` | 1,733 pages (temp copy) | 2026-12-23 |
| `npm test` | _paste result_ | |
| `npm run qa` | 7 problems (map pages in progress; heading-order) — re-run after merge | 2026-12-23 |
| `node scripts/store-package.mjs` | wrote oregon, idaho, new-mexico; blockers printed as listed above | 2026-12-23 |
| First **Sync app data and deploy** run on GitHub | _paste run link_ | |
| Subscription tests (spec §103) | not run — RevenueCat not configured | |
| Account deletion test (spec §104) | _run on preview_ | |
| Compliance URLs logged out (spec §105) | _run on preview_ | |

## Known limitations

- Odds and strategy are only as good as the synced data; with missing numbers the site says it isn't published
  instead of guessing.
- Pricing shows no plans until RevenueCat is configured.
- No analytics on the website or in the apps.
- Store approval cannot be guaranteed by anyone.

## Version / changelog

Build number = first 7 characters of the Git commit (footer). Data changes: `data/CHANGELOG.json`. Store
rejections: `docs/compliance/REJECTION-LOG.md`.
