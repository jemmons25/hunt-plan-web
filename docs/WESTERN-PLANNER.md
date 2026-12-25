# Western planner (`/plan/`)

Joe: "help people hunt out of state and land the next 20 years." `/plan/` plans every state the app repo's
planner covers (AK AZ CA CO ID MT NM NV UT WA WY) for a party of hunters: this year, 2 to 5 years, and 6 years
and longer up to 20 years. Oregon keeps its own Five-Year Plan (`/five-year-plan/`), which links here.

## Engine: the app's planner, copied
- `engine/western/*.js` and `engine/western/models/*.js` are copies of `jemmons25/ORHUNTPLAN` `planner/`. Each file
  starts with a header naming the source file and app commit; `engine/western/SOURCE.json` records the commit and
  every file's sha256. **Do not edit them here.** The one mechanical change: `load.js`'s three node imports come
  from `engine/western/node-shim.js`, so the same engine runs in the browser.
- `planner/test/**` is copied to `tests/western-planner/` (imports pointed at `engine/western/`) and runs in
  `npm test` through `tests/western-planner-parity.test.mjs`.
- Website-owned: `engine/western/adapter.js` (split and join the inputs, below) and `node-shim.js`.
- Update: `node scripts/sync-western-planner.mjs --app-dir <ORHUNTPLAN checkout>` copies the engine and tests and
  builds the inputs. `--check` fails when the committed copy differs from the checkout. CI runs it at the commit in
  `data/western/manifest.json`; the sync workflow commits `engine/western/` and `tests/western-planner/` with
  `data/`.

## Inputs: public and paid, per species group
`sync-western-planner.mjs` loads each state with the engine's own `loadState` and `adapter.splitBundle` splits it
per species group (`speciesGroup`) into `.cache/western-planner/<slug>/` (gitignored). `src/plan-emit.mjs` (in
`build.mjs`) writes parts of at most 6 MiB:

| File | Public? | Holds |
|---|---|---|
| `dist/data/w/planner.json` | yes | states, groups, hunt counts |
| `dist/data/w/<slug>/planner/meta.json` | yes | public planner part (point systems, costs, waiting periods, party rules, same-year rules, gaps), draws, every hunt's id/species/year (so state-wide counts stay right when only some groups load), hunt codes for links |
| `dist/data/w/<slug>/planner/pub-<group>-<n>.json` | yes | hunts without odds figures, paid features or history |
| `dist/_data/w/<slug>/planner/paid-<group>-<n>.json` | **no** | odds records, paid hunt features, planner history lines |

The browser loads only the groups of the chosen species (and saved hunts), joins them with `adapter.joinBundle`,
and runs `buildPlan` and `suggestHunts`. Results are identical to the app engine on the full state: the parity test
checks this on the app's fixtures, and on all 11 real states when `HUNTPLAN_APP_DIR` is set.

## Who sees what
- Paid parts come only from `GET /api/w/planner?state=&group=&part=` for a signed-in user whose access includes the
  state (western: `all_states` or `western`; Idaho: `state_idaho` or `all_states`).
- Free: the whole plan structure (point purchases per state per year, deadlines in date order, costs with their
  labels, waiting periods, same-year rules, point systems, suggestions by weapon/month/species/cost), with draw
  chances, years until points reach a hunt, and the apply list that depends on them behind the Pro lock.
- Pro: everything the engine returns. Years until are always marked "Not a forecast".

## Deadlines and prices for the animal picked
The plan opens with one table per species: every drawing's next date, soonest first, with the full price (licenses, fees
and tag). `public/js/species-dates.js` picks the dates; `pricesByDraw` in `public/js/western-plan-lib.js` adds up the
engine's costs. A date that is not out is never moved to next year. Antlerless-only hunts carry their own price and a
label, so a cow tag never stands for a bull hunt. The Hunt Finder shows the same dates for the species picked, from
`/data/w/draw-dates.json` (`src/draw-dates.mjs`). `readyBundle` names Montana's licenses from the printed line and drops
the second tag from hunts sold both by drawing and over the counter; the engine copy stays untouched.

## Pictures
`public/js/planner-charts.js` draws what the engine returned and works nothing out: the 20-year timeline
(`timelineRows` reads only over-the-counter lines for a locked state), this year's cost by state (`cost.by_state`),
point fees by year (`yearly_cost`), the cost of hunts that fit when the draw picks are locked, and draw deadlines
(`nextDraw`; a past date is hollow and marked "last printed", never moved to next year). The Five-Year Plan's chart of
points held uses the points in its own plan. `src/charts-planner.mjs` draws the point-system table on `/plan/` and
`/strategy/` at build time. Styles: `public/plan.css`. Tests: `tests/planner-charts.test.mjs`.

## Profile
WHP-PROFILE (engine `profile.js`): hunters, parties, points per state in each state's own point systems, weapons,
preferences. Kept in `localStorage` (`hp_western_profile`) and, when signed in, in D1 `western_profiles`
(`migrations/0003_western_profiles.sql`) via `PUT /api/profile {western}` with strict validation
(`functions/_lib/western-profile.js`). Account deletion deletes it. Import/export as the engine's text code
(also reads Oregon's ORHP-POINTS code).
