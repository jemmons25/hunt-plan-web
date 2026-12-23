-- HuntPlan D1 schema v1.
-- Apply: npx wrangler d1 migrations apply huntplan --remote   (or --local for dev)
-- Rules: migrations only add things; never edit a migration that has been applied.
-- Times are INTEGER milliseconds since the Unix epoch (UTC).
-- Every user-owned row references users(id) ON DELETE CASCADE so deleting a user
-- removes all of their data (spec §52). Account deletion also deletes explicitly.

CREATE TABLE users (
  id            TEXT PRIMARY KEY,                       -- UUID; also the RevenueCat App User ID
  email         TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash TEXT NOT NULL,                          -- pbkdf2-sha256$<iter>$<salt b64>$<hash b64>
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

-- id = hex SHA-256 of the random cookie token; the token itself is never stored.
CREATE TABLE sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE password_resets (
  token_hash TEXT PRIMARY KEY,                          -- hex SHA-256 of the emailed token
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_password_resets_user ON password_resets(user_id);

-- One row per hunter the account manages (self, spouse, children, partners — spec §20–21).
CREATE TABLE hunter_profiles (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  residency  TEXT NOT NULL DEFAULT 'resident' CHECK (residency IN ('resident', 'nonresident')),
  home_state TEXT,
  points     TEXT NOT NULL DEFAULT '{}',                -- JSON { [key]: integer }
  prefs      TEXT NOT NULL DEFAULT '{}',                -- JSON of the other profile fields
  position   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_hunter_profiles_user ON hunter_profiles(user_id, position);

CREATE TABLE saved_hunts (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hunt_id    TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, hunt_id)
);

-- Five-Year plan per hunter profile.
CREATE TABLE plans (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profile_id TEXT NOT NULL REFERENCES hunter_profiles(id) ON DELETE CASCADE,
  data       TEXT NOT NULL,                             -- JSON
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, profile_id)
);
CREATE INDEX idx_plans_profile ON plans(profile_id);

-- Last known RevenueCat entitlements (refreshed from the API / webhook).
CREATE TABLE entitlement_cache (
  user_id      TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  entitlements TEXT NOT NULL,                           -- JSON { [entitlementId]: { expiresDate, graceExpiresDate, productId } }
  plan         TEXT,
  updated_at   INTEGER NOT NULL
);

-- "Report incorrect hunt data" submissions (spec §59). user_id is set when signed in.
CREATE TABLE data_reports (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  state       TEXT NOT NULL,
  hunt_code   TEXT,
  year        INTEGER,
  issue       TEXT NOT NULL,
  explanation TEXT NOT NULL,
  source      TEXT,
  email       TEXT,
  status      TEXT NOT NULL DEFAULT 'new',
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_data_reports_user ON data_reports(user_id);
CREATE INDEX idx_data_reports_email ON data_reports(email);
CREATE INDEX idx_data_reports_created ON data_reports(created_at);

-- Fixed-window counters. key = "<bucket>:<hashed client id>" (raw IPs/emails are not stored).
CREATE TABLE rate_limits (
  key          TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
);
CREATE INDEX idx_rate_limits_window ON rate_limits(window_start);
