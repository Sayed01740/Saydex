/**
 * Sends a Relay quote from the user's wallet and follows it until the funds arrive or come back.
 * State lives outside React and in localStorage, so a transfer survives a tab switch or a reload.
 */
import {
  assertQuoteMatches,
  checkRecipient,
  decodeApprove,
  getAllowance,
  getRelayChains,
  getRelayQuote,
  getRelayStatus,
  QuoteRequest,
  RelayChain,
  RelayError,
  RelayQuote,
  RelayStep,
  rpc,
} from './relayService';
import { countTrade, resumeQueue } from './pointsQueue';
import { throughSaydexRouter } from './saydexRouter';

export type TradeStage =
  | 'switching'
  | 'approving'
  | 'approval-pending'
  | 'confirming'
  /** The wallet prompt ended without a clear answer, so Relay is asked whether a deposit arrived. */
  | 'checking'
  | 'sent'
  | 'refunding'
  | 'success'
  | 'refunded'
  | 'failed';

export interface RelayTrade {
  id: string;
  requestId?: string;
  hash?: string;
  destinationHash?: string;
  stage: TradeStage;
  message?: string;
  user: string;
  createdAt: number;
  originChainId: number;
  destinationChainId: number;
  in: { symbol: string; amount: string; icon: string };
  out: { symbol: string; amount: string; icon: string };
}

export const isSettled = (t: RelayTrade) => t.stage === 'success' || t.stage === 'refunded' || t.stage === 'failed';
/** The wallet still has something to confirm for this trade. */
export const needsWallet = (t: RelayTrade) => ['switching', 'approving', 'approval-pending', 'confirming'].includes(t.stage);

const STORAGE_KEY = 'saydex_relay_trades_v1';
const DAY = 86_400_000;

let trades: RelayTrade[] = load();
const listeners = new Set<() => void>();
const polling = new Set<string>();
let onSettled: ((trade: RelayTrade, chain?: RelayChain) => void) | null = null;

function load(): RelayTrade[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as RelayTrade[];
    return saved
      .filter((t) => t.requestId && Date.now() - t.createdAt < 7 * DAY)
      .map((t) => (t.stage === 'confirming' ? { ...t, stage: 'checking' as const } : t));
  } catch {
    return [];
  }
}

function commit(next: RelayTrade[]) {
  trades = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next.filter((t) => t.requestId && !isSettled(t))));
  } catch {}
  listeners.forEach((l) => l());
}

function update(id: string, change: Partial<RelayTrade>) {
  commit(trades.map((t) => (t.id === id ? { ...t, ...change } : t)));
}

