/**
 * Relay (relay.link) quotes, networks, tokens and transfer status.
 * Quotes go through our own server because they need the site's API key. The rest is public.
 */
import { getAllChains } from '../config/chains';
import { getReferralCode } from './referralService';
import { AddressKind, ParsedAddress, parseRecipient } from '../utils/recipientAddress';

const RELAY_API = 'https://api.relay.link';
export const NATIVE = '0x0000000000000000000000000000000000000000';
/** Stands in for the visitor in price previews. A quote made for it can never be sent. */
export const PREVIEW_USER = '0x000000000000000000000000000000000000dEaD';

/**
 * Networks whose coin is also an ERC-20 that Relay collects instead. It is asked for as NATIVE, but the
 * quote names this contract and needs an approval.
 */
const COIN_TOKEN: Record<number, string> = { 42220: '0x471ece3750da237f93b8e339c536989b8978a438' };

/** Networks this site can send to but not from: they need a different kind of wallet. */
const RECEIVE_ONLY: Record<number, Exclude<AddressKind, 'evm'>> = { 792703809: 'svm', 8253038: 'bvm' };
/** Stand in for a recipient in price previews on those networks. A transfer to them is refused. */
export const PREVIEW_RECIPIENT = {
  svm: '1nc1nerator11111111111111111111111111111111',
  bvm: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
};

export interface RelayToken {
  chainId: number;
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  icon: string;
  verified: boolean;
}

export interface RelayChain {
  id: number;
  name: string;
  icon: string;
  /** Which kind of address the network uses. Only 'evm' networks can be paid from. */
  kind: AddressKind;
  explorerUrl: string;
  rpcUrls: string[];
  native: RelayToken;
  /** Tokens Relay puts forward on this network. */
  featured: RelayToken[];
  /** Relay's name for the network inside an order, e.g. "base". */
  protocolId: string;
  /** Relay's vault contract on this network, lower case. */
  depository: string;
  /** Contracts a quote may call. */
  targets: string[];
  /** Contracts a quote may ask an allowance for. */
  spenders: string[];
}

export interface RelayStep {
  id: string;
  kind: string;
  status: string;
  data: { from: string; to: string; data?: string; value?: string; chainId: number };
}

interface QuotedAmount {
  currency: { chainId: number; address: string; symbol: string; decimals: number };
  amount: string;
  minimumAmount: string;
  amountUsd: string | null;
}

export interface RelayQuote {
  requestId: string;
  /** Set when the steps go through Saydex's own contract. */
  throughRouter?: boolean;
  steps: RelayStep[];
  fees: Record<'execution' | 'swap' | 'platform' | 'app', { usd: string | null }>;
  originGas?: { amount: string; amountUsd: string | null };
  details: {
    recipient: string;
    currencyIn: QuotedAmount;
    currencyOut: QuotedAmount;
    totalImpact: { percent: string | null } | null;
    rate: string;
    timeEstimate: number;
  };
  protocol?: {
    v2?: {
      orderId: string;
      orderData: {
        inputs: { refunds: { recipient: string }[] }[];
        output: {
          chainId: string;
          payments: { recipient: string; currency: string; minimumAmount: string }[];
          calls: unknown[];
        };
      };
    };
  };
}

export interface QuoteRequest {
  user: string;
  recipient: string;
  from: RelayToken;
  to: RelayToken;
  /** In the token's smallest unit. */
  amount: bigint;
  /** Basis points. Left out, Relay picks a tolerance for the route. */
  slippageBps?: number;
  topupGas?: boolean;
}

export class RelayError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

// ---------------------------------------------------------------- amounts

/** "1.5" with 6 decimals becomes 1500000n. Returns null for anything that is not a plain number. */
export function toUnits(text: string, decimals: number): bigint | null {
  const match = /^(\d*)\.?(\d*)$/.exec(text.trim());
  if (!match || (!match[1] && !match[2]) || match[2].length > decimals) return null;
  return BigInt((match[1] || '0') + match[2].padEnd(decimals, '0'));
}

/** The exact decimal text of an amount, without trailing zeros. */
export function fromUnits(units: bigint, decimals: number): string {
  const digits = units.toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = decimals ? digits.slice(-decimals).replace(/0+$/, '') : '';
  return fraction ? `${whole}.${fraction}` : whole;
}

