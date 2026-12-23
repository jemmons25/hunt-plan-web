# HuntPlan website

Public website for HuntPlan — western hunting draw planning. **Draw Smarter. Scout Harder. Hunt More.**

A zero-dependency static site generator (Node 18+). Every route is a real `index.html`, so direct links and browser refreshes always return HTTP 200, compliance pages work without JavaScript, and unknown URLs get a real 404 — no SPA catch-all.

## Start here

| Doc | What it covers |
|---|---|
| [docs/HANDOFF.md](docs/HANDOFF.md) | What's built, what's verified, open items |
| [docs/INSTALL.md](docs/INSTALL.md) | Local setup, Cloudflare Pages + D1 deploy, env vars, rollback |
| [docs/AUTO-SYNC.md](docs/AUTO-SYNC.md) | **How the site updates itself when the app data changes** (one-time setup) |
| [docs/APP-DATA.md](docs/APP-DATA.md) | What the app-data sync reads and writes, field by field, public vs paid |
| [docs/DATA.md](docs/DATA.md) | Importing verified hunt data from CSV |
| [docs/REVENUECAT.md](docs/REVENUECAT.md) | Subscriptions and entitlements |
| [docs/ADD-A-STATE.md](docs/ADD-A-STATE.md) | Adding a new state |
| [docs/compliance/](docs/compliance/) | Play Data Safety, Apple privacy, release readiness, reviewer access |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the parts fit together |

## Commands

```bash
npm install            # dev tools only (wrangler, playwright)
npm test               # unit tests: data, engine, API
npm run sync          # copy the latest app data from jemmons25/ORHUNTPLAN into data/ (needs GITHUB_TOKEN or --app-dir)
npm run sync:check    # exit 1 if data/ is out of date with the app repo (writes nothing)
npm run validate-data  # check data/ files
npm run build          # build dist/ (deploy this)
npm run qa             # build + static checks on every page + browser checks on a fixed sample (a few minutes)
npm run qa:full        # same, but browser-checks every page (slow)
npm run db:migrate:local && npm run dev   # full site + API at http://localhost:8788
node scripts/store-package.mjs            # regenerate store/ listing text
```

## Where the data comes from

The HuntPlan apps (`jemmons25/ORHUNTPLAN`, branch `multi-state`) are the single source of truth. When app data
changes there, `.github/workflows/sync-and-deploy.yml` copies it into `data/` (`scripts/sync-app-data.mjs`),
validates it, runs the tests, builds, runs QA, commits the data to `main` and deploys to Cloudflare Pages.
Any failed check stops the deploy, so the live site stays on the last good version. Setup: `docs/AUTO-SYNC.md`.
The file to add to the app repo is in `app-repo-hooks/`.

## Real-data rule

Hunt data comes only from the apps' verified agency data (or a verified CSV import). A state without it shows **Data Coming Soon**. Never add estimated hunts, odds or hunt codes, and never edit `data/states/` or `data/app/` by hand: change the app repo and let the sync copy it.
