# Apple App Privacy matrix (spec §49–50)

Use this to fill **App Store Connect → App Privacy** for each HuntPlan iOS app, and to check the privacy manifest.

> **Basis.** App rows come from an audit of the app source — `jemmons25/ORHUNTPLAN`, branch `multi-state`, commit
> `b34c357`, read 2026-12-23; file:line evidence in `docs/compliance/app-audit.json`. Paths starting `app/` or
> `states/` are in that repo; `npm:<pkg>@<ver>` means the published package of that exact version, read the same day.
>
> **TO-VERIFY** marks what source cannot prove: what the RevenueCat SDK collects by default, the native pods'
> manifests, and Apple's current definitions. Apple's category names and definitions (e.g. "tracking", "linked to
> you", data processed only by service providers) are from general knowledge, **not checked against current Apple
> policy** — verify in App Store Connect before submission (log it in `POLICY-VERIFICATION.md`). Attorney review
> recommended together with the Privacy Policy.

## Apps covered

| App | Bundle ID | Version (build) | App Store app | Status |
|---|---|---|---|---|
| **OR HuntPlan** | `com.mwelectric.orhuntplan` (`states/or/app.json:20`) | 2.1.5 (159) (`states/or/app.json:5,21`) | 6764496918 (`states/or/eas.json:45`) | Shipped to TestFlight; iOS purchases on (public RevenueCat key set, `states/or/src/pack/identity.js:23`) |
| **ID HuntPlan** | `com.mwelectric.idhuntplan` — proposed (`states/id/app.json:2,20`) | 1.0.0 (1) placeholders | **none yet** (`states/id/eas.json:45`) | Not registered; purchases off (`states/id/src/pack/identity.js:35`) |
| New Mexico | — | — | — | No app |

## A. Data categories — app

| Apple category → type | Where it comes from | Collected? | Linked to the user's identity? | Used for tracking? | Analytics? | App functionality? | Apps |
|---|---|---|---|---|---|---|---|
| Purchases → **Purchase History** | RevenueCat SDK `react-native-purchases` 9.15.2 / PurchasesHybridCommon 17.55.1 with StoreKit (`app/App.js:3146-3153,3289,3311`) | **Yes** (by RevenueCat for HuntPlan) | **TO-VERIFY** — tied to RevenueCat's anonymous App User ID (no `logIn`, no name or email); follow RevenueCat's App Privacy guidance for this SDK version | No | No | **Yes** | OR, ID |
| Identifiers → **User ID** / **Device ID** | RevenueCat anonymous App User ID; any device identifier the SDK sends | **TO-VERIFY** (RevenueCat guidance) | TO-VERIFY | No | No | Yes | OR, ID |
| Diagnostics | RevenueCat SDK error reporting, if any | **TO-VERIFY** — HuntPlan's code sends none | | No | | | OR, ID |
| Usage Data | — | **No** — no analytics SDK; the free-description counter is on the device (`app/App.js:146`) | | | | | OR, ID |
| Location | — | **No** — no location module, no `NSLocation*` usage string in `states/*/app.json` | | | | | OR, ID |
| Contact Info → Name | Hunter names typed into the app | **No** — on the device only (AsyncStorage), never sent | | | | | OR, ID |
| User Content → Other | Saved hunts, plans, points, residency | **No** — on the device only | | | | | OR, ID |
| Contact Info → Email | Only if the user writes to support from their own Mail app (`app/App.js:5182`) | **TO-VERIFY** with the attorney whether a user-initiated email must be declared | | No | No | — | OR, ID |
| Financial Info → Payment Info | — | No — Apple handles payment | | | | | OR, ID |
| Contacts, Health & Fitness, Browsing / Search History, Sensitive Info, Photos, Audio | — | **No** | | | | | OR, ID |
| (Network requests for videos) | Cloudflare R2: video list, thumbnails, video files (`app/src/video/RecapVideos.js:48`) | Standard server logs at Cloudflare only; no planning data is sent. **TO-VERIFY** whether Apple requires a declaration | No | No | No | — | **OR only** (`states/id/data/recapConfig.json:2` is empty) |

**Tracking:** the app has no App Tracking Transparency prompt, no IDFA use, and no ads, attribution or analytics
package (lockfile scan, `app/package-lock.json`). Answer "Data not used to track you" **after** confirming RevenueCat's
defaults for this version. No `NSUserTrackingUsageDescription` is needed while that stays true.

## B. Third-party SDKs in the iOS build

| SDK | Version | Data | Own `PrivacyInfo.xcprivacy`? | Required-reason APIs | Evidence |
|---|---|---|---|---|---|
| RevenueCat (`react-native-purchases` → PurchasesHybridCommon → RevenueCat iOS) | 9.15.2 / 17.55.1 / native version **TO-VERIFY** (Podfile.lock of the EAS build) | Purchase history, App User ID; rest TO-VERIFY | **TO-VERIFY** in the pod | TO-VERIFY | `app/package-lock.json:6342`; `npm:react-native-purchases@9.15.2` `RNPurchases.podspec:28` |
| `@react-native-async-storage/async-storage` | 2.2.0 | none (local storage) | **Yes** — `ios/PrivacyInfo.xcprivacy`, no collected data, FileTimestamp `C617.1` | FileTimestamp | `app/package-lock.json:2359`; `npm:…@2.2.0` `RNCAsyncStorage.podspec:18` |
| React Native core (React, cxxreact, boost, glog, RCT-Folly) | 0.83.6 | none | **Yes** (each) | FileTimestamp `C617.1`, UserDefaults `CA92.1`, SystemBootTime `35F9.1` (aggregated into the app manifest at `pod install`) | `npm:react-native@0.83.6` `scripts/cocoapods/privacy_manifest_utils.rb:156-170` |
| `expo-video` (+ `expo-modules-core`, `expo-status-bar`) | 55.0.21 / 55.0.25 / 55.0.6 | streams videos | not in the npm package — **TO-VERIFY** in the Xcode privacy report | TO-VERIFY | `app/package-lock.json:4014,3973,4001` |
| Analytics / crash / ads / maps / push / sign-in SDKs | — | — | — | — | none in the lockfile |

**Sign in with Apple (spec §71):** not applicable — the app has no sign-in of any kind.
**Account deletion (spec §51):** the app has no account; data lives on the device. Apple's in-app deletion rule is
about apps that let users create accounts — **TO-VERIFY** current wording of Guideline 5.1.1(v); re-check before the
"Use my Pro on the website" link ships (it connects the app's purchase to a website account).

## C. Privacy manifest checklist (per app, on the EAS archive)

| Item | OR HuntPlan | ID HuntPlan |
|---|---|---|
| `expo.ios.privacyManifests` in `states/<code>/app.json` | **none** (`states/or/app.json:17-24`) — React Native writes the app manifest at `pod install` | none (`states/id/app.json:18-25`) |
| App manifest lists Required Reason APIs (FileTimestamp, UserDefaults, SystemBootTime from RN + AsyncStorage) | needs Joe — open the archive / EAS build artifacts | needs Joe |
| App manifest `NSPrivacyCollectedDataTypes` consistent with section A (RevenueCat's own manifest may cover purchase data) | needs Joe — TO-VERIFY | needs Joe |
| Every third-party SDK carries its own manifest (and signature where Apple requires) | needs Joe — RevenueCat pod TO-VERIFY | needs Joe |
| Xcode → Archive → **Generate Privacy Report** matches the App Store Connect answers | needs Joe (EAS builds in the cloud: download the archive or run a local `eas build --local` / Xcode archive on a Mac) | needs Joe |
| Export compliance: `ITSAppUsesNonExemptEncryption = false` | pass (`states/or/app.json:22`) | pass (`states/id/app.json:23`) |
| Privacy Policy URL | the app opens `https://hunt-plan.pages.dev/privacy.html` (`identity.js:30`), which redirects to the website's `/privacy/` once it deploys | same (`states/id/src/pack/identity.js:42`) |

## D. Website / HuntPlan accounts (not part of today's apps)

The website's account system (email, hashed password, profiles, saved hunts, data reports, app links) is described
in `GOOGLE-PLAY-DATA-SAFETY.md` section C. It enters an app's App Privacy answers only when an app starts sending
data to HuntPlan's server (the planned app link sends the app's RevenueCat App User ID). Update this file, the
App Store Connect answers and the Privacy Policy **before** that app version is submitted.
