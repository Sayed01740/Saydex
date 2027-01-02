import React, { useCallback, useEffect, useState } from 'react';
import { Layers, RefreshCw, Trophy } from 'lucide-react';
import { POINTS } from '../../config/points';
import { useProtocol } from '../../context/ProtocolContext';
import { useWallet } from '../../context/WalletContext';
import { getTopWallets, getWalletPoints, type PointsEntry, type TopWallet, type WalletPoints } from '../../services/pointsService';
import { Button } from '../common/Button';
import { Web3AuthModal } from '../common/lazyModals';
import { PageHeader } from '../common/PageHeader';
import { InvitePanel } from './InvitePanel';

const count = (n: number) => n.toLocaleString();
const dollars = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const REASON: Record<PointsEntry['reason'], string> = {
  bridge: 'Bridge',
  swap: 'Swap through Relay',
  'first-bridge': 'First bridge bonus',
  referral: "Friend's trade",
};

const RULES = [
  [`${POINTS.bridge} points`, 'for each $1 you bridge'],
  [`${POINTS.swap} points`, 'for each $1 you swap through Relay'],
  [`${POINTS.firstBridge} points`, `once, for your first bridge of $${POINTS.firstBridgeUsd} or more`],
];

type Loaded<T> = T | 'loading' | 'failed';

const Panel: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-app)] shadow-xs">
    <h2 className="px-4 sm:px-5 py-3.5 text-sm font-semibold text-[var(--text-primary)] border-b border-[var(--border-subtle)]">{title}</h2>
    {children}
  </section>
);

const Message: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="px-4 sm:px-5 py-8 text-sm text-center text-[var(--text-secondary)]">{children}</p>
);

const Skeleton = () => (
  <div className="p-4 sm:p-5 space-y-3" role="status" aria-label="Loading">
    {[0, 1, 2].map((i) => (
      <div key={i} className="h-9 rounded-lg bg-[var(--bg-subtle)] shimmer-wave" />
    ))}
  </div>
);

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div>
    <dt className="text-xs text-[var(--text-tertiary)]">{label}</dt>
    <dd className="mt-1 text-2xl sm:text-3xl font-semibold tabular-nums text-[var(--text-primary)]">{value}</dd>
  </div>
);

const History: React.FC<{ mine: WalletPoints }> = ({ mine }) => {
  if (!mine.history.length) return <Message>No points yet. They show up here within a few minutes of a bridge or Relay swap finishing.</Message>;
  return (
    <>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {mine.history.map((entry) => (
          <li key={entry.id} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">{REASON[entry.reason]}</div>
              <div className="text-xs text-[var(--text-tertiary)] tabular-nums">
                {day(entry.at)}
                {(entry.reason === 'bridge' || entry.reason === 'swap') && (
                  <>
                    {' · '}
                    {dollars(entry.usd)}
                    {' · '}
                    <a href={`https://relay.link/transaction/${entry.id}`} target="_blank" rel="noopener noreferrer" className="tap-area underline hover:text-[var(--text-primary)]">
                      Details
                    </a>
                  </>
                )}
              </div>
            </div>
            <span className="text-sm font-semibold tabular-nums text-[var(--primary)] shrink-0">+{count(entry.points)}</span>
          </li>
        ))}
      </ul>
      {mine.entries > mine.history.length && (
        <p className="px-4 sm:px-5 py-3 text-xs text-[var(--text-tertiary)] border-t border-[var(--border-subtle)]">
          The latest {mine.history.length} of {count(mine.entries)}. Your total counts them all.
        </p>
      )}
    </>
  );
};

const TopList: React.FC<{ top: TopWallet[]; you?: { wallet: string; points: number } }> = ({ top, you }) => {
  if (!top.length) return <Message>Nobody has points yet. The first bridge takes first place.</Message>;
  return (
    <ol className="max-h-[34rem] overflow-y-auto divide-y divide-[var(--border-subtle)]" tabIndex={0} aria-label="Top wallets">
      {top.map((row, i) => {
        const isYou = you?.wallet === row.wallet && you.points === row.points;
        return (
          <li key={i} className={`px-4 sm:px-5 py-2.5 flex items-center gap-3 text-sm tabular-nums ${isYou ? 'bg-[var(--primary-subtle)]' : ''}`}>
            <span className={`w-8 shrink-0 ${row.rank <= 3 ? 'font-semibold text-[var(--primary)]' : 'text-[var(--text-tertiary)]'}`}>{row.rank}</span>
            <span className="min-w-0 flex-1 font-mono text-[var(--text-primary)]">
              {row.wallet}
              {isYou && <span className="ml-2 font-sans text-xs font-semibold text-[var(--primary)]">You</span>}
            </span>
            <span className="font-semibold text-[var(--text-primary)]">{count(row.points)}</span>
          </li>
        );
      })}
    </ol>
  );
};

