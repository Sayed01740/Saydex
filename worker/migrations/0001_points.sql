-- One row per thing that earned points. The id makes counting the same trade twice impossible.
CREATE TABLE IF NOT EXISTS points (
  -- Relay's request id, or "first-bridge:<wallet>" for the one-time bonus.
  id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('bridge', 'swap', 'first-bridge')),
  usd REAL NOT NULL,
  points INTEGER NOT NULL,
  -- When the trade was made, in milliseconds.
  at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS points_wallet ON points (wallet, at);