/** Short text for the screen. Rounds down, so it never shows more than there is. */
export function displayUnits(units: bigint, decimals: number, digits = 6): string {
  const [whole, fraction = ''] = fromUnits(units, decimals).split('.');
  const lead = whole === '0' ? /^0*/.exec(fraction)![0].length : 0;
  const cut = fraction.slice(0, Math.max(digits, whole === '0' ? lead + 3 : 0)).replace(/0+$/, '');
  return BigInt(whole).toLocaleString('en-US') + (cut ? `.${cut}` : '');
}

// ---------------------------------------------------------------- networks and tokens

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
/** Outside EVM networks the case of a letter is part of the address. */
const sameOn = (chain: RelayChain) => (chain.kind === 'evm' ? same : (a?: string, b?: string) => !!a && a === b);

let chainsPromise: Promise<RelayChain[]> | null = null;

/** Networks Relay serves that this site cannot pay from, such as Solana. Filled with the network list. */
export let otherNetworks: { id: number; name: string; icon: string }[] = [];

/** Every network the site can send to. Those of kind 'evm' can also be paid from. Cached for the visit. */
export function getRelayChains(): Promise<RelayChain[]> {
  chainsPromise ??= loadChains().catch((error) => {
    chainsPromise = null;
    throw error;
  });
  return chainsPromise;
}

async function loadChains(): Promise<RelayChain[]> {
  const res = await fetch(`${RELAY_API}/chains`);
  if (!res.ok) throw new RelayError('SERVICE_UNAVAILABLE', 'The network list could not be loaded.');
  const { chains } = await res.json();
  const known = getAllChains();
  otherNetworks = (chains as any[])
    .filter((c) => c.vmType !== 'evm' && !c.disabled)
    .map((c) => ({ id: c.id, name: c.displayName, icon: c.iconUrl }));
  // Networks the site already knows come first, in the site's order.
  const rank = (id: number) => {
    const i = known.findIndex((c) => c.id === id);
    return i < 0 ? known.length : i;
  };
  return (chains as any[])
    .filter(
      (c) =>
        !c.disabled && c.depositEnabled && c.protocol?.v2?.depository &&
        (c.vmType === 'evm' || (RECEIVE_ONLY[c.id] && RECEIVE_ONLY[c.id] === c.vmType))
    )
    .map((c): RelayChain => {
      const own = known.find((k) => k.id === c.id);
      const sets = [c.contracts, c.contracts?.v3, c.contracts?.['v3.2']].filter(Boolean);
      const lower = (list: (string | undefined)[]) =>
        [...new Set(list.filter((a): a is string => !!a && a !== NATIVE).map((a) => a.toLowerCase()))];
      const depository = c.protocol.v2.depository.toLowerCase();
      const spenders = lower([depository, ...sets.map((s) => s.approvalProxy)]);
      return {
        id: c.id,
        name: c.displayName,
        icon: own?.icon || c.iconUrl,
        kind: c.vmType,
        explorerUrl: (own?.blockExplorerUrl || c.explorerUrl || '').replace(/\/$/, ''),
        rpcUrls: [...new Set([own?.rpcUrl, c.httpRpcUrl].filter(Boolean) as string[])],
        native: {
          chainId: c.id,
          address: c.vmType === 'evm' ? NATIVE : c.currency.address,
          symbol: c.currency.symbol,
          name: c.currency.name,
          decimals: c.currency.decimals,
          icon:
            c.featuredTokens?.find((t: any) => t.address === (c.vmType === 'evm' ? NATIVE : c.currency.address))?.metadata?.logoURI ||
            `https://assets.relay.link/icons/currencies/${c.currency.id}.png`,
          verified: true,
        },
        featured: ((c.featuredTokens || []) as any[]).map((t) => ({
          chainId: c.id,
          address: t.address,
          symbol: t.symbol,
          name: t.name,
          decimals: t.decimals,
          icon: t.metadata?.logoURI || '',
          verified: true,
        })),
        protocolId: c.protocol.v2.chainId,
        depository,
        spenders,
        targets: lower([...spenders, c.contracts?.relayReceiver, ...sets.map((s) => s.erc20Router)]),
      };
    })
    // The ones people look for by name follow the site's own networks.
    .sort((a, b) => rank(a.id) - rank(b.id) || Number(b.kind !== 'evm') - Number(a.kind !== 'evm') || a.name.localeCompare(b.name));
}

/** Relay returns at most this many tokens and has no further pages; the rest are found by searching. */
const TOKEN_LIMIT = 100;

