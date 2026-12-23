# HuntPlan website — installation & deployment guide

Written for Windows + PowerShell + VS Code + GitHub + Cloudflare. Commands are copy-and-paste.
Repository: `https://github.com/jemmons25/hunt-plan-web`, branch `main`.

---

## 1. Software you need (one time)

| Tool | Version | Get it |
|---|---|---|
| Node.js | 18 or newer (20 LTS or 22 LTS recommended) — includes `npm` | https://nodejs.org → "LTS" installer |
| Git | any recent | https://git-scm.com/download/win (accept defaults) |
| VS Code | any recent | https://code.visualstudio.com |
| Wrangler (Cloudflare CLI) | installed by `npm install` as a dev tool — nothing to do | — |

Check they work — open **PowerShell** and run:

```powershell
node -v
npm -v
git --version
```

Each should print a version number. If `node -v` prints `v16…` or lower, install the current LTS.

## 2. Get the project on your computer

```powershell
cd $HOME\Documents
git clone https://github.com/jemmons25/hunt-plan-web.git
cd hunt-plan-web
code .
```

`code .` opens the folder in VS Code. In VS Code, **Terminal → New Terminal** gives you a PowerShell already in the project folder.

Install the dev tools (only needed for `dev` and `qa`; the build itself has no dependencies):

```powershell
npm install
```

## 3. Local settings file

Copy the example file and fill in what you have. **Never commit `.dev.vars` or `.env`** (they are in `.gitignore`).

```powershell
Copy-Item .env.example .dev.vars
code .dev.vars
```

Wrangler reads `.dev.vars` for local API testing. Leaving a value blank is fine — the site degrades gracefully (see table).

## 4. Everyday commands

