# HuntPlan RevenueCat guide

RevenueCat decides **who has access to which state**. Apple, Google and web billing take the money; RevenueCat turns every valid purchase into the same *entitlements*; the HuntPlan website reads those entitlements.

> RevenueCat changes its dashboard and SDKs. Before setting this up or releasing, check the current RevenueCat docs (Web Billing, webhooks, API v2). Nothing below was verified against the live dashboard from this environment.
>
> **Audit first (spec §30):** if a RevenueCat project already exists for the HuntPlan apps, write down its existing products, entitlements and App User ID behavior **before** changing anything. Don't rename production identifiers that live customers already have — map them in `functions/_lib/entitlements.js` instead.

---

## Part A — What the code does

- **One customer ID everywhere.** RevenueCat *App User ID* = the HuntPlan account `id` (from `/api/me`). The web, iOS and Android apps must all log in to RevenueCat with that same ID after the user signs in — never an anonymous per-device ID once signed in. The customer, not the device, owns access.
- **Entitlements, not product IDs.** Code only checks entitlement IDs. Mapping lives in config (`functions/_lib/entitlements.js`):

  | Entitlement ID | Unlocks |
  |---|---|
  | `state_oregon` | Oregon paid features |
  | `state_idaho` | Idaho paid features |
  | `state_new_mexico` | New Mexico paid features |
  | `all_states` | every live state, including states added later |
  | `state_<slug_with_underscores>` | future states, e.g. `state_wyoming` |
  | `three_states` | **any 3 states the customer chooses** (Joe, 2026-12-25: $12.99 a year). The choice is saved on the account (`/api/picks`, table `state_picks`), so the same 3 states open in every app and on the website. Picks can be changed freely for 7 days after the first choice and for 7 days after each renewal. |

  Planned prices (Joe, 2026-12-25), set in the stores and RevenueCat, never in code: **any 3 states $12.99/year**
  (`three_states`), **all states $49.99/year** (`all_states`). A western state's own entitlement (`state_alaska`, …)
  opens that state on the website too.

- **Server-side checks.** `GET /api/entitlements` and `/api/hunts` look up the signed-in user's entitlements on the server (using `REVENUECAT_SECRET_KEY`) and only send paid hunt fields for unlocked states. The secret key never reaches the browser.
- **Webhook.** RevenueCat calls `POST /api/revenuecat/webhook` on purchases, renewals, cancellations and expirations. The function rejects any call whose `Authorization` header doesn't equal `REVENUECAT_WEBHOOK_AUTH`, then refreshes that customer's cached access.
- **Pricing page.** `GET /api/offerings` reads the *current offering* from RevenueCat and returns its packages. No prices are hardcoded. With no key set, the page says plans aren't available yet (no fake plans).
- **No key set** → every state shows **Locked**; the site still works.

## Part B — What you must configure in RevenueCat

### 1. Project and apps
RevenueCat dashboard → your HuntPlan project → **Apps**: one app per platform/store app (iOS app per state app or one universal app, Android app(s), and a **Web Billing** app for the website). All in the **same project**, so entitlements are shared.

### 2. Products
Create the subscription products in each store first (App Store Connect, Play Console), and web products in RevenueCat Web Billing (which connects to a Stripe account — verify current setup in RevenueCat's Web Billing docs). Then import/attach each product in RevenueCat → **Product catalog → Products**.

Suggested product naming (pick once, never rename): `huntplan_oregon_annual`, `huntplan_idaho_annual`, `huntplan_new_mexico_annual`, `huntplan_three_states_annual` (attach to `three_states`), `huntplan_all_states_annual`.

### 3. Entitlements
**Product catalog → Entitlements**: create the IDs in the table above **exactly**. Attach products:

| Product | Attach to entitlement(s) |
|---|---|
| Oregon plan (every store) | `state_oregon` |
| Idaho plan | `state_idaho` |
| New Mexico plan | `state_new_mexico` |
| All-states plan | `all_states` |
| A future "2-state bundle" (e.g. OR+ID) | `state_oregon` **and** `state_idaho` |

Multi-state plans work by attaching one product to several entitlements — no code change.

### 4. Offerings and packages
**Product catalog → Offerings**:

- Offering `default` (mark as **Current**) — the website and apps show this.
  - Package `oregon` → Oregon products (iOS, Android, Web)
  - Package `idaho` → Idaho products
  - Package `new_mexico` → New Mexico products
  - Package `all_states` → All-states products
- In each state app you may also create a state-specific offering (e.g. `oregon_app`) with the state package + all-states upsell.

In each package's **metadata** (JSON) add which states it covers, so the Pricing page can label it:

```json
{ "states": ["oregon"] }          // single state
{ "states": "all" }               // all states
```

(`/api/offerings` returns this as `states`. Confirm with the API engineer's implementation in `functions/` if the field name changes.)

### 5. API keys
**Project settings → API keys**:
- **Secret key** (`sk_…`) → Cloudflare secret `REVENUECAT_SECRET_KEY`. Never anywhere else.
- **Public app-specific keys** (iOS `appl_…`, Android `goog_…`, Web Billing `rcb_…`) go in the apps / web client. They are safe to be public.

### 6. Webhook
**Integrations → Webhooks → Add**:
- URL: `https://hunt-plan.pages.dev/api/revenuecat/webhook` (use your custom domain once `SITE_URL` changes)
- Authorization header value: the same random string you set as `REVENUECAT_WEBHOOK_AUTH` in Cloudflare
- Environment: send both production and sandbox events while testing.

### 7. Web purchases (RevenueCat Web Billing)
The website uses RevenueCat's web SDK (`@revenuecat/purchases-js`) with the Web Billing public key, configured with App User ID = HuntPlan user id. Users must be signed in before buying so the purchase lands on their account. Customers manage/cancel web subscriptions from the link in their receipt email / customer portal (verify the current Web Billing management options).

### 8. Mobile purchase rules
Inside the iOS and Android apps, sell through Apple In-App Purchase and Google Play Billing via the RevenueCat SDKs. Do **not** link app users to web checkout unless you've confirmed the current store rules allow it in that country — verify in Play Console / App Store Connect before submission (policies change). A web purchase still unlocks the apps because entitlements follow the account.

## Part C — Testing

1. **Sandbox accounts:** App Store Connect → Users and Access → Sandbox testers; Play Console → License testing (add your Google account). Web Billing: use RevenueCat's sandbox/test mode with Stripe test cards (verify current method in RevenueCat docs).
2. Run through spec §103 and record results in `docs/compliance/RELEASE-READINESS.md`:
   - **Single state:** buy Oregon → Oregon *Included*, Idaho/New Mexico *Locked*. Log out, log in → still included.
   - **Multi-state:** buy all-states → every live state *Included*.
   - **Cross-platform:** buy on web, sign in on phone (and the reverse) → same access.
   - **Expired:** let a sandbox subscription lapse (sandbox renewals are accelerated) → state returns to *Locked*; saved hunts remain.
   - **Upgrade:** single → all-states → access updates.
3. **Customer lookup:** RevenueCat → **Customers** → search the HuntPlan user id (shown on the Account page) to see purchases, entitlements and webhook history. Use this for "I paid but it's locked" support tickets.
4. **Webhook check:** in the webhook settings, *Send test event*; it should succeed (200). A wrong auth value should return 401.

## Reviewer access
See `docs/compliance/REVIEWER-ACCESS.md` — grant the reviewer account a **promotional entitlement** (`all_states`) in RevenueCat → Customers → the reviewer's user id → *Grant entitlement*, and renew it before every submission.
