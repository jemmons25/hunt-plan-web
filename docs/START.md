# Find my hunts (`/start/`)

Five questions (states, animals, home state, yearly budget, how soon), then three plans.

| Plan | Years | What is in it |
| --- | --- | --- |
| Short | now to 4 | Hunts with no drawing, random draws without points, and points the state caps low (Montana's combination license) |
| Medium | 5 to 10 | Points plans, added up over the years on the slider |
| Long | 11 and up | The same, up to 30 years. Starts at 20 |

Files: `src/start-pages.mjs` (page), `public/js/start.js` (screen), `public/js/start-core.js` (sorting and sums, no DOM),
`src/point-costs.mjs` (what a waiting year costs), `public/start.css`, `tests/start.test.mjs`.

## The sum

Drawing in year N costs N - 1 waiting years plus the full price of the hunt. Arizona elk, nonresident, 20 years: 20 licenses
at $160, 19 points at $15, one $15 application and a $650 tag, $4,150.

- Prices are today's. No price rise is guessed, and the page says so.
- `src/point-costs.mjs` holds cost ids only. Amounts, names and quotes come from the fee files (docs/COSTS.md). The build
  stops when an id is gone, so check this file when a state's yearly fee ids change (docs/YEARLY-UPDATE.md).
- The waiting years use the point-only purchase and the license the state asks for first.

## Free and Pro

Prices, point rules and hunts without points are free. Which hunts the points reach, and in how many years, is Pro: it comes
from `finder-fit.js` on the paid figures, never from a public file. A hunt with no point level where half drew gets no year.

The answers stay in the page address. The home state is also saved to the planner's first hunter.
