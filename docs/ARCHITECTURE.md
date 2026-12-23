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

Public (free) fields: id, huntKey, state, year, huntCode, name, species, weapon, residency, units, seasonStart, seasonEnd, bagLimit, sourceIds.
Paid fields: everything else. `src/data.mjs` exports `publicFields(hunt)`.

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
  drawOdds(hunt, hunter) → { odds: number|null, basis: string, confidence: "historical"|"insufficient-data" }
  classify(hunt, hunter) → "realistic" | "stretch" | "long-shot" | "build" | "unknown"
  recommend(hunts, hunter, goals) → { choices: [{ huntId, role: "first"|"second"|"third"|"long-shot", reason }], notes: [string] }
  projectYears(hunter, plan, years=5) → [{ year, action: "apply"|"build"|"burn"|"random", points?, huntId?, note }]
}
hunter = { residency: "resident"|"nonresident", points: { [species]: number }, age?: number }
```

Odds are only ever derived from real applicants/tags/points data passed in. With missing data return `odds: null, confidence: "insufficient-data"` — never invent.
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
| GET /api/hunts?state=&year= | optional | public fields for all; paid fields only if entitled to state |
| GET/POST/DELETE /api/saved-hunts | session | `{huntId,note}` |
| GET/PUT /api/plans | session | Five-Year plan JSON per hunter profile |
| GET/PUT /api/profile | session | hunter profiles `[{id,name,residency,points}]` |
| POST /api/report-data | – | `{state,huntCode,year,issue,explanation,source,email?}` → `{ok:true,id}` |
| POST /api/account/delete | session + `{confirm:"DELETE"}` | hard-deletes user + all rows, clears cookie → `{ok:true}` |

`Access` = `{ states: { [slug]: "included" | "locked" | "coming-soon" }, plan: string|null, source: "revenuecat"|"none" }`.
Entitlement IDs are config, not hardcoded in logic: `state_<slug_with_underscores>` and `all_states` (see `functions/_lib/entitlements.js`).
RevenueCat app user ID = HuntPlan user id (one customer ID across web, iOS, Android).

Env/secrets: `REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_AUTH`, `SESSION_SECRET`, `EMAIL_API_KEY`, `EMAIL_FROM`, `SUPPORT_EMAIL`, `SITE_URL`. Everything must degrade gracefully when unset (e.g. no email key → reset emails logged, not sent; no RevenueCat key → all states "locked", offerings `configured:false`).

## Front-end mount points

Static pages render a mount element; `public/js/<name>.js` enhances it. Without JS the page still shows useful static content.

| Route | Mount | Script |
|---|---|---|
| /hunts/ | `<div id="hunt-finder" data-states='[...]'>` | `/js/hunt-finder.js` |
| /hunts/compare/ | `<div id="compare">` | `/js/compare.js` |
| /account/ | `<div id="account-app">` | `/js/account.js` (sign in/up, My Access, profiles, saved hunts, delete account) |
| /account/reset/ | `<div id="reset-app">` | `/js/account.js` |
| /five-year-plan/ | `<div id="planner">` | `/js/planner.js` |
| /pricing/ | `<div id="plans" data-src="/api/offerings">` | `/js/pricing.js` |
| /report-data/ | `<form id="report-form">` | `/js/report.js` (POST /api/report-data, mailto fallback) |

Shared client helpers in `public/js/lib.js` (`api(path, opts)`, `esc()`, `getMe()`).

## File ownership (for parallel work)

| Area | Owns |
|---|---|
| Data | `data/`, `scripts/import-*.mjs`, `scripts/validate-data.mjs`, `src/data.mjs`, `tests/data.test.mjs` |
| Engine | `engine/`, `tests/engine.test.mjs`, `tests/fixtures/` |
| API | `functions/`, `migrations/`, `wrangler.toml`, `tests/api.test.mjs` |
| Front-end app | `public/js/`, `public/app.css` |
| Pages & content | `src/pages.mjs`, `src/states.mjs` |
| Build, SEO, QA | `build.mjs`, `src/layout.mjs`, `public/styles.css`, `public/_headers`, `public/_routes.json`, `scripts/qa.mjs`, `.github/workflows/`, `package.json` |
| Docs & store | `docs/` (except this file), `scripts/store-package.mjs`, `store/` |
