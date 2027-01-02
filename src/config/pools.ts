/**
 * "saydex.site" in hex, added after the data of a transaction that creates a pool. The contract ignores it.
 * The public list takes only pools whose transaction has it, so every entry cost its maker a network fee.
 */
export const POOL_TAG = '7361796465782e73697465';

/** How many of a network's newest pools the public list gives out. */
export const PUBLIC_POOLS = 30;
