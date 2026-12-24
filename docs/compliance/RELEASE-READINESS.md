# Release readiness (spec §62, §69, §73)

An app may be marked **READY FOR STORE SUBMISSION** for a store only when every line for that app and store is
**pass** with evidence. **Passing this list does not guarantee approval** — it removes known problems (spec §75).

Statuses below come from the source, audited 2026-12-23 (app repo `jemmons25/ORHUNTPLAN` `multi-state` @ `b34c357`;
file:line evidence in `docs/compliance/app-audit.json`; website = this repo, working tree of the same day):

- **pass** — the source shows it is right
- **fail** — the source shows it is wrong or missing; must change before submitting
- **needs Joe** — a console setting, account, purchase test, device test or decision the source cannot show

Policy-sensitive items (target SDK, 16 KB, declarations, renewal wording) must also be re-checked against current
official docs before submission (`POLICY-VERIFICATION.md`). Per-app identity, URLs, listing text and technical
records: `store/<state>/README.md` (regenerate with `node scripts/store-package.mjs`).

## Summary

| App | Apple | Google Play | Blockers (fail) |
|---|---|---|---|
| **OR HuntPlan** 2.1.5 (iOS 159 / Android 138) | **NOT READY** — website source placeholders, then the needs-Joe items | **NOT READY** | Android RevenueCat key empty (no Android purchases); website source registry still has placeholder rows; website not deployed |
| **ID HuntPlan** 1.0.0 (1) | **NOT READY** | **NOT READY** | No store identity, no RevenueCat keys/products, paywall promises Oregon-only features, temporary art, no Idaho map notice, core Oregon wording (SAMENESS §7) |
| New Mexico | no app | no app | No app pack; no verified data |

---

## OR HuntPlan (Oregon)

### Identity
| Item | Value | Status |
|---|---|---|
| Store name / home-screen name | OR HuntPlan (`states/or/src/pack/identity.js:6`) / Oregon Hunt Plan (`states/or/app.json:3`) | needs Joe — confirm the App Store Connect and Play names match "OR HuntPlan" |
| Bundle ID / package | `com.mwelectric.orhuntplan` (`app.json:20,30`) | pass |
| Version / build / versionCode | 2.1.5 / 159 / 138 (`app.json:5,21,31`); `oregon/ANDROID_GOOGLE_PLAY_NOTES.txt:7` still says 121 | needs Joe — versionCode must be above every code already uploaded to Play |
| Data year / version | 2026 / `2026.72-odfw-2025-harvest` (`app.json:37`) | pass for 2026 — **needs Joe**: ODFW adopted the 2027 regulations Sept 18, 2026; refresh before the 2027 application season (`states/or/history/BUILD155_PREMIUM_EXPERIENCE_REPORT.md`, "Not in this build") |

### DATA
| Item | Status | Evidence |
|---|---|---|
| Current year verified | pass (2026) / needs Joe (2027) | above |
| Hunt codes complete | pass per the app's validators (`npm run validate:data` in `app/`, `states/or/*_REPORT.json`); website QA checks a hunt code on every hunt page | `scripts/qa.mjs` |
| Official sources | **fail (website)** — `data/sources/oregon.json` still has 7 placeholder rows "agency homepage; exact document not yet recorded"; the app's own links are real (`data/app/oregon/sources.json` `officialLinks`) | replace the placeholders with exact ODFW documents |
| Source conflicts resolved | needs Joe | none recorded |
| No fabricated or estimated data | **needs Joe** — the nonresident odds text can show "estimated nonresident cap: N tags", worked out as 5%/3%/10% of total tags when no published nonresident figure is loaded (`states/or/plugins/nonResident/index.js:28-35,91-98`). That is an estimate in the master build (CLAUDE.md: never estimate) | decide: keep with its label, or remove in the next Oregon build |

### WEBSITE (test logged out, private window, phone and desktop — spec §105)
| Item | Status | Evidence |
|---|---|---|
| `/apps/oregon/`, `/sources/oregon/`, `/privacy/`, `/privacy-choices/`, `/terms/`, `/support/`, `/delete-account/`, `/disclaimer/` exist | pass (build of 2026-12-23: all present) | `node build.mjs` → `dist/` |
| App's own links `/privacy.html`, `/terms.html`, `/support.html` end on 200 | pass in source (`public/_redirects`; checked by `scripts/qa.mjs` `LEGACY_ROUTES`) | needs Joe after deploy: open each on the live site |
| Privacy policy lists the app | pass — `APPS_COVERED` in `src/states.mjs` | |
| Support email monitored | needs Joe — `SUPPORT_EMAIL` defaults to the developer's Gmail (`site.config.mjs:16`) | |
| HTTPS works | needs Joe — live check after deploy | |
| `npm run qa` | **fail on 2026-12-23** (7 problems, none on a compliance page: `/oregon/map/` and `/idaho/map/` links 404 while the map pages are being built; 5 heading-order a11y warnings) | re-run before submitting |
| **Do not run** `tooling/pc_build/site/publish_privacy.ps1` once the website is live — it deploys a 5-page site to the same Cloudflare project and would replace the website | needs Joe | `publish_privacy.ps1` |

