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
| `hp.saved` | Hunts saved signed out, a JSON list of hunt ids. Moved to the account on the next signed-in hunt page. Event `hp:saved`. |
| `hp_compare` (sessionStorage) | The site's existing compare list, up to 4 of `{ id, state }`. Used instead of a new `hp.compare`. Read it with `getCompare`/`setCompare` in `lib.js`; window event `hp:compare`. |
| `hp_western_profile`, `hp_western_settings` | The planner's own keys. "Add to plan" adds the hunt, and picks its state and species. |

Hunt ids are `w:<slug>:<code>` for western states, and the app's id (`idaho-2026-1001`) for Oregon and Idaho.

## Hunt number

"Official hunt number" appears only when the agency prints it (`huntNumber` in `src/hunt-top.mjs`). Otherwise the page says
"Listed as", or that the agency prints none.
