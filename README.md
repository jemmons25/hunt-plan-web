# HuntPlan website

Public website for HuntPlan — western hunting draw planning. **Draw Smarter. Scout Harder. Hunt More.**

A zero-dependency static site generator (Node 18+). Every route is a real `index.html`, so direct links and browser refreshes always return HTTP 200, compliance pages work without JavaScript, and unknown URLs get a real 404 — no SPA catch-all.

## Start here

| Doc | What it covers |
|---|---|
| [docs/HANDOFF.md](docs/HANDOFF.md) | What's built, what's verified, open items |
| [docs/INSTALL.md](docs/INSTALL.md) | Local setup, Cloudflare Pages + D1 deploy, env vars, rollback |
| [docs/DATA.md](docs/DATA.md) | Importing verified hunt data from CSV |
| [docs/REVENUECAT.md](docs/REVENUECAT.md) | Subscriptions and entitlements |
| [docs/ADD-A-STATE.md](docs/ADD-A-STATE.md) | Adding a new state |
| [docs/compliance/](docs/compliance/) | Play Data Safety, Apple privacy, release readiness, reviewer access |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the parts fit together |

## Commands

```bash
npm install            # dev tools only (wrangler, playwright)
npm test               # unit tests: data, engine, API
npm run validate-data  # check data/ files
npm run build          # build dist/ (deploy this)
npm run qa             # build + crawl every page in a browser
npm run db:migrate:local && npm run dev   # full site + API at http://localhost:8788
node scripts/store-package.mjs            # regenerate store/ listing text
```

## Real-data rule

Hunt data is only shown after a verified import. Until then every state shows **Data Coming Soon**. Never add estimated hunts, odds or hunt codes.
