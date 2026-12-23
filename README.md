# HuntPlan website

Public website for HuntPlan — western hunting draw planning. **Draw Smarter. Scout Harder. Hunt More.**

A zero-dependency static site generator (Node 18+). Every route is a real `index.html`, so direct links and browser refreshes always return HTTP 200, compliance pages work without JavaScript, and unknown URLs get a real 404 — no SPA catch-all.

## Build

```bash
npm run build      # → dist/          (deploy this)
npm run preview    # → dist-preview/  (relative links; open index.html from disk)
```

## Deploy to Cloudflare Pages

Connect this repo in Cloudflare → Workers & Pages → your `hunt-plan` project → Settings → Builds:

| Setting | Value |
|---|---|
| Framework preset | None |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Environment variables | `SITE_URL`, `SUPPORT_EMAIL`, `LEGAL_ENTITY`, `GOVERNING_STATE` (optional; defaults in `site.config.mjs`) |

Remove any old `_redirects` catch-all (`/* /index.html 200`) — it fakes 200s for pages that don't exist.

Or upload once by hand: `npx wrangler pages deploy dist --project-name hunt-plan`.

## Where things live

| File | What it controls |
|---|---|
| `site.config.mjs` | Site URL (custom domain later), support email, legal entity, policy dates, public vs paid features |
| `src/states.mjs` | State registry: add a state here and its state, sources and app pages are generated |
| `src/pages.mjs` | Page content (home, states, sources, apps, compliance, legal, support) |
| `src/layout.mjs` | Header, footer, the government-information disclaimer |
| `public/` | CSS, favicon, social image, `_headers` (security headers) |
| `docs/SPEC.md` | Full product + compliance spec |

## Real-data rule

States have `dataYear: null` until verified data is loaded, and pages show **Data Coming Soon**. Never add estimated hunts, odds or hunt codes.

## Routes

`/` `/states/` `/oregon/` `/idaho/` `/new-mexico/` `/hunts/` `/strategy/` `/five-year-plan/` `/pricing/` `/account/`
`/sources/` `/sources/{state}/` `/apps/` `/apps/{state}/` `/compliance/` `/privacy/` `/privacy-choices/` `/terms/`
`/delete-account/` `/support/` `/contact/` `/billing-help/` `/disclaimer/` `/methodology/` `/report-data/` + `404.html`, `sitemap.xml`, `robots.txt`
