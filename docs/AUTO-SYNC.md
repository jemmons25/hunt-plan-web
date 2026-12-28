# Automatic website updates from the HuntPlan apps

**What this does:** when you change hunt data in the app repo (`jemmons25/ORHUNTPLAN`, branch `multi-state`),
the website copies the new data, checks all of it, and goes live by itself — usually within 10–15 minutes.
If any check fails, nothing goes live and the website stays exactly as it was.

You set this up once (about 20 minutes). After that there is nothing to do.

**Not set up yet?** That's fine: runs still go green. Each missing piece is a yellow warning in the run's
summary instead of a red failure — *App data sync skipped* (no `APP_REPO_TOKEN`), *Deploy skipped* (no
Cloudflare secrets) or *Deployed without the D1 database* (placeholder id in `wrangler.toml`). The full
go-live order is the checklist in `docs/INSTALL.md` ("Go live checklist").

```
You push app data           ORHUNTPLAN                         hunt-plan-web (GitHub Actions)              Cloudflare
to multi-state      ──►  notify-website.yml  ── "app data ──►  sync-and-deploy.yml                     ──►  hunt-plan
                         (app-repo-hooks/)       changed" ──   1. copy app data (sync-app-data.mjs)        (live site)
                                                               2. validate data
                    + every day at 12:23 UTC as a safety net   3. unit tests
                    + "Run workflow" button                    4. build the site
                    + any push to main in hunt-plan-web        5. QA: every page, links, no paid data, browser checks
                                                               6. save the new data in git (main)
                                                               7. deploy  ← only if 1–6 all passed
```

---

## Before you start

