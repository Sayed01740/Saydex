import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { hasOwnPools, poolContractsName } from '../src/config/brand';
import { bsc } from '../src/config/chains';
import { BRIDGE_FEE_WALLET, bridgeFee } from '../src/config/fees';
import { LISTED_TOKENS } from '../src/data/tokens';
import { livePriceService } from '../src/services/livePriceService';
import { marketDataService } from '../src/services/marketDataService';
import { minimumOut } from '../src/services/uniswapV3Service';
import type { Token } from '../src/types';
import { parseUnits, formatUnits } from '../src/utils/evm';
import { handlePointsTop, handlePointsTrade, handlePointsWallet, saveRows, scoreTrade, type RelayRequest } from '../worker/points';
import { handleReferralCheck, handleReferralCode } from '../worker/referrals';
import { createdPool, handlePools } from '../worker/pools';
import { POOL_TAG } from '../src/config/pools';
import { getUniswapV3Deployment } from '../src/config/uniswapV3Contracts';
import { mayShowToken } from '../src/services/publicPools';
import { buildQuoteBody, handleRelayQuote } from '../worker/relay';
import type { ApiEnv } from '../worker/shared';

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

/** A finished Relay trade, in the shape of the example in Relay's guide to GET /requests/v3. */
function relayTrade(change: Partial<RelayRequest> = {}, sold = '76.19', received = '76.00', to = 8453): RelayRequest {
  const side = (chainId: number, amountUsd: string) => ({ currency: { chainId }, amountUsd });
  return {
    id: `0x${'a1'.repeat(32)}`,
    status: 'success',
    user: `0x${'Bb'.repeat(20)}`,
    requestType: to === 10 ? 'Same-chain Swap' : 'Bridge',
    createdAt: '2027-01-02T10:00:00.000Z',
    data: {
      referrer: 'saydex.site',
      route: { actual: { origin: { inputCurrency: side(10, sold) }, destination: { outputCurrency: side(to, received) } } },
    },
    ...change,
  };
}

test('points follow the dollars Relay reports, and only for our finished trades', () => {
  const earned = (t: RelayRequest) => scoreTrade(t)?.map((r) => [r.reason, r.points]);
  assert.deepEqual(earned(relayTrade()), [['bridge', 760], ['first-bridge', 100]]);
  assert.deepEqual(earned(relayTrade({}, '9.99', '9.98')), [['bridge', 99]]);
  assert.deepEqual(earned(relayTrade({}, '50', '49.9', 10)), [['swap', 99]]);
  // An inflated price on either side earns nothing extra.
  assert.deepEqual(earned(relayTrade({}, '5', '900000')), [['bridge', 50]]);
  assert.deepEqual(earned(relayTrade({}, '900000', '5')), [['bridge', 50]]);

  assert.deepEqual(earned(relayTrade({ requestType: 'Wrap' }, '50', '50', 10)), []);
  assert.deepEqual(earned(relayTrade({ status: 'refund' })), []);
  assert.equal(scoreTrade(relayTrade({ status: 'pending' })), null);
  const { route } = relayTrade().data!;
  assert.deepEqual(earned(relayTrade({ data: { route } })), []);
  assert.deepEqual(earned(relayTrade({ data: { route, referrer: 'another.site' } })), []);
});

/** An empty points database: just enough of Cloudflare's D1 to run the real SQL. */
function pointsDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of ['0001_points.sql', '0002_referrals.sql', '0003_pools.sql']) sqlite.exec(readFileSync(`worker/migrations/${file}`, 'utf8'));
  const prepare = (sql: string, values: any[] = []): any => ({
    bind: (...v: unknown[]) => prepare(sql, v),
    run: () => sqlite.prepare(sql).run(...values),
    all: async () => ({ results: sqlite.prepare(sql).all(...values).map((r) => ({ ...r })) }),
  });
  const env: ApiEnv = { RELAY_API_KEY: 'test', DB: { prepare, batch: async (all: any[]) => all.map((s) => s.run()) } };
  return { sqlite, env };
}

