import { PERMIT2_ADDRESS } from '../config/uniswapV3Contracts';
import { Token } from '../types';
import {
  MAX_UINT128,
  SendTransaction,
  ZERO_ADDRESS,
  addressWord,
  bytesArray,
  bytesTail,
  ensureAllowance,
  ethCall,
  isZeroAddress,
  multicall,
  parseUnits,
  sameAddress,
  waitForSuccess,
  word,
  wordAt,
} from '../utils/evm';
import { deadlineFromNow } from './uniswapV3Service';

/**
 * Single-pool swaps through Uniswap v4, sent to the Universal Router.
 * Every price comes from Uniswap's v4 quoter for the exact pool that is then traded.
 */

export interface UniswapV4Deployment {
  universalRouter: string;
  quoter: string;
}

/**
 * Source: https://github.com/Uniswap/contracts/tree/main/deployments (<chainId>.md)
 *
 * Every router here is v2.1.2. Routers from v2.1 on read `minHopPriceX36` in the swap parameters and
 * older ones do not, so an older router cannot be listed here without a second encoding.
 */
export const UNISWAP_V4_DEPLOYMENTS: Record<number, UniswapV4Deployment> = {
  // Ethereum
  1: { universalRouter: '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85', quoter: '0x99bd42B2B22e531f283b7F8a86dFf631EB16A9D1' },
  // OP Mainnet
  10: { universalRouter: '0xC09255D86DB563cBc11C2fCf4a0C512e160111B4', quoter: '0xd673F731EDFe5AaF1bDa7FD43D13Bbb5150B87Ca' },
  // Unichain
  130: { universalRouter: '0xD1b797D92d87B688193A2B976eFc8D577D204343', quoter: '0xF885781cB68A0BE66AA2AC7eDa5Fe72Bde7dA907' },
  // Polygon
  137: { universalRouter: '0xDc264714F68d84CF29BC605589405E78bDBE7C9f', quoter: '0x31AB0Dea31FC0ad5A54F03cD59C896eCD067447B' },
  // Unichain Sepolia
  1301: { universalRouter: '0xDf38F24fE153761634Be942F9d859f3DBA857E95', quoter: '0x572B9cDBcd8c2b8F3Fe849B9d250F35284455d7f' },
  // Base
  8453: { universalRouter: '0xd6145b2D3F379919E8CdEda7B97e37c4b2Ca9c40', quoter: '0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47' },
  // Arbitrum One
  42161: { universalRouter: '0x2d01411773c8C24805306E89A41F7855C3c4Fe65', quoter: '0x8928074CA1b241D8Ec02815881c1Af11E8bC5219' },
  // Sepolia
  11155111: { universalRouter: '0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3', quoter: '0x68aFa8b853cAa7a2D40B0F6AEE5C4DbC147C8244' },
};

/** Universal Router commands: universal-router/contracts/libraries/Commands.sol */
export enum Commands {
  V4_SWAP = 0x10,
}

/** v4 router actions: v4-periphery/src/libraries/Actions.sol */
export enum Actions {
  SWAP_EXACT_IN_SINGLE = 0x06,
  SETTLE_ALL = 0x0c,
  TAKE_ALL = 0x0f,
}

/** Hookless pool settings tried for each pair. */
const POOL_SETTINGS = [
  { fee: 100, tickSpacing: 1 },
  { fee: 500, tickSpacing: 10 },
  { fee: 3000, tickSpacing: 60 },
  { fee: 10000, tickSpacing: 200 },
];

/** Router, transfer and settlement gas on top of the pool swap itself. */
const ROUTER_GAS = 120_000;
/** A Permit2 approval must outlast the swap's own time limit by this much, or it is asked for again. */
const PERMIT2_SPARE_MINUTES = 10;
const PERMIT2_APPROVAL_MINUTES = 60;

export interface V4PoolKey {
  /** The lower address. The network's coin is the zero address, so it is always first. */
  currency0: string;
  currency1: string;
  fee: number;
  tickSpacing: number;
  hooks: string;
}

export interface V4Quote {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  amountIn: bigint;
  amountOut: bigint;
  poolKey: V4PoolKey;
  zeroForOne: boolean;
  gasUnits: number;
}

const encodePoolKey = (key: V4PoolKey) =>
  addressWord(key.currency0) + addressWord(key.currency1) + word(key.fee) + word(key.tickSpacing) + addressWord(key.hooks);

export class UniversalRouterV4Service {
  public isSupported(chainId: number): boolean {
    return Boolean(UNISWAP_V4_DEPLOYMENTS[chainId]);
  }

  private requireDeployment(chainId: number): UniswapV4Deployment {
    const deployment = UNISWAP_V4_DEPLOYMENTS[chainId];
    if (!deployment) throw new Error('Uniswap v4 swaps are not available on this network.');
    return deployment;
  }

