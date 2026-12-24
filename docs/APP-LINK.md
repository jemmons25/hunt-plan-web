# App subscribers on the website ("Use my Pro on the website")

The shipped apps have **no accounts**. OR HuntPlan calls `Purchases.configure({ apiKey })` with no `appUserID`
(`app/App.js`), so RevenueCat gives every install an anonymous customer: `$RCAnonymousID:<32 lowercase hex>`.
Pro is the entitlement `pro` (aliases `pro`, `OR Hunt Plan Pro`; products `orhuntplan_pro_monthly`,
`orhuntplan_pro_yearly`), which the website maps to Oregon (`functions/_lib/entitlements.js` `APP_ENTITLEMENTS`).
The website has accounts; its own RevenueCat customer is the HuntPlan user id.

Linking connects the two: a website account's access = its own RevenueCat customer **∪** every app customer linked
to it in `app_links`.

## URL contract (what the app must open)

```
https://hunt-plan.pages.dev/link/#rc=<appUserId>&s=<state>
```

| Part | Value |
|---|---|
| origin | the website (`HUNT_PLAN_URLS.marketing` origin; change with the custom domain) |
| path | `/link/` (trailing slash) |
| `rc` | `await Purchases.getAppUserID()` — must match `^\$RCAnonymousID:[0-9a-f]{32}$`. URL-encode it (`encodeURIComponent`, `$`→`%24`, `:`→`%3A`); the page also accepts it unencoded. |
| `s` | the state pack: slug `oregon` or postal code `OR` (case-insensitive). Optional; used for labels only. |

* It **must be in the fragment** (`#…`), never the query string: browsers never send the fragment to the server, to
  logs or in a `Referer`. The page removes it from the address bar immediately.
* Open it in the system browser (`Linking.openURL`), not an in-app web view, so the user's website sign-in is used.
* Suggested button (Pro active only), e.g. on the Subscription / App Info screen: **Use my Pro on the website**.
  Example (React Native):
  ```js
  const id = await Purchases.getAppUserID();
  Linking.openURL(`https://hunt-plan.pages.dev/link/#rc=${encodeURIComponent(id)}&s=OR`);
  ```
* The shipped app (2.1.5 / 159) does not have this button and does not show its RevenueCat ID anywhere (App / Data
  Info shows version, build and data version only), so there is **no paste-your-ID "restore on the web" form**:
  linking needs an app update. The app must not change `Purchases.configure` (no `logIn`), or existing subscribers
  move to a new customer ID.

## Flow

1. `/link/` (`src/link-pages.mjs`, `public/js/link.js`, noindex) reads `rc`/`s`, strips the fragment
   (`history.replaceState`). Only an in-page anchor without `rc=` is left alone. A new link opened in the same tab
   (`hashchange`) is handled too.
2. Signed out → "Sign in" / "Create a free account" (`/account/?next=/link/`). The ID waits in `sessionStorage`
   (this tab only, max 30 minutes) and is removed the moment it is sent.
3. Signed in → `POST /api/link-app {appUserId, state}` (one tap: it runs on arrival).
4. The API checks the ID's shape, asks RevenueCat `GET /v1/subscribers/{id}` with the secret key, and links only if
   that customer has an **active** entitlement that unlocks a state now. The link is then **kept** even when the
   subscription lapses, so a renewal unlocks again with no action.

## API (`functions/api/link-app.js`)

| Method | Body | Result |
|---|---|---|
| GET | – | `{ links: AppLink[] }` |
| POST | `{ appUserId, state? }` | 201 new / 200 already linked: `{ ok, link, moved, alreadyLinked, access }`; 400 `invalid_id`; 409 `not_active`; 409 `too_many` (10 per account); 429 `rate_limited` (10/h per account, 30/h per IP); 502 `upstream`; 503 `unconfigured` |
| DELETE | `{ ref }` or `?ref=` | `{ ok, access }`; 404 `not_found` |

`AppLink = { ref, idEnding, state, stateName, appName, platform: ios|android|web|other|null, store, active, plan, linkedAt, lastCheckedAt }`.
The full RevenueCat ID is never sent back to a browser: `ref` = first 16 hex of SHA-256 of the ID, `idEnding` = its
last 6 characters. `GET /api/me` also returns `appLinks`. Session required; POST/DELETE are same-origin only (CSRF
middleware) and JSON only.

## Rules

* **Only anonymous app IDs** can be linked. A website user's own App User ID is a UUID; accepting any ID would let
  one account claim another account's web subscription.
* **One account per app ID** (`app_links.rc_app_user_id` is the primary key). Linking it from another account
  **moves** it (the ID itself is the proof of ownership); the old account's cached access is dropped at once. The
  response never names the other account.
* **Entitlement checks** — `/api/me`, `/api/entitlements`, `/api/hunts`, `/api/hunt` all go through `getAccess` →
  `refreshEntitlements`, which reads the own customer and every linked customer, merges them (`mergeEntitlements`:
  longest-lasting copy of each entitlement wins), writes `entitlement_cache` and each link's `active`/`plan`/
  `last_checked_at`. RevenueCat down → the cached union is used (nothing taken away). Unlinking clears the cache
  first, so an outage can't keep an unlinked purchase unlocked.
* **Webhook** (`/api/revenuecat/webhook`): an event naming a linked `$RCAnonymousID` refreshes the account it is
  linked to (entitlements are re-read from the API, never trusted from the payload). A `TRANSFER` away from a linked
  app ID (the app's **Restore Purchases** after a reinstall moves the purchase to the new install's anonymous ID)
  adds the `transferred_to` anonymous IDs to the same account, unless another account already linked them; the old
  link stays and shows "Not active". Without this, every reinstall would silently relock the website.
* **Account deletion** deletes `app_links` rows (explicitly and by `ON DELETE CASCADE`) and deletes only the
  website's own RevenueCat customer. `deleteSubscriber` refuses `$RCAnonymousID:` IDs (`'skipped'`): the app
  customer holds the subscription on the phone.
* RevenueCat's v1 `GET /subscribers/{id}` creates an empty customer for an unknown ID. Only well-formed IDs reach
  it and the endpoint is rate-limited, so at worst a few empty customers appear in the dashboard.

## Setup

* `migrations/0002_app_links.sql` → `npm run db:migrate:remote` (Joe's step on deploy).
* `REVENUECAT_SECRET_KEY` must be a secret key of the **same RevenueCat project as the app** (the project that
  holds the `pro` entitlement), or every lookup finds an empty customer and links answer `not_active`.
* The webhook must be configured in that project (`REVENUECAT_WEBHOOK_AUTH`) for lapses/renewals/transfers to show
  within seconds; without it they show within the 5-minute cache.

## Privacy-policy wording (for the legal pages)

> **Linking an app subscription.** If you tap “Use my Pro on the website” in a HuntPlan app, the app opens our
> website with the anonymous purchase identifier our subscription provider (RevenueCat) assigned to your app
> install. It is passed in the part of the web address that is not sent to our servers' logs, and we receive it only
> when you are signed in and choose to link it. We store it with your website account, together with the app store
> (Apple or Google), the state, when you linked it and whether the subscription was active when we last checked,
> so that your app subscription also unlocks the website. We ask RevenueCat about that identifier only to check the
> subscription's status. You can unlink it at any time under Account → Apps linked; deleting your website account
> deletes the link. Unlinking or deleting your website account does not cancel or change your subscription in the
> app; manage that with Apple or Google.

The data-collection table should list "App purchase identifier (RevenueCat anonymous ID), linked by the user —
purpose: unlock the website for app subscribers — retention: until unlinked or the account is deleted".
