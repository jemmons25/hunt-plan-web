# Google Play Data Safety matrix (spec §48)

Use this to fill **Play Console → App content → Data safety** for each HuntPlan Android app. The form must match
(1) what the app build actually does, (2) the Privacy Policy, and (3) what every SDK in the build does. **Never guess.**

> **Basis.** App rows come from an audit of the app source — `jemmons25/ORHUNTPLAN`, branch `multi-state`, commit
> `b34c357`, read 2026-12-23. Every fact has a file and line in `docs/compliance/app-audit.json` (machine-readable,
> also used by `scripts/store-package.mjs`). Paths below starting `app/` or `states/` are in that repo.
>
> **TO-VERIFY** marks what source code cannot prove: what an SDK sends by default, how Play classifies it, and the
> merged manifest of the real build. Play's category names and definitions (e.g. "collected", "shared", service
> providers, "ephemeral") are written from general knowledge, **not checked against current Play policy** — verify in
> Play Console before submission (policies change; log the check in `POLICY-VERIFICATION.md`). Attorney review of the
> final answers together with the Privacy Policy is recommended.

## Apps covered

| App | Android package | Version (code) | Status | Same answers? |
|---|---|---|---|---|
| **OR HuntPlan** (Oregon) | `com.mwelectric.orhuntplan` (`states/or/app.json:30`) | 2.1.5 (versionCode 138, `states/or/app.json:31`) | Built; Android purchases **off** (RevenueCat Android key empty, `states/or/data/purchasesAndroid.json:2`) | Base answers |
| **ID HuntPlan** (Idaho) | `com.mwelectric.idhuntplan` — proposed (`states/id/app.json:2,31`) | 1.0.0 (1) placeholders | Not built for a store; no Play app; purchases off | Same core as Oregon; **no videos** (`states/id/data/recapConfig.json:2` is empty, so the app makes no Cloudflare video requests) |
| New Mexico | — | — | No app exists | n/a |

Both apps are the same shared core (`app/`) with a state pack (`states/<code>/`), so the SDKs and data flows are the
same; only the rows marked per app differ.

## What the app source shows (both apps)

- **No accounts, no sign-in, no HuntPlan server.** Pro comes from the store subscription through RevenueCat with an
  anonymous App User ID — the code never calls `Purchases.logIn` (`app/App.js:3146`; `app/platform/PLATFORM_PLAN.md:58`).
- **Planning data stays on the device** in AsyncStorage: hunters (names the user types, residency, points), saved
  and target hunts, plans, finder preferences, a free-description counter, a cached video list
  (`states/or/src/pack/identity.js:39-53`, `app/App.js:160,189`, `app/src/video/RecapVideos.js:14`).
- **Network use:** RevenueCat SDK (purchases), Google Play Billing (through RevenueCat), and — Oregon only — the
  unit-video list and video/thumbnail files from the HuntPlan Cloudflare R2 bucket (`app/src/video/RecapVideos.js:48`,
  `states/or/data/recapConfig.json:2`). There is no other `fetch` in the app.
- **Not present** in `app/package-lock.json` (600 packages): analytics, crash reporting, ads, attribution, push,
  location, maps SDK, WebView, camera, photos, contacts, social login. No runtime permission is requested.
- **User-initiated only:** "Report Issue" opens the user's own mail app addressed to the developer
  (`app/App.js:5182`); points/hunts can be shared as text through the system share sheet (`app/App.js:3842`).

## A. Data types — app (fill the Play form from this)

| Play category → type | Source in the app | Collected? | Shared? | Required / optional | Purpose | Linked to user? | Ephemeral? | Encrypted in transit? | User can request deletion? | Apps |
|---|---|---|---|---|---|---|---|---|---|---|
| Financial info → **Purchase history** | RevenueCat SDK `react-native-purchases` 9.15.2 + Google Play Billing (`app/App.js:3148,3289,3311`) | **Yes** — by the RevenueCat SDK on HuntPlan's behalf | RevenueCat acts as a service provider — **TO-VERIFY** whether Play counts that as "shared" (commonly it does not) | Required to buy Pro; free features work without it | App functionality (unlock Pro, restore purchases) | **TO-VERIFY**: tied to RevenueCat's anonymous App User ID, not to a name or email | No | **TO-VERIFY** in RevenueCat's SDK docs (expected HTTPS) | Yes, on request by email (developer deletes the RevenueCat customer) — no in-app control | OR, ID |
| Device or other IDs | RevenueCat anonymous App User ID and any device/app identifiers the SDK sends by default | **TO-VERIFY** — read RevenueCat's own "Google Play Data Safety" guidance for SDK 9.15.2 / purchases-hybrid-common 17.55.1 and copy its answers | Service provider | Required to buy | App functionality, fraud prevention (per RevenueCat) | TO-VERIFY | No | TO-VERIFY | On request | OR, ID |
| App info and performance → Diagnostics | Anything the RevenueCat SDK reports about failed purchases | **TO-VERIFY** (RevenueCat docs) — HuntPlan code sends no diagnostics | | | | | | | | OR, ID |
| (IP address / request data) | Cloudflare R2 serving the video list, thumbnails and videos — standard server logs at Cloudflare | **TO-VERIFY** whether Play requires declaring this; the app sends no planning data with these requests and HuntPlan keeps no viewing history (published policy `tooling/pc_build/site/privacy.html` §4) | Cloudflare = service provider | Optional (only when a hunt with a video is opened) | App functionality | No | — | Yes — the base URL is `https://` (`states/or/data/recapConfig.json:2`; `RecapVideos.js:26` accepts only `https://`) | n/a | **OR only** |
| Personal info → Name | Hunter names typed into the app | **No** — stored only on the device, never transmitted | No | Optional | — | — | — | — | Delete in the app / clear storage / uninstall | OR, ID |
| Personal info → Other info (residency, points, preferences) | On-device planning data | **No** — on the device only | No | Optional | — | — | — | — | Same | OR, ID |
| App activity → Other user-generated content (saved hunts, plans) | On-device | **No** | No | Optional | — | — | — | — | Same | OR, ID |
| Personal info → Email address | Only if the user emails support from their own mail app ("Report Issue", support page) | **TO-VERIFY** whether a user-initiated email outside the app counts as collection by the app — decide with the attorney; the policy already discloses support emails (`privacy.html` §2, §8) | No | Optional | Support | Yes (the email) | No | Mail provider | Yes, by email | OR, ID |
| Location (approximate / precise) | — | **No** — no location permission or module | | | | | | | | OR, ID |
| Messages, photos, audio, files, calendar, contacts, health, web browsing | — | **No** | | | | | | | | OR, ID |
| App activity → App interactions / in-app search / installed apps | — | **No** — no analytics | | | | | | | | OR, ID |

