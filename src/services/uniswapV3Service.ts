import { getUniswapV3Deployment, UniswapV3Deployment } from '../config/uniswapV3Contracts';
import { UNISWAP_TOKENS } from '../data/uniswapTokens';
import { Token } from '../types';
import { rpcProviderWrapper } from '../utils/rpcProviderWrapper';
import {
  SendTransaction,
  ZERO_ADDRESS,
  addressAt,
  addressWord,
  bytesArray,
  bytesTail,
  displayUnits,
  ensureAllowance,
  feePaid,
  formatUnits,
  getBalance,
  getNativeBalance,
  isZeroAddress,
  multicall,
  parseUnits,
  receivedFromReceipt,
  sameAddress,
  simulate,
  unwrappedFromReceipt,
  waitForSuccess,
  word,
  wordAt,
} from '../utils/evm';

/**
 * Swaps through Uniswap V3's SwapRouter02.
 * Every price comes from Uniswap's own quoter contract. A pair without a pool gets no price at all.
 */

const FEE_TIERS = [100, 500, 3000, 10000];
/** SwapRouter02's marker for "keep it in the router", used just before unwrapping. */
const ROUTER_ITSELF = '0x0000000000000000000000000000000000000002';

export interface SwapRoute {
  /** The addresses passed through, in order. Two for a direct swap, three through a middle token. */
  path: string[];
  fees: number[];
  pools: string[];
}

export interface OnChainQuote {
  chainId: number;
  kind: 'swap' | 'wrap' | 'unwrap';
  tokenIn: Token;
  tokenOut: Token;
  amountIn: bigint;
  amountOut: bigint;
  route: SwapRoute;
  /** Percent lost to pool depth, on top of the pool fee. Null when it could not be read. */
  priceImpact: number | null;
  gasUnits: number;
}

export interface SwapOutcome {
  hash: string;
  /** Null while the transaction is still waiting on the network. */
  receipt: any | null;
  received: bigint | null;
  networkFee: bigint;
}

/** The price moved past what the person agreed to. Carries the new quote so they can decide again. */
export class PriceMovedError extends Error {
  constructor(public quote: OnChainQuote) {
    super('The price moved past your minimum while you were reviewing. Nothing was sent.');
  }
}

export interface ResolvedToken {
  /** The ERC-20 address pools use. For the network's coin this is its wrapped form. */
  address: string;
  decimals: number;
  isNative: boolean;
}

export function requireDeployment(chainId: number): UniswapV3Deployment {
  const deployment = getUniswapV3Deployment(chainId);
  if (!deployment) throw new Error('Swaps are not available on this network. Try the Bridge tab.');
  return deployment;
}

/** Decides by address alone whether a token is the network's coin. A symbol proves nothing. */
export function resolveToken(deployment: UniswapV3Deployment, token: Token): ResolvedToken {
  if (!isZeroAddress(token.address)) return { address: token.address, decimals: token.decimals, isNative: false };
  if (deployment.nativeErc20) {
    const listed = UNISWAP_TOKENS.find((t) => t.chainId === deployment.chainId && sameAddress(t.address, deployment.nativeErc20));
    return { address: deployment.nativeErc20, decimals: listed?.decimals ?? 18, isNative: false };
  }
  return { address: deployment.wethAddress, decimals: 18, isNative: true };
}

/** The lowest amount accepted for a quote. */
export const minimumOut = (amountOut: bigint, slippagePercent: number) => {
  const bps = BigInt(Math.round(Math.min(Math.max(slippagePercent, 0), 50) * 100));
  return (amountOut * (10_000n - bps)) / 10_000n;
};

/** Seconds since 1970 by the network's clock, because a computer's own clock can be wrong. */
export async function deadlineFromNow(chainId: number, minutes: number): Promise<bigint> {
  let now = Math.floor(Date.now() / 1000);
  try {
    const block = await rpcProviderWrapper.execute<any>(chainId, 'eth_getBlockByNumber', ['latest', false]);
    now = Number(BigInt(block.timestamp));
  } catch {
    // The local clock is a fair stand-in. The simulation still catches one that is far off.
  }
  return BigInt(now + Math.max(1, Math.round(minutes)) * 60);
}

class UniswapV3Service {
  private quoteCall(deployment: UniswapV3Deployment, from: string, to: string, fee: number, amount: bigint) {
    return { to: deployment.quoterV2, data: `0xc6a5026a${addressWord(from)}${addressWord(to)}${word(amount)}${word(fee)}${word(0)}` };
  }
  private poolCall(deployment: UniswapV3Deployment, a: string, b: string, fee: number) {
    return { to: deployment.factory, data: `0x1698ee82${addressWord(a)}${addressWord(b)}${word(fee)}` };
  }

