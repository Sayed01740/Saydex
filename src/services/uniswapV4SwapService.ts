import { Token, V4Route } from '../types';
import { rpcProviderWrapper } from '../utils/rpcProviderWrapper';
import { PERMIT2_ADDRESS } from '../config/uniswapV3Contracts';
import {
  DYNAMIC_FEE,
  NATIVE_CURRENCY,
  UniswapV4Deployment,
  V4PoolSetting,
  getUniswapV4Deployment,
} from '../config/uniswapV4Contracts';

// Universal Router commands (universal-router/contracts/libraries/Commands.sol)
const CMD_PERMIT2_TRANSFER_FROM = '02';
const CMD_WRAP_ETH = '0b';
const CMD_UNWRAP_WETH = '0c';
const CMD_V4_SWAP = '10';

// v4 router actions (v4-periphery/src/libraries/Actions.sol)
const ACT_SWAP_EXACT_IN_SINGLE = '06';
const ACT_SETTLE = '0b';
const ACT_SETTLE_ALL = '0c';
const ACT_TAKE = '0e';
const ACT_TAKE_ALL = '0f';

// Placeholder addresses the router replaces (ActionConstants.sol)
const MSG_SENDER = '0x1';
const ADDRESS_THIS = '0x2';
const CONTRACT_BALANCE = 1n << 255n;

const MAX_UINT128 = (1n << 128n) - 1n;
const MAX_UINT160 = (1n << 160n) - 1n;
const MAX_UINT256 = (1n << 256n) - 1n;
const PERMIT2_APPROVAL_SECONDS = 30 * 86400;

/** Gas for the router, token transfers and settlement, on top of the pool swap itself. */
const ROUTER_GAS_OVERHEAD = 120000;

interface CallRequest {
  to: string;
  data: string;
  value: string;
}

export interface V4Quote {
  amountOut: number;
  amountOutRaw: bigint;
  gasEstimate: number;
  route: V4Route;
}

function word(value: string | number | bigint | boolean): string {
  const hex = typeof value === 'string' ? value.toLowerCase().replace(/^0x/, '') : BigInt(value).toString(16);
  return hex.padStart(64, '0');
}

/** ABI `bytes`: length, then the data padded to whole words. */
function bytes(hex: string): string {
  const clean = hex.replace(/^0x/, '');
  return word(clean.length / 2) + clean.padEnd(Math.ceil(clean.length / 64) * 64, '0');
}

/** ABI array of dynamic items: count, item offsets, then the items. */
function dynamicArray(items: string[]): string {
  let offset = items.length * 32;
  let offsets = '';
  for (const item of items) {
    offsets += word(offset);
    offset += item.length / 2;
  }
  return word(items.length) + offsets + items.join('');
}

function readWord(hex: string, index: number): bigint {
  const clean = hex.replace(/^0x/, '');
  return BigInt('0x' + (clean.slice(index * 64, index * 64 + 64) || '0'));
}

/** Decimal text to base units without going through floating point. */
export function parseUnits(amount: string, decimals: number): bigint {
  const match = /^(\d*)(?:\.(\d*))?$/.exec(amount.trim());
  if (!match || !(match[1] || match[2])) return 0n;
  const fraction = (match[2] || '').slice(0, decimals).padEnd(decimals, '0');
  return BigInt((match[1] || '0') + fraction);
}

function encodePoolKey(route: Pick<V4Route, 'currencyIn' | 'currencyOut' | 'pool'>): { key: string; zeroForOne: boolean } {
  const zeroForOne = BigInt(route.currencyIn) < BigInt(route.currencyOut);
  const [currency0, currency1] = zeroForOne
    ? [route.currencyIn, route.currencyOut]
    : [route.currencyOut, route.currencyIn];
  return {
    key: word(currency0) + word(currency1) + word(route.pool.fee) + word(route.pool.tickSpacing) + word(route.pool.hooks),
    zeroForOne,
  };
}

/** V4Quoter.quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) */
function encodeQuoteCall(currencyIn: string, currencyOut: string, pool: V4PoolSetting, amountIn: bigint): string {
  const { key, zeroForOne } = encodePoolKey({ currencyIn, currencyOut, pool });
  return '0xaa9d21cb' + word(32) + key + word(zeroForOne) + word(amountIn) + word(8 * 32) + bytes('');
}

/** Multicall3.aggregate3((address,bool,bytes)[]) with failures allowed */
function encodeAggregate3(target: string, calls: string[]): string {
  const items = calls.map((data) => word(target) + word(true) + word(3 * 32) + bytes(data));
  return '0x82ad56cb' + word(32) + dynamicArray(items);
}

