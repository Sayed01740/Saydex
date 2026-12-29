import { Token } from '../types';
import { getChainById } from '../config/chains';
import { isAddress, readTokenMetadata, sameAddress } from '../utils/evm';

/** DexScreener's name for each network Saydex knows. */
const DEXSCREENER_CHAINS: Record<string, number> = {
  ethereum: 1,
  arbitrum: 42161,
  base: 8453,
  optimism: 10,
  polygon: 137,
  bsc: 56,
  avalanche: 43114,
  unichain: 130,
  ink: 57073,
  worldchain: 480,
  zksync: 324,
  celo: 42220,
  zora: 7777777,
  blast: 81457,
};

/**
 * Finds a token from its contract address. Symbol, name and decimals always come from the contract itself,
 * because a wrong decimals value would make every amount wrong. DexScreener only adds a price and a picture.
 */
class TokenDiscoveryService {
  private cache: Map<string, Token> = new Map();

  /** With `onlyChainId` it looks on that network alone. Otherwise it follows the networks the token trades on. */
  public async resolveToken(contractAddress: string, homeChainId: number, onlyChainId?: number): Promise<Token | null> {
    const address = contractAddress.trim();
    if (!isAddress(address)) return null;
    const cacheKey = `${onlyChainId || `all-${homeChainId}`}:${address.toLowerCase()}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const pairs = await this.pairs(address);
    const chainOf = (pair: any) => DEXSCREENER_CHAINS[String(pair.chainId).toLowerCase()];
    const chains = onlyChainId ? [onlyChainId] : [...new Set([homeChainId, ...pairs.map(chainOf).filter(Boolean)])].slice(0, 5);

    let failure: unknown = null;
    for (const chainId of chains) {
      const metadata = await readTokenMetadata(chainId, address).catch((error) => {
        failure = error;
        return null;
      });
      if (!metadata) continue;
      const market = pairs.find((p) => chainOf(p) === chainId && sameAddress(p.baseToken?.address, address));
      const token: Token = {
        address,
        chainId,
        symbol: metadata.symbol,
        name: metadata.name,
        decimals: metadata.decimals,
        icon: market?.info?.imageUrl || '',
        priceUSD: parseFloat(market?.priceUsd) || 0,
        change24h: Number(market?.priceChange?.h24) || 0,
        volume24hUSD: market?.volume?.h24 || 0,
        isVerified: false,
        category: 'defi',
        tokenListSource: 'Imported',
      };
      this.cache.set(cacheKey, token);
      return token;
    }
    // "Could not look" must not read as "does not exist".
    if (failure) throw failure;
    return null;
  }

  private async pairs(address: string): Promise<any[]> {
    try {
      const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${address}`, { signal: AbortSignal.timeout(5000) });
      const data = res.ok ? await res.json() : null;
      return [...(data?.pairs || [])].sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
    } catch {
      return [];
    }
  }

  public getChainName(chainId?: number): string {
    return chainId ? getChainById(chainId).shortName : 'Unknown network';
  }
}

export const tokenDiscoveryService = new TokenDiscoveryService();
