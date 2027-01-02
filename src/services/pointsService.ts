/** Reads points from our server. The server's side is in worker/points.ts. */
export interface PointsEntry {
  /** Relay's request id for a bridge or swap. */
  id: string;
  reason: 'bridge' | 'swap' | 'first-bridge' | 'referral';
  usd: number;
  points: number;
  at: number;
}

export interface WalletPoints {
  /** Shortened the same way as in the top list. */
  wallet: string;
  points: number;
  /** Null without points. */
  rank: number | null;
  /** How many entries there are in all. `history` holds the latest ones. */
  entries: number;
  history: PointsEntry[];
  /** The wallet's invite link, if it has one, and what friends' trades brought. */
  invite: { code: string | null; trades: number; points: number };
}

export interface TopWallet {
  rank: number;
  wallet: string;
  points: number;
}

async function read<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Points answered ${res.status}`);
  return res.json();
}

/** The wallet goes in the body, so it does not end up in address logs. */
export const getWalletPoints = (wallet: string) =>
  read<WalletPoints>('/api/points/wallet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wallet }),
  });

export const getTopWallets = () => read<{ top: TopWallet[] }>('/api/points/top').then((r) => r.top);
