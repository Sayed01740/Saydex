import { FeeTier, LiquidityPool, Token } from '../types';
import { getUniswapV3Deployment } from '../config/uniswapV3Contracts';
import { UNISWAP_TOKENS } from '../data/uniswapTokens';
import { getChainById } from '../config/chains';
import { addressAt, addressWord, formatUnits, isZeroAddress, multicall, sameAddress, word, wordAt } from '../utils/evm';
import { priceFromSqrt } from '../utils/v3Math';
import { livePriceService } from './livePriceService';

/** GeckoTerminal's name for each network. It only supplies 24 hour volume. */
const GECKOTERMINAL_NETWORKS: Record<number, string> = {
  1: 'eth',
  42161: 'arbitrum',
  8453: 'base',
  10: 'optimism',
  137: 'polygon_pos',
  56: 'bsc',
  43114: 'avax',
  42220: 'celo',
  130: 'unichain',
  480: 'world-chain',
};

const FEE_TIERS: FeeTier[] = [100, 500, 3000, 10000];
const CACHE_MS = 60_000;
/** Below this a pool is too small to be useful, so it is left out on real networks. */
const MIN_TVL_USD = 1_000;
const MAX_POOLS = 30;

const inBatches = <T,>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

class PoolService {
  private cache: Map<number, { data: LiquidityPool[]; at: number }> = new Map();

