import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, ArrowDown, CheckCircle2, ChevronDown, ExternalLink, Fuel, Loader2, RotateCcw, UserPlus, X, XCircle } from 'lucide-react';
import { useWallet } from '../../context/WalletContext';
import { useProtocol } from '../../context/ProtocolContext';
import { Token } from '../../types';
import { takeBridgeTarget } from '../../utils/tradeTab';
import { SAYDEX_ROUTERS } from '../../config/saydexRouter';
import { throughSaydexRouter } from '../../services/saydexRouter';
import { ChainIcon } from '../common/ChainIcon';
import { TokenIcon } from '../common/TokenIcon';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { RelayTokenPicker } from './RelayTokenPicker';
import {
  assertQuoteMatches,
  checkRecipient,
  displayUnits,
  fromUnits,
  getBalance,
  getRelayChains,
  getRelayQuote,
  NATIVE,
  PREVIEW_RECIPIENT,
  PREVIEW_USER,
  QuoteRequest,
  RelayChain,
  RelayQuote,
  RelayToken,
  rpc,
  toUnits,
} from '../../services/relayService';
import {
  dismissTrade,
  getTrades,
  isSettled,
  needsWallet,
  PriceMovedError,
  RelayTrade,
  resumeTrades,
  setTradeSettledHandler,
  startTrade,
  subscribeTrades,
  TradeStage,
} from '../../services/relayTrades';

interface BridgeCardProps {
  onOpenAuth: () => void;
  /** Swaps inside one network, starting with this pair. Give a new `key` to start with another one. */
  swap?: [Token, Token];
}

const toRelayToken = ({ chainId, address, symbol, name, decimals, icon, isVerified }: Token): RelayToken => ({
  chainId,
  address: address || NATIVE,
  symbol,
  name,
  decimals,
  icon,
  verified: isVerified,
});

const QUOTE_LIFE = 30_000;
/** Refreshes stop after a while, so a forgotten tab does not use up the shared quote limit. */
const MAX_REFRESHES = 10;
const SLIPPAGE = [
  { label: 'Auto', bps: 0 },
  { label: '0.5%', bps: 50 },
  { label: '1%', bps: 100 },
  { label: '3%', bps: 300 },
];

