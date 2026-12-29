-- HuntPlan D1 schema v7: the 20-year party plan of /party-plan/ (Joe, 2026-12-29), one per account. `data` is the plan
-- as public/js/party-plan-core.js cleanPlan() leaves it. `rev` changes on every save, so an older copy open somewhere
-- else can't overwrite a newer one. `share_hash` is the SHA-256 of the share link's token (the token itself is never
-- stored); NULL means the plan is not shared. Written by functions/api/party-plan.js, read by shared-plan.js too.

CREATE TABLE party_plans (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data        TEXT NOT NULL CHECK (length(data) <= 131072),
  rev         INTEGER NOT NULL,
  share_hash  TEXT UNIQUE,
  shared_at   INTEGER,
  updated_at  INTEGER NOT NULL
);
