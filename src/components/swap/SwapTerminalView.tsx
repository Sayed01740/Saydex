import React, { Suspense, lazy, useState, useEffect } from 'react';
import { useProtocol } from '../../context/ProtocolContext';
import { useWallet } from '../../context/WalletContext';
import { Chain, Token } from '../../types';
import { SwapCard } from './SwapCard';
import { SendCard } from './SendCard';
import { BridgeCard } from './BridgeCard';
import { Web3AuthModal } from '../common/lazyModals';
import { ArrowLeftRight, Send, Layers } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { getUniswapV3Deployment } from '../../config/uniswapV3Contracts';
import { swapsThroughRelay } from '../../config/chains';
import { takePendingTradeTab } from '../../utils/tradeTab';
import { livePriceService } from '../../services/livePriceService';
import { LimitOrder } from '../../services/limitOrdersService';
import { ZERO_ADDRESS, isZeroAddress, sameAddress, sameToken } from '../../utils/evm';

const PriceChart = lazy(() => import('./PriceChart').then((m) => ({ default: m.PriceChart })));

const isNetworkCoin = (t: Token) =>
  isZeroAddress(t.address) || sameAddress(t.address, getUniswapV3Deployment(t.chainId)?.nativeErc20 || 'none');

/** The network's coin and its main dollar token, both decided by address. */
function defaultPair(tokens: Token[], chain: Chain): [Token, Token] {
  const listed = tokens.filter((t) => t.chainId === chain.id);
  const coin: Token = listed.find(isNetworkCoin) || {
    address: ZERO_ADDRESS,
    chainId: chain.id,
    symbol: chain.nativeCurrency.symbol,
    name: chain.nativeCurrency.name,
    decimals: chain.nativeCurrency.decimals || 18,
    priceUSD: 0,
    change24h: 0,
    icon: chain.icon,
    isVerified: true,
    isPopular: true,
  };
  const stable = getUniswapV3Deployment(chain.id)?.defaultStablecoinAddress;
  const others = listed.filter((t) => !sameToken(t, coin));
  return [coin, (stable && others.find((t) => sameAddress(t.address, stable))) || others[0] || coin];
}