export const PointsView: React.FC = () => {
  const { isConnected, address, formatAddress } = useWallet();
  const { setActiveView } = useProtocol();
  const wallet = isConnected && address ? address.toLowerCase() : null;
  const [mine, setMine] = useState<Loaded<WalletPoints>>('loading');
  const [top, setTop] = useState<Loaded<TopWallet[]>>('loading');
  const [round, setRound] = useState(0);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  useEffect(() => {
    if (!wallet) return;
    // An answer for a wallet that is no longer connected is dropped.
    let stale = false;
    setMine('loading');
    getWalletPoints(wallet).then((p) => !stale && setMine(p), () => !stale && setMine('failed'));
    return () => {
      stale = true;
    };
  }, [wallet, round]);

  useEffect(() => {
    let stale = false;
    setTop('loading');
    getTopWallets().then((t) => !stale && setTop(t), () => !stale && setTop('failed'));
    return () => {
      stale = true;
    };
  }, [round]);

  const refresh = useCallback(() => setRound((n) => n + 1), []);
  const openBridge = () => {
    setActiveView('swap');
    setTimeout(() => window.dispatchEvent(new CustomEvent('saydex_trade_tab', { detail: 'bridge' })), 30);
  };
  const isLoading = top === 'loading' || (!!wallet && mine === 'loading');
  const failed = (
    <Message>
      Points could not be loaded.{' '}
      <button type="button" onClick={refresh} className="tap-area underline text-[var(--primary)] cursor-pointer">
        Try again
      </button>
    </Message>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 page-rise">
      <PageHeader
        title="Your"
        accent="points"
        description="Points show how much you have used Saydex. They are not money or a token, and they promise no reward."
        actions={
          <>
            <button
              type="button"
              onClick={refresh}
              disabled={isLoading}
              aria-label="Refresh points"
              className="tap p-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] border border-[var(--border-app)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <Button size="sm" onClick={openBridge} leftIcon={<Layers className="w-3.5 h-3.5" />}>
              Bridge
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
        <div className="lg:col-span-3 space-y-5 min-w-0">
          {!wallet ? (
            <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-app)] p-8 text-center space-y-4">
              <Trophy className="w-8 h-8 mx-auto text-[var(--primary)]" />
              <p className="text-sm text-[var(--text-secondary)]">Connect a wallet to see its points and history.</p>
              <Button onClick={() => setIsAuthModalOpen(true)}>Connect wallet</Button>
            </section>
          ) : (
            <>
              <Panel title={`Points of ${formatAddress(address, 4)}`}>
                {mine === 'loading' ? (
                  <Skeleton />
                ) : mine === 'failed' ? (
                  failed
                ) : (
                  <dl className="p-4 sm:p-5 grid grid-cols-2 gap-4">
                    <Stat label="Points" value={count(mine.points)} />
                    <Stat label="Rank" value={mine.rank ? `#${count(mine.rank)}` : '—'} />
                  </dl>
                )}
              </Panel>
              {typeof mine === 'object' && (
                <>
                  <Panel title="Invite friends">
                    <InvitePanel key={wallet} wallet={wallet} invite={mine.invite} />
                  </Panel>
                  <Panel title="History">
                    <History mine={mine} />
                  </Panel>
                </>
              )}
            </>
          )}

          <Panel title="How to earn">
            <ul className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
              {RULES.map(([points, what]) => (
                <li key={points}>
                  <div className="text-base font-semibold text-[var(--text-primary)]">{points}</div>
                  <div className="text-xs text-[var(--text-secondary)]">{what}</div>
                </li>
              ))}
            </ul>
            <p className="px-4 sm:px-5 pb-4 text-xs text-[var(--text-tertiary)]">
              Swaps through Saydex Route earn no points for now. <a href="/docs/points" className="underline hover:text-[var(--text-primary)]">All the rules</a>
            </p>
          </Panel>
        </div>

        <div className="lg:col-span-2 min-w-0">
          <Panel title="Top 100">
            {top === 'loading' ? (
              <Skeleton />
            ) : top === 'failed' ? (
              failed
            ) : (
              <TopList top={top} you={wallet && typeof mine === 'object' ? { wallet: mine.wallet, points: mine.points } : undefined} />
            )}
          </Panel>
        </div>
      </div>

      <Web3AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
    </div>
  );
};
