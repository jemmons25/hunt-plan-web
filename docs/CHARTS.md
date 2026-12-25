# Charts

Every chart is drawn at build time from the same data as the page it is on, so a data sync redraws it. There is no
separate chart data and no charting library.

| File | What it does |
|---|---|
| `public/js/charts.js` | The markup: bars, columns, split bar, heat table, season strip, tag comparison, odds by point level, lines by year. Pure strings, used by the build, by the western hunt-page Function and by the Pro panels in the browser |
| `src/chart-data.mjs` | The figures for the free charts, counted from the public hunt rows |
| `src/charts-<area>.mjs` | The figures and markup only one kind of page uses: home, states, statepage, huntlists, huntpage, units, planner, rules, pricing, trust |
| `public/js/finder-charts.js`, `planner-charts.js`, `huntpage-charts.js`, `deadlines-core.js`, `tools-charts.js` | Charts redrawn in the browser from the page's own data |
| `public/js/odds-model.js`, `odds-panel.js`, `odds-mount.js` | The Pro draw charts on hunt pages: one checked shape for every state's figures, the charts, and their join to the page (docs/ODDS-METHODS.md) |
| `public/js/draw-odds-core.js`, `draw-odds.js`, `src/draw-odds-pages.mjs` | `/draw-odds/`: hunts by result at the hunter's points, tags against applicants |
| `public/charts.css`, `public/js/charts-ui.js` | Look, tooltips, grow-in |
| `tests/charts.test.mjs` | Counts, bins, dates, escaping |

Rules:

- A free chart uses free figures only: numbers of hunts, seasons, tag counts, land and deadlines. Applicants, tags
  drawn, odds, history and harvest are charted only inside the Pro panels, from what the API returns.
- Pro draw charts: applied is blue, tags orange, drew green, on every page. Fewer than 5 applicants is striped and named.
  A line needs two matched years with the figure; it breaks at a missing year and never joins two hunts.
- A missing figure is left out and the caption says how many are missing. It is never zero.
- Tag figures are never added together: a hunt listed under several units has one whole-hunt figure.
- Residents and nonresidents come from the agency's own tables. An odds chart never mixes the agency's percent with
  HuntPlan's worked-out one.
- Every figure is also text in the page, and color is never the only sign. Land colors were checked for color-blind separation.