test('a trade is counted once, and the first-bridge bonus once per wallet', async () => {
  const { sqlite, env } = pointsDatabase();

  const trades = [relayTrade(), relayTrade({ id: `0x${'a2'.repeat(32)}` }), relayTrade({ id: `0x${'a3'.repeat(32)}`, status: 'pending' })];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const id = new URL(url).searchParams.get('id');
    return Response.json({ requests: trades.filter((t) => t.id === id) });
  }) as typeof fetch;
  const send = async (requestId: unknown, origin = 'https://www.saydex.site') => {
    const body = JSON.stringify({ requestId, usd: 1e9, wallet: 'someone else' });
    const res = await handlePointsTrade(new Request('https://www.saydex.site/api/points/trade', { method: 'POST', headers: { Origin: origin }, body }), env);
    return [res.status, (await res.json()).state];
  };
  try {
    assert.deepEqual(await send(trades[0].id), [200, 'counted']);
    assert.deepEqual(await send(trades[0].id), [200, 'counted']);
    assert.deepEqual(await send(trades[1].id), [200, 'counted']);
    assert.deepEqual(await send(trades[2].id), [202, 'pending']);
    assert.deepEqual(await send(`0x${'ff'.repeat(32)}`), [202, 'pending']);
    assert.deepEqual(await send("' OR 1=1"), [400, 'refused']);
    assert.deepEqual(await send(trades[0].id, 'https://evil.example'), [403, 'refused']);
  } finally {
    globalThis.fetch = real;
  }
  const rows = sqlite.prepare('SELECT wallet, COUNT(*) AS n, SUM(points) AS points FROM points GROUP BY wallet').all();
  assert.deepEqual(rows.map((r) => ({ ...r })), [{ wallet: `0x${'bb'.repeat(20)}`, n: 3, points: 760 * 2 + 100 }]);
});

test('the points page gets totals, ranks and history, and only shortened addresses', async () => {
  const { env } = pointsDatabase();
  const wallet = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
  // Wallet n has n points, except that 119 ties with 120. Wallet 500 traded too little for a point.
  const rows = Array.from({ length: 120 }, (_, i) => ({ id: `t${i + 1}`, wallet: wallet(i + 1), reason: 'swap' as const, usd: 1, points: i + 1, at: i }));
  rows[118].points = 120;
  rows.push({ id: 'dust', wallet: wallet(500), reason: 'swap', usd: 0.1, points: 0, at: 1 });
  for (let i = 0; i < 60; i++) rows.push({ id: `more${i}`, wallet: wallet(1), reason: 'swap', usd: 0.5, points: 1, at: 1000 + i });
  await saveRows(env.DB!, rows);

  const site = 'https://www.saydex.site';
  const { top } = await (await handlePointsTop(new Request(`${site}/api/points/top`), env)).json();
  assert.equal(top.length, 100);
  assert.deepEqual(top.slice(0, 3), [
    { rank: 1, wallet: '0x0000…0077', points: 120 },
    { rank: 1, wallet: '0x0000…0078', points: 120 },
    { rank: 3, wallet: '0x0000…0076', points: 118 },
  ]);

  const ask = async (w: unknown, origin = site) => {
    const res = await handlePointsWallet(new Request(`${site}/api/points/wallet`, { method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ wallet: w }) }), env);
    return { status: res.status, body: await res.json() };
  };
  const first = (await ask(wallet(1))).body;
  assert.deepEqual([first.points, first.entries, first.history.length, first.history[0].id], [61, 61, 50, 'more59']);
  assert.equal(first.rank, top.find((t: { points: number }) => t.points === 61).rank);
  assert.equal((await ask(wallet(119).toUpperCase().replace('0X', '0x'))).body.rank, 1);
  assert.deepEqual((await ask(wallet(999))).body, { wallet: '0x0000…03e7', points: 0, rank: null, entries: 0, history: [], invite: { code: null, trades: 0, points: 0 } });
  assert.equal((await ask(wallet(500))).body.rank, null);
  assert.equal((await ask('0x1')).status, 400);
  assert.equal((await ask(wallet(1), 'https://evil.example')).status, 403);
});