| Command | What it does |
|---|---|
| `npm run build` | Builds the whole website into `dist\`. This is what Cloudflare runs. |
| `npm test` | Runs the automated tests (engine, data, API). Must pass before you push. |
| `npm run sync` | Copies the latest app data from `jemmons25/ORHUNTPLAN` (branch `multi-state`) into `data\`. Needs `$env:GITHUB_TOKEN` (the read-only token from `docs/AUTO-SYNC.md` step 1) or a local checkout: `npm run sync -- --app-dir ..\ORHUNTPLAN`. Normally GitHub does this for you. |
| `npm run sync:check` | Says whether `data\` is up to date with the app repo. Changes nothing. |
| `npm run qa` | Builds and checks the site: every page returns 200, compliance and old `.html` URLs, links, no placeholders, no paid data in public files, hunt pages show code + source + disclaimer, video links only to the app's video host; plus real-browser checks on every top-level page and a fixed sample of hunt/unit pages. A few minutes. |
| `npm run qa:full` | Same, but opens every one of the ~1,600 pages in the browser (slow). |
| `npm run dev` | Runs the site **with the API and local database** at **http://localhost:8788**. Stop it with **Ctrl + C**. |
| `node scripts/validate-data.mjs` | Checks the hunt data files (see `docs/DATA.md`). |
| `node scripts/store-package.mjs` | Regenerates `store\<state>\` store text (see `store/README.md`). |

Verify a build: `npm run build` then `npm run qa` — both must end without errors. Then `npm run dev` and click through the site in a browser.

QA needs Chromium once: `npx playwright install chromium`.

## 5. Environment variables

Set **locally** in `.dev.vars`; set **on Cloudflare** in *Workers & Pages → hunt-plan → Settings → Variables and Secrets* (add each one to **both** Production and Preview). Use type **Secret** for anything marked secret.

| Name | Purpose | Public / secret | Where to get it | If blank |
|---|---|---|---|---|
| `SITE_URL` | Full site address used in canonical links, sitemap, store URLs | public | `https://hunt-plan.pages.dev` now; your custom domain later | defaults to `https://hunt-plan.pages.dev` |
| `SUPPORT_EMAIL` | Support address shown on Support/Privacy/Terms/Delete pages; reviewers use it | public | an inbox you actually read | `support@huntplan.app` (**must be real before store submission**) |
| `LEGAL_ENTITY` | Company name on Privacy/Terms/footer | public | your registered business name | `HuntPlan` |
| `GOVERNING_STATE` | State law named in Terms | public | your attorney | `Oregon` |
| `SESSION_SECRET` | Signs login cookies | **secret** | make one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` | logins insecure / disabled — **required in production** |
| `REVENUECAT_SECRET_KEY` | Server reads offerings and customer entitlements | **secret** | RevenueCat → Project → API keys → *Secret* key (`sk_…`) | all states show **Locked**, Pricing shows no plans |
| `REVENUECAT_WEBHOOK_AUTH` | Password RevenueCat sends with webhooks | **secret** | make one (same command as above), paste the same value into RevenueCat | webhooks rejected; access refreshes only on sign-in |
| `EMAIL_API_KEY` | Sends password-reset emails | **secret** | your email provider (not chosen yet — see HANDOFF) | reset emails are logged, not sent |
| `EMAIL_FROM` | "From" address for emails | public | an address on a domain verified with the email provider | — |

Never put `sk_…` or any secret into `public/`, `src/` or `site.config.mjs` — those reach the browser. Public RevenueCat keys for web purchases are covered in `docs/REVENUECAT.md`.

## 6. Cloudflare Pages setup (one time)

> **Deploys are automatic.** After this section, follow `docs/AUTO-SYNC.md`: GitHub Actions
> (`.github/workflows/sync-and-deploy.yml`) syncs the app data, runs every check and deploys with
> `wrangler pages deploy`. In that setup Cloudflare's own Git build is used for pull-request previews only
> (turn off *automatic production branch deployments*, AUTO-SYNC step 5). Steps 1–2 below are still how a Git
> connection is made if you want previews; steps 3–8 are needed either way.

Cloudflare renames dashboard menus from time to time; if a label below doesn't match, look for the closest equivalent (this guide wasn't checked against the live dashboard from this environment).

You already have a Pages project (`hunt-plan`). If it was created by uploading files instead of from Git, create a Git-connected one as below and move the domain to it later.

1. **Connect the repo.** Cloudflare dashboard → **Workers & Pages** → your project → **Settings → Builds** → *Connect to Git* (or *Create → Pages → Connect to Git* for a new project). Pick GitHub, authorize the **Cloudflare Pages GitHub App** for `jemmons25/hunt-plan-web`.
2. **Build settings:**

   | Setting | Value |
   |---|---|
   | Production branch | `main` |
   | Framework preset | `None` |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory | *(leave blank)* |
   | Environment variable `NODE_VERSION` | `20` |

3. **Create the database (D1).** In PowerShell in the project folder:

   ```powershell
   npx wrangler login
   npx wrangler d1 create huntplan
   ```

   Copy the printed `database_id` into `wrangler.toml` (`[[d1_databases]]`, `binding = "DB"`) if it isn't already there, and commit that change.
4. **Bind it.** Dashboard → project → **Settings → Bindings → Add → D1 database**: variable name **`DB`**, database **`huntplan`**. Do it for Production and Preview.
5. **Create the tables (migrations):**

   ```powershell
   npx wrangler d1 migrations apply huntplan --remote
   ```

   For local testing use `--local` instead of `--remote`. Re-run this whenever a new file appears in `migrations\`.
6. **Secrets/variables:** add everything from section 5. Then **Deployments → Retry deployment** (variables only apply to new builds).
7. **Remove any old `_redirects` catch-all.** If the old site had a `_redirects` file with `/* /index.html 200`, delete it (from the repo and any upload). It makes missing pages return 200 with the homepage, which reviewers flag as a broken privacy/deletion URL. This project ships no `_redirects`; routes are real files, and `public/_routes.json` sends only `/api/*` to Functions.
8. **Check:** open `https://hunt-plan.pages.dev/privacy/`, `/delete-account/`, `/support/`, `/api/offerings` in a private window. Each must load directly (no redirect to home or login). A made-up URL like `/nope/` must show the 404 page.

### Custom domain (later)

Project → **Custom domains → Set up a custom domain**, follow the DNS steps. Then change `SITE_URL` to the new address (Production and Preview), redeploy, re-run `node scripts/store-package.mjs` with the new `SITE_URL`, and update every URL in Play Console, App Store Connect and RevenueCat. Nothing else hardcodes the domain.

## 7. Updating the site (normal workflow)

```powershell
cd $HOME\Documents\hunt-plan-web
git checkout main
git pull
git checkout -b my-change           # work on a branch, not main
# ...edit files...
npm run build
npm test
npm run qa
git add -A
git commit -m "Describe the change"
git push -u origin my-change
```

Open a pull request on GitHub: the **CI** check builds, tests and QA-checks it (and warns if `data\` is behind the
app repo). Cloudflare builds a **preview** if the project is Git-connected. When good, **merge into `main`** →
**Sync app data and deploy** runs all checks again and deploys production. Confirm the footer shows the new build
number (first 7 characters of the commit) and `https://hunt-plan.pages.dev/version.json` shows the commit.

**App data changes need none of this:** change the data in the app repo; the website follows by itself
(`docs/AUTO-SYNC.md`). Don't edit `data\states\` or `data\app\` by hand — the next sync overwrites them.

Logs: GitHub → **Actions** (every sync/deploy run). Cloudflare → project → **Deployments**. API errors: a deployment → **Functions → Real-time logs**.

## 8. Rollback (undo a bad deployment)

Dashboard → **Workers & Pages → hunt-plan → Deployments** → find the last good **Production** deployment → **⋯ → Rollback to this deployment** → confirm. The site switches back within seconds. Then fix the problem in Git (for example `git revert <commit>` and push) so the next deploy doesn't bring it back. If the cause is app data, fix it in the app repo; to pause automatic deploys meanwhile, GitHub → **Actions** → *Sync app data and deploy* → **⋯ → Disable workflow** (details in `docs/AUTO-SYNC.md`). Daily runs that find no new data don't redeploy, so a rollback is not undone overnight.

Database note: rollback does **not** undo D1 migrations or data. Migrations should only add things; if one must be undone, write a new migration.

## 9. Manual upload (emergency only)

```powershell
npm run build
npx wrangler pages deploy dist --project-name hunt-plan --branch main
```

This bypasses the checks — prefer **Actions → Sync app data and deploy → Run workflow**, which does the same
after QA passes.
