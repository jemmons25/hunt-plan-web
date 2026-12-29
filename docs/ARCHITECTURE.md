# HuntPlan platform architecture (v2 contract)

This file is the contract between the parts of the codebase. Change it only together with every part it describes.

## Tiers

| Tier | What | Where |
|---|---|---|
| Public static | Homepage, states, sources, apps, compliance, legal, support, hunt pages (public fields only) | `build.mjs` → `dist/` (every route is a real `index.html`) |
| App (browser) | Hunt Finder, account, My Access, saved hunts, compare, Five-Year Planner, pricing plans | `public/js/*.js` (ES modules, no bundler) + `public/app.css`, mounted into static pages |
| API (edge) | Auth, sessions, entitlements (RevenueCat), saved hunts, plans, hunt data for paid fields, data reports, account deletion | Cloudflare Pages Functions in `functions/`, D1 database `DB`, migrations in `migrations/` |
| Engine | State-specific draw logic and strategy, pure functions, no I/O | `engine/` (ESM, runs in Node build, browser and Functions) |
| Data | Verified hunt data with source traceability | `data/` JSON + `scripts/` import/validate |

No npm runtime dependencies. Dev-only tooling (wrangler, playwright for QA) is allowed in `devDependencies`. Node 18+. All code is ESM.

## Data model (`data/`)

```
data/
  schema/hunt.schema.json         JSON Schema for one hunt-year record
  sources/<state>.json            source registry for a state (array of Source)
  states/<state>/<year>.json      { state, year, status, verifiedAt, hunts: HuntYear[] }
  CHANGELOG.json                  [{ date, state, year, summary }]
```

A state with no `data/states/<state>/*.json` file has no verified data → every page shows **Data Coming Soon**. Never commit invented, estimated or sample hunts in `data/`. Test fixtures live only under `tests/fixtures/` and are named fixture data.

`Source`: `{ id, state, title, publisher, url, category, year, retrievedAt }` where `category` ∈ `regulations | hunt-codes | draw-results | quotas | harvest | units | deadlines`.

`HuntYear` (hunt code is NOT the primary key — `id` is `<state>-<year>-<huntCode>` and `huntKey` links the same hunt across years):

```
{
  id, huntKey, state, year, huntCode, name,
  species, weapon, residency: "resident"|"nonresident"|"both",
  units: [string], seasonStart, seasonEnd,           // ISO dates or null
  bagLimit, tags,                                    // tags = quota for that year (number|null)
  drawType: "preference-point"|"premium-random"|"random"|"other",
  applicants: { resident, nonresident, total },      // numbers or null
  successful: { resident, nonresident, total },
  pointsDrawn: { resident: {min, max} | null, nonresident: {...} | null } | null,  // Oregon only
  harvestSuccess: number|null,                       // 0..1
  notes, sourceIds: [string], conflicts: [ { field, values, sourceIds, note } ]
}
```

Public (free) fields: id, huntKey, state, year, huntCode, name, species, weapon, residency, units, seasonStart, seasonEnd, bagLimit, tags, sourceIds, plus the public part of `details` (`PUBLIC_DETAIL_FIELDS`, docs/APP-DATA.md). Tag counts (how many tags a hunt has: `tags`, `tagsAuthorized<year>`, resident/nonresident and zone tag limits) are free, as in the apps; applicants, tags drawn, odds, projections, history and harvest are paid.
Paid fields: everything else. `src/data.mjs` exports `publicFields(hunt)`. `functions/_lib/public-fields.js` is a copy for the Functions bundle (src/data.mjs uses node:fs); `tests/api.test.mjs` asserts the two are equal.

### Built data (`build.mjs` `emitData()`)