- You are signed in to GitHub as `jemmons25` and to the Cloudflare dashboard.
- Best: the D1 database line in `wrangler.toml` holds your real `database_id` (`docs/INSTALL.md` §6 step 3).
  While it is still the placeholder `00000000-…`, the workflow deploys the site **without** the database
  (a binding to a database that doesn't exist is expected to make Cloudflare refuse the upload, so the binding is left out of that deploy):
  every page and the public API work, sign-in and saved hunts answer "unavailable". Once the real id is in,
  every deploy first runs `wrangler d1 migrations apply huntplan --remote` (it only applies new files from
  `migrations/`), then deploys with the database.

## Step 1 — Token so the website can READ the app repo (`APP_REPO_TOKEN`)

The app repo is private, so the website needs a key that can only read it.

1. GitHub → your picture (top right) → **Settings** → **Developer settings** → **Personal access tokens** →
   **Fine-grained tokens** → **Generate new token**.
2. Fill in:

   | Field | Value |
   |---|---|
   | Token name | `hunt-plan-web reads ORHUNTPLAN` |
   | Expiration | 1 year (put a reminder in your calendar a week before) |
   | Resource owner | `jemmons25` |
   | Repository access | **Only select repositories** → `jemmons25/ORHUNTPLAN` |
   | Repository permissions | **Contents: Read-only** (GitHub adds **Metadata: Read-only** by itself). Leave everything else at *No access*. |

3. **Generate token** and copy it (it starts with `github_pat_`). You only see it once.
4. Open `https://github.com/jemmons25/hunt-plan-web` → **Settings** → **Secrets and variables** → **Actions** →
   **Secrets** tab → **New repository secret** → Name `APP_REPO_TOKEN`, paste the token → **Add secret**.
5. Optional: same page → **Variables** tab → **New repository variable** → Name `APP_REPO_REF`, value
   `multi-state`. (That is already the default; set it only if you ever want the website to read another branch,
   for example `main`.)

## Step 2 — Token so the app repo can NUDGE the website (`WEBSITE_DISPATCH_TOKEN`)

1. Same place as step 1 → **Generate new token**:

   | Field | Value |
   |---|---|
   | Token name | `ORHUNTPLAN notifies hunt-plan-web` |
   | Expiration | 1 year (calendar reminder) |
   | Resource owner | `jemmons25` |
   | Repository access | **Only select repositories** → `jemmons25/hunt-plan-web` |
   | Repository permissions | **Contents: Read and write** (GitHub requires this permission to send the "data changed" signal). Nothing else. |

2. Copy it. Open `https://github.com/jemmons25/ORHUNTPLAN` → **Settings** → **Secrets and variables** →
   **Actions** → **New repository secret** → Name `WEBSITE_DISPATCH_TOKEN`, paste → **Add secret**.
3. Keep this token only in that one secret. It can change the website repo, so don't paste it anywhere else.
4. Add the notify file to the app repo — see `app-repo-hooks/README.md` (copy one file, commit on the
   `multi-state` branch).

## Step 3 — Cloudflare token so GitHub can PUBLISH the site

1. Cloudflare dashboard → your profile icon (top right) → **My Profile** → **API Tokens** → **Create Token** →
   **Custom token** → **Get started**.
2. Fill in:

   | Field | Value |
   |---|---|
   | Token name | `GitHub deploys hunt-plan` |
   | Permissions | **Account** → **Cloudflare Pages** → **Edit**, and **Account** → **D1** → **Edit** (to apply database migrations). Nothing else. |
   | Account Resources | **Include** → your account |
   | Client IP filtering / TTL | leave empty (or set an end date a year out and a calendar reminder) |

3. **Continue to summary** → **Create Token** → copy it.
4. Find your **Account ID**: Cloudflare dashboard → **Workers & Pages** → it is in the right-hand column
   (also the long code in the dashboard address after `dash.cloudflare.com/`).
5. In `hunt-plan-web` → **Settings → Secrets and variables → Actions → Secrets**, add:
   - `CLOUDFLARE_API_TOKEN` = the token
   - `CLOUDFLARE_ACCOUNT_ID` = the account id

## Step 4 — Let the workflow save data to `main`

`hunt-plan-web` → **Settings** → **Actions** → **General** → **Workflow permissions** → choose
**Read and write permissions** → **Save**.

If you have turned on branch protection / rulesets for `main`, allow **GitHub Actions** to push (add it to the
bypass list), or the "Commit synced data" step fails and nothing is deployed.

## Step 5 — Pick one way of deploying (see "Two ways to do it" below)

With the recommended way (GitHub Actions), stop Cloudflare from also building every push, so the two don't race:
Cloudflare → **Workers & Pages** → **hunt-plan** → **Settings** → **Builds** (may be called *Builds & deployments*)
→ **Branch control** → turn **off** *automatic production branch deployments* **and** set preview deployments to
*None*. GitHub now makes the pull-request previews itself (see "Previews for pull requests" below), after the
checks pass. If the project is not connected to Git at all, there is nothing to change.

## Step 6 — Test it

1. `hunt-plan-web` → **Actions** tab → **Sync app data and deploy** → **Run workflow** → branch `main` →
   tick **require_deploy** (so a missing secret shows as a failure instead of a skipped deploy) →
   **Run workflow**.
2. Click the run. Each step gets a green tick and the summary has no yellow warnings. The last step,
   **Deploy to Cloudflare Pages**, prints the address.
3. Then make a small real data change in the app repo on `multi-state` (or run the app repo's
   **Tell the website the app data changed** workflow by hand) and watch a new run start in `hunt-plan-web`.

---

## Where to see what happened

| What | Where |
|---|---|
| Every website run, with a short summary of what data changed | `github.com/jemmons25/hunt-plan-web` → **Actions** → *Sync app data and deploy* |
| The signal sent from the app repo | `github.com/jemmons25/ORHUNTPLAN` → **Actions** → *Tell the website the app data changed* |
| What went live and when | Cloudflare → **Workers & Pages** → **hunt-plan** → **Deployments** |
| Which data the live site has | `https://hunt-plan.pages.dev/version.json` (`commit`, `dataVersion`) and the **Data status** page |
| Data history | commits named *Sync app data from ORHUNTPLAN multi-state@…* on `main`, and `data/CHANGELOG.json` |

GitHub emails you when a run fails (GitHub → Settings → Notifications → Actions, "failed workflows only").

## What happens when something fails

- **Any check fails** (bad data, a test, the build, QA): the run turns red, **nothing is saved and nothing is
  deployed**. The live site keeps the last good version. Open the red step to read the reason — QA lists every
  problem as `✗ /page/: what is wrong`. Fix it in the app repo (or ask a developer), push again; the next run
  goes through by itself.
- **The app repo couldn't be read**: the token expired or lost access. Make a new one (step 1) and replace the
  `APP_REPO_TOKEN` secret, then **Run workflow**.
- **Yellow "Deploy skipped"**: `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` are not set (step 3). The site
  was built and checked but not published.
- **Yellow "App data sync skipped"**: `APP_REPO_TOKEN` is not set (step 1). The run checked the data already on
  `main`.
- **Yellow "Deployed without the D1 database"**: `wrangler.toml` still has the placeholder id
  (`docs/INSTALL.md` §6 step 3). The site is live; accounts aren't.
- **The migrations or deploy step fails**: the Cloudflare token expired, lacks *D1: Edit*, or the
  `wrangler.toml` database id is wrong. Replace the secret or fix the id, then **Run workflow**. The data is
  already saved; this only re-publishes.
- **The app repo's notify run fails**: `WEBSITE_DISPATCH_TOKEN` expired. Replace it (step 2). The website still
  catches up on its own at the daily run.
- **A new state appears with an "unknown state" error**: see "A new state" below.
- A daily or app-triggered run that finds **no new data** checks everything but **does not redeploy**.

## Previews for pull requests

Every pull request runs the **CI** workflow: tests, data validation, build and QA. When those pass and the
pull request comes from a branch of `hunt-plan-web` itself, CI uploads the checked build to Cloudflare as a
preview (branch `pr-<number>`, address `https://pr-<number>.hunt-plan.pages.dev`) and posts the address as a
comment on the pull request (one comment, updated on each push).

- Pull requests from forks are checked but never previewed, and never see any secret.
- Previews have **no database** (`wrangler.toml` `[env.preview]`), so they can't touch real accounts; sign-in
  shows as unavailable there.
- Without the Cloudflare secrets the preview step is skipped with a notice; the checks still run.

## How to roll back

1. **Right now (seconds):** Cloudflare → **Workers & Pages** → **hunt-plan** → **Deployments** → the last good
   *Production* deployment → **⋯** → **Rollback to this deployment**.
2. **Then make it stick:** the next real change would publish again, so also undo the cause:
   - bad app data → fix or revert it in the app repo (the next sync copies the fix), or
   - a bad website commit → on GitHub open the commit on `main` → **Revert** (or `git revert <commit>` and push).
3. To pause automatic updates while you sort it out: `hunt-plan-web` → **Actions** → *Sync app data and deploy*
   → **⋯** → **Disable workflow**. Turn it back on the same way.

## States that come from an app pack

1. Oregon and Idaho are read from their app packs, `states/or/` and `states/id/`, by `scripts/sync-app-data.mjs`.
2. The ten western states in `src/western-slugs.mjs` are read from `state-data/` by `scripts/sync-western-data.mjs`
   instead. Their app packs (`states/ak/`, `states/nm/`, ...) are skipped on purpose: a pack holds fewer hunts than
   `state-data/`, and it holds the Pro figures in plain text, which must not be saved in this public repository.
3. A pack for any other state is picked up by itself. The state must be listed in `src/states.mjs`, or the run stops
   with `unknown state "..." (add it to src/states.mjs)` and nothing goes live (see `docs/ADD-A-STATE.md`).

---

## Two ways to do it (and which to use)

**A. GitHub Actions (recommended, what the steps above set up).** The app repo signals the website repo;
GitHub runs the sync, the data checks, the tests, the build and the full QA (including a real browser), saves
the synced data in git, and only then uploads to Cloudflare with `wrangler pages deploy`.

**B. Cloudflare Pages builds it.** Cloudflare's own Git build runs the sync while it builds:

- Cloudflare → **hunt-plan** → **Settings** → **Builds** → Build command
  `node scripts/sync-app-data.mjs && npm run build`, output `dist`.
- **Settings → Variables and Secrets** → add `GITHUB_TOKEN` (type **Secret**) = the read-only token from step 1
  (and `APP_REPO_REF` = `multi-state` if you want it explicit), for Production and Preview.
- **Settings → Builds → Deploy hooks** → **Add deploy hook** (name `app data`, branch `main`) → copy the URL.
- In the app repo, save that URL as the secret `PAGES_DEPLOY_HOOK_URL` and use a notify step that runs
  `curl -fsS -X POST "$PAGES_DEPLOY_HOOK_URL"` instead of the GitHub dispatch.

| | A. GitHub Actions | B. Cloudflare build + Deploy Hook |
|---|---|---|
| Checks before going live | data validation, tests, build **and** browser QA of the whole site | only what the build command runs (no browser QA) |
| A bad data push | stopped, site unchanged | goes live unless the sync/build itself errors |
| Data history in git (see what changed, revert) | yes — every sync is a commit on `main` | no — synced data exists only inside the deployment |
| Secrets to manage | 4 (2 GitHub tokens, Cloudflare token, account id) | 2 (read token in Cloudflare, hook URL in app repo) |
| Setup effort | ~20 minutes | ~10 minutes |
| Daily safety-net run | built in | no (only on app pushes and website pushes) |

**Recommendation: A.** The site sells data, so a broken table or a leaked paid field should never reach the
live site. Option A is the only one that runs the full QA first and keeps a reviewable, revertible history of
every data change. Use B only if you want the fewest moving parts and accept that checks are lighter. Don't run
both at once.
