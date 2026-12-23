# Files for the app repo (`jemmons25/ORHUNTPLAN`)

These files belong in the **app** repo, not in this website repo. They are kept here so the website and the
signal that triggers it are written and reviewed together. Nothing in this folder runs in `hunt-plan-web`
(GitHub only runs workflows from the repo's own top-level `.github/workflows/`).

| File | Copy to (in ORHUNTPLAN) | What it does |
|---|---|---|
| `.github/workflows/notify-website.yml` | `.github/workflows/notify-website.yml` | When a push to `multi-state` or `main` changes app data, tells `jemmons25/hunt-plan-web` to sync, check and deploy (`repository_dispatch` type `app-data-updated`). Sends only the repo name, branch and commit id. |

It runs when a push touches any of: `states/**/data/**`, `states/**/src/pack/**`, `states/**/src/guide/**`,
`oregon/data/**`, and the few other files the website sync reads (`states/*/app.json`, `RULES.md`,
`SOURCES.md`, `sources/`, `plugins/nonResident/`, `oregon/App.js`). Screens, assets and build files do not
trigger it.

## How to add it

1. Create the secret first: ORHUNTPLAN → **Settings → Secrets and variables → Actions → New repository secret**
   → `WEBSITE_DISPATCH_TOKEN` (token made in `docs/AUTO-SYNC.md` step 2: fine-grained, only
   `jemmons25/hunt-plan-web`, **Contents: Read and write**).
2. Add the file on the `multi-state` branch (a push only runs the workflow file that is in the pushed branch):

   ```powershell
   cd $HOME\Documents\ORHUNTPLAN
   git checkout multi-state
   git pull
   mkdir .github\workflows -Force
   Copy-Item ..\hunt-plan-web\app-repo-hooks\.github\workflows\notify-website.yml .github\workflows\
   git add .github/workflows/notify-website.yml
   git commit -m "Notify the website when app data changes"
   git push
   ```

   The app repo's rules say not to commit to `main` directly. If you also want pushes to `main` to update the
   website, bring the file to `main` the way you normally do (pull request from `multi-state`). The website
   always reads the branch set in its `APP_REPO_REF` variable (default `multi-state`), whichever branch sent
   the signal.
3. Test: ORHUNTPLAN → **Actions** → **Tell the website the app data changed** → **Run workflow**. It should turn
   green, and a new run of **Sync app data and deploy** should appear under `hunt-plan-web` → **Actions**.

If the secret is missing or expired, this workflow turns red with a message saying so. The website still
catches up at its daily run.