function decodeAggregate3(resultHex: string): Array<string | null> {
  const clean = resultHex.replace(/^0x/, '');
  const base = Number(readWord(clean, 0)) * 2 + 64;
  const count = Number(readWord(clean, Number(readWord(clean, 0)) / 32));
  const results: Array<string | null> = [];
  for (let i = 0; i < count; i++) {
    const item = clean.slice(base + Number(readWord(clean.slice(base), i)) * 2);
    const success = readWord(item, 0) === 1n;
    const data = item.slice(Number(readWord(item, 1)) * 2);
    const length = Number(readWord(data, 0)) * 2;
    results.push(success ? data.slice(64, 64 + length) : null);
  }
  return results;
}

export function v4FeeLabel(fee: number): string {
  return fee === DYNAMIC_FEE ? 'Dynamic' : `${fee / 10000}%`;
}

class UniswapV4SwapService {
  public isSupported(chainId: number): boolean {
    return Boolean(getUniswapV4Deployment(chainId));
  }

  /** ETH to WETH or back is a 1:1 deposit or withdrawal, not a pool swap. */
  public isWrapPair(chainId: number, tokenIn: Token, tokenOut: Token): boolean {
    const deployment = getUniswapV4Deployment(chainId);
    if (!deployment) return false;
    return [tokenIn, tokenOut].every((token) => this.poolCurrencies(token, deployment).length === 2);
  }

  /** ETH and WETH are interchangeable here: the router wraps or unwraps when the pool needs it. */
  private poolCurrencies(token: Token, deployment: UniswapV4Deployment): string[] {
    const address = (token.address || NATIVE_CURRENCY).toLowerCase();
    if (address === NATIVE_CURRENCY || address === deployment.weth) return [NATIVE_CURRENCY, deployment.weth];
    return [address];
  }

  /**
   * Quote every known pool setting for the pair in one call and return the best,
   * or null when no pool can fill the trade. Network errors are thrown.
   */
  public async getBestQuote(chainId: number, tokenIn: Token, tokenOut: Token, amountIn: string): Promise<V4Quote | null> {
    const deployment = getUniswapV4Deployment(chainId);
    if (!deployment) return null;

    const amountInRaw = parseUnits(amountIn, tokenIn.decimals);
    if (amountInRaw <= 0n || amountInRaw > MAX_UINT128) return null;

    const currenciesIn = this.poolCurrencies(tokenIn, deployment);
    const currenciesOut = this.poolCurrencies(tokenOut, deployment);
    if (currenciesIn[0] === currenciesOut[0]) return null;

    const candidates = currenciesIn.flatMap((currencyIn) =>
      currenciesOut.flatMap((currencyOut) => deployment.poolSettings.map((pool) => ({ currencyIn, currencyOut, pool })))
    );

    const resultHex = await rpcProviderWrapper.call(chainId, {
      to: deployment.multicall3,
      data: encodeAggregate3(
        deployment.quoter,
        candidates.map((c) => encodeQuoteCall(c.currencyIn, c.currencyOut, c.pool, amountInRaw))
      ),
    });

    let best: V4Quote | null = null;
    decodeAggregate3(resultHex).forEach((result, i) => {
      if (!result) return;
      const amountOutRaw = readWord(result, 0);
      if (amountOutRaw <= (best?.amountOutRaw ?? 0n)) return;
      best = {
        amountOut: Number(amountOutRaw) / 10 ** tokenOut.decimals,
        amountOutRaw,
        gasEstimate: Number(readWord(result, 1)) + ROUTER_GAS_OVERHEAD,
        route: { ...candidates[i], amountInRaw, amountOutRaw },
      };
    });
    return best;
  }

  public minimumOut(amountOutRaw: bigint, slippagePercent: number): bigint {
    const keep = BigInt(Math.round((100 - slippagePercent) * 100));
    const minimum = (amountOutRaw * keep) / 10000n;
    if (keep <= 0n || minimum <= 0n) {
      throw new Error('This trade is too small, or the slippage setting too high, to protect a minimum output.');
    }
    return minimum;
  }