  /** Best price for selling exactly `amountIn`. Null means no pool can fill it. Throws when the network cannot be read. */
  public async getQuote(chainId: number, tokenIn: Token, tokenOut: Token, amountText: string): Promise<OnChainQuote | null> {
    const deployment = requireDeployment(chainId);
    if (tokenIn.chainId !== chainId || tokenOut.chainId !== chainId) return null;
    const from = resolveToken(deployment, tokenIn);
    const to = resolveToken(deployment, tokenOut);
    const amountIn = parseUnits(amountText, from.decimals);
    if (!amountIn) return null;

    const base = { chainId, tokenIn, tokenOut, amountIn };
    if (sameAddress(from.address, to.address)) {
      if (from.isNative === to.isNative) return null;
      return {
        ...base,
        kind: from.isNative ? 'wrap' : 'unwrap',
        amountOut: amountIn,
        route: { path: [from.address, to.address], fees: [], pools: [] },
        priceImpact: 0,
        gasUnits: 55_000,
      };
    }

    // Middle tokens worth trying: the wrapped coin and the network's main dollar tokens.
    const middles = [
      deployment.wethAddress,
      deployment.defaultStablecoinAddress,
      ...UNISWAP_TOKENS.filter((t) => t.chainId === chainId && ['USDC', 'USDT', 'WETH'].includes(t.symbol) && !isZeroAddress(t.address)).map((t) => t.address),
    ]
      .filter((a, i, all) => all.findIndex((b) => sameAddress(a, b)) === i && !sameAddress(a, from.address) && !sameAddress(a, to.address))
      .slice(0, 4);

    type Leg = { fee: number; out: bigint; gas: bigint; pool: string };
    const bestLeg = (results: (string | null)[], start: number): Leg | null => {
      let best: Leg | null = null;
      FEE_TIERS.forEach((fee, i) => {
        const quoted = results[start + i * 2];
        const pool = results[start + i * 2 + 1];
        if (!quoted || !pool) return;
        const out = wordAt(quoted, 0);
        if (out > 0n && (!best || out > best.out)) best = { fee, out, gas: wordAt(quoted, 3), pool: addressAt(pool, 0) };
      });
      return best;
    };
    const legCalls = (a: string, b: string, amount: bigint) =>
      FEE_TIERS.flatMap((fee) => [this.quoteCall(deployment, a, b, fee, amount), this.poolCall(deployment, a, b, fee)]);

    const first = await multicall(chainId, [to.address, ...middles].flatMap((target) => legCalls(from.address, target, amountIn)));
    const direct = bestLeg(first, 0);
    const openings = middles
      .map((middle, i) => ({ middle, leg: bestLeg(first, (i + 1) * FEE_TIERS.length * 2) }))
      .filter((o): o is { middle: string; leg: Leg } => o.leg !== null);

    let amountOut = direct?.out ?? 0n;
    let gas = direct?.gas ?? 0n;
    let route: SwapRoute | null = direct && { path: [from.address, to.address], fees: [direct.fee], pools: [direct.pool] };
    if (openings.length) {
      const second = await multicall(chainId, openings.flatMap((o) => legCalls(o.middle, to.address, o.leg.out)));
      openings.forEach((o, i) => {
        const leg = bestLeg(second, i * FEE_TIERS.length * 2);
        if (!leg || leg.out <= amountOut) return;
        amountOut = leg.out;
        gas = o.leg.gas + leg.gas;
        route = { path: [from.address, o.middle, to.address], fees: [o.leg.fee, leg.fee], pools: [o.leg.pool, leg.pool] };
      });
    }
    if (!route || amountOut === 0n) return null;

    return {
      ...base,
      kind: 'swap',
      amountOut,
      route,
      priceImpact: await this.priceImpact(chainId, route, amountIn, amountOut),
      gasUnits: Number(gas) + 110_000,
    };
  }

  /** Compares the quote with the pools' current price, leaving the pool fee out. */
  private async priceImpact(chainId: number, route: SwapRoute, amountIn: bigint, amountOut: bigint): Promise<number | null> {
    try {
      const slots = await multicall(chainId, route.pools.map((pool) => ({ to: pool, data: '0x3850c7bd' })));
      let ideal = Number(amountIn);
      for (let i = 0; i < slots.length; i++) {
        if (!slots[i]) return null;
        const root = Number(wordAt(slots[i]!, 0)) / 2 ** 96;
        const price = root * root;
        const forward = route.path[i].toLowerCase() < route.path[i + 1].toLowerCase();
        ideal = ideal * (forward ? price : 1 / price) * (1 - route.fees[i] / 1_000_000);
      }
      return ideal > 0 ? Math.max(0, (1 - Number(amountOut) / ideal) * 100) : null;
    } catch {
      return null;
    }
  }

