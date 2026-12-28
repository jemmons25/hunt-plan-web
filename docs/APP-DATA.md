# App data on the website (`scripts/sync-app-data.mjs`)

The HuntPlan mobile apps (repo `jemmons25/ORHUNTPLAN`, branch `multi-state`) are the single source of truth for
hunt data. `scripts/sync-app-data.mjs` reads the app repo and writes the website's copy under `data/`. The website
never edits app data. Every value below comes from an app file **verbatim**; the only changes are renaming, the
unit conversions listed in "HuntYear mapping", and dropping the two search-index fields named in "What is dropped".
A value the app does not hold is `null` (never `0`). The app's own "not available" text (`"N/A"`, `"GEN"`,
`"Unlimited"`, …) is kept as is inside `details` and becomes `null` in the HuntYear schema fields.

## Running it

```
node scripts/sync-app-data.mjs --app-dir ../ORHUNTPLAN      # a local checkout (or APP_REPO_DIR=...)
node scripts/sync-app-data.mjs                              # shallow clone of jemmons25/ORHUNTPLAN into .cache/app-repo
node scripts/sync-app-data.mjs --check                      # CI: exit 1 when data/ is out of date with the app repo
```

| Option / env | Meaning |
|---|---|
| `--app-dir <path>`, `APP_REPO_DIR` | Use that checkout as it is (no fetch). |
| `--ref <ref>`, `APP_REPO_REF` | Branch/tag to clone (default `multi-state`); also recorded as `origin.ref`. For a detached checkout the ref is the single `origin/*` branch at `HEAD`, else `null`. |
| `GITHUB_TOKEN` | Used only to clone a private repo (`https://x-access-token:…@github.com/…`). Never printed, never left in `.cache/app-repo/.git/config`. |
| `--data-dir <path>` | Write somewhere other than `data/` (tests). |
| `--check` | Compare only; writes nothing. Exit 1 lists the files that differ. |

The sync is idempotent: when the content of a state is unchanged (content hash, which leaves out commit, ref and
time) nothing is rewritten and the state keeps its previous `origin`. A changed state gets a new `origin`
(commit, `syncedAt`) and one `data/CHANGELOG.json` entry. Files the app no longer has are removed from
`data/app/<slug>/` (and app-synced year files no longer produced are removed from `data/states/<slug>/`).

After a sync run `node scripts/validate-data.mjs` (it also checks `data/app/`, see below).

## State packs and slugs

- Every `states/<code>/` folder (two lowercase letters) with `data/hunts.json` is a pack. `states/or` = Oregon
  (OR HuntPlan 2.1.5, build 159), `states/id` = Idaho.
- The packs of the ten western states (`src/western-slugs.mjs`) are skipped: `scripts/sync-western-data.mjs` imports
  those states from `state-data/`, with every hunt and with the paid figures sealed. A pack holds them in plain text.
- The main-branch layout `oregon/` (with `oregon/data/hunts.json`) is read as the Oregon pack when there is no
  `states/or`. Its identity comes from string constants in `oregon/App.js` (fewer fields; `appName` can be null).
- Code → slug: `src/states.mjs` (`abbr`) first, then a built-in list of all 50 states (`nm` → `new-mexico`,
  `wy` → `wyoming`, …). A new pack for any other state appears with no code change. `scripts/validate-data.mjs` reports a slug that is
  not in `src/states.mjs`; add the state there (status can stay `coming-soon`).

## Files produced

