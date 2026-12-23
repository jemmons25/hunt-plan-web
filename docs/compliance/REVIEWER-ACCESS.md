# Reviewer access (spec §63, §70, §72)

Google and Apple reviewers must be able to sign in and see the paid features. A broken reviewer account is one of the most common reasons for rejection.

## Set up the reviewer account (once)

1. On the live site, `/account/` → create an account with a dedicated address, e.g. `review@<your-domain>` (an inbox you control). Use a long password stored in your password manager.
2. Don't turn on anything that needs a code sent to you (no MFA/email approval for this account).
3. Copy its **HuntPlan user id** (shown on the Account page).
4. RevenueCat → **Customers** → search that id → **Grant promotional entitlement** → `all_states` → longest duration available. This gives normal paid access — no admin powers, no special code path, no fake data.
5. Sign in on a phone with the Android and iOS app to confirm the states show **Included**.

Never give the reviewer account admin rights, and never add a "reviewer bypass" in code.

## Before every submission

- ☐ Sign in with the reviewer credentials on a fresh device/private window
- ☐ Promotional entitlement not expired (check RevenueCat → Customers)
- ☐ Password not changed since you entered it in the consoles
- ☐ The state being reviewed has real data (not "Data Coming Soon")
- ☐ Account not deleted by a previous test (re-create + re-grant if it was)

## Text for Play Console → App content → App access

> All or some functionality is restricted. Sign in with:
> Username: `review@…` · Password: `…`
> 1. Open the app and tap **Sign in**. 2. Enter the credentials above. 3. The account has an active all-states subscription, so all hunt data, strategy, saved hunts, comparison and the Five-Year Planner are unlocked. No verification code is required. Official sources and the independent-service disclaimer are under **Sources**. Account deletion: **Account → Delete account**, or `<SITE_URL>/delete-account/`.

## Text for App Store Connect → App Review Information

> Demo account: `review@…` / `…` (sign-in required; no MFA). The account has a promotional subscription that unlocks all paid features. HuntPlan is an independent planning service and is not affiliated with any wildlife agency; official agency sources are listed in-app under Sources and at `<SITE_URL>/sources/`. In-app purchases can be tested with a sandbox account. Account deletion: Account → Delete account.

(Adjust the menu names to match the real app screens — audit the app build before submitting. Exact console field names: verify in Play Console / App Store Connect before submission (policies change).)

## Where credentials live
Only in your password manager and the two consoles. **Never** commit them to this repo.
