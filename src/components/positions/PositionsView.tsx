import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Droplets, ExternalLink, Loader2, RotateCw, Wallet } from 'lucide-react';
import { useProtocol } from '../../context/ProtocolContext';
import { useWallet } from '../../context/WalletContext';
import { UserPosition } from '../../types';
import { liquidityService } from '../../services/liquidityService';
import { SendTransaction, displayUnits } from '../../utils/evm';
import { MAX_TICK, TICK_SPACING } from '../../utils/v3Math';
import { formatCompactUSD, formatRate } from '../../utils/format';
import { getChainById } from '../../config/chains';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { TokenIcon } from '../common/TokenIcon';
import { WalletModal } from '../common/lazyModals';

/** Prices of a range in token1 for one token0, with open ends in words. */
function rangeOf(p: UserPosition) {
  const end = Math.floor(MAX_TICK / TICK_SPACING[p.feeTier]) * TICK_SPACING[p.feeTier];
  return {
    low: p.onChain.tickLower <= -end ? '0' : formatRate(p.priceMin),
    high: p.onChain.tickUpper >= end ? 'no limit' : formatRate(p.priceMax),
  };
}

const EmptyState: React.FC<{ icon: React.ReactNode; title: string; text: string; children?: React.ReactNode }> = ({ icon, title, text, children }) => (
  <div className="p-8 sm:p-12 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-app)] text-center flex flex-col items-center space-y-4">
    <div className="w-14 h-14 rounded-2xl bg-[var(--primary-subtle)] border border-[var(--primary)]/30 flex items-center justify-center text-[var(--primary)]">{icon}</div>
    <div className="max-w-md space-y-1.5">
      <h2 className="text-lg font-bold text-[var(--text-primary)]">{title}</h2>
      <p className="text-sm text-[var(--text-secondary)]">{text}</p>
    </div>
    {children}
  </div>
);

