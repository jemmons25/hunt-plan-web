# Google Play Data Safety matrix (spec §48)

Use this to fill **Play Console → App content → Data safety** for each HuntPlan Android app. The Play form must match (1) what the app build actually does, (2) the Privacy Policy, and (3) what every SDK in the build does. **Never guess.**

> **Status:** rows marked **WEB/BACKEND** are filled in from `docs/ARCHITECTURE.md` and `migrations/0001_init.sql` (the HuntPlan account, API and database). Rows marked **TO-AUDIT** are templates — the Android app source code was not provided, so its SDKs, permissions and behavior are unknown. **Audit the app build before submitting.**
>
> Play's category names, the meaning of "shared" (service providers are typically excluded) and "ephemeral" are from general knowledge, not verified from this environment — verify in Play Console before submission (policies change). Have an attorney review the final answers together with the Privacy Policy.

Applicable apps: HuntPlan Oregon, HuntPlan Idaho, HuntPlan New Mexico (add each new state app).

## A. HuntPlan services (WEB/BACKEND — confirm the app uses the same API)

| Service | Data type (Play category) | Collected? | Shared? | Required / optional | Purpose | Linked to user? | Ephemeral? | Encrypted in transit? | User can delete? |
|---|---|---|---|---|---|---|---|---|---|
| HuntPlan account | Personal info → **Email address** | Yes | No (stored in HuntPlan's Cloudflare D1 database) | Required to create an account | Account management, app functionality, password reset | Yes | No | Yes (HTTPS) | Yes — in-app delete + `/delete-account/` (hard delete, `POST /api/account/delete`) |
| HuntPlan account | Personal info → **User IDs** (HuntPlan account id, a random UUID) | Yes | Sent to RevenueCat as App User ID (processor) | Required | Account management, entitling purchases across devices | Yes | No | Yes | Yes |
| HuntPlan account | Password | Stored only as a salted PBKDF2 **hash**; Play has no "password" category — record under Account management in your notes | No | Required | Authentication | Yes | No | Yes | Yes |
| Hunter profiles | Personal info → **Name** (profile name the user types, may be a family member) — *decide with attorney whether to declare as Name or "Other info"* | Yes | No | Optional (user chooses what to enter) | App functionality (multi-hunter planning) | Yes | No | Yes | Yes |
| Hunter profiles | Personal info → **Other info** (residency, home state, preference points per species, preferences) | Yes | No | Optional | App functionality (draw strategy) | Yes | No | Yes | Yes |
| Saved hunts, notes, Five-Year plans | App activity → **Other user-generated content** | Yes | No | Optional | App functionality | Yes | No | Yes | Yes |
| Report incorrect data | App activity → **Other user-generated content** (issue, explanation, source link) + Personal info → **Email address** if supplied | Yes, when user submits | No | Optional | Data accuracy, support follow-up | Yes if signed in or email given | No | Yes | Yes — deleted with the account (`ON DELETE CASCADE`); anonymous reports by email on request to support |
| Sessions | (session token stored as a hash, expiry time) — not a separate Play data type; covered by account management | Yes | No | Required while signed in | Security, keeping you signed in | Yes | No (expires) | Yes | Yes |
| Rate limiting | Hashed client identifier (raw IP not stored) — confirm whether Play treats this as collected | Yes (hashed) | No | Required | Security / fraud prevention | No | Short window | Yes | Expires automatically |

## B. Processors / third-party services

| Service | Data type | Collected? | Shared? | Required / optional | Purpose | Linked? | Ephemeral? | Encrypted in transit? | Deletion | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| RevenueCat | Financial info → **Purchase history**; User IDs (App User ID) | Yes | Processor on HuntPlan's behalf — verify whether Play counts this as "shared" | Required to buy | Purchases, entitlements | Yes | No | Yes | RevenueCat customer deletion — **TO DO:** confirm account deletion also deletes/anonymizes the RevenueCat customer (API engineer: check `functions/api/account/`) | Check RevenueCat's own Data Safety guidance for the SDK version used |
| Google Play Billing | Purchase history (handled by Google) | Via Google | Google | Required to buy in-app | Payments | Yes | No | Yes | Google account controls | HuntPlan never sees card numbers |
| Cloudflare (hosting, Pages Functions, D1) | IP address, user agent in request logs | Yes (infrastructure logs) | Processor | Required | Delivering the service, security | Not linked to account by HuntPlan | Logs retained per Cloudflare plan — **verify retention** | Yes | n/a | Verify whether IP must be declared (e.g. as approximate location / device IDs) |
| Email provider (not chosen yet) | Email address, reset email content | Yes when a reset is requested | Processor | Required for password reset | Account management | Yes | Per provider | Yes | Per provider | Fill in once `EMAIL_API_KEY` provider is chosen |

## C. App SDK rows (TO-AUDIT — audit the app build before submitting)

| SDK / feature in the Android app | Data types | Collected? | Shared? | Required? | Purpose | Linked? | Ephemeral? | Encrypted? | Deletion | Evidence (file/version) |
|---|---|---|---|---|---|---|---|---|---|---|
| RevenueCat Android SDK (version: ?) | TO-AUDIT | | | | | | | | | |
| Google Play Billing library (version: ?) | TO-AUDIT | | | | | | | | | |
| Analytics SDK (Firebase/other?) | TO-AUDIT — none on the website | | | | | | | | | |
| Crash reporting (Crashlytics/Sentry/other?) | TO-AUDIT | | | | | | | | | |
| Maps SDK (Google Maps/Mapbox?) | TO-AUDIT | | | | | | | | | |
| Location permission (precise/approximate, foreground/background) | TO-AUDIT | | | | | | | | | |
| Push notifications (FCM?) | TO-AUDIT — device push token | | | | | | | | | |
| Ads SDK | TO-AUDIT — expected none; declare "No ads" only if true | | | | | | | | | |
| WebView loading huntplan site | Inherits section A/B | | | | | | | | | |
| Any other dependency in `build.gradle` | TO-AUDIT | | | | | | | | | |

## D. Form-level answers (fill per app after the audit)

| Question | Answer | Basis |
|---|---|---|
| Does the app collect or share any required user data types? | Yes (email, user ID, purchase history at minimum) | Section A/B |
| Is all user data encrypted in transit? | Yes for HuntPlan API (HTTPS only) — **confirm every SDK** | `_headers` HSTS, Cloudflare TLS |
| Do you provide a way for users to request deletion? | Yes — in-app path + `https://<SITE_URL>/delete-account/` | spec §51 |
| Website account deletion URL | `<SITE_URL>/delete-account/` (see `store/<state>/urls.json`) | |
| Independent security review | Not done | — |

**Notes:** the website loads fonts from Google Fonts (browser sends IP to Google). That's the website, not the app — make sure the Privacy Policy covers it; it matters for the app only if the app embeds the website.
