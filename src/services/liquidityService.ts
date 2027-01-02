import { LISTED_TOKENS } from '../data/tokens';
import { POOL_TAG } from '../config/pools';
import { Token } from '../types';
import {
  MAX_UINT128,
  SendTransaction,
  ZERO_ADDRESS,
  addressAt,
  addressWord,
  bytesArray,
  ensureAllowance,
  ethCall,
  getBalance,
  isZeroAddress,
  multicall,
  readTokenMetadata,
  sameAddress,
  signedAt,
  simulate,
  waitForSuccess,
  word,
  wordAt,
} from '../utils/evm';
import { amountsForLiquidity, liquidityForAmounts, minimumAmounts, sqrtRatioAtTick } from '../utils/v3Math';
import { deadlineFromNow, requireDeployment, resolveToken } from './uniswapV3Service';

/** Reads and changes liquidity through Uniswap V3's own position manager. Nothing here is estimated or stored locally. */

export interface PoolState {
  /** Null when no pool exists for the pair and fee yet. */
  address: string | null;
  sqrtPrice: bigint;
  tick: number;
}

export interface OnChainPosition {
  id: string;
  chainId: number;
  token0: Token;
  token1: Token;
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  pool: PoolState;
  amount0: bigint;
  amount1: bigint;
  fees0: bigint;
  fees1: bigint;
}

type Stage = (stage: 'checking' | 'approving' | 'confirming' | 'pending') => void;
const metadata = new Map<string, Token>();

/** A token by its address: the built-in list first, then whatever its contract says. */
export async function tokenByAddress(chainId: number, address: string): Promise<Token | null> {
  const listed = LISTED_TOKENS.find((t) => t.chainId === chainId && !isZeroAddress(t.address) && sameAddress(t.address, address));
  if (listed) return listed;
  const key = `${chainId}:${address.toLowerCase()}`;
  const known = metadata.get(key);
  if (known) return known;
  const found = await readTokenMetadata(chainId, address);
  if (!found) return null;
  const token: Token = { address, chainId, ...found, icon: '', priceUSD: 0, change24h: 0, isVerified: false };
  metadata.set(key, token);
  return token;
}

const managerCall = (calls: string[]) => `0xac9650d8${word(32)}${bytesArray(calls)}`;

/** The most position NFTs of one wallet that are looked through. */
const MAX_SCANNED = 500;

class LiquidityService {
  public async readPool(chainId: number, tokenA: string, tokenB: string, fee: number): Promise<PoolState> {
    const { factory } = requireDeployment(chainId);
    const found = addressAt(await ethCall(chainId, { to: factory, data: `0x1698ee82${addressWord(tokenA)}${addressWord(tokenB)}${word(fee)}` }), 0);
    const none = { address: null, sqrtPrice: 0n, tick: 0 };
    if (isZeroAddress(found)) return none;
    const slot = await ethCall(chainId, { to: found, data: '0x3850c7bd' });
    const sqrtPrice = wordAt(slot, 0);
    return sqrtPrice ? { address: found, sqrtPrice, tick: Number(signedAt(slot, 1, 24)) } : none;
  }