| File | From (app repo, relative to the pack) | Public / paid |
|---|---|---|
| `data/states/<slug>/<year>.json` | `data/hunts.json` + every `data/*odds*.json` / `*projected*.json` + `app.json` | HuntYear: see below. `details`: per field, below |
| `data/app/manifest.json` | all packs | internal |
| `data/app/<slug>/identity.json` | `app.json`, `src/pack/identity.js`, `data/remoteConfig.json` | public |
| `data/app/<slug>/guide.json` | `src/guide/content.js` | public |
| `data/app/<slug>/text.json` | `src/pack/text.js` | public |
| `data/app/<slug>/species.json` | `src/pack/species.js` | public |
| `data/app/<slug>/regulations.json` | `data/regulations.js` | public |
| `data/app/<slug>/rules.json` | `src/pack/rules.js` (literal constants only), `plugins/nonResident/index.js`, `RULES.md` | public |
| `data/app/<slug>/units.json` | grouping of unit-access, land-ownership (unit rows), wilderness, unit-map-links, videos, hunt units | public |
| `data/app/<slug>/unit-access.json` | `data/unitAccessDetails.json` | public |
| `data/app/<slug>/land-ownership.json` | `data/land_ownership_*.json` | public |
| `data/app/<slug>/wilderness.json` | `data/wildernessAreas.json` | public |
| `data/app/<slug>/tma.json` | `data/tmaAreas.json` | public |
| `data/app/<slug>/unit-map-links.json` | `data/*UnitMapLinks.json` (`wmuUnitMapLinks`, `gmuUnitMapLinks`) | public |
| `data/app/<slug>/maps.json` | `data/*Manifest.json`, `data/map/map_sources.json` | public |
| `data/app/<slug>/official-descriptions.json` | `data/officialHuntDescriptions.json` | public |
| `data/app/<slug>/videos.json` | `data/recapConfig.json`, `data/recapVideos.json` | public (as in the app, see "Gating") |
| `data/app/<slug>/sources.json` | `SOURCES.md`, `RULES.md`, `data/FILE_MAP.md`, `data/map/SOURCES.md`, `sources/source_record.json`, every data file's own source fields | public |
| `data/app/<slug>/hunts-meta.json` | `data/hunts.json` (everything except `hunts`) | public |
| `data/app/<slug>/draw-odds.json` | `data/*odds*.json`, `data/*super_hunt*.json` | **paid** |
| `data/app/<slug>/projected-odds.json` | `data/*projected*.json` (Oregon 2027 projection) | **paid** |
| `data/app/<slug>/harvest.json` | `data/*harvest*.json` | **paid** |
| `data/app/<slug>/premium-hunts.json` | `data/premium_hunts*.json` | **paid** (Pro "Premium Hunts" screen) |
| `data/app/<slug>/extra/<file>.json` | any other `data/*.json` (today: Oregon `deerTransitionGuide.json`; Idaho `id_2026_draws`, `id_2026_glossary`, `id_2026_hunt_cards`, `id_2026_records_not_in_v1`) | decide per file; default paid (see "extra/ files") |
| `data/sources/<slug>.json` | curated entries kept; `<slug>-app-*` entries regenerated | public |
| `data/CHANGELOG.json` | one entry per changed state per sync | public |

Never read or copied: `data/purchasesAndroid.json` (store SDK key slot), `REVENUECAT_IOS_API_KEY` /
`REVENUECAT_ANDROID_API_KEY`, any key named like `apiKey`/`secret`/`token`/`password`, any string that looks like a
store or GitHub key (`appl_…`, `goog_…`, `ghp_…`, …), `sources/source_record.json` `saved_copy` (local paths on
Joe's PC), the app's saved-data storage keys, the EAS project id, CSV twins of JSON files
(`land_ownership_*.csv`, `or_2027_projected_draw_odds_summary.csv`), the simplified map geometry
(`data/map/*.txt`), images and PDFs (only their paths are recorded), the pack's audit/QA reports and `history/`.

Every `data/app/<slug>/*.json` file is an object `{ state, pack, from, ...payload }`: `state` = slug,
`pack` = pack folder in the app repo (`states/or`), `from` = the app files it was made from.

## `data/states/<slug>/<year>.json`

```
{ state, year, status: "verified", verifiedAt, origin, hunts: HuntYear[] }
origin = { repo, ref, commit, pack, dataVersion, appVersion, build, syncedAt }
```

- `year`: the year in the app's `tagsAuthorized<year>` field (Oregon 2027, Idaho 2026). Only that year gets a file; the
  app's history (2021–2025 trends, 2026 draw, 2025 harvest, 2027 projection) is inside `details` and `data/app/`.
- `status` is `"verified"` because the app data passed the app's own validators and Joe's sign-off.
  `verifiedAt` = date of the last app-repo commit that touched the pack's `data/` folder (fallback: newest
  `generatedAt` in `hunts.json`; if neither exists the file is written `"unverified"`).
