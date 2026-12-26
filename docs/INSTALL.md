# HuntPlan website — installation & deployment guide

Written for Windows + PowerShell + VS Code + GitHub + Cloudflare. Commands are copy-and-paste.
Repository: `https://github.com/jemmons25/hunt-plan-web`, branch `main`.

## Go live checklist (do these in this order)

Until a step is done, the GitHub runs stay green and say in their summary what was skipped.

1. **Cloudflare token → GitHub.** Make a Cloudflare API token with *Cloudflare Pages: Edit* and *D1: Edit*;
   add it and your account id as GitHub secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
   (`docs/AUTO-SYNC.md` step 3). The site now deploys, without accounts yet.
2. **Create the database once.** On your PC: `npx wrangler login`, then `npm run db:create`. Put the printed
   `database_id` into `wrangler.toml` on a branch, open a pull request, merge it (§6 step 3). The next deploy
   creates the tables by itself (`wrangler d1 migrations apply huntplan --remote`).
3. **Let the website read the app data.** GitHub secret `APP_REPO_TOKEN` (`docs/AUTO-SYNC.md` step 1) and
   *Read and write* workflow permissions (step 4).
4. **Paid data key.** Make the key once (PowerShell or any terminal):
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and add the line it prints as
   GitHub secret `PAID_DATA_KEY` ([Paid data key](#paid-data-key)). Keep a copy in your password manager.
5. **Server secrets.** Add `SESSION_SECRET`, `REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_AUTH` (and the
   others you use, §5) as GitHub secrets, then **Actions → Set Cloudflare Pages secrets → Run workflow**
   (environment *both*). This also copies `PAID_DATA_KEY` to Cloudflare.
6. **One deployer only.** If the Cloudflare project is connected to Git, turn its automatic production and
   preview builds off (`docs/AUTO-SYNC.md` step 5).
7. **Publish and check.** **Actions → Sync app data and deploy → Run workflow** with *require_deploy* ticked.
   It must be green with no yellow warnings. Then do the checks in §6 step 8.
8. **App pushes update the site.** `WEBSITE_DISPATCH_TOKEN` in the app repo plus the notify file
   (`docs/AUTO-SYNC.md` step 2, `app-repo-hooks/README.md`).
9. **Subscriptions.** Point the RevenueCat webhook at the site (`docs/REVENUECAT.md`).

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

Set **locally** in `.dev.vars`. On Cloudflare, `wrangler.toml` is the source of truth for plain variables (`SITE_URL` is in its `[vars]`), so the dashboard shows them read-only; everything else goes in as an encrypted **secret**:

- **Easiest — from GitHub:** add each value as a GitHub secret with the same name (`hunt-plan-web` → *Settings → Secrets and variables → Actions → New repository secret*), then *Actions → **Set Cloudflare Pages secrets** → Run workflow* and pick *both* (Production and Preview). It copies every name in the table below that has a GitHub secret, never prints a value, and needs the Cloudflare token from `docs/AUTO-SYNC.md` step 3. GitHub cannot push them to Cloudflare without that token.
- **Or from your PC:** `npx wrangler pages secret put REVENUECAT_SECRET_KEY --project-name hunt-plan` (paste the value when asked; add `--env preview` for previews).
- **Or in the dashboard:** *Workers & Pages → hunt-plan → Settings → Variables and Secrets → Add* → type **Secret**.

Secrets apply to the **next** deployment: afterwards run *Actions → Sync app data and deploy → Run workflow*.

| Name | Purpose | Public / secret | Where to get it | If blank |
|---|---|---|---|---|
| `SITE_URL` | Full site address used in canonical links, sitemap, store URLs | public | `https://hunt-plan.pages.dev` now; your custom domain later | defaults to `https://hunt-plan.pages.dev` |
| `SUPPORT_EMAIL` | Support address shown on Support/Privacy/Terms/Delete pages; reviewers use it | public | an inbox you actually read | `support@huntplan.app` (**must be real before store submission**) |
| `LEGAL_ENTITY` | Company name on Privacy/Terms/footer | public | your registered business name | `HuntPlan` |
| `GOVERNING_STATE` | State law named in Terms | public | your attorney | `Oregon` |
| `SESSION_SECRET` | Signs login cookies | **secret** | make one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` | logins insecure / disabled — **required in production** |
| `REVENUECAT_SECRET_KEY` | Server reads offerings and customer entitlements | **secret** | RevenueCat → Project → API keys → *Secret* key (`sk_…`) | all states show **Locked**, Pricing shows no plans |
| `REVENUECAT_WEBHOOK_AUTH` | Password RevenueCat sends with webhooks | **secret** | make one (same command as above), paste the same value into RevenueCat | webhooks rejected; access refreshes only on sign-in |
| `OWNER_EMAILS` | Gives these accounts Pro in every state without a purchase (yours, for checking the site) and lets them make promo codes for testers (`docs/PROMO-CODES.md`). Separate several with commas | **secret** | the email of an account that **already exists** on the site. Sign-up does not check who owns an email, so create the account first and then set this. If you delete that account, remove its email here too | no owner access |
| `EMAIL_API_KEY` | Sends password-reset emails | **secret** | your email provider (not chosen yet — see HANDOFF) | reset emails are logged, not sent |
| `EMAIL_FROM` | "From" address for emails | public | an address on a domain verified with the email provider | — |
| `PAID_DATA_KEY` | Encrypts the Pro data files at build time; the server decrypts them for subscribers | **secret** (GitHub secret **and** Cloudflare secret, same value) | make one: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` | local builds make their own key in `.cache\paid-data-key`; a deploy stops; the live site shows no Pro data and no Oregon/Idaho hunt lists |

Never put `sk_…` or any secret into `public/`, `src/` or `site.config.mjs` — those reach the browser. Public RevenueCat keys for web purchases are covered in `docs/REVENUECAT.md`.

### Paid data key

Every static file on Cloudflare Pages can be downloaded by someone who guesses an odd spelling of its address,
so the Pro data (odds, applicants, harvest, planner history) is **encrypted** in the build: every file under
`dist\_data\` except a few public ones (hunt names, units, seasons) is AES-256-GCM encrypted with
`PAID_DATA_KEY`, and only the server code (the API, after it checks the subscription) can decrypt it.

- **Make it once:** `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
- **GitHub:** secret `PAID_DATA_KEY` (the build uses it). **Cloudflare:** the same value as secret
  `PAID_DATA_KEY` (run **Set Cloudflare Pages secrets**, environment *both*). The two must match, or the live site
  can't read the Pro data. A deploy run without the GitHub secret stops with an error.
- **On your PC:** you don't need the real key. `npm run build` makes a local key the first time and saves it in
  `.cache\paid-data-key` (never committed). For `npm run dev`, copy that file's one line into `.dev.vars`.
- **Changing the key:** update the GitHub secret, run **Set Cloudflare Pages secrets**, then
  **Sync app data and deploy → Run workflow** (the new build is encrypted with the new key).
- `node scripts/check-sealed.mjs dist` checks a build: every Pro file encrypted, no Pro field in a public file.

## 6. Cloudflare Pages setup (one time)

> **Deploys are automatic.** After this section, follow `docs/AUTO-SYNC.md`: GitHub Actions
> (`.github/workflows/sync-and-deploy.yml`) syncs the app data, runs every check and deploys with
> `wrangler pages deploy`; `.github/workflows/ci.yml` makes pull-request previews. Cloudflare's own Git build
> is **not needed** — skip steps 1–2 (or, if the project is already Git-connected, turn its automatic builds
> off, AUTO-SYNC step 5). Steps 3–8 are needed either way.
>
> If the project `hunt-plan` doesn't exist yet: `npx wrangler pages project create hunt-plan --production-branch main`.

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
   npm run db:create        # same as: npx wrangler d1 create huntplan
   ```

   Copy the printed `database_id` into `wrangler.toml` in place of `00000000-0000-0000-0000-000000000000` (`[[d1_databases]]`, `binding = "DB"`). The id is not a secret. Commit it on a branch, open a pull request and merge it. Until this is done, deploys go out **without** the database (pages and the public API work; sign-in and saved hunts say "unavailable") and the run summary says so.
4. **Bind it.** Nothing to click: because the project has a `wrangler.toml`, the `DB` binding comes from that file on every deploy (the dashboard shows it read-only). Previews deliberately have no database (`[env.preview]`).
5. **Create the tables (migrations):** automatic. Every production deploy from GitHub first runs `wrangler d1 migrations apply huntplan --remote`, which only applies files in `migrations\` that the database hasn't had yet. To run it by hand: `npm run db:migrate:remote`. For local testing: `npm run db:migrate:local`.
6. **Secrets:** add everything from section 5 (the *Set Cloudflare Pages secrets* workflow is easiest). Then run *Actions → Sync app data and deploy → Run workflow* (secrets only apply to new deployments).
7. **Remove any old `_redirects` catch-all.** If the old site had a `_redirects` file with `/* /index.html 200`, delete it (from the repo and any upload). It makes missing pages return 200 with the homepage, which reviewers flag as a broken privacy/deletion URL. This project ships no `_redirects`; routes are real files, and `public/_routes.json` sends only `/api/*` and the blocked `/_data/*` paths (all their spellings) to Functions.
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
app repo). When that passes, CI deploys a **preview** to `https://pr-<number>.hunt-plan.pages.dev` and comments
the address on the pull request (only once the Cloudflare secrets are set; never for pull requests from forks). When good, **merge into `main`** →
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
While `wrangler.toml` still has the placeholder D1 id, a manual upload is expected to be refused by Cloudflare (the binding
points at a database that doesn't exist); the GitHub workflow handles that case for you.