  /** Opens a position. When the pool does not exist yet, the same transaction creates it at `sqrtPrice`. */
  public async openPosition(params: {
    chainId: number;
    owner: string;
    tokenA: Token;
    tokenB: Token;
    fee: number;
    /** The price the person reviewed. For a new pool, its starting price. */
    sqrtPrice: bigint;
    createPool: boolean;
    tickLower: number;
    tickUpper: number;
    /** In the order of tokenA and tokenB. */
    amountA: bigint;
    amountB: bigint;
    slippagePercent: number;
    deadlineMinutes: number;
    send: SendTransaction;
    onStage?: Stage;
  }): Promise<{ hash: string; receipt: any | null; tokenId: string | null }> {
    const { chainId, owner, fee, sqrtPrice, tickLower, tickUpper, send, onStage } = params;
    const deployment = requireDeployment(chainId);
    const manager = deployment.nonfungiblePositionManager;
    onStage?.('checking');

    const sides = [
      { token: params.tokenA, ...resolveToken(deployment, params.tokenA), amount: params.amountA },
      { token: params.tokenB, ...resolveToken(deployment, params.tokenB), amount: params.amountB },
    ].sort((a, b) => (a.address.toLowerCase() < b.address.toLowerCase() ? -1 : 1));
    if (sameAddress(sides[0].address, sides[1].address)) throw new Error('Choose two different tokens.');

    for (const side of sides) {
      if (side.amount === 0n) continue;
      const balance = await getBalance(chainId, side.isNative ? ZERO_ADDRESS : side.address, owner);
      if (balance < side.amount) throw new Error(`You do not have enough ${side.token.symbol} for this deposit.`);
    }

    const lower = sqrtRatioAtTick(tickLower);
    const upper = sqrtRatioAtTick(tickUpper);
    const liquidity = liquidityForAmounts(sqrtPrice, lower, upper, sides[0].amount, sides[1].amount);
    if (liquidity <= 0n) throw new Error('This amount is too small for the chosen price range.');
    const least = minimumAmounts(sqrtPrice, lower, upper, liquidity, params.slippagePercent);

    for (const side of sides) {
      if (side.isNative || side.amount === 0n) continue;
      await ensureAllowance({
        chainId, owner, send,
        token: side.address,
        symbol: side.token.symbol,
        spender: manager,
        amount: side.amount,
        onPrompt: () => onStage?.('approving'),
      });
    }

    onStage?.('checking');
    const deadline = await deadlineFromNow(chainId, params.deadlineMinutes);
    const pair = addressWord(sides[0].address) + addressWord(sides[1].address) + word(fee);
    const calls = [
      `0x88316456${pair}${word(tickLower)}${word(tickUpper)}${word(sides[0].amount)}${word(sides[1].amount)}` +
        `${word(least.amount0)}${word(least.amount1)}${addressWord(owner)}${word(deadline)}`,
    ];
    if (params.createPool) calls.unshift(`0x13ead562${pair}${word(sqrtPrice)}`);
    const native = sides.find((s) => s.isNative);
    if (native) calls.push('0x12210e8a');
    const data = managerCall(calls) + (params.createPool ? POOL_TAG : '');
    const tx = { to: manager, data, value: `0x${(native?.amount ?? 0n).toString(16)}` };
    await simulate(chainId, { ...tx, from: owner });

    onStage?.('confirming');
    const title = `${params.createPool ? 'Create pool' : 'Add liquidity'}: ${params.tokenA.symbol} / ${params.tokenB.symbol}`;
    const { hash } = await send({ ...tx, chainId, from: owner, title });
    onStage?.('pending');
    const receipt = await waitForSuccess(chainId, hash, 120_000);
    // The manager mints an NFT for each position: Transfer(0x0, owner, tokenId).
    const minted = receipt?.logs?.find((l: any) => sameAddress(l.address, manager) && l.topics?.length === 4 && BigInt(l.topics[1]) === 0n);
    return { hash, receipt, tokenId: minted ? BigInt(minted.topics[3]).toString() : null };
  }

  /** Every position the wallet holds on a network, newest first. Positions that are fully emptied are left out. */
  public async loadPositions(chainId: number, owner: string, limit = 40): Promise<{ positions: OnChainPosition[]; total: number; incomplete: boolean }> {
    const { nonfungiblePositionManager: manager } = requireDeployment(chainId);
    const total = Number(wordAt(await ethCall(chainId, { to: manager, data: `0x70a08231${addressWord(owner)}` }), 0));
    if (!total) return { positions: [], total: 0, incomplete: false };

    // Closed positions stay in the wallet as empty NFTs, so many are looked through to find the open ones.
    const scanned = Math.min(total, MAX_SCANNED);
    const batches = Array.from({ length: Math.ceil(scanned / 100) }, (_, b) =>
      Array.from({ length: Math.min(100, scanned - b * 100) }, (_, i) => total - 1 - b * 100 - i)
    );
    const read = (
      await Promise.all(
        batches.map(async (indexes) => {
          const ids = (await multicall(chainId, indexes.map((i) => ({ to: manager, data: `0x2f745c59${addressWord(owner)}${word(i)}` }))))
            .filter((r): r is string => r !== null)
            .map((r) => wordAt(r, 0));
          const details = await multicall(chainId, ids.map((id) => ({ to: manager, data: `0x99fbab88${word(id)}` })));
          return ids.map((id, i) => ({ id, raw: details[i] }));
        })
      )
    ).flat();
    const readable = read.filter((p): p is { id: bigint; raw: string } => p.raw !== null);
    const open = readable.filter(({ raw }) => [7, 10, 11].some((i) => wordAt(raw, i) !== 0n));

    const positions = (await Promise.all(
      open.slice(0, limit).map(async ({ id, raw }): Promise<OnChainPosition | null> => {
        const liquidity = wordAt(raw, 7);
        const [address0, address1, fee] = [addressAt(raw, 2), addressAt(raw, 3), Number(wordAt(raw, 4))];
        const [tickLower, tickUpper] = [Number(signedAt(raw, 5, 24)), Number(signedAt(raw, 6, 24))];
        const [token0, token1, pool, owed] = await Promise.all([
          tokenByAddress(chainId, address0),
          tokenByAddress(chainId, address1),
          this.readPool(chainId, address0, address1, fee),
          // Asking the contract to collect, without sending it, gives the exact fees up to this block.
          ethCall(chainId, { from: owner, to: manager, data: this.collectCall(id, owner) }),
        ]);
        if (!token0 || !token1 || !pool.address) return null;
        const held = amountsForLiquidity(pool.sqrtPrice, sqrtRatioAtTick(tickLower), sqrtRatioAtTick(tickUpper), liquidity);
        return { id: id.toString(), chainId, token0, token1, fee, tickLower, tickUpper, liquidity, pool, ...held, fees0: wordAt(owed, 0), fees1: wordAt(owed, 1) };
      })
    )).filter((p): p is OnChainPosition => p !== null);
    return { positions, total, incomplete: readable.length < total || positions.length < open.length };
  }

