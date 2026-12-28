# How the draw figures work

What each draw figure on HuntPlan is, where it comes from, what HuntPlan works out, and what can't be shown. The code is
`public/js/odds-model.js` (hunt pages) and `public/js/finder-fit.js` (Hunt Explorer and `/draw-odds/`).

## Rules for every state

| Case | What is shown |
|---|---|
| The agency prints a percent | That percent, named as the agency's |
| It prints who applied and who drew, but no percent | drawn ÷ applicants × 100, to 1 decimal, named "Worked out by HuntPlan" |
| 0 applicants | "No one applied". No percent, even where the agency's file prints 100% or 0% |
| More drew than applied (someone won on a later choice) | Both counts, no percent |
| 1 to 4 applicants | The percent, striped, with "few applicants" |
| A count is missing | "Not published", never 0 |
| Drawings or residencies with their own counts | Shown apart. HuntPlan never adds them |
| Years | Only years matched to this hunt. If the history file and the drawing's own record count different people, the older years are left out and the page says so |

- **First choice.** Applicants are first-choice applicants unless a state's row below says otherwise.
- **Lowest points that drew** is the lowest level with at least one tag. In a bonus or weighted draw that can be one lucky
  hunter, and the page says so. A printed range ("< 10") is quoted, never drawn as a number.
- **Your points** are matched to the exact line, else to the narrowest printed range that holds them. No line, no figure.
- There is no forecast, except the Oregon app's own 2027 range, always labelled as a HuntPlan projection.

## What each state supports

Y = yes, – = the agency does not print it or HuntPlan does not have it.

| State | Whole result | By points | Drawings shown apart | Residency | Lowest points | Draw years | Tags by year | Harvest |
|---|---|---|---|---|---|---|---|---|
| Oregon | Y | Y | – | R, NR, all | Y (2026), target by year | 2021–2026 | Y | Y |
| Idaho | Y | no points | second drawing, NR general | R, NR, all | no points | 2026 | – | Y |
| Alaska | percent only | no points | Tier II | by hunt | no points | 2022–2026 | Y | some |
| Arizona | Y (2026) | Y | bonus pass and later | R, NR | Y | 2022–2026, applicants | Y | Y |
| California | deer 2025 | Y | – | together | deer | 2022–2026, applicants | Y | percent |
| Colorado | Y | Y | youth, landowner, secondary | R, NR | Y | 2022–2026 | whole hunt | Y |
| Montana | Y | Y | landowner | R, NR | Y | 2022–2026 | Y | – |
| Nevada | Y | Y | – | R, NR | Y | 2021–2025 | Y | Y |
| New Mexico | Y | no points | outfitter | R, NR | no points | 2022–2026 | whole hunt | percent |
| Utah | Y | Y | adult, youth; bonus round | R, NR | Y | 2022–2026 | 2026 only | Y |
| Washington | – | – | – | together | – | 2021–2025, applications | Y | Y |
| Wyoming | point drawings | point drawings | preference, random, special, leftover | R, NR | Y | 2022–2026 | Y | by area |

## State by state

**Oregon** (ODFW draw reports, in the app's record). Whole result and each point level: worked out. 2026 deer hunts are
new, so no earlier year is joined; the page names the old hunts. For 10 hunts ODFW's total is 1 off the sum of its point
rows; both are shown as printed. The app's "target points" are HuntPlan's own reading, not ODFW's. The Hunt Explorer and
`/draw-odds/` use the app's estimate for a level, which pools low levels, so it can differ from the hunt page's actual
row. Pronghorn and antlerless deer have one table for everyone together; sheep and goat have no points.

**Idaho** (IDFG controlled hunt odds). IDFG's percent first. All 1,202 checked against drawn ÷ applicants agree within
rounding. No points. HuntPlan holds one year. Second choice is printed for residents and nonresidents together.

**Alaska** (ADF&G drawing supplement). Counts are applications, not people: one person may send several. ADF&G prints the
percent, "<1" as words, and no drawn count, so nothing is worked out.

**Arizona** (AZGFD bonus point pass report and draw odds file). Whole result = first choice. At each point level AZGFD
counts first and second choices together, so levels add up to more than the total. The bonus pass and later passes are
shown apart. Earlier years have applicants and permits but no first-choice drawn total.

**California** (CDFW Big Game Digest). Deer: 2025 applicants and drawn; 2026 prints applicants only, so 2025 opens first.
Elk, pronghorn and sheep: applicants and quota, never who drew. Residents and nonresidents are printed together.

**Colorado** (CPW draw recap reports). Adults, youth and landowners are separate columns and are shown apart. Hunts only
youth can enter are named Youth, not Resident. Tags are the whole hunt's quota. "3+5" for moose, sheep and goat means 3
preference and 5 weighted points; HuntPlan does not guess which column a typed number belongs to. In 71 records CPW's
"Drawn Out At" cell is higher than the lowest level where someone drew; both are shown.

**Montana** (FWP drawing statistics). Worked out for the whole result; FWP's percent at levels where it prints one.
Landowners apart. In 74 records FWP's level report and total differ slightly; both stay as printed. FWP prints no harvest
success that HuntPlan has.

**Nevada** (NDOW draw reports). 2025 results on 2026 hunts, only where the hunt matches; otherwise the page gives the
reason. Worked out.

**New Mexico** (NMDGF draw results). Resident, nonresident and outfitter pools. Licences are for the whole hunt. No points.
The 2027 hunts have new numbers. Where one 2026 hunt matches exactly, its result stands in, marked with the year and old
number (`src/older-results.mjs`); the rest have no figure.

**Utah** (DWR odds reports). Bonus and regular rounds, adult and youth apart. Permit quotas only for 2026.

**Washington** (WDFW). Applications and average points only. WDFW's results page is out of date (last updated June 2021, by its
own note), so there is no percent anywhere: last year's permits and applications are shown instead.

**Wyoming** (WGFD demand reports). Preference point drawings have issued licenses and a percent by level. Random drawings
print the quota and applicants only. On some lines WGFD's percent is lower than issued ÷ applicants, because it counts the
licenses left at that line, and a party can go over; HuntPlan shows WGFD's percent and a note.

## How it was checked

`tests/odds-model.test.mjs` compares every charted record, past year and point level in the ten western states with its
source record, and looks for the applicant count in the agency line that record quotes. It also compares Oregon and Idaho
with the app record. `tests/draw-odds.test.mjs` compares `/draw-odds/` with the Hunt Explorer's result, hunt by hunt.
