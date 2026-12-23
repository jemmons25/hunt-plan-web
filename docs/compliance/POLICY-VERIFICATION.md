# Policy verification log (spec §74, §114)

Every compliance decision in HuntPlan rests on assumptions about Google, Apple, RevenueCat and Cloudflare rules. Those rules change. **Before every store release**, check each item below against the *official* documentation (not blogs or AI memory), fill in the date and what you found, and flag anything that changed since the last release.

None of these were verified from the build environment (it had no web access). Status for all rows: **last verified: not verified from this environment**.

| # | Assumption HuntPlan relies on | Where it matters | Check at (official source) | Last verified | Result / change |
|---|---|---|---|---|---|
| 1 | Apps selling digital access inside a Play app must use Google Play Billing unless enrolled in an allowed alternative/external program | Android purchases | Google Play Payments policy | not verified from this environment | |
| 2 | iOS apps must use In-App Purchase for digital subscriptions; external purchase links only where Apple permits per storefront | iOS purchases | App Store Review Guidelines §3.1 | not verified from this environment | |
| 3 | Apps that let users create accounts must offer in-app account deletion; Play also requires a web deletion URL | Account deletion | Play User Data policy / Data deletion; App Store Guideline 5.1.1(v) | not verified from this environment | |
| 4 | Apps providing government information must show sources and a clear non-government disclaimer in the store description/app | Store descriptions | Play Misleading Claims / government information policy | not verified from this environment | |
| 5 | New apps/updates must target a recent Android API level (record exact level) | Android build | Play target API level requirements | not verified from this environment | |
| 6 | Apps with native libraries must support 16 KB memory page size | Android build | Android developers: 16 KB page sizes; Play requirement date | not verified from this environment | |
| 7 | Data Safety form required; "shared" excludes service providers; deletion URL field | Play Data Safety | Play Console Help: Data safety | not verified from this environment | |
| 8 | App Privacy "nutrition labels" required incl. third-party SDK data; tracking definition | Apple privacy | App Store Connect Help: App privacy details | not verified from this environment | |
| 9 | Privacy manifests and required-reason API declarations; signatures for listed SDKs | iOS build | Apple developer docs: Privacy manifest files | not verified from this environment | |
| 10 | Sign in with Apple required when certain third-party logins are offered | iOS auth | App Store Review Guideline 4.8 | not verified from this environment | |
| 11 | Reviewer must get working demo credentials with full access | Both stores | Play App access; App Review Information | not verified from this environment | |
| 12 | New personal developer accounts may require closed testing (tester count/duration) before production | Android release | Play Console Help: testing requirements for new personal accounts | not verified from this environment | |
| 13 | Subscription disclosures: price, period, auto-renewal, cancel method, Terms/Privacy links before purchase | Paywalls, store text | Play Subscriptions policy; App Store Guideline 3.1.2 | not verified from this environment | |
| 14 | Store text limits: Play title 30 / short 80 / full 4000 chars; App Store description 4000, subtitle 30 | `scripts/store-package.mjs` | Play Console & App Store Connect field help | not verified from this environment | |
| 15 | RevenueCat Web Billing + `@revenuecat/purchases-js` is the supported web purchase path; App User ID can be set to our own id | Website purchases | RevenueCat docs: Web Billing, Identifying customers | not verified from this environment | |
| 16 | RevenueCat webhook sends a configurable Authorization header; event types used | `/api/revenuecat/webhook` | RevenueCat docs: Webhooks | not verified from this environment | |
| 17 | RevenueCat customer data can be deleted via API when a user deletes their account | Account deletion completeness | RevenueCat docs: Deleting customers / REST API | not verified from this environment | |
| 18 | Cloudflare Pages: build settings, D1 bindings, rollback and Functions routing (`_routes.json`) as described in INSTALL.md | Hosting | Cloudflare Pages docs | not verified from this environment | |
| 19 | Privacy Policy / Terms wording meets applicable US state privacy and consumer laws (e.g. auto-renewal laws) | Legal pages | **Attorney review** | not reviewed | |

## Release record

| Release | Date checked | Checked by | Items changed since last release |
|---|---|---|---|
| _first release_ | | | |