### GOOGLE PLAY
| Item | Status | Evidence |
|---|---|---|
| Store copy | pass — generated `store/oregon/play-*.txt` (real name, species, features, data year) | `scripts/store-package.mjs` |
| Disclaimer + official sources in the description | pass — both in `play-description.txt` (agency-hosted links only) | spec §53, §55 |
| Data Safety | needs Joe — fill from `GOOGLE-PLAY-DATA-SAFETY.md`; RevenueCat rows TO-VERIFY | |
| App Access | pass — no sign-in; notes in `store/oregon/review-notes-play.txt` | `REVIEWER-ACCESS.md` |
| Ads declaration | pass — no ads SDK | lockfile |
| Government-information declaration | needs Joe — answer "not a government app"; verify the current form | |
| Content rating | needs Joe — questionnaire (hunting reference content) | |
| Target audience | needs Joe — adults; not directed to children (`privacy.html:93`) | |
| Billing | **fail** — Android RevenueCat public key empty (`states/or/data/purchasesAndroid.json:2`); Play products `orhuntplan_pro_monthly` / `_yearly` must exist and be attached in RevenueCat | |
| Target SDK | needs Joe — 36 from Expo SDK 55 / React Native 0.83.6 defaults (no override); confirm in the AAB and against Play's current requirement | app-audit.json `android.targetSdk` |
| 16 KB page size | needs Joe — NDK 27.1.12297006, `expo.useLegacyPackaging=false`; check the AAB in Play Console → App bundle explorer, or `zipalign -c -P 16` / ELF check, and run on a 16 KB emulator | app-audit.json |
| Signing | needs Joe — EAS-managed key (`tooling/pc_build/android/build_android_play.ps1:6`); confirm Play App Signing on and EAS key = upload key. No keystore in either repo (checked) | |
| AAB | pass — `eas build --platform android --profile production` (`app/package.json:15,22`) | |
| Permissions | **needs Joe** — expected manifest (SDK 55 template, no `android.permissions`/`blockedPermissions` in `states/or/app.json`): INTERNET, SYSTEM_ALERT_WINDOW, VIBRATE, READ/WRITE_EXTERNAL_STORAGE (≤ SDK 32) + library permissions. No code uses overlay or storage. Read the merged manifest; consider `"blockedPermissions"` for SYSTEM_ALERT_WINDOW and the two storage permissions in `states/or/app.json` | app-audit.json |
| Testing track | needs Joe — closed testing used before (`oregon/ANDROID_CLOSED_TEST_BUILD_STEPS.md`); check this account's current production-access requirement in Play Console | spec §68 |
| Privacy Policy URL / deletion URL entered | needs Joe — `store/oregon/urls.json` | |

### APPLE
| Item | Status | Evidence |
|---|---|---|
| Privacy URL / Support URL / Marketing URL | needs Joe — enter from `store/oregon/README.md` | |
| App Privacy answers | needs Joe — from `APPLE-APP-PRIVACY.md` (RevenueCat rows TO-VERIFY) | |
| Account deletion | pass — no accounts in the app; data is on the device | `PLATFORM_PLAN.md:58` |
| Sign in with Apple | pass — not applicable (no sign-in) | |
| Privacy manifest | needs Joe — no `ios.privacyManifests`; RN aggregates Required Reason APIs; run Xcode privacy report on the archive | `APPLE-APP-PRIVACY.md` §C |
| Reviewer access | needs Joe — sandbox purchase on the submitted build; no code to give (`OREGON2026` is gone) | `REVIEWER-ACCESS.md` |
| Subscription information in the app | pass — plan names, store price, renewal and cancel text, Restore, Privacy/Terms/Support + Apple EULA links (`app/App.js:4060-4101`) | spec §61 |
| Store metadata | pass (generated `store/oregon/app-store-*.txt`); screenshots/icon needs Joe | |
| Export compliance | pass — `ITSAppUsesNonExemptEncryption` false (`app.json:22`) | |