test('an invite link splits our fee and earns a bonus, without costing the friend anything', async () => {
  const { sqlite, env } = pointsDatabase();
  const site = 'https://www.saydex.site';
  const friend = relayTrade().user;
  const inviter = `0x${'Cc'.repeat(20)}`;
  const post = (path: string, body: object, origin = site) =>
    new Request(site + path, { method: 'POST', headers: { Origin: origin }, body: JSON.stringify(body) });

  const makeCode = async (wallet: string) => (await (await handleReferralCode(post('/api/referral/code', { wallet }), env)).json()).code;
  const code = await makeCode(inviter);
  assert.match(code, /^[a-z2-9]{8}$/);
  assert.equal(await makeCode(inviter.toLowerCase()), code);
  assert.equal((await handleReferralCode(post('/api/referral/code', { wallet: 'x' }), env)).status, 400);
  assert.equal((await handleReferralCode(post('/api/referral/code', { wallet: inviter }, 'https://evil.example'), env)).status, 403);
  const check = async (c: unknown) => (await handleReferralCheck(post('/api/referral/check', { code: c }), env)).status;
  assert.deepEqual([await check(code), await check('aaaaaaaa'), await check("' OR 1=1")], [200, 404, 404]);

  const coin = `0x${'00'.repeat(20)}`;
  const sent: any[] = [];
  let refuseSplit = false;
  const trade = relayTrade();
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (String(url).includes('/requests/')) return Response.json({ requests: [trade] });
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ steps: [] }, { status: refuseSplit && sent.at(-1).appFees?.length === 2 ? 400 : 200 });
  }) as typeof fetch;
  const quote = async (ref: unknown, change: object = {}, to = 8453, using: ApiEnv = env) => {
    sent.length = 0;
    const res = await handleRelayQuote(post('/api/relay/quote', {
      user: friend, recipient: friend, originChainId: 10, destinationChainId: to, originCurrency: coin, destinationCurrency: coin, amount: '1000', ref, ...change,
    }), using);
    const last = sent.at(-1);
    return [res.status, last.referrer, (last.appFees || []).map((f: any) => [f.recipient.toLowerCase(), f.fee])];
  };
  const ours = BRIDGE_FEE_WALLET.toLowerCase();
  const whole = [200, 'saydex.site', [[ours, '10']]];
  try {
    assert.deepEqual(await quote(code), [200, `saydex.site|${code}`, [[ours, '8'], [inviter.toLowerCase(), '2']]]);
    // A swap inside one network has no fee to share, but still names the link.
    assert.deepEqual(await quote(code, {}, 10), [200, `saydex.site|${code}`, []]);
    for (const bad of [undefined, 'aaaaaaaa', { code }, `${code}|x`]) assert.deepEqual(await quote(bad), whole);
    // Nobody invites themselves, and a visitor cannot name the wallet that gets the fee.
    assert.deepEqual(await quote(code, { user: inviter }), whole);
    assert.deepEqual(await quote(code, { recipient: inviter }), whole);
    assert.deepEqual(await quote(undefined, { referrer: 'x', referral: { code, wallet: friend } }), whole);
    // A broken database or a wallet Relay refuses does not stop the trade.
    const broken = { ...env, DB: { ...env.DB!, prepare: () => { throw new Error('down'); } } } as ApiEnv;
    refuseSplit = true;
    assert.deepEqual(await quote(code), whole);
    assert.equal(sent.length, 2);
    refuseSplit = false;
    const log = console.error;
    console.error = () => {};
    assert.deepEqual(await quote(code, {}, 8453, broken), whole);
    console.error = log;

    trade.data!.referrer = `saydex.site|${code}`;
    for (let i = 0; i < 2; i++) assert.equal((await handlePointsTrade(post('/api/points/trade', { requestId: trade.id }), env)).status, 200);
  } finally {
    globalThis.fetch = real;
  }
  const rows = sqlite.prepare('SELECT wallet, reason, points FROM points ORDER BY points DESC').all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [
    { wallet: friend.toLowerCase(), reason: 'bridge', points: 760 },
    { wallet: friend.toLowerCase(), reason: 'first-bridge', points: 100 },
    { wallet: inviter.toLowerCase(), reason: 'referral', points: 76 },
  ]);
  const mine = await (await handlePointsWallet(post('/api/points/wallet', { wallet: inviter }), env)).json();
  assert.deepEqual(mine.invite, { code, trades: 1, points: 76 });
  // The friend's trade is not named.
  assert.deepEqual(mine.history.map((h: any) => [h.id, h.usd]), [['referral-0', 0]]);
  assert.deepEqual(scoreTrade(trade, friend.toLowerCase())!.map((r) => r.reason), ['bridge', 'first-bridge']);
});

