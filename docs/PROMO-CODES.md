# Promo codes and owner access

A way into every state and Pro feature **on the website** without paying, for the owner and for testers. The phone
apps are not affected: Apple and Google handle codes there.

## Turn on your own access (once)

1. Create your account on the website first, if you don't have one. Sign-up doesn't check who owns an email, so the
   account has to exist **before** the next step.
2. GitHub → `hunt-plan-web` → Settings → Secrets and variables → Actions → New repository secret. Name
   `OWNER_EMAILS`, value: the email of that account.
3. Actions → **Set Cloudflare Pages secrets** → Run workflow (*production*). When it is green, Actions →
   **Sync app data and deploy** → Run workflow.

Your account then has every state, and its Account page has **Promo codes for testers**. If you ever delete that
account, remove its email from `OWNER_EMAILS` too.

## Give a tester access

1. Account → **Promo codes** → **Make code**. Leave the code blank for a random one, or type your own (6 or more
   letters or numbers). Choose how long access lasts and how many people can use it.
2. **Copy link** and send it. The tester creates a free account (or signs in) and selects **Use code**.

- Access counts from the day each tester uses the code.
- **Turn off** stops new uses and ends access for everyone who used that code. **Turn on** restores any time left.
- One account can use a code once. Deleting an account doesn't give the use back.

## How it works

- Tables `promo_codes` and `promo_redemptions` (`migrations/0005_promo_codes.sql`).
- `functions/_lib/promo.js` finds an account's live promo access; `getAccess` in `functions/_lib/entitlements.js`
  adds it to what the account bought, so every paid API follows it. It works without RevenueCat.
- `POST /api/promo` uses a code (10 tries an hour per account, 30 per address). `/api/promo-codes` is for owner
  accounts only, checked on the server.
