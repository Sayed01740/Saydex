/**
 * POST /api/pools { chainId, hash }: adds the pool that a transaction created.
 * GET /api/pools?chain=<id>: the newest pools made through Saydex on a network.
 *
 * The browser only names the transaction. Whether it went through, was made here and created a pool of
 * the official factory is read from the network, so nobody can add an address of their choice.
 */
import { ALL_CHAINS, getChainRpcUrls } from '../src/config/chains';
import { POOL_TAG, PUBLIC_POOLS } from '../src/config/pools';
import { getUniswapV3Deployment } from '../src/config/uniswapV3Contracts';
import { allowed, answer, fromOurPage, smallBody, type ApiEnv } from './shared';

const HASH = /^0x[0-9a-f]{64}$/;
/** PoolCreated(address indexed token0, address indexed token1, uint24 indexed fee, int24 tickSpacing, address pool) */
const POOL_CREATED = '0x783cca1c0412dd0d695e784568c96da2e9c22ff989357a2e8b1d9b2b4e6b7118';

/** More nodes for the server. Some of the usual ones turn away requests that come from Cloudflare. */
const MORE_NODES: Record<number, string[]> = {
  10: ['https://optimism.drpc.org'],
  42161: ['https://arbitrum.drpc.org'],
  5042: ['https://arc.drpc.org', 'https://arc-rpc.publicnode.com', 'https://rpc.blockdaemon.mainnet.arc.io'],
};
const nodesOf = (chainId: number) =>
  [...getChainRpcUrls(chainId).filter((u) => u.startsWith('https:')).slice(0, 3), ...(MORE_NODES[chainId] || [])];

export interface Receipt {
  status?: string;
  logs?: { address: string; topics: string[]; data: string }[];
}

/** The pool a transaction created with the official factory, or null. */
export function createdPool(receipt: Receipt, input: string, factory: string): string | null {
  if (receipt.status !== '0x1' || !input.toLowerCase().includes(POOL_TAG)) return null;
  const log = receipt.logs?.find((l) => l.address.toLowerCase() === factory.toLowerCase() && l.topics[0] === POOL_CREATED);
  return log && /^0x[0-9a-f]{128}$/i.test(log.data) ? `0x${log.data.slice(-40).toLowerCase()}` : null;
}

async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T | null> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(5000),
  });
  const json = (await res.json()) as { result?: T; error?: unknown };
  if (!res.ok || json.error) throw new Error(`${method} answered ${res.status}`);
  return json.result ?? null;
}

/** The transaction and its receipt, or null while the network does not have both. Throws when no node answers. */
async function readTransaction(chainId: number, hash: string): Promise<{ receipt: Receipt; input: string } | null> {
  let answered = false;
  const failed: string[] = [];
  for (const url of nodesOf(chainId)) {
    try {
      const [receipt, tx] = await Promise.all([
        rpc<Receipt>(url, 'eth_getTransactionReceipt', [hash]),
        rpc<{ input: string }>(url, 'eth_getTransactionByHash', [hash]),
      ]);
      if (receipt && tx) return { receipt, input: tx.input };
      answered = true;
    } catch (error) {
      // Another node may answer.
      failed.push(`${new URL(url).host}: ${(error as Error).message}`);
    }
  }
  if (!answered) throw new Error(`No node answered on network ${chainId}. ${failed.join('; ')}`);
  return null;
}

async function addPool(request: Request, env: ApiEnv): Promise<Response> {
  if (!fromOurPage(request)) return answer(403, 'refused');
  if (!env.DB) return answer(503, 'unavailable');
  if (!(await allowed(request, env, 'pool-add'))) return answer(429, 'unavailable');
  const body = await smallBody(request);
  const chainId = Number(body?.chainId);
  const hash = String(body?.hash).toLowerCase();
  const deployment = ALL_CHAINS.some((c) => c.id === chainId) && getUniswapV3Deployment(chainId);
  if (!deployment || !HASH.test(hash)) return answer(400, 'refused');
  try {
    const found = await readTransaction(chainId, hash);
    if (!found) return answer(202, 'pending');
    const pool = createdPool(found.receipt, found.input, deployment.factory);
    if (!pool) return answer(200, 'not-counted');
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO pools (chain_id, address, tx, at) VALUES (?, ?, ?, ?)').bind(chainId, pool, hash, Date.now()),
    ]);
    return answer(200, 'counted');
  } catch (error) {
    console.error('Adding a pool failed', error);
    return answer(502, 'unavailable');
  }
}

async function listPools(request: Request, env: ApiEnv): Promise<Response> {
  if (!env.DB) return answer(503, 'unavailable');
  if (!(await allowed(request, env, 'pool-list'))) return answer(429, 'unavailable');
  const chainId = Number(new URL(request.url).searchParams.get('chain'));
  if (!Number.isSafeInteger(chainId) || chainId <= 0) return answer(400, 'refused');
  try {
    const { results } = await env.DB.prepare('SELECT address FROM pools WHERE chain_id = ? AND hidden = 0 ORDER BY at DESC LIMIT ?')
      .bind(chainId, PUBLIC_POOLS)
      .all<{ address: string }>();
    return Response.json({ pools: results.map((r) => r.address) }, { headers: { 'Cache-Control': 'public, max-age=30' } });
  } catch (error) {
    console.error('Reading the pools failed', error);
    return answer(502, 'unavailable');
  }
}

export async function handlePools(request: Request, env: ApiEnv): Promise<Response> {
  if (request.method === 'GET') return listPools(request, env);
  if (request.method === 'POST') return addPool(request, env);
  return answer(405, 'refused');
}
