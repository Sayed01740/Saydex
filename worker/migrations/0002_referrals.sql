-- The code in a wallet's invite link.
CREATE TABLE IF NOT EXISTS referral_codes (
  code TEXT PRIMARY KEY,
  wallet TEXT NOT NULL UNIQUE,
  at INTEGER NOT NULL
) WITHOUT ROWID;

-- Points may now also come from a friend's trade. SQLite cannot change a CHECK, so the table is copied.
CREATE TABLE points_new (
  -- Relay's request id, "first-bridge:<wallet>" for the one-time bonus, or "referral:<request id>".
  id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('bridge', 'swap', 'first-bridge', 'referral')),
  usd REAL NOT NULL,
  points INTEGER NOT NULL,
  -- When the trade was made, in milliseconds.
  at INTEGER NOT NULL
) WITHOUT ROWID;
INSERT INTO points_new SELECT id, wallet, reason, usd, points, at FROM points;
DROP TABLE points;
ALTER TABLE points_new RENAME TO points;
CREATE INDEX points_wallet ON points (wallet, at);
