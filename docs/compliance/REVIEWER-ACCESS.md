# Reviewer access (spec §63, §70, §72)

Google and Apple reviewers must be able to reach every paid feature. A reviewer who cannot get in is one of the most
common rejection reasons. This page says how a reviewer reaches **Pro** in each app **as the source stands today**
(app repo `jemmons25/ORHUNTPLAN`, `multi-state`, commit `b34c357`, audited 2026-12-23; evidence in
`docs/compliance/app-audit.json`). Ready-to-paste text is generated per app: `store/<state>/review-notes-apple.txt`
and `review-notes-play.txt`.

## Flag: the support code `OREGON2026`

- **It is not in the shipped build.** OR HuntPlan 2.1.5 (159) has no support or promo unlock code. Build 159's
  `states/or/data/remoteConfig.json` has no code, and the app deletes any unlock an older build left behind:
  `app/App.js:3094-3096` ("Pro now comes only from the store subscription").
- Older builds shipped `OREGON2026` (expiring 2026-12-31) inside `data/remoteConfig.json`, where anyone could extract
  it (`states/or/history/BUILD155_PREMIUM_EXPERIENCE_REPORT.md:176`). `app/platform/PLATFORM_PLAN.md:68` still lists
  "Removing the bundled support code OREGON2026" as an open decision — **Joe: mark it done**; the code is gone.
- **Do not give `OREGON2026` to a reviewer.** It does nothing in build 159, and a reviewer who types a code that
  fails will reject the app.
- **Do not add a reviewer code or bypass back** (spec §72). Reviewers use the stores' own test purchasing, below.
- The Idaho app has no code either (`states/id/data/remoteConfig.json`).

## How a reviewer reaches Pro

The apps have **no accounts and no sign-in** (`app/platform/PLATFORM_PLAN.md:58`; the code never calls RevenueCat
`logIn`). So there is no demo account to create. Free features need nothing. Pro is an auto-renewing subscription
bought through RevenueCat (`app/App.js:3146-3153,3289`).

| App / store | Reviewer path to Pro | Works today? |
|---|---|---|
| OR HuntPlan · Apple | More tab → **Get OR HuntPlan Pro** → **Continue with Monthly Pro**. Apple's review purchases run in the sandbox (**TO-VERIFY** current App Review practice). "Already subscribed? Restore Purchases" is on the same screen (`app/App.js:4092-4094`). | **needs Joe** — the iOS key is set (`states/or/src/pack/identity.js:23`); confirm `orhuntplan_pro_monthly` / `_yearly` are "Ready to Submit" and attached to the version, and do one sandbox purchase on the build being submitted |
| OR HuntPlan · Google Play | Same path. Play reviewers' purchase behaviour and whether Play wants "App access" instructions for a paywall: **TO-VERIFY** in Play Console help. Add Joe's and the reviewer's test accounts as **license testers** for test purchases. | **fail** — Android purchases are off: `states/or/data/purchasesAndroid.json:2` key is empty, and the paywall says "Subscriptions are not available in this version of the app yet." (`app/App.js:3134-3138`) |
| ID HuntPlan · both | Same path once set up | **fail** — no RevenueCat keys (`states/id/src/pack/identity.js:35`, `states/id/data/purchasesAndroid.json:2`), no products, no App Store app |

Optional, if a reviewer cannot buy: Apple **offer codes** are supported in the app (`Purchases.presentCodeRedemptionSheet`,
`app/App.js:3329-3330`; iOS only: More → Get OR HuntPlan Pro → **Redeem App Store Promo Code**, `app/App.js:4096-4101`), and Google Play has subscription promo codes. Both are store
features, not app code, so they give normal Pro with no special path. **TO-VERIFY** that each store currently allows
giving such a code to its reviewers before relying on it.

## Before every submission

- ☐ On the exact build being submitted: buy Monthly Pro with a sandbox / license-tester account → Pro unlocks
- ☐ Delete and reinstall → **Restore Purchases** brings Pro back
- ☐ Products exist with the exact IDs in `store/<state>/urls.json` → `revenueCat.products`, attached to the version (Apple) / active (Play)
- ☐ RevenueCat: the entitlement the app checks (`pro`, aliases in `identity.js`) is attached to both products; the offering is Current
- ☐ The state being reviewed has real data (data year in `store/<state>/README.md`)
- ☐ Review notes pasted from `store/<state>/review-notes-*.txt`, menu names re-read on the build
- ☐ No code, password or account is mentioned in the notes (there is none to give)

## Website reviewer account (only when an app links to the website)

The website has accounts (`/account/`). An app reviewer needs one only after an app version ships
"Use my Pro on the website" (`functions/api/link-app.js`), or if a store reviewer is asked to test web purchases.
Then:

1. On the live site, `/account/` → create an account with an inbox you control (e.g. `review@<your-domain>`), a long
   password kept in your password manager, no MFA or email approval.
2. RevenueCat → Customers → that account's user id → **Grant promotional entitlement** `all_states` → longest
   duration. Normal paid access: no admin rights, no special code path, no fake data.
3. Before each submission: sign in on a fresh private window; check the grant has not expired and the account still exists.

Credentials live only in the password manager and the two consoles. **Never** commit them to this repo.
(Exact console field names: verify in Play Console / App Store Connect before submission — policies change.)
