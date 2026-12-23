# store/ — store submission packages

One folder per live state (`store/oregon/`, `store/idaho/`, `store/new-mexico/`, …), **generated** by:

```powershell
node scripts/store-package.mjs
```

Re-run it whenever `src/states.mjs`, `site.config.mjs`, `data/sources/<state>.json` or the site URL changes. Set `SITE_URL` first if a custom domain is live (`$env:SITE_URL="https://your-domain"` in PowerShell). `node scripts/store-package.mjs --check` prints warnings without writing.

Each folder holds Play/App Store text (with the official-source block and the non-affiliation disclaimer), `urls.json`, and a `README.md` checklist. Release checklist, Data Safety / App Privacy matrices and reviewer setup live in `docs/compliance/`.

A state is not ready to submit while its README says "Data Coming Soon". No one can guarantee store approval.