  /** Approvals the wallet still has to send before the router can spend tokenIn. */
  public async getApprovals(
    chainId: number,
    owner: string,
    tokenIn: Token,
    amountInRaw: bigint
  ): Promise<Array<CallRequest & { title: string }>> {
    const deployment = getUniswapV4Deployment(chainId)!;
    if (!tokenIn.address || tokenIn.address === NATIVE_CURRENCY) return [];

    const [erc20Hex, permit2Hex] = await Promise.all([
      // allowance(owner, Permit2)
      rpcProviderWrapper.call(chainId, { to: tokenIn.address, data: '0xdd62ed3e' + word(owner) + word(PERMIT2_ADDRESS) }),
      // Permit2.allowance(owner, token, router) returns (amount, expiration, nonce)
      rpcProviderWrapper.call(chainId, {
        to: PERMIT2_ADDRESS,
        data: '0x927da105' + word(owner) + word(tokenIn.address) + word(deployment.universalRouter),
      }),
    ]);

    const now = Math.floor(Date.now() / 1000);
    const approvals: Array<CallRequest & { title: string }> = [];
    if (readWord(erc20Hex, 0) < amountInRaw) {
      approvals.push({
        to: tokenIn.address,
        data: '0x095ea7b3' + word(PERMIT2_ADDRESS) + word(MAX_UINT256),
        value: '0x0',
        title: `Approve ${tokenIn.symbol} for Permit2`,
      });
    }
    // Leave ten minutes so the approval cannot run out while the swap is being signed
    if (readWord(permit2Hex, 0) < amountInRaw || Number(readWord(permit2Hex, 1)) < now + 600) {
      approvals.push({
        to: PERMIT2_ADDRESS,
        data:
          '0x87517c45' +
          word(tokenIn.address) +
          word(deployment.universalRouter) +
          word(MAX_UINT160) +
          word(now + PERMIT2_APPROVAL_SECONDS),
        value: '0x0',
        title: `Approve ${tokenIn.symbol} for Uniswap Router`,
      });
    }
    return approvals;
  }

  /** UniversalRouter.execute(bytes commands, bytes[] inputs, uint256 deadline) */
  public buildSwap(params: {
    chainId: number;
    tokenIn: Token;
    tokenOut: Token;
    route: V4Route;
    minAmountOut: bigint;
    deadlineMinutes: number;
  }): CallRequest {
    const deployment = getUniswapV4Deployment(params.chainId)!;
    const { route, minAmountOut } = params;
    const { currencyIn, currencyOut, amountInRaw } = route;

    const paysNative = !params.tokenIn.address || params.tokenIn.address === NATIVE_CURRENCY;
    const receivesNative = !params.tokenOut.address || params.tokenOut.address === NATIVE_CURRENCY;
    const poolTakesNative = currencyIn === NATIVE_CURRENCY;
    const poolGivesNative = currencyOut === NATIVE_CURRENCY;
    const convertsInput = paysNative !== poolTakesNative;
    const convertsOutput = receivesNative !== poolGivesNative;

    let commands = '';
    const inputs: string[] = [];
    const add = (command: string, input: string) => {
      commands += command;
      inputs.push(bytes(input));
    };

    if (convertsInput) {
      if (paysNative) {
        add(CMD_WRAP_ETH, word(ADDRESS_THIS) + word(amountInRaw));
      } else {
        add(CMD_PERMIT2_TRANSFER_FROM, word(deployment.weth) + word(ADDRESS_THIS) + word(amountInRaw));
        add(CMD_UNWRAP_WETH, word(ADDRESS_THIS) + word(amountInRaw));
      }
    }

    const { key, zeroForOne } = encodePoolKey(route);
    const swap =
      word(32) +
      key +
      word(zeroForOne) +
      word(amountInRaw) +
      word(minAmountOut) +
      word(0) + // minHopPriceX36: unused, the minimum output already bounds a single hop
      word(10 * 32) +
      bytes('');
    // After a conversion the router holds the input, so it pays the pool instead of the user
    const settle = convertsInput
      ? word(currencyIn) + word(amountInRaw) + word(false)
      : word(currencyIn) + word(amountInRaw);
    const take = convertsOutput
      ? word(currencyOut) + word(ADDRESS_THIS) + word(0)
      : word(currencyOut) + word(minAmountOut);
    const actions =
      ACT_SWAP_EXACT_IN_SINGLE + (convertsInput ? ACT_SETTLE : ACT_SETTLE_ALL) + (convertsOutput ? ACT_TAKE : ACT_TAKE_ALL);
    const actionBytes = bytes(actions);
    add(
      CMD_V4_SWAP,
      word(64) + word(64 + actionBytes.length / 2) + actionBytes + dynamicArray([bytes(swap), bytes(settle), bytes(take)])
    );

    if (convertsOutput) {
      if (receivesNative) {
        add(CMD_UNWRAP_WETH, word(MSG_SENDER) + word(minAmountOut));
      } else {
        add(CMD_WRAP_ETH, word(MSG_SENDER) + word(CONTRACT_BALANCE));
      }
    }

    const deadline = Math.floor(Date.now() / 1000) + params.deadlineMinutes * 60;
    const commandBytes = bytes(commands);
    return {
      to: deployment.universalRouter,
      data:
        '0x3593564c' +
        word(96) +
        word(96 + commandBytes.length / 2) +
        word(deadline) +
        commandBytes +
        dynamicArray(inputs),
      value: paysNative ? '0x' + amountInRaw.toString(16) : '0x0',
    };
  }
}

export const uniswapV4SwapService = new UniswapV4SwapService();
