import React, { createContext, useContext, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Token,
  LiquidityPool,
  UserPosition,
  ProtocolTransaction,
  UserSettings,
  LaunchpadProject,
  PriceAlert,
  ActiveTransactionMonitor,
  TransactionLifecycleStage,
} from '../types';
import { TokenJarState, FeeSourceAdapter, FirepitAuction, FeePolicyTier, ProtocolFeeEvent } from '../types/protocolFees';
import {
  Permit2Allowance,
  Permit2EIP712Signature,
  UniversalRouterExecutionResult,
} from '../types/universalRouter';
import { TOKENS, MOCK_LAUNCHPAD } from '../data/mockData';
import {
  INITIAL_TOKEN_JARS,
  INITIAL_FEE_ADAPTERS,
  INITIAL_FIREPIT_AUCTIONS,
  INITIAL_FEE_POLICY_TIERS,
  INITIAL_PROTOCOL_FEE_EVENTS,
} from '../data/protocolFeesData';
import {
  INITIAL_PERMIT2_ALLOWANCES,
  INITIAL_PERMIT2_SIGNATURES,
  INITIAL_UNIVERSAL_ROUTER_EXECUTIONS,
} from '../data/universalRouterData';
import { generatePermit2EIP712Payload } from '../utils/universalRouterEncoder';
import { walletLogger } from '../utils/walletLogger';
import { useWallet } from './WalletContext';
import { poolService } from '../services/poolService';
import { livePriceService } from '../services/livePriceService';
import { marketRate } from '../utils/format';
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

// Gentle pleasant audio notification for price alerts and confirmations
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

// Default initial price alerts (Clean slate for users to create their own custom alerts)
const INITIAL_PRICE_ALERTS: PriceAlert[] = [];

export type ActiveView = 'landing' | 'swap' | 'explore' | 'pools' | 'positions' | 'portfolio' | 'launchpad' | 'analytics' | 'fees' | 'router' | 'design-system' | 'docs' | 'ink';

