# Western states' data (foundation)

How the 10 new western states (AK AZ CA CO MT NM NV UT WA WY) get from the app repo into the website. The plan
and rules are in `docs/WESTERN-PLAN.md`. Idaho's draws, glossary, regulations and planner are imported too, for
cross-state pages; Idaho's hunt pages stay on its app pack (`data/states/idaho`).

## 1. Import: `scripts/sync-western-data.mjs`

```
node scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout> [--out .cache/western] [--check]
```

Reads `state-data/<st>/app/{hunts,odds,draws,regulations,glossary}.json` and `check.txt` (it fails unless the last
line ends `problems: 0`), `planner-data/<st>/planner.json` and `state-data/_shared/DRAW_SYSTEMS.md`. It moves
fields and never computes a value. Hunts are grouped by the app repo's own planner engine (`planner/load.js`
`loadState` / `joinHunts`, run from the same checkout), so the website and the Western planner name the same
hunts and attach the same `hunt_features` and `history` lines.

Writes `.cache/western/<slug>/` (gitignored, ~650 MB) and the committed `data/western/manifest.json`: app commit,
sha256 and size of every source file, record counts, each state's `check.txt` line, and `generated` = the newest
`generated_utc` / `built_utc` in the source files (so the same checkout always gives the same manifest).
`--check` writes the cache but not the manifest, and fails when the manifest it would write differs from the
committed one. CI (`ci.yml`, `sync-and-deploy.yml`) checks out ORHUNTPLAN sparsely at the manifest's commit and runs
it with `--check`; a sync run reads the tip of `APP_REPO_REF` and commits the new manifest after every check passes.