export const PositionsView: React.FC<{ onNewPosition: () => void }> = ({ onNewPosition }) => {
  const { userPositions, positionsStatus, positionsIncomplete, refreshPositions } = useProtocol();
  const { isConnected, isReadOnly, selectedChain } = useWallet();
  const [isWalletOpen, setIsWalletOpen] = useState(false);
  const [open, setOpen] = useState<UserPosition | null>(null);

  if (!isConnected) {
    return (
      <>
        <EmptyState icon={<Wallet className="w-7 h-7" />} title="Connect a wallet" text={`Your Uniswap V3 positions on ${selectedChain.name} appear here.`}>
          <Button variant="primary" size="md" onClick={() => setIsWalletOpen(true)}>Connect Wallet</Button>
        </EmptyState>
        <WalletModal isOpen={isWalletOpen} onClose={() => setIsWalletOpen(false)} />
      </>
    );
  }
  const more = positionsIncomplete && (
    <p className="text-xs text-[var(--text-secondary)]">
      This wallet holds more positions than can be shown here. See all of them at{' '}
      <a href="https://app.uniswap.org/positions" target="_blank" rel="noopener noreferrer" className="underline text-[var(--text-primary)]">app.uniswap.org</a>.
    </p>
  );
  if (userPositions.length === 0) {
    if (positionsStatus === 'loading') {
      return <EmptyState icon={<Loader2 className="w-7 h-7 animate-spin" />} title="Reading your positions" text={`From ${selectedChain.name}.`} />;
    }
    if (positionsStatus === 'error') {
      return (
        <EmptyState icon={<AlertTriangle className="w-7 h-7" />} title="Could not read your positions" text="The network did not answer. Your positions are not affected.">
          <Button variant="primary" size="md" onClick={() => void refreshPositions()}>Try again</Button>
        </EmptyState>
      );
    }
    return (
      <EmptyState icon={<Droplets className="w-7 h-7" />} title={positionsIncomplete ? `No open positions found on ${selectedChain.name}` : `No positions on ${selectedChain.name}`} text="Add liquidity to a pool to earn a share of its swap fees.">
        <Button variant="primary" size="md" onClick={onNewPosition}>New position</Button>
        {more}
      </EmptyState>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 text-sm text-[var(--text-secondary)]">
        <span>{userPositions.length} on {selectedChain.name}</span>
        <button
          type="button"
          onClick={() => void refreshPositions()}
          disabled={positionsStatus === 'loading'}
          className="tap px-3 py-1.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <RotateCw className={`w-3.5 h-3.5 ${positionsStatus === 'loading' ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {more}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {userPositions.map((p) => {
          const { low, high } = rangeOf(p);
          const { token0, token1, amount0, amount1, fees0, fees1, liquidity } = p.onChain;
          return (
            <div key={p.id} className="bg-[var(--bg-surface)] border border-[var(--border-app)] rounded-2xl p-4 space-y-3.5 flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="flex -space-x-1.5 shrink-0">
                    <TokenIcon symbol={token0.symbol} icon={token0.icon} size="sm" />
                    <TokenIcon symbol={token1.symbol} icon={token1.icon} size="sm" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[var(--text-primary)] truncate">{token0.symbol} / {token1.symbol}</div>
                    <div className="text-[11px] text-[var(--text-tertiary)]">{p.feeTier / 10_000}% fee, #{p.id}</div>
                  </div>
                </div>
                <Badge variant={liquidity === 0n ? 'neutral' : p.inRange ? 'success' : 'warning'} size="sm">
                  {liquidity === 0n ? 'Closed' : p.inRange ? 'In range' : 'Out of range'}
                </Badge>
              </div>

              <dl className="space-y-1.5 text-xs tabular-nums flex-1">
                {[
                  ['Price range', `${low} to ${high}`],
                  ['Price now', `${formatRate(p.currentPrice)} ${token1.symbol}`],
                  [token0.symbol, displayUnits(amount0, token0.decimals)],
                  [token1.symbol, displayUnits(amount1, token1.decimals)],
                  ['Unclaimed fees', `${displayUnits(fees0, token0.decimals)} ${token0.symbol}, ${displayUnits(fees1, token1.decimals)} ${token1.symbol}`],
                  ...(!selectedChain.testnet && p.totalValueUSD > 0 ? [['Value', formatCompactUSD(p.totalValueUSD)]] : []),
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-[var(--text-tertiary)] shrink-0">{label}</dt>
                    <dd className="text-[var(--text-primary)] font-medium text-right break-words min-w-0">{value}</dd>
                  </div>
                ))}
              </dl>

              <Button variant="secondary" size="md" fullWidth disabled={isReadOnly} onClick={() => setOpen(p)}>
                {isReadOnly ? 'Watching only' : 'Withdraw or collect fees'}
              </Button>
            </div>
          );
        })}
      </div>

      {open && <WithdrawModal position={open} onClose={() => setOpen(null)} />}
    </div>
  );
};

type Stage = 'form' | 'checking' | 'approving' | 'confirming' | 'pending' | 'done' | 'waiting';