  private collectCall(id: bigint | string, recipient: string) {
    return `0xfc6f7865${word(BigInt(id))}${addressWord(recipient)}${word(MAX_UINT128)}${word(MAX_UINT128)}`;
  }

  /** Takes out `percent` of a position together with its fees. 0 percent collects the fees alone. */
  public async withdraw(params: {
    position: OnChainPosition;
    percent: number;
    owner: string;
    slippagePercent: number;
    deadlineMinutes: number;
    send: SendTransaction;
    onStage?: Stage;
  }): Promise<{ hash: string; receipt: any | null }> {
    const { position, owner, send, onStage } = params;
    const { chainId, id } = position;
    const deployment = requireDeployment(chainId);
    const manager = deployment.nonfungiblePositionManager;
    onStage?.('checking');

    const percent = BigInt(Math.min(100, Math.max(0, Math.round(params.percent))));
    const calls: string[] = [];
    if (percent > 0n) {
      const raw = await ethCall(chainId, { to: manager, data: `0x99fbab88${word(BigInt(id))}` });
      const liquidity = (wordAt(raw, 7) * percent) / 100n;
      if (liquidity > 0n) {
        const pool = await this.readPool(chainId, position.token0.address, position.token1.address, position.fee);
        const least = minimumAmounts(pool.sqrtPrice, sqrtRatioAtTick(position.tickLower), sqrtRatioAtTick(position.tickUpper), liquidity, params.slippagePercent);
        const deadline = await deadlineFromNow(chainId, params.deadlineMinutes);
        calls.push(`0x0c49ccbe${word(BigInt(id))}${word(liquidity)}${word(least.amount0)}${word(least.amount1)}${word(deadline)}`);
      }
    }

    // Wrapped coins go back to the wallet as the network's own coin.
    const wrapped = deployment.nativeErc20
      ? undefined
      : [position.token0, position.token1].find((t) => sameAddress(t.address, deployment.wethAddress));
    if (wrapped) {
      const other = wrapped === position.token0 ? position.token1 : position.token0;
      calls.push(this.collectCall(id, ZERO_ADDRESS), `0x49404b7c${word(0)}${addressWord(owner)}`, `0xdf2ab5bb${addressWord(other.address)}${word(0)}${addressWord(owner)}`);
    } else {
      calls.push(this.collectCall(id, owner));
    }

    const tx = { to: manager, data: managerCall(calls), value: '0x0' };
    await simulate(chainId, { ...tx, from: owner });
    onStage?.('confirming');
    const { hash } = await send({ ...tx, chainId, from: owner, title: percent > 0n ? `Withdraw from position ${id}` : `Collect fees from position ${id}` });
    onStage?.('pending');
    return { hash, receipt: await waitForSuccess(chainId, hash, 120_000) };
  }
}

export const liquidityService = new LiquidityService();
