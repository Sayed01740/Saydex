import React, { useEffect, useState } from 'react';
import { Token } from '../../types';
import { formatRate, formatTokenPrice, formatUsdValue } from '../../utils/format';
import { useWallet } from '../../context/WalletContext';
import { useProtocol } from '../../context/ProtocolContext';
import { TokenIcon } from '../common/TokenIcon';
import { Button } from '../common/Button';
import { SwapReviewModal, SwapSettingsModal, TokenSelectorModal, WalletModal } from '../common/lazyModals';
import { getChainById } from '../../config/chains';
import { AlertCircle, AlertTriangle, ArrowDownUp, BarChart2, ChevronDown, Fuel, SlidersHorizontal } from 'lucide-react';
import { motion } from 'motion/react';
import { OnChainQuote, resolveToken, uniswapV3Service } from '../../services/uniswapV3Service';
import { getUniswapV3Deployment } from '../../config/uniswapV3Contracts';
import { LimitOrdersManager } from './LimitOrdersManager';
import { LimitOrder, limitOrdersService } from '../../services/limitOrdersService';
import { audioFeedback } from '../../utils/audioFeedback';
import { useExactBalance } from '../../hooks/useExactBalance';
import { ROUTE_NAME } from '../../config/brand';
import { POINTS } from '../../config/points';
import { useNetworkFee } from '../../hooks/useNetworkFee';
import { RelaySwapQuote, useRelaySwapQuote } from '../../hooks/useRelaySwapQuote';
import { useRelayTrades } from '../../hooks/useRelayTrades';
import { RelayChain, getRelayChains } from '../../services/relayService';
import { getTrades } from '../../services/relayTrades';
import { pickOffer } from '../../utils/bestSwap';
import { TradeProgress } from './BridgeCard';
import { RelaySwapReview } from './RelaySwapReview';
import { displayUnits, formatUnits, gasReserve, isZeroAddress, parseUnits, sameAddress, sameToken } from '../../utils/evm';

interface SwapCardProps {
  tokenIn: Token;
  tokenOut: Token;
  amountIn: string;
  onTokensChanged: (tokenIn: Token, tokenOut: Token) => void;
  onAmountInChanged: (amount: string) => void;
  onToggleChart?: () => void;
  isChartOpen?: boolean;
  /** The rate being quoted, or undefined when there is none. */
  onRateChanged?: (rate: number | undefined) => void;
  /** Opens a price target's pair and amount, switching network first when needed. */
  onReviewOrder: (order: LimitOrder) => void;
}

type QuoteState = { key: string; status: 'ready' | 'none' | 'error'; quote: OnChainQuote | null };

const REFRESH_MS = 15_000;

/** Long amounts step down in size, so a phone shows every digit. */
const amountSize = (value = '') =>
  value.length > 11 ? 'text-xl sm:text-2xl' : value.length > 8 ? 'text-lg min-[360px]:text-2xl sm:text-3xl' : 'text-3xl sm:text-4xl';