| Path | Public? | What |
|---|---|---|
| `dist/data/index.json` | public | `{ states: { <slug>: [years] } }` |
| `dist/data/<state>/<year>.json` | public | `{ state, year, status, verifiedAt, origin, hunts: publicFields(h)[] }` (OR 2.1 MB, ID 3.7 MB) |
| `dist/data/sources/<state>.json` | public | the state's `Source[]` |
| `dist/_data/index.json` | blocked | same as `dist/data/index.json` (read by Functions) |
| `dist/_data/<state>/<year>/index.json` | blocked | `{ …meta, count, hunts: Row[] }`; Row = every top-level HuntYear field (no `details`) + `pointKey` + `appOdds` (OR 0.76 MB, ID 0.6 MB) |
| `dist/_data/<state>/<year>/meta.json` | blocked | the index without hunts |
| `dist/_data/<state>/<year>/hunts/<slugify(huntCode)>.json` | blocked | one full HuntYear (all `details`) + `appOdds` (654 + 850 files, mostly 5–40 KB) |
| `dist/_data/<state>/app/{draw-odds,projected-odds,harvest,premium-hunts}.json`, `app/extra/*` | blocked | the paid app datasets from `data/app/<state>/` |
| `dist/_data/<state>/sources.json` | blocked | `Source[]` (for `/api/hunt`) |
| `dist/_data/w/<slug>/{pub,paid}/…`, `dist/data/w/<slug>/index.json` | blocked / public | the 10 western states, sharded; see docs/WESTERN-DATA.md |

**Paid data at rest.** "blocked" is not enough on its own: the static asset server resolves some spellings
(`/oregon/..%2F_data/…`) before any Function runs, so any static file can be downloaded. The last build step
(`scripts/seal-data.mjs`) therefore encrypts every file under `dist/_data/` with AES-256-GCM and `PAID_DATA_KEY`,
except the public ones (`/_data/index.json`, `/_data/w/index.json`, `/_data/w/site.json`, `/_data/w/<slug>/pub/*`).
Envelope: `"HPD"` + version byte `1` + random 12-byte IV + ciphertext + 16-byte tag; the additional data is
`"HPD1:" + <path>`, so a file moved to another path does not decrypt. The Functions read every `/_data` file through
`functions/_lib/sealed.js` `readDataJson()` (imported CryptoKey kept per isolate; a plain file on a sealed path is
refused). `scripts/check-sealed.mjs` (build, QA, deploy step) fails on an unencrypted paid file or on a paid key /
paid agency text in a public one. Key setup: docs/INSTALL.md "Paid data key".

