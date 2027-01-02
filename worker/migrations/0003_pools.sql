-- Pools created through Saydex. Price and size are read from the network, so only the address is kept.
CREATE TABLE IF NOT EXISTS pools (
  chain_id INTEGER NOT NULL,
  address TEXT NOT NULL,
  -- The transaction that created it.
  tx TEXT NOT NULL,
  -- When it was added, in milliseconds.
  at INTEGER NOT NULL,
  -- Set to 1 by hand to take a pool off the list. Deleting the row would let it be added again.
  hidden INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chain_id, address)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pools_newest ON pools (chain_id, hidden, at);