const WithdrawModal: React.FC<{ position: UserPosition; onClose: () => void }> = ({ position, onClose }) => {
  const { address, sendTransaction, refreshBalances } = useWallet();
  const { settings, addTransaction, refreshPositions } = useProtocol();
  const { onChain } = position;
  const { token0, token1, chainId } = onChain;
  const chain = getChainById(chainId);
  const [percent, setPercent] = useState(onChain.liquidity > 0n ? 100 : 0);
  const [stage, setStage] = useState<Stage>('form');
  const [error, setError] = useState('');
  const [hash, setHash] = useState('');

  const part = (value: bigint) => (value * BigInt(percent)) / 100n;
  const hasFees = onChain.fees0 > 0n || onChain.fees1 > 0n;

  const confirm = async () => {
    if (!address) return;
    setError('');
    const send: SendTransaction = async (tx) => {
      const sent = await sendTransaction(tx);
      setHash(sent.hash);
      addTransaction({
        hash: sent.hash,
        type: percent > 0 ? 'remove_liquidity' : 'claim_fees',
        title: `${percent > 0 ? `Withdraw ${percent}%` : 'Collect fees'}: ${token0.symbol} / ${token1.symbol}`,
        description: `Sent on ${chain.name}. Waiting for the network.`,
        status: 'pending',
        explorerUrl: `${chain.blockExplorerUrl}/tx/${sent.hash}`,
        gasCostUSD: 0,
        chainId,
        userAddress: address,
      });
      return sent;
    };
    try {
      const done = await liquidityService.withdraw({
        position: onChain,
        percent,
        owner: address,
        slippagePercent: settings.slippageTolerance,
        deadlineMinutes: settings.deadlineMinutes,
        send,
        onStage: setStage,
      });
      setStage(done.receipt ? 'done' : 'waiting');
      void refreshPositions();
      void refreshBalances(true, chainId);
    } catch (e: any) {
      setError(e?.message || 'Nothing was sent.');
      setStage('form');
    }
  };

  const finished = stage === 'done' || stage === 'waiting';
  return (
    <Modal isOpen onClose={onClose} title={`${token0.symbol} / ${token1.symbol}`} subtitle={`Position #${position.id} on ${chain.name}`} maxWidth="sm" showCloseButton={stage !== 'confirming'}>
      {stage === 'form' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-2">
            {[0, 25, 50, 100].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={percent === value}
                disabled={value > 0 && onChain.liquidity === 0n}
                onClick={() => setPercent(value)}
                className={`tap min-h-[40px] rounded-xl border text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                  percent === value
                    ? 'bg-[var(--primary-subtle)] border-[var(--primary)]/60 text-[var(--primary)]'
                    : 'bg-[var(--bg-subtle)] border-[var(--border-app)] text-[var(--text-secondary)]'
                }`}
              >
                {value === 0 ? 'Fees only' : `${value}%`}
              </button>
            ))}
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)] space-y-2 text-xs tabular-nums">
            <div className="text-[var(--text-tertiary)]">You get about</div>
            {[
              [token0, part(onChain.amount0) + onChain.fees0],
              [token1, part(onChain.amount1) + onChain.fees1],
            ].map(([token, value]: any) => (
              <div key={token.address} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-[var(--text-primary)]"><TokenIcon symbol={token.symbol} icon={token.icon} size="xs" /> {token.symbol}</span>
                <span className="font-semibold text-[var(--text-primary)]">{displayUnits(value, token.decimals)}</span>
              </div>
            ))}
            <p className="text-[var(--text-tertiary)]">Unclaimed fees are always included. Wrapped coins come back as the plain network coin.</p>
          </div>
          {error && <p role="alert" className="p-3 rounded-xl bg-[var(--error-subtle)] border border-[var(--error)]/40 text-xs text-[var(--text-primary)] break-words">{error}</p>}
          <Button variant="primary" size="lg" fullWidth disabled={percent === 0 && !hasFees} onClick={confirm}>
            {percent > 0 ? `Withdraw ${percent}%` : hasFees ? 'Collect fees' : 'No fees to collect'}
          </Button>
        </div>
      ) : (
        <div className="py-6 text-center space-y-4" aria-live="polite">
          {stage === 'done' ? (
            <CheckCircle2 className="w-12 h-12 mx-auto text-[var(--success)]" />
          ) : stage === 'waiting' ? (
            <Clock className="w-12 h-12 mx-auto text-[var(--warning)]" />
          ) : (
            <Loader2 className="w-10 h-10 mx-auto animate-spin text-[var(--primary)]" />
          )}
          <p className="text-sm text-[var(--text-secondary)]">
            {stage === 'done'
              ? 'Confirmed. The tokens are in your wallet.'
              : stage === 'waiting'
                ? 'The network has not confirmed this yet. It can still go through, so do not send it again.'
                : stage === 'confirming'
                  ? 'Confirm in your wallet.'
                  : stage === 'pending'
                    ? 'Sent. Waiting for the network.'
                    : 'Testing the transaction.'}
          </p>
          {hash && (
            <a href={`${chain.blockExplorerUrl}/tx/${hash}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm text-[var(--primary)] hover:underline">
              View on explorer <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {finished && <Button variant="primary" size="md" fullWidth onClick={onClose}>Close</Button>}
        </div>
      )}
    </Modal>
  );
};
