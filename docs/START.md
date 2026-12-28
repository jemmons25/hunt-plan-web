# Find my hunts (`/start/`)

Six questions (states, animals, home state, points, yearly budget, how soon), then suggested hunts and three plans.

| Plan | Years | What is in it |
| --- | --- | --- |
| Short | now to 4 | Hunts with no drawing, random draws without points, and points the state caps low (Montana's combination license) |
| Medium | 5 to 10 | Points plans, added up over the years on the slider |
| Long | 11 and up | The same, up to 30 years. Starts at 20 |

Files: `src/start-pages.mjs` (page), `public/js/start.js` (screen), `public/js/start-picks.js` (suggested hunts, no DOM), `public/js/start-core.js` (sorting and sums, no DOM),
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

## Free and Pro

Prices, point rules and hunts without points are free. Which hunts the points reach, and in how many years, is Pro: it comes
from `finder-fit.js` on the paid figures, never from a public file. A hunt with no point level where half drew gets no year.

The answers stay in the page address. The home state and points are saved with the planner's hunter, so My Points shows them too.
