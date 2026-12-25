-- HuntPlan D1 schema v4: the states an account chose for a "pick your states" plan (Joe, 2026-12-25: any 3 states
-- for one yearly price). The plan itself is a RevenueCat entitlement (three_states → { pick: 3 },
-- functions/_lib/entitlements.js); the choice lives here, on the account, so the same states open in every app and
-- on the website. Picks can be changed freely for 7 days after the first choice and for 7 days after each renewal
-- (functions/api/picks.js). Rows go when the account is deleted (ON DELETE CASCADE + /api/account/delete).

CREATE TABLE state_picks (
  user_id          TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  slugs            TEXT NOT NULL,      -- JSON array of state slugs, in the order chosen
  first_picked_at  INTEGER NOT NULL,   -- ms: when this account first chose its states
  updated_at       INTEGER NOT NULL    -- ms: last change
);
