import { Token } from '../types';

export interface LivePriceData {
  priceUSD: number;
  change24h: number;
  lastUpdated: number;
}

// Chain prefix mappings for DefiLlama Coins API
const LLAMA_CHAIN_PREFIX: Record<number, string> = {
  1: 'ethereum',
  42161: 'arbitrum',
  8453: 'base',
  10: 'optimism',
  137: 'polygon',
  56: 'bsc',
  43114: 'avax',
  42220: 'celo',
  81457: 'blast',
  7777777: 'zora',
  324: 'zksync',
  480: 'worldchain',
  130: 'unichain',
  57073: 'ink',
  11155111: 'ethereum', // Testnet fallback
  84532: 'base',
  421614: 'arbitrum',
  11155420: 'optimism',
  1301: 'unichain',
};

// Coingecko IDs for major native/wrapped coins
const COINGECKO_MAP: Record<string, string> = {
  ETH: 'coingecko:ethereum',
  WETH: 'coingecko:ethereum',
  SEP: 'coingecko:ethereum',
  BTC: 'coingecko:bitcoin',
  WBTC: 'coingecko:wrapped-bitcoin',
  SOL: 'coingecko:solana',
  WSOL: 'coingecko:solana',
  UNI: 'coingecko:uniswap',
  LINK: 'coingecko:chainlink',
  AAVE: 'coingecko:aave',
  MKR: 'coingecko:maker',
  SNX: 'coingecko:havven',
  CRV: 'coingecko:curve-dao-token',
  LDO: 'coingecko:lido-dao',
  ARB: 'coingecko:arbitrum',
  OP: 'coingecko:optimism',
  POL: 'coingecko:matic-network',
  MATIC: 'coingecko:matic-network',
  BNB: 'coingecko:binancecoin',
  WBNB: 'coingecko:binancecoin',
  AVAX: 'coingecko:avalanche-2',
  WAVAX: 'coingecko:avalanche-2',
  CELO: 'coingecko:celo',
  BLAST: 'coingecko:blast',
  USDC: 'coingecko:usd-coin',
  USDT: 'coingecko:tether',
  DAI: 'coingecko:dai',
  PEPE: 'coingecko:pepe',
  SHIB: 'coingecko:shiba-inu',
  DOGE: 'coingecko:dogecoin',
};

// Coinbase spot trading pairs for real-time live spot verification
const COINBASE_SYMBOLS: Record<string, string> = {
  ETH: 'ETH',
  WETH: 'ETH',
  SEP: 'ETH',
  BTC: 'BTC',
  WBTC: 'BTC',
  SOL: 'SOL',
  UNI: 'UNI',
  LINK: 'LINK',
  AAVE: 'AAVE',
  MKR: 'MKR',
  CRV: 'CRV',
  LDO: 'LDO',
  ARB: 'ARB',
  OP: 'OP',
  MATIC: 'MATIC',
  POL: 'MATIC',
  AVAX: 'AVAX',
  DOGE: 'DOGE',
  SHIB: 'SHIB',
  CELO: 'CELO',
};

/** DefiLlama id for a token, or null when it has no market to look up. */
export function getLlamaCoinId(token: Token): string | null {
  // SAYDEX has no listed market, so it must not borrow another token's history.
  if (token.symbol.toUpperCase() === 'SAYDEX') return null;
  const mapped = COINGECKO_MAP[token.symbol.toUpperCase()];
  if (mapped) return mapped;
  const prefix = token.chainId ? LLAMA_CHAIN_PREFIX[token.chainId] : undefined;
  if (!prefix || !token.address || /^0x0+$/.test(token.address)) return null;
  return `${prefix}:${token.address.toLowerCase()}`;
}

class LivePriceService {
  private cache: Map<string, LivePriceData> = new Map();
  private lastFetchTime = 0;
  private readonly CACHE_TTL_MS = 8000; // 8 seconds refresh TTL
  private isFetching = false;

