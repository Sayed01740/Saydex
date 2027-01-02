/**
 * POST /api/points/trade { requestId }: counts the points of one finished Relay trade.
 * POST /api/points/wallet { wallet }: a wallet's total, rank and latest entries.
 * GET /api/points/top: the 100 wallets with the most points, with shortened addresses.
 *
 * The browser only names the trade. Who made it, for how much, whether it went through and whether it
 * came from this site are all read from Relay, so a visitor cannot invent or enlarge a trade.
 */
import { POINTS } from '../src/config/points';
import type { PointsEntry, TopWallet, WalletPoints } from '../src/services/pointsService';
import { codeOf, findReferral } from './referrals';
import { REFERRER } from './relay';
import { allowed, answer, bodyField, fromOurPage, WALLET, type ApiEnv, type Database } from './shared';

export interface PointsRow extends PointsEntry {
  wallet: string;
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

const dollars = (amount?: Amount) => {
  const usd = Number(amount?.amountUsd);
  return Number.isFinite(usd) && usd > 0 ? usd : null;
};

/** The invite code our server put in the quote. The trader signed that quote, so nobody can add one afterwards. */
export const inviteCodeOf = (trade: RelayRequest) => trade.data?.referrer?.split('|')[1];

/**
 * The rows a trade earns: none when it does not count, null when it is not finished.
 * `inviter` is the wallet behind the trade's invite code.
 */
export function scoreTrade(trade: RelayRequest, inviter?: string): PointsRow[] | null {
  // Relay shows the referrer only to the owner of the key that made the quote, so this proves the trade is ours.
  if (trade.data?.referrer?.split('|')[0] !== REFERRER) return [];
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
  const bonus = Math.floor((rows[0].points * POINTS.referralPercent) / 100);
  if (inviter && inviter !== wallet && bonus > 0) {
    rows.push({ id: `referral:${rows[0].id}`, wallet: inviter, reason: 'referral', usd, points: bonus, at });
  }
  return rows;
}

/** Saves the rows. One that is already there stays as it is. */
export async function saveRows(db: Database, rows: PointsRow[]) {
  const insert = db.prepare('INSERT OR IGNORE INTO points (id, wallet, reason, usd, points, at) VALUES (?, ?, ?, ?, ?, ?)');
  if (rows.length) await db.batch(rows.map((r) => insert.bind(r.id, r.wallet, r.reason, r.usd, r.points, r.at)));
}

const shorten = (wallet: string) => `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;

export async function handlePointsTop(request: Request, env: ApiEnv): Promise<Response> {
  if (request.method !== 'GET') return answer(405, 'refused');
  if (!env.DB) return answer(503, 'unavailable');
  if (!(await allowed(request, env, 'points-top'))) return answer(429, 'unavailable');
  try {
    const { results } = await env.DB.prepare(
      `SELECT wallet, SUM(points) AS total, RANK() OVER (ORDER BY SUM(points) DESC) AS place
       FROM points GROUP BY wallet HAVING total > 0 ORDER BY total DESC, MIN(at) LIMIT 100`
    ).all<{ wallet: string; total: number; place: number }>();
    const top: TopWallet[] = results.map((r) => ({ rank: r.place, wallet: shorten(r.wallet), points: r.total }));
    return Response.json({ top }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Reading the top wallets failed', error);
    return answer(502, 'unavailable');
  }
}

export async function handlePointsWallet(request: Request, env: ApiEnv): Promise<Response> {
  if (request.method !== 'POST') return answer(405, 'refused');
  if (!fromOurPage(request)) return answer(403, 'refused');
  if (!env.DB) return answer(503, 'unavailable');
  if (!(await allowed(request, env, 'points-wallet'))) return answer(429, 'unavailable');

  const given = await bodyField(request, 'wallet');
  const wallet = typeof given === 'string' ? given.toLowerCase() : '';
  if (!WALLET.test(wallet)) return answer(400, 'refused');
  try {
    const [sum] = (
      await env.DB.prepare(
        `SELECT COALESCE(SUM(points), 0) AS total, COUNT(*) AS entries,
           COUNT(CASE WHEN reason = 'referral' THEN 1 END) AS invited,
           COALESCE(SUM(CASE WHEN reason = 'referral' THEN points END), 0) AS invitedPoints
         FROM points WHERE wallet = ?`
      )
        .bind(wallet)
        .all<{ total: number; entries: number; invited: number; invitedPoints: number }>()
    ).results;
    const [ahead] = (
      await env.DB.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM points GROUP BY wallet HAVING SUM(points) > ?)')
        .bind(sum.total)
        .all<{ n: number }>()
    ).results;
    const { results: history } = await env.DB.prepare(
      'SELECT id, reason, usd, points, at FROM points WHERE wallet = ? ORDER BY at DESC, reason LIMIT 50'
    )
      .bind(wallet)
      .all<PointsEntry>();
    const body: WalletPoints = {
      wallet: shorten(wallet),
      points: sum.total,
      rank: sum.total > 0 ? ahead.n + 1 : null,
      entries: sum.entries,
      // Whose trade a bonus came from, and how large it was, is the friend's business.
      history: history.map((h, i) => (h.reason === 'referral' ? { ...h, id: `referral-${i}`, usd: 0 } : h)),
      invite: { code: await codeOf(env.DB, wallet), trades: sum.invited, points: sum.invitedPoints },
    };
    return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Reading a wallet failed', error);
    return answer(502, 'unavailable');
  }
}

export async function handlePointsTrade(request: Request, env: ApiEnv): Promise<Response> {
  if (request.method !== 'POST') return answer(405, 'refused');
  if (!fromOurPage(request)) return answer(403, 'refused');
  if (!env.DB || !env.RELAY_API_KEY) return answer(503, 'unavailable');
  if (!(await allowed(request, env, 'points'))) return answer(429, 'unavailable');

  const id = await bodyField(request, 'requestId');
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
    const invite = trade && (await findReferral(env.DB, inviteCodeOf(trade)));
    const rows = trade ? scoreTrade(trade, invite?.wallet) : null;
    if (!rows) return answer(202, 'pending');
    await saveRows(env.DB, rows);
    return answer(200, rows.length ? 'counted' : 'not-counted');
  } catch (error) {
    console.error('Counting points failed', error);
    return answer(502, 'unavailable');
  }
}
