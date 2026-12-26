-- HuntPlan D1 schema v5: promo codes for testers (Joe, 2026-12-26). A code gives a website account every live state
-- without a purchase. The site owner makes codes on the Account page (functions/api/promo-codes.js); an account uses
-- one through functions/api/promo.js. Website only: the phone apps sell through Apple and Google and never see this.

CREATE TABLE promo_codes (
  code        TEXT PRIMARY KEY,       -- letters and digits only, upper case: what a typed code is compared with
  label       TEXT NOT NULL,          -- the code as shown and shared, e.g. HUNT-7K3M-9QXT
  note        TEXT,                   -- the owner's own note ("Hunting buddies")
  days        INTEGER,                -- access lasts this many days from first use; NULL = until the code is turned off
  max_uses    INTEGER,                -- most accounts that can ever use it; NULL = no limit
  active      INTEGER NOT NULL DEFAULT 1, -- 0 = turned off: nobody new can use it and everyone who did loses its access
  created_at  INTEGER NOT NULL
);

-- One row per use. When an account is deleted its row stays with no account (user_id NULL), so a limited code can't
-- be used again by deleting and re-creating accounts; nothing in it then points to a person.
CREATE TABLE promo_redemptions (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL REFERENCES promo_codes(code) ON DELETE CASCADE,
  user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  redeemed_at INTEGER NOT NULL,
  expires_at  INTEGER,                -- when this account's access ends; NULL = until the code is turned off
  UNIQUE (code, user_id)
);
CREATE INDEX idx_promo_redemptions_user ON promo_redemptions(user_id);