export const subscribeTrades = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const getTrades = () => trades;
export const dismissTrade = (id: string) => commit(trades.filter((t) => t.id !== id));
export const setTradeSettledHandler = (handler: typeof onSettled) => {
  onSettled = handler;
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function settle(id: string, change: Partial<RelayTrade>) {
  const before = trades.find((t) => t.id === id);
  if (!before || isSettled(before)) return;
  update(id, change);
  const trade = trades.find((t) => t.id === id)!;
  void getRelayChains()
    .then((chains) => chains.find((c) => c.id === trade.originChainId))
    .catch(() => undefined)
    .then((chain) => onSettled?.(trade, chain));
}

// ---------------------------------------------------------------- following a transfer

/** Picks up transfers from an earlier visit. */
export function resumeTrades() {
  resumeQueue();
  for (const t of trades) if (t.requestId && !isSettled(t) && !polling.has(t.id)) void follow(t.id);
}

async function follow(id: string) {
  if (polling.has(id)) return;
  polling.add(id);
  const started = Date.now();
  try {
    while (true) {
      const trade = trades.find((t) => t.id === id);
      if (!trade?.requestId || isSettled(trade)) return;

      const status = await getRelayStatus(trade.requestId).catch(() => null);
      if (status) {
        const hash = status.txHashes?.[status.txHashes.length - 1];
        if (status.status === 'success') return settle(id, { stage: 'success', destinationHash: hash, message: undefined });
        if (status.status === 'refund') return settle(id, { stage: 'refunded', destinationHash: hash });
        if (status.status === 'failure') {
          // Usually retried or refunded, so this is only final when Relay says no refund will follow.
          if (status.refundFailReason) {
            return settle(id, { stage: 'failed', message: 'The transfer failed and was not refunded automatically. Contact Relay support with the transfer page below.' });
          }
          update(id, { stage: 'refunding' });
        } else if (['depositing', 'pending', 'submitted'].includes(status.status) && trade.stage !== 'sent') {
          update(id, { stage: 'sent' });
        } else if (trade.stage === 'checking' && Date.now() - trade.createdAt > 10 * 60_000) {
          return dismissTrade(id);
        }
      }

      if (trade.hash) {
        const receipt = await getReceipt(trade).catch(() => null);
        if (receipt?.status === '0x0') {
          return settle(id, { stage: 'failed', message: 'The transaction was reverted. Your tokens did not leave your wallet; only the network fee was spent.' });
        }
        // A same-network swap is finished as soon as its own transaction is.
        if (receipt?.status === '0x1' && trade.originChainId === trade.destinationChainId) {
          return settle(id, { stage: 'success', destinationHash: trade.hash });
        }
      }
      const age = Date.now() - started;
      await wait(age < 60_000 ? 2000 : age < 600_000 ? 6000 : 30_000);
    }
  } finally {
    polling.delete(id);
  }
}

async function getReceipt(trade: RelayTrade) {
  const chain = (await getRelayChains()).find((c) => c.id === trade.originChainId);
  return chain && trade.hash ? rpc<{ status: string } | null>(chain, 'eth_getTransactionReceipt', [trade.hash]) : null;
}

// ---------------------------------------------------------------- sending

const isRejection = (e: any) => e?.code === 4001 || e?.code === 'ACTION_REJECTED' || /reject|denied|cancel/i.test(e?.message || '');

/** Moves the wallet to a network and proves it arrived. */
async function switchWalletTo(provider: any, chain: RelayChain) {
  const current = async () => Number(await provider.request({ method: 'eth_chainId' }));
  if ((await current()) === chain.id) return;
  const chainId = `0x${chain.id.toString(16)}`;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
  } catch (error: any) {
    if (isRejection(error)) throw error;
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [{
        chainId,
        chainName: chain.name,
        nativeCurrency: { name: chain.native.name, symbol: chain.native.symbol, decimals: 18 },
        rpcUrls: chain.rpcUrls,
        ...(chain.explorerUrl ? { blockExplorerUrls: [chain.explorerUrl] } : {}),
      }],
    });
    if ((await current()) !== chain.id) {
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    }
  }
  if ((await current()) !== chain.id) throw new RelayError('WRONG_CHAIN', `Switch your wallet to ${chain.name} and try again.`);
}

async function sendStep(provider: any, step: RelayStep, chain: RelayChain, user: string): Promise<string> {
  // Checked again before every prompt: the user can change either one in the wallet at any time.
  await switchWalletTo(provider, chain);
  const [account] = (await provider.request({ method: 'eth_accounts' })) as string[];
  if (account?.toLowerCase() !== user.toLowerCase()) {
    throw new RelayError('WRONG_ACCOUNT', 'Your wallet switched to another account. Get a new quote and try again.');
  }
  const { to, data, value } = step.data;
  const hash = await provider.request({
    method: 'eth_sendTransaction',
    params: [{ from: account, chainId: `0x${chain.id.toString(16)}`, to, data: data || '0x', value: `0x${BigInt(value || '0').toString(16)}` }],
  });
  if (typeof hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(hash)) {
    throw new RelayError('NO_HASH', 'Your wallet did not return a transaction. Check its activity before trying again.');
  }
  return hash;
}

/** Runs a step on the network without sending it. */
const wouldSucceed = (chain: RelayChain, step: RelayStep, user: string) =>
  rpc(chain, 'eth_call', [{ from: user, to: step.data.to, data: step.data.data, value: `0x${BigInt(step.data.value || '0').toString(16)}` }, 'latest']).then(
    () => true,
    () => false
  );

async function waitForApproval(chain: RelayChain, hash: string) {
  for (let i = 0; i < 90; i++) {
    const receipt = await rpc<{ status: string } | null>(chain, 'eth_getTransactionReceipt', [hash]).catch(() => null);
    if (receipt) {
      if (receipt.status === '0x0') throw new RelayError('APPROVAL_FAILED', 'The approval failed. Nothing was sent.');
      return;
    }
    await wait(2000);
  }
  throw new RelayError('APPROVAL_SLOW', 'The approval is taking a long time. Nothing was sent. Try again once it confirms.');
}