const usd = (value?: string | number | null) => {
  const n = Math.abs(Number(value));
  if (value === null || value === undefined || !Number.isFinite(n)) return '—';
  if (n > 0 && n < 0.01) return '<$0.01';
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const duration = (seconds: number) => (seconds < 60 ? `~${Math.max(1, Math.ceil(seconds))} sec` : `~${Math.ceil(seconds / 60)} min`);
const sameAddress = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const isSameToken = (a: RelayToken, b: RelayToken) => a.chainId === b.chainId && sameAddress(a.address, b.address);

export const BridgeCard: React.FC<BridgeCardProps> = ({ onOpenAuth, swap }) => {
  const { isConnected, isReadOnly, isRealExtensionConnected, selectedChain, address, formatAddress, getWalletProvider, refreshBalances } = useWallet();
  const { addTransaction } = useProtocol();
  const canSign = isConnected && isRealExtensionConnected && !isReadOnly && !!address;

  const [chains, setChains] = useState<RelayChain[] | null>(null);
  const [chainsFailed, setChainsFailed] = useState(false);
  const [from, setFrom] = useState<RelayToken | null>(null);
  const [to, setTo] = useState<RelayToken | null>(null);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [amount, setAmount] = useState('');
  const [balance, setBalance] = useState<bigint | null>(null);
  const [nativeBalance, setNativeBalance] = useState<bigint | null>(null);
  const [useOther, setUseOther] = useState(false);
  const [other, setOther] = useState('');
  const [topupGas, setTopupGas] = useState(false);
  const [slippageBps, setSlippageBps] = useState(0);
  const [showDetails, setShowDetails] = useState(false);

  const [quote, setQuote] = useState<{ key: string; data: RelayQuote; request: QuoteRequest } | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [isQuoting, setIsQuoting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [isReviewing, setIsReviewing] = useState(false);
  const [acceptedImpact, setAcceptedImpact] = useState(false);
  const [checkedAddress, setCheckedAddress] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const trades = useSyncExternalStore(subscribeTrades, getTrades);
  const busy = trades.some(needsWallet);

  // ---- networks and default tokens
  const loadChains = useCallback(() => {
    setChainsFailed(false);
    getRelayChains().then(setChains).catch(() => setChainsFailed(true));
  }, []);
  useEffect(loadChains, [loadChains]);

  useEffect(() => {
    if (!chains?.length || from) return;
    if (swap) {
      // Relay can pause a network. Never fall back to another one here.
      if (!chains.some((c) => c.id === swap[0].chainId)) return setChainsFailed(true);
      setFrom(toRelayToken(swap[0]));
      setTo(toRelayToken(swap[1]));
      return;
    }
    const wanted = takeBridgeTarget();
    const target = chains.find((c) => c.id === wanted);
    const start =
      chains.find((c) => c.id === selectedChain.id && c.kind === 'evm' && c !== target) ||
      chains.find((c) => c.id === (target?.id === 8453 ? 42161 : 8453)) ||
      chains[0];
    const goal = target || chains.find((c) => c.id === (start.id === 8453 ? 42161 : 8453)) || chains.find((c) => c.id !== start.id) || start;
    setFrom(start.native);
    setTo(goal.native);
  }, [chains, from, selectedChain.id]);

  const payable = useMemo(() => (chains || []).filter((c) => c.kind === 'evm' && (!swap || c.id === swap[0].chainId)), [chains, swap?.[0].chainId]);
  const origin = chains?.find((c) => c.id === from?.chainId);
  const destination = chains?.find((c) => c.id === to?.chainId);

  // ---- balances
  const settledCount = trades.filter(isSettled).length;
  useEffect(() => {
    setBalance(null);
    setNativeBalance(null);
    if (!origin || !from || !address || !isConnected) return;
    let stale = false;
    getBalance(origin, from, address).then((b) => !stale && setBalance(b)).catch(() => {});
    getBalance(origin, origin.native, address).then((b) => !stale && setNativeBalance(b)).catch(() => {});
    return () => {
      stale = true;
    };
  }, [origin, from, address, isConnected, settledCount]);

  // ---- the request the form describes
  const units = from ? toUnits(amount, from.decimals) : null;
  // The connected wallet has no address on Solana or Bitcoin, so one must be given.
  const foreign = destination && destination.kind !== 'evm' ? destination.kind : null;
  const needsAddress = useOther || !!foreign;
  const typed = needsAddress && destination && to && other.trim() ? checkRecipient(destination, to, other) : null;
  const recipient = needsAddress ? typed?.address || (foreign ? PREVIEW_RECIPIENT[foreign] : undefined) : address;
  const recipientOk = !needsAddress || !!typed?.address;
  const samePair = !!from && !!to && isSameToken(from, to);
  const offerTopup = !!to && !foreign && to.address !== NATIVE && from?.chainId !== to.chainId;

  const request = useMemo<QuoteRequest | null>(() => {
    if (!from || !to || !units || samePair || (!recipientOk && !foreign)) return null;
    const user = address && isConnected ? address : PREVIEW_USER;
    return {
      user,
      recipient: recipient || user,
      from,
      to,
      amount: units,
      ...(slippageBps ? { slippageBps } : {}),
      ...(topupGas && offerTopup ? { topupGas: true } : {}),
    };
  }, [from, to, units?.toString(), samePair, recipientOk, foreign, address, isConnected, recipient, slippageBps, topupGas, offerTopup]);

  const key = request
    ? [request.user, request.recipient, from!.chainId, from!.address, to!.chainId, to!.address, request.amount, slippageBps, request.topupGas].join('|')
    : '';

  // ---- quoting: after typing stops, then every 30 seconds while the page is in view
  const refreshes = useRef(0);
  useEffect(() => {
    refreshes.current = 0;
    setQuoteError(null);
    // A cleared form follows a finished attempt, whose message should stay.
    if (key) setSendError(null);
  }, [key]);

  const paused = isReviewing || busy;
  useEffect(() => {
    if (!request || !origin || !destination || paused) {
      setIsQuoting(false);
      return;
    }
    const controller = new AbortController();
    let next: ReturnType<typeof setTimeout>;
    setIsQuoting(true);
    const timer = setTimeout(async () => {
      try {
        const data = await getRelayQuote(request, controller.signal);
        assertQuoteMatches(data, request, origin, destination);
        setQuote({ key, data, request });
        setQuoteError(null);
        next = setTimeout(function again() {
          if (refreshes.current >= MAX_REFRESHES) return;
          if (document.hidden) {
            next = setTimeout(again, 5000);
            return;
          }
          refreshes.current++;
          setRefresh((n) => n + 1);
        }, QUOTE_LIFE);
      } catch (error: any) {
        if (controller.signal.aborted) return;
        setQuote(null);
        setQuoteError(error?.message || 'A quote could not be loaded. Try again.');
      } finally {
        if (!controller.signal.aborted) setIsQuoting(false);
      }
    }, 600);
    return () => {
      clearTimeout(timer);
      clearTimeout(next);
      controller.abort();
    };
    // `key` stands for everything in `request`.
  }, [key, refresh, paused, origin, destination]);

  const current = quote && quote.key === key ? quote.data : null;
  const out = current?.details.currencyOut;
  const impact = current?.details.totalImpact?.percent ? Number(current.details.totalImpact.percent) : 0;
  const highImpact = impact <= -5;

  // ---- history
  useEffect(() => {
    setTradeSettledHandler((trade, chain) => {
      const ok = trade.stage === 'success';
      addTransaction({
        hash: trade.hash || trade.destinationHash || trade.requestId || '',
        type: trade.originChainId === trade.destinationChainId ? 'swap' : 'bridge',
        title: ok
          ? `Received ${trade.out.amount} ${trade.out.symbol}`
          : trade.stage === 'refunded'
            ? `Refunded ${trade.in.symbol}`
            : `Transfer of ${trade.in.symbol} failed`,
        description: `${trade.in.amount} ${trade.in.symbol} to ${trade.out.symbol} through Relay`,
        status: ok ? 'confirmed' : 'failed',
        tokenIn: trade.in,
        tokenOut: trade.out,
        explorerUrl: trade.hash && chain?.explorerUrl ? `${chain.explorerUrl}/tx/${trade.hash}` : `https://relay.link/transaction/${trade.requestId}`,
        gasCostUSD: 0,
        chainId: trade.originChainId,
        userAddress: trade.user,
      });
      void refreshBalances(true);
    });
    resumeTrades();
  });

  // ---- actions
  const flip = () => {
    if (!from || !to || foreign) return;
    setFrom(to);
    setTo(from);
    setAmount(out ? fromUnits(BigInt(out.amount), out.currency.decimals) : '');
  };

  const fillMax = async () => {
    if (!from || !origin || !balance) return;
    let spend = balance;
    if (from.address === NATIVE) {
      // Leave enough for the network fee, with room for it to rise.
      const gas = current?.originGas ? BigInt(current.originGas.amount) * 3n : BigInt(await rpc(origin, 'eth_gasPrice', []).catch(() => '0x0')) * 600_000n;
      spend = balance > gas ? balance - gas : 0n;
    }
    setAmount(spend > 0n ? fromUnits(spend, from.decimals) : '');
  };

  const confirm = async () => {
    if (!quote || !current || !from || !to || !out || !recipientOk) return;
    setSendError(null);
    const provider = getWalletProvider();
    if (!provider) {
      setSendError('Your wallet extension was not found. Unlock it and reconnect.');
      return;
    }
    const work = startTrade(provider, quote.request, BigInt(out.minimumAmount), {
      in: { symbol: from.symbol, amount: displayUnits(quote.request.amount, from.decimals), icon: from.icon },
      out: { symbol: to.symbol, amount: displayUnits(BigInt(out.amount), to.decimals), icon: to.icon },
    });
    setIsReviewing(false);
    try {
      await work;
      setAmount('');
      setAcceptedImpact(false);
      setCheckedAddress(false);
    } catch (error: any) {
      if (error instanceof PriceMovedError) {
        setQuote({ key, data: error.quote, request: quote.request });
        setIsReviewing(true);
      }
      setSendError(error?.message || 'The transfer could not be sent.');
    }
  };

  // ---- what the button says
  const gasNeeded = current?.originGas ? BigInt(current.originGas.amount) : 0n;
  const nativeSpend = from?.address === NATIVE ? units || 0n : 0n;
  const blocker = !units
    ? 'Enter an amount'
    : samePair
      ? 'Choose two different tokens'
      : !recipientOk
        ? `Enter a ${destination?.kind === 'evm' ? 'valid recipient' : `${destination?.name} address`}`
        : canSign && balance !== null && units > balance
          ? `Not enough ${from?.symbol}`
          : canSign && nativeBalance !== null && current && nativeSpend + gasNeeded > nativeBalance
            ? `Not enough ${origin?.native.symbol} for the network fee`
            : quoteError
              ? 'No quote available'
              : !current
                ? 'Getting quote…'
                : null;

  const actionLabel = from?.chainId === to?.chainId ? 'swap' : 'bridge';

  if (!chains || !from || !to || !origin || !destination) {
    return (
      <div className="saydex-card-elevated rounded-2xl p-5 min-h-72 flex flex-col items-center justify-center gap-3 text-sm text-[var(--text-secondary)]">
        {chainsFailed ? (
          <>
            <span>{swap && chains ? 'Swaps on this network are paused right now.' : 'The network list could not be loaded.'}</span>
            <Button variant="secondary" size="sm" onClick={loadChains}>Try again</Button>
          </>
        ) : (
          <Loader2 className="w-5 h-5 animate-spin" aria-label="Loading networks" />
        )}
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }} className="space-y-3">
      {trades.map((trade) => (
        <TradeProgress key={trade.id} trade={trade} chains={chains} />
      ))}

      <div className="saydex-card-elevated rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">{swap ? `Swap on ${origin.name}` : 'Bridge and swap'}</h2>
          <a href="https://relay.link" target="_blank" rel="noopener noreferrer" className="tap-area text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
            Powered by Relay
          </a>
        </div>

        <div className="relative space-y-1.5">
          <TokenBox
            label="You pay"
            token={from}
            chain={origin}
            onPick={() => setPicking('from')}
            aside={
              balance !== null && (
                <button type="button" onClick={fillMax} className="tap-area hover:text-[var(--text-primary)] cursor-pointer">
                  Balance {displayUnits(balance, from.decimals, 5)} <span className="font-semibold text-[var(--primary)]">Max</span>
                </button>
              )
            }
            value={
              <input
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  const text = e.target.value.replace(',', '.');
                  if (text === '' || toUnits(text, from.decimals) !== null) setAmount(text);
                }}
                placeholder="0"
                aria-label="Amount to pay"
                autoComplete="off"
                className={`w-full min-w-0 bg-transparent font-bold tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none ${amount.length > 11 ? 'text-lg' : 'text-2xl sm:text-3xl'}`}
              />
            }
            note={current ? usd(current.details.currencyIn.amountUsd) : ' '}
          />

          <div className="relative h-0 z-10 flex justify-center">
            <button
              type="button"
              onClick={flip}
              disabled={!!foreign}
              aria-label="Switch direction"
              className="tap-area absolute -top-[21px] w-9 h-9 rounded-xl bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer disabled:cursor-default disabled:hover:bg-[var(--bg-surface-elevated)] shadow-md"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>

          <TokenBox
            label="You receive"
            token={to}
            chain={destination}
            onPick={() => setPicking('to')}
            value={
              <div
                aria-live="polite"
                className={`truncate font-bold tabular-nums ${out ? 'text-[var(--text-primary)]' : 'text-[var(--text-disabled)]'} ${isQuoting && !out ? 'animate-pulse' : ''} text-2xl sm:text-3xl`}
              >
                {out ? displayUnits(BigInt(out.amount), to.decimals) : '0'}
              </div>
            }
            note={out ? usd(out.amountUsd) : ' '}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {!foreign && (
            <Toggle on={useOther} onClick={() => setUseOther((v) => !v)} icon={<UserPlus className="w-3.5 h-3.5" />}>
              Send to another address
            </Toggle>
          )}
          {offerTopup && (
            <Toggle on={topupGas} onClick={() => setTopupGas((v) => !v)} icon={<Fuel className="w-3.5 h-3.5" />}>
              Add $2 of {destination.native.symbol} for gas
            </Toggle>
          )}
        </div>

        {needsAddress && (
          <div className="space-y-1.5">
            <input
              type="text"
              value={other}
              onChange={(e) => setOther(e.target.value)}
              placeholder={foreign ? `Your ${destination.name} wallet address` : `0x… wallet on ${destination.name}`}
              aria-label="Recipient address"
              aria-invalid={!!typed?.error}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              className="w-full h-11 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--border-strong)]"
            />
            {typed?.error ? (
              <p role="alert" className="text-xs text-[var(--error)]">{typed.error}</p>
            ) : (
              <p className="text-xs text-[var(--text-tertiary)]">
                Use a wallet you control on {destination.name}. Exchange deposit addresses may not credit the funds.
              </p>
            )}
          </div>
        )}

        {current && out && (
          <div className="rounded-xl border border-[var(--border-app)]">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              aria-expanded={showDetails}
              className="w-full min-h-11 px-3 flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)] cursor-pointer"
            >
              <span className="truncate">
                1 {from.symbol} = {Number(current.details.rate).toLocaleString('en-US', { maximumSignificantDigits: 6 })} {to.symbol}
              </span>
              <span className="flex items-center gap-2 shrink-0">
                {duration(current.details.timeEstimate)}
                <ChevronDown className={`w-4 h-4 transition-transform ${showDetails ? 'rotate-180' : ''}`} />
              </span>
            </button>
            {showDetails && (
              <div className="px-3 pb-3 space-y-3">
                <QuoteRows quote={current} to={to} />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-[var(--text-tertiary)]">Max slippage</span>
                  <div className="flex gap-1" role="group" aria-label="Max slippage">
                    {SLIPPAGE.map((s) => (
                      <button
                        key={s.bps}
                        type="button"
                        aria-pressed={slippageBps === s.bps}
                        onClick={() => setSlippageBps(s.bps)}
                        className={`tap px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${slippageBps === s.bps ? 'bg-[var(--primary)] text-[var(--on-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'}`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {(!from.verified || !to.verified) && (
          <Notice>
            {(!from.verified ? from : to).symbol} is not a verified token. Check its contract address before you trade it.
          </Notice>
        )}
        {highImpact && (
          <Notice>
            You lose {Math.abs(impact).toFixed(1)}% of the value on this trade. Try a smaller amount.
          </Notice>
        )}
        {quoteError && (
          <div role="alert" className="flex items-center justify-between gap-3 text-xs text-[var(--error)]">
            <span>{quoteError}</span>
            <button type="button" onClick={() => setRefresh((n) => n + 1)} className="tap inline-flex items-center gap-1 font-semibold cursor-pointer">
              <RotateCcw className="w-3.5 h-3.5" /> Retry
            </button>
          </div>
        )}
        {sendError && sendError !== quoteError && !isReviewing && (
          <p role="alert" className="text-xs text-[var(--error)]">{sendError}</p>
        )}

        {!canSign ? (
          <Button type="button" fullWidth size="lg" onClick={onOpenAuth}>
            {isConnected ? 'Connect a signing wallet' : 'Connect Wallet'}
          </Button>
        ) : (
          <Button
            type="button"
            fullWidth
            size="lg"
            isLoading={busy}
            disabled={!!blocker}
            onClick={() => {
              setSendError(null);
              setAcceptedImpact(false);
              setCheckedAddress(false);
              setIsReviewing(true);
            }}
          >
            {busy ? 'Continue in your wallet' : blocker || `Review ${actionLabel}`}
          </Button>
        )}
      </div>

      <RelayTokenPicker
        isOpen={picking !== null}
        onClose={() => setPicking(null)}
        title={picking === 'to' ? 'Token to receive' : 'Token to pay with'}
        chains={picking === 'to' && !swap ? chains : payable}
        chainId={(picking === 'to' ? to : from).chainId}
        onSelect={(token) => {
          if (picking === 'to') {
            // An address for one network must not be carried over to another.
            if (token.chainId !== to.chainId) setOther('');
            setTo(token);
          } else {
            setFrom(token);
            if (toUnits(amount, token.decimals) === null) setAmount('');
          }
        }}
      />

      <Modal isOpen={isReviewing && !!current} onClose={() => setIsReviewing(false)} title={`Review ${actionLabel}`} maxWidth="sm">
        {current && out && quote && (
          <div className="space-y-4">
            <ReviewLine label="You pay" amount={`${displayUnits(quote.request.amount, from.decimals)} ${from.symbol}`} token={from} chain={origin} />
            <ReviewLine label="You receive about" amount={`${displayUnits(BigInt(out.amount), to.decimals)} ${to.symbol}`} token={to} chain={destination} />
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
              {needsAddress ? (
                <div className="space-y-1.5 text-xs">
                  <span className="text-[var(--text-tertiary)]">Recipient on {destination.name}</span>
                  <p className="px-3 py-2.5 rounded-xl bg-[var(--bg-input)] font-mono text-[var(--text-primary)] break-all">{quote.request.recipient}</p>
                </div>
              ) : (
                <Row label="Recipient">
                  <span className="font-mono">{formatAddress(quote.request.recipient)}</span>
                  {sameAddress(quote.request.recipient, address) && ' (you)'}
                </Row>
              )}
              <QuoteRows quote={current} to={to} />
              {throughSaydexRouter(quote.data, quote.request) && (
                <Row label="Contract">
                  <a href={`${origin.explorerUrl}/address/${SAYDEX_ROUTERS[origin.id]}`} target="_blank" rel="noopener noreferrer" className="underline">
                    SaydexRouter
                  </a>
                </Row>
              )}
            </div>
            {highImpact && (
              <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
                <input type="checkbox" checked={acceptedImpact} onChange={(e) => setAcceptedImpact(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[var(--primary)]" />
                I understand that I lose {Math.abs(impact).toFixed(1)}% of the value on this trade.
              </label>
            )}
            {needsAddress && (
              <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
                <input type="checkbox" checked={checkedAddress} onChange={(e) => setCheckedAddress(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[var(--primary)]" />
                I compared this address with my {destination.name} wallet. Funds sent to a wrong address cannot be recovered.
              </label>
            )}
            {sendError && <p role="alert" className="text-xs text-[var(--error)]">{sendError}</p>}
            <p className="text-xs text-[var(--text-tertiary)]">
              If the transfer cannot be completed, Relay refunds your wallet on {origin.name}, minus the network fee.
            </p>
            <Button type="button" fullWidth size="lg" disabled={(highImpact && !acceptedImpact) || (needsAddress && !checkedAddress)} onClick={confirm}>
              Confirm in wallet
            </Button>
          </div>
        )}
      </Modal>
    </motion.div>
  );
};

// ---------------------------------------------------------------- parts

const TokenBox: React.FC<{
  label: string;
  token: RelayToken;
  chain: RelayChain;
  onPick: () => void;
  value: React.ReactNode;
  note: string;
  aside?: React.ReactNode;
}> = ({ label, token, chain, onPick, value, note, aside }) => (
  <div className="p-3.5 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-1.5">
    <div className="flex items-center justify-between gap-3 text-xs text-[var(--text-tertiary)]">
      <span>{label}</span>
      {aside}
    </div>
    <div className="flex items-center gap-3">
      <div className="flex-1 min-w-0">{value}</div>
      <button
        type="button"
        onClick={onPick}
        aria-label={`${label}: ${token.symbol} on ${chain.name}. Change token`}
        className="shrink-0 max-w-[55%] min-h-11 pl-2 pr-2.5 flex items-center gap-2.5 rounded-xl bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] cursor-pointer transition-colors"
      >
        <span className="relative shrink-0 flex">
          <TokenIcon symbol={token.symbol} icon={token.icon} size="md" />
          <ChainIcon icon={chain.icon} name={chain.name} chainId={chain.id} size="xs" className="!absolute -bottom-0.5 -right-1" />
        </span>
        <span className="min-w-0 text-left leading-tight">
          <span className="block text-sm font-semibold text-[var(--text-primary)] truncate">{token.symbol}</span>
          <span className="block text-[11px] text-[var(--text-tertiary)] truncate">{chain.name}</span>
        </span>
        <ChevronDown className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]" />
      </button>
    </div>
    <div className="text-xs text-[var(--text-tertiary)] tabular-nums min-h-4">{note}</div>
  </div>
);

const Toggle: React.FC<{ on: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }> = ({ on, onClick, icon, children }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className={`tap inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
      on
        ? 'bg-[var(--primary-subtle)] border-[var(--primary)]/40 text-[var(--text-primary)]'
        : 'border-[var(--border-app)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
    }`}
  >
    {icon}
    {children}
  </button>
);

const Notice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="note" className="flex items-start gap-2 p-3 rounded-xl bg-[var(--warning-subtle)] text-xs text-[var(--text-primary)]">
    <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--warning)]" />
    <span>{children}</span>
  </div>
);

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-4 text-xs">
    <span className="text-[var(--text-tertiary)]">{label}</span>
    <span className="text-right text-[var(--text-primary)] tabular-nums">{children}</span>
  </div>
);

const QuoteRows: React.FC<{ quote: RelayQuote; to: RelayToken }> = ({ quote, to }) => {
  const { fees, originGas, details } = quote;
  const impact = details.totalImpact?.percent;
  const swapFee = Number(fees.swap?.usd || 0);
  return (
    <div className="space-y-2">
      <Row label="You receive at least">
        {displayUnits(BigInt(details.currencyOut.minimumAmount), to.decimals)} {to.symbol}
      </Row>
      <Row label="Network fee, from your wallet">{usd(originGas?.amountUsd)}</Row>
      <Row label="Delivery cost">{usd(fees.execution?.usd)}</Row>
      {swapFee !== 0 && <Row label={swapFee > 0 ? 'Swap gain' : 'Swap cost'}>{usd(swapFee)}</Row>}
      <Row label="Relay fee">{usd(fees.platform?.usd)}</Row>
      {impact && <Row label="Total price impact">{Number(impact).toFixed(2)}%</Row>}
      <Row label="Estimated time">{duration(details.timeEstimate)}</Row>
    </div>
  );
};

const ReviewLine: React.FC<{ label: string; amount: string; token: RelayToken; chain: RelayChain }> = ({ label, amount, token, chain }) => (
  <div className="flex items-center gap-3">
    <TokenIcon symbol={token.symbol} icon={token.icon} size="lg" />
    <div className="min-w-0">
      <div className="text-xs text-[var(--text-tertiary)]">
        {label} on {chain.name}
      </div>
      <div className="text-lg font-bold text-[var(--text-primary)] tabular-nums break-words">{amount}</div>
    </div>
  </div>
);

const STAGE_TEXT: Record<TradeStage, string> = {
  switching: 'Checking the price and your network',
  approving: 'Approve the token in your wallet',
  'approval-pending': 'Waiting for the approval to confirm',
  confirming: 'Confirm the transfer in your wallet',
  checking: 'Checking whether your transfer was sent. Do not send it again yet.',
  sent: 'Sent. Waiting for the funds to arrive.',
  refunding: 'The transfer could not be completed. Relay is retrying or refunding it.',
  success: 'Complete',
  refunded: 'Refunded to your wallet',
  failed: 'Failed',
};

const TradeProgress: React.FC<{ trade: RelayTrade; chains: RelayChain[] }> = ({ trade, chains }) => {
  const origin = chains.find((c) => c.id === trade.originChainId);
  const destination = chains.find((c) => c.id === trade.destinationChainId);
  const settled = isSettled(trade);
  const link = (href: string, text: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="tap-area inline-flex items-center gap-1 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
      {text} <ExternalLink className="w-3 h-3" />
    </a>
  );
  return (
    <div className="saydex-card-elevated rounded-2xl p-4 flex items-start gap-3" role="status">
      {trade.stage === 'success' ? (
        <CheckCircle2 className="w-5 h-5 shrink-0 text-[var(--success)]" />
      ) : settled ? (
        <XCircle className={`w-5 h-5 shrink-0 ${trade.stage === 'refunded' ? 'text-[var(--warning)]' : 'text-[var(--error)]'}`} />
      ) : (
        <Loader2 className="w-5 h-5 shrink-0 animate-spin text-[var(--primary)]" />
      )}
      <div className="flex-1 min-w-0 space-y-1 text-xs">
        <div className="text-sm font-semibold text-[var(--text-primary)] break-words">
          {trade.in.amount} {trade.in.symbol} on {origin?.name} to {trade.out.symbol} on {destination?.name}
        </div>
        <div className="text-[var(--text-secondary)]">{trade.message || STAGE_TEXT[trade.stage]}</div>
        {trade.requestId && !needsWallet(trade) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
            {trade.hash && origin?.explorerUrl && link(`${origin.explorerUrl}/tx/${trade.hash}`, 'Your transaction')}
            {trade.stage === 'success' && trade.destinationHash && trade.destinationHash !== trade.hash && destination?.explorerUrl &&
              link(`${destination.explorerUrl}/tx/${trade.destinationHash}`, 'Delivery')}
            {link(`https://relay.link/transaction/${trade.requestId}`, 'Transfer page')}
          </div>
        )}
      </div>
      {settled && (
        <button
          type="button"
          onClick={() => dismissTrade(trade.id)}
          aria-label="Dismiss"
          className="tap -m-1.5 p-2 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
