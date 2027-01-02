/**
 * POST /api/points/trade { requestId }: counts the points of one finished Relay trade.
 *
 * The browser only names the trade. Who made it, for how much, whether it went through and whether it
 * came from this site are all read from Relay, so a visitor cannot invent or enlarge a trade.
 */
import { POINTS } from '../src/config/points';
import { REFERRER, type RelayEnv } from './relay';

interface Statement {
  bind(...values: unknown[]): Statement;
}
export interface PointsEnv extends RelayEnv {
  /** Missing in branch previews, where nothing is counted. */
  DB?: { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> };
}

export interface PointsRow {
  id: string;
  wallet: string;
  reason: 'bridge' | 'swap' | 'first-bridge';
  usd: number;
  points: number;
  at: number;
}

interface Amount {
  currency?: { chainId?: number };
  amountUsd?: string;
}
interface Leg {
  inputCurrency?: Amount;
  outputCurrency?: Amount;
}
interface Route {
  origin?: Leg | null;
  destination?: Leg | null;
}
/** The fields used from Relay's GET /requests/v3. */
export interface RelayRequest {
  id: string;
  status: string;
  user: string;
  requestType?: string | null;
  createdAt: string;
  data?: { referrer?: string | null; route?: { quoted?: Route | null; actual?: Route | null } | null };
}

const REQUEST_ID = /^0x[0-9a-f]{64}$/;
const WALLET = /^0x[0-9a-f]{40}$/;

const dollars = (amount?: Amount) => {
  const usd = Number(amount?.amountUsd);
  return Number.isFinite(usd) && usd > 0 ? usd : null;
};

/** The rows a trade earns: none when it does not count, null when it is not finished. */
export function scoreTrade(trade: RelayRequest): PointsRow[] | null {
  // Relay shows the referrer only to the owner of the key that made the quote, so this proves the trade is ours.
  if (trade.data?.referrer !== REFERRER) return [];
  if (trade.status === 'failure' || trade.status === 'refund') return [];
  if (trade.status !== 'success') return null;

  const wallet = trade.user.toLowerCase();
  if (!WALLET.test(wallet) || /^0x0{40}$/.test(wallet)) return [];
  // Turning a coin into its wrapped form and back costs nothing, so it would be free points.
  if (/wrap/i.test(trade.requestType || '')) return [];

  const { actual, quoted } = trade.data.route || {};
  const first = (r?: Route | null) => (r?.origin || r?.destination)?.inputCurrency;
  const last = (r?: Route | null) => (r?.destination || r?.origin)?.outputCurrency;
  const from = first(actual)?.currency?.chainId ?? first(quoted)?.currency?.chainId;
  const to = last(actual)?.currency?.chainId ?? last(quoted)?.currency?.chainId;
  const received = dollars(last(actual)) ?? dollars(last(quoted));
  const at = Date.parse(trade.createdAt);
  if (!from || !to || !received || !at) {
    console.error('Relay trade without an amount, network or date', trade.id);
    return [];
  }
  // The smaller side counts, so a token with an inflated price earns nothing extra.
  const usd = Math.min(received, dollars(first(actual)) ?? dollars(first(quoted)) ?? received);

  const reason = from === to ? 'swap' : 'bridge';
  const rows: PointsRow[] = [{ id: trade.id.toLowerCase(), wallet, reason, usd, points: Math.floor(usd * POINTS[reason]), at }];
  if (reason === 'bridge' && usd >= POINTS.firstBridgeUsd) {
    rows.push({ id: `first-bridge:${wallet}`, wallet, reason: 'first-bridge', usd, points: POINTS.firstBridge, at });
  }
  return rows;
}

/** Saves the rows. One that is already there stays as it is. */
export async function saveRows(db: NonNullable<PointsEnv['DB']>, rows: PointsRow[]) {
  const insert = db.prepare('INSERT OR IGNORE INTO points (id, wallet, reason, usd, points, at) VALUES (?, ?, ?, ?, ?, ?)');
  if (rows.length) await db.batch(rows.map((r) => insert.bind(r.id, r.wallet, r.reason, r.usd, r.points, r.at)));
}

const answer = (status: number, state: 'counted' | 'not-counted' | 'pending' | 'refused' | 'unavailable') =>
  Response.json({ state }, { status, headers: { 'Cache-Control': 'no-store' } });

export async function handlePointsTrade(request: Request, env: PointsEnv): Promise<Response> {
  if (request.method !== 'POST') return answer(405, 'refused');
  if (request.headers.get('Origin') !== new URL(request.url).origin) return answer(403, 'refused');
  if (!env.DB || !env.RELAY_API_KEY) return answer(503, 'unavailable');

  const visitor = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (env.QUOTE_LIMIT && !(await env.QUOTE_LIMIT.limit({ key: `points:${visitor}` })).success) return answer(429, 'unavailable');

  const text = await request.text();
  let id: unknown;
  try {
    if (text.length < 200) id = JSON.parse(text)?.requestId;
  } catch {}
  if (typeof id !== 'string' || !REQUEST_ID.test(id)) return answer(400, 'refused');

  try {
    const query = new URLSearchParams({ id, includeAuthenticatedData: 'true', includePendingRequests: 'true' });
    const upstream = await fetch(`https://api.relay.link/requests/v3?${query}`, {
      headers: { 'x-api-key': env.RELAY_API_KEY },
      signal: AbortSignal.timeout(15000),
    });
    if (!upstream.ok) {
      console.error('Relay did not return the trade', upstream.status);
      return answer(502, 'unavailable');
    }
    const { requests } = (await upstream.json()) as { requests?: RelayRequest[] };
    const trade = requests?.find((r) => r.id.toLowerCase() === id);
    // Relay can take a moment to list a new trade.
    const rows = trade ? scoreTrade(trade) : null;
    if (!rows) return answer(202, 'pending');
    await saveRows(env.DB, rows);
    return answer(200, rows.length ? 'counted' : 'not-counted');
  } catch (error) {
    console.error('Counting points failed', error);
    return answer(502, 'unavailable');
  }
}