`appOdds` = `{ maxPoints, Resident: [label at 0 … maxPoints points], Nonresident: [...], target: { Resident, Nonresident }, poolStart: {...}, targetLabel }` for Oregon (`maxPoints` = max(20, highest point row + 1); above it the app's label does not change) and `{ maxPoints: 0, Resident: [label], Nonresident: [label], secondChoicePct }` for Idaho. Labels are the apps' own (`"12%"`, `"0.6%"`, `"NO APPS"`, `"N/A"`, `"GEN"`, `"Unavailable"`, `"Varies by unit"`). Made by `engine/<state>.js` `oddsTable(hunt)`.

## Engine (`engine/`)

```
engine/index.js       getAdapter(state) → adapter; listAdapters()
engine/oregon.js      preference points + premium random
engine/idaho.js       random, no points
engine/new-mexico.js  random, no points, 3 choices
engine/common.js      shared helpers (odds from applicants/tags, overlap detection, classify)
```

Adapter interface:

```
{
  state, hasPoints: boolean, maxChoices: number,
  drawOdds(hunt, hunter) → { odds: number|null, basis: string, confidence: "historical"|"estimate"|"insufficient-data", label?: string, source?: "app" }
  classify(hunt, hunter) → "realistic" | "stretch" | "long-shot" | "build" | "unknown"
  recommend(hunts, hunter, goals) → { choices: [{ huntId, role: "first"|"second"|"third"|"long-shot", reason }], notes: [string] }
  projectYears(hunter, plan, years=5) → [{ year, action: "apply"|"build"|"burn"|"random", points?, huntId?, note }]
}
hunter = { residency: "resident"|"nonresident", points: { [species]: number }, age?: number }
```

Odds are only ever derived from real applicants/tags/points data passed in. With missing data return `odds: null, confidence: "insufficient-data"` — never invent.

**App odds (the website shows exactly what the apps show).** `engine/oregon.js` and `engine/idaho.js` contain the apps' draw-odds rules copied unchanged from the app repo (`states/or/src/pack/rules.js` + `states/or/plugins/nonResident/index.js` + `app/src/core/format.js` `formatPercent`; `states/id/src/pack/rules.js`; every function is named in the comment above the block). The entry point is the app's `planningOddsForResidency(record, points, 'Resident'|'Nonresident')` → `{ label, detail }`, where `record` is the app's hunt record (`HuntYear.details`). The adapters use it in this order:
1. hunt with the full app record (`hasAppRecord`: `details` with at least one of `APP_ODDS_KEYS`) → the app's function, `basis` = the app's own detail sentence;
2. hunt with an `appOdds` table (index rows from `/api/hunts`) → the table's label for the residency and points;
3. otherwise the generic HuntYear math in `common.js` (`computeOdds`).
A public-only `details` copy never produces app odds. `odds` = the label's percent ÷ 100, `null` for labels without a number. The app prints a labelled estimate for 7 new Oregon hunts ("New hunt estimate using the 2026 deer model": 228, 228T, 229, 229T, 241R, 249T, 255T); those come back with `confidence: "estimate"`. `targetPoints` falls back to the app's 2027 projected target (`confidence: "projection"`); `projectYears` treats a year as a draw year when the app's odds at the points held reach the app's `STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD` (90%). `adapter.appRules` exposes the ported functions the pages use (point table, target display, second choice, Idaho's `agencyOddsSummary`).

Parity test (`tests/engine.test.mjs`, "parity with the mobile apps"): runs the app's own files in a `node:vm` sandbox (React Native imports stubbed) on the app's own `data/hunts.json`, and compares label **and** detail for every hunt × residency × points 0…max+2 (Oregon 654 hunts, 30,964 checks; Idaho 850 hunts, 39,100 checks) through `appOdds`, `drawOdds` (full record) and `drawOdds` (table). Result: 0 mismatches. Set `APP_REPO_DIR` to the app checkout; the test is skipped when none is found. When the app's rules change, re-copy the functions and run it.
Idaho and New Mexico adapters must never produce points.

## API (`functions/api/…`, JSON, cookie session `hp_session`, HttpOnly, Secure, SameSite=Lax)

| Method & path | Auth | Body / result |
|---|---|---|
| POST /api/auth/signup | – | `{email,password}` → `{user}` + sets cookie |
| POST /api/auth/login | – | `{email,password}` → `{user}` + cookie |
| POST /api/auth/logout | session | → `{ok:true}` |
| POST /api/auth/reset-request | – | `{email}` → `{ok:true}` always |
| POST /api/auth/reset | – | `{token,password}` → `{ok:true}` |
| GET /api/me | session | → `{user:{id,email,createdAt}, access: Access}` or 401 |
| GET /api/entitlements | session | → `Access` |
| GET /api/offerings | – | → `{configured:boolean, plans:[{id,title,price,period,states:[slug]|"all",storeProductId}]}` (from RevenueCat; `configured:false, plans:[]` when no key) |
| POST /api/revenuecat/webhook | Authorization header = `REVENUECAT_WEBHOOK_AUTH` | updates cached entitlements |
| GET /api/hunts?state=&year=&huntCode= | optional | reads `/_data/<state>/<year>/index.json` (never the full data) → `{state, year, status, verifiedAt, access, paid, hunts, sources}`; public fields for all; when entitled every top-level field + `pointKey` + `appOdds` |
| GET /api/hunt?state=&code=[&year=] (or `&id=`) | optional | `{state, year, status, verifiedAt, access: "included"\|"locked", paid, hunt, sources}`; `hunt` = `publicFields` (incl. public `details`) when locked, the whole record (all `details`, `appOdds`) when entitled; 404 `{code: "not-found"\|"no-data"\|"coming-soon"}` |
| GET /api/w/hunt?state=&code= | session + `all_states` or `western` | western state's paid fields (docs/WESTERN-DATA.md); 403 `subscription_required` otherwise |
| GET /api/w/planner?state=&group=&part= | session + the state included (western: `all_states` or `western`; Idaho: `state_idaho` or `all_states`) | one paid part of a state's Western planner inputs (odds records, paid hunt features, planner history lines) from `/_data/w/<slug>/planner/` (docs/WESTERN-PLANNER.md); 403 `subscription_required`, 404 `not-found`/`no-data`, 400 bad input; `cache-control: private, no-store` |
| GET /api/w/finder?state= | session + `all_states` or `western` | Hunt Finder Pro filter figures for one western state; 403 otherwise |
| GET/POST/DELETE /api/saved-hunts | session | `{huntId,note}`; western hunts `w:<slug>:<code>` (answers add `state`, `code`) |
| GET/PUT /api/picks | session | the states chosen for a 3-state plan: `{states:[slug]}` (1–3 states; changeable 7 days after the first choice and after each renewal); answers `{allowed, chosen, pickable, canChange, changeUntil, access}` |
| POST /api/promo | session | `{code}` → `{ok, alreadyUsed, access}`: uses a tester promo code (docs/PROMO-CODES.md) |
| GET/POST/PATCH /api/promo-codes | session of an `OWNER_EMAILS` account | list, make and turn off or on promo codes; 403 for everyone else |
| GET/PUT /api/plans | session | Five-Year plan JSON per hunter profile |
| GET/PUT /api/party | session | what the account keeps for each state on /points/: `{party:{version:1, states:{<slug>:{members:[hunterId], on, units:[{layer,unit,who}]}}, hunts:{<saved id>:[hunterId]}}}` (D1 `party_prefs`; an empty `who` means everyone). `updatedAt` is its version: a PUT with `baseVersion` is taken only while that is still the stored one, else 409 `changed_elsewhere` with the newer record. The hunters themselves are in `/api/profile` `western`. Party figures: `public/js/people.js` with the public rules in `/data/w/party.json` |
| GET/PUT/DELETE/POST /api/party-plan | session | the 20-year party plan (D1 `party_plans`, docs/PARTY-PLAN.md): GET `{plan, rev, shared}`; PUT `{plan, rev}` → `{rev}`, or 409 `changed_elsewhere` with the newer plan; POST `{share: true}` → `{token}`, `{share: false}` → `{shared: false}` |
| POST /api/shared-plan | – | `{token}` → `{plan}`: what a shared party plan's link shows; 404 when unknown or turned off; rate limited per IP |
| GET/PUT /api/profile | session | hunter profiles `[{id,name,residency,points}]`; also `western` (the Western planner's WHP-PROFILE, D1 `western_profiles`, strict validation in `functions/_lib/western-profile.js`, `null` deletes it; a PUT without `profiles` leaves the hunter profiles alone) and `westernUpdatedAt`, its version: PUT `{western, baseVersion}` answers 409 `changed_elsewhere` with the newer one when another device saved in between (`public/js/two-devices.js` makes the change again on it) |
| POST /api/report-data | – | `{state,huntCode,year,issue,explanation,source,email?}` → `{ok:true,id}` |
| POST /api/account/delete | session + `{confirm:"DELETE"}` | hard-deletes user + all rows, clears cookie → `{ok:true}` |

`Access` = `{ states: { [slug]: "included" | "locked" | "coming-soon" }, western: { [slug]: "included" | "locked" }, plan: string|null, source: "revenuecat"|"owner"|"promo"|"none", promo?: { until: ISO|null } }` (`western`: the 10 western states, included only via `all_states` or `western`; docs/WESTERN-DATA.md).
Entitlement IDs are config, not hardcoded in logic: `state_<slug_with_underscores>`, `all_states`, and the apps' existing entitlements in `APP_ENTITLEMENTS` (see `functions/_lib/entitlements.js`): OR HuntPlan's RevenueCat entitlement `pro` (alias `OR Hunt Plan Pro`, products `orhuntplan_pro_monthly` / `orhuntplan_pro_yearly`, from `states/or/src/pack/identity.js`) → `["oregon"]`. A map key may be an entitlement ID or a product ID (an entitlement unlocks the states of its ID and of the product it was bought with). `REVENUECAT_ENTITLEMENT_MAP` (JSON) is merged over the defaults, e.g. `{"pro": []}` turns the app mapping off. Functions keep parsed `/_data` files per isolate (LRU, 300 files).
RevenueCat app user ID = HuntPlan user id (one customer ID across web, iOS, Android).

**Gap: existing app subscribers are not linked to website accounts yet.** OR HuntPlan 2.1.5 has no accounts: it calls `Purchases.configure({ apiKey })` with no app user ID, so every app subscriber is an anonymous RevenueCat ID (`$RCAnonymousID:…`), and the website looks up the HuntPlan user id. The mapping above only takes effect once the same RevenueCat customer is known under the HuntPlan user id. What RevenueCat supports (no HuntPlan-made linking flow exists, and none should be invented):
1. The app adds HuntPlan sign-in and calls `Purchases.logIn(<HuntPlan user id>)`. RevenueCat then aliases the anonymous ID to that app user ID (or transfers, per the project's "restore behavior" setting), and `GET /subscribers/<HuntPlan user id>` returns `pro`.
2. After step 1, "Restore purchases" in the app while signed in with the same HuntPlan account re-attaches an older store purchase to that ID.
3. Webhook events carry `aliases`; `/api/revenuecat/webhook` already refreshes every alias that is a HuntPlan user id.
The website's `REVENUECAT_SECRET_KEY` must be a secret key of the same RevenueCat project the app uses (`identity.json` entitlement `pro`). This needs an app release and Joe's decision; until then app subscribers see "locked" on the web.

Env/secrets: `REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_AUTH`, `SESSION_SECRET`, `EMAIL_API_KEY`, `EMAIL_FROM`, `SUPPORT_EMAIL`, `SITE_URL`. Everything must degrade gracefully when unset (e.g. no email key → reset emails logged, not sent; no RevenueCat key → all states "locked", offerings `configured:false`).

## Front-end mount points

Static pages render a mount element; `public/js/<name>.js` enhances it. Without JS the page still shows useful static content.

| Route | Mount | Script |
|---|---|---|
| /hunts/ | `<div id="hunt-finder" data-states='[...]'>` | `/js/hunt-finder.js` |
| /compare/ | `<div id="compare">` | `/js/compare.js` (`/hunts/compare/` redirects here) |
| /budget/ | `<div id="budget">` | `/js/budget.js` |
| /start/ | `<div id="start">` | `/js/start.js` (docs/START.md) |
| /account/ | `<div id="account-app">` | `/js/account.js` (sign in/up, My Access, profiles, saved hunts, delete account) |
| /account/reset/ | `<div id="reset-app">` | `/js/account.js` |
| /five-year-plan/ | `<div id="planner">` | `/js/planner.js` |
| /plan/ | `<div id="western-plan">` | `/js/western-plan.js` (engine: `/engine/western/`, docs/WESTERN-PLANNER.md) |
| /pricing/ | `<div id="plans" data-src="/api/offerings">` | `/js/pricing.js` |
| /report-data/ | `<form id="report-form">` | `/js/report.js` (POST /api/report-data, mailto fallback) |

Shared client helpers in `public/js/lib.js` (`api(path, opts)`, `esc()`, `getMe()`).

### Hunt data in the browser (`public/js/hunt-data.js`, used by hunt-finder.js, compare.js, planner.js)

- `loadStateHunts(slug)`: `/data/index.json` → `/data/<state>/<year>.json` + `/data/sources/<state>.json` (static, CDN-cacheable); when `/api/me` says the state is `included`, also `/api/hunts` and the paid rows are merged in by id (public `details` kept). Falls back to `/api/hunts` alone when the static files are missing.
- `loadHuntDetail(slug, hunt)`: `/api/hunt` for the detail panel (exact app wording, point table, projection, history, harvest when entitled).
- `appOddsFor(slug, hunt, residency, points)` (full record → the app's function; else the `appOdds` table), `seasonText(hunt)` (structured dates, else the app's `seasonDatesText` / `seasonDates`), `targetPointsFor`.
- Idaho always shows "No Preference Point System"; points inputs and point columns appear only for points states.

## File ownership (for parallel work)

| Area | Owns |
|---|---|
| Data | `data/`, `scripts/import-*.mjs`, `scripts/validate-data.mjs`, `src/data.mjs`, `tests/data.test.mjs` |
| Engine | `engine/`, `tests/engine.test.mjs`, `tests/fixtures/` |
| API | `functions/`, `migrations/`, `wrangler.toml`, `tests/api.test.mjs`, `build.mjs` `emitData()` only |
| Front-end app | `public/js/`, `public/app.css` |
| Pages & content | `src/pages.mjs`, `src/states.mjs` |
| Build, SEO, QA | `build.mjs`, `src/layout.mjs`, `public/styles.css`, `public/_headers`, `public/_routes.json`, `scripts/qa.mjs`, `.github/workflows/`, `package.json` |
| Docs & store | `docs/` (except this file), `scripts/store-package.mjs`, `store/` |
