/** What earns points. Points are a count of use: they are not money and promise nothing. */
export const POINTS = {
  /** Per dollar moved between networks. */
  bridge: 10,
  /** Per dollar swapped through Relay inside one network. */
  swap: 2,
  /** Once per wallet, for its first bridge of at least `firstBridgeUsd`. */
  firstBridge: 100,
  firstBridgeUsd: 10,
};
