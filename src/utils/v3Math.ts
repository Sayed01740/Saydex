/** Uniswap V3 price and liquidity arithmetic, ported from Uniswap's TickMath and LiquidityAmounts. */

export const Q96 = 1n << 96n;
export const MIN_TICK = -887272;
export const MAX_TICK = 887272;
export const TICK_SPACING: Record<number, number> = { 100: 1, 500: 10, 3000: 60, 10000: 200 };

const FACTORS = [
  0xfffcb933bd6fad37aa2d162d1a594001n, 0xfff97272373d413259a46990580e213an, 0xfff2e50f5f656932ef12357cf3c7fdccn,
  0xffe5caca7e10e4e61c3624eaa0941cd0n, 0xffcb9843d60f6159c9db58835c926644n, 0xff973b41fa98c081472e6896dfb254c0n,
  0xff2ea16466c96a3843ec78b326b52861n, 0xfe5dee046a99a2a811c461f1969c3053n, 0xfcbe86c7900a88aedcffc83b479aa3a4n,
  0xf987a7253ac413176f2b074cf7815e54n, 0xf3392b0822b70005940c7a398e4b70f3n, 0xe7159475a2c29b7443b29c7fa6e889d9n,
  0xd097f3bdfd2022b8845ad8f792aa5825n, 0xa9f746462d870fdf8a65dc1f90e061e5n, 0x70d869a156d2a1b890bb3df62baf32f7n,
  0x31be135f97d08fd981231505542fcfa6n, 0x9aa508b5b7a84e1c677de54f3e99bc9n, 0x5d6af8dedb81196699c329225ee604n,
  0x2216e584f5fa1ea926041bedfe98n, 0x48a170391f7dc42444e8fa2n,
];

export function sqrtRatioAtTick(tick: number): bigint {
  const size = Math.abs(tick);
  if (!Number.isInteger(tick) || size > MAX_TICK) throw new Error('That price is outside the range a pool supports.');
  let ratio = 1n << 128n;
  FACTORS.forEach((factor, bit) => {
    if (size & (1 << bit)) ratio = (ratio * factor) >> 128n;
  });
  if (tick > 0) ratio = ((1n << 256n) - 1n) / ratio;
  return (ratio >> 32n) + (ratio % (1n << 32n) === 0n ? 0n : 1n);
}

export const MIN_SQRT = sqrtRatioAtTick(MIN_TICK);
export const MAX_SQRT = sqrtRatioAtTick(MAX_TICK);

/** The highest tick whose price is not above the given one. */
export function tickAtSqrtRatio(sqrtPrice: bigint): number {
  let low = MIN_TICK;
  let high = MAX_TICK;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (sqrtRatioAtTick(middle) <= sqrtPrice) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function sqrtBig(value: bigint): bigint {
  if (value < 2n) return value;
  let guess = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
  for (;;) {
    const next = (guess + value / guess) >> 1n;
    if (next >= guess) return guess;
    guess = next;
  }
}

const divide = (a: bigint, b: bigint, up: boolean) => a / b + (up && a % b > 0n ? 1n : 0n);

/** How much of each token a position holds at a price. */
export function amountsForLiquidity(price: bigint, lower: bigint, upper: bigint, liquidity: bigint, roundUp = false) {
  const at = price < lower ? lower : price > upper ? upper : price;
  return {
    amount0: at < upper ? divide(divide((liquidity << 96n) * (upper - at), upper, roundUp), at, roundUp) : 0n,
    amount1: at > lower ? divide(liquidity * (at - lower), Q96, roundUp) : 0n,
  };
}

/** The most liquidity these amounts can back. An amount of null means "as much as needed". */
export function liquidityForAmounts(price: bigint, lower: bigint, upper: bigint, amount0: bigint | null, amount1: bigint | null): bigint {
  const at = price < lower ? lower : price > upper ? upper : price;
  const options: bigint[] = [];
  if (at < upper && amount0 !== null) options.push((amount0 * at * upper) / Q96 / (upper - at));
  if (at > lower && amount1 !== null) options.push((amount1 * Q96) / (at - lower));
  return options.length ? options.reduce((a, b) => (a < b ? a : b)) : 0n;
}

/** The least of each token to accept if the price moves by `slippagePercent` before the transaction lands. */
export function minimumAmounts(price: bigint, lower: bigint, upper: bigint, liquidity: bigint, slippagePercent: number) {
  const bps = BigInt(Math.round(Math.min(Math.max(slippagePercent, 0), 50) * 100));
  const shifted = (up: boolean) => sqrtBig((price * price * (up ? 10_000n + bps : 10_000n - bps)) / 10_000n);
  return {
    amount0: amountsForLiquidity(shifted(true), lower, upper, liquidity).amount0,
    amount1: amountsForLiquidity(shifted(false), lower, upper, liquidity).amount1,
  };
}

/** Price of token0 in token1, for display and for picking ticks. */
export const priceFromSqrt = (sqrtPrice: bigint, decimals0: number, decimals1: number) =>
  (Number(sqrtPrice) / 2 ** 96) ** 2 * 10 ** (decimals0 - decimals1);

/** The pool price for "1 token0 = priceScaled / 10^18 token1", exactly. */
export function sqrtFromPrice(priceScaled: bigint, decimals0: number, decimals1: number): bigint {
  return sqrtBig((priceScaled * 10n ** BigInt(decimals1) << 192n) / 10n ** BigInt(decimals0 + 18));
}
export function sqrtFromInversePrice(priceScaled: bigint, decimals0: number, decimals1: number): bigint {
  return sqrtBig((10n ** BigInt(decimals1 + 18) << 192n) / (priceScaled * 10n ** BigInt(decimals0)));
}
