import React, { createContext, useContext, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Token,
  LiquidityPool,
  UserPosition,
  ProtocolTransaction,
  UserSettings,
  ActiveTransactionMonitor,
  TransactionLifecycleStage,
} from '../types';
import { LISTED_TOKENS } from '../data/tokens';
import { walletLogger } from '../utils/walletLogger';
import { useWallet } from './WalletContext';
import { poolService } from '../services/poolService';
import { livePriceService } from '../services/livePriceService';
import { liquidityService, OnChainPosition } from '../services/liquidityService';
import { getUniswapV3Deployment } from '../config/uniswapV3Contracts';
import { rpcProviderWrapper } from '../utils/rpcProviderWrapper';
import { formatUnits } from '../utils/evm';
import { priceFromSqrt, sqrtRatioAtTick } from '../utils/v3Math';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  description?: string;
  actionText?: string;
  actionUrl?: string;
}

// Gentle pleasant audio notification for confirmations
const playAlertChime = () => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(880, now); // A5
    osc1.frequency.exponentialRampToValueAtTime(1320, now + 0.18); // E6

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(440, now);
    osc2.frequency.exponentialRampToValueAtTime(880, now + 0.18);

    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.45);
    osc2.stop(now + 0.45);
  } catch {
    // Ignore audio autoplay restrictions
  }
};

export type ActiveView = 'landing' | 'swap' | 'explore' | 'pools' | 'positions' | 'portfolio' | 'points' | 'docs' | 'ink';

export function getViewFromPath(pathname: string): ActiveView {
  const clean = pathname.toLowerCase().replace(/^\/+|\/+$/g, '').split('/')[0];
  if (!clean || clean === 'landing' || clean === 'home') return 'landing';
  if (clean === 'swap' || clean === 'trade') return 'swap';
  if (clean === 'explore') return 'explore';
  if (clean === 'ink') return 'ink';
  if (clean === 'pools' || clean === 'pool') return 'pools';
  if (clean === 'positions' || clean === 'position') return 'positions';
  if (clean === 'portfolio' || clean === 'wallet') return 'portfolio';
  if (clean === 'points') return 'points';
  if (clean === 'docs' || clean === 'documentation') return 'docs';
  return 'swap';
}

export function getPathFromView(view: ActiveView): string {
  switch (view) {
    case 'swap':
      return '/trade';
    case 'explore':
      return '/explore';
    case 'ink':
      return '/ink';
    case 'pools':
      return '/pools';
    case 'positions':
      return '/positions';
    case 'portfolio':
      return '/portfolio';
    case 'points':
      return '/points';
    case 'docs':
      return '/docs';
    case 'landing':
      return '/';
    default:
      return '/trade';
  }
}

interface ProtocolContextType {
  tokens: Token[];
  pools: LiquidityPool[];
  userPositions: UserPosition[];
  transactions: ProtocolTransaction[];
  activeTransaction: ActiveTransactionMonitor | null;
  settings: UserSettings;
  toasts: ToastMessage[];
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;

  // Granular Transaction Lifecycle Monitor
  startTransactionLifecycle: (init: {
    type: ProtocolTransaction['type'];
    title: string;
    description: string;
    explorerUrl?: string;
    isRealWallet?: boolean;
    tokenIn?: { symbol: string; amount: string; icon: string };
    tokenOut?: { symbol: string; amount: string; icon: string };
    chainId?: number;
    userAddress?: string;
  }) => string;
  markTransactionSigning: (txId: string) => void;
  markTransactionSigned: (txId: string, hash: string, signerAddress?: string) => void;
  markTransactionPending: (txId: string) => void;
  markTransactionConfirmed: (txId: string, details?: { blockNumber?: number; gasCostUSD?: number }) => void;
  markTransactionFailed: (txId: string, errorMessage: string) => void;
  clearActiveTransaction: () => void;

