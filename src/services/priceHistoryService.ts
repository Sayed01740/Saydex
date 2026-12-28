import { Token } from '../types';
import { getLlamaCoinId } from './livePriceService';

export type HistoryRange = '1D' | '1W' | '1M' | '1Y';

export interface PricePoint {
  timestamp: number;
  price: number;
}

const DAY = 86400;
const RANGES: Record<HistoryRange, { seconds: number; period: string; points: number }> = {
  '1D': { seconds: DAY, period: '30m', points: 48 },
  '1W': { seconds: 7 * DAY, period: '4h', points: 42 },
  '1M': { seconds: 30 * DAY, period: '12h', points: 60 },
  '1Y': { seconds: 365 * DAY, period: '1w', points: 52 },
};

const CACHE_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; points: PricePoint[] }>();

/** Historical USD price at the sample closest in time to `timestamp`. */
function nearestPrice(points: PricePoint[], timestamp: number): number {
  let best = points[0];
  for (const p of points) {
    if (Math.abs(p.timestamp - timestamp) < Math.abs(best.timestamp - timestamp)) best = p;
  }
  return best.price;
}

/**
 * Pair history (tokenOut per tokenIn) from DefiLlama. Returns an empty list when either
 * token has no published history, so callers can say so instead of drawing something.
 */
export async function fetchPairHistory(
  tokenIn: Token,
  tokenOut: Token,
  range: HistoryRange,
  signal?: AbortSignal
): Promise<PricePoint[]> {
  const inId = getLlamaCoinId(tokenIn);
  const outId = getLlamaCoinId(tokenOut);
  if (!inId || !outId) return [];

  const key = `${inId}|${outId}|${range}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.points;

  const { seconds, period, points: span } = RANGES[range];
  const start = Math.floor(Date.now() / 1000) - seconds;
  const ids = [...new Set([inId, outId])].join(',');
  const res = await fetch(
    `https://coins.llama.fi/chart/${ids}?start=${start}&span=${span}&period=${period}`,
    { signal }
  );
  if (!res.ok) throw new Error(`Price history request failed (${res.status})`);

  const { coins = {} } = await res.json();
  const inPoints: PricePoint[] = coins[inId]?.prices || [];
  const outPoints: PricePoint[] = coins[outId]?.prices || [];
  if (inPoints.length < 2 || outPoints.length < 2) return [];

  const points = inPoints
    .map((p) => ({
      timestamp: p.timestamp * 1000,
      price: p.price / nearestPrice(outPoints, p.timestamp),
    }))
    .filter((p) => Number.isFinite(p.price) && p.price > 0);
  cache.set(key, { at: Date.now(), points });
  return points;
}
