# Policy verification log (spec §74, §114)

Every compliance decision in HuntPlan rests on assumptions about Google, Apple, RevenueCat and Cloudflare rules.
Those rules change. **Before every store release**, check each row against the *official* documentation (not blogs
or AI memory), fill in the date and what you found, and flag anything that changed since the last release.

**Nothing here is a statement of current store policy.** The "assumption" column is what HuntPlan's docs were written
against; none of it was verified against official sources from the build environment. Status for every row:
**not verified**. The "app today" column is fact from the source audit (2026-12-23, `docs/compliance/app-audit.json`).

| # | Assumption HuntPlan relies on (verify) | App today (from source) | Where it matters | Check at (official source) | Last verified | Result / change |
|---|---|---|---|---|---|---|
| 1 | Digital access sold inside a Play app must use Google Play Billing unless enrolled in an allowed alternative program | Uses Play Billing through RevenueCat; no external purchase links | Android purchases | Google Play Payments policy | not verified | |
| 2 | iOS digital subscriptions must use In-App Purchase; external purchase links only where Apple permits per storefront | StoreKit through RevenueCat; no link to web checkout in the app | iOS purchases; any future "buy on the website" link | App Store Review Guidelines §3.1 | not verified | |
| 3 | In-app account deletion is required for apps that let users **create accounts**; Play also asks for a web deletion URL | Apps have **no accounts**; data is on the device | Account deletion; the planned app link to website accounts | App Store Guideline 5.1.1(v); Play User Data policy / account deletion requirements | not verified | |
| 4 | Apps presenting government information must show official sources and a clear non-government disclaimer (store description and/or app) | Generated listings include both; app footer says "Not affiliated with <agency>" | Store descriptions, in-app | Play policy on government information / misleading claims | not verified | |
| 5 | New apps and updates must target a recent Android API level — record the exact level required | targetSdk **36** (Expo SDK 55 / RN 0.83.6 defaults) | Android build | Play target API level requirements | not verified | |
| 6 | Apps with native libraries must support 16 KB memory page sizes by a Play deadline | Native code from RN/Hermes and Expo modules; NDK 27.1, uncompressed libs; not yet checked on the AAB | Android build | developer.android.com 16 KB page sizes; Play Console notices | not verified | |
| 7 | Data safety form required; service providers are not "shared"; data processed only on device is not "collected" | Only RevenueCat purchase data and Cloudflare video logs leave the device | Play Data safety | Play Console Help: Data safety | not verified | |
| 8 | App Privacy labels must include third-party SDK data; "tracking" definition | No tracking SDK; RevenueCat data TO-VERIFY | Apple privacy | App Store Connect Help: App privacy details | not verified | |
| 9 | Privacy manifests and Required Reason API declarations; signatures for listed SDKs | No app-level `privacyManifests`; RN aggregates at pod install; AsyncStorage ships a manifest | iOS build | Apple developer docs: Privacy manifest files; list of SDKs requiring manifests/signatures | not verified | |
| 10 | Sign in with Apple required only when certain third-party logins are offered | No sign-in at all | iOS auth | App Store Review Guideline 4.8 | not verified | |
| 11 | Reviewers need working access to all paid features; how sandbox / license-tester purchases are used in review | No accounts; Pro only via store subscription; no reviewer code (`OREGON2026` removed) | Both stores | Play Console Help: App access; App Store Connect: App Review Information, in-app purchase review | not verified | |
| 12 | New personal developer accounts may need a closed test (testers, days) before production | Closed testing used for Oregon before | Android release | Play Console Help: testing requirements for new personal accounts | not verified | |
| 13 | Subscription disclosures: price, period, auto-renewal, cancellation, Terms/Privacy before purchase | Paywall shows them (`app/App.js:4060-4101`); Apple EULA linked on iOS | Paywall, store text | Play Subscriptions policy; App Store Guideline 3.1.2 | not verified | |
| 14 | Store text limits: Play title 30 / short 80 / full 4000; App Store name 30, subtitle 30, keywords 100, promotional text 170, description 4000 | Generator enforces these | `scripts/store-package.mjs` | Play Console and App Store Connect field help | not verified | |
| 15 | Permissions: request only what the app uses; SYSTEM_ALERT_WINDOW and storage permissions may draw review questions | Template permissions likely present but unused (see app-audit.json) | Android manifest | Play permissions policy; Android docs | not verified | |
| 16 | Government-app / "news" / other App content declarations in Play Console | Not a government app | Play App content | Play Console App content page | not verified | |
| 17 | RevenueCat: anonymous App User IDs; public SDK keys are not secrets; what the SDK collects for Data Safety / App Privacy | Anonymous IDs, public keys in source | Disclosures, billing | RevenueCat docs: Identifying customers; Apple App Privacy; Google Play Data Safety | not verified | |
| 18 | RevenueCat Web Billing / `@revenuecat/purchases-js` for website purchases; App User ID = our own id | Website only | Website purchases | RevenueCat docs: Web Billing | not verified | |
| 19 | RevenueCat webhook Authorization header and event types | Website only | `/api/revenuecat/webhook` | RevenueCat docs: Webhooks | not verified | |
| 20 | RevenueCat customer deletion via REST API (for deletion requests) | Developer would delete by request; no in-app path | Data deletion | RevenueCat REST API docs | not verified | |
| 21 | Cloudflare Pages build/deploy, D1 bindings, `_redirects` before assets, Functions routing | `/privacy.html` etc. 301 to the new pages | Hosting, the app's legal links | Cloudflare Pages docs | not verified | |
| 22 | Privacy Policy / Terms wording meets applicable US state privacy and auto-renewal laws | — | Legal pages | **Attorney review** | not reviewed | |

## Re-check triggers (do this list again when any of these happen)

- An app adds accounts, sign-in, the "Use my Pro on the website" link, analytics, crash reporting, push, location or ads.
- `app/package.json` changes, or the Expo SDK / React Native version changes (re-run the audit: target SDK, 16 KB, manifests).
- A new state app is created (its own identity, products, entitlement, notices).
- Any store email, warning or rejection (also log it in `REJECTION-LOG.md`).

## Release record

| Release | Date checked | Checked by | Items changed since last release |
|---|---|---|---|
| _first release_ | | | |
