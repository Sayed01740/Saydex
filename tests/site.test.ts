import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hasOwnPools, poolContractsName } from '../src/config/brand';
import { bsc } from '../src/config/chains';
import { bridgeFee } from '../src/config/fees';
import { LISTED_TOKENS } from '../src/data/tokens';
import { livePriceService } from '../src/services/livePriceService';
import { marketDataService } from '../src/services/marketDataService';
import { minimumOut } from '../src/services/uniswapV3Service';
import type { Token } from '../src/types';
import { parseUnits, formatUnits } from '../src/utils/evm';
import { buildQuoteBody } from '../worker/relay';

const listed = (symbol: string, chainId = 1) => LISTED_TOKENS.find((t) => t.symbol === symbol && t.chainId === chainId)!;
const copyOf = (token: Token): Token => ({ ...token, address: `0x${'ab'.repeat(20)}`, tokenListSource: 'Imported', priceUSD: 0.01 });

/** Answers CoinGecko and Coinbase with fixed figures, and lets everything else fail. */
async function withMarket(run: () => Promise<void>) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (url.includes('api.coingecko.com')) {
      return Response.json({ ethereum: { usd: 2000, usd_24h_change: 1.234, usd_24h_vol: 5e9, usd_market_cap: 2e11 } });
    }
    if (url.includes('coins.llama.fi')) {
      return Response.json({ coins: { [`ethereum:${listed('USDC').address.toLowerCase()}`]: { price: 0.91, confidence: 0.99 } } });
    }
    if (url.includes('/ETH-USD/')) return Response.json({ data: { amount: '2000' } });
    return new Response('', { status: 503 });
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = real;
  }
}

test('listed tokens carry no hand-written prices or volumes', () => {
  for (const t of LISTED_TOKENS) {
    assert.equal(t.priceUSD, 0, t.symbol);
    assert.equal(t.change24h, 0, t.symbol);
    assert.equal(t.volume24hUSD, undefined, t.symbol);
  }
});

test('no token address is listed twice on a network', () => {
  const keys = LISTED_TOKENS.map((t) => `${t.chainId}:${t.address.toLowerCase()}`);
  assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), []);
});

test('market figures come from the feeds, and a copied symbol gets none of them', () =>
  withMarket(async () => {
    await livePriceService.fetchPrices(LISTED_TOKENS, true);
    const eth = listed('ETH');
    const [real, fake] = livePriceService.enrichTokensWithLivePrices([eth, copyOf(eth)]);
    assert.equal(real.priceUSD, 2000);
    assert.equal(real.change24h, 1.23);
    assert.equal(real.volume24hUSD, 5e9);
    assert.equal(fake.priceUSD, 0.01);
    assert.equal(fake.volume24hUSD, undefined);
    assert.equal(marketDataService.get(copyOf(eth)), undefined);
  }));

test('a dollar coin that loses its peg shows its real price', () =>
  withMarket(async () => {
    await livePriceService.fetchPrices(LISTED_TOKENS, true);
    assert.equal(livePriceService.getCachedPrice(listed('USDC'))?.priceUSD, 0.91);
  }));

test('amounts are exact and never rounded up', () => {
  assert.equal(parseUnits('1.2345679', 6), 1234567n);
  assert.equal(parseUnits('1e18', 18), null);
  assert.equal(parseUnits('-1', 18), null);
  assert.equal(formatUnits(1n, 18), '0.000000000000000001');
});

test('the least amount follows the slippage limit, and never drops below half', () => {
  assert.equal(minimumOut(1_000_000n, 0.5), 995_000n);
  assert.equal(minimumOut(1_000_000n, 99), 500_000n);
  assert.equal(minimumOut(1_000_000n, -5), 1_000_000n);
});

test('the bridge server passes on only the fields it knows', () => {
  const user = `0x${'11'.repeat(20)}`;
  const coin = `0x${'00'.repeat(20)}`;
  const good = {
    user, recipient: user, originChainId: 57073, destinationChainId: 8453,
    originCurrency: coin, destinationCurrency: coin, amount: '1000',
  };
  const body = buildQuoteBody({ ...good, appFees: [{ recipient: coin, fee: '9999' }], refundTo: coin, subsidizeFees: true }, '')!;
  assert.equal(body.refundTo, user);
  assert.equal('appFees' in body, false);
  assert.equal('subsidizeFees' in body, false);
  assert.equal(buildQuoteBody({ ...good, amount: '0' }), null);
  assert.equal(buildQuoteBody({ ...good, recipient: 'someone' }), null);
  assert.equal(buildQuoteBody({ ...good, slippageTolerance: '9000' }), null);
});

test('our fee is 0.1% between networks only, and a visitor cannot change it', () => {
  const user = `0x${'11'.repeat(20)}`;
  const wallet = `0x${'22'.repeat(20)}`;
  const coin = `0x${'00'.repeat(20)}`;
  const ask = (destinationChainId: number, feeWallet: string) =>
    buildQuoteBody({
      user, recipient: user, originChainId: 10, destinationChainId, originCurrency: coin,
      destinationCurrency: coin, amount: '1000', appFees: [{ recipient: user, fee: '9999' }],
    }, feeWallet)!;
  assert.deepEqual(ask(8453, wallet).appFees, [{ recipient: wallet, fee: '10' }]);
  assert.equal('appFees' in ask(10, wallet), false);
  for (const bad of ['', coin, '0x1234']) assert.equal(bridgeFee(10, 8453, bad), null);
});

test('pools are called ours only where we deployed them', () => {
  assert.equal(hasOwnPools(1), false);
  assert.equal(poolContractsName(1), 'Uniswap V3');
  assert.equal(poolContractsName(91342), 'Saydex Pools');
});

test('both hosts send the same security policy, and the page needs no inline script', () => {
  const headers = readFileSync('public/_headers', 'utf8');
  const policy = headers.match(/Content-Security-Policy: (default-src.*)/)![1].trim();
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const other = vercel.headers[0].headers.find((h: { key: string }) => h.key === 'Content-Security-Policy');
  assert.equal(other.value, policy);
  assert.match(policy, /script-src 'self' https:\/\/static\.cloudflareinsights\.com;/);
  assert.doesNotMatch(readFileSync('index.html', 'utf8'), /<script(?![^>]*\bsrc=)/);
});

test('BNB Chain asks the node with post-quantum key exchange first', () => {
  const [first] = bsc.rpcUrls!.default.http;
  assert.equal(first, 'https://bsc-rpc.publicnode.com');
  assert.equal(bsc.rpcUrl, first);
  assert.equal(bsc.rpcUrls!.public!.http[0], first);
});