Every source line is accounted for: each `hunts.json` line is on exactly one hunt (current year or `otherYears`) or
in `unattachedLines` (Nevada's 47 whole-hunt total lines, whose unit groups NDOW draws separately); each
`odds.json` record is on exactly one hunt or in the state's paid `odds_unattached`; every planner `history` and
`hunt_features` line is attached to its hunt or kept in the state's paid `history_unattached` /
`features_unattached` (all unattached history lines are the agency's "not matched" lines). Every record carries
`_ref` (`hunts.json#123`, `odds.json#45`, `planner.json#history[6]`), its place in the source file.

## 2. Hunt codes (`/<slug>/hunts/<code>/`)

One stable, URL-safe code per hunt, unique per state (`scripts/sync-western-data.mjs` `assignCodes`):

1. `codeSlug(join key)`: the agency `hunt_id`, or the export's `hunt_key` where the state is joined by hunt_key
   (AK, AZ, NM, WA). `codeSlug` = lower case, every run of other characters → `-`.
2. `-<species>` when two species' hunts share that key (Montana `100-00` deer B and elk B → `100-00-deer`,
   `100-00-elk`; Wyoming).
3. `-<units>` for a line the agency draws separately under one hunt number (Nevada unit groups → `2151-011`,
   `2151-012-013-014`), from the planner's record id.
4. Longer than 60 characters → cut to 48 at a `-` + `-` + 8 hex digits of sha256(planner record id).
5. `-2`, `-3` … only if two hunts would still share a code (file order).

Multi-year: Alaska keeps a hunt number's 2026 and 2027 records under one hunt_key; that is one hunt, the newest
year is the current record (as the planner treats it) and the older year's lines are on `otherYears`. New
Mexico's 2026-27 hunts have their own codes (NMDOW renumbered them for 2027-28); they stay separate hunts with
`current: false` (`hunt_features.plan_for`), kept for their draw history.

### Several lines, one hunt

A hunt can be several `hunts.json` lines (Montana's districts under one license number, New Mexico's hunt areas
under one hunt code, a general private-land line and a drawn line under one New Mexico pronghorn code). CLAUDE.md:
a hunt listed under several units gets one whole-hunt figure. The importer (`mergeLines`) never sums and never
picks one line for all:

- `units`: one line, its list as printed (a unit printed twice stays twice); several lines, the first line's list,
  then each later line's units not listed yet.
- `weapon`: the weapon every line prints; when they differ, every line's weapon "; "-joined, listed in `weapons`.
  The Hunt Finder's weapon filter reads the words, so it matches any of them.
- `tags_*` with `tags_basis`: `line` (one line), `whole` (the agency's printed whole-hunt total line),
  `same` (every area line prints the same figure) or `by_line` (the lines differ: `tags_*` are null, the page's
  "Tags by line" table and the Finder's `tags.lines` give each line's own figure).
- A whole-hunt line (`extra.is_whole_hunt_total`) counts only when the agency printed the total: not when the
  export says it added the lines up (Nevada `total_printed_by_agency: false`, New Mexico `computed: "… sum …"`).
  `wholeHunt` keeps it. Nevada's TOTAL lines stay in `unattachedLines` (they are not a hunt of their own) and are
  also shown on every unit group page of their hunt number (`wholeHunt.scope: "hunt number"`), with the reasons of
  their no-odds records.
- `kinds`: every line's kind (Finder kind filter matches any). `tags_as_printed`: the agency's "Unlimited" / "UNL"
  when no number is printed.
- `draws`: every line's draw entries, each once; two entries are the same only when every field matches.

## 3. Public and paid (`src/western-fields.mjs`)

Paid (Pro) never goes into static HTML or public JSON: every `odds.json` record (counts, odds, by-point-level),
planner `history`, the paid `hunt_features` fields (`PAID_FEATURE_RE`: harvest, trophy, public land, wilderness,
ownership, road access, points needed, draw results), hunts.json `extra` keys with applicants or success
(`PAID_EXTRA_RE`) and `quota.<pool>_draw` draw results (`PAID_QUOTA_RE`). The public side keeps, per odds record,
only `residency`, `pool`, `year`, `odds_year` and the agency's `no_odds_reason`, plus `residency` flags
`{R, NR, combined}`. `residency: "combined"` is never split. `computed_label`, `no_odds_reason`, `source`,
`null_reasons` (split by the field they explain) are always kept.

### 3a. Paid figures inside public text (`withholdPaidText`)

Agency lines often print a paid figure next to public ones. Before anything is written, `src/western-data.mjs`
(hunts, unattached lines, draws, regulations, glossary, planner notes) and `src/plan-emit.mjs` (planner `pub-*.json`
and `meta.json`) pass every public record through `withholdPaidText(slug, value, textFilter(slug))`:

- **Paid lines** (`paidTextIndex`, built from `hunts.paid.json`): every quoted line in a paid record (odds
  `source_lines`, history, harvest) that prints two or more of that record's own paid figures. The hunts' own
  listing rows (`lines[].source.line`) are never in the set.
- **Paid tuples** per hunt: the figure cells of its paid `extra` (Washington `2025 APPS/AVG POINTS` "70/12",
  California's Digest row applicants / max-point applicants / success), matched as consecutive numbers in a table
  row (dates left out).
- **Formats** (`PAID_TEXT_RE`): California's Digest success % and ♦ mark, Washington's trailing APPS/AVG cell,
  Wyoming's draw-report lines (also the landowner reports, which have no paid record); `SUCCESS_TEXT_RE` for a
  success rate in a hunt's prose (Utah's biologist notes).
- **Working notes** (`INTERNAL_NOTE_RE`, `FIELD_NAME_RE`): who has to decide or download what, the work session,
  refused hosts, scripts, internal files and field names (`extra.…`, `` `sources` ``, `data/<file>.json`). The
  part of the parenthesis, the phrase ("in `sources`"), the clause or the sentence is dropped; brackets are never
  cut open, and a sentence that only points at a field ("see extra.otc …") goes whole. Agency text has no such
  names, so it is never cut.

A quoted line is dropped whole and its object gets `paid_line_withheld: true` (the hunt page, glossary and rules
pages keep the file and page and say the line is part of Pro). Prose loses only the sentence, and its object gets
`paid_text_withheld: true` (a regulations section keeps its heading, source and other sentences, with a note).
The paid shards keep everything withheld, verbatim with its source: each line, sentence or field taken out of a
hunt is on its PaidHunt `withheld` list (`[{ kind: line | sentence | field, paths, ref, source, text | value }]`,
`src/western-fields.mjs withheldCollector` / `withheldForPro`, leaving out lines Pro already shows from the odds
records) and the hunt page's Pro section shows it (`public/js/western-hunt.js`, "Agency text with draw figures").
Items of regulations, glossary terms, draws and unattached lines are on the state's paid `withheld` list
(`paid/state.json` parts). A rules section or glossary line says "part of HuntPlan Pro" only when a hunt's Pro
section shows the text (`proHolds`); otherwise it is marked `paid_not_in_pro` and the note says it is left out
because it prints draw figures. The planner's withheld text must be held by Pro too, or `emitPlanner` stops. The
build prints the counts per state. `scripts/check-paid-text.mjs` (run by
`scripts/qa.mjs`) reads the paid lines and each hunt's tuples back from the sealed paid shards and fails if any
public shard, public JSON, static page or rendered hunt page still holds one, or a working note.

## 4. Loader: `src/western-data.mjs`

`westernSlugs()`, `crossStateSlugs()`, `westernState(slug)` → `{ slug, st, name, manifest, hunts, unattachedLines,
draws, regulations, glossary, drawSystemsText, plannerPublic }` (public), `westernPaid(slug)` →
`{ hunts: { <code>: PaidHunt }, state }` (build only), `westernHunt(slug, code)`. A missing cache returns `null`
and warns once; pages then show Data Coming Soon. Record shapes are documented at the top of the file.

## 5. Build: `src/western-emit.mjs` (called by `build.mjs`)

| Path | Public? | What |
|---|---|---|
| `dist/_data/w/<slug>/pub/index.json` | blocked | `{ count, shardSize: 100, shards, codes: { <code>: "000" } }` |
| `dist/_data/w/<slug>/pub/<shard>.json` | blocked | `{ hunts: { <code>: PublicHunt } }`, ≤100 hunts |
| `dist/_data/w/<slug>/pub/draws.json` | blocked | the state's draws |
| `dist/_data/w/<slug>/paid/<shard>.json` | blocked | `{ hunts: { <code>: PaidHunt } }`, same shard numbers |
| `dist/_data/w/<slug>/paid/state.json` + `state-<key>-<n>.json` | blocked | state-level paid lines, in parts of ≤4 MB |
| `dist/data/w/<slug>/index.json` | public | Hunt Finder list: `HUNT_FINDER_FIELDS` only (`open` / `youthOnly` by the planner's openTo / youthCheck rules) + `deadlines` (draws.json apply dates by draw id) |
| `dist/_data/w/<slug>/paid/finder.json` | blocked | Pro filter figures per hunt (`src/finder-emit.mjs` finderPaidRow), served by `GET /api/w/finder` |

The build prints the dist file count and fails over 19,000 (Cloudflare Pages: 20,000 files, 25 MiB per file;
the emitter refuses any file over 20 MiB). The same limits (plus no file over 24 MiB and the _headers /
_redirects / _routes.json rule counts) are in `scripts/check-dist-limits.mjs`, run by `build.mjs`, `scripts/qa.mjs`
and both workflows before any upload.

Sitemap: `dist/sitemap.xml` is a sitemap index (`src/sitemap.mjs`) of `sitemap-pages.xml` (static pages) and
`sitemap-hunts-<slug>.xml` (every code in `_data/w/<slug>/pub/index.json`, as `/<slug>/hunts/<code>/`), at most
45,000 URLs per part. The hunt parts are written only once `functions/<state>/hunts/[code].js` exists.
`HUNTPLAN_BUILD_PROFILE=1 node build.mjs` prints the time and memory of each build step and section module.
`node scripts/qa.mjs --no-build --functions` runs `wrangler pages dev dist` and checks Function-rendered hunt
pages (`QA_FN_SAMPLE`, default 3 per state) and that every spelling of `/_data/…` is blocked. With `HUNTPLAN_REQUIRE_WESTERN=1` (set by CI after the import) a
missing cache fails the build.

## 6. Functions

`functions/_lib/western.js` reads the shards through `env.ASSETS` (small LRU of 8 parsed files per isolate).
`GET /api/w/hunt?state=<slug>&code=<code>` → 200 `{ state, code, access: "included", paid: true, commit, hunt:
PaidHunt }` for entitled users; 403 `{ code: "subscription_required" }` otherwise; 404 `not-found` / `no-data`;
400 for a state that is not western. Access: `Access.western = { <slug>: "included" | "locked" }`, included only
through an entitlement mapped to `"all"` (`all_states`) or `"western"` (entitlement id `western`, or any id or
product mapped to `"western"` in `REVENUECAT_ENTITLEMENT_MAP`). `state_<slug>` and the apps' `pro` never unlock
them, and `Access.states` (Oregon, Idaho and the registry) is unchanged.
`GET /api/w/finder?state=<slug>` → 200 `{ state, access, paid: true, commit, hunts: { <code>: finder row } }` for the
same users (the Hunt Finder's Pro filters); 403 `subscription_required` otherwise.

## 8. Hunt Finder (`/hunts/`)

**"What can you draw?"** (points search) follows OR HuntPlan's Find Hunts screen: No drawing, Good chance (50% or
better), Possible (25% to 49%), Long shot (under 25%), plus Points needed and No draw figures.
- `src/finder-rules.mjs` (build): which points a hunt uses, how each residency gets the tag, who it is closed to and
  who may use it. State rules the planner engine doesn't read live here, never in `engine/western` (a byte copy).
- `public/js/finder-fit.js` (browser and tests): reads the agency's own line at the hunter's points. No percent is made
  up where nobody applied. A good chance rests on five applicants or more.
- `public/js/finder-hunter.js`: home state and points, kept in the Western planner's profile. Points kept per licence
  type or category (Montana, Nevada, Washington, Utah bear: `public/js/point-types.js`) use the id `<planner system>.TYPE`.
- `src/finder-reports.mjs` (build) and `public/js/finder-reports.js` (catalog, browser and tests): the "Harvest, herd and
  land reports" filters. The build moves each state's figures into the paid row (`rp`, `gr`; Oregon and Idaho: `reports`,
  `publicShare`) under one key per kind of report; the catalog holds its words and the states that report it, and
  `tests/finder-reports.test.mjs` checks that list against the files. A hunt with several units or herds keeps each
  figure, and a filter asks whether any fits. The only worked-out figures are days per hunter, antler-class shares and
  public land added up by area. Montana reports by district and California antlers by deer zone, and the labels say so.
  Oregon's newer deer hunts carry the 2025 hunt they replaced, as in the app. Public row fields: `cat` (the agency's
  hunt type), `prv` (private land only), `wait` (waiting period in years, 999 = once in a lifetime).
- One drawing printed on two lines (Montana 411-20) carries all its results on both: `shareTwinOdds` in the sync script.

`public/js/hunt-finder.js` searches Oregon, Idaho and every western state at once; filter logic is
`public/js/finder-core.js` (no imports; tested in `tests/finder.test.mjs`). A western state's list loads only when
it is picked; filters live in the URL. Saved western hunts use the id `w:<slug>:<code>` (`functions/api/saved-hunts.js`).

## 7. Draw deadlines (`src/deadlines-pages.mjs`)

`/deadlines/` (every state's draw dates in one list), `/<slug>/draws/` (every draws.json record in full) and
`dist/deadlines/<slug>.ics` + `all.ics` (one all-day event per ISO date a record publishes; `calendar_position` is the
app's placement of a month-only date and never becomes an event). Agency file names in the cites are linked through
the committed `data/western/draw-sources.json`, written from each state's `sources/source_record.json` by
`node scripts/sync-draw-sources.mjs --app-dir <checkout>` (`--check` fails when it is out of date). Re-run it after a
western sync. Oregon has no draws.json: its two dated lines come from the OR HuntPlan app text and print no year, so
they are listed without a calendar date and get no ICS event.

## Harvest by year

The app repo's `state-data/<st>/app/harvest_history.json` holds each state's harvest report lines for its last seasons.
The sync copies it to `.cache/western/<slug>/harvest_history.json` when it is there; without it nothing changes.
`src/harvest-history.mjs` joins the lines to hunts and adds the paid field `harvest_by_year` (Oregon's and Idaho's app-pack
hunts get `details.harvestByYear` on the paid record). Oregon's file goes to `.cache/western/oregon/`, never to `data/`. `public/js/harvest-years.js` shows it on both kinds of hunt page.

A year shows only when the report itself names the same thing. The rules per state are at the top of
`src/harvest-history.mjs`. Nothing is added up or worked out, with one exception: an Oregon hunt that ODFW prints on several
unit lines gets one whole-hunt figure, as in the app, and the page says so. Eastern Oregon's deer hunts were renumbered for
2026, so they show the lines of the former hunts that ODFW's conversion table matches at 50% overlap or more, labeled as
former hunts. A report that prints 0 hunters beside animals taken did not
count hunters, so the page says "Not published".