test('the change to the points table keeps the points already earned', () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('worker/migrations/0001_points.sql', 'utf8'));
  sqlite.exec("INSERT INTO points VALUES ('0x1', '0xa', 'bridge', 5.5, 55, 7)");
  sqlite.exec(readFileSync('worker/migrations/0002_referrals.sql', 'utf8'));
  assert.deepEqual({ ...sqlite.prepare('SELECT * FROM points').get() }, { id: '0x1', wallet: '0xa', reason: 'bridge', usd: 5.5, points: 55, at: 7 });
});

test('the public list takes only official pools that were made here', async () => {
  const { sqlite, env } = pointsDatabase();
  const site = 'https://www.saydex.site';
  const factory = getUniswapV3Deployment(8453)!.factory;
  const pool = `0x${'ab'.repeat(20)}`;
  const hash = (n: string) => `0x${n.repeat(32)}`;
  const made = (at = factory, address = pool) => ({
    status: '0x1',
    logs: [{ address: at, topics: ['0x783cca1c0412dd0d695e784568c96da2e9c22ff989357a2e8b1d9b2b4e6b7118', '0x1', '0x2', '0x3'], data: `0x${'0'.repeat(63)}a${address.slice(2).padStart(64, '0')}` }],
  });
  const tagged = `0xac9650d8${POOL_TAG}`;
  assert.equal(createdPool(made(), tagged, factory), pool);
  assert.equal(createdPool(made(), '0xac9650d8', factory), null);
  assert.equal(createdPool(made(pool), tagged, factory), null);
  assert.equal(createdPool({ ...made(), status: '0x0' }, tagged, factory), null);

  const transactions: Record<string, { receipt: unknown; input: string }> = {
    [hash('a1')]: { receipt: made(), input: tagged },
    [hash('a2')]: { receipt: made(), input: '0x' },
    [hash('a3')]: { receipt: made(factory, `0x${'cd'.repeat(20)}`), input: tagged },
  };
  let down = false;
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    if (down) throw new Error('down');
    const { method, params } = JSON.parse(String(init.body));
    const tx = transactions[params[0]];
    return Response.json({ result: !tx ? null : method === 'eth_getTransactionReceipt' ? tx.receipt : { input: tx.input } });
  }) as typeof fetch;
  const add = async (body: object, origin = site) =>
    (await handlePools(new Request(`${site}/api/pools`, { method: 'POST', headers: { Origin: origin }, body: JSON.stringify(body) }), env)).status;
  const list = async (chain: string) => (await (await handlePools(new Request(`${site}/api/pools?chain=${chain}`), env)).json()).pools;
  const log = console.error;
  try {
    assert.equal(await add({ chainId: 8453, hash: hash('a1') }), 200);
    assert.equal(await add({ chainId: 8453, hash: hash('a1') }), 200);
    assert.equal(await add({ chainId: 8453, hash: hash('a2') }), 200);
    assert.equal(await add({ chainId: 8453, hash: hash('ff') }), 202);
    assert.equal(await add({ chainId: 999999, hash: hash('a1') }), 400);
    assert.equal(await add({ chainId: 8453, hash: 'x' }), 400);
    assert.equal(await add({ chainId: 8453, hash: hash('a3') }, 'https://evil.example'), 403);
    assert.deepEqual(await list('8453'), [pool]);
    assert.deepEqual(await list('1'), []);
    console.error = () => {};
    down = true;
    assert.equal(await add({ chainId: 8453, hash: hash('a3') }), 502);
    down = false;
    // A pool that was taken off stays off when it is sent again.
    sqlite.exec('UPDATE pools SET hidden = 1');
    assert.equal(await add({ chainId: 8453, hash: hash('a1') }), 200);
    assert.deepEqual(await list('8453'), []);
  } finally {
    console.error = log;
    globalThis.fetch = real;
  }
});

test('a token that pretends to be another is not shown unasked', () => {
  const token = (symbol: string, isVerified = false) => ({ symbol, name: symbol, address: `0x${'12'.repeat(20)}`, chainId: 8453, decimals: 18, icon: '', priceUSD: 0, change24h: 0, isVerified });
  assert.equal(mayShowToken(token('USDC', true)), true);
  assert.equal(mayShowToken(token('MYCOIN7')), true);
  for (const bad of ['USDC', 'usdc', '$USDC', 'ETH', 'US\u0501C', 'claim.xyz', 'visit site', 'A'.repeat(13), '']) assert.equal(mayShowToken(token(bad)), false, bad);
});
