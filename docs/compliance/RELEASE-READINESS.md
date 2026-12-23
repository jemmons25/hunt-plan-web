# Release readiness checklist (spec §62, §69, §73)

A state app may be marked **READY FOR STORE SUBMISSION** only when every line for that state and store is ✅ with evidence (date, who, link/screenshot). **Passing this list does not guarantee approval** — it removes known problems.

Copy the block below once per state (Oregon, Idaho, New Mexico, …) and per release. Store-specific values come from `store/<state>/README.md` and `urls.json`.

Policy-sensitive items (target SDK, 16 KB page size, declarations, renewal wording) must be re-checked against current official docs — verify in Play Console / App Store Connect before submission (policies change). Record the check in `POLICY-VERIFICATION.md`.

---

## State: ______  · Release version: ______ · Date: ______

### Identity
| Item | Value |
|---|---|
| App name (Play / App Store) | |
| Android package ID / iOS bundle ID | |
| Version / version code / build number | |
| Data year | (must match `dataYear` in `src/states.mjs`) |

### DATA
- ☐ Current data year verified against official sources (`node scripts/validate-data.mjs` clean)
- ☐ Hunt codes complete for the year
- ☐ `data/sources/<state>.json` lists exact official documents (not just the agency homepage)
- ☐ All source conflicts resolved with notes
- ☐ No fabricated, estimated or sample data in `data/`

### WEBSITE (test logged out, private window, on phone and desktop — spec §105)
- ☐ `/apps/<state>/` landing page — 200, HTTPS, correct title
- ☐ `/sources/<state>/` — 200
- ☐ `/privacy/` — 200, lists this app under "Apps covered"
- ☐ `/delete-account/` — 200, explains steps, what's deleted, what's retained, and that cancelling a subscription is separate
- ☐ `/support/` — 200, real monitored email
- ☐ `/terms/` — 200
- ☐ No redirect to login or homepage on any of the above; unknown URLs return 404 (no `_redirects` catch-all)
- ☐ `npm run qa` passes

### GOOGLE PLAY
- ☐ Store copy pasted from `store/<state>/play-*.txt`
- ☐ Description contains the government non-affiliation **disclaimer** and **official sources** block (spec §53, §55)
- ☐ Data Safety matches `GOOGLE-PLAY-DATA-SAFETY.md` **and the audited build**
- ☐ App Access: reviewer instructions + credentials entered (`REVIEWER-ACCESS.md`)
- ☐ Government-information / government app declaration answered (HuntPlan is **not** a government app)
- ☐ Ads declaration (expected "No ads" — confirm build)
- ☐ Content rating questionnaire
- ☐ Target audience (adults; not directed to children — confirm)
- ☐ Billing: Google Play products created, attached in RevenueCat
- ☐ **Target SDK** = ____ (current Play requirement checked on ____ : ____)
- ☐ **16 KB page size:** all native/NDK libraries (incl. SDKs) checked compatible; tested on a 16 KB device/emulator
- ☐ Signed with upload key; Play App Signing enabled; keystore NOT in the repo
- ☐ Release built as `.aab`
- ☐ Permissions: only what's needed; location (if any) foreground/approximate where possible, with disclosure
- ☐ Testing track requirements for this developer account met (internal/closed testing, tester counts/days if required — check Play Console)
- ☐ Account deletion URL entered in Data Safety: `<SITE_URL>/delete-account/`
- ☐ Privacy Policy URL entered: `<SITE_URL>/privacy/`

### APPLE
- ☐ Privacy Policy URL, Support URL, Marketing URL entered
- ☐ App Privacy answers match `APPLE-APP-PRIVACY.md` **and the audited build**
- ☐ In-app account deletion works (not just a link to email)
- ☐ `PrivacyInfo.xcprivacy` complete; third-party SDK manifests present
- ☐ Demo account in App Review Information works (`REVIEWER-ACCESS.md`)
- ☐ Subscription info: name, length, price shown before purchase; Terms + Privacy links in app and metadata
- ☐ Sign in with Apple evaluated if any third-party login is offered (spec §71)
- ☐ Store metadata: description (`app-store-description.txt`), subtitle, keywords, screenshots, icon — no placeholder content

### REVENUECAT
- ☐ Products exist in each store and in RevenueCat
- ☐ Packages in the current offering
- ☐ Offerings: `default` is Current
- ☐ Entitlements: `state_<slug>` and `all_states` attached correctly
- ☐ Sandbox test purchase succeeded
- ☐ Cross-platform access: web purchase unlocks app and vice versa
- ☐ Webhook test event returns 200

### QA
- ☐ Login · ☐ Logout · ☐ Password reset email arrives
- ☐ Purchase · ☐ Restore / access after reinstall
- ☐ Save hunt · ☐ Compare
- ☐ Hunt codes searchable · ☐ Sources reachable in-app with data year and disclaimer (spec §56)
- ☐ Strategy output sensible (no points shown for Idaho / New Mexico)
- ☐ Delete account removes data and signs out
- ☐ Mobile layout OK
- ☐ No placeholders, "lorem", TODO or fake data anywhere visible

### Sign-off
| Store | Ready? | Checked by | Date |
|---|---|---|---|
| Google Play | | | |
| Apple | | | |

**Current status (2026-12-23):** Oregon, Idaho, New Mexico — **NOT READY**: no verified data year loaded, mobile app builds not audited, RevenueCat not configured, support email/legal entity unconfirmed.