export function getViewFromPath(pathname: string): ActiveView {
  const clean = pathname.toLowerCase().replace(/^\/+|\/+$/g, '').split('/')[0];
  if (!clean || clean === 'landing' || clean === 'home') return 'landing';
  if (clean === 'swap' || clean === 'trade') return 'swap';
  if (clean === 'explore') return 'explore';
  if (clean === 'ink') return 'ink';
  if (clean === 'pools' || clean === 'pool') return 'pools';
  if (clean === 'positions' || clean === 'position') return 'positions';
  if (clean === 'portfolio' || clean === 'wallet') return 'portfolio';
  if (clean === 'docs' || clean === 'documentation') return 'docs';
  if (clean === 'launchpad') return 'launchpad';
  if (clean === 'analytics') return 'analytics';
  if (clean === 'fees') return 'fees';
  if (clean === 'router') return 'router';
  if (clean === 'design-system') return 'design-system';
  if (clean === 'landing') return 'landing';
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
    case 'docs':
      return '/docs';
    case 'launchpad':
      return '/launchpad';
    case 'analytics':
      return '/analytics';
    case 'fees':
      return '/fees';
    case 'router':
      return '/router';
    case 'design-system':
      return '/design-system';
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
  launchpadProjects: LaunchpadProject[];
  settings: UserSettings;
  toasts: ToastMessage[];
  priceAlerts: PriceAlert[];
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  tokenJars: Record<number, TokenJarState>;
  feeAdapters: FeeSourceAdapter[];
  firepitAuctions: Record<number, FirepitAuction>;
  feePolicyTiers: FeePolicyTier[];
  feeEvents: ProtocolFeeEvent[];
  permit2Allowances: Permit2Allowance[];
  permit2Signatures: Permit2EIP712Signature[];
  universalRouterExecutions: UniversalRouterExecutionResult[];

  // Granular Transaction Lifecycle Monitor
  startTransactionLifecycle: (init: {
    type: ProtocolTransaction['type'] | 'universal_router' | 'permit2';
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

  signPermit2Approval: (tokenSymbol: string, amount?: string, realSignature?: string, spenderAddress?: string) => void;
  revokePermit2Approval: (tokenSymbol: string) => void;
  executeUniversalRouterCalldata: (commandsHex: string, inputsCount: number, summary: string, txHash?: string, realGasUsed?: number) => void;
  sweepFeesToJar: (adapterId: string, chainId: number) => void;
  burnUniInFirepit: (chainId: number, uniAmount: number) => void;
  updateFeePolicyFraction: (feeTier: number, fraction: number) => void;
  updateSettings: (newSettings: Partial<UserSettings>) => void;
  addTransaction: (tx: Omit<ProtocolTransaction, 'id' | 'timestamp'>) => void;
  clearTransactions: () => void;
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  removeToast: (id: string) => void;
  positionsStatus: 'idle' | 'loading' | 'ready' | 'error';
  /** The wallet holds positions that are not in `userPositions`. */
  positionsIncomplete: boolean;
  refreshPositions: () => Promise<void>;
  participateInLaunchpad: (projectId: string, amountUSD: number) => void;
  addPriceAlert: (alert: Omit<PriceAlert, 'id' | 'createdAt' | 'status'>) => void;
  removePriceAlert: (id: string) => void;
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
  const [tokens, setTokens] = useState<Token[]>(() => livePriceService.enrichTokensWithLivePrices(TOKENS));
  const [pools, setPools] = useState<LiquidityPool[]>([]);
  const [isLoadingPools, setIsLoadingPools] = useState(false);

  // Real-time live token price synchronization across all chains
  useEffect(() => {
    let mounted = true;

    const syncLivePrices = async () => {
      if (document.hidden) return;
      try {
        await livePriceService.fetchPrices(TOKENS);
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
  const [launchpadProjects, setLaunchpadProjects] = useState<LaunchpadProject[]>(MOCK_LAUNCHPAD);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>(() => {
    try {
      const saved = localStorage.getItem('saydex_price_alerts_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((a) => !['alert-1', 'alert-2', 'alert-3'].includes(a.id));
        }
      }
    } catch {}
    return INITIAL_PRICE_ALERTS;
  });
  const [tokenJars, setTokenJars] = useState<Record<number, TokenJarState>>(INITIAL_TOKEN_JARS);
  const [feeAdapters, setFeeAdapters] = useState<FeeSourceAdapter[]>(INITIAL_FEE_ADAPTERS);
  const [firepitAuctions, setFirepitAuctions] = useState<Record<number, FirepitAuction>>(INITIAL_FIREPIT_AUCTIONS);
  const [feePolicyTiers, setFeePolicyTiers] = useState<FeePolicyTier[]>(INITIAL_FEE_POLICY_TIERS);
  const [feeEvents, setFeeEvents] = useState<ProtocolFeeEvent[]>(INITIAL_PROTOCOL_FEE_EVENTS);
  const [permit2Allowances, setPermit2Allowances] = useState<Permit2Allowance[]>(INITIAL_PERMIT2_ALLOWANCES);
  const [permit2Signatures, setPermit2Signatures] = useState<Permit2EIP712Signature[]>(INITIAL_PERMIT2_SIGNATURES);
  const [universalRouterExecutions, setUniversalRouterExecutions] = useState<UniversalRouterExecutionResult[]>(INITIAL_UNIVERSAL_ROUTER_EXECUTIONS);
  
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
  const alertsRef = useRef<PriceAlert[]>(priceAlerts);
  alertsRef.current = priceAlerts;
  const tokensRef = useRef<Token[]>(tokens);
  tokensRef.current = tokens;

  // Persist price alerts to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('saydex_price_alerts_v1', JSON.stringify(priceAlerts));
    } catch {}
  }, [priceAlerts]);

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
    type: ProtocolTransaction['type'] | 'universal_router' | 'permit2';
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

  // Check price alerts whenever prices tick (live 20s cadence, paused when backgrounded)
  useEffect(() => {
    let isCancelled = false;

    const runPriceTick = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;

      try {
        // Fetch genuine live prices across DeFiLlama and Binance feeds
        await livePriceService.fetchPrices(tokensRef.current, false);
        if (isCancelled) return;

        const triggeredAlerts: { alert: PriceAlert; currentRate: number }[] = [];

        setTokens((prev) => {
          const nextTokens = livePriceService.enrichTokensWithLivePrices(prev);

          // Evaluate active price alerts
          const currentAlerts = alertsRef.current;
          currentAlerts.forEach((alert) => {
            if (alert.status !== 'active') return;
            const inToken = nextTokens.find((t) => t.symbol.toUpperCase() === alert.tokenInSymbol.toUpperCase());
            const outToken = nextTokens.find((t) => t.symbol.toUpperCase() === alert.tokenOutSymbol.toUpperCase());
            if (!inToken || !outToken) return;

            const currentRate = marketRate(inToken, outToken);
            if (currentRate <= 0) return;
            const isTriggered =
              (alert.condition === 'gte' && currentRate >= alert.targetPrice) ||
              (alert.condition === 'lte' && currentRate <= alert.targetPrice);

            if (isTriggered) {
              triggeredAlerts.push({ alert, currentRate });
            }
          });

          return nextTokens;
        });

        // Execute alert side-effects safely outside the state reducer
        if (triggeredAlerts.length > 0) {
          triggeredAlerts.forEach(({ alert, currentRate }) => {
            setPriceAlerts((prevAlerts) =>
              prevAlerts.map((a) =>
                a.id === alert.id ? { ...a, status: 'triggered', triggeredAt: Date.now() } : a
              )
            );
            playAlertChime();

            // Native Browser Push Notification
            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              try {
                new Notification(`🎯 Target Price Hit: ${alert.tokenInSymbol}/${alert.tokenOutSymbol}`, {
                  body: `Target rate reached: 1 ${alert.tokenInSymbol} = ${currentRate.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${alert.tokenOutSymbol}`,
                  icon: '/favicon.ico',
                });
              } catch (e) {
                console.warn('Native notification error:', e);
              }
            }

            addToast({
              type: 'success',
              title: `🎯 Target Price Hit: ${alert.tokenInSymbol}/${alert.tokenOutSymbol}`,
              description: `Target rate reached: 1 ${alert.tokenInSymbol} = ${currentRate.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${alert.tokenOutSymbol} (Condition: ${alert.condition === 'gte' ? '≥' : '≤'} ${alert.targetPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })})`,
              actionText: 'Swap Now',
            });
          });
        }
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

  const addPriceAlert = (alert: Omit<PriceAlert, 'id' | 'createdAt' | 'status'>) => {
    const newAlert: PriceAlert = {
      ...alert,
      id: `alert-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      createdAt: Date.now(),
      status: 'active',
    };
    setPriceAlerts((prev) => [newAlert, ...prev]);
    addToast({
      type: 'info',
      title: 'Target Price Alert Set',
      description: `We will notify you when ${alert.tokenInSymbol}/${alert.tokenOutSymbol} ${
        alert.condition === 'gte' ? 'reaches or rises above' : 'reaches or drops below'
      } ${alert.targetPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${alert.tokenOutSymbol}`,
    });
  };

  const removePriceAlert = (id: string) => {
    setPriceAlerts((prev) => prev.filter((a) => a.id !== id));
    addToast({
      type: 'info',
      title: 'Alert Removed',
      description: 'The price target alert has been deleted.',
    });
  };

  const simulatePriceAlertTrigger = (id: string) => {
    const alert = priceAlerts.find((a) => a.id === id);
    if (!alert) return;

    setPriceAlerts((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: 'triggered', triggeredAt: Date.now() } : a))
    );
    playAlertChime();
    addToast({
      type: 'success',
      title: `🎯 Target Price Hit: ${alert.tokenInSymbol}/${alert.tokenOutSymbol}`,
      description: `Target rate reached: 1 ${alert.tokenInSymbol} = ${alert.targetPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${alert.tokenOutSymbol}!`,
      actionText: 'Execute Swap',
    });
  };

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

  const participateInLaunchpad = (projectId: string, amountUSD: number) => {
    setLaunchpadProjects((prev) =>
      prev.map((p) => {
        if (p.id === projectId) {
          return {
            ...p,
            raisedUSD: Math.min(p.hardCapUSD, p.raisedUSD + amountUSD),
            participantsCount: p.participantsCount + 1,
          };
        }
        return p;
      })
    );
    addToast({
      type: 'success',
      title: 'Launchpad Allocation Confirmed',
      description: `Successfully allocated $${amountUSD.toLocaleString()} USD in IDO round.`,
    });
  };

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

  const sweepFeesToJar = (adapterId: string, chainId: number) => {
    const adapter = feeAdapters.find((a) => a.id === adapterId);
    if (!adapter) return;

    const sweptAmountUSD = adapter.pendingUncollectedUSD;
    if (sweptAmountUSD <= 0) {
      addToast({
        type: 'info',
        title: 'TokenJar Up to Date',
        description: `No pending uncollected protocol fees in ${adapter.name}.`,
      });
      return;
    }

    // Update adapter
    setFeeAdapters((prev) =>
      prev.map((a) =>
        a.id === adapterId
          ? {
              ...a,
              totalSweptUSD: a.totalSweptUSD + sweptAmountUSD,
              pendingUncollectedUSD: 0,
            }
          : a
      )
    );

    // Update TokenJar
    setTokenJars((prev) => {
      const currentJar = prev[chainId] || prev[1];
      if (!currentJar) return prev;
      return {
        ...prev,
        [chainId]: {
          ...currentJar,
          totalValueUSD: currentJar.totalValueUSD + sweptAmountUSD,
          lastSweptTimestamp: Date.now(),
        },
      };
    });

    // Add protocol fee event
    const newEvent: ProtocolFeeEvent = {
      id: `sweep-${Date.now()}`,
      type: 'sweep',
      chainId,
      title: `${adapter.name} Sweep Executed`,
      description: `Transferred $${sweptAmountUSD.toLocaleString()} of pending protocol fees into local TokenJar.`,
      amountUSD: sweptAmountUSD,
      hash: `0x${Math.random().toString(16).substr(2, 8)}...${Math.random().toString(16).substr(2, 4)}`,
      timestamp: Date.now(),
    };
    setFeeEvents((prev) => [newEvent, ...prev]);

    addToast({
      type: 'success',
      title: 'Protocol Fee Sweep Successful',
      description: `Collected $${sweptAmountUSD.toLocaleString()} USD into TokenJar (${currentJarContract(chainId)}).`,
    });
  };

  const currentJarContract = (chainId: number) => {
    return (tokenJars[chainId]?.contractAddress || '0x1F98...F984').slice(0, 8) + '...';
  };

  const burnUniInFirepit = (chainId: number, uniAmount: number) => {
    const currentJar = tokenJars[chainId] || tokenJars[1];
    const uniToken = tokens.find((t) => t.symbol === 'UNI') || { priceUSD: 8.37 };
    const burnedUsd = uniAmount * uniToken.priceUSD;

    // Deduct / release some jar inventory
    setTokenJars((prev) => {
      const jar = prev[chainId] || prev[1];
      if (!jar) return prev;
      const releaseRatio = Math.min(1, burnedUsd / Math.max(1, jar.totalValueUSD));
      const remainingValue = Math.max(0, jar.totalValueUSD - burnedUsd * 1.05); // slight discount for searcher
      return {
        ...prev,
        [chainId]: {
          ...jar,
          totalValueUSD: remainingValue,
          totalProcessedUSD: jar.totalProcessedUSD + burnedUsd,
          lastSweptTimestamp: Date.now(),
        },
      };
    });

    // Update Firepit Auction Lifetime Stats
    setFirepitAuctions((prev) => {
      const current = prev[chainId] || prev[1];
      if (!current) return prev;
      return {
        ...prev,
        [chainId]: {
          ...current,
          lotNumber: current.lotNumber + 1,
          totalUniBurnedLifetime: current.totalUniBurnedLifetime + uniAmount,
          totalUsdBurnedLifetime: current.totalUsdBurnedLifetime + burnedUsd,
          basketValueUSD: Math.max(50000, current.basketValueUSD - burnedUsd),
        },
      };
    });

    // Add burn event
    const newEvent: ProtocolFeeEvent = {
      id: `burn-${Date.now()}`,
      type: 'burn',
      chainId,
      title: `Firepit UNI Burn Confirmed`,
      description: `Burned ${uniAmount.toLocaleString()} UNI ($${burnedUsd.toLocaleString()} USD) on ${currentJar.chainName}.`,
      amountUSD: burnedUsd,
      uniAmount,
      hash: `0x${Math.random().toString(16).substr(2, 8)}...${Math.random().toString(16).substr(2, 4)}`,
      timestamp: Date.now(),
    };
    setFeeEvents((prev) => [newEvent, ...prev]);

    addToast({
      type: 'success',
      title: 'UNI Burn & Release Settled',
      description: `Sent ${uniAmount.toLocaleString()} UNI to 0x...dEaD burn address. Jar basket unlocked.`,
    });
  };

  const updateFeePolicyFraction = (feeTier: number, fraction: number) => {
    setFeePolicyTiers((prev) =>
      prev.map((tier) => {
        if (tier.feeTier === feeTier) {
          const eff = fraction > 0 ? tier.poolSwapFeePercent / fraction : 0;
          return {
            ...tier,
            protocolFeeFraction: fraction,
            effectiveProtocolFeePercent: eff,
            status: fraction > 0 ? 'active' : 'disabled',
          };
        }
        return tier;
      })
    );

    const event: ProtocolFeeEvent = {
      id: `policy-${Date.now()}`,
      type: 'policy_update',
      chainId: 1,
      title: `Fee Policy Tier Updated`,
      description: `Set ${(feeTier / 10000).toFixed(2)}% fee tier protocol fraction to ${
        fraction === 0 ? 'Disabled (0%)' : `1/${fraction}th (${((1 / fraction) * 100).toFixed(1)}%)`
      }.`,
      amountUSD: 0,
      hash: `0x${Math.random().toString(16).substr(2, 8)}...${Math.random().toString(16).substr(2, 4)}`,
      timestamp: Date.now(),
    };
    setFeeEvents((prev) => [event, ...prev]);

    addToast({
      type: 'info',
      title: 'Fee Policy Updated',
      description: `V4FeePolicy fraction updated for ${(feeTier / 10000).toFixed(2)}% pool tier.`,
    });
  };

  const signPermit2Approval = (
    tokenSymbol: string,
    amount: string = '1461501637330902918203684832716283019655932542975',
    realSignature?: string,
    spenderAddress?: string
  ) => {
    const targetToken = tokens.find((t) => t.symbol === tokenSymbol) || {
      address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      symbol: tokenSymbol,
    } as Token;

    const signature = generatePermit2EIP712Payload(
      targetToken,
      spenderAddress || '0x66a9893cC07D91D95644AEDD05d03f95e1dBA8Af',
      amount,
      0,
      43200,
      realSignature
    );

    setPermit2Signatures((prev) => [signature, ...prev]);
    setPermit2Allowances((prev) =>
      prev.map((item) =>
        item.tokenSymbol === tokenSymbol
          ? {
              ...item,
              isPermit2Approved: true,
              allowanceAmount: amount,
              isUnlimited: amount.length > 30,
              expirationTimestamp: Date.now() + 1000 * 60 * 60 * 24 * 30,
              nonce: item.nonce + 1,
            }
          : item
      )
    );

    addToast({
      type: 'success',
      title: 'Permit2 Signature Recorded (Gasless)',
      description: `EIP-712 Permit2 authorization signed for ${tokenSymbol}. Zero gas spent.`,
    });
  };

  const revokePermit2Approval = (tokenSymbol: string) => {
    setPermit2Allowances((prev) =>
      prev.map((item) =>
        item.tokenSymbol === tokenSymbol
          ? {
              ...item,
              isPermit2Approved: false,
              allowanceAmount: '0',
              isUnlimited: false,
              expirationTimestamp: 0,
            }
          : item
      )
    );

    addToast({
      type: 'info',
      title: 'Permit2 Allowance Revoked',
      description: `Permit2 transfer rights for ${tokenSymbol} set to 0.`,
    });
  };

  const executeUniversalRouterCalldata = (
    commandsHex: string,
    inputsCount: number,
    summary: string,
    txHash?: string,
    realGasUsed?: number
  ) => {
    const cleanHex = commandsHex.startsWith('0x') ? commandsHex.slice(2) : commandsHex;
    const commandCount = Math.floor(cleanHex.length / 2);
    const gasUsed = realGasUsed || (21000 + commandCount * 32000);
    const gasSavingsUSD = Number((commandCount * 3.45).toFixed(2));
    const effectiveHash = txHash || `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`;

    const result: UniversalRouterExecutionResult = {
      id: `exec-${Date.now()}`,
      hash: effectiveHash.length > 14 ? `${effectiveHash.slice(0, 8)}...${effectiveHash.slice(-6)}` : effectiveHash,
      commandsHex,
      commandCount,
      inputsCount,
      gasUsed,
      gasSavingsUSD,
      timestamp: Date.now(),
      status: 'confirmed',
      summary,
    };

    setUniversalRouterExecutions((prev) => [result, ...prev]);

    addToast({
      type: 'success',
      title: 'Universal Router Executed',
      description: `Executed ${commandCount} atomic commands on-chain via execute(). Saved ~$${gasSavingsUSD} in gas!`,
    });
  };

  const contextValue = useMemo(
    () => ({
      tokens,
      pools,
      userPositions,
      transactions,
      activeTransaction,
      launchpadProjects,
      settings,
      toasts,
      priceAlerts,
      activeView,
      setActiveView,
      tokenJars,
      feeAdapters,
      firepitAuctions,
      feePolicyTiers,
      feeEvents,
      permit2Allowances,
      permit2Signatures,
      universalRouterExecutions,
      startTransactionLifecycle,
      markTransactionSigning,
      markTransactionSigned,
      markTransactionPending,
      markTransactionConfirmed,
      markTransactionFailed,
      clearActiveTransaction,
      signPermit2Approval,
      revokePermit2Approval,
      executeUniversalRouterCalldata,
      sweepFeesToJar,
      burnUniInFirepit,
      updateFeePolicyFraction,
      updateSettings,
      addTransaction,
      clearTransactions,
      addToast,
      removeToast,
      positionsStatus,
      positionsIncomplete,
      refreshPositions,
      participateInLaunchpad,
      addPriceAlert,
      removePriceAlert,
      simulatePriceAlertTrigger,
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
      launchpadProjects,
      settings,
      toasts,
      priceAlerts,
      targetTradeToken,
      activeView,
      tokenJars,
      feeAdapters,
      firepitAuctions,
      feePolicyTiers,
      feeEvents,
      permit2Allowances,
      permit2Signatures,
      universalRouterExecutions,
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