  updateSettings: (newSettings: Partial<UserSettings>) => void;
  addTransaction: (tx: Omit<ProtocolTransaction, 'id' | 'timestamp'>) => void;
  clearTransactions: () => void;
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  removeToast: (id: string) => void;
  positionsStatus: 'idle' | 'loading' | 'ready' | 'error';
  /** The wallet holds positions that are not in `userPositions`. */
  positionsIncomplete: boolean;
  refreshPositions: () => Promise<void>;
  targetTradeToken: Token | null;
  tradeToken: (token: Token) => void;
  clearTradeToken: () => void;
  addToken: (token: Token) => void;
  isLoadingPools: boolean;
  refreshPools: () => Promise<void>;
  poolsError: boolean;
}

/** Values a position in dollars, using only tokens with a known market price. */
function toUserPosition(p: OnChainPosition): UserPosition {
  const usd = (raw: bigint, token: Token) =>
    token.isVerified ? Number(formatUnits(raw, token.decimals)) * (livePriceService.getCachedPrice(token)?.priceUSD || 0) : 0;
  const price = (tick: number) => priceFromSqrt(sqrtRatioAtTick(tick), p.token0.decimals, p.token1.decimals);
  return {
    id: p.id,
    poolId: p.pool.address || '',
    token0: p.token0,
    token1: p.token1,
    feeTier: p.fee as UserPosition['feeTier'],
    priceMin: price(p.tickLower),
    priceMax: price(p.tickUpper),
    currentPrice: priceFromSqrt(p.pool.sqrtPrice, p.token0.decimals, p.token1.decimals),
    inRange: p.pool.tick >= p.tickLower && p.pool.tick < p.tickUpper,
    amount0: Number(formatUnits(p.amount0, p.token0.decimals)),
    amount1: Number(formatUnits(p.amount1, p.token1.decimals)),
    unclaimedFeesUSD: usd(p.fees0, p.token0) + usd(p.fees1, p.token1),
    totalValueUSD: usd(p.amount0, p.token0) + usd(p.amount1, p.token1),
    onChain: p,
  };
}

const ProtocolContext = createContext<ProtocolContextType | undefined>(undefined);

