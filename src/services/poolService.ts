import { FeeTier, LiquidityPool, Token } from '../types';
import { getUniswapV3Deployment } from '../config/uniswapV3Contracts';
import { LISTED_TOKENS } from '../data/tokens';
import { getChainById } from '../config/chains';
import { addressAt, addressWord, formatUnits, isAddress, isZeroAddress, multicall, sameAddress, word, wordAt } from '../utils/evm';
import { priceFromSqrt } from '../utils/v3Math';
import { livePriceService } from './livePriceService';
import { tokenByAddress } from './liquidityService';
import { getPublicPools, mayShowToken } from './publicPools';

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
  57073: 'ink',
  5042: 'arc',
};

export const FEE_TIERS: FeeTier[] = [100, 500, 3000, 10000];
const CACHE_MS = 60_000;
/** Below this a pool is too small to be useful, so it is left out on real networks. */
const MIN_TVL_USD = 1_000;
const MAX_POOLS = 30;

const SAVED_KEY = 'saydex_saved_pools_v1';
const MAX_SAVED = 50;

/** listed: large enough to matter. community: any size, but it must be able to trade. all: everything. */
type Keep = 'listed' | 'community' | 'all';

interface PoolRef {
  token0: Token;
  token1: Token;
  fee: FeeTier;
  address: string;
}

const inBatches = <T,>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

class PoolService {
  private cache: Map<number, { data: LiquidityPool[]; at: number }> = new Map();
  private tiers: Map<number, FeeTier[]> = new Map();

  /** The fees this network's factory really accepts. Some never switched on 0.01%, and a pool with it would fail. */
  async feeTiers(chainId: number): Promise<FeeTier[]> {
    const known = this.tiers.get(chainId);
    if (known) return known;
    const deployment = getUniswapV3Deployment(chainId);
    if (!deployment) return [];
    const spacing = await multicall(chainId, FEE_TIERS.map((fee) => ({ to: deployment.factory, data: `0x22afcccb${word(fee)}` })));
    const open = FEE_TIERS.filter((_, i) => spacing[i] && wordAt(spacing[i]!, 0) !== 0n);
    if (!open.length) throw new Error('The network did not answer.');
    this.tiers.set(chainId, open);
    return open;
  }