  /** The exact router call for a quote. It fails by itself below `minOut` or after `deadline`. */
  public buildSwap(quote: OnChainQuote, owner: string, minOut: bigint, deadline: bigint) {
    const deployment = requireDeployment(quote.chainId);
    const { amountIn, route } = quote;
    const value = (amount: bigint) => `0x${amount.toString(16)}`;
    if (quote.kind === 'wrap') return { to: deployment.wethAddress, data: '0xd0e30db0', value: value(amountIn) };
    if (quote.kind === 'unwrap') return { to: deployment.wethAddress, data: `0x2e1a7d4d${word(amountIn)}`, value: '0x0' };
    if (minOut <= 0n) throw new Error('This amount is too small to protect with a minimum. Try a larger amount.');

    const nativeIn = resolveToken(deployment, quote.tokenIn).isNative;
    const nativeOut = resolveToken(deployment, quote.tokenOut).isNative;
    const recipient = nativeOut ? ROUTER_ITSELF : owner;
    const calls: string[] = [];
    if (route.fees.length === 1) {
      calls.push(
        `0x04e45aaf${addressWord(route.path[0])}${addressWord(route.path[1])}${word(route.fees[0])}${addressWord(recipient)}${word(amountIn)}${word(minOut)}${word(0)}`
      );
    } else {
      const packed = route.path
        .map((address, i) => address.slice(2).toLowerCase() + (i < route.fees.length ? route.fees[i].toString(16).padStart(6, '0') : ''))
        .join('');
      calls.push(`0xb858183f${word(32)}${word(128)}${addressWord(recipient)}${word(amountIn)}${word(minOut)}${bytesTail(packed)}`);
    }
    if (nativeOut) calls.push(`0x49404b7c${word(minOut)}${addressWord(owner)}`);
    // A pool that runs dry leaves coins behind in the router, where anyone could take them.
    if (nativeIn) calls.push('0x12210e8a');
    return {
      to: deployment.swapRouter02,
      data: `0x5ae401dc${word(deadline)}${word(64)}${bytesArray(calls)}`,
      value: nativeIn ? value(amountIn) : '0x0',
    };
  }

  /**
   * Carries out a reviewed swap: checks the balance, approves only what is needed, asks for a fresh price,
   * tests the exact transaction, and only then opens the wallet.
   */
  public async execute(params: {
    quote: OnChainQuote;
    minOut: bigint;
    slippagePercent: number;
    deadlineMinutes: number;
    owner: string;
    send: SendTransaction;
    onStage?: (stage: 'checking' | 'approving' | 'confirming' | 'pending', hash?: string) => void;
  }): Promise<SwapOutcome> {
    const { quote, owner, send, onStage } = params;
    const { chainId } = quote;
    const deployment = requireDeployment(chainId);
    const from = resolveToken(deployment, quote.tokenIn);
    const to = resolveToken(deployment, quote.tokenOut);

    onStage?.('checking');
    const [balance, coins] = await Promise.all([
      getBalance(chainId, from.isNative ? ZERO_ADDRESS : from.address, owner),
      getNativeBalance(chainId, owner),
    ]);
    if (balance < quote.amountIn) {
      throw new Error(`You have ${displayUnits(balance, from.decimals)} ${quote.tokenIn.symbol}, which is less than this swap needs.`);
    }
    if (coins === 0n || (from.isNative && balance === quote.amountIn)) {
      throw new Error('Keep some of the network coin in your wallet to pay the network fee.');
    }

    let live = quote;
    let minOut = quote.amountOut;
    if (quote.kind === 'swap') {
      if (!from.isNative) {
        await ensureAllowance({
          chainId, owner, send,
          token: from.address,
          symbol: quote.tokenIn.symbol,
          spender: deployment.swapRouter02,
          amount: quote.amountIn,
          onPrompt: () => onStage?.('approving'),
        });
        onStage?.('checking');
      }
      const fresh = await this.getQuote(chainId, quote.tokenIn, quote.tokenOut, formatUnits(quote.amountIn, from.decimals));
      if (!fresh) throw new Error('There is no route for this pair right now. Nothing was swapped.');
      if (fresh.amountOut < params.minOut) throw new PriceMovedError(fresh);
      live = fresh;
      // Never below what was reviewed. Higher when the price improved.
      const freshMin = minimumOut(fresh.amountOut, params.slippagePercent);
      minOut = freshMin > params.minOut ? freshMin : params.minOut;
    }

    const tx = this.buildSwap(live, owner, minOut, await deadlineFromNow(chainId, params.deadlineMinutes));
    await simulate(chainId, { ...tx, from: owner });

    onStage?.('confirming');
    const { hash } = await send({
      ...tx,
      chainId,
      from: owner,
      title: `Swap ${displayUnits(quote.amountIn, from.decimals)} ${quote.tokenIn.symbol} for ${quote.tokenOut.symbol}`,
    });
    onStage?.('pending', hash);
    const receipt = await waitForSuccess(chainId, hash);
    if (!receipt) return { hash, receipt: null, received: null, networkFee: 0n };

    const received =
      quote.kind !== 'swap' ? quote.amountIn
      : to.isNative ? unwrappedFromReceipt(receipt, to.address, deployment.swapRouter02)
      : receivedFromReceipt(receipt, to.address, owner);
    return { hash, receipt, received: received > 0n ? received : null, networkFee: feePaid(receipt) };
  }
}

export const uniswapV3Service = new UniswapV3Service();
