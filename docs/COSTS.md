# Hunt costs

One fee engine, `public/js/costs.js` (no DOM; browser, Node build and Pages Function), gives the figures on every hunt page.
A figure the agency's data can't establish is `null` with a reason in `unknown`. It is never 0 and never a guess.

## Use it

```js
const doc = await (await fetch('/data/w/montana/costs.json')).json();
costForHunt(doc, '100-general-elk-1', { residency: 'NR', age: 'adult', owned: false });
annualBudget([{ state: 'montana', code: '…', doc, residency: 'NR', hunter: 'Sam' }, …]);
```

`costForHunt` gives `{ lines, applyCost, upfront, lostIfNotDrawn, ifDrawn, total, unknown }`. `annualBudget` counts a yearly
license or point fee once per hunter and state. `huntCost` is the same math for a raw `costs` list.

## Where the data comes from

- `src/costs-data.mjs` runs at build. The planner's own engine picks each hunt's fees, and `emitCosts` writes
  `dist/data/w/<slug>/costs.json` (`hp-costs/1`: `costs`, `fees`, `sets`, and `hunts: { code: [set, planner record] }`). It is free data.
- If more than one tag fee could apply, the page gives no total and lists the agency's possible lines.
- Two corrections to the planner's pick: Arizona population-management hunts count one license, not two ($57), and Montana
  nonresident Antelope B leaves out the "each further license" $50. A test names both, so it fails if anything else differs.
- Youth: the agency's youth price if listed, else unknown. An adult price is never shown as a youth price.

## Fee timing: `data/fees/<slug>.json`

```json
{ "state": "montana", "checked": "2026-12-25", "items": [
  { "cost_ids": ["…"], "charged": "with application", "refundable_if_not_drawn": true,
    "quote": "the agency's words", "source_url": "https://…", "page": 12 } ] }
```

`charged`: `with application`, `only if drawn`, `at purchase` or `not stated`. Use `cost_ids` or `draw_ids`. No item means not
stated: the page shows the price and says the timing isn't recorded. `validateFees` checks each file, and a bad file stops the build.
`oregon.json` also takes `costs`, a list shaped like planner.json `costs`. Until it has one, Oregon pages say there is no fee list.

## What the browser keeps

| Key | What |
|---|---|
| `hp.residency` | `R` or `NR`. The home state in `hp_western_profile` wins when set. |
| `hp.saved` | Hunts saved signed out, a JSON list of hunt ids. Read by the dashboard, calendar, account page and budget. Never moved by itself: signed in, `importOffer` (hunt-saves.js) offers to add them to the account, without duplicates. Event `hp:saved`. |
| `hp_compare` | The compare list, up to 4 of `{ id, state }`, kept between visits (an old sessionStorage list is moved over once). Use `getCompare`/`setCompare` in `lib.js`; window event `hp:compare`. |
| `hp_compare_who` (sessionStorage) | Home state, age and points typed on /compare/, for this visit only. Never in the address. |
| `hp.comparisons` | Named comparisons, up to 20 of `{ name, hunts, saved }`. This device only: there is no account API for them. |
| `hp.budget` | The budget's own choices: `{ limit, out, who, own, apart, points }` (budget-core.js `readSettings`). This device only. |
| `hp_western_profile`, `hp_western_settings` | The planner's own keys. "Add to plan" adds the hunt, and picks its state and species. |

Hunt ids are `w:<slug>:<code>` for western states, and the app's id (`idaho-2026-1001`) for Oregon and Idaho.

## Hunt number

"Official hunt number" appears only when the agency prints it (`huntNumber` in `src/hunt-top.mjs`). Otherwise the page says
"Listed as", or that the agency prints none.

## Fee lines nobody is charged by default

In a fee file with its own `costs` (Oregon): `optional: true` marks a line that is not part of a normal application
(combination and Sports Pac licenses, pioneer and duplicate tags, parking, point saver), so it is never added to a hunt.
`youth_same: true` marks a price the agency prints once for every age.

## Budget rules (`public/js/budget-core.js`)

- Hunts for the same hunter, state, animal and drawing are choices on one application: the most costly is counted, and
  the hunter can switch to counting each one.
- A license is counted once a year for each hunter in each state (`annualBudget`).
- A missing price is listed and makes the total "or more", never $0.
