import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowDownUp,
  Clock,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
  Loader2,
  Fuel,
  UserPlus,
  AlertCircle,
  Zap,
  TrendingUp,
} from 'lucide-react';
import { useWallet } from '../../context/WalletContext';
import { useProtocol } from '../../context/ProtocolContext';
import { getAllChains } from '../../config/chains';
import { Chain, Token } from '../../types';
import { ChainIcon } from '../common/ChainIcon';
import { TokenIcon } from '../common/TokenIcon';
import { Button } from '../common/Button';

interface BridgeCardProps {
  onOpenAuth: () => void;
}

type BridgeStage = 'idle' | 'locking' | 'relaying' | 'minting' | 'done';
type BridgeRouteId = 'best_return' | 'fastest' | 'lowest_gas';

export const BridgeCard: React.FC<BridgeCardProps> = ({ onOpenAuth }) => {
  const { isConnected, isReadOnly, selectedChain, getTokenBalance, address, formatAddress } = useWallet();
  const { tokens, addToast, addTransaction } = useProtocol();

  const chains = useMemo(() => getAllChains(), []);
  const [fromChainId, setFromChainId] = useState<number>(selectedChain.id);
  const [toChainId, setToChainId] = useState<number>(
    chains.find((c) => c.id !== selectedChain.id)?.id || 42161
  );
  const [amount, setAmount] = useState<string>('1.0');
  const [stage, setStage] = useState<BridgeStage>('idle');
  const [selectedRoute, setSelectedRoute] = useState<BridgeRouteId>('best_return');
  const [enableGasRefuel, setEnableGasRefuel] = useState<boolean>(false);
  const [sendToOther, setSendToOther] = useState<boolean>(false);
  const [customRecipient, setCustomRecipient] = useState<string>('');

  const fromChain: Chain = chains.find((c) => c.id === fromChainId) || chains[0];
  const toChain: Chain = chains.find((c) => c.id === toChainId) || chains[1] || chains[0];

  const bridgeTokens = useMemo(() => {
    const list = tokens.filter((t) => t.chainId === fromChain.id);
    if (list.length > 0) return list;
    return [
      {
        address: '0x0000000000000000000000000000000000000000',
        chainId: fromChain.id,
        symbol: fromChain.nativeCurrency.symbol,
        name: fromChain.nativeCurrency.name,
        decimals: 18,
        priceUSD: 2500,
        change24h: 0,
        icon: fromChain.icon,
        isVerified: true,
        isPopular: true,
      } as Token,
    ];
  }, [tokens, fromChain]);

  const [selectedSymbol, setSelectedSymbol] = useState<string>(bridgeTokens[0]?.symbol || 'ETH');
  const activeToken =
    bridgeTokens.find((t) => t.symbol === selectedSymbol) || bridgeTokens[0];

  const balance = isConnected ? getTokenBalance(activeToken, fromChain.id) : 0;
  const parsedAmount = parseFloat(amount) || 0;
  const refuelDeductionToken =
    enableGasRefuel && (activeToken.priceUSD || 0) > 0
      ? 3 / (activeToken.priceUSD || 1)
      : 0;

  const routeOptions = useMemo(() => {
    const base = Math.max(0, parsedAmount - refuelDeductionToken);
    return [
      {
        id: 'best_return' as BridgeRouteId,
        label: 'Best Return',
        provider: 'Example route A',
        eta: '~90s',
        feeRate: 0.0006,
        gasUSD: 0.42,
        output: Math.max(0, base * (1 - 0.0006)),
        badge: 'Recommended',
        icon: TrendingUp,
      },
      {
        id: 'fastest' as BridgeRouteId,
        label: 'Fastest Intent',
        provider: 'Example route B',
        eta: '~12s',
        feeRate: 0.0012,
        gasUSD: 0.55,
        output: Math.max(0, base * (1 - 0.0012)),
        badge: 'Instant',
        icon: Zap,
      },
      {
        id: 'lowest_gas' as BridgeRouteId,
        label: 'Lowest Gas',
        provider: 'Example route C',
        eta: '~3 min',
        feeRate: 0.0009,
        gasUSD: 0.18,
        output: Math.max(0, base * (1 - 0.0009)),
        badge: 'Eco',
        icon: Fuel,
      },
    ];
  }, [parsedAmount, refuelDeductionToken]);

  const activeRoute =
    routeOptions.find((r) => r.id === selectedRoute) || routeOptions[0];
  const isSameChain = fromChain.id === toChain.id;
  const isRecipientValid =
    !sendToOther || /^0x[a-fA-F0-9]{40}$/.test(customRecipient.trim());

  const handleSwapChains = () => {
    setFromChainId(toChainId);
    setToChainId(fromChainId);
  };

  const emitActivity = (statusLabel: string, active: boolean) => {
    window.dispatchEvent(
      new CustomEvent('saydex_live_activity', {
        detail: active
          ? {
              id: 'bridge-live',
              label: `Bridge preview: ${parsedAmount} ${activeToken.symbol} (${fromChain.shortName}→${toChain.shortName})`,
              stage: statusLabel,
            }
          : null,
      })
    );
  };

  const handleBridge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConnected || isReadOnly) {
      onOpenAuth();
      return;
    }
    if (isSameChain || parsedAmount <= 0 || !isRecipientValid || stage !== 'idle') return;

    setStage('locking');
    emitActivity(`Locking on ${fromChain.shortName}`, true);
    await new Promise((r) => setTimeout(r, 700));

    setStage('relaying');
    emitActivity(`Relaying via ${activeRoute.provider}`, true);
    await new Promise((r) => setTimeout(r, 850));

    setStage('minting');
    emitActivity(`Minting on ${toChain.shortName}`, true);
    await new Promise((r) => setTimeout(r, 700));

    setStage('done');
    emitActivity('Complete', false);

    const simHash = `0x${Array.from({ length: 64 }, () =>
      Math.floor(Math.random() * 16).toString(16)
    ).join('')}`;

    const destSuffix = sendToOther
      ? ` → ${formatAddress(customRecipient.trim(), 4)}`
      : '';
    const refuelSuffix = enableGasRefuel ? ' + $3 Gas Refuel' : '';

    addTransaction({
      hash: simHash,
      type: 'bridge',
      title: `Bridge preview: ${parsedAmount} ${activeToken.symbol}`,
      description: `${fromChain.shortName} → ${toChain.shortName} (${activeRoute.provider})${destSuffix}${refuelSuffix}`,
      status: 'confirmed',
      tokenIn: {
        symbol: activeToken.symbol,
        amount: parsedAmount.toString(),
        icon: activeToken.icon,
      },
      tokenOut: {
        symbol: activeToken.symbol,
        amount: activeRoute.output.toFixed(4),
        icon: activeToken.icon,
      },
      gasCostUSD: activeRoute.gasUSD,
      chainId: fromChain.id,
      userAddress: address || undefined,
    });

    addToast({
      type: 'info',
      title: 'Bridge preview finished',
      description: 'This was a simulation. No funds were moved.',
    });

    setTimeout(() => setStage('idle'), 1600);
  };

  const steps: { id: BridgeStage; label: string }[] = [
    { id: 'locking', label: `Lock on ${fromChain.shortName}` },
    { id: 'relaying', label: 'Relaying Intent' },
    { id: 'minting', label: `Deliver on ${toChain.shortName}` },
  ];

  const activeStepIdx =
    stage === 'locking' ? 0 : stage === 'relaying' ? 1 : stage === 'minting' ? 2 : stage === 'done' ? 3 : -1;

  return (
    <motion.form
      onSubmit={handleBridge}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16 }}
      className="saydex-card-elevated rounded-2xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Cross-Chain Bridge</h2>
          <p className="text-xs text-[var(--text-tertiary)]">
            Try the flow. No funds move yet.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--primary-subtle)] text-[var(--primary)] border border-[var(--primary)]/25">
          <Sparkles className="w-3 h-3" /> Preview
        </span>
      </div>

      <div
        role="note"
        className="flex items-start gap-2 p-3 rounded-xl bg-[var(--warning-subtle)] border border-[var(--warning)]/30 text-xs text-[var(--text-primary)]"
      >
        <AlertCircle className="w-4 h-4 shrink-0 text-[var(--warning)]" />
        <span>Bridging is a simulation. Routes, fees and times are examples, and nothing is sent from your wallet.</span>
      </div>

      {/* From / To Chain Selector */}
      <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="p-3 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
            From Network
          </span>
          <div className="flex items-center gap-2">
            <ChainIcon chain={fromChain} size="sm" />
            <select
              aria-label="From network"
              value={fromChainId}
              onChange={(e) => setFromChainId(Number(e.target.value))}
              className="tap w-full min-w-0 bg-transparent text-sm font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
            >
              {chains.map((c) => (
                <option key={c.id} value={c.id} className="bg-[var(--bg-surface)]">
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSwapChains}
          aria-label="Swap networks"
          className="tap-area flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-strong)] items-center justify-center text-[var(--primary)] cursor-pointer shadow-md spring-tactile"
        >
          <ArrowDownUp className="w-3.5 h-3.5 sm:rotate-90" />
        </button>

        <div className="p-3 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
            To Network
          </span>
          <div className="flex items-center gap-2">
            <ChainIcon chain={toChain} size="sm" />
            <select
              aria-label="To network"
              value={toChainId}
              onChange={(e) => setToChainId(Number(e.target.value))}
              className="tap w-full min-w-0 bg-transparent text-sm font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
            >
              {chains.map((c) => (
                <option key={c.id} value={c.id} className="bg-[var(--bg-surface)]">
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Asset & Amount */}
      <div className="p-3.5 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-2.5">
        <div className="flex items-center justify-between text-xs text-[var(--text-tertiary)]">
          <span>Bridge Amount</span>
          <button
            type="button"
            onClick={() => balance > 0 && setAmount(balance.toFixed(4))}
            className="tap-area font-mono hover:text-[var(--primary)] cursor-pointer"
          >
            Bal: {balance.toLocaleString(undefined, { maximumFractionDigits: 4 })} {activeToken.symbol}
          </button>
        </div>

        <div className="flex items-center gap-3">
          <input
            type="number"
            min="0"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            inputMode="decimal"
            aria-label="Bridge amount"
            className="w-full bg-transparent text-2xl sm:text-3xl font-bold font-mono text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none tabular-nums"
          />

          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] shrink-0">
            <TokenIcon symbol={activeToken.symbol} icon={activeToken.icon} size="sm" />
            <select
              aria-label="Asset"
              value={activeToken.symbol}
              onChange={(e) => setSelectedSymbol(e.target.value)}
              className="tap -my-2 bg-transparent text-sm font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
            >
              {bridgeTokens.map((t) => (
                <option key={t.symbol} value={t.symbol} className="bg-[var(--bg-surface)]">
                  {t.symbol}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 3-Route Comparison Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
          <span>Compare Bridge Routes</span>
          <span className="text-[var(--text-tertiary)] font-mono">Example figures</span>
        </div>
        <div className="grid grid-cols-1 gap-2">
          {routeOptions.map((route) => {
            const Icon = route.icon;
            const isSelected = route.id === selectedRoute;
            return (
              <button
                key={route.id}
                type="button"
                onClick={() => setSelectedRoute(route.id)}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center justify-between gap-2 ${
                  isSelected
                    ? 'bg-[var(--primary-subtle)] border-[var(--primary)]/50'
                    : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border-[var(--border-app)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      isSelected ? 'bg-[var(--primary)] text-[var(--on-primary)]' : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      <span>{route.label}</span>
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-app)] text-[var(--text-secondary)]">
                        {route.badge}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-tertiary)] truncate">
                      {route.provider} • <Clock className="w-2.5 h-2.5 inline" /> {route.eta} • Gas ~${route.gasUSD.toFixed(2)}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 font-mono">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    {route.output.toFixed(4)} {activeToken.symbol}
                  </div>
                  <div className="text-[11px] text-[var(--text-tertiary)]">
                    {(route.feeRate * 100).toFixed(2)}% fee
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Gas Refuel & Send-to-Other-Address Toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setEnableGasRefuel((v) => !v)}
          className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between cursor-pointer transition-colors ${
            enableGasRefuel
              ? 'bg-[var(--primary-subtle)] border-[var(--primary)]/40 text-[var(--primary)]'
              : 'bg-[var(--bg-subtle)] border-[var(--border-app)] text-[var(--text-secondary)]'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Fuel className="w-3.5 h-3.5" /> Gas Refuel (+$3)
          </span>
          <span className="text-[11px] font-mono">{enableGasRefuel ? 'ON' : 'OFF'}</span>
        </button>

        <button
          type="button"
          onClick={() => setSendToOther((v) => !v)}
          className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between cursor-pointer transition-colors ${
            sendToOther
              ? 'bg-[var(--primary-subtle)] border-[var(--primary)]/40 text-[var(--primary)]'
              : 'bg-[var(--bg-subtle)] border-[var(--border-app)] text-[var(--text-secondary)]'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <UserPlus className="w-3.5 h-3.5" /> Custom Recipient
          </span>
          <span className="text-[11px] font-mono">{sendToOther ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      <AnimatePresence>
        {sendToOther && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--text-tertiary)]">Destination Address on {toChain.shortName}</span>
                {customRecipient.trim().length > 0 && (
                  <span className={isRecipientValid ? 'text-[var(--success)]' : 'text-[var(--error)]'}>
                    {isRecipientValid ? 'Valid 0x' : 'Invalid 0x'}
                  </span>
                )}
              </div>
              <input
                type="text"
                value={customRecipient}
                onChange={(e) => setCustomRecipient(e.target.value)}
                placeholder="0x... destination wallet"
                className="w-full bg-transparent text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cross-Chain Progress Stepper */}
      <AnimatePresence>
        {stage !== 'idle' && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="p-3 rounded-xl bg-[var(--primary-subtle)] border border-[var(--primary)]/30 space-y-2"
          >
            <div className="grid grid-cols-3 gap-2">
              {steps.map((s, idx) => {
                const isDone = activeStepIdx > idx;
                const isCurrent = activeStepIdx === idx;
                return (
                  <div key={s.id} className="flex flex-col items-center text-center gap-1">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs border ${
                        isDone
                          ? 'bg-[var(--success)] border-[var(--success)] text-white'
                          : isCurrent
                          ? 'bg-[var(--primary)]/20 border-[var(--primary)] text-[var(--primary)]'
                          : 'bg-[var(--bg-surface)] border-[var(--border-app)] text-[var(--text-tertiary)]'
                      }`}
                    >
                      {isDone ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : isCurrent ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        idx + 1
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-[var(--text-primary)]">
                      {s.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {isConnected && isReadOnly && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400" />
          <span>Read-only session active. Connect a signing wallet to bridge assets.</span>
        </div>
      )}

      {!isConnected ? (
        <Button type="button" fullWidth size="lg" onClick={onOpenAuth}>
          Sign In to Bridge
        </Button>
      ) : isReadOnly ? (
        <Button type="button" variant="secondary" fullWidth size="lg" onClick={onOpenAuth}>
          Connect Signing Wallet
        </Button>
      ) : (
        <Button
          type="submit"
          fullWidth
          size="lg"
          isLoading={stage !== 'idle' && stage !== 'done'}
          disabled={isSameChain || parsedAmount <= 0 || !isRecipientValid || stage !== 'idle'}
        >
          {isSameChain
            ? 'Select Different Destination Network'
            : !isRecipientValid
            ? 'Enter Valid Destination Address'
            : stage === 'done'
            ? 'Preview finished'
            : `Preview bridge of ${parsedAmount > 0 ? parsedAmount : ''} ${activeToken.symbol}`}
        </Button>
      )}
    </motion.form>
  );
};
