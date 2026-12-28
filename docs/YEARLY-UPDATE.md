# Keeping the hunt data right, every year

A checklist for the owner. The website copies its data from the app repo (`ORHUNTPLAN`). So a change always goes:
agency page → app data → website. Nothing here changes hunt data by itself.

## Every week (about 5 minutes)

GitHub checks the agencies’ pages every Monday (Actions → **Source watch**). If something changed, it opens or updates
one issue labelled **data-review**.

1. Open the issue. Start with **New hunting year found**, then **Changed**.
2. Open the agency link. Is it about hunts, dates, fees, tags or rules we show?
   - **No** (a news line, a fishing change): mark it as read (below).
   - **Yes**: ask Claude in the app repo to read the new file and update that state’s data. Then mark it as read.
3. **Moved**: put the new address in the app’s source record, or in `data/registry/hubs.json` for a page on that list.
4. **Could not be reached**: wait a week. If it is still there, look for the page on the agency’s site.
5. **Refused or behind a bot check**: open it yourself in a browser. The checker never gets around a block. Arizona
   (azgfd.com) and Nevada (ndow.org) may always need this.

Mark one as read, using the name at the end of its line, then commit `data/registry/snapshots/`:

    node scripts/check-sources.mjs --accept idaho:page-rules-index --note "Updated in app data 2027.1"

Close the issue when the list is done. The next change opens a new one.

## Every year, for each state

The agency’s own page says when a file comes out. We only write down a release time the agency states
(`release_window` in `data/registry/<state>.json`). Otherwise the weekly check finds it.

- [ ] **New regulations are out.** Read the hunts, dates, bag limits and codes into the app data.
- [ ] **Do not trust old hunt numbers.** An agency can give last year’s number to a different hunt. See “Same number,
      different hunt” in the run summary.
- [ ] **Application dates.** Opening, closing and results dates, each with its year.
- [ ] **Fees.** License, application, tag and point fees, for residents and nonresidents, each from the agency’s table.
- [ ] **Tag numbers.** They often come out weeks after the regulations. Until then the site says “Not published”.
- [ ] **Draw results**, after the drawing. Residents and nonresidents each from their own table.
- [ ] **Harvest report**, when it comes out. It is about last season, so keep its own year. The five-year lines behind
  "Harvest by year" are read in the app repo (`state-data/_harvest_history/README.md`: Wyoming, Montana, Idaho, Nevada,
  Washington, Alaska, Utah, Oregon, California); after a state renumbers or redraws, check its rule in `src/harvest-history.mjs`.
- [ ] **Rules.** Weapons, youth, residency, points, reporting.
- [ ] **Maps.** Did any unit line change?
- [ ] Every table read twice, by two separate reads.
- [ ] Anything that disagrees goes in `data/registry/discrepancies.json`. It shows on `/data-quality/`.

Missing is never 0 and never last year’s number.

## When the app data is ready

1. The website syncs every day, or at once with Actions → **Sync app data and deploy** → Run workflow.
2. Open the run and read **What changed in the hunt data**: added, removed and changed hunts, fees, deadlines, reused
   numbers and a “Look twice” list.
3. Read **Data validation** under it. High findings come first. The full list is in the run’s `data-review` file.
4. The run stops, and the live site stays as it was, when a state lost over 30% of its hunts, seasons or tag numbers, or
   when a code is used twice. If the agency really did that, run it again with **accept_big_change** ticked.
5. Look at `/data-quality/` and `/data-status/` on the live site.

## Older years are kept

| What | Where | Rule |
|---|---|---|
| Hunts, dates, tags, fees and deadlines, current | `data/registry/hunts/<state>.json` | One hunt a line; git keeps every version |
| Hunts that left, or were replaced by a new year | `data/registry/archive/<state>-<year>.json` | Only added to, never edited |
| What each agency page looked like | `data/registry/snapshots/<state>.json` | Versions are only added |
| Checks and updates | `data/registry/runs.json` | One line a run, only added to |
| Draw odds and harvest for past years | the app repo | Pro data. Never put it in `data/registry/` |

## Commands

| Do this | Command |
|---|---|
| Check the agencies’ pages | `node scripts/check-sources.mjs` (`--state utah`, `--host wildlife.utah.gov`) |
| See what waits, without checking | `node scripts/check-sources.mjs --report-only` |
| Compare the data with the last commit | `node scripts/data-diff.mjs` |
| Compare with an older commit | `node scripts/data-diff.mjs --base git:<commit>` |
| Check every hunt against the rules | `node scripts/validate-western.mjs --md report.md` |
| Rebuild the source list after an app data update | `node scripts/build-registry.mjs --app-dir <ORHUNTPLAN folder>` |

