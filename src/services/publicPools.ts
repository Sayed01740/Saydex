/** The public list of pools made through Saydex. The server side is worker/pools.ts. */
import type { Token } from '../types';
import { LISTED_TOKENS } from '../data/tokens';
import { getChainById } from '../config/chains';
import { isAddress } from '../utils/evm';
import { reportQueue } from './reportQueue';

const queue = reportQueue('saydex_pools_queue_v1', async (id) => {
  const [chainId, hash] = id.split(':');
  const res = await fetch('/api/pools', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chainId: Number(chainId), hash }),
  });
  return res.status === 200 || res.status === 400;
});

/** Puts the pool that this transaction creates on the public list. */
export const publishPool = (chainId: number, hash: string) => queue.add(`${chainId}:${hash}`);
export const resumePublishing = queue.resume;

/** Addresses, newest first. Empty when the list cannot be read: it is an extra next to the network's own pools. */
export async function getPublicPools(chainId: number): Promise<string[]> {
  try {
    const res = await fetch(`/api/pools?chain=${chainId}`, { signal: AbortSignal.timeout(6000) });
    const pools = res.ok ? (await res.json()).pools : [];
    return Array.isArray(pools) ? pools.filter(isAddress) : [];
  } catch {
    return [];
  }
}

/**
 * Whether a stranger's token may appear in the list unasked. Anyone can name a token "USDC" or put a web
 * address in its name, so an unlisted token needs a plain symbol that no listed token has.
 */
export function mayShowToken(token: Token): boolean {
  if (token.isVerified) return true;
  const symbol = token.symbol.toUpperCase();
  if (!/^\$?[A-Z0-9_-]{1,12}$/.test(symbol)) return false;
  const coin = getChainById(token.chainId).nativeCurrency.symbol.toUpperCase();
  const plain = symbol.replace(/^\$/, '');
  return plain !== coin && !LISTED_TOKENS.some((t) => t.symbol.toUpperCase() === plain);
}