### REVENUECAT
| Item | Status |
|---|---|
| Products (`orhuntplan_pro_monthly`, `orhuntplan_pro_yearly`) in App Store Connect / Play / RevenueCat | needs Joe (iOS presumably exists — shipped to TestFlight; Play: not set up) |
| Packages / offering | needs Joe — app matches by product ID, then `$rc_monthly`/`$rc_annual` (`app/App.js:3196-3210`) |
| Entitlement `pro` (alias `OR Hunt Plan Pro`) | needs Joe — attached to both products; the website maps `pro` → Oregon (`functions/_lib/entitlements.js:39`) |
| Test purchase + restore | needs Joe (device) |
| Cross-platform access (app Pro unlocks the website) | **fail** — needs an app release with "Use my Pro on the website" (website side: `functions/api/link-app.js`); not in build 159 |

### QA (app, on device — Joe's PC/phone)
| Item | Status |
|---|---|
| Purchase · Restore · reinstall restore | needs Joe |
| Save hunt · target hunt · My Plan | pass per app QA reports (`states/or/BUILD156_QA_RESULTS.json`); re-run on the submitted build |
| Hunt codes searchable · sources and disclaimer in the app | pass — footer "Not affiliated with ODFW" and data-honesty lines on Home, My Plan, map unit page, Find Hunts, Guide, More (`app/App.js:5867-5875`); "Official Oregon regulations" in More (`:6579`) |
| Third-party notices | pass — `store/oregon/third-party-notices-check.md` |
| No placeholders | pass for Oregon |
| Login · logout · delete account | not applicable to the app (website only) |

---

## ID HuntPlan (Idaho)

Same shared core as Oregon, so every Oregon **pass** that comes from `app/` applies, except where listed. Idaho
items that differ:

| Area | Item | Status | Evidence |
|---|---|---|---|
| Identity | Bundle ID / package `com.mwelectric.idhuntplan` | **needs Joe** — proposed, not registered | `states/id/app.json:2` |
| Identity | EAS project | **fail** — none (`extra.eas` missing) | `states/id/app.json:34-36` |
| Identity | App Store Connect app | **fail** — `NEEDS_JOE_IDAHO_APP_STORE_CONNECT_APP_ID` | `states/id/eas.json:45` |
| Identity | Version 1.0.0 (1) | needs Joe — placeholders until the first build | |
| Data | Data year 2026 (`id-2026.1-step5`), 800/800 IDFG lines identical on 2026-12-23 | pass | `states/id/SAMENESS.md` §1 |
| Data | Official sources (website) | **fail** — `data/sources/idaho.json` has 7 placeholder rows | |
| Billing | RevenueCat iOS / Android keys | **fail** — both empty | `states/id/src/pack/identity.js:35`; `states/id/data/purchasesAndroid.json:2` |
| Billing | Products `idhuntplan_pro_monthly` / `_yearly` | needs Joe — proposed names | `identity.js:32` |
| Billing | Entitlement ID | **needs Joe** — Idaho checks `pro`, the same ID as Oregon; the website maps `pro` to Oregon. In the same RevenueCat project, Idaho buyers would unlock Oregon on the website. Use a distinct Idaho entitlement (or a separate RevenueCat project) and add it to `APP_ENTITLEMENTS` | `functions/_lib/entitlements.js:39` |
| Store copy | Listing text | pass — generated `store/idaho/` (no points, no projections claimed) | |
| App accuracy | Paywall list | **fail** — shared paywall promises "projected 2027 draw odds" and "Youth and mentor point planning"; Idaho has neither (`app/App.js:4081`; `data/app/idaho/sources.json` "No 2027 projection") | core change |
| App accuracy | Core Oregon wording | **fail** — `states/id/SAMENESS.md` §7 core items (e.g. "Public land 0%" bar on every Idaho hunt page, "OR" in the top bar) | core change |
| App accuracy | Report Issue email subject "OR Hunt Plan" | **fail** | `app/App.js:5182` |
| Assets | Icon / splash | **fail** — temporary (Oregon art with the Idaho outline) | `states/id/src/pack/identity.js:22` |
| Notices | Idaho map data attribution (IDFG GIS) | **fail** — `app/THIRD_PARTY_NOTICES.md` names ODFW only | `store/idaho/third-party-notices-check.md` |
| Videos | none (`recapConfig.json` empty) | pass — no Cloudflare video requests to disclose | |
| Website | Privacy policy covers ID HuntPlan | pass on the website (`APPS_COVERED`); the published Dec 3 policy covers OR HuntPlan only — the website must be live first | |

---

## New Mexico

No app pack in the app repo, no verified data, website shows **Data Coming Soon**. Nothing to submit.
`store/new-mexico/README.md` says so.

## Sign-off

| App | Store | Ready? | Checked by | Date |
|---|---|---|---|---|
| OR HuntPlan | Apple | | | |
| OR HuntPlan | Google Play | | | |
| ID HuntPlan | Apple | | | |
| ID HuntPlan | Google Play | | | |
