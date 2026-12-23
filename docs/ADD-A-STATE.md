# How to add a new HuntPlan state

Example: **Wyoming** (`slug: wyoming`). A new state = **data + rules + sources + hunt codes + entitlement + store information**. Nothing else in the platform should need redesigning. Do the steps in order; don't flip the state to `available` until step 9 passes.

Use the slug everywhere in lowercase with hyphens (`new-mexico`); entitlement IDs use underscores (`state_new_mexico`).

## 1. State configuration — `src/states.mjs`
Replace the `coming-soon` stub with a full entry (copy Idaho's as a template):

```js
{
  slug: 'wyoming', name: 'Wyoming', abbr: 'WY',
  status: 'coming-soon',          // switch to 'available' only at step 9
  dataYear: null,                 // set only after verified data is imported
  agency: 'Wyoming Game and Fish Department', agencyShort: 'WGFD',
  agencyUrl: '<official agency homepage — copy it from the agency site>',
  pointSystem: '…', hasPoints: true|false,
  species: [...], summary: '…', drawFacts: [[label, text], …], strategyNotes: [...],
}
```

Write `summary`, `drawFacts` and `strategyNotes` only from the agency's own regulations. If unsure, leave it out and ask.

## 2. Sources — `data/sources/wyoming.json`
One entry per official document (regulations, hunt codes, draw results, quotas, harvest, units, deadlines):
`{ id, state, title, publisher, url, category, year, retrievedAt }`. Use the exact document URL, not just the agency homepage. The `/sources/wyoming/` page is built from this file.

## 3. Import hunt data
Fill the CSV template (columns in `docs/DATA.md`) from the official documents, then:

```powershell
node scripts/import-csv.mjs --state wyoming --year 2026 --source wyoming-draw-results --dry-run wyoming-2026.csv
node scripts/import-csv.mjs --state wyoming --year 2026 --source wyoming-draw-results wyoming-2026.csv
node scripts/validate-data.mjs
```

Fix every error and resolve every conflict (see `docs/DATA.md`). Hunt codes must match the agency's exactly.

## 4. Engine adapter — `engine/wyoming.js`
Implement the adapter interface in `docs/ARCHITECTURE.md` (`drawOdds`, `classify`, `recommend`, `projectYears`, `hasPoints`, `maxChoices`), reusing `engine/common.js`. Register it in `engine/index.js`. Rules:
- Odds only from real applicants/tags/points; otherwise `odds: null, confidence: "insufficient-data"`.
- No points output if the state has no point system.
- Add tests in `tests/engine.test.mjs` using **fixture** data in `tests/fixtures/` (never in `data/`).

Wyoming-type systems (preference + random pools, nonresident-only points, etc.) need their own logic — don't bend another state's adapter.

## 5. Entitlement — RevenueCat
Follow `docs/REVENUECAT.md`:
1. Create entitlement `state_wyoming`.
2. Create store/web products (e.g. `huntplan_wyoming_annual`) and attach them to `state_wyoming`.
3. Add a `wyoming` package to the `default` offering with metadata `{ "states": ["wyoming"] }`.
4. `all_states` products already cover the new state — confirm the all-states plan description still matches what customers bought (tell existing all-states customers about the new state).

The code derives `state_wyoming` from the slug; check `functions/_lib/entitlements.js` if a custom ID was needed.

## 6. Website pages
Automatic from `src/states.mjs`: `/wyoming/`, `/sources/wyoming/`, `/apps/wyoming/`, sitemap, footer, Hunt Finder state list, Privacy Policy "Apps covered" list. Run `npm run build` and look at each.

## 7. Store information
```powershell
node scripts/store-package.mjs
```
Creates `store/wyoming/` (Play + App Store text with official sources and disclaimer, URLs, checklist). Then:
- Add the Wyoming app's rows to `docs/compliance/GOOGLE-PLAY-DATA-SAFETY.md` and `APPLE-APP-PRIVACY.md` ("Applicable apps" column) — **after auditing the actual Wyoming app build**.
- Prepare screenshots, icon and feature graphic (same HuntPlan brand, state name/colors distinguish it).

## 8. Compliance & reviewer
- Copy the per-state checklist in `docs/compliance/RELEASE-READINESS.md` for Wyoming.
- Grant the reviewer account `state_wyoming` or `all_states` (`docs/compliance/REVIEWER-ACCESS.md`).
- Re-verify policies (`docs/compliance/POLICY-VERIFICATION.md`) and read `docs/compliance/REJECTION-LOG.md` so past rejections aren't repeated.

## 9. QA and go live
```powershell
npm run build
npm test
npm run qa
```
Then on the preview deployment: hunt codes, species, weapon, residency, odds, strategy, save, compare, sources, locked vs unlocked access (spec §100–103). When everything passes:
- set `dataYear` and `status: 'available'` in `src/states.mjs`,
- add a `data/CHANGELOG.json` entry,
- commit, push, merge to `main`, then re-run `node scripts/store-package.mjs` against the production URL.

## 10. Release the apps
Follow `docs/compliance/RELEASE-READINESS.md` per store. No one can guarantee approval; log any rejection in `REJECTION-LOG.md`.
