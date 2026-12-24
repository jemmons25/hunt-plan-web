-- HuntPlan D1 schema v2: app purchases linked to website accounts (docs/APP-LINK.md).
-- The mobile apps have no accounts; RevenueCat gives each install an anonymous App User ID
-- ($RCAnonymousID:<32 hex>). "Use my Pro on the website" in the app links that ID to a website account so the
-- account's access is the union of its own RevenueCat customer and every linked app customer.
-- One RevenueCat ID belongs to at most one account (PRIMARY KEY); linking it again from another account moves it.
-- Rows go when the account is deleted (ON DELETE CASCADE + an explicit delete in /api/account/delete).

CREATE TABLE app_links (
  rc_app_user_id  TEXT PRIMARY KEY CHECK (rc_app_user_id GLOB '$RCAnonymousID:*' AND length(rc_app_user_id) = 47),
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform        TEXT CHECK (platform IN ('ios', 'android', 'web', 'other')),  -- store of the purchase, from RevenueCat
  state           TEXT,                                 -- state slug of the app that opened the link (e.g. oregon)
  linked_at       INTEGER NOT NULL,
  last_checked_at INTEGER NOT NULL,                     -- last time RevenueCat was asked about this ID
  active          INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),  -- had an active entitlement at last check
  plan            TEXT                                  -- product of the active entitlement at last check
);
CREATE INDEX idx_app_links_user ON app_links(user_id);