  /**
   * Best price for selling exactly `amountText` in one v4 pool. Null means no known pool can fill it.
   * Tokens are told apart by address alone, so WETH only matches pools that hold WETH, not ETH.
   */
  public async getQuote(chainId: number, tokenIn: Token, tokenOut: Token, amountText: string): Promise<V4Quote | null> {
    const { quoter } = this.requireDeployment(chainId);
    if (tokenIn.chainId !== chainId || tokenOut.chainId !== chainId) return null;
    const from = isZeroAddress(tokenIn.address) ? ZERO_ADDRESS : tokenIn.address;
    const to = isZeroAddress(tokenOut.address) ? ZERO_ADDRESS : tokenOut.address;
    const amountIn = parseUnits(amountText, tokenIn.decimals);
    if (!amountIn || amountIn > MAX_UINT128 || sameAddress(from, to)) return null;

    const zeroForOne = BigInt(from) < BigInt(to);
    const [currency0, currency1] = zeroForOne ? [from, to] : [to, from];
    const keys: V4PoolKey[] = POOL_SETTINGS.map((setting) => ({ currency0, currency1, ...setting, hooks: ZERO_ADDRESS }));
    // quoteExactInputSingle(((address,address,uint24,int24,address) poolKey, bool, uint128, bytes))
    const results = await multicall(
      chainId,
      keys.map((key) => ({
        to: quoter,
        data: `0xaa9d21cb${word(32)}${encodePoolKey(key)}${word(zeroForOne ? 1 : 0)}${word(amountIn)}${word(8 * 32)}${bytesTail('')}`,
      }))
    );

    let best: V4Quote | null = null;
    results.forEach((result, i) => {
      if (!result) return;
      const amountOut = wordAt(result, 0);
      if (amountOut <= (best?.amountOut ?? 0n)) return;
      best = {
        chainId, tokenIn, tokenOut, amountIn, amountOut, zeroForOne,
        poolKey: keys[i],
        gasUnits: Number(wordAt(result, 1)) + ROUTER_GAS,
      };
    });
    return best;
  }

  /**
   * The router takes tokens through Permit2, which needs two separate permissions: the token must allow
   * Permit2, and Permit2 must allow the router for an amount and until a time. Either can be missing alone.
   */
  public async ensureApprovals(params: {
    quote: V4Quote;
    owner: string;
    deadlineMinutes: number;
    send: SendTransaction;
    onPrompt?: () => void;
  }): Promise<void> {
    const { quote, owner, deadlineMinutes, send, onPrompt } = params;
    const { chainId, tokenIn, amountIn } = quote;
    if (isZeroAddress(tokenIn.address)) return;
    const { universalRouter } = this.requireDeployment(chainId);

    await ensureAllowance({
      chainId, owner, send, onPrompt,
      token: tokenIn.address,
      symbol: tokenIn.symbol,
      spender: PERMIT2_ADDRESS,
      amount: amountIn,
    });

    // Permit2.allowance(owner, token, spender) returns (uint160 amount, uint48 expiration, uint48 nonce)
    const [granted, neededUntil] = await Promise.all([
      ethCall(chainId, {
        to: PERMIT2_ADDRESS,
        data: `0x927da105${addressWord(owner)}${addressWord(tokenIn.address)}${addressWord(universalRouter)}`,
      }),
      deadlineFromNow(chainId, deadlineMinutes + PERMIT2_SPARE_MINUTES),
    ]);
    if (wordAt(granted, 0) >= amountIn && wordAt(granted, 1) >= neededUntil) return;

    onPrompt?.();
    const expiration = neededUntil + BigInt(PERMIT2_APPROVAL_MINUTES * 60);
    const { hash } = await send({
      to: PERMIT2_ADDRESS,
      // approve(address token, address spender, uint160 amount, uint48 expiration)
      data: `0x87517c45${addressWord(tokenIn.address)}${addressWord(universalRouter)}${word(amountIn)}${word(expiration)}`,
      value: '0x0',
      chainId,
      from: owner,
      title: `Allow Uniswap to use ${tokenIn.symbol}`,
    });
    if (!(await waitForSuccess(chainId, hash, 120_000))) {
      throw new Error('Your approval is still waiting on the network. Try again once it has gone through.');
    }
  }

  /** The exact router call for a quote. It fails by itself below `minOut` or after `deadline`. */
  public buildSwap(quote: V4Quote, minOut: bigint, deadline: bigint) {
    const { universalRouter } = this.requireDeployment(quote.chainId);
    const { poolKey, zeroForOne, amountIn } = quote;
    if (minOut <= 0n) throw new Error('This amount is too small to protect with a minimum. Try a larger amount.');
    const [currencyIn, currencyOut] = zeroForOne
      ? [poolKey.currency0, poolKey.currency1]
      : [poolKey.currency1, poolKey.currency0];

    // ExactInputSingleParams. It holds `bytes`, so abi.encode puts an offset in front of the whole struct.
    const swap =
      word(32) +
      encodePoolKey(poolKey) +
      word(zeroForOne ? 1 : 0) +
      word(amountIn) +
      word(minOut) +
      word(0) + // minHopPriceX36: zero skips the check. minOut already bounds a single hop.
      word(10 * 32) + // offset of hookData
      bytesTail('');
    const settleAll = addressWord(currencyIn) + word(amountIn);
    const takeAll = addressWord(currencyOut) + word(minOut);

    const actions = bytesTail(
      [Actions.SWAP_EXACT_IN_SINGLE, Actions.SETTLE_ALL, Actions.TAKE_ALL].map((a) => a.toString(16).padStart(2, '0')).join('')
    );
    const input = word(64) + word(64 + actions.length / 2) + actions + bytesArray([swap, settleAll, takeAll]);
    const commands = bytesTail(Commands.V4_SWAP.toString(16));
    return {
      to: universalRouter,
      // execute(bytes commands, bytes[] inputs, uint256 deadline)
      data: `0x3593564c${word(96)}${word(96 + commands.length / 2)}${word(deadline)}${commands}${bytesArray([input])}`,
      value: isZeroAddress(currencyIn) ? `0x${amountIn.toString(16)}` : '0x0',
    };
  }
}

export const universalRouterV4Service = new UniversalRouterV4Service();