## B. Form-level answers (per app)

| Question (wording: verify in Play Console) | OR HuntPlan | ID HuntPlan | Basis |
|---|---|---|---|
| Does the app collect or share any required user data types? | **Yes** — purchase history (and whatever RevenueCat's guidance lists) | Same | Section A |
| Is all collected data encrypted in transit? | Yes for R2 (`https://` only); **TO-VERIFY** RevenueCat | Yes for what HuntPlan controls; TO-VERIFY RevenueCat | `RecapVideos.js:26` |
| Do you provide a way for users to request that their data be deleted? | Yes — by email (support page / privacy choices); app data is deleted on the device | Same | Website `/privacy-choices/`, `/delete-account/` |
| Account creation in the app? | **No** (no accounts) | No | `PLATFORM_PLAN.md:58` |
| Data deletion URL (if Play asks) | `<SITE_URL>/delete-account/` (see `store/<state>/urls.json`) | Same | spec §51 |
| Ads? (App content → Ads) | **No ads** — no ads SDK; the paywall says "No ads" (`app/App.js:4081`) | Same | lockfile scan |
| Independent security review | Not done | Not done | — |

## C. Website and HuntPlan accounts (not part of today's apps)

These rows describe the **website** (Cloudflare D1 accounts, `migrations/0001_init.sql`, `0002_app_links.sql`). They
belong in an app's Data Safety form **only once an app sends data to the website** — e.g. the planned
"Use my Pro on the website" link (`functions/api/link-app.js`), which would send the app's RevenueCat App User ID to
HuntPlan's own server and link it to a website account. **Before that app release ships, add these rows to the form
and update the Privacy Policy** (see `docs/HANDOFF.md`).

| Service | Data type (Play category) | Collected? | Shared? | Required / optional | Purpose | Linked? | Deletion |
|---|---|---|---|---|---|---|---|
| Website account | Email address | Yes | No (Cloudflare D1, processor) | Required for an account | Account management | Yes | Yes — Account → Delete Account; `POST /api/account/delete` (hard delete) |
| Website account | User IDs (HuntPlan UUID, also the website's RevenueCat App User ID) | Yes | RevenueCat (processor) | Required | Account, entitlements | Yes | Yes |
| Password | Salted PBKDF2 hash only | Yes | No | Required | Authentication | Yes | Yes |
| Hunter profiles, saved hunts, plans, data reports | Name / Other info / user-generated content | Yes, if entered | No | Optional | App functionality | Yes | Yes (cascade) |
| App link (planned) | Device or other IDs → the app's RevenueCat anonymous ID, stored in `app_links` | Yes, when the user links | No | Optional | Unlock the website with an app purchase | Yes | Yes — unlink, or account deletion (`0002_app_links.sql` `ON DELETE CASCADE`) |
| Email provider (not chosen) | Email address | When a reset is requested | Processor | Required for resets | Account management | Yes | Per provider |
| Cloudflare | IP / user agent in logs | Infrastructure logs | Processor | Required | Security | Not linked by HuntPlan | Per Cloudflare retention — TO-VERIFY |

## D. Consistency check with the Privacy Policy

| Point | App source | Published policy (`tooling/pc_build/site/privacy.html`, updated Dec 3, 2026) | Website `/privacy/` (drafted, attorney review pending) | Result |
|---|---|---|---|---|
| No accounts; local storage | Yes | Yes (`privacy.html:42`) | Yes | consistent |
| RevenueCat + store billing | Yes | Yes (`:74`) | Yes | consistent |
| Cloudflare R2 videos | Oregon only | Yes (`:76`) | Yes | consistent |
| No analytics/crash/ads/location | Yes | Yes (`:57,59`) | Yes | consistent |
| Apps covered | OR HuntPlan, ID HuntPlan | **OR HuntPlan only** (`:19`) | Website + every app in `APPS_COVERED` (`src/states.mjs`) | The website policy must be live before Idaho is submitted |
| Contact | Developer's Gmail (`app/App.js:5182`) | Same Gmail (`:24`) | `SUPPORT_EMAIL` (defaults to the same Gmail) | consistent — Joe decides on a business address |

**Note:** once the website deploys, the app's `/privacy.html` link answers with the website's `/privacy/`
(`public/_redirects`). Do not run `tooling/pc_build/site/publish_privacy.ps1` after that: it deploys a five-page site
to the same Cloudflare project and would replace the whole website.
