# The 20-year party plan (/party-plan/)

One plan for everyone who hunts together: years down, people across. Joe asked for it on 2026-12-29.

**What the plan aims for (Joe, 2026-12-29):** move through different states. A state away from home comes up once in the
20 years while there is another way to fill a year; the home state is the short-term option that fills the years between.
Repeats are fine when nothing else fits, and are marked.

| File | What it does |
|---|---|
| `public/js/start-years.js` | `planYears()`: one hunter's schedule (also /start/). `fixed`, `only`, `home`, `begin`, `past`, `crew` are for parties. |
| `public/js/party-years.js` | `planParty()`: hunts everyone can do together by the agency's own party rule, then each person's years around them. `choices()`: hunts that could replace a year. |
| `public/js/party-plan-core.js` | The saved plan: `cleanPlan()` (page and server), `sharedPlan()` (what a link shows), results. |
| `public/js/party-plan.js`, `public/party-plan.css`, `src/party-plan-pages.mjs` | The page. |
| `public/js/party-todo.js` | What each person has to do this year, by date; calendar file. |
| `functions/api/party-plan.js`, `functions/api/shared-plan.js`, `migrations/0007_party_plans.sql` | Saving, versions, share link. |

## Rules it keeps
- A party's points follow the agency's own rule (`people.js partyResult`). A points hunt is never placed for a party of
  residents and nonresidents together: their tags are separate drawings. Hunts with no drawing are.
- Two sets of odds are never blended into one number; the lowest member's is used and shown as theirs.
- An empty points box counts from 0, and the page says whose are empty.
- The price that must fit the budget is the member's who pays most.
- Draw levels, odds and point counts are never saved or shared.
- Years after the first few are estimates and are said to be.

## API
- `GET /api/party-plan` → `{ plan, rev, shared }` (`plan` null, `rev` 0 when none).
- `PUT /api/party-plan { plan, rev }` → `{ rev }`. `rev` is the one last read. Another number → 409
  `{ error, code: 'changed_elsewhere', plan, rev }` with the newer plan.
- `DELETE /api/party-plan` removes the plan and its link.
- `POST /api/party-plan { share: true }` → `{ token }`, a new link (the old one stops working). `{ share: false }` turns it off.
- `POST /api/shared-plan { token }` (no session) → `{ plan }` from `sharedPlan()`, or 404. The token is in the link after
  `#`, so it is in no server log; only its SHA-256 is stored.