export function ProtocolProvider({ children }: { children: React.ReactNode }) {
  const { selectedChain, switchChain, address, isConnected } = useWallet();
  const [tokens, setTokens] = useState<Token[]>(() => livePriceService.enrichTokensWithLivePrices(LISTED_TOKENS));
  const [pools, setPools] = useState<LiquidityPool[]>([]);
  const [isLoadingPools, setIsLoadingPools] = useState(false);

  // Real-time live token price synchronization across all chains
  useEffect(() => {
    let mounted = true;

    const syncLivePrices = async () => {
      if (document.hidden) return;
      try {
        await livePriceService.fetchPrices(LISTED_TOKENS);
        if (mounted) {
          setTokens((prev) => livePriceService.enrichTokensWithLivePrices(prev));
        }
      } catch (err) {
        console.warn('[ProtocolContext] Failed to sync live prices:', err);
      }
    };

    // Initial immediate fetch
    syncLivePrices();

    // 10-second background real-time polling (matches live DEX responsiveness)
    const priceInterval = setInterval(syncLivePrices, 10000);

    // Event listener for immediate custom updates from multi-source price feeds
    const handlePricesUpdated = () => {
      if (mounted) {
        setTokens((prev) => livePriceService.enrichTokensWithLivePrices(prev));
      }
    };

    // Refresh immediately when user returns to tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncLivePrices();
      }
    };

    window.addEventListener('saydex_prices_updated', handlePricesUpdated);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      mounted = false;
      clearInterval(priceInterval);
      window.removeEventListener('saydex_prices_updated', handlePricesUpdated);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [selectedChain.id]);

  // Pools belong to one network, so the old list goes away as soon as the network changes.
  const poolRequest = useRef(0);
  const [poolsError, setPoolsError] = useState(false);
  const loadPools = useCallback(async (chainId: number, fresh: boolean) => {
    const request = ++poolRequest.current;
    setIsLoadingPools(true);
    setPoolsError(false);
    if (!fresh) setPools([]);
    try {
      const live = await poolService.getPools(chainId, fresh);
      if (request === poolRequest.current) setPools(live);
    } catch (e) {
      console.warn('Could not load pools:', e);
      if (request === poolRequest.current) setPoolsError(true);
    } finally {
      if (request === poolRequest.current) setIsLoadingPools(false);
    }
  }, []);
  useEffect(() => {
    void loadPools(selectedChain.id, false);
  }, [selectedChain.id, loadPools]);
  const refreshPools = () => loadPools(selectedChain.id, true);

  // Positions are read from the network, never from this browser's storage.
  const positionRequest = useRef(0);
  const [userPositions, setUserPositions] = useState<UserPosition[]>([]);
  const [positionsStatus, setPositionsStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [positionsIncomplete, setPositionsIncomplete] = useState(false);
  const refreshPositions = useCallback(async () => {
    const request = ++positionRequest.current;
    if (!isConnected || !address || !getUniswapV3Deployment(selectedChain.id)) {
      setUserPositions([]);
      setPositionsStatus('idle');
      return;
    }
    setPositionsStatus('loading');
    try {
      const { positions, incomplete } = await liquidityService.loadPositions(selectedChain.id, address);
      if (request !== positionRequest.current) return;
      setUserPositions(positions.map(toUserPosition));
      setPositionsIncomplete(incomplete);
      setPositionsStatus('ready');
    } catch (e) {
      console.warn('Could not load positions:', e);
      if (request === positionRequest.current) setPositionsStatus('error');
    }
  }, [isConnected, address, selectedChain.id]);
  useEffect(() => {
    setUserPositions([]);
    void refreshPositions();
  }, [refreshPositions]);

  const [targetTradeToken, setTargetTradeToken] = useState<Token | null>(null);
  const [transactions, setTransactions] = useState<ProtocolTransaction[]>(() => {
    try {
      const saved = localStorage.getItem('unx_protocol_transactions_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });
  const [activeTransaction, setActiveTransaction] = useState<ActiveTransactionMonitor | null>(null);
  const activeMonitorRef = useRef<ActiveTransactionMonitor | null>(null);
  
  // URL-synchronized active view state with HTML5 History API
  const [activeView, setActiveViewInternal] = useState<ActiveView>(() => {
    if (typeof window !== 'undefined') {
      return getViewFromPath(window.location.pathname);
    }
    return 'swap';
  });

  const setActiveView = useCallback((newView: ActiveView) => {
    setActiveViewInternal(newView);
    if (typeof window !== 'undefined') {
      const targetPath = getPathFromView(newView);
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ view: newView }, '', targetPath);
        // The docs keep their own page in the path, so they need to know when it changes under them.
        window.dispatchEvent(new Event('saydex_path'));
      }
    }
  }, []);

  // Listen to browser Back / Forward buttons (popstate)
  useEffect(() => {
    const handlePopState = () => {
      if (typeof window !== 'undefined') {
        const viewFromUrl = getViewFromPath(window.location.pathname);
        setActiveViewInternal(viewFromUrl);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const tokensRef = useRef<Token[]>(tokens);
  tokensRef.current = tokens;

  const [settings, setSettings] = useState<UserSettings>({
    slippageTolerance: 0.5,
    customSlippage: '',
    deadlineMinutes: 20,
  });

  const updateSettings = (newSettings: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...newSettings }));
  };

  const addToast = (toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);

    setTimeout(() => {
      removeToast(id);
    }, 6000);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  /**
   * Transaction Lifecycle Monitor & Granular State Manager:
   * Tracks 'preparing' -> 'signing' -> 'signed' -> 'pending' -> 'confirmed' (or 'failed' / 'rejected')
   */
  const startTransactionLifecycle = (init: {
    type: ProtocolTransaction['type'];
    title: string;
    description: string;
    explorerUrl?: string;
    isRealWallet?: boolean;
    tokenIn?: { symbol: string; amount: string; icon: string };
    tokenOut?: { symbol: string; amount: string; icon: string };
    chainId?: number;
    userAddress?: string;
  }): string => {
    const txId = `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const monitor: ActiveTransactionMonitor = {
      id: txId,
      hash: '',
      type: init.type,
      title: init.title,
      description: init.description,
      status: 'preparing',
      startedAt: Date.now(),
      confirmations: 0,
      explorerUrl: init.explorerUrl,
      isRealWallet: init.isRealWallet,
      tokenIn: init.tokenIn,
      tokenOut: init.tokenOut,
      chainId: init.chainId,
      userAddress: init.userAddress,
    };

    activeMonitorRef.current = monitor;
    setActiveTransaction(monitor);
    walletLogger.info('TRANSACTION_LIFECYCLE', `Started transaction lifecycle [${txId}]: ${init.title} (Status: PREPARING)`);
    return txId;
  };

  const markTransactionSigning = (txId: string) => {
    setActiveTransaction((prev) => {
      if (!prev || prev.id !== txId) return prev;
      return { ...prev, status: 'signing' };
    });
    walletLogger.info('TRANSACTION_LIFECYCLE', `Transaction [${txId}] transitioned to SIGNING (Awaiting user signature in wallet provider)`);
  };

  const markTransactionSigned = (txId: string, hash: string, signerAddress?: string) => {
    const signedAt = Date.now();
    const monitor = activeMonitorRef.current;
    const fullExplorerUrl = monitor?.explorerUrl
      ? (monitor.explorerUrl.endsWith('/') ? `${monitor.explorerUrl}${hash}` : `${monitor.explorerUrl}/${hash}`)
      : `https://etherscan.io/tx/${hash}`;

    setActiveTransaction((prev) => {
      if (!prev || prev.id !== txId) return prev;
      return {
        ...prev,
        status: 'signed',
        hash,
        signedAt,
        signerAddress: signerAddress || monitor?.userAddress,
        explorerUrl: fullExplorerUrl,
      };
    });

    // Record in protocol transactions state with exact tokens & chainId
    setTransactions((prev) => {
      const existingIdx = prev.findIndex((t) => t.id === txId);
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = {
          ...updated[existingIdx],
          hash,
          status: 'signed',
          signedAt,
          explorerUrl: fullExplorerUrl,
          userAddress: signerAddress || updated[existingIdx].userAddress || monitor?.userAddress,
        };
        try {
          localStorage.setItem('unx_protocol_transactions_v2', JSON.stringify(updated.slice(0, 50)));
        } catch {}
        return updated;
      }
      const updated = [
        {
          id: txId,
          hash,
          type: (monitor?.type as any) || 'swap',
          title: monitor?.title || 'Token Swap',
          description: monitor?.description || 'Executed via Uniswap V3',
          timestamp: signedAt,
          signedAt,
          status: 'signed' as const,
          tokenIn: monitor?.tokenIn,
          tokenOut: monitor?.tokenOut,
          chainId: monitor?.chainId,
          userAddress: signerAddress || monitor?.userAddress,
          explorerUrl: fullExplorerUrl,
          gasCostUSD: 0,
        },
        ...prev,
      ];
      try {
        localStorage.setItem('unx_protocol_transactions_v2', JSON.stringify(updated.slice(0, 50)));
      } catch {}
      return updated;
    });

    walletLogger.info('TRANSACTION_LIFECYCLE', `Transaction [${txId}] SIGNED! Hash: ${hash}. Signer: ${signerAddress || 'Wallet'}`);

    addToast({
      type: 'info',
      title: 'Transaction Signed',
      description: `Signature captured from wallet provider. Tx Hash: ${hash.slice(0, 10)}...`,
    });
  };

  const markTransactionPending = (txId: string) => {
    setActiveTransaction((prev) => {
      if (!prev || prev.id !== txId) return prev;
      return { ...prev, status: 'pending' };
    });

    setTransactions((prev) => {
      const updated = prev.map((t) => (t.id === txId ? { ...t, status: 'pending' as const } : t));
      try {
        localStorage.setItem('unx_protocol_transactions_v2', JSON.stringify(updated.slice(0, 50)));
      } catch {}
      return updated;
    });

    walletLogger.info('TRANSACTION_LIFECYCLE', `Transaction [${txId}] transitioned to PENDING (In mempool awaiting block inclusion)`);

    addToast({
      type: 'info',
      title: 'Transaction Pending',
      description: 'Submitted to network mempool. Awaiting on-chain confirmation...',
    });
  };

  const markTransactionConfirmed = (
    txId: string,
    details?: { blockNumber?: number; gasCostUSD?: number }
  ) => {
    const confirmedAt = Date.now();
    const blockNum = details?.blockNumber;

    setActiveTransaction((prev) => {
      if (!prev || prev.id !== txId) return prev;
      return {
        ...prev,
        status: 'confirmed',
        confirmedAt,
        confirmations: 1,
        blockNumber: blockNum,
      };
    });

    setTransactions((prev) => {
      const updated = prev.map((t) =>
        t.id === txId
          ? {
              ...t,
              status: 'confirmed' as const,
              confirmedAt,
              blockNumber: blockNum,
              gasCostUSD: details?.gasCostUSD ?? t.gasCostUSD,
            }
          : t
      );
      try {
        localStorage.setItem('unx_protocol_transactions_v2', JSON.stringify(updated.slice(0, 50)));
      } catch {}
      return updated;
    });

    playAlertChime();
    walletLogger.info('TRANSACTION_LIFECYCLE', `Transaction [${txId}] CONFIRMED${blockNum ? ` in block ${blockNum}` : ''}`);

    addToast({
      type: 'success',
      title: 'Transaction Confirmed',
      description: blockNum ? `Included in block ${blockNum.toLocaleString()}.` : undefined,
    });
  };

  const markTransactionFailed = (txId: string, errorMessage: string) => {
    const isRejection = errorMessage.toLowerCase().includes('reject') || errorMessage.toLowerCase().includes('cancel');
    const finalStatus: TransactionLifecycleStage = isRejection ? 'rejected' : 'failed';

    setActiveTransaction((prev) => {
      if (!prev || prev.id !== txId) return prev;
      return {
        ...prev,
        status: finalStatus,
        error: errorMessage,
      };
    });

    setTransactions((prev) =>
      prev.map((t) =>
        t.id === txId
          ? {
              ...t,
              status: isRejection ? 'rejected' : 'failed',
            }
          : t
      )
    );

    walletLogger.warn('TRANSACTION_LIFECYCLE', `Transaction [${txId}] ${finalStatus.toUpperCase()}: ${errorMessage}`);

    addToast({
      type: 'error',
      title: isRejection ? 'Transaction Rejected' : 'Transaction Failed',
      description: errorMessage || 'Operation could not be completed.',
    });
  };

  const clearActiveTransaction = () => {
    setActiveTransaction(null);
  };

  // Refresh prices (live 20s cadence, paused when backgrounded)
  useEffect(() => {
    let isCancelled = false;

    const runPriceTick = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;

      try {
        // Fetch genuine live prices across DeFiLlama and Binance feeds
        await livePriceService.fetchPrices(tokensRef.current, false);
        if (isCancelled) return;
        setTokens((prev) => livePriceService.enrichTokensWithLivePrices(prev));
      } catch (err) {
        console.warn('[ProtocolContext] Live price tick error:', err);
      }
    };

    const interval = setInterval(runPriceTick, 20000);
    runPriceTick();

    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, []);

  const addTransaction = (tx: Omit<ProtocolTransaction, 'id' | 'timestamp'>) => {
    const newTx: ProtocolTransaction = {
      ...tx,
      id: `tx-${Date.now()}`,
      timestamp: Date.now(),
    };
    setTransactions((prev) => {
      const updated = [newTx, ...prev];
      try {
        localStorage.setItem('unx_protocol_transactions_v2', JSON.stringify(updated.slice(0, 50)));
      } catch {}
      return updated;
    });

    addToast({
      type: tx.status === 'confirmed' ? 'success' : tx.status === 'failed' || tx.status === 'rejected' ? 'error' : 'info',
      title: tx.title,
      description: tx.description,
      actionText: 'View on Explorer',
      actionUrl: tx.explorerUrl,
    });
  };

  // Anything still waiting is checked against the network until there is a real answer, also after a reload.
  // Bridge transfers are left out: the Bridge tab follows both of their networks itself.
  const pendingRef = useRef<ProtocolTransaction[]>([]);
  pendingRef.current = transactions.filter(
    (t) =>
      (t.status === 'pending' || t.status === 'signed') &&
      t.type !== 'bridge' &&
      t.chainId &&
      /^0x[0-9a-f]{64}$/i.test(t.hash) &&
      Date.now() - t.timestamp < 86_400_000
  );
  const hasPending = pendingRef.current.length > 0;
  useEffect(() => {
    if (!hasPending) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      for (const tx of pendingRef.current) {
        const receipt = await rpcProviderWrapper.getTransactionReceipt(tx.chainId!, tx.hash).catch(() => null);
        if (!receipt?.blockNumber) continue;
        const ok = BigInt(receipt.status ?? 1) !== 0n;
        setTransactions((prev) => {
          const updated = prev.map((t) =>
            t.hash === tx.hash
              ? { ...t, status: ok ? ('confirmed' as const) : ('failed' as const), confirmedAt: Date.now(), blockNumber: Number(BigInt(receipt.blockNumber)) }
              : t
          );
          try {
            localStorage.setItem('unx_protocol_transactions_v2', JSON.stringify(updated.slice(0, 50)));
          } catch {}
          return updated;
        });
        if (ok) playAlertChime();
        addToast({
          type: ok ? 'success' : 'error',
          title: ok ? 'Confirmed' : 'Failed on the network',
          description: tx.title,
          actionText: 'View on Explorer',
          actionUrl: tx.explorerUrl,
        });
      }
      busy = false;
    };
    const timer = setInterval(check, 4000);
    return () => clearInterval(timer);
  }, [hasPending]);

  const clearTransactions = () => {
    setTransactions([]);
    try {
      localStorage.removeItem('unx_protocol_transactions_v2');
    } catch {}
    addToast({
      type: 'info',
      title: 'Trade History Cleared',
      description: 'Your local transaction records have been reset.',
    });
  };

  // The context value is memoized, so read the wallet through a ref to avoid a stale network.
  const walletRef = useRef({ chainId: selectedChain.id, switchChain });
  walletRef.current = { chainId: selectedChain.id, switchChain };
  const tradeToken = (token: Token) => {
    setTargetTradeToken(token);
    setActiveView('swap');
    if (token.chainId !== walletRef.current.chainId) void walletRef.current.switchChain(token.chainId);
  };
  const clearTradeToken = () => setTargetTradeToken(null);

  const addToken = (newToken: Token) => {
    setTokens((prev) => {
      const exists = prev.some(
        (t) => t.address.toLowerCase() === newToken.address.toLowerCase() && t.chainId === newToken.chainId
      );
      if (exists) return prev;
      return [newToken, ...prev];
    });
    addToast({
      type: 'success',
      title: 'Token Imported',
      description: `${newToken.symbol} (${newToken.name}) added to your active token list.`,
    });
  };

  const contextValue = useMemo(
    () => ({
      tokens,
      pools,
      userPositions,
      transactions,
      activeTransaction,
      settings,
      toasts,
      activeView,
      setActiveView,
      startTransactionLifecycle,
      markTransactionSigning,
      markTransactionSigned,
      markTransactionPending,
      markTransactionConfirmed,
      markTransactionFailed,
      clearActiveTransaction,
      updateSettings,
      addTransaction,
      clearTransactions,
      addToast,
      removeToast,
      positionsStatus,
      positionsIncomplete,
      refreshPositions,
      targetTradeToken,
      tradeToken,
      clearTradeToken,
      addToken,
      isLoadingPools,
      refreshPools,
      poolsError,
    }),
    [
      tokens,
      pools,
      isLoadingPools,
      poolsError,
      positionsStatus,
      positionsIncomplete,
      refreshPositions,
      userPositions,
      transactions,
      activeTransaction,
      settings,
      toasts,
      targetTradeToken,
      activeView,
    ]
  );

  return (
    <ProtocolContext.Provider value={contextValue}>
      {children}
    </ProtocolContext.Provider>
  );
}

export function useProtocol() {
  const context = useContext(ProtocolContext);
  if (!context) {
    throw new Error('useProtocol must be used within a ProtocolProvider');
  }
  return context;
}
