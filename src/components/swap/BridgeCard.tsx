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
  Layers,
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

export const BridgeCard: React.FC<BridgeCardProps> = ({ onOpenAuth }) => {
  const { isConnected, isReadOnly, selectedChain, getTokenBalance, address } = useWallet();
  const { tokens, addToast, addTransaction } = useProtocol();

  const chains = useMemo(() => getAllChains(), []);
  const [fromChainId, setFromChainId] = useState<number>(selectedChain.id);
  const [toChainId, setToChainId] = useState<number>(
    chains.find((c) => c.id !== selectedChain.id)?.id || 42161
  );
  const [amount, setAmount] = useState<string>('1.0');
  const [stage, setStage] = useState<BridgeStage>('idle');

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
  const bridgeFeeRate = 0.0008; // 0.08%
  const feeAmount = parsedAmount * bridgeFeeRate;
  const minReceived = Math.max(0, parsedAmount - feeAmount);
  const isSameChain = fromChain.id === toChain.id;

  const handleSwapChains = () => {
    setFromChainId(toChainId);
    setToChainId(fromChainId);
  };

  const handleBridge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConnected || isReadOnly) {
      onOpenAuth();
      return;
    }
    if (isSameChain || parsedAmount <= 0 || stage !== 'idle') return;

    setStage('locking');
    await new Promise((r) => setTimeout(r, 750));
    setStage('relaying');
    await new Promise((r) => setTimeout(r, 850));
    setStage('minting');
    await new Promise((r) => setTimeout(r, 750));
    setStage('done');

    const simHash = `0x${Array.from({ length: 64 }, () =>
      Math.floor(Math.random() * 16).toString(16)
    ).join('')}`;

    addTransaction({
      hash: simHash,
      type: 'bridge',
      title: `Bridge ${parsedAmount} ${activeToken.symbol}`,
      description: `${fromChain.shortName} → ${toChain.shortName} via Saydex HyperBridge`,
      status: 'confirmed',
      tokenIn: {
        symbol: activeToken.symbol,
        amount: parsedAmount.toString(),
        icon: activeToken.icon,
      },
      tokenOut: {
        symbol: activeToken.symbol,
        amount: minReceived.toFixed(4),
        icon: activeToken.icon,
      },
      explorerUrl: `${fromChain.blockExplorerUrl}/tx/${simHash}`,
      gasCostUSD: 0.45,
      chainId: fromChain.id,
      userAddress: address || undefined,
    });

    addToast({
      type: 'success',
      title: 'Cross-Chain Bridge Complete',
      description: `Bridged ${minReceived.toFixed(4)} ${activeToken.symbol} from ${fromChain.shortName} to ${toChain.shortName}.`,
    });

    setTimeout(() => setStage('idle'), 1800);
  };

  const steps: { id: BridgeStage; label: string }[] = [
    { id: 'locking', label: `Lock on ${fromChain.shortName}` },
    { id: 'relaying', label: 'Relaying Proof' },
    { id: 'minting', label: `Mint on ${toChain.shortName}` },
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
            Fast simulated multi-chain liquidity routing
          </p>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--primary-subtle)] text-[var(--primary)] border border-[var(--primary)]/25">
          <Sparkles className="w-3 h-3" /> HyperBridge
        </span>
      </div>

      {/* From / To Chain Selector */}
      <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="p-3 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
            From Network
          </span>
          <div className="flex items-center gap-2">
            <ChainIcon chain={fromChain} size="sm" />
            <select
              value={fromChainId}
              onChange={(e) => setFromChainId(Number(e.target.value))}
              className="w-full bg-transparent text-sm font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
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
          className="hidden sm:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-strong)] items-center justify-center text-[var(--primary)] cursor-pointer shadow-md spring-tactile"
        >
          <ArrowDownUp className="w-3.5 h-3.5 rotate-90" />
        </button>

        <div className="p-3 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
            To Network
          </span>
          <div className="flex items-center gap-2">
            <ChainIcon chain={toChain} size="sm" />
            <select
              value={toChainId}
              onChange={(e) => setToChainId(Number(e.target.value))}
              className="w-full bg-transparent text-sm font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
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
            className="font-mono hover:text-[var(--primary)] cursor-pointer"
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
            className="w-full bg-transparent text-2xl sm:text-3xl font-bold font-mono text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none tabular-nums"
          />

          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] shrink-0">
            <TokenIcon symbol={activeToken.symbol} icon={activeToken.icon} size="sm" />
            <select
              value={activeToken.symbol}
              onChange={(e) => setSelectedSymbol(e.target.value)}
              className="bg-transparent text-sm font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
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

      {/* Simulated Quote Card */}
      <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[var(--primary)]" /> Est. Arrival
          </span>
          <span className="font-mono font-semibold text-[var(--text-primary)]">~1–3 min</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[var(--info)]" /> Bridge Fee (0.08%)
          </span>
          <span className="font-mono text-[var(--text-primary)]">
            {feeAmount.toFixed(5)} {activeToken.symbol}
          </span>
        </div>
        <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border-app)]">
          <span className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--success)]" /> Minimum Received
          </span>
          <span className="font-mono font-bold text-[var(--primary)]">
            {minReceived.toFixed(4)} {activeToken.symbol}
          </span>
        </div>
      </div>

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
                    <span className="text-[10px] font-medium text-[var(--text-primary)]">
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
          disabled={isSameChain || parsedAmount <= 0 || stage !== 'idle'}
        >
          {isSameChain
            ? 'Select Different Destination Network'
            : stage === 'done'
            ? 'Bridge Complete!'
            : `Bridge ${parsedAmount > 0 ? parsedAmount : ''} ${activeToken.symbol}`}
        </Button>
      )}
    </motion.form>
  );
};