export const SwapTerminalView: React.FC = () => {
  const { tokens, targetTradeToken, clearTradeToken } = useProtocol();
  const { selectedChain, switchChain } = useWallet();
  const [[tokenIn, tokenOut], setPair] = useState<[Token, Token]>(() => defaultPair(tokens, selectedChain));
  const [amountIn, setAmountIn] = useState<string>('1.0');
  // Laptops have room for the chart beside the card; phones open it on demand.
  const [isChartOpen, setIsChartOpen] = useState(() => window.matchMedia('(min-width: 1024px)').matches);

  // Each network starts with its own coin and main dollar token.
  useEffect(() => setPair(defaultPair(tokens, selectedChain)), [selectedChain.id]);

  // Open the token picked in Explore or search. This must stay below the network effect,
  // which resets the pair to the network's defaults on mount and on every switch.
  useEffect(() => {
    if (!targetTradeToken || targetTradeToken.chainId !== selectedChain.id) return;
    const picked = targetTradeToken;
    const other = tokens.find((t) => t.chainId === picked.chainId && !sameToken(t, picked));
    setPair(([a, b]) => {
      // The network's own coin is what people pay with, so it goes on the Sell side.
      if (isNetworkCoin(picked)) return [picked, sameToken(b, picked) && other ? other : b];
      return [sameToken(a, picked) && other ? other : a, picked];
    });
    setTradeHubMode('swap');
    // Used once, so it does not come back on a later visit or network switch.
    clearTradeToken();
  }, [targetTradeToken, selectedChain.id]);

  // A price target to swap now. It waits here until its network is the selected one.
  const [pendingOrder, setPendingOrder] = useState<LimitOrder | null>(null);
  useEffect(() => {
    if (!pendingOrder || pendingOrder.chainId !== selectedChain.id) return;
    setPair([pendingOrder.tokenIn, pendingOrder.tokenOut]);
    setAmountIn(pendingOrder.amountIn);
    setPendingOrder(null);
  }, [pendingOrder, selectedChain.id]);
  const handleReviewOrder = (order: LimitOrder) => {
    setPendingOrder(order);
    if (order.chainId !== selectedChain.id) void switchChain(order.chainId);
  };

  // Keep prices current. The token itself never changes here.
  useEffect(() => {
    setPair((pair) => {
      const next = pair.map((token) => {
        const live = livePriceService.getCachedPrice(token);
        return live && live.priceUSD > 0 && live.priceUSD !== token.priceUSD
          ? { ...token, priceUSD: live.priceUSD, change24h: live.change24h || token.change24h }
          : token;
      }) as [Token, Token];
      return next[0] === pair[0] && next[1] === pair[1] ? pair : next;
    });
  }, [tokens, tokenIn.address, tokenOut.address, selectedChain.id]);

  // Settings Modal & Trade Hub Mode state
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [tradeHubMode, setTradeHubMode] = useState<'swap' | 'send' | 'bridge'>('swap');
  const [currentSwapRate, setCurrentSwapRate] = useState<number | undefined>(undefined);

  useEffect(() => {
    const handler = () => {
      const tab = takePendingTradeTab();
      if (tab) setTradeHubMode(tab);
    };
    // Pick up a request made while this page was still loading.
    handler();
    window.addEventListener('saydex_trade_tab', handler);
    return () => window.removeEventListener('saydex_trade_tab', handler);
  }, []);

  const relaySwap = swapsThroughRelay(selectedChain.id);

  const hubTabs = [
    { id: 'swap', label: 'Swap', icon: ArrowLeftRight },
    { id: 'send', label: 'Send', icon: Send },
    { id: 'bridge', label: 'Bridge', icon: Layers },
  ] as const;

  return (
    <div className="pb-16 pt-4 sm:pt-8">
      {/* Primary Swap Terminal Layout */}
      <div id="swap-terminal-section" className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 scroll-mt-24">
        {/* Interactive Chart + Trade Hub Card Grid */}
        <div className="flex flex-col lg:flex-row items-start justify-center gap-6">
          {/* Left: Interactive Price Chart (Collapsible/Responsive) */}
          <AnimatePresence>
            {isChartOpen && tradeHubMode === 'swap' && !relaySwap && (
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.25 }}
                className="w-full lg:flex-1 min-w-0"
              >
                <Suspense fallback={<div className="h-[420px] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-app)] shimmer-wave" />}>
                  <PriceChart
                    tokenIn={tokenIn}
                    tokenOut={tokenOut}
                    liveRate={currentSwapRate}
                  />
                </Suspense>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Center: Unified Trade Hub (Swap | Send | Bridge) */}
          <div id="swap-card-container" className="w-full max-w-[30rem] shrink-0 mx-auto scroll-mt-24 space-y-3">
            {/* Segmented Mode Switcher */}
            <div className="grid grid-cols-3 p-1 rounded-full saydex-glass-panel shadow-xs">
              {hubTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = tradeHubMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setTradeHubMode(tab.id)}
                    className={`relative min-h-[40px] px-3 rounded-full text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                      isActive
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="trade-hub-mode-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)] shadow-xs"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1.5">
                      <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-[var(--primary)]' : ''}`} />
                      {tab.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Keyed by tab, so the new panel shows at once instead of waiting for the old one to leave. */}
            <React.Fragment key={tradeHubMode}>
              {tradeHubMode === 'swap' ? (
                <motion.div
                  key="hub-swap"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.15 }}
                >
                  {relaySwap ? (
                    // The pair still belongs to the last network for one render after a switch.
                    tokenIn.chainId === selectedChain.id && (
                      <BridgeCard
                        key={`${tokenIn.chainId}:${tokenIn.address}:${tokenOut.address}`}
                        swap={[tokenIn, tokenOut]}
                        onOpenAuth={() => setIsAuthModalOpen(true)}
                      />
                    )
                  ) : (
                  <SwapCard
                    tokenIn={tokenIn}
                    tokenOut={tokenOut}
                    amountIn={amountIn}
                    isChartOpen={isChartOpen}
                    onToggleChart={() => setIsChartOpen(!isChartOpen)}
                    onAmountInChanged={setAmountIn}
                    onRateChanged={setCurrentSwapRate}
                    onTokensChanged={(a, b) => setPair([a, b])}
                    onReviewOrder={handleReviewOrder}
                  />
                  )}
                </motion.div>
              ) : tradeHubMode === 'send' ? (
                <SendCard key="hub-send" onOpenAuth={() => setIsAuthModalOpen(true)} />
              ) : (
                <BridgeCard key="hub-bridge" onOpenAuth={() => setIsAuthModalOpen(true)} />
              )}
            </React.Fragment>
          </div>
        </div>
      </div>

      {/* Web3 Auth Modal for Send/Bridge */}
      <Web3AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
      />
    </div>
  );
};