async function fetchTokens(chains: RelayChain[], filter: object, signal?: AbortSignal): Promise<RelayToken[]> {
  if (!chains.length) return [];
  const res = await fetch(`${RELAY_API}/currencies/v2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ chainIds: chains.map((c) => c.id), limit: TOKEN_LIMIT, ...filter }),
  });
  if (!res.ok) throw new RelayError('SERVICE_UNAVAILABLE', 'The token list could not be loaded.');
  const ids = new Set(chains.map((c) => c.id));
  return ((await res.json()) as any[])
    .filter((t) => ids.has(t.chainId))
    .map((t) => ({
      chainId: t.chainId,
      address: t.address,
      symbol: t.symbol,
      name: t.name,
      decimals: t.decimals,
      icon: t.metadata?.logoURI || '',
      verified: !!t.metadata?.verified,
    }));
}

export interface TokenSection {
  title: string;
  tokens: RelayToken[];
}

/** Drops empty sections and tokens an earlier section already has. */
function sections(list: TokenSection[]): TokenSection[] {
  const seen = new Set<string>();
  return list
    .map(({ title, tokens }) => ({
      title,
      tokens: tokens.filter((t) => {
        // Solana addresses that differ only in case are different addresses.
        const id = `${t.chainId}:${t.address.startsWith('0x') ? t.address.toLowerCase() : t.address}`;
        return !seen.has(id) && !!seen.add(id);
      }),
    }))
    .filter((s) => s.tokens.length);
}

/**
 * The tokens relay.link itself shows for the given networks, then more verified ones; or matches for a
 * name, symbol or contract address. Unverified tokens can be look-alikes: the caller must point them out.
 */
export async function searchRelayTokens(chains: RelayChain[], term: string, signal?: AbortSignal): Promise<TokenSection[]> {
  const text = term.trim();
  const addressKind = /^0x[0-9a-fA-F]{40}$/.test(text) ? 'evm' : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text) ? 'svm' : null;
  if (addressKind) {
    const there = chains.filter((c) => c.kind === addressKind);
    return sections([{ title: '', tokens: await fetchTokens(there, { address: text, useExternalSearch: true }, signal) }]);
  }
  if (text) {
    const [verified, ...rest] = await Promise.all([
      fetchTokens(chains, { term: text, verified: true }, signal),
      fetchTokens(chains, { term: text }, signal),
      fetchTokens(chains, { term: text, useExternalSearch: true }, signal).catch(() => []),
    ]);
    const all = [...verified, ...rest.flat()];
    return sections([{ title: '', tokens: [...all.filter((t) => t.verified), ...all.filter((t) => !t.verified)] }]);
  }
  const [traded, verified] = await Promise.all([
    fetchTokens(chains, { defaultList: true }, signal),
    fetchTokens(chains, { verified: true }, signal),
  ]);
  return sections([
    { title: 'Popular', tokens: chains.length === 1 ? [chains[0].native, ...chains[0].featured] : [] },
    { title: 'Most traded in 24 hours', tokens: traded },
    { title: 'More tokens', tokens: verified },
  ]);
}

// ---------------------------------------------------------------- reading a network

export async function rpc<T = string>(chain: RelayChain, method: string, params: unknown[]): Promise<T> {
  let last: unknown;
  for (const url of chain.rpcUrls) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(8000),
      });
      const json = await res.json();
      if (json.error) throw new Error(json.error.message);
      return json.result as T;
    } catch (error) {
      last = error;
    }
  }
  throw last instanceof Error ? last : new Error(`${chain.name} did not answer.`);
}

const word = (address: string) => address.slice(2).toLowerCase().padStart(64, '0');

export async function getBalance(chain: RelayChain, token: RelayToken, owner: string): Promise<bigint> {
  if (token.address === NATIVE) return BigInt(await rpc(chain, 'eth_getBalance', [owner, 'latest']));
  const raw = await rpc(chain, 'eth_call', [{ to: token.address, data: `0x70a08231${word(owner)}` }, 'latest']);
  return raw && raw !== '0x' ? BigInt(raw) : 0n;
}

export async function getAllowance(chain: RelayChain, token: string, owner: string, spender: string): Promise<bigint> {
  const raw = await rpc(chain, 'eth_call', [{ to: token, data: `0xdd62ed3e${word(owner)}${word(spender)}` }, 'latest']);
  return raw && raw !== '0x' ? BigInt(raw) : 0n;
}

// ---------------------------------------------------------------- quotes

const MESSAGES: Record<string, string> = {
  AMOUNT_TOO_LOW: 'This amount is too small to cover the fees.',
  INSUFFICIENT_LIQUIDITY: 'There is not enough liquidity for this amount. Try a smaller one.',
  NO_QUOTES: 'No route was found for this pair.',
  NO_SWAP_ROUTES_FOUND: 'No route was found for this pair.',
  NO_INTERNAL_SWAP_ROUTES_FOUND: 'No route was found for this pair.',
  UNSUPPORTED_ROUTE: 'This pair is not supported.',
  UNSUPPORTED_CURRENCY: 'One of these tokens is not supported.',
  UNSUPPORTED_CHAIN: 'One of these networks is not supported.',
  CHAIN_DISABLED: 'One of these networks is paused right now.',
  ROUTE_TEMPORARILY_RESTRICTED: 'This route is busy. Try again shortly.',
  SWAP_IMPACT_TOO_HIGH: 'This trade would move the price too much. Try a smaller amount.',
  RATE_LIMITED: 'Too many quotes right now. Wait a minute and try again.',
  NOT_CONFIGURED: 'Bridging is unavailable right now.',
  RWA_ACCESS_REQUIRED: 'Tokenized stocks cannot be traded here yet.',
  INVALID_RECIPIENT: 'That recipient is a token contract. Use a wallet address.',
  BLOCKED_WALLET_ADDRESS: 'Relay does not serve one of these addresses.',
  SANCTIONED_WALLET_ADDRESS: 'Relay does not serve one of these addresses.',
};

export async function getRelayQuote(q: QuoteRequest, signal?: AbortSignal): Promise<RelayQuote> {
  const ref = getReferralCode();
  const res = await fetch('/api/relay/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      user: q.user,
      recipient: q.recipient,
      originChainId: q.from.chainId,
      destinationChainId: q.to.chainId,
      originCurrency: q.from.address,
      destinationCurrency: q.to.address,
      amount: q.amount.toString(),
      ...(q.slippageBps ? { slippageTolerance: String(q.slippageBps) } : {}),
      ...(q.topupGas ? { topupGas: true } : {}),
      ...(ref ? { ref } : {}),
    }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.steps) {
    const code = json?.errorCode || 'SERVICE_UNAVAILABLE';
    const max = code === 'AMOUNT_TOO_HIGH' && Number(json?.errorData?.maxAmountUsd);
    throw new RelayError(
      code,
      max
        ? `This amount is above the limit for this pair, about $${Math.floor(max).toLocaleString('en-US')}.`
        : code === 'AMOUNT_TOO_HIGH'
          ? 'This amount is above the limit for this pair.'
          : MESSAGES[code] || 'A quote could not be loaded. Try again.'
    );
  }
  return json as RelayQuote;
}

/** Checks an address typed as the recipient of `to` on `chain`. */
export function checkRecipient(chain: RelayChain, to: RelayToken, text: string): ParsedAddress {
  const parsed = parseRecipient(chain.kind, text);
  if (parsed.error !== undefined) return parsed;
  const equal = sameOn(chain);
  if ([to, chain.native, ...chain.featured].some((t) => equal(t.address, parsed.address))) {
    return { error: 'This is the address of a token, not of a wallet.' };
  }
  if (chain.kind !== 'evm' && parsed.address === PREVIEW_RECIPIENT[chain.kind]) return { error: 'This address cannot be used.' };
  return parsed;
}

export const APPROVE = '0x095ea7b3';
export function decodeApprove(data: string): { spender: string; amount: bigint } {
  return { spender: `0x${data.slice(34, 74)}`, amount: BigInt(`0x${data.slice(74, 138)}`) };
}

/**
 * Checks that a quote does what the user asked before their wallet opens: right networks, tokens,
 * amount and recipient, and calls only to contracts Relay publishes. Throws when anything is off.
 *
 * Routes that swap first carry router calldata this does not decode; for those the checks cover the
 * contract, the amount leaving the wallet and the allowance.
 */
export function assertQuoteMatches(quote: RelayQuote, q: QuoteRequest, origin: RelayChain, destination: RelayChain): void {
  const need = (ok: unknown, what: string) => {
    if (!ok) throw new RelayError('QUOTE_MISMATCH', `The quote was blocked for your safety: ${what}.`);
  };
  const { currencyIn, currencyOut, recipient } = quote.details;
  const sameThere = sameOn(destination);
  need(origin.kind === 'evm', 'it pays from an unsupported network');
  need(sameThere(recipient, q.recipient), 'the recipient does not match');
  const coinToken = q.from.address === NATIVE ? COIN_TOKEN[origin.id] : undefined;
  const paid = same(currencyIn.currency.address, coinToken) ? coinToken! : q.from.address;
  need(currencyIn.currency.chainId === origin.id && same(currencyIn.currency.address, paid), 'the token you pay does not match');
  need(BigInt(currencyIn.amount) <= q.amount, 'the amount you pay does not match');
  need(currencyOut.currency.chainId === destination.id && sameThere(currencyOut.currency.address, q.to.address), 'the token you receive does not match');

  const order = quote.protocol?.v2;
  if (order) {
    const { inputs, output } = order.orderData;
    need(output.chainId === destination.protocolId, 'the destination network does not match');
    need(
      inputs.every((i) => i.refunds.every((r) => same(r.recipient, q.user) || sameThere(r.recipient, q.recipient))),
      'a refund would go to another address'
    );
    // With no extra calls the order pays the user directly, so its terms must be the ones shown.
    // Calls exist on EVM networks only.
    if (!output.calls.length || destination.kind !== 'evm') {
      need(
        output.payments.some(
          (p) =>
            sameThere(p.recipient, q.recipient) &&
            sameThere(p.currency, q.to.address) &&
            BigInt(p.minimumAmount) >= BigInt(currencyOut.minimumAmount)
        ),
        'the order does not pay your address'
      );
    }
  } else {
    need(origin.id === destination.id, 'the order is missing');
  }

  const steps = quote.steps.filter((s) => s.status !== 'complete');
  need(steps.length > 0 && steps[steps.length - 1].id !== 'approve', 'there is nothing to send');
  need(steps.filter((s) => s.id !== 'approve').length === 1, 'it has unexpected steps');
  const payingNative = paid === NATIVE;

  for (const step of steps) {
    const tx = step.data;
    need(step.kind === 'transaction', 'it asks for an unexpected signature');
    need(tx.chainId === origin.id && same(tx.from, q.user), 'the sending wallet does not match');
    const to = tx.to?.toLowerCase();
    const data = (tx.data || '0x').toLowerCase();
    const value = BigInt(tx.value || '0');

    if (step.id === 'approve') {
      need(same(to, paid) && data.startsWith(APPROVE) && data.length === 138 && value === 0n, 'the approval is not for your token');
      const { spender, amount } = decodeApprove(data);
      need(origin.spenders.includes(spender), 'the approval is for an unknown contract');
      need(amount <= q.amount, 'the approval is larger than your amount');
      continue;
    }

    need(payingNative ? value === q.amount : value === 0n, 'the amount leaving your wallet does not match');
    const wraps = origin.id === destination.id && payingNative && same(to, q.to.address) && data.startsWith('0xd0e30db0');
    const unwraps =
      origin.id === destination.id && q.to.address === NATIVE && same(to, paid) &&
      data.startsWith('0x2e1a7d4d') && BigInt(`0x${data.slice(10, 74)}`) <= q.amount;
    if (wraps || unwraps) {
      need(same(q.recipient, q.user), 'wrapping cannot pay another address');
      continue;
    }
    need(origin.targets.includes(to), 'it calls an unknown contract');

    if (to === origin.depository) {
      const args = data.slice(10);
      const at = (i: number) => args.slice(i * 64, (i + 1) * 64);
      const id = order?.orderId.slice(2).toLowerCase();
      if (payingNative) {
        need(args.length === 128 && at(1) === id, 'the deposit is not for this order');
      } else {
        need(
          args.length === 256 && at(1) === word(paid) && BigInt(`0x${at(2)}`) <= q.amount && at(3) === id,
          'the deposit is not for this order'
        );
      }
    }
  }
}

// ---------------------------------------------------------------- status

export interface RelayStatus {
  status: string;
  txHashes?: string[];
  refundFailReason?: string;
}

export async function getRelayStatus(requestId: string): Promise<RelayStatus> {
  const res = await fetch(`${RELAY_API}/intents/status/v3?requestId=${encodeURIComponent(requestId)}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new RelayError('SERVICE_UNAVAILABLE', 'Status is unavailable.');
  return res.json();
}