  /** Uniswap V3 pools between the listed tokens, read from the network. Throws when it cannot be read. */
  async getPools(chainId: number, fresh = false): Promise<LiquidityPool[]> {
    const deployment = getUniswapV3Deployment(chainId);
    if (!deployment) return [];
    const cached = this.cache.get(chainId);
    if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.data;

    const tokens = UNISWAP_TOKENS.filter((t) => t.chainId === chainId && !isZeroAddress(t.address));
    if (!tokens.some((t) => sameAddress(t.address, deployment.wethAddress))) {
      const coin = getChainById(chainId).nativeCurrency;
      tokens.push({
        ...(UNISWAP_TOKENS.find((t) => t.chainId === chainId && isZeroAddress(t.address)) as Token),
        address: deployment.wethAddress,
        chainId,
        symbol: deployment.nativeErc20 ? coin.symbol : `W${coin.symbol}`,
        name: deployment.nativeErc20 ? coin.name : `Wrapped ${coin.name}`,
        decimals: 18,
      });
    }
    const bases = tokens.filter(
      (t) => sameAddress(t.address, deployment.wethAddress) || sameAddress(t.address, deployment.defaultStablecoinAddress) || ['USDC', 'USDT'].includes(t.symbol)
    );

    const candidates: { token0: Token; token1: Token; fee: FeeTier }[] = [];
    const seen = new Set<string>();
    for (const base of bases) {
      for (const token of tokens) {
        if (sameAddress(base.address, token.address)) continue;
        const [token0, token1] = base.address.toLowerCase() < token.address.toLowerCase() ? [base, token] : [token, base];
        const key = `${token0.address}|${token1.address}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        FEE_TIERS.forEach((fee) => candidates.push({ token0, token1, fee }));
      }
    }

    const [found] = await Promise.all([
      Promise.all(
        inBatches(candidates, 250).map((batch) =>
          multicall(
            chainId,
            batch.map((c) => ({
              to: deployment.factory,
              data: `0x1698ee82${addressWord(c.token0.address)}${addressWord(c.token1.address)}${word(c.fee)}`,
            }))
          )
        )
      ).then((parts) => parts.flat()),
      livePriceService.fetchPrices([...UNISWAP_TOKENS.filter((t) => t.chainId === chainId && isZeroAddress(t.address)), ...tokens]).catch(() => null),
    ]);
    const existing = candidates
      .map((c, i) => ({ ...c, address: found[i] ? addressAt(found[i]!, 0) : '' }))
      .filter((c) => c.address && !isZeroAddress(c.address));

    const state = (
      await Promise.all(
        inBatches(existing, 100).map((batch) =>
          multicall(
            chainId,
            batch.flatMap((p) => [
              { to: p.address, data: '0x3850c7bd' },
              { to: p.address, data: '0x1a686502' },
              { to: p.token0.address, data: `0x70a08231${addressWord(p.address)}` },
              { to: p.token1.address, data: `0x70a08231${addressWord(p.address)}` },
            ])
          )
        )
      )
    ).flat();

    const testnet = Boolean(getChainById(chainId).testnet);
    const coin = UNISWAP_TOKENS.find((t) => t.chainId === chainId && isZeroAddress(t.address));
    const usd = (token: Token) =>
      livePriceService.getCachedPrice(coin && sameAddress(token.address, deployment.wethAddress) ? coin : token)?.priceUSD || 0;
    const pools = existing
      .flatMap((p, i): LiquidityPool[] => {
        const [slot, active, held0, held1] = state.slice(i * 4, i * 4 + 4);
        const sqrtPrice = slot ? wordAt(slot, 0) : 0n;
        // Without liquidity at today's price the pool cannot trade, and its price means nothing.
        if (!sqrtPrice || !active || wordAt(active, 0) === 0n || !held0 || !held1) return [];
        const price = priceFromSqrt(sqrtPrice, p.token0.decimals, p.token1.decimals);
        const amount0 = Number(formatUnits(wordAt(held0, 0), p.token0.decimals));
        const amount1 = Number(formatUnits(wordAt(held1, 0), p.token1.decimals));
        // When only one side has a market price, the pool's own price gives the other.
        const known0 = usd(p.token0);
        const known1 = usd(p.token1);
        const usd0 = known0 || known1 * price;
        const usd1 = known1 || known0 / price;
        // Test tokens have no value.
        const tvlUSD = !testnet && usd0 > 0 && usd1 > 0 ? amount0 * usd0 + amount1 * usd1 : 0;
        return [
          {
            id: p.address,
            chainId,
            token0: p.token0,
            token1: p.token1,
            feeTier: p.fee,
            feePercent: p.fee / 10_000,
            tvlUSD,
            volume24hUSD: 0,
            fees24hUSD: 0,
            apr: 0,
            currentPrice: price,
          },
        ];
      })
      .filter((p) => testnet || p.tvlUSD === 0 || p.tvlUSD >= MIN_TVL_USD)
      .sort((a, b) => b.tvlUSD - a.tvlUSD)
      .slice(0, MAX_POOLS);

    const volumes = await this.volumes(chainId, pools.map((p) => p.id));
    const data = pools.map((p) => {
      const volume24hUSD = volumes.get(p.id.toLowerCase()) || 0;
      const fees24hUSD = (volume24hUSD * p.feeTier) / 1_000_000;
      return { ...p, volume24hUSD, fees24hUSD, apr: p.tvlUSD > 0 ? (fees24hUSD * 365 * 100) / p.tvlUSD : 0 };
    });
    this.cache.set(chainId, { data, at: Date.now() });
    return data;
  }

  /** Missing entries mean "unknown", and the page then shows a dash. */
  private async volumes(chainId: number, addresses: string[]): Promise<Map<string, number>> {
    const network = GECKOTERMINAL_NETWORKS[chainId];
    const result = new Map<string, number>();
    if (!network || !addresses.length) return result;
    try {
      const res = await fetch(`https://api.geckoterminal.com/api/v2/networks/${network}/pools/multi/${addresses.join(',')}`, {
        signal: AbortSignal.timeout(6000),
      });
      const body = res.ok ? await res.json() : null;
      for (const pool of body?.data || []) {
        const volume = parseFloat(pool.attributes?.volume_usd?.h24);
        if (pool.attributes?.address && volume > 0) result.set(pool.attributes.address.toLowerCase(), volume);
      }
    } catch {
      // Volume is extra. The pools themselves come from the network.
    }
    return result;
  }
}

export const poolService = new PoolService();
