# Find my hunts (`/start/`)

Six questions (states, animals, home state, points, yearly budget, how soon), then suggested hunts and three plans.

| Plan | Years | What is in it |
| --- | --- | --- |
| Short | now to 4 | Hunts with no drawing, random draws without points, and points the state caps low (Montana's combination license) |
| Medium | 5 to 10 | Points plans, added up over the years on the slider |
| Long | 11 and up | The same, up to 30 years. Starts at 20 |

Files: `src/start-pages.mjs` (page), `public/js/start.js` (screen), `public/js/start-picks.js` (suggested hunts, no DOM), `public/js/start-years.js` (20-year plan, no DOM), `public/js/start-core.js` (sorting and sums, no DOM),
`src/point-costs.mjs` (what a waiting year costs), `public/start.css`, `tests/start.test.mjs`.

## The sum

Drawing in year N costs N - 1 waiting years plus the full price of the hunt. Arizona elk, nonresident, 20 years: 20 licenses
at $160, 19 points at $15, one $15 application and a $650 tag, $4,150.

- Prices are today's. No price rise is guessed, and the page says so.
- `src/point-costs.mjs` holds cost ids only. Amounts, names and quotes come from the fee files (docs/COSTS.md). The build
  stops when an id is gone, so check this file when a state's yearly fee ids change (docs/YEARLY-UPDATE.md).
- The waiting years use the point-only purchase and the license the state asks for first.

## Suggested hunts

1. **Near your points**: the level a hunt took in the last draw is no more than 3 under and 2 over the points entered (`NEAR`).
   Levels already reached come first, the highest first, then the closest above. With no points entered, nothing is near.
2. **What matters to you**: open by itself when nothing is near. Success, trophy, draw chance, tags or price, plus area, a
   lowest success rate, and male or antlerless. A hunt without the agency's figure is counted and left out. Success from fewer
   than 10 hunters is left out too. Trophy figures are ranked inside one state, animal and measure, since agencies measure
   differently, and herd ratios rank behind antler size and quality labels.

Each state and animal gets three places before any gets a fourth. Every row links its hunt code to the hunt page.
Tags, price and male or antlerless are free. The rest is Pro, and the points match is Pro.

Left out of every suggestion: private-land-only hunts, and hunts only some hunters may use (mobility impaired, military,
veterans, youth, Hopi hunts, outfitter tags, guided nonresidents, Washington's Master Hunters, Fort Carson and Piñon Canyon in Colorado, Utah's elk control that
needs another permit first), and pursuit-only permits. So are ODFW's antlerless elk damage tag ("Do not purchase this tag unless you
already have access to a place to hunt") and permits listed with no season. The agency's words are read in the
hunt's name, limits, weapon and odds note (`someOnly`). "Not for me" hides a hunt in this browser (`hp_start_passed`) until it is brought back.

## Your next 20 years (`public/js/start-years.js`)

The home state is always in this schedule, picked or not: it is the short-term option between other states.
One schedule for this hunter, from their points, home state, animals, budget, how often they hunt and what matters:

1. Up to six points plans: two long (11 years and up), two medium, two short, picked for the best hunt they lead to and
   spread over states and animals. With a budget, points take half of it at most, and each held hunt must fit its own year.
2. A held hunt goes in the first year the points reach the level of the last draw (one more where only the lowest level
   drawn is known). The points then go back to zero and start again, after the state's wait where it has one.
3. Other hunting years take the best hunt reachable then. The state and animal of the years just before count against it.
   A random draw is planned on only if half or more drew last time; others are "long shots". A hunt comes up a second time
   only in a year when nothing new fits, and the row says so; a drawn hunt never two years running.
4. If holding points leaves more than half the hunting years without a new hunt (one state, one animal), the schedule is
   worked out again holding points 5 to 10 years at most, then not at all, and that one is used when it fills at least three more years with new hunts.
5. State waiting periods are kept (`yearsOut`): the agency's years where it prints them (Montana 7, Colorado sheep and goat 5,
   Nevada 10, Utah 5, 5 and 2 even where a hunt's own record says 0), else a second sheep, goat, moose or bison from one state is
   never planned. Alaska prints no general wait. A Utah resident gets one limited-entry deer, elk or pronghorn plan and one
   once-in-a-lifetime plan (R657-62-18); general-season deer is outside both. An Idaho hunter sits out a year after a drawn
   hunt for the same animal.
6. A points plan that leads to no hunt is dropped and the schedule worked out again, and buying stops at the plan's last hunt.
7. Nonresident Montana deer and elk permits are not placed: the combination license is drawn first, with its own points.
   Those points are one balance for deer and elk (`balanceOf`), so they are bought once and one hunt spends them.

**Point creep.** A level rises each year by `data/point-climb.json`: the average climb of 4,922 hunts between their first and
last matched draws (2021 to 2026), by state, residency and level (0-6, 7-14, 15+), written by `scripts/measure-point-climb.mjs`. Run it
after every data update. Its `test` block predicts each hunt's last level from the first half of its years, next to a level that
stands still (`none`) and the Oregon app's rates of 0.04, 0.085 and 0.13 (`app`). At 15 points and up the measured climb is off
by 1.0 points after two years; standing still is off by 1.4 and the app's rates by 1.3. Lower levels gain little. A hunt's own
trend was tried and was worse. The page always calls the result an estimate and gives the test's error. Hunts where even the
top points stopped drawing half have no level, so the true climb is a little higher. Prices are today's: no rise is guessed.

**Older results** (`src/older-results.mjs`), used until the new ones are out and always shown with their year:
- New Mexico renumbered its 2027 hunts. A 2027 hunt takes the 2026 result of the one 2026 hunt with the same animal, unit, area
  wording, weapon, bag limit, restrictions and season days (three days either way). 652 of 944 match; the rest say "not available".
- Washington prints last year's applications and permits only. The page gives both counts, never a chance at a point level.
- Both also show in the Hunt Explorer, and a New Mexico hunt page links to its match.

A long shot needs at least 1 in 100 to have drawn last time, where that is known. Washington's special permits go beside that
year's general season on the same license, at the price of the application, because WDFW prints no refund.

Each row names the animal the tag is good for, from the agency's bag limit (`animalOf`).

Hunts close in quality are ordered by a number
kept in the browser (`hp_start_seed`), so two hunters alike aren't both sent to the same hunts. "Show me a different plan"
changes it. Without Pro there are no draw levels, so the plan holds only hunts with no drawing.

## Free and Pro

Prices, point rules and hunts without points are free. Which hunts the points reach, and in how many years, is Pro: it comes
from `finder-fit.js` on the paid figures, never from a public file. A hunt with no point level where half drew gets no year.

The answers stay in the page address. The home state and points are saved with the planner's hunter, so My Points shows them too.
