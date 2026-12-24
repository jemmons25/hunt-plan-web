-- HuntPlan D1 schema v3: the Western planner's profile per account (/plan/, docs/WESTERN-PLANNER.md).
-- One row per account: the hunters in the party, each hunter's home state, weapons and points in every state
-- (in that state's own point systems), the party groups, preferences and saved hunts, as the app repo's planner
-- engine reads them (WHP-PROFILE, engine/western/profile.js validateProfile), stored as JSON.
-- Written only by PUT /api/profile { western } after strict validation (functions/_lib/western-profile.js).
-- The row goes when the account is deleted (ON DELETE CASCADE + an explicit delete in /api/account/delete).

CREATE TABLE western_profiles (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       TEXT NOT NULL CHECK (length(data) <= 65536),  -- JSON WHP-PROFILE (format, version, hunters, parties, preferences, saved_hunts)
  updated_at INTEGER NOT NULL
);