  private savedPools(): { chainId: number; address: string }[] {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
      return Array.isArray(saved) ? saved.filter((p) => isAddress(p?.address) && typeof p.chainId === 'number') : [];
    } catch {
      return [];
    }
  }

  /** Keeps a pool in this browser's list, so that a new and still small one does not disappear. */
  savePool(chainId: number, address: string) {
    const others = this.savedPools().filter((p) => p.chainId !== chainId || !sameAddress(p.address, address));
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify([{ chainId, address }, ...others].slice(0, MAX_SAVED)));
    } catch {
      // Private windows can refuse storage. The pool itself is on the network either way.
    }
    this.cache.delete(chainId);
  }

  /** Tokens, fee and address of pools, checked with the factory so that a copied contract is not taken for a pool. */
  private async identify(chainId: number, addresses: string[]): Promise<PoolRef[]> {
    const deployment = getUniswapV3Deployment(chainId);
    if (!deployment || !addresses.length) return [];
    const raw = await multicall(chainId, addresses.flatMap((to) => ['0x0dfe1681', '0xd21220a7', '0xddca3f43'].map((data) => ({ to, data }))));
    const claimed = addresses.flatMap((address, i) => {
      const [a, b, fee] = raw.slice(i * 3, i * 3 + 3);
      if (![a, b, fee].every((r) => r?.length === 66)) return [];
      return [{ address, a: addressAt(a!, 0), b: addressAt(b!, 0), fee: Number(wordAt(fee!, 0)) as FeeTier }];
    }).filter((p) => FEE_TIERS.includes(p.fee));
    const official = await multicall(
      chainId,
      claimed.map((p) => ({ to: deployment.factory, data: `0x1698ee82${addressWord(p.a)}${addressWord(p.b)}${word(p.fee)}` }))
    );
    const refs = await Promise.all(
      claimed
        .filter((p, i) => official[i] && sameAddress(addressAt(official[i]!, 0), p.address))
        .map(async (p): Promise<PoolRef | null> => {
          // One broken token must not hide the other pools.
          const read = (token: string) => tokenByAddress(chainId, token).catch(() => null);
          const [token0, token1] = await Promise.all([read(p.a), read(p.b)]);
          return token0 && token1 ? { address: p.address, fee: p.fee, token0, token1 } : null;
        })
    );
    return refs.filter((p): p is PoolRef => p !== null);
  }

  /** The pool at an address, or every pool of the token at that address with this network's main tokens. */
  async findByAddress(chainId: number, address: string): Promise<LiquidityPool[]> {
    const deployment = getUniswapV3Deployment(chainId);
    if (!deployment || !isAddress(address)) return [];
    const exact = await this.identify(chainId, [address]);
    if (exact.length) return this.readPools(chainId, exact, 'all');

    const dollars = LISTED_TOKENS.filter((t) => t.chainId === chainId && ['USDC', 'USDT', 'USDT0'].includes(t.symbol)).map((t) => t.address);
    const bases = [...new Set([deployment.wethAddress, deployment.defaultStablecoinAddress, ...dollars].map((a) => a.toLowerCase()))]
      .filter((a) => !isZeroAddress(a) && !sameAddress(a, address));
    const found = await multicall(
      chainId,
      bases.flatMap((base) => FEE_TIERS.map((fee) => ({ to: deployment.factory, data: `0x1698ee82${addressWord(address)}${addressWord(base)}${word(fee)}` })))
    );
    const pools = found.flatMap((r) => (r && wordAt(r, 0) !== 0n ? [addressAt(r, 0)] : []));
    return this.readPools(chainId, await this.identify(chainId, pools), 'all');
  }

  /** Uniswap V3 pools between the listed tokens, read from the network. Throws when it cannot be read. */
  async getPools(chainId: number, fresh = false): Promise<LiquidityPool[]> {
    const deployment = getUniswapV3Deployment(chainId);
    if (!deployment) return [];
    const cached = this.cache.get(chainId);
    if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.data;

    const tokens = LISTED_TOKENS.filter((t) => t.chainId === chainId && !isZeroAddress(t.address));
    if (!tokens.some((t) => sameAddress(t.address, deployment.wethAddress))) {
      const coin = getChainById(chainId).nativeCurrency;
      tokens.push({
        ...(LISTED_TOKENS.find((t) => t.chainId === chainId && isZeroAddress(t.address)) as Token),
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

    const [found, published] = await Promise.all([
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
      getPublicPools(chainId),
      livePriceService.fetchPrices([...LISTED_TOKENS.filter((t) => t.chainId === chainId && isZeroAddress(t.address)), ...tokens]).catch(() => null),
    ]);
    const existing = candidates
      .map((c, i) => ({ ...c, address: found[i] ? addressAt(found[i]!, 0) : '' }))
      .filter((c) => c.address && !isZeroAddress(c.address));

    const savedHere = this.savedPools().filter((p) => p.chainId === chainId).map((p) => p.address);
    const isIn = (list: string[], address: string) => list.some((a) => sameAddress(a, address));
    const shared = published.filter((a) => !isIn(savedHere, a));
    const [listed, saved, community] = await Promise.all([
      this.readPools(chainId, existing.filter((p) => !isIn(savedHere, p.address)), 'listed'),
      // A problem with one saved or shared pool must not hide all the others.
      this.identify(chainId, savedHere).then((refs) => this.readPools(chainId, refs, 'all')).catch(() => [] as LiquidityPool[]),
      this.identify(chainId, shared)
        .then((refs) => this.readPools(chainId, refs.filter((p) => mayShowToken(p.token0) && mayShowToken(p.token1)), 'community'))
        .catch(() => [] as LiquidityPool[]),
    ]);
    const sharedIds = community.map((p) => p.id);
    const data = [
      ...saved.map((p) => ({ ...p, saved: true })),
      ...[...listed.filter((p) => !isIn(sharedIds, p.id)), ...community.map((p) => ({ ...p, community: true }))].sort((a, b) => b.tvlUSD - a.tvlUSD),
    ];
    this.cache.set(chainId, { data, at: Date.now() });
    return data;
  }

  /** Price, size and volume of known pools. */
  private async readPools(chainId: number, existing: PoolRef[], keep: Keep): Promise<LiquidityPool[]> {
    const deployment = getUniswapV3Deployment(chainId);
    if (!deployment || !existing.length) return [];
    if (keep !== 'listed') await livePriceService.fetchPrices(existing.flatMap((p) => [p.token0, p.token1])).catch(() => null);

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
    const coin = LISTED_TOKENS.find((t) => t.chainId === chainId && isZeroAddress(t.address));
    const usd = (token: Token) =>
      livePriceService.getCachedPrice(coin && sameAddress(token.address, deployment.wethAddress) ? coin : token)?.priceUSD || 0;
    const pools = existing
      .flatMap((p, i): LiquidityPool[] => {
        const [slot, active, held0, held1] = state.slice(i * 4, i * 4 + 4);
        const sqrtPrice = slot ? wordAt(slot, 0) : 0n;
        // Without liquidity at today's price the pool cannot trade, and its price means nothing.
        if (!sqrtPrice || !active || !held0 || !held1 || (keep !== 'all' && wordAt(active, 0) === 0n)) return [];
        const price = priceFromSqrt(sqrtPrice, p.token0.decimals, p.token1.decimals);
        const amount0 = Number(formatUnits(wordAt(held0, 0), p.token0.decimals));
        const amount1 = Number(formatUnits(wordAt(held1, 0), p.token1.decimals));
        // When only one side has a market price, the pool's own price gives the other.
        // A stranger can give their own token any price, so in the public list only listed tokens count.
        const counts = (token: Token) => keep !== 'community' || token.isVerified;
        const known0 = counts(p.token0) ? usd(p.token0) : 0;
        const known1 = counts(p.token1) ? usd(p.token1) : 0;
        const usd0 = known0 || (counts(p.token0) ? known1 * price : 0);
        const usd1 = known1 || (counts(p.token1) ? known0 / price : 0);
        const complete = (usd0 > 0 || !counts(p.token0)) && (usd1 > 0 || !counts(p.token1));
        // Test tokens have no value.
        const tvlUSD = !testnet && complete ? amount0 * usd0 + amount1 * usd1 : 0;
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
      .filter((p) => keep !== 'listed' || testnet || p.tvlUSD === 0 || p.tvlUSD >= MIN_TVL_USD)
      .sort((a, b) => b.tvlUSD - a.tvlUSD)
      .slice(0, keep !== 'listed' ? MAX_SAVED : MAX_POOLS);

    // Trades in a stranger's token are easily faked, so their volume and APR are left unknown.
    const measured = pools.filter((p) => keep !== 'community' || (p.token0.isVerified && p.token1.isVerified));
    const volumes = await this.volumes(chainId, measured.map((p) => p.id));
    return pools.map((p) => {
      const volume24hUSD = volumes.get(p.id.toLowerCase()) || 0;
      const fees24hUSD = (volume24hUSD * p.feeTier) / 1_000_000;
      return { ...p, volume24hUSD, fees24hUSD, apr: p.tvlUSD > 0 ? (fees24hUSD * 365 * 100) / p.tvlUSD : 0 };
    });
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
