export const NATIVE_CURRENCY = '0x0000000000000000000000000000000000000000';

/** Pool fee value that tells v4 the hook sets the fee on each swap. */
export const DYNAMIC_FEE = 0x800000;

export interface V4PoolSetting {
  fee: number;
  tickSpacing: number;
  hooks: string;
}

export interface UniswapV4Deployment {
  chainId: number;
  quoter: string;
  universalRouter: string;
  multicall3: string;
  weth: string;
  /** Pool settings tried for every pair. A pair without such a pool is skipped. */
  poolSettings: V4PoolSetting[];
}

/**
 * Chains where swaps are quoted and sent through Uniswap v4.
 * Addresses: https://github.com/Uniswap/contracts/blob/main/deployments/57073.md
 *
 * The router must be v2.1 or later: the swap parameters it reads include
 * minHopPriceX36, which older routers do not have.
 */
export const UNISWAP_V4_DEPLOYMENTS: Record<number, UniswapV4Deployment> = {
  // Ink (57073)
  57073: {
    chainId: 57073,
    quoter: '0x8928074CA1b241D8Ec02815881c1Af11E8bC5219',
    universalRouter: '0x661E93cca42AfacB172121EF892830cA3b70F08d',
    multicall3: '0xca11bde05977b3631167028862be2a173976ca11',
    weth: '0x4200000000000000000000000000000000000006',
    poolSettings: [
      { fee: 100, tickSpacing: 1, hooks: NATIVE_CURRENCY },
      { fee: 350, tickSpacing: 5, hooks: NATIVE_CURRENCY },
      { fee: 500, tickSpacing: 10, hooks: NATIVE_CURRENCY },
      { fee: 3000, tickSpacing: 60, hooks: NATIVE_CURRENCY },
      { fee: 10000, tickSpacing: 200, hooks: NATIVE_CURRENCY },
      // Hook used by Ink's deepest WETH, USDC, USD₮0, kBTC and USDG pools
      { fee: DYNAMIC_FEE, tickSpacing: 1, hooks: '0xe449e013004db4a5681e9622ca10c5ba0ea610cc' },
    ],
  },
};

export function getUniswapV4Deployment(chainId: number): UniswapV4Deployment | undefined {
  return UNISWAP_V4_DEPLOYMENTS[chainId];
}
