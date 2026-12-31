import { Token } from '../types';

/** CoinGecko's id for each listed token, checked against the token's address. */
const COINGECKO_IDS: Record<string, string> = {
  ETH: 'ethereum',
  WETH: 'weth',
  WBTC: 'wrapped-bitcoin',
  KBTC: 'kraken-wrapped-btc',
  BNB: 'binancecoin',
  AVAX: 'avalanche-2',
  POL: 'polygon-ecosystem-token',
  CELO: 'celo',
  ARB: 'arbitrum',
  OP: 'optimism',
  STRK: 'starknet',
  IMX: 'immutable-x',
  METIS: 'metis-token',
  USDC: 'usd-coin',
  USDT: 'tether',
  USDT0: 'usdt0',
  USDG: 'global-dollar',
  DAI: 'dai',
  USDE: 'ethena-usde',
  PYUSD: 'paypal-usd',
  FRAX: 'frax',
  CRVUSD: 'crvusd',
  CUSD: 'celo-dollar',
  EURC: 'euro-coin',
  STETH: 'staked-ether',
  WSTETH: 'wrapped-steth',
  RETH: 'rocket-pool-eth',
  WEETH: 'wrapped-eeth',
  UNI: 'uniswap',
  AAVE: 'aave',
  LINK: 'chainlink',
  MKR: 'maker',
  CRV: 'curve-dao-token',
  LDO: 'lido-dao',
  PENDLE: 'pendle',
  ENA: 'ethena',
  COW: 'cow-protocol',
  COMP: 'compound-governance-token',
  SNX: 'havven',
  '1INCH': '1inch',
  SUSHI: 'sushi',
  CAKE: 'pancakeswap-token',
  GMX: 'gmx',
  AERO: 'aerodrome-finance',
  VELO: 'velodrome-finance',
  FET: 'fetch-ai',
  TAO: 'wrapped-tao',
  GRT: 'the-graph',
  ENS: 'ethereum-name-service',
  PEPE: 'pepe',
  SHIB: 'shiba-inu',
  MOG: 'mog-coin',
  SPX: 'spx6900',
  NEIRO: 'neiro-3',
  DEGEN: 'degen-base',
};

/** Free test coins have no market. */
const TESTNETS = [11155111, 84532, 421614, 11155420, 1301, 91342, 5042002];
const CACHE_MS = 60_000;
const RETRY_MS = 30_000;

export interface MarketData {
  change24h?: number;
  volume24hUSD?: number;
  marketCapUSD?: number;
}

const positive = (v: unknown) => (typeof v === 'number' && v > 0 ? v : undefined);

/** 24 hour change, volume and market cap over all exchanges. A missing value means "unknown" and shows as a dash. */
class MarketDataService {
  private data = new Map<string, MarketData>();
  private nextFetch = 0;

  private idOf(token: Token): string | undefined {
    // Anyone can copy a symbol, so an imported token must not borrow a listed token's figures.
    if (token.tokenListSource === 'Imported' || TESTNETS.includes(token.chainId)) return undefined;
    return COINGECKO_IDS[token.symbol.toUpperCase()];
  }

  async refresh(tokens: Token[]): Promise<void> {
    if (Date.now() < this.nextFetch) return;
    this.nextFetch = Date.now() + RETRY_MS;
    const ids = [...new Set(tokens.map((t) => this.idOf(t)).filter(Boolean))];
    if (!ids.length) return;
    try {
      const res = await fetch(
        `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (!res.ok) return;
      const next = new Map<string, MarketData>();
      for (const [id, info] of Object.entries<any>(await res.json())) {
        next.set(id, {
          change24h: typeof info?.usd_24h_change === 'number' ? Number(info.usd_24h_change.toFixed(2)) : undefined,
          volume24hUSD: positive(info?.usd_24h_vol),
          marketCapUSD: positive(info?.usd_market_cap),
        });
      }
      this.data = next;
      this.nextFetch = Date.now() + CACHE_MS;
    } catch {
      // These figures are extra. Prices and trades do not depend on them.
    }
  }

  get(token: Token): MarketData | undefined {
    const id = this.idOf(token);
    return id ? this.data.get(id) : undefined;
  }
}

export const marketDataService = new MarketDataService();