## Good to know

- The weekly check keeps its memory in GitHub’s cache. The dates on `/data-quality/` come from the copy committed in
  `data/registry/snapshots/`. To bring them up to date, run the checker on a computer and commit that folder and
  `data/registry/runs.json`, or copy the `snapshots` folder from the run’s `source-check` file.
- GitHub pauses scheduled runs in a repo with no activity for 60 days. Press **Enable workflow** if that happens.
- A page made by a script in the browser can look unchanged to the checker. Open each state’s regulations page yourself
  at the start of its application season.

## Unit maps
Read the agencies' boundary layers again when a state publishes new regulations, and at least once a year:

```
pip install pyogrio shapely pyproj
python3 scripts/fetch-map-layers.py <work folder> <app repo folder>
node --max-old-space-size=6000 scripts/build-map-data.mjs <work folder> <app repo folder>
node --test tests/western-map.test.mjs tests/unit-view.test.mjs
```

The unit map that opens from a hunt (`js/unit-viewer.js`) is drawn from the same files, turned to web Mercator by
`src/unit-view.mjs` so they lie on the USGS background. Idaho's and Oregon's files are only for that map. Oregon's agency server
(nrimp.dfw.state.or.us) must be reachable to make `data/maps/oregon.json`; without it the app's 900 m lines are used, and
the map says so.

Use a new, empty work folder, because downloads in it are reused. The first script stops when Washington's or Montana's
layer is for another year than expected, and prints any unit whose size differs from the agency's own table. Dates typed in the
script (Alaska, California, Colorado) must be read again from the agency's page, as must Colorado's file names.

## Oregon's rules
`/oregon/rules/` and the OR column of "Find a rule in any state" come from `data/regulations/oregon.json`: three ODFW
booklets, word for word. The other states' rules come from the app repo; Oregon's are kept here. All three are linked on
https://myodfw.com/articles/oregon-fishing-hunting-regulations-and-updates.

| Booklet | Loaded | Next one | Reader |
|---|---|---|---|
| Big game | 2027 | November 2027 | `read_booklet.py` |
| Game birds (www.eregulations.com) | 2026-27 | summer 2027 | `read_game_birds.py` |
| Furbearers | July 2026 to June 2028 | summer 2028 | `read_furbearers.py` |

```
pip install pymupdf        # and poppler's pdftotext
cd scripts/oregon-rules
python3 -I read_booklet.py <big_game.pdf> /tmp/big.json      && python3 -I check_booklet.py <big_game.pdf> /tmp/big.json
python3 -I read_game_birds.py <game_birds.pdf> /tmp/birds.json && python3 -I check_booklet.py <game_birds.pdf> /tmp/birds.json
python3 -I read_furbearers.py <furbearers.pdf> /tmp/fur.json   && python3 -I check_booklet.py <furbearers.pdf> /tmp/fur.json
python3 -I build_regulations.py /tmp/big.json /tmp/birds.json /tmp/fur.json ../../data/regulations/oregon.json
cd ../.. && node --test tests/rules.test.mjs tests/charts-rules.test.mjs
```

- Keep all three PDFs: the build needs all three, even when only one is new.
- Each reader knows where every box and table sits in this edition. For a new booklet, go through it page by page, and
  correct the page numbers there and in `build_regulations.py` (also the year, web address and dates).
- `check_booklet.py` reads the booklet a second time with another program. It must say `0 runs not as printed`. Look at
  every `LOOK AT` page: these were map labels, advertisements, sideways print, page headings and repeated boxes. Read
  `left_out` in the sections file too: the check passes over a line that the reader knows it left out.
- Not loaded as rules: the controlled hunt tables (each hunt has its own page), map and picture labels, notices that
  aren't ODFW rules, the sample harvest report and the advertisements.
- Two places read oddly because ODFW printed them so: the furbearer booklet's harvest report dates are for 2025 and
  2026, and its snare tip on page 16 stops in the middle of a sentence.

## Point climb and older results

1. `node scripts/measure-point-climb.mjs` after the draw history is updated (it reads `.cache/western`), then commit
   `data/point-climb.json`.
2. When New Mexico publishes results for its new hunt numbers, those hunts stop using last season's by themselves
   (`src/older-results.mjs` only fills hunts whose record says "new code").
