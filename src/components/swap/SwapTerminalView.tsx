import React, { Suspense, lazy, useState, useEffect } from 'react';
import { useProtocol } from '../../context/ProtocolContext';
import { useWallet } from '../../context/WalletContext';
import { Token } from '../../types';
import { SwapCard } from './SwapCard';
import { SendCard } from './SendCard';
import { BridgeCard } from './BridgeCard';
import { Web3AuthModal } from '../common/lazyModals';
import { ArrowLeftRight, Send, Layers } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { getUniswapV3Deployment } from '../../config/uniswapV3Contracts';
import { takePendingTradeTab } from '../../utils/tradeTab';
import { livePriceService } from '../../services/livePriceService';

const PriceChart = lazy(() => import('./PriceChart').then((m) => ({ default: m.PriceChart })));

export const SwapTerminalView: React.FC = () => {
  const { tokens, settings, targetTradeToken, clearTradeToken } = useProtocol();
  const { selectedChain } = useWallet();
  const [tokenIn, setTokenIn] = useState<Token>(() => tokens.find((t) => t.chainId === selectedChain.id) || tokens[0]);
  const [tokenOut, setTokenOut] = useState<Token>(() => tokens.find((t) => t.chainId === selectedChain.id && t.symbol === 'USDC') || tokens[1]);
  const [amountIn, setAmountIn] = useState<string>('1.0');
  // Laptops have room for the chart beside the card; phones open it on demand.
  const [isChartOpen, setIsChartOpen] = useState(() => window.matchMedia('(min-width: 1024px)').matches);

  // Automatically synchronize tokenIn and tokenOut whenever the active network / chain changes
  useEffect(() => {
    const nativeSym = selectedChain.nativeCurrency.symbol;
    const nativeName = selectedChain.nativeCurrency.name;
    const deployment = getUniswapV3Deployment(selectedChain.id);

    const chainTokens = tokens.filter((t) => t.chainId === selectedChain.id);
    const matchingNative =
      chainTokens.find(
        (t) =>
          t.address === '0x0000000000000000000000000000000000000000' ||
          t.symbol.toUpperCase() === nativeSym.toUpperCase()
      ) ||
      tokens.find((t) => t.symbol.toUpperCase() === nativeSym.toUpperCase() && t.chainId === selectedChain.id) || {
        address: '0x0000000000000000000000000000000000000000',
        chainId: selectedChain.id,
        symbol: nativeSym,
        name: nativeName,
        decimals: selectedChain.nativeCurrency.decimals || 18,
        priceUSD: livePriceService.getCachedPrice({ symbol: nativeSym, chainId: selectedChain.id } as Token)?.priceUSD || 0,
        change24h: livePriceService.getCachedPrice({ symbol: nativeSym, chainId: selectedChain.id } as Token)?.change24h || 0,
        icon: selectedChain.icon,
        isVerified: true,
        isPopular: true,
      };

    setTokenIn(matchingNative);

    const outCandidates = chainTokens.filter(
      (t) =>
        t.address !== '0x0000000000000000000000000000000000000000' &&
        t.symbol.toUpperCase() !== nativeSym.toUpperCase()
    );

    const targetStableAddr = deployment?.defaultStablecoinAddress?.toLowerCase();
    const targetStableSym = deployment?.defaultStablecoinSymbol?.toUpperCase() || 'USDC';

    const matchingOut =
      (targetStableAddr ? outCandidates.find((t) => t.address.toLowerCase() === targetStableAddr) : undefined) ||
      outCandidates.find((t) => t.symbol.toUpperCase() === targetStableSym) ||
      outCandidates.find((t) => t.symbol.toUpperCase() === 'USDC') ||
      outCandidates.find((t) => t.symbol.toUpperCase() === 'USDT') ||
      outCandidates[0] ||
      (deployment
        ? {
            address: deployment.defaultStablecoinAddress,
            chainId: selectedChain.id,
            symbol: deployment.defaultStablecoinSymbol,
            name: deployment.defaultStablecoinSymbol,
            decimals: ['USDT', 'CUSD', 'USDB'].includes(deployment.defaultStablecoinSymbol) && selectedChain.id !== 1 ? 18 : 6,
            priceUSD: 1.0,
            change24h: 0.0,
            icon: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48/logo.png',
            isVerified: true,
            isPopular: true,
          }
        : tokens.find((t) => t.symbol.toUpperCase() === 'USDC') || tokens[1]);

    if (matchingOut) {
      setTokenOut(matchingOut);
    }
  }, [selectedChain.id, selectedChain.nativeCurrency.symbol]);

  // Open the token picked in Explore or search. This must stay below the network effect,
  // which resets the pair to the network's defaults on mount and on every switch.
  useEffect(() => {
    if (!targetTradeToken || targetTradeToken.chainId !== selectedChain.id) return;
    const picked = targetTradeToken;
    const isPicked = (t: Token) => t.chainId === picked.chainId && t.symbol === picked.symbol;
    const other = tokens.find((t) => t.chainId === picked.chainId && !isPicked(t));
    const keepUnlessPicked = (prev: Token) => (isPicked(prev) && other ? other : prev);

    // The network's own coin is what people pay with, so it goes on the Sell side.
    if (picked.symbol.toUpperCase() === selectedChain.nativeCurrency.symbol.toUpperCase()) {
      setTokenIn(picked);
      setTokenOut(keepUnlessPicked);
    } else {
      setTokenOut(picked);
      setTokenIn(keepUnlessPicked);
    }
    setTradeHubMode('swap');
    // Used once, so it does not come back on a later visit or network switch.
    clearTradeToken();
  }, [targetTradeToken, selectedChain.id]);

  // Keep active selected token prices and 24h change synchronized with live price service
  useEffect(() => {
    if (tokenIn) {
      const live = livePriceService.getCachedPrice(tokenIn);
      if (live && live.priceUSD > 0 && Math.abs(live.priceUSD - tokenIn.priceUSD) > 0.0001) {
        setTokenIn((prev) => ({ ...prev, priceUSD: live.priceUSD, change24h: live.change24h || prev.change24h }));
      }
    }
    if (tokenOut) {
      const live = livePriceService.getCachedPrice(tokenOut);
      if (live && live.priceUSD > 0 && Math.abs(live.priceUSD - tokenOut.priceUSD) > 0.0001) {
        setTokenOut((prev) => ({ ...prev, priceUSD: live.priceUSD, change24h: live.change24h || prev.change24h }));
      }
    }
  }, [tokens, tokenIn.symbol, tokenOut.symbol]);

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
            {isChartOpen && tradeHubMode === 'swap' && (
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
                  <SwapCard
                    isChartOpen={isChartOpen}
                    onToggleChart={() => setIsChartOpen(!isChartOpen)}
                    externalTokenIn={tokenIn}
                    externalTokenOut={tokenOut}
                    externalAmountIn={amountIn}
                    onAmountInChanged={(amt) => setAmountIn(amt)}
                    onQuoteChanged={(q) => setCurrentSwapRate(q.executionPrice)}
                    onTokensChanged={(inTok, outTok) => {
                      setTokenIn(inTok);
                      setTokenOut(outTok);
                    }}
                  />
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
