# Apple App Privacy matrix (spec §49–50)

Use this to fill **App Store Connect → App Privacy** for each HuntPlan iOS app, and to check `PrivacyInfo.xcprivacy`.

> **Status:** **WEB/BACKEND** rows come from `docs/ARCHITECTURE.md` and `migrations/0001_init.sql`. **TO-AUDIT** rows are templates — the iOS app source was not provided. **Audit the app build before submitting** (SDK list, privacy manifests, required-reason APIs, Xcode privacy report).
>
> Apple's category names and definitions (e.g. what counts as "tracking", and data processed only by service providers) are from general knowledge, not verified from this environment — verify in App Store Connect before submission (policies change). Attorney review recommended together with the Privacy Policy.

Applicable apps: HuntPlan Oregon, HuntPlan Idaho, HuntPlan New Mexico (add new state apps).

## A. Categories — HuntPlan services (WEB/BACKEND)

| Apple category → type | Source | Collected? | Linked to identity? | Used for tracking? | Analytics? | App functionality? | Other purposes |
|---|---|---|---|---|---|---|---|
| Contact Info → **Email Address** | HuntPlan account; optional in data reports | Yes | Yes | No | No | Yes | Account management, support (password reset emails via email provider) |
| Contact Info → **Name** | Hunter profile name (optional, user-entered) — *decide with attorney* | Yes, if entered | Yes | No | No | Yes | — |
| Identifiers → **User ID** | HuntPlan account id (UUID), also RevenueCat App User ID | Yes | Yes | No | No | Yes | — |
| Purchases → **Purchase History** | RevenueCat / App Store | Yes | Yes | No | No | Yes | — |
| User Content → **Other User Content** | Saved hunts, notes, Five-Year plans, data-report text | Yes | Yes | No | No | Yes | — |
| Other Data → **Other Data Types** | Residency, home state, preference points | Yes | Yes | No | No | Yes | — |
| Usage Data | No analytics on the website/API | No (backend) — **TO-AUDIT in app** | | | | | |
| Diagnostics | Cloudflare infrastructure logs (IP, user agent) — not linked by HuntPlan | Verify whether declarable | No | No | No | — | Security |
| Location | Not collected by website/API | No (backend) — **TO-AUDIT in app** | | | | | |
| Financial Info → Payment Info | Not collected — Apple handles payment | No | | | | | |
| Contacts, Health, Browsing/Search history, Sensitive Info | Not collected by website/API | No — **TO-AUDIT in app** | | | | | |

**Tracking:** HuntPlan's website/API does no cross-app tracking and has no ads. Answer "No tracking" and omit the App Tracking Transparency prompt **only if the app audit confirms** no SDK tracks.

## B. Third-party services

| Service | Data | Notes |
|---|---|---|
| RevenueCat | App User ID, purchase history, device/OS info used by the SDK | Include in disclosures per RevenueCat's current guidance for the SDK version. Confirm account deletion handles the RevenueCat customer. |
| Apple In-App Purchase | Purchase history | Apple processes payment. |
| Cloudflare | IP address in logs | Hosting/security. |
| Email provider (not chosen) | Email address | Fill in when chosen. |

## C. App SDK rows (TO-AUDIT — audit the app build before submitting)

| SDK / feature | Data types | Linked? | Tracking? | Has own `PrivacyInfo.xcprivacy`? | Signed (if required)? | Required-reason APIs | Evidence |
|---|---|---|---|---|---|---|---|
| RevenueCat iOS SDK (version ?) | TO-AUDIT | | | | | | |
| Analytics SDK? | TO-AUDIT | | | | | | |
| Crash reporting? | TO-AUDIT | | | | | | |
| Maps SDK? | TO-AUDIT | | | | | | |
| Location permission (`NSLocationWhenInUseUsageDescription`?) | TO-AUDIT | | | | | | |
| Push notifications? | TO-AUDIT | | | | | | |
| Sign-in providers (Google/Facebook?) → Sign in with Apple implications (spec §71) | TO-AUDIT | | | | | | |
| Other packages (CocoaPods/SPM list) | TO-AUDIT | | | | | | |

## D. Privacy manifest checklist (per app)

- ☐ App target has `PrivacyInfo.xcprivacy` listing collected data types consistent with section A/C
- ☐ Every required-reason API used (e.g. UserDefaults, file timestamps, system boot time, disk space) has a declared reason
- ☐ Every third-party SDK includes its own manifest (and signature where Apple requires)
- ☐ Xcode → Product → Archive → *Generate Privacy Report* reviewed and matches App Store Connect answers
- ☐ Privacy Policy URL: `<SITE_URL>/privacy/`; account deletion in-app (spec §51)
