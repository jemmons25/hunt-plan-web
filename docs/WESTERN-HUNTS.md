# Western states' hunt pages

Hunt lists and hunt pages for the 10 new western states (AK AZ CA CO MT NM NV UT WA WY). Data and field rules:
`docs/WESTERN-DATA.md`; plan: `docs/WESTERN-PLAN.md`.

## Routes

| URL | How | Module |
|---|---|---|
| `/<slug>/hunts/` | static | `src/western-hunt-pages.mjs` `pages()` (in `SECTION_MODULES`) |
| `/<slug>/hunts/species/<species>/` | static, for a state with over 600 hunts, species with 40+ hunts | same |
| `/<slug>/hunts/<code>/` | Pages Function, on request | `functions/[state]/hunts/[code].js` → `src/western-hunt-render.mjs` |

Lists group each species' hunts as drawn hunts, the state's other hunt types (Alaska registration and Tier II,
Arizona population management, Wyoming closed seasons…), general and over-the-counter seasons, and New Mexico's
earlier hunt numbers. Detail pages are not static files because the 15,514 hunts would pass Cloudflare Pages'
20,000-file limit; they are in the sitemap.

`public/_routes.json` sends `/<slug>/hunts/*` for these 10 states to Functions and excludes the static lists.
Oregon and Idaho hunt pages stay static. The Function hands anything else (another state, `species`) to the
static assets. Uppercase codes and missing trailing slashes get a 301; an unknown code gets a real 404 page
(noindex, same layout).

## One renderer for Node and Workers

`src/western-hunt-render.mjs` imports only `src/hunt-html.mjs` (the pure helpers that `src/layout.mjs` and
`src/hunt-common.mjs` re-export, so the static pages are byte-for-byte unchanged) and `src/western-slugs.mjs`.
No `node:` import and no `process.env` (a test walks the Function's import graph). The header, footer and `<head>`
come from the build: `emitWesternHuntAssets()` writes

- `dist/_data/w/site.json`: `layout()` output with `@@HP_TITLE@@`, `@@HP_DESC@@`, `@@HP_PATH@@`, `@@HP_BODY@@`
  tokens (indexed and noindex shells), the `/*` headers from `public/_headers` (the Function sets them, since
  `_headers` does not apply to Functions), the build's short routes and the species page links;
- `dist/_data/w/<slug>/pub/page.json`: agency name, short name and web site (from `src/western/states/<slug>.mjs`
  when it exists, else the import's agency name and the site its source files are on) and the source web
  addresses.

## Source web addresses

`data/western/sources/<slug>.json` maps each agency file the hunt pages quote to its web address, title and
publish date, copied from the app repo's `sources/source_record.json` files:

```
node scripts/sync-western-sources.mjs --app-dir <ORHUNTPLAN checkout> [--check]
```

Run it after `scripts/sync-western-data.mjs` when the app data changes.

## Free and paid

The page shows public fields only, in this order: identity and facts (species, hunt type in the agency's words,
season, bag, weapon, tags total / resident / nonresident with the record's own reasons when missing, who can
apply, closed to nonresidents, unit / area), season table, youth, quota (HuntPlan's plain words keep their label),
the Pro lock (`<section id="hunt-paid" data-state data-hunt-code>`), the agency's no-odds reasons, steps for
residents and nonresidents, application codes per draw with dates from `draws.json`, the official description,
hunt areas, other years, sources with agency links.

California's Big Game Hunting Digest row prints the 2025 estimated hunter success and the quota-filled mark (♦)
next to the tag count. Both are paid, so that line is not quoted on the free page (its file and page are), and
the HuntPlan sentence about the ♦ mark is left out of the quota's plain words.

`public/js/western-hunt.js` asks `GET /api/w/hunt` and, for entitled users, shows per residency the agency's
counts and `odds_pct_published` first, `drawn_pct_computed` only with its `computed_label`, the
`no_odds_reason` sentence when there are no odds, `combined` as one row, the by-point-level table, history years
and harvest. Everyone else keeps the lock.

Tests: `tests/western-hunts.test.mjs`.
