/**
 * POST /api/relay/quote: asks Relay for a quote with the site's API key, which stays on the server.
 *
 * The request is rebuilt field by field. Relay also accepts options that spend the key owner's
 * money (fee sponsorship) or redirect funds (appFees, txs, refundTo), so nothing else passes through.
 * The only fee is our own, from src/config/fees.ts. A visitor's request cannot set or change it.
 */
import { BRIDGE_FEE_WALLET, bridgeFee } from '../src/config/fees';

export interface RelayEnv {
  /** Cloudflare secret. Never commit it. */
  RELAY_API_KEY?: string;
  QUOTE_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

/** Marks a trade as made on this site. Points are counted by it. */
export const REFERRER = 'saydex.site';

const RELAY_QUOTE_URL = 'https://api.relay.link/quote/v3';
const MAX_BODY_BYTES = 2048;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
/** Networks with their own address format, by Relay's network id. Funds can be sent there, not from there. */
const FOREIGN_ADDRESS: Record<number, RegExp> = {
  // Solana
  792703809: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
  // Bitcoin
  8253038: /^(bc1[02-9ac-hj-np-z]{8,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/,
};

function fail(status: number, errorCode: string, message: string): Response {
  return Response.json({ errorCode, message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

/** Returns the body to send to Relay, or null when a field is missing or malformed. */
export function buildQuoteBody(input: unknown, feeWallet = BRIDGE_FEE_WALLET): Record<string, unknown> | null {
  if (!input || typeof input !== 'object') return null;
  const q = input as Record<string, unknown>;
  const isAddress = (v: unknown): v is string => typeof v === 'string' && ADDRESS.test(v);
  const isChainId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

  if (!isChainId(q.originChainId) || !isChainId(q.destinationChainId)) return null;
  if (!isAddress(q.user) || !isAddress(q.originCurrency)) return null;
  const there = FOREIGN_ADDRESS[q.destinationChainId] || ADDRESS;
  const isThere = (v: unknown): v is string => typeof v === 'string' && there.test(v);
  if (!isThere(q.recipient) || !isThere(q.destinationCurrency)) return null;
  if (typeof q.amount !== 'string' || !/^[1-9][0-9]{0,77}$/.test(q.amount)) return null;

  const body: Record<string, unknown> = {
    user: q.user,
    recipient: q.recipient,
    refundTo: q.user,
    originChainId: q.originChainId,
    destinationChainId: q.destinationChainId,
    originCurrency: q.originCurrency,
    destinationCurrency: q.destinationCurrency,
    amount: q.amount,
    tradeType: 'EXACT_INPUT',
    includeProtocolData: true,
    referrer: REFERRER,
  };
  if (q.slippageTolerance !== undefined) {
    // At most 50%: anything looser is a mistake.
    if (typeof q.slippageTolerance !== 'string' || !/^[0-9]{1,4}$/.test(q.slippageTolerance)) return null;
    if (Number(q.slippageTolerance) > 5000) return null;
    body.slippageTolerance = q.slippageTolerance;
  }
  const fee = bridgeFee(q.originChainId, q.destinationChainId, feeWallet);
  if (fee) body.appFees = [fee];
  if (q.topupGas === true && there === ADDRESS) body.topupGas = true;
  return body;
}

export async function handleRelayQuote(request: Request, env: RelayEnv): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    return fail(403, 'FORBIDDEN_ORIGIN', 'This address only serves the Saydex site.');
  }
  if (!env.RELAY_API_KEY) return fail(503, 'NOT_CONFIGURED', 'Bridging is not switched on yet.');

  // Relay's limit is shared by the whole site, so one visitor must not use it up.
  const visitor = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (env.QUOTE_LIMIT && !(await env.QUOTE_LIMIT.limit({ key: visitor })).success) {
    return fail(429, 'RATE_LIMITED', 'Too many quotes. Wait a minute and try again.');
  }

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return fail(413, 'BODY_TOO_LARGE', 'The request is too large.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail(400, 'INVALID_REQUEST_PARAMS', 'The request is not valid JSON.');
  }
  const body = buildQuoteBody(parsed);
  if (!body) return fail(400, 'INVALID_REQUEST_PARAMS', 'The request has a missing or invalid field.');

  try {
    const upstream = await fetch(RELAY_QUOTE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': env.RELAY_API_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    // A rejected key is our problem, not the visitor's.
    if (upstream.status === 401 || upstream.status === 403) {
      console.error('Relay refused the API key', upstream.status);
      return fail(503, 'NOT_CONFIGURED', 'Bridging is unavailable right now.');
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Relay quote failed', error);
    return fail(502, 'SERVICE_UNAVAILABLE', 'Relay did not answer. Try again.');
  }
}