/** The price got worse than what the user agreed to. Carries the new quote. */
export class PriceMovedError extends RelayError {
  constructor(public quote: RelayQuote) {
    super('PRICE_MOVED', 'The price changed. Check the new amount before confirming.');
  }
}

/**
 * Runs approval (if needed) and deposit. Resolves once the deposit is sent; `follow` takes it from there.
 * `acceptedMinimum` is the least the user agreed to receive.
 */
export async function startTrade(
  provider: any,
  q: QuoteRequest,
  acceptedMinimum: bigint,
  labels: Pick<RelayTrade, 'in' | 'out'>
): Promise<void> {
  const chains = await getRelayChains();
  const origin = chains.find((c) => c.id === q.from.chainId);
  const destination = chains.find((c) => c.id === q.to.chainId);
  if (!origin || !destination) throw new RelayError('UNSUPPORTED_CHAIN', 'One of these networks is not supported.');
  const { error: badRecipient } = checkRecipient(destination, q.to, q.recipient);
  if (badRecipient) throw new RelayError('INVALID_RECIPIENT', badRecipient);

  const id = `relay-${Date.now()}`;
  // Relay is called through Saydex's own contract where there is one. Without it, or if it cannot do this trade, directly.
  let useRouter = true;
  const freshQuote = async () => {
    const quote = await getRelayQuote(q);
    assertQuoteMatches(quote, q, origin, destination);
    if (BigInt(quote.details.currencyOut.minimumAmount) * 1000n < acceptedMinimum * 995n) throw new PriceMovedError(quote);
    return (useRouter && throughSaydexRouter(quote, q)) || quote;
  };
  /** Runs the approvals a quote still needs. Returns true when the wallet sent any. */
  const approve = async (quote: RelayQuote) => {
    const steps = quote.steps.filter((s) => s.id === 'approve' && s.status !== 'complete');
    if (!steps.length) return false;
    // The approval names the token, which is a contract even for a coin like CELO.
    const { to: token, data } = steps[steps.length - 1].data;
    const { spender } = decodeApprove(data!);
    if ((await getAllowance(origin, token, q.user, spender)) >= q.amount) return false;
    for (const step of steps) {
      update(id, { stage: 'approving' });
      const hash = await sendStep(provider, step, origin, q.user);
      update(id, { stage: 'approval-pending' });
      await waitForApproval(origin, hash);
    }
    return true;
  };

  commit([
    {
      id,
      stage: 'switching',
      user: q.user,
      createdAt: Date.now(),
      originChainId: origin.id,
      destinationChainId: destination.id,
      ...labels,
    },
    ...trades,
  ]);

  try {
    let quote = await freshQuote();
    await switchWalletTo(provider, origin);
    const prepare = async () => {
      // Approving takes a while, so the deposit uses a new quote.
      if (await approve(quote)) {
        quote = await freshQuote();
        await approve(quote);
      }
      return quote.steps.find((s) => s.id !== 'approve' && s.status !== 'complete')!;
    };
    let deposit = await prepare();
    if (quote.throughRouter && !(await wouldSucceed(origin, deposit, q.user))) {
      useRouter = false;
      quote = await freshQuote();
      deposit = await prepare();
    }
    // Saved before the prompt, so a reload in between can still find the transfer.
    update(id, { stage: 'confirming', requestId: quote.requestId });
    const hash = await sendStep(provider, deposit, origin, q.user);
    update(id, { stage: 'sent', hash });
    countTrade(quote.requestId);
    void follow(id);
  } catch (error: any) {
    const unclear =
      trades.find((t) => t.id === id)?.stage === 'confirming' &&
      !isRejection(error) &&
      (!(error instanceof RelayError) || error.code === 'NO_HASH');
    if (unclear) {
      // The deposit may have gone out, so never invite a second one before Relay has been asked.
      update(id, { stage: 'checking' });
      const { requestId } = trades.find((t) => t.id === id)!;
      if (requestId) countTrade(requestId);
      void follow(id);
    } else {
      dismissTrade(id);
    }
    if (error instanceof RelayError) throw error;
    if (isRejection(error)) throw new RelayError('REJECTED', 'Cancelled in your wallet. Nothing was sent.');
    throw new RelayError('WALLET_ERROR', error?.message || 'Your wallet could not send the transaction.');
  }
}