- `origin.dataVersion` = `app.json` `expo.extra.dataVersion` (fallback `remoteConfig.json` `dataVersion`);
  `appVersion` = `expo.version`; `build` = `expo.ios.buildNumber`.

### HuntYear mapping

| HuntYear field | App field (hunt record in `data/hunts.json`) | Rule |
|---|---|---|
| `id`, `huntKey` | `huntNumber` | `<slug>-<year>-<slug(huntNumber)>`, `<slug>-<slug(huntNumber)>` |
| `huntCode` | `huntNumber` | verbatim (trimmed) |
| `name` | `huntName` | verbatim |
| `species` | `species` | verbatim (the app's names: `Buck Deer`, `Elk`, `White-tailed Deer`, …) |
| `weapon` | `weaponType` | verbatim (Idaho keeps IDFG's `Any Weapon`; the app adds `(any legal weapon)` only at run time) |
| `residency` | `closedToNonresidents` | `"resident"` only when the app says `true`; otherwise `"both"` |
| `units` | `unitCodes` → `unitNumber` → `unitName` | first one present. Codes are normalized: digits lose leading zeros (`"07"` → `"7"`), letters upper-case (`"10a"` → `"10A"`). Oregon hunts without a unit number keep the app's unit/area name (`"Cascade"`). `[]` when none |
| `seasonStart`, `seasonEnd` | `seasonStart`/`seasonEnd` if ISO; else `seasonDates[0].open/close` **only when the app lists exactly one season** | otherwise `null` (several separate seasons are never merged into one span). Oregon: always `null` (the app holds text only: `details.seasonDatesText`) |
| `bagLimit` | `bagLimit` | `"N/A"` → `null` |
| `tags` | `tagsAuthorized<year>` | non-negative integer, else `null` (`"Unlimited"`, `"GEN"` stay in `details`) |
| `drawType` | `isGeneral`, `species`, `weaponType`, `targetPointsLabel`, pack `RANDOM_DRAW_SPECIES` | `isGeneral` → `"other"`; premium (app's `isPremiumHuntRecord` test) → `"premium-random"`; species in `RANDOM_DRAW_SPECIES` or label `Random` → `"random"`; else `"preference-point"` for point states (`POINT_STATES`), `"other"` otherwise |
| `applicants`, `successful` | `residentFirstChoiceApplicants<year>`, `nonResidentFirstChoiceApplicants<year>`, `firstChoiceApplicants<year>` (and `…Drawn<year>`) | when the hunt has none of these: the same-numbered record of a `<year>` odds file (exact hunt number), using that file's own first-choice fields (see `details.countsFrom`). Non-integers → `null` |
| `pointsDrawn` | — | always `null`: the app holds per-point tables (`details`) but no published min/max; nothing is derived |
| `harvestSuccess` | `successRate` | number 0–1, else `null` (`"N/A"`) |
| `notes` | — | `null` |
| `sourceIds` | — | `<slug>-app-hunts`, `<slug>-app-regulations` (when the guide has an `OFFICIAL_LINKS.regs` https link), `<slug>-app-draw-results` (hunt has odds), `<slug>-app-harvest` (hunt has `successRateRows`) |
| `conflicts` | — | `[]` |
| `details` | the whole hunt record | see below |

### `details`

Every field of the app's hunt record under the app's own name and value, plus four fields the sync adds:

| Added field | Shape |
|---|---|
| `drawOddsFiles` | `{ <odds file stem>: { <collection>: [records] } }` — every record of every odds/projection file whose hunt key (`huntNumber`/`hunt_number`/`huntCode`/`hunt_id`/`officialCode`) equals this hunt's number exactly. Collections are the file's arrays (`summary`, `point_odds`, `choice_applicants`, `records`, `results`), `rows` for a top-level array, or the map's name (`hunts`) for keyed objects. A projection record identical to `projected2027ByResidency[residency]` is not repeated. |
| `countsFrom` | `{ file, fields: { applicants: [res, nonres, total], successful: [...] }, collection? }` — where the HuntYear counts came from; absent when there are none |
| `recapVideoKey` | the pack's `recapKeyForHunt(hunt)` (run in the sandbox) when that key exists in `recapVideos.json`, else `null` |
| `shownInApp` | `false` for hunts the app's `data.js` hides (Idaho mountain lion and gray wolf lines: 37 hunts), else `true`. The website shows them all (owner's decision, 2026-12-27); the flag only records what the app does |

Key app fields (all states unless marked): `seasonDatesText`, `seasonDates` (ID), `officialDescriptionFull/Preview/
Title/Source`, `boundaryDescription`, `restrictionNotes`, `regulationPage`, `sourceFile`, `agencySource` (ID),
`publicLandText`, `publicLandPercent` (OR number, ID `"N/A"`), `idfgLandByManager` (ID), `accessNotes`,
`travelManagementArea`, `tmaDetails`, `tmaMapUrl`, `mapSourceUrl`, `wildernessDetails`, herd fields (OR),
`legacyHunts` (OR deer transition), `pointDrawRows` (OR: **2025** first-choice rows by point, resident and
nonresident columns), `projected2027ByResidency` (`{ All, Resident, Nonresident }`; OR holds the app's 2027 ranges
and `oddsByPoint2026`, the **2026** applicants/drawn by point for that residency; ID holds IDFG's printed 2026 percent
with `range: null`), `historicDrawTrend` / `historicFiveYearAverages` (OR 2021–2026), `modeled*`, `pointCreep*`
(OR app model fields, labelled as models in the app), `successRate*` (2025 harvest), `secondChoice*`,
`drawOddsPrintedPct2026`, `drawnPctWorkedOut2026` (ID; the app labels it "Worked out by HuntPlan from the agency's
counts. Not published by IDFG."), `drawOddsAgencyLine`, `secondDrawing2026`, `nonResidentGeneralDraw2026`,
`noOddsReason` (ID). `data/FILE_MAP.md` in the Idaho pack (copied into `sources.json`) explains each Idaho field.

Pages must show the app's own labels with model/estimate fields (the app marks every 2027 figure as a projection,
not a published number, and every "worked out" percent as HuntPlan's).

### Last year's results on this year's hunts

The files under `data/states/` are never edited. As hunts are loaded (`src/data.mjs` `loadHunts`, `build.mjs`), two layers
are laid over them:

- `src/past-draw.mjs`: a 2027 hunt has no 2027 draw yet, so `applicants` / `successful` hold the 2026 draw's counts and
  `drawYear` says 2026 (no `drawYear`: the hunt's own year). `harvestYear` is the season of `harvestSuccess`. A hunt that is
  `isNew`, or has `areaChangedFor<its year>`, starts over: no counts, and the page shows the app's `drawNotes`.
- `src/agency-updates.mjs`: `data/agency-updates/<state>.json` holds corrections for one drawing (`year`). They reach the
  same codes that year and the next, as that year's results. Its tag counts never replace a newer year's. A code that no
  hunt takes must be listed in `notCarried` with the reason, or `tests/agency-updates.test.mjs` fails.

### Public vs paid inside `details`

**Tag counts are free** (Joe, 2026-12: "I want the tag counts to be free if you're just talking about how many
there are"), as in both apps, which show the tag number on free Hunt Finder cards and hunt pages
(`app/App.js` "2026 Tags", `states/id/src/pack/rules.js` `tagsText`/`unlimitedNote`). Free: top-level `tags`
(in `PUBLIC_FIELDS` since 2026-12) and the tag-count `details` fields listed below. Still paid even though they
contain the word "tag": tags drawn / successful applicants (`*Drawn*`), `modeledPreferenceTags` /
`modeledRandomTags` (the Oregon app's 75/25 odds model), `sameSeasonTagPressure`, and the tag columns inside
draw-result, history and second-drawing objects (`historicDrawTrend`, `secondDrawing2026`,
`nonResidentGeneralDraw2026`). Website pages show a hunt's tag count with `src/hunt-common.mjs` `tagCountText()`
(hunt pages, `/<state>/hunts/`, unit pages' hunt lists); hunt pages also show Idaho's zone tag limits and
nonresident tag limits by unit; `/oregon/premium-hunts/` shows each premium hunt's tag count.

`src/data.mjs` `PUBLIC_DETAIL_FIELDS` (allowlist; every other key is paid) and `publicFields(hunt)` (which now adds
`details: publicDetails(hunt.details)`). Public today:

huntNumber, huntName, huntNameNote, species, speciesAgency, series, pointKey, state, unitNumber, unitName,
unitCodes, huntArea, huntAreaCode, elkZone, elkTag, weaponType, weaponTypePrinted, bagLimit, seasonStart,
seasonEnd, seasonDatesText, seasonDates, seasonType, `tagsAuthorized<year>`, tagsIssued2026(+Label, Source),
tagsPrintedText, `residentTags<year>`, `nonResidentTags<year>`, `areaChangedFor<year>`, nonResidentTagLimitsByUnit, zoneTagLimits2026, isGeneral,
isNew, isYouth, isControlled, isExtraTagHunt, isOutfitterAllocated, isPrivateLandOnly, closedToNonresidents(+Note),
huntIdIsAgencyNumber, regulationPage, sourcePage, sourceFile, agencySource, restrictionNotes, boundaryDescription,
specialRequirement(+Source), cwdTestingRequired, officialDescription*, hasOfficialMap, mapSourceUrl, tmaMapUrl,
travelManagementArea, tmaDetails, accessNotes, conditionalAccessText, publicLandText, huntableLandText,
publicLandPercent, huntableLandPercent, idfgLandByManager(+Note), wildernessDetails, wildernessAreaNames,
wildernessRules, legacyHunts, legacySummary, transitionSource, deerTransitionNote, newHuntHistoryNote,
deerHerdRange*, deerHerdDataNote, deerPopulation2022, deerGrowth5Year, deerConcernLevel, bullCowRatio, buckDoeRatio,
herdObjectiveStatus, estimatedElkPopulation, elkSurveyUnit, elkDataSource, recapVideoKey, shownInApp.

Paid: everything else — all applicant/drawn/odds fields (`*Applicants*`, `*Drawn*`, `*DrawOdds*`, `*Pct*`),
`pointDrawRows`, `projected2027ByResidency`, `historicDrawTrend`, `historicFiveYearAverages`, `modeled*`,
`model*`, `targetPoints*`, `targetPointMethod`, `pointValueLabel`, `pointCreep*`, `drawLine*`, `secondChoice*`,
`secondDrawing2026`, `nonResidentGeneralDraw2026`, `drawOdds*`, `drawnPctWorkedOut2026`, `noOdds*`,
`successRate*`, `huntingPressure`, `sameSeasonTagPressure`, `drawNotes`, `description` (it embeds success rate and
target points), `drawOddsFiles`, `countsFrom`.

### Gating in the apps (what was found in `app/App.js`)

- Free: the Hunt Finder cards (hunt number, name, the odds label **for the user's own points and residency**,
  bag, season text, weapon, tags, public-land percent, chips) — the app's notice reads "Odds, seasons and rules on
  these cards are always free". Free users can open **3 full hunt pages per 12 hours** (`BASIC_DESCRIPTION_FREE_LIMIT`).
  The Guide tab is free. Unit videos (`UnitRecapVideos`) sit on the full hunt page, so free users see them within
  the 3 free opens.
- Pro (`proAccessActive`, RevenueCat entitlement `pro`): My Hunt Plan / Strategy, Hunters and party, Draw
  applications (five choices with second-choice odds), Premium Hunts, Saved and target hunts, **All Hunts "with
  full odds tables and history"**, Tools and research (maps, TMA library, access permits, seed calculator).
- So the website split above (point-level tables, projections, history, harvest = paid) matches the app's Pro
  line. Top-level `tags` is free on the website too (decided by Joe, 2026-12). One difference still to decide with
  Joe: the app shows one odds label per hunt free; the website keeps every odds figure paid.

## `data/app/<slug>/` file shapes

All have `{ state, pack, from }` plus:

- `identity.json` → `identity: { appName, appNameSpaced, stateName, agency, expoName, expoSlug, appVersion,
  iosBuildNumber, iosBundleIdentifier, androidPackage, androidVersionCode, dataVersion, appStoreId (from the app's
  App Store promo URL, else null), entitlement, entitlementAliases, productIds { monthly, yearly }, urls
  (HUNT_PLAN_URLS: marketing, privacy, support, terms, appleEula, preferencePoints, preferencePointsHelp,
  appStoreRedeem), pointsShareType, assets { icon, splash, adaptiveIcon, appIconModule, appSplashModule },
  remoteConfig (remoteConfig.json without keys) }`.
- `guide.json` → `guide: { GUIDE_REVIEWED, OFFICIAL_LINKS, DRAW_STEPS[{icon,title,text}], GUIDE_TOPICS[{key, icon,
  title, summary, sections[{heading, points[]}]}], WEAPON_GUIDE{<key>:{icon,title,label,regKey,oneLine,need[],good}},
  DATA_HONESTY[], weaponNeedLines{<weaponKey>:{any|<species>: [lines]}} }` (`weaponNeedLines` is the pack's
  function evaluated for every weapon × species).
- `text.json` → `text: { TOOL_LINKS, TOOL_SECTIONS[{heading, items[]}], TOOL_ACCESS_ROWS[[name, button, url, note]],
  TEXT, TOOL_TEXT }` (keys listed in the app's `app/STATE_PACK.md`).
- `species.json` → `species: { OFFICIAL_DESCRIPTION_SPECIES, SPECIES, WEAPONS, BAG_FILTERS_BY_SPECIES,
  AI_SPECIES_PLAN_OPTIONS, POINT_KEYS, POINT_KEY_TO_SPECIES, SERIES_LABELS, AI_REGION_FILTERS, SPECIES_META,
  HOME_SPECIES_ORDER, RANDOM_DRAW_SPECIES }`.
- `regulations.json` → `regulations: { REGULATION_NOTES { youth[], weapons[{title, body, source, sourceUrl}],
  deerTransition[], dataGaps[] …}, REGULATION_SOURCES? (ID: [{kind, heading, text, file, pdfPages, …}]) }`.
- `rules.json` → `constants` (every `export const NAME = <string|number literal>` in `rules.js`, e.g.
  `STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD`, ID's `COMPUTED_LABEL`, `NO_POINTS_TEXT`), `nonResident { RESIDENCY_OPTIONS,
  <fee constants>, nonResidentFeeRows: [[label, "$amount"]], nonResidentStateInfoBullets: [] }` (fees are the app's
  planning prices; the app says to verify with the agency), `rulesMarkdown` (pack `RULES.md`, ID only today).
- `units.json` → `units: [{ code, names[], access[], landOwnership[], wilderness[], mapLinks[], videoKeys[], hunts[] }]`
  sorted by code. Every element is a copied row; `hunts` = hunt codes whose HuntYear `units` contain `code`.
- `unit-access.json` → `files: { unitAccessDetails: { <unit>: [{ unit_number, unit_name, access_category, status,
  acres, pct_of_unit, basis, notes, source_url }] } }`.
- `land-ownership.json` → `units: [row]` (unit_type `*_WMU`/`*_GMU`) and `huntAreas: [row]` (Oregon 2026 deer hunt
  areas, Idaho hunt areas); each row is the app's 38-column row plus `sourceFile` (the file stem). Values are the
  app's strings (`"65.64"`, `"N/A"`).
- `wilderness.json`, `tma.json`, `unit-map-links.json`, `official-descriptions.json`, `harvest.json`,
  `premium-hunts.json` → `files: { <file stem>: <the app file, unchanged> }`.
  `harvest.json` (OR `odfw_2025_harvest_by_hunt`, ID `idfg_2025_harvest_by_hunt`): `{ source, published, url,
  note, hunts: { <key>: { hunters, days, harvest, …, successPct, odfwLines|idfgLines } } }`.
- `maps.json` → `manifests: { <manifest stem>: … }` (asset paths relative to the pack, e.g.
  `assets/maps/elk/oregon_elk_wmu_map.png`; images are **not** copied — link `unit-map-links.json` `sourceUrl`,
  `mapSourceUrl`, `tmaMapUrl` instead), `mapSources` (layer sources, sha256, unit names), `note`.
- `videos.json` → `baseUrl`, `config`, `version`, `updated`, `videos: [{ key ("elk:46"), species, unit, title,
  poster, posterUrl, parts: [{ key, title, blurb, seconds, url }] }]`. `url = baseUrl + key`; `null` when the app's
  `baseUrl` is empty (Idaho: no videos yet).
- `draw-odds.json`, `projected-odds.json` → `files: { <stem>: { file, meta, year, matchedHunts, alreadyInHunts,
  unmatched: { <collection>: [records] } } }`. Records that match a hunt are in that hunt's
  `details.drawOddsFiles`; `unmatched` keeps the rest (Oregon premium hunts `L10…`, Idaho nonresident general zones
  without a hunt line, Idaho Super Hunt), so no record is lost.
- `hunts-meta.json` → `year`, `huntCount`, `meta`, `metadata`, `tmaAreas` (the copy inside `hunts.json`; it differs
  from `data/tmaAreas.json` in Oregon, both are kept).
- `sources.json` → `registry` (the `<slug>-app-*` records), `sourceRecord` (ID `sources/source_record.json`: one
  entry per agency file with url, published, retrieved_utc, sha256, used_for), `regulationSources`, `officialLinks`,
  `dataHonesty`, `fileMetadata { <app path>: { meta | source | url | published | note … } }`,
  `documents: [{ path, text }]` (markdown).

### `extra/` files

Idaho (app commit 528d8fb) added four files that the app's core does not read yet. The website does not read them
either; it shows what the app shows:

| File | In the app | On the website |
|---|---|---|
| `id_2026_hunt_cards.json` (per hunt: application codes, youth rules, steps note, quota card) | no screen; the codes and quota line are also written into each hunt's `description`, shown under "Regulation Description" | not read. Hunt pages show the two lines from `description` ("Application codes (IDFG)" and "Tag quota (In plain words, by HuntPlan)") word for word (`src/hunt-pages.mjs` `applyLines`). `description` itself stays paid (it carries the harvest success rate) |
| `id_2026_draws.json` (66 drawings and tag sales) | no screen; the Guide topics "Step by step: Idaho drawings" and "Quotas" are built from the same IDFG export (`states/id/scripts/build_id_guide_topics.py`) | not read; the Guide topics come through `guide.json` |
| `id_2026_glossary.json` (162 IDFG terms) | no screen; the Guide topic "Definitions" is built from the same export | not read; the Definitions topic comes through `guide.json` |
| `id_2026_records_not_in_v1.json` (80 hunts left out of version 1: turkey, swan, crane, landowner, DAV) | not shown (decision 10) | not read, not shown |

`regulations.json` `REGULATION_SECTIONS` (all 3,186 IDFG rule sections) is in the same position: the app's comment
says "Not read by the core yet", so the website does not show it either (the regulation-notes page reads only
`REGULATION_NOTES` and `REGULATION_SOURCES`). When the app starts showing any of these, port that screen.
`scripts/validate-data.mjs` checks every `extra/` file (wrapper, `record_count`) and that the Idaho hunt cards cover
exactly the year's hunts and agree with each hunt's application-code and tag-quota lines.

## `data/app/manifest.json`

```
{ repo, repoUrl, ref, commit, syncedAt, contentHash,
  states: [{ slug, code, pack, layout, appName, stateName, agency, appVersion, build, dataVersion, verifiedAt,
             huntCount, huntsShownInApp, years, unitCount, videoCount, videoPartCount, sourceCount,
             files: [paths under data/], contentHash, origin: { repo, repoUrl, ref, commit, syncedAt } }] }
```

Schema: `data/schema/app-manifest.schema.json`. `src/data.mjs` exports `loadAppManifest()`, `appStateInfo(state)`
and `loadAppFile(state, name)`.

## Source registry

The sync rewrites only the `<slug>-app-*` entries of `data/sources/<slug>.json`; curated entries are kept:

| id | category | url |
|---|---|---|
| `<slug>-app-hunts` | hunt-codes | the pack's `data/hunts.json` on GitHub at the synced commit |
| `<slug>-app-regulations` | regulations | the guide's `OFFICIAL_LINKS.regs` |
| `<slug>-app-draw-results` | draw-results | the odds files' own `source_url` when they share one, else the pack's `data/` folder on GitHub |
| `<slug>-app-harvest` | harvest | the harvest file's `url` |

`publisher` = `hunts.json` `meta.agency`, else the curated registry's publisher; `year` = data year; `retrievedAt`
= `verifiedAt`. Note: the GitHub links point at the app repo; if it is private, visitors cannot open them.

## Validation (`scripts/validate-data.mjs`)

Adds: files with `origin` must carry `details` on every hunt; Oregon app hunts may use `random` and `other`
(`OREGON_APP_DRAW_TYPES`; the CSV importer still allows only `preference-point`/`premium-random`); the manifest
matches its schema and every listed file exists; every `data/app/<state>/*.json` names its state and `from`; no
key- or token-like value anywhere under `data/`. Today's real data: 0 errors, 2 warnings (Oregon CR101 and SH102:
the app's totals are one more than resident + nonresident; kept as the app has them).

## Size and what is dropped

- Dropped from hunt `details` only: `searchBlob` and `legacySearchText` (lowercase search strings the app builds
  from the other fields; ~0.5 MB for Oregon). Nothing else is dropped.
- Generated JSON is minified. Sizes at this sync: `data/states/oregon/<year>.json` 12 MB, `data/states/idaho/2026.json`
  8.6 MB, `data/app/oregon` 1.4 MB, `data/app/idaho` 3.4 MB. The public JSON the build writes is ~2.1 MB (OR) and
  ~3.7 MB (ID). The biggest paid parts are `drawOddsFiles` (3.0 MB OR), `projected2027ByResidency` (3.0 MB OR,
  1.0 MB ID), `modeledDrawOddsByPoint` and `pointDrawRows`.

## How the app's JavaScript is read

`scripts/lib/pack-sandbox.mjs` runs the pack modules (`identity.js`, `content.js`, `text.js`, `species.js`,
`regulations.js`, `recapKeys.js`, `plugins/nonResident`) in a `node:vm` context with code generation from strings
disabled, an in-context `require` that can read only JSON inside the pack (parsed in the sandbox), stubs for
images, the app core and npm packages, `purchases*.json` stubbed to `{}`, and a 5 s limit per call. No host object
reaches the sandbox, so app code has no `fs`, network or `process`. `rules.js` is not run: only its literal
`export const` values are parsed. Results leave as JSON.