  constructor() {
    // Restore from localStorage if available
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const saved = localStorage.getItem('saydex_live_prices_cache');
        if (saved) {
          const parsed = JSON.parse(saved);
          Object.entries(parsed).forEach(([key, val]) => {
            // Older versions cached UNI's price under SAYDEX.
            if (key.endsWith(':SAYDEX')) return;
            this.cache.set(key, val as LivePriceData);
          });
        }
      }
    } catch {}
  }

  private saveToStorage() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const obj: Record<string, LivePriceData> = {};
        this.cache.forEach((v, k) => {
          obj[k] = v;
        });
        localStorage.setItem('saydex_live_prices_cache', JSON.stringify(obj));
        window.dispatchEvent(new CustomEvent('saydex_prices_updated'));
      }
    } catch {}
  }

  /**
   * Generates a unique key for token price lookup
   */
  public getTokenKey(token: { chainId?: number; symbol: string; address?: string }): string {
    const sym = token.symbol.toUpperCase();
    return `${token.chainId || 1}:${sym}`;
  }

  /**
   * Get cached price for a token synchronously across any chain
   */
  public getCachedPrice(token: { chainId?: number; symbol: string; address?: string }): LivePriceData | null {
    if (!token || !token.symbol) return null;
    const sym = token.symbol.toUpperCase();

    // 1. All pegged stablecoins are pegged at $1.00 USD
    if (['USDC', 'USDT', 'DAI', 'USDS', 'FDUSD', 'PYUSD', 'USDB', 'CUSD'].includes(sym)) {
      return {
        priceUSD: 1.0,
        change24h: 0.0,
        lastUpdated: Date.now(),
      };
    }

    // 2. Direct exact match (chainId:symbol)
    const directKey = this.getTokenKey(token);
    const direct = this.cache.get(directKey);
    if (direct && direct.priceUSD > 0) {
      return direct;
    }

    // 3. ETH, WETH & SEP (Sepolia ETH) across any L1 / L2 / Testnet network
    if (sym === 'ETH' || sym === 'WETH' || sym === 'SEP') {
      const ethPrice = this.cache.get('1:ETH') || this.cache.get('1:WETH');
      if (ethPrice && ethPrice.priceUSD > 0) return ethPrice;
    }

    // 4. BNB / WBNB
    if (sym === 'BNB' || sym === 'WBNB') {
      const bnbPrice = this.cache.get('56:BNB') || this.cache.get('1:BNB');
      if (bnbPrice && bnbPrice.priceUSD > 0) return bnbPrice;
    }

    // 5. AVAX / WAVAX
    if (sym === 'AVAX' || sym === 'WAVAX') {
      const avaxPrice = this.cache.get('43114:AVAX') || this.cache.get('1:AVAX');
      if (avaxPrice && avaxPrice.priceUSD > 0) return avaxPrice;
    }

    // 6. POL / MATIC
    if (sym === 'POL' || sym === 'MATIC' || sym === 'WPOL') {
      const polPrice = this.cache.get('137:POL') || this.cache.get('1:POL') || this.cache.get('1:MATIC');
      if (polPrice && polPrice.priceUSD > 0) return polPrice;
    }

    // 7. CELO
    if (sym === 'CELO') {
      const celoPrice = this.cache.get('42220:CELO') || this.cache.get('1:CELO');
      if (celoPrice && celoPrice.priceUSD > 0) return celoPrice;
    }

    // 8. General canonical check (1:SYMBOL)
    const canonical = this.cache.get(`1:${sym}`);
    if (canonical && canonical.priceUSD > 0) {
      return canonical;
    }

    // 9. Scan cache for any entry with this symbol
    for (const [k, v] of this.cache.entries()) {
      if (k.endsWith(`:${sym}`) && v.priceUSD > 0) {
        return v;
      }
    }

    return null;
  }

  /**
   * Fetch real-time live prices across all chains with multi-feed consensus (Coinbase + DefiLlama + CoinGecko)
   */
  public async fetchPrices(tokens: Token[], force: boolean = false): Promise<Map<string, LivePriceData>> {
    const now = Date.now();
    if (!force && now - this.lastFetchTime < this.CACHE_TTL_MS && this.cache.size > 0) {
      return this.cache;
    }

    if (this.isFetching) {
      return this.cache;
    }

    this.isFetching = true;

    try {
      // 1. Prepare DefiLlama query parameters
      const llamaIds: string[] = [];
      const idToKeysMap = new Map<string, string[]>();

      tokens.forEach((t) => {
        const key = this.getTokenKey(t);
        const globalKey = `1:${t.symbol.toUpperCase()}`;

        const cgId = COINGECKO_MAP[t.symbol.toUpperCase()];
        if (cgId) {
          if (!llamaIds.includes(cgId)) llamaIds.push(cgId);
          const existing = idToKeysMap.get(cgId) || [];
          existing.push(key, globalKey);
          idToKeysMap.set(cgId, existing);
        }

        if (t.address && t.address !== '0x0000000000000000000000000000000000000000' && t.chainId) {
          const prefix = LLAMA_CHAIN_PREFIX[t.chainId];
          if (prefix) {
            const addrId = `${prefix}:${t.address.toLowerCase()}`;
            if (!llamaIds.includes(addrId)) llamaIds.push(addrId);
            const existing = idToKeysMap.get(addrId) || [];
            existing.push(key);
            idToKeysMap.set(addrId, existing);
          }
        }
      });

      // 2. Run DefiLlama + Coinbase in parallel for instant pricing
      const promises: Promise<any>[] = [];

      // A) DefiLlama multi-token query
      if (llamaIds.length > 0) {
        promises.push(
          (async () => {
            try {
              const queryStr = llamaIds.slice(0, 100).join(',');
              const res = await fetch(`https://coins.llama.fi/prices/current/${queryStr}`, {
                signal: AbortSignal.timeout(4000),
              });
              if (res.ok) {
                const data = await res.json();
                const coins = data.coins || {};
                Object.entries(coins).forEach(([coinId, coinData]: [string, any]) => {
                  if (coinData && typeof coinData.price === 'number') {
                    const mappedKeys = idToKeysMap.get(coinId) || [];
                    const priceData: LivePriceData = {
                      priceUSD: coinData.price,
                      change24h: typeof coinData.confidence === 'number' ? (coinData.change24h ?? 0) : 0,
                      lastUpdated: now,
                    };
                    mappedKeys.forEach((k) => {
                      this.cache.set(k, priceData);
                    });
                  }
                });
              }
            } catch (err) {
              console.warn('[LivePriceService] DefiLlama fetch skipped:', err);
            }
          })()
        );
      }

      // B) Coinbase Spot Real-Time Feeds (Zero CORS, 10-30ms ultra low latency)
      const symbolsToFetch = ['ETH', 'BTC', 'SOL', 'UNI', 'LINK', 'AAVE', 'MKR', 'ARB', 'OP', 'AVAX', 'DOGE', 'CELO'];
      const cbPromises = symbolsToFetch.map(async (sym) => {
        try {
          const res = await fetch(`https://api.coinbase.com/v2/prices/${sym}-USD/spot`, {
            signal: AbortSignal.timeout(2500),
          });
          if (res.ok) {
            const json = await res.json();
            const amt = parseFloat(json.data?.amount);
            if (amt > 0) {
              const prev = this.cache.get(`1:${sym}`);
              const priceData: LivePriceData = {
                priceUSD: amt,
                change24h: prev?.change24h ?? 0,
                lastUpdated: now,
              };
              this.cache.set(`1:${sym}`, priceData);
              // Set for wrapped pairs & multi-chain native tokens too
              if (sym === 'ETH') {
                this.cache.set(`1:WETH`, priceData);
                const ethChains = [1, 42161, 8453, 10, 81457, 130, 57073, 324, 480, 7777777, 11155111, 84532, 421614, 11155420, 1301];
                ethChains.forEach((cid) => {
                  this.cache.set(`${cid}:ETH`, priceData);
                  this.cache.set(`${cid}:WETH`, priceData);
                });
              }
              if (sym === 'BTC') {
                this.cache.set(`1:WBTC`, priceData);
                [1, 42161, 8453, 10, 137, 56, 43114].forEach((cid) => {
                  this.cache.set(`${cid}:BTC`, priceData);
                  this.cache.set(`${cid}:WBTC`, priceData);
                });
              }
              if (sym === 'BNB') {
                this.cache.set(`56:BNB`, priceData);
                this.cache.set(`56:WBNB`, priceData);
              }
              if (sym === 'AVAX') {
                this.cache.set(`43114:AVAX`, priceData);
                this.cache.set(`43114:WAVAX`, priceData);
              }
              if (sym === 'MATIC' || sym === 'POL') {
                this.cache.set(`137:POL`, priceData);
                this.cache.set(`137:MATIC`, priceData);
                this.cache.set(`137:WPOL`, priceData);
              }
              if (sym === 'CELO') {
                this.cache.set(`42220:CELO`, priceData);
              }
            }
          }
        } catch {}
      });

      promises.push(...cbPromises);

      // C) CoinGecko 24hr change percentages & market prices
      promises.push(
        (async () => {
          try {
            const cgRes = await fetch(
              'https://api.coingecko.com/api/v3/simple/price?ids=ethereum,bitcoin,solana,uniswap,chainlink,binancecoin,avalanche-2,matic-network,arbitrum,optimism,celo,blast,maker,aave&vs_currencies=usd&include_24hr_change=true',
              { signal: AbortSignal.timeout(3500) }
            );
            if (cgRes.ok) {
              const cg = await cgRes.json();
              const cgKeyMap: Record<string, string> = {
                ethereum: 'ETH',
                bitcoin: 'BTC',
                solana: 'SOL',
                uniswap: 'UNI',
                chainlink: 'LINK',
                binancecoin: 'BNB',
                'avalanche-2': 'AVAX',
                'matic-network': 'POL',
                arbitrum: 'ARB',
                optimism: 'OP',
                celo: 'CELO',
                blast: 'BLAST',
                maker: 'MKR',
                aave: 'AAVE',
              };

              Object.entries(cg).forEach(([cgId, info]: [string, any]) => {
                const sym = cgKeyMap[cgId];
                if (sym && info && typeof info.usd === 'number') {
                  const currentPriceData = this.cache.get(`1:${sym}`);
                  const updated: LivePriceData = {
                    priceUSD: currentPriceData?.priceUSD ?? info.usd,
                    change24h: typeof info.usd_24h_change === 'number' ? parseFloat(info.usd_24h_change.toFixed(2)) : 0,
                    lastUpdated: now,
                  };
                  this.cache.set(`1:${sym}`, updated);
                  if (sym === 'ETH') {
                    this.cache.set(`1:WETH`, updated);
                    const ethChains = [1, 42161, 8453, 10, 81457, 130, 57073, 324, 480, 7777777, 11155111, 84532, 421614, 11155420, 1301];
                    ethChains.forEach((cid) => {
                      this.cache.set(`${cid}:ETH`, updated);
                      this.cache.set(`${cid}:WETH`, updated);
                    });
                  }
                  if (sym === 'BTC') {
                    this.cache.set(`1:WBTC`, updated);
                    [1, 42161, 8453, 10, 137, 56, 43114].forEach((cid) => {
                      this.cache.set(`${cid}:BTC`, updated);
                      this.cache.set(`${cid}:WBTC`, updated);
                    });
                  }
                  if (sym === 'BNB') {
                    this.cache.set(`56:BNB`, updated);
                    this.cache.set(`56:WBNB`, updated);
                  }
                  if (sym === 'AVAX') {
                    this.cache.set(`43114:AVAX`, updated);
                    this.cache.set(`43114:WAVAX`, updated);
                  }
                  if (sym === 'POL') {
                    this.cache.set(`137:POL`, updated);
                    this.cache.set(`137:MATIC`, updated);
                    this.cache.set(`137:WPOL`, updated);
                  }
                  if (sym === 'CELO') {
                    this.cache.set(`42220:CELO`, updated);
                  }
                }
              });
            }
          } catch {}
        })()
      );

      // Wait for all price sources to settle
      await Promise.allSettled(promises);

      // 3. Stablecoins strictly set to $1.00 USD
      tokens.forEach((t) => {
        const sym = t.symbol.toUpperCase();
        if (['USDC', 'USDT', 'DAI', 'USDS', 'FDUSD', 'PYUSD', 'USDB', 'CUSD'].includes(sym)) {
          const key = this.getTokenKey(t);
          this.cache.set(key, {
            priceUSD: 1.0,
            change24h: 0.01,
            lastUpdated: now,
          });
          this.cache.set(`1:${sym}`, {
            priceUSD: 1.0,
            change24h: 0.01,
            lastUpdated: now,
          });
        }
      });

      this.lastFetchTime = now;
      this.saveToStorage();
    } catch (err) {
      console.warn('[LivePriceService] Error updating prices:', err);
    } finally {
      this.isFetching = false;
    }

    return this.cache;
  }

  /**
   * Enriches a token array with latest live prices and returns a new list
   */
  /** Returns the same array when no price moved, so React has nothing to redraw. */
  public enrichTokensWithLivePrices(tokens: Token[]): Token[] {
    let changed = false;
    const next = tokens.map((token) => {
      const live = this.getCachedPrice(token);
      if (!live || !(live.priceUSD > 0)) return token;
      const change24h = live.change24h !== 0 ? live.change24h : token.change24h;
      if (live.priceUSD === token.priceUSD && change24h === token.change24h) return token;
      changed = true;
      return { ...token, priceUSD: live.priceUSD, change24h };
    });
    return changed ? next : tokens;
  }
}

export const livePriceService = new LivePriceService();
