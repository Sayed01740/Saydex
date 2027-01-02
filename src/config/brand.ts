/**
 * How Saydex names its parts on screen.
 *
 * Saydex Route finds the pool or path that pays the most. That part is ours on every network.
 * The pools it trades in are ours only on the networks below. Everywhere else the review and the docs
 * say whose contracts they are, so nobody approves a contract they were not told about.
 */
export const ROUTE_NAME = 'Saydex Route';

/** Networks where Saydex deployed the pool contracts itself. Add one here only once its contracts are live. */
const OWN_POOL_NETWORKS = [
  91342, // GIWA Sepolia (test network)
];

export const hasOwnPools = (chainId: number) => OWN_POOL_NETWORKS.includes(chainId);
export const poolContractsName = (chainId: number) => (hasOwnPools(chainId) ? 'Saydex Pools' : 'Uniswap V3');
