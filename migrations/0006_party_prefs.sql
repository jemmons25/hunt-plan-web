-- HuntPlan D1 schema v6: what an account keeps for each state on My Points (Joe, 2026-12-28): who applies together,
-- whether that state's party rules are on, preferred units, and who each saved hunt is for. The people themselves are
-- the hunters of western_profiles; this row holds their ids only. Checked by functions/api/party.js.

CREATE TABLE party_prefs (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data        TEXT NOT NULL CHECK (length(data) <= 131072),
  updated_at  INTEGER NOT NULL
);