export const SwapCard: React.FC<SwapCardProps> = ({
  tokenIn,
  tokenOut,
  amountIn,
  onTokensChanged,
  onAmountInChanged,
  onToggleChart,
  isChartOpen = false,
  onRateChanged,
  onReviewOrder,
}) => {
  const { isConnected, isReadOnly, isRealExtensionConnected, address, selectedChain, isChainMismatch, detectedChainId, switchChain } = useWallet();
  const canSign = isConnected && isRealExtensionConnected && !isReadOnly && !!address;
  const { settings, addToast, tradeToken } = useProtocol();
  const chainId = selectedChain.id;
  const deployment = getUniswapV3Deployment(chainId);

  const [showDetails, setShowDetails] = useState(false);
  const [selectorTarget, setSelectorTarget] = useState<'in' | 'out' | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [flipTurns, setFlipTurns] = useState(0);
  const [reviewQuote, setReviewQuote] = useState<OnChainQuote | null>(null);
  const [relayReview, setRelayReview] = useState<RelaySwapQuote | null>(null);
  const [relayError, setRelayError] = useState('');
  const { trades, busy: relayBusy } = useRelayTrades();
  const [relayChains, setRelayChains] = useState<RelayChain[]>([]);
  useEffect(() => {
    if (trades.length) void getRelayChains().then(setRelayChains, () => undefined);
  }, [trades.length > 0]);

  const decimalsIn = deployment ? resolveToken(deployment, tokenIn).decimals : tokenIn.decimals;
  const decimalsOut = deployment ? resolveToken(deployment, tokenOut).decimals : tokenOut.decimals;
  const amount = parseUnits(amountIn, decimalsIn);
  const hasAmount = Boolean(amount && amount > 0n);
  const amountNumber = parseFloat(amountIn) || 0;

  // ---- Quote. It only counts for the exact network, pair and amount it was fetched for.
  const quoteKey = [chainId, tokenIn.address, tokenIn.chainId, tokenOut.address, tokenOut.chainId, amountIn].join('|');
  const [quoteState, setQuoteState] = useState<QuoteState | null>(null);
  const current = quoteState?.key === quoteKey ? quoteState : null;
  const uniswapQuote = current?.quote ?? null;

  useEffect(() => {
    if (!deployment || !hasAmount) return;
    let cancelled = false;
    const load = async () => {
      try {
        const result = await uniswapV3Service.getQuote(chainId, tokenIn, tokenOut, amountIn);
        if (!cancelled) setQuoteState({ key: quoteKey, status: result ? 'ready' : 'none', quote: result });
      } catch (e) {
        console.warn('Could not get a quote:', e);
        if (!cancelled) setQuoteState({ key: quoteKey, status: 'error', quote: null });
      }
    };
    const first = setTimeout(load, 350);
    const repeat = setInterval(() => !document.hidden && void load(), REFRESH_MS);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(repeat);
    };
  }, [quoteKey]);

  const uniswapFee = useNetworkFee(chainId, uniswapQuote?.gasUnits || 180_000);

  // ---- Relay's price for the same swap. Wrapping is always 1 to 1, so there is nothing to compare.
  const isWrap = Boolean(deployment) && sameAddress(resolveToken(deployment!, tokenIn).address, resolveToken(deployment!, tokenOut).address);
  const { quote: relayQuote, isLoading: isRelayLoading } = useRelaySwapQuote({
    enabled:
      Boolean(deployment) && hasAmount && !isWrap && !selectedChain.testnet &&
      tokenIn.chainId === chainId && tokenOut.chainId === chainId,
    paused: relayBusy || reviewQuote !== null || relayReview !== null,
    tokenIn,
    tokenOut,
    amountText: amountIn,
    user: isConnected ? address || undefined : undefined,
    slippagePercent: settings.slippageTolerance,
  });
  const relayOut = relayQuote?.data.details.currencyOut;
  const relayOutNumber = relayOut ? Number(formatUnits(BigInt(relayOut.amount), relayQuote!.request.to.decimals)) : 0;
  const uniswapOutNumber = uniswapQuote ? Number(formatUnits(uniswapQuote.amountOut, decimalsOut)) : 0;
  const relayGas = relayQuote?.data.originGas;
  // When Relay does not say what the network fee is, count the same as for Uniswap, so it gets no head start.
  const relayGasUsd = relayGas?.amountUsd ? Number(relayGas.amountUsd) : uniswapFee.gasCostUSD;
  const outPrice = relayOutNumber > 0 && Number(relayOut?.amountUsd) > 0 ? Number(relayOut!.amountUsd) / relayOutNumber : tokenOut.priceUSD || 0;
  const offers = pickOffer(
    uniswapQuote && { out: uniswapOutNumber, gasUsd: uniswapFee.gasCostUSD },
    relayQuote && { out: relayOutNumber, gasUsd: relayGasUsd },
    outPrice
  );
  const viaRelay = offers.best === 'relay' ? relayQuote : null;
  const quote = viaRelay ? null : uniswapQuote;
  const hasPrice = Boolean(quote || viaRelay);
  // Without a Uniswap price, wait for Relay before saying there is no route.
  const isQuoting = Boolean(deployment) && hasAmount && !hasPrice && (!current || isRelayLoading);
  const relayLoss = viaRelay && viaRelay.data.details.totalImpact?.percent ? Math.max(0, -Number(viaRelay.data.details.totalImpact.percent)) : null;

  const amountOutNumber = viaRelay ? relayOutNumber : uniswapOutNumber;
  const amountOutText = viaRelay
    ? displayUnits(BigInt(relayOut!.amount), viaRelay.request.to.decimals)
    : quote
      ? displayUnits(quote.amountOut, decimalsOut)
      : '';
  const rate = hasPrice && amountNumber > 0 ? amountOutNumber / amountNumber : 0;
  useEffect(() => onRateChanged?.(rate || undefined), [rate]);

  const relayFeeText = relayGas?.amountUsd ? (relayGasUsd < 0.01 ? '<$0.01' : `$${relayGasUsd.toFixed(2)}`) : 'unknown';
  const feeText = viaRelay ? relayFeeText : uniswapFee.formattedUSD;

  // ---- Balances
  const inBalance = useExactBalance(chainId, isConnected ? tokenIn : undefined, address);
  const outBalance = useExactBalance(chainId, isConnected ? tokenOut : undefined, address);
  const isInsufficient = inBalance.balance !== null && amount !== null && amount > inBalance.balance;
  const lacksGas =
    viaRelay !== null && isZeroAddress(tokenIn.address) && decimalsIn === 18 &&
    inBalance.balance !== null && amount !== null && amount + BigInt(relayGas?.amount || 0) > inBalance.balance;
  // Both prices are needed to pick the better one. Relay gets a few seconds at most.
  const isComparing = hasPrice && isRelayLoading;

  const handleAmountChange = (value: string) => {
    const clean = value.replace(',', '.');
    if (/^\d*\.?\d*$/.test(clean)) onAmountInChanged(clean);
  };

  const handleMax = async () => {
    audioFeedback.playClick();
    let spendable = inBalance.balance ?? 0n;
    if (isZeroAddress(tokenIn.address) || sameAddress(tokenIn.address, deployment?.nativeErc20)) {
      try {
        const reserve = await gasReserve(chainId, 300_000n);
        spendable -= decimalsIn < 18 ? reserve / 10n ** BigInt(18 - decimalsIn) + 1n : reserve;
      } catch (e: any) {
        addToast({ type: 'error', title: 'Could not work out the maximum', description: e?.message });
        return;
      }
      if (spendable <= 0n) {
        addToast({ type: 'info', title: 'Balance too small', description: `All of this ${tokenIn.symbol} is needed for the network fee.` });
        return;
      }
    }
    onAmountInChanged(formatUnits(spendable, decimalsIn));
  };

  // ---- Pair
  const handleFlip = () => {
    audioFeedback.playFlip();
    setFlipTurns((n) => n + 1);
    onTokensChanged(tokenOut, tokenIn);
    if (amountOutText) onAmountInChanged(amountOutText);
  };

  const handleSelectToken = (selected: Token) => {
    audioFeedback.playClick();
    if (selected.chainId !== chainId) {
      tradeToken(selected);
      return;
    }
    if (selectorTarget === 'in') onTokensChanged(selected, sameToken(selected, tokenOut) ? tokenIn : tokenOut);
    else onTokensChanged(sameToken(selected, tokenIn) ? tokenOut : tokenIn, selected);
  };

  // ---- Price targets
  const [tradeMode, setTradeMode] = useState<'swap' | 'limit'>('swap');
  const [targetPrice, setTargetPrice] = useState('');
  const [expiryDays, setExpiryDays] = useState(7);
  const [fillingOrder, setFillingOrder] = useState<LimitOrder | null>(null);
  // A target typed for one token means nothing for another.
  useEffect(() => setTargetPrice(''), [tokenIn.address, tokenIn.chainId]);

  useEffect(() => {
    let known: Map<string, string> | null = null;
    return limitOrdersService.subscribe((orders) => {
      if (known) {
        for (const o of orders) {
          if (o.status === 'READY' && known.get(o.id) === 'OPEN') {
            addToast({
              type: 'success',
              title: `${o.tokenIn.symbol} reached your target`,
              description: 'Open the Limit tab to review and confirm the swap.',
            });
          }
        }
      }
      known = new Map(orders.map((o) => [o.id, o.status]));
    });
  }, []);

  const target = parseFloat(targetPrice) || 0;
  const marketPrice = tokenIn.priceUSD || 0;
  const condition: 'gte' | 'lte' = target >= marketPrice ? 'gte' : 'lte';
  const canSetTarget = hasAmount && target > 0 && marketPrice > 0 && target !== marketPrice && Boolean(deployment);
  const presetPrice = (change: number) => String(Number((marketPrice * change).toPrecision(6)));

  const handleSetTarget = () => {
    if (!canSetTarget || !address) return;
    limitOrdersService.createLimitOrder({
      userAddress: address,
      chainId,
      tokenIn,
      tokenOut,
      amountIn,
      targetPrice: target,
      currentPriceAtCreation: marketPrice,
      condition,
      expiresAt: expiryDays > 0 ? Date.now() + expiryDays * 86_400_000 : 0,
    });
    setTargetPrice('');
    addToast({ type: 'success', title: 'Price target saved', description: `Saydex watches ${tokenIn.symbol} while this page is open.` });
  };

  const handleReviewOrder = (order: LimitOrder) => {
    setFillingOrder(order);
    setTradeMode('swap');
    onReviewOrder(order);
  };

  const handleSwapCompleted = (done: OnChainQuote, hash: string) => {
    const o = fillingOrder;
    if (
      o &&
      o.chainId === done.chainId &&
      sameToken(o.tokenIn, done.tokenIn) &&
      sameToken(o.tokenOut, done.tokenOut) &&
      parseUnits(o.amountIn, o.tokenIn.decimals) === done.amountIn
    ) {
      limitOrdersService.markFilled(o.id, hash);
    }
    setFillingOrder(null);
    onAmountInChanged('');
    void inBalance.refresh();
    void outBalance.refresh();
  };

  // A price target counts as done once the Relay trade it started has gone through.
  const [relayOrder, setRelayOrder] = useState<{ tradeId: string; orderId: string } | null>(null);
  useEffect(() => {
    const trade = relayOrder && trades.find((t) => t.id === relayOrder.tradeId);
    if (!trade || trade.stage !== 'success' || !trade.hash) return;
    limitOrdersService.markFilled(relayOrder.orderId, trade.hash);
    setRelayOrder(null);
  }, [trades, relayOrder]);
  const settledTrades = trades.filter((t) => t.stage === 'success' || t.stage === 'refunded').length;
  useEffect(() => {
    if (!settledTrades) return;
    void inBalance.refresh();
    void outBalance.refresh();
  }, [settledTrades]);

  const handleRelaySent = ({ request }: RelaySwapQuote) => {
    const o = fillingOrder;
    const trade = getTrades()[0];
    if (
      o && trade &&
      o.chainId === request.from.chainId &&
      sameAddress(o.tokenIn.address, request.from.address) &&
      sameAddress(o.tokenOut.address, request.to.address) &&
      parseUnits(o.amountIn, request.from.decimals) === request.amount
    ) {
      setRelayOrder({ tradeId: trade.id, orderId: o.id });
    }
    setFillingOrder(null);
    onAmountInChanged('');
  };
  useEffect(() => {
    if (amountIn) setRelayError('');
  }, [quoteKey]);

  const verb = quote?.kind === 'wrap' ? 'Wrap' : quote?.kind === 'unwrap' ? 'Unwrap' : 'Swap';
  const impact = quote?.priceImpact ?? null;
  const highImpact = quote?.kind === 'swap' && impact !== null && impact >= 3;

  const balanceText = (value: bigint | null, decimals: number) => (value === null ? '—' : displayUnits(value, decimals, 4));
  const TokenButton = ({ token, side }: { token: Token; side: 'in' | 'out' }) => (
    <button
      type="button"
      onClick={() => setSelectorTarget(side)}
      className="tap flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] hover:border-[var(--border-strong)] transition cursor-pointer shadow-xs shrink-0"
    >
      <TokenIcon symbol={token.symbol} icon={token.icon} size="sm" />
      <span className="font-bold text-sm tracking-tight text-[var(--text-primary)]">{token.symbol}</span>
      <ChevronDown className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
    </button>
  );

  return (
    <>
      <div className="relative w-full max-w-[30rem] mx-auto">
        {trades.length > 0 && relayChains.length > 0 && (
          <div className="space-y-3 mb-3">
            {trades.map((trade) => <TradeProgress key={trade.id} trade={trade} chains={relayChains} />)}
          </div>
        )}
        <div className="glow-card relative w-full bg-[var(--bg-surface)] border border-[var(--border-app)] rounded-2xl p-4 sm:p-5 shadow-2xl">
          <div className="flex items-center justify-between mb-3 px-1">
            <div className="flex items-center gap-1">
              {(['swap', 'limit'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={tradeMode === mode}
                  onClick={() => setTradeMode(mode)}
                  className={`tap px-3 py-1.5 rounded-xl text-base font-bold transition cursor-pointer ${
                    tradeMode === mode ? 'text-[var(--text-primary)]' : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  {mode === 'swap' ? 'Swap' : 'Limit'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              {onToggleChart && (
                <button
                  onClick={onToggleChart}
                  className={`tap p-2 rounded-xl transition cursor-pointer ${
                    isChartOpen
                      ? 'text-[var(--primary)] bg-[var(--primary-subtle)]'
                      : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                  title="Toggle Price Chart"
                  aria-label="Toggle price chart"
                  aria-pressed={isChartOpen}
                >
                  <BarChart2 className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() => setIsSettingsOpen(true)}
                className="tap p-2 rounded-xl text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
                title="Trade Settings"
                aria-label="Trade settings"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            </div>
          </div>

          {isChainMismatch && detectedChainId && (
            <div className="mb-3 p-2.5 rounded-xl bg-[var(--warning)]/10 border border-[var(--warning)]/30 flex items-center justify-between gap-2 text-xs text-[var(--text-primary)]">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertCircle className="w-4 h-4 text-[var(--warning)] shrink-0" />
                <span className="truncate">
                  Wallet on <strong>{getChainById(detectedChainId).shortName || `#${detectedChainId}`}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => switchChain(chainId)}
                className="tap px-2 py-1 rounded bg-amber-500 text-black font-semibold text-[11px] hover:bg-amber-400 cursor-pointer transition-colors shrink-0"
              >
                Switch to {selectedChain.shortName}
              </button>
            </div>
          )}

          {/* Sell */}
          <div className="bg-[var(--bg-subtle)] border border-[var(--border-app)] hover:border-[var(--border-strong)] focus-within:border-[var(--primary)]/50 rounded-2xl p-4 transition">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mb-2">
              <span className="font-medium">Sell</span>
              {isConnected && (
                <div className="flex items-center gap-1.5 text-[var(--text-tertiary)] tabular-nums">
                  <span>{balanceText(inBalance.balance, decimalsIn)} {tokenIn.symbol}</span>
                  {inBalance.balance !== null && inBalance.balance > 0n && (
                    <button type="button" onClick={handleMax} className="tap-area text-[var(--primary)] hover:underline font-bold cursor-pointer text-[11px]">
                      Max
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3">
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                aria-label={`Amount of ${tokenIn.symbol} to sell`}
                value={amountIn}
                onChange={(e) => handleAmountChange(e.target.value)}
                className={`w-full min-w-0 bg-transparent ${amountSize(amountIn)} font-medium tracking-tight text-[var(--text-primary)] placeholder-[var(--text-disabled)] focus:outline-none tabular-nums`}
              />
              <TokenButton token={tokenIn} side="in" />
            </div>
            <div className="mt-2 text-xs text-[var(--text-tertiary)] tabular-nums">
              {selectedChain.testnet ? 'Test token, no real value' : formatUsdValue(amountNumber, tokenIn.priceUSD)}
            </div>
          </div>

          <div className="flex justify-center -my-3.5 relative z-10">
            <motion.button
              onClick={handleFlip}
              animate={{ rotate: flipTurns * 180 }}
              whileTap={{ scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 380, damping: 26 }}
              className="w-10 h-10 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] hover:border-[var(--primary)] text-[var(--text-secondary)] hover:text-[var(--primary)] flex items-center justify-center shadow-md transition-colors cursor-pointer"
              title="Invert swap direction"
              aria-label="Invert swap direction"
            >
              <ArrowDownUp className="w-4 h-4" />
            </motion.button>
          </div>

          {/* Buy */}
          <div className="bg-[var(--bg-subtle)] border border-[var(--border-app)] hover:border-[var(--border-strong)] rounded-2xl p-4 transition">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mb-2">
              <span className="font-medium">Buy</span>
              {isConnected && (
                <div className="text-[var(--text-tertiary)] tabular-nums">
                  {balanceText(outBalance.balance, decimalsOut)} {tokenOut.symbol}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className={`w-full min-w-0 min-h-10 ${amountSize(amountOutText)} font-medium tracking-tight text-[var(--text-primary)] select-all truncate flex items-center gap-2 tabular-nums`}>
                {isQuoting ? (
                  <div className="h-9 w-44 max-w-full rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] shimmer-wave" />
                ) : hasPrice ? (
                  amountOutText
                ) : hasAmount ? (
                  '—'
                ) : (
                  '0'
                )}
              </div>
              <TokenButton token={tokenOut} side="out" />
            </div>
            <div className="mt-2 text-xs text-[var(--text-tertiary)] tabular-nums">
              {selectedChain.testnet ? 'Test token, no real value' : hasPrice ? formatUsdValue(amountOutNumber, tokenOut.priceUSD) : '\u00a0'}
            </div>
          </div>

          {tradeMode === 'limit' && (
            <div className="my-3 p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[var(--text-primary)]">When 1 {tokenIn.symbol} is worth</span>
                <div className="flex items-center gap-1">
                  {[
                    { label: '-5%', change: 0.95 },
                    { label: '+1%', change: 1.01 },
                    { label: '+5%', change: 1.05 },
                    { label: '+10%', change: 1.1 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={marketPrice <= 0}
                      onClick={() => setTargetPrice(presetPrice(preset.change))}
                      className="tap px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] hover:border-[var(--primary)] text-[var(--text-secondary)] hover:text-[var(--primary)] transition cursor-pointer disabled:opacity-50"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-tertiary)]">$</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-label={`Target price of ${tokenIn.symbol} in dollars`}
                    value={targetPrice}
                    onChange={(e) => {
                      const clean = e.target.value.replace(',', '.');
                      if (/^\d*\.?\d*$/.test(clean)) setTargetPrice(clean);
                    }}
                    placeholder="Price in dollars"
                    className="tap w-full pl-6 pr-3 py-2 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] focus:border-[var(--primary)] text-sm font-bold tabular-nums text-[var(--text-primary)] outline-none"
                  />
                </div>
                <select
                  value={expiryDays}
                  aria-label="Stop watching after"
                  onChange={(e) => setExpiryDays(parseInt(e.target.value, 10))}
                  className="tap px-3 py-2 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer focus:outline-none"
                >
                  <option value={1}>1 day</option>
                  <option value={7}>1 week</option>
                  <option value={30}>1 month</option>
                  <option value={0}>No end</option>
                </select>
              </div>

              <p className="text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                {marketPrice > 0 ? `Now ${formatTokenPrice(marketPrice)}. ` : ''}
                {target > 0 && marketPrice > 0 && target !== marketPrice
                  ? `You are told when it is ${condition === 'gte' ? 'at or above' : 'at or below'} ${formatTokenPrice(target)}. `
                  : ''}
                This is not an automatic order. Saydex watches the price while this page is open, then you confirm the swap yourself.
              </p>
            </div>
          )}

          {tradeMode === 'swap' && hasAmount && deployment && (
            <div className="my-2.5 px-1">
              <button
                type="button"
                onClick={() => setShowDetails(!showDetails)}
                aria-expanded={showDetails}
                className="tap w-full flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1 transition-colors cursor-pointer select-none"
              >
                <span className="text-[12px] tabular-nums text-left min-w-0">
                  {hasPrice
                    ? `1 ${tokenIn.symbol} = ${formatRate(rate)} ${tokenOut.symbol}`
                    : isQuoting
                      ? 'Looking for the best price'
                      : current?.status === 'error'
                        ? 'The network did not answer. Trying again'
                        : 'No route for this pair and amount'}
                </span>
                <span className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)] shrink-0">
                  <Fuel className="w-3.5 h-3.5 text-[var(--primary)]" aria-label="Network fee" />
                  <span className="tabular-nums">{feeText}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${showDetails ? 'rotate-180' : ''}`} />
                </span>
              </button>

              {showDetails && hasPrice && (
                <div className="mt-2 p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-2 text-xs animate-in fade-in duration-150">
                  {(quote
                    ? [
                        ...(quote.kind === 'swap'
                          ? [
                              ['Price impact', impact === null ? 'Unknown' : impact < 0.01 ? 'Under 0.01%' : `${impact.toFixed(2)}%`],
                              ['Slippage limit', `${settings.slippageTolerance}%`],
                              ['Pool fee', quote.route.fees.map((f) => `${f / 10_000}%`).join(' + ')],
                            ]
                          : []),
                        ['Network fee', `about ${feeText}`],
                        ['Route', quote.kind === 'swap' ? `${ROUTE_NAME}, ${quote.route.fees.length === 1 ? '1 pool' : `${quote.route.fees.length} pools`}` : 'Wrapped coin contract, 1 to 1'],
                        ...(quote.kind === 'swap' && !selectedChain.testnet ? [['Points', 'None on this route']] : []),
                      ]
                    : [
                        ['Cost with all fees', relayLoss === null ? 'Unknown' : relayLoss < 0.01 ? 'Under 0.01%' : `${relayLoss.toFixed(2)}%`],
                        ['Slippage limit', `${settings.slippageTolerance}%`],
                        ['Network fee', `about ${feeText}`],
                        ['Route', 'Relay'],
                        ['Points', `${POINTS.swap} for each $1`],
                      ]
                  ).map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-3">
                      <span className="text-[var(--text-tertiary)]">{label}</span>
                      <span className="tabular-nums text-[var(--text-primary)] font-medium text-right">{value}</span>
                    </div>
                  ))}
                  {!isWrap && !selectedChain.testnet && (
                    <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                      <span className="block text-[var(--text-tertiary)]">{outPrice > 0 ? 'You keep, after the network fee' : 'You receive, before the network fee'}</span>
                      {(
                        [
                          ['uniswap', ROUTE_NAME, offers.uniswapNet, !current],
                          ['relay', 'Relay', offers.relayNet, isRelayLoading],
                        ] as [string, string, number | null, boolean][]
                      ).map(([id, name, net, loading]) => (
                        <div key={id} className="flex items-center justify-between gap-3">
                          <span className="text-[var(--text-primary)]">
                            {name}
                            {offers.best === id && <span className="ml-1.5 text-[11px] font-semibold text-[var(--success)]">Chosen</span>}
                          </span>
                          <span className="tabular-nums text-[var(--text-primary)] font-medium text-right">
                            {net === null ? (loading ? 'Checking' : 'No price') : net <= 0 ? 'Less than the fee' : `${net.toLocaleString('en-US', { maximumSignificantDigits: 7 })} ${tokenOut.symbol}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {relayLoss !== null && relayLoss >= 5 && (
                <div role="alert" className="mt-2 p-2.5 rounded-xl bg-[var(--error-subtle)] border border-[var(--error)]/40 flex items-start gap-2 text-xs text-[var(--text-primary)]">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--error)]" />
                  <span>This is the best price found, but you lose about {relayLoss.toFixed(1)}% of the value, fees included.</span>
                </div>
              )}

              {highImpact && (
                <div role="alert" className="mt-2 p-2.5 rounded-xl bg-[var(--error-subtle)] border border-[var(--error)]/40 flex items-start gap-2 text-xs text-[var(--text-primary)]">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--error)]" />
                  <span>The pool is small for this amount. You lose about {impact!.toFixed(1)}% on the price. Try a smaller amount.</span>
                </div>
              )}
            </div>
          )}

          {relayError && <p role="alert" className="mt-2 px-1 text-xs text-[var(--error)]">{relayError}</p>}

          {!deployment ? (
            <div className="mt-3 space-y-2">
              <p className="text-xs text-[var(--text-secondary)] px-1">Swaps inside {selectedChain.name} are not available here. The Bridge tab can still trade on many networks.</p>
              <Button variant="primary" size="lg" fullWidth onClick={() => window.dispatchEvent(new CustomEvent('saydex_trade_tab', { detail: 'bridge' }))}>
                Open Bridge
              </Button>
            </div>
          ) : !isConnected ? (
            <Button variant="primary" size="lg" fullWidth onClick={() => setIsWalletModalOpen(true)} className="mt-2">
              Connect Wallet
            </Button>
          ) : !canSign ? (
            <Button variant="secondary" size="lg" fullWidth onClick={() => setIsWalletModalOpen(true)} className="mt-2">
              Connect a wallet that can sign
            </Button>
          ) : tradeMode === 'limit' ? (
            <Button variant="primary" size="lg" fullWidth disabled={!canSetTarget} onClick={handleSetTarget} className="mt-2">
              {marketPrice <= 0 ? 'No market price for this token' : !hasAmount ? 'Enter an amount' : 'Watch this price'}
            </Button>
          ) : (
            <Button
              variant={isInsufficient ? 'secondary' : 'primary'}
              size="lg"
              fullWidth
              disabled={!hasPrice || isInsufficient || lacksGas || relayBusy || isComparing}
              onClick={() => {
                setRelayError('');
                if (viaRelay) setRelayReview(viaRelay);
                else if (quote) setReviewQuote(quote);
              }}
              className="mt-2"
            >
              {!hasAmount
                ? 'Enter an amount'
                : isInsufficient
                  ? `Not enough ${tokenIn.symbol}`
                  : lacksGas
                    ? `Not enough ${tokenIn.symbol} for the network fee`
                    : relayBusy
                      ? 'Finish the swap in your wallet'
                      : isComparing
                        ? 'Comparing prices'
                        : hasPrice
                          ? verb
                          : isQuoting
                            ? 'Getting a price'
                            : current?.status === 'error'
                              ? 'Trying again'
                              : 'No route for this pair'}
            </Button>
          )}
        </div>
      </div>

      {tradeMode === 'limit' && (
        <div className="w-full max-w-[30rem] mx-auto mt-4">
          <LimitOrdersManager owner={address} onReview={handleReviewOrder} />
        </div>
      )}

      <TokenSelectorModal
        isOpen={selectorTarget !== null}
        onClose={() => setSelectorTarget(null)}
        onSelectToken={handleSelectToken}
        selectedToken={selectorTarget === 'in' ? tokenIn : tokenOut}
      />
      <SwapSettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
      {reviewQuote && (
        <SwapReviewModal
          isOpen
          quote={reviewQuote}
          networkFeeText={uniswapFee.formattedUSD}
          onClose={() => setReviewQuote(null)}
          onSwapCompleted={(hash: string) => handleSwapCompleted(reviewQuote, hash)}
        />
      )}
      {relayReview && (
        <RelaySwapReview
          quote={relayReview}
          networkFeeText={relayFeeText}
          onClose={() => setRelayReview(null)}
          onSent={() => handleRelaySent(relayReview)}
          onError={setRelayError}
        />
      )}
      <WalletModal isOpen={isWalletModalOpen} onClose={() => setIsWalletModalOpen(false)} />
    </>
  );
};
