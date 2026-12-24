# Western HuntPlan website: build plan (2026-12-24)

Joe: "go through each app and create a website that is an all in one stop with all of the features to help people
hunt out of state and land the next 20 years." The website becomes **Western HuntPlan**: every state's verified
data in one site, with the same look it has now.

## Where the data is
App repo `jemmons25/ORHUNTPLAN`, branch `multi-state` (local read-only clone: `/home/user/app-latest`, commit
528d8fb). Never edit it.

| What | Where | Used for |
|---|---|---|
| Oregon, Idaho app packs | `states/or`, `states/id` | Already on the site (`scripts/sync-app-data.mjs`). Keep as is. |
| 11 states in one format | `state-data/<st>/app/{hunts,odds,regulations,draws,glossary}.json`, `check.txt` (`problems: 0`) | New states AK AZ CA CO MT NM NV UT WA WY (Idaho stays on its pack for hunt pages; its draws/glossary may feed cross-state pages). Format: `state-data/_shared/APP_FORMAT.md`. |
| Draw systems | `state-data/_shared/DRAW_SYSTEMS.md` | Plain-words draw rules per state, quoted from the agency. |
| Planner data | `planner-data/<st>/planner.json` (11 states, no Oregon) | Point systems, history, costs, hunt_features. Format: `state-data/_shared/PLANNER_FORMAT.md`. |
| Planner engine | `planner/` (plain JS, tests in `planner/test`) | Points in every state, filters, saved hunts, suggestions, short/medium/long plan. |
| State status | `state-data/<st>/STATUS.md` | What each state has, gaps, labels. |
| Unit recaps | `state-data/<st>/recaps/` | **Do not publish.** Video scripts are drafts for Joe's approval. |

## Rules (from ORHUNTPLAN CLAUDE.md and this repo)
- Real agency data only. Never invent, estimate or fill a gap; show the record's own `no_odds_reason` or
  "Not published by <agency>". Keep every `computed_label`, `costLabel`, `RANK_LABEL` exactly as the data/engine give it.
- Residents and nonresidents from their own records; `residency: "combined"` stays combined, never split.
- General seasons stay separate from drawn hunts.
- Same look as the current site: reuse `public/styles.css`, `hunts.css`, `app.css`, `src/layout.mjs`, `src/hunt-common.mjs`
  helpers. No new visual language.
- Paid (Pro) fields never go into static HTML or public JSON: draw odds, by-point-level, applicants/drawn counts,
  history, harvest success, planner history. Public: hunt identity, units, weapon, season dates, bag, tag counts,
  residency rules, draws/deadlines, regulations, glossary, fees.
- No secrets in the repo. Don't print tokens.

## Slugs
alaska AK, arizona AZ, california CA, colorado CO, montana MT, new-mexico NM, nevada NV, utah UT, washington WA,
wyoming WY (plus existing oregon, idaho). URLs: `/<slug>/`, `/<slug>/hunts/`, `/<slug>/hunts/<code>/`, etc.

## Architecture decisions
1. **Data import** `scripts/sync-western-data.mjs --app-dir <clone>` reads the files above and writes compact build
   inputs to `.cache/western/<slug>/` (gitignored, large) and a committed `data/western/manifest.json` (app commit,
   per-file sha256, record counts, check.txt result). CI checks out the app repo at the manifest's commit
   (sparse: `state-data/*/app`, `state-data/_shared/*.md`, `planner-data`, `planner`) and runs it before the build.
   A build without the cache shows those states as "Data Coming Soon" locally, and fails in CI.
2. **Loader** `src/western-data.mjs`: `westernStates()`, `westernState(slug)` → `{profile, hunts, draws, regulations,
   glossary, manifest}` (public fields only), `westernPaid(slug)` for the build's paid shard emission.
3. **File budget**: Cloudflare Pages allows 20,000 files per deploy. The 10 new states have ~15,000 hunts, so their
   hunt detail pages are rendered by a Pages Function (`functions/[state]/hunts/[code].js`) from sharded public JSON
   in `dist/_data/w/<slug>/pub/<shard>.json`, using the same HTML helpers as the static pages (shared module that
   works in both Node and Workers). Hunt *lists* (per state, per species) stay static. `scripts/qa.mjs` fails a build
   over 19,000 files.
4. **Paid data** for new states: shards at `dist/_data/w/<slug>/paid/<shard>.json`, served only through `/api/w/...`
   after `functions/_lib/entitlements.js` says the state is included. New states map to the `all_states`
   entitlement (and a future `western` entitlement); no app sells them yet, so they show the Pro lock.
5. **Section modules**: every new area is its own `src/<area>-pages.mjs` exporting `pages()`; register it in
   `SECTION_MODULES` in `src/pages.mjs`. Front-end code in `public/js/<area>.js`, CSS in `public/<area>.css`.
6. **State profiles**: `src/western/states/<slug>.mjs` default-exports an object with the same keys as an entry of
   `STATES` in `src/states.mjs` (slug, name, abbr, status, dataYear, agency, agencyShort, agencyUrl, pointSystem,
   hasPoints, species, app, summary, drawFacts, strategyNotes) plus `unitTerm`, `huntKinds`, `residencyNote`,
   `gaps`, `sources`. Every sentence traceable to DRAW_SYSTEMS.md / STATUS.md / the agency text.

## Waves
1. Foundation (import + loader + shards + access helper); 10 state profiles; Idaho resync fallout.
2. Hunt pages (Function) and lists; state pages, /states/, draw-systems comparison; regulations + glossary;
   deadlines calendar; Hunt Finder across all states; Western planner (engine + UI + points in every state);
   homepage and nav; build size, sitemap, QA.
3. Independent second read per state (rendered site vs agency-derived files); code review; security review;
   accessibility and phone layout.
