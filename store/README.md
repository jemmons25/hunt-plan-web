# store/ — store submission packages

One folder per live state (`store/oregon/`, `store/idaho/`, `store/new-mexico/`, …), **generated** by:

```powershell
node scripts/store-package.mjs
```

The script reads the apps' own synced data (`data/app/<state>/identity.json`, `species.json`, `sources.json`,
`data/app/manifest.json`) and the compliance audit (`docs/compliance/app-audit.json`), so the listings use each app's
real name (OR HuntPlan, ID HuntPlan), species, features, data year and official agency links. Re-run it after every
app-data sync, a `site.config.mjs` change or a new site URL. Set `SITE_URL` first if a custom domain is live
(`$env:SITE_URL="https://your-domain"` in PowerShell). `node scripts/store-package.mjs --check` prints the warnings
without writing.

Each app folder holds:

| File | What |
|---|---|
| `play-title.txt`, `play-short-description.txt`, `play-description.txt` | Google Play listing (official-source block + non-affiliation disclaimer) |
| `app-store-name.txt`, `app-store-subtitle.txt`, `app-store-keywords.txt`, `app-store-promotional-text.txt`, `app-store-description.txt` | App Store listing |
| `review-notes-apple.txt`, `review-notes-play.txt` | Reviewer instructions (no accounts, how to reach Pro) |
| `third-party-notices-check.md` | Per-app notices check (pass / fail / needs Joe) |
| `urls.json` | App identity, RevenueCat IDs, official sources and every URL for the consoles |
| `README.md` | Release record: identity, URLs, billing, technical, store assets, checklist |

A state without an app (New Mexico today) gets a README only. Release checklists, Data Safety / App Privacy matrices
and reviewer setup live in `docs/compliance/`. No one can guarantee store approval.
