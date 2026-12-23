# HuntPlan data guide — import, validate, update

**The real-data rule:** only data copied from official wildlife-agency documents goes into `data/`. No estimates, no "sample" hunts, no guessed odds or hunt codes. If it isn't verified, the site shows **Data Coming Soon** — that is the correct behavior, not a bug. Test fixtures live only in `tests/fixtures/`.

## How data flows

Official source (PDF/CSV/web table) → your CSV → `scripts/import-csv.mjs` → `data/states/<state>/<year>.json` → engine → website/API.

Keep the original downloaded files (store them outside the repo or in a private folder). Never edit the official numbers to make them "fit"; fix the CSV mapping instead.

| File | Contents |
|---|---|
| `data/sources/<state>.json` | Registry of official documents: `{ id, state, title, publisher, url, category, year, retrievedAt }` |
| `data/states/<state>/<year>.json` | `{ state, year, status, verifiedAt, hunts: [...] }` — created by the import script |
| `data/CHANGELOG.json` | One line per data update: `{ date, state, year, summary }` |
| `data/schema/*.json` | The rules files are checked against |

## Step 1 — register the source
Add the exact document to `data/sources/<state>.json` with a unique `id` (e.g. `oregon-2026-draw-results`), its direct URL, the data `year` and the date you downloaded it (`retrievedAt`, `YYYY-MM-DD`). `category` is one of `regulations | hunt-codes | draw-results | quotas | harvest | units | deadlines`.

## Step 2 — fill the CSV
One row per hunt code. First row = these headers, in this order:

| Column | Meaning | Example / format |
|---|---|---|
| `hunt_code` | Official hunt number, exactly as the agency prints it | `100M`, `ELK-1-102` |
| `name` | Hunt name | `Beulah` |
| `species` | Species | `Elk` |
| `weapon` | Weapon type | `Rifle`, `Archery`, `Muzzleloader`, `Any` |
| `residency` | Who can apply | `resident`, `nonresident` or `both` |
| `units` | Units/zones, **separated by semicolons** | `56;58` |
| `season_start` / `season_end` | Dates | `2026-10-24` (ISO) or blank |
| `bag_limit` | Bag limit text | `1 bull` |
| `tags` | Tags/quota for that year | `40` |
| `draw_type` | `preference-point`, `premium-random`, `random` or `other` | |
| `applicants_res` / `applicants_nonres` | First-choice applicants by residency | numbers or blank |
| `successful_res` / `successful_nonres` | Successful applicants (tags drawn) by residency | numbers or blank |
| `points_min_res` / `points_max_res` | Points drawn, residents (Oregon only) | numbers or blank |
| `points_min_nonres` / `points_max_nonres` | Points drawn, nonresidents (Oregon only) | numbers or blank |
| `harvest_success` | Hunter success, 0–1 (e.g. `0.42`) or percent (`42%`) | blank if unknown |
| `notes` | Anything worth noting | free text |

Leave a cell **blank** when the official source doesn't give the number. Blank is honest; zero means zero. Idaho and New Mexico have no preference points — leave the points columns blank.

Save as **CSV UTF-8** from Excel (File → Save As → "CSV UTF-8").

## Step 3 — import

Always do a dry run first (shows what would change, writes nothing):

```powershell
node scripts/import-csv.mjs --state oregon --year 2026 --source oregon-2026-draw-results --dry-run oregon-2026.csv
node scripts/import-csv.mjs --state oregon --year 2026 --source oregon-2026-draw-results oregon-2026.csv
```

- `--state` = slug from `src/states.mjs`; `--year` = the data year; `--source` = the source `id` from step 1 (recorded on every hunt as `sourceIds`).
- Each hunt gets `id` = `<state>-<year>-<huntCode>`; `huntKey` links the same hunt across years.
- Importing a second source for the same year (e.g. harvest report after draw results) **merges** into the existing file; it does not erase it.

## Step 4 — validate

```powershell
node scripts/validate-data.mjs
npm test
```

Validation checks the schema, duplicate hunt codes, residency/draw-type values, points only where the state has points, numbers in range, and that every `sourceIds` entry exists in the registry. Fix every error before committing.

## Source priority and conflicts

When two sources disagree, the import **does not silently overwrite** — it records a `conflicts` entry (`{ field, values, sourceIds, note }`) on the hunt and validation reports it. Resolve using this priority (spec §12):

1. Current official wildlife-agency source
2. Current official regulations
3. Official draw reports
4. Official harvest reports
5. Previously validated HuntPlan data
6. Historical HuntPlan data
7. Secondary reference sources

Before choosing, check whether the years differ, the hunt changed, one source is outdated, or the import mapped a column wrong. Write what you decided in the conflict `note`. Don't trust an older HuntPlan file over current regulations without investigating.

## Going live with a state's data
When a state-year passes validation, set that state's `dataYear` in `src/states.mjs`, add a `data/CHANGELOG.json` entry, build, test, QA, and deploy (see `docs/INSTALL.md`).

## Yearly update checklist (each state)

- ☐ New regulations published → add to `data/sources/<state>.json` with `year` and `retrievedAt`
- ☐ New hunt codes / quotas → CSV → dry run → import → validate
- ☐ Draw results released → import as a second source for that year
- ☐ Harvest report released → import (harvest success)
- ☐ Check for hunt codes that were added, removed or renamed (same `huntKey` across years only if it's truly the same hunt)
- ☐ Resolve all conflicts, write notes
- ☐ Update `dataYear` in `src/states.mjs`
- ☐ Add `data/CHANGELOG.json` entry
- ☐ `npm run build`, `npm test`, `npm run qa`, review preview, merge
- ☐ Re-run `node scripts/store-package.mjs`; update store listings if the data year is mentioned
- ☐ Spot-check 5–10 hunts on the live site against the official PDF
- ☐ Review any "Report incorrect data" submissions for that state

## Corrections from users
Reports from `/report-data/` are stored by the API. Check each against the official source; if the user is right, fix the CSV and re-import with a note — never hand-edit the JSON.
