import { PageHeader } from '../common/PageHeader';
import React, { useEffect, useState } from 'react';
import { useProtocol } from '../../context/ProtocolContext';
import { useWallet } from '../../context/WalletContext';
import { getUniswapV3Deployment } from '../../config/uniswapV3Contracts';
import { LiquidityPool } from '../../types';
import { formatCompactUSD, formatRate } from '../../utils/format';
import { isAddress } from '../../utils/evm';
import { readPoolLink } from '../../utils/poolLink';
import { ALL_CHAINS } from '../../config/chains';
import { poolService } from '../../services/poolService';
import { TokenIcon } from '../common/TokenIcon';
import { Button } from '../common/Button';
import { AddLiquidityModal } from './AddLiquidityModal';
import { PositionsView } from '../positions/PositionsView';
import { Plus, Search, RotateCw, Droplets, Sparkles, Layers, WalletCards, AlertTriangle } from 'lucide-react';

const formatApr = (apr?: number) => (apr ? `${apr < 10 ? apr.toFixed(2) : apr.toFixed(1)}%` : '—');

export const PoolsView: React.FC = () => {
  const { pools, isLoadingPools, poolsError, refreshPools, userPositions, activeView } = useProtocol();
  const { selectedChain, switchChain } = useWallet();
  const [activeSubTab, setActiveSubTab] = useState<'pools' | 'positions'>(activeView === 'positions' ? 'positions' : 'pools');
  const [link] = useState(() => readPoolLink(window.location.search));
  const [searchQuery, setSearchQuery] = useState(link?.address || '');
  const [selectedPoolForDeposit, setSelectedPoolForDeposit] = useState<LiquidityPool | null>(null);
  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);

  const hasDeployment = Boolean(getUniswapV3Deployment(selectedChain.id));
  // A pool link names its network. Open it once, then leave the choice to the person.
  useEffect(() => {
    if (link && link.chainId !== selectedChain.id && ALL_CHAINS.some((c) => c.id === link.chainId)) void switchChain(link.chainId);
  }, []);

  // An address is looked up on the network itself, so pools that are not in the list can be found too.
  const typedAddress = searchQuery.trim();
  const lookupKey = isAddress(typedAddress) && hasDeployment ? `${selectedChain.id}:${typedAddress.toLowerCase()}` : '';
  const [lookup, setLookup] = useState<{ key: string; pools: LiquidityPool[]; failed?: boolean } | null>(null);
  useEffect(() => {
    if (!lookupKey) return;
    let current = true;
    poolService.findByAddress(selectedChain.id, typedAddress).then(
      (found) => current && setLookup({ key: lookupKey, pools: found }),
      () => current && setLookup({ key: lookupKey, pools: [], failed: true })
    );
    return () => {
      current = false;
    };
  }, [lookupKey]);
  const found = lookup?.key === lookupKey ? lookup : null;
  const isLookingUp = Boolean(lookupKey && !found);

  const [onlyCommunity, setOnlyCommunity] = useState(false);
  const communityCount = pools.filter((p) => p.chainId === selectedChain.id && p.community).length;
  const isCommunityView = onlyCommunity && communityCount > 0 && !lookupKey;
  const filteredPools = lookupKey
    ? found?.pools || []
    : pools.filter(
        (p) => p.chainId === selectedChain.id && (!isCommunityView || p.community) && `${p.token0.symbol}/${p.token1.symbol}`.toLowerCase().includes(searchQuery.toLowerCase().trim())
      );
  const isReading = isLookingUp || (!lookupKey && isLoadingPools);
  const isUnlisted = (p: LiquidityPool) => !p.token0.isVerified || !p.token1.isVerified;
  const hasUnlisted = filteredPools.some((p) => !p.saved && isUnlisted(p));
  const totalPoolsTvl = filteredPools.reduce((acc, p) => acc + (p.tvlUSD || 0), 0);
  const total24hFees = filteredPools.reduce((acc, p) => acc + p.fees24hUSD, 0);
  const topAprPool = filteredPools.length > 0
    ? filteredPools.reduce((prev, curr) => ((curr.apr || 0) > (prev.apr || 0) ? curr : prev), filteredPools[0])
    : null;

  const handleOpenDeposit = (pool?: LiquidityPool) => {
    setSelectedPoolForDeposit(pool || null);
    setIsDepositModalOpen(true);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 page-rise">
      {/* Top Header & New Position CTA */}
      <PageHeader
        title="Liquidity"
        accent="pools"
        description={<>Provide liquidity in a price range on {selectedChain.name} and earn a share of swap fees.</>}
        actions={
          <>
          {activeSubTab === 'pools' && (
            <button
              onClick={() => refreshPools()}
              disabled={isLoadingPools}
              className="tap px-3 py-1.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              title="Refresh on-chain liquidity data"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isLoadingPools ? 'animate-spin text-[var(--primary)]' : ''}`} />
              <span>{isLoadingPools ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          )}

          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-4 h-4" />}
            disabled={!hasDeployment}
            onClick={() => handleOpenDeposit()}
          >
            New position
          </Button>
          </>
        }
      />

      {/* Pools or your positions */}
      <div className="flex items-center gap-1.5 p-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-app)] w-fit">
        <button
          onClick={() => setActiveSubTab('pools')}
          className={`tap flex items-center gap-1.5 px-4 min-h-[36px] rounded-full text-xs font-semibold transition cursor-pointer ${
            activeSubTab === 'pools'
              ? 'bg-[var(--bg-surface)] text-[var(--primary)] border border-[var(--border-strong)] shadow-xs'
              : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Droplets className="w-3.5 h-3.5" />
          <span>All Pools</span>
        </button>

        <button
          onClick={() => setActiveSubTab('positions')}
          className={`tap flex items-center gap-1.5 px-4 min-h-[36px] rounded-full text-xs font-semibold transition cursor-pointer ${
            activeSubTab === 'positions'
              ? 'bg-[var(--bg-surface)] text-[var(--primary)] border border-[var(--border-strong)] shadow-xs'
              : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <WalletCards className="w-3.5 h-3.5" />
          <span>Your Positions</span>
          {userPositions.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[var(--primary)]/20 text-[var(--primary)] text-[11px] font-mono">
              {userPositions.length}
            </span>
          )}
        </button>
      </div>

      {/* If "Your Positions" tab is selected, render Position Manager */}
      {activeSubTab === 'positions' ? (
        <PositionsView onNewPosition={() => handleOpenDeposit()} />
      ) : (
        <>
          {/* Global Pool Highlights for Selected Chain */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 [&>*:first-child]:col-span-2 sm:[&>*:first-child]:col-span-1">
            <div className="glow-card p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-app)] shadow-xs">
              <span className="block text-xs text-[var(--text-tertiary)]">Total value locked ({selectedChain.shortName})</span>
              <div className="landing-display text-3xl font-semibold tabular-nums text-[var(--text-primary)] mt-1">
                {formatCompactUSD(totalPoolsTvl)}
              </div>
              <span className="text-[11px] text-[var(--text-secondary)] mt-0.5 block">Across {filteredPools.length} pools</span>
            </div>

            <div className="glow-card p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-app)] shadow-xs">
              <span className="block text-xs text-[var(--text-tertiary)]">24h fees</span>
              <div className="landing-display text-3xl font-semibold tabular-nums text-[var(--primary)] mt-1">
                {formatCompactUSD(total24hFees)}
              </div>
              <span className="text-[11px] text-[var(--text-secondary)] mt-0.5 block">
                Estimated from 24h volume
              </span>
            </div>

            <div className="glow-card p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-app)] shadow-xs">
              <span className="block text-xs text-[var(--text-tertiary)]">Highest estimated APR</span>
              <div className="landing-display text-3xl font-semibold tabular-nums text-[var(--success)] mt-1">
                {formatApr(topAprPool?.apr)}
              </div>
              <span className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5 block">
                {topAprPool?.apr ? `${topAprPool.token0.symbol}/${topAprPool.token1.symbol} (${(topAprPool.feeTier / 10000).toFixed(2)}%)` : 'Needs 24h volume data'}
              </span>
            </div>
          </div>

          {poolsError && (
            <p role="alert" className="rounded-xl border border-[var(--border-app)] bg-[var(--bg-surface)] px-4 py-3 text-sm text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--warning)]">Could not read the pools.</span> The network did not answer. Use Refresh to try again.
            </p>
          )}

          {/* Pools Table Card */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-app)] rounded-2xl overflow-hidden shadow-xs">
            {/* Filter bar */}
            <div className="p-4 border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative sm:max-w-xs w-full">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-tertiary)]" />
                <input
                  type="text"
                  aria-label="Search pools"
                  placeholder="Pair, token or pool address"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 min-h-[40px] rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--primary)] transition"
                />
              </div>

              <div className="flex items-center gap-3 text-xs text-[var(--text-tertiary)] font-mono">
                {communityCount > 0 && !lookupKey && (
                  <button
                    type="button"
                    aria-pressed={onlyCommunity}
                    onClick={() => setOnlyCommunity(!onlyCommunity)}
                    className={`tap px-3 min-h-[32px] rounded-full border font-sans font-semibold transition cursor-pointer ${
                      onlyCommunity
                        ? 'bg-[var(--primary-subtle)] text-[var(--primary)] border-[var(--primary)]/30'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-app)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Community ({communityCount})
                  </button>
                )}
                <span>{lookupKey ? `${filteredPools.length} found by address on ${selectedChain.name}` : `${filteredPools.length} pools on ${selectedChain.name}`}</span>
              </div>
            </div>

            {hasUnlisted && (
              <p role="alert" className="flex items-start gap-2 px-4 py-3 border-b border-[var(--border-subtle)] text-xs text-[var(--text-primary)]">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--warning)]" />
                <span>{lookupKey && filteredPools.length === 1 ? 'This pool has' : 'Some of these pools have'} a token that Saydex does not list. Anyone can create a token with a familiar name. Check its address before you deposit.</span>
              </p>
            )}

            {/* Table Desktop / Card Mobile */}
            <div className="overflow-x-auto">
              {filteredPools.length > 0 ? (
                <>
                <ul className="md:hidden divide-y divide-[var(--border-subtle)]">
                  {filteredPools.map((pool) => (
                    <li key={`m-${pool.id}`}>
                      <button
                        type="button"
                        onClick={() => handleOpenDeposit(pool)}
                        className="w-full px-4 py-3 flex items-center gap-3 text-left active:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                      >
                        <span className="flex -space-x-2 shrink-0">
                          <TokenIcon symbol={pool.token0.symbol} icon={pool.token0.icon} size="md" />
                          <TokenIcon symbol={pool.token1.symbol} icon={pool.token1.icon} size="md" />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block font-semibold text-sm text-[var(--text-primary)] truncate">
                            {pool.token0.symbol} / {pool.token1.symbol}
                            {pool.saved && <span className="ml-1.5 text-xs text-[var(--primary)]">Yours</span>}
                            {pool.community && <span className="ml-1.5 text-xs font-normal text-[var(--text-tertiary)]">Community</span>}
                          </span>
                          <span className="block text-xs text-[var(--text-tertiary)]">
                            {pool.feePercent}% fee, {formatCompactUSD(pool.tvlUSD)} TVL
                            {isUnlisted(pool) && <span className="block text-[var(--warning)]">Unlisted token</span>}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block font-mono font-semibold text-sm text-[var(--success)]">{formatApr(pool.apr)}</span>
                          <span className="block text-xs text-[var(--text-tertiary)]">Est. APR</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <table className="hidden md:table w-full text-left text-xs">
                  <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] text-[var(--text-tertiary)] font-semibold text-xs">
                    <tr>
                      <th className="py-3 px-4">Pool Pair</th>
                      <th className="py-3 px-4">Fee Tier</th>
                      <th className="py-3 px-4 text-right">TVL</th>
                      <th className="py-3 px-4 text-right">24h Volume</th>
                      <th className="py-3 px-4 text-right">24h Fees</th>
                      <th className="py-3 px-4 text-right">Estimated APR</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredPools.map((pool) => (
                      <tr
                        key={pool.id}
                        className="hover:bg-[var(--bg-surface-hover)] transition-colors group"
                      >
                        {/* Pair */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="flex -space-x-1.5">
                              <TokenIcon symbol={pool.token0.symbol} icon={pool.token0.icon} size="sm" />
                              <TokenIcon symbol={pool.token1.symbol} icon={pool.token1.icon} size="sm" />
                            </div>
                            <div>
                              <div className="font-bold text-sm text-[var(--text-primary)] flex items-center gap-1.5">
                                <span>{pool.token0.symbol} / {pool.token1.symbol}</span>
                                {pool.saved && <span className="px-1.5 py-0.5 rounded-md bg-[var(--primary-subtle)] text-[var(--primary)] text-[11px] font-semibold">Yours</span>}
                                {pool.community && <span className="px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary)] text-[11px] font-semibold">Community</span>}
                                {isUnlisted(pool) && <span className="text-[var(--warning)] text-[11px] font-semibold">Unlisted token</span>}
                              </div>
                              <div className="text-[11px] text-[var(--text-tertiary)] font-mono">
                                1 {pool.token0.symbol} ≈ {formatRate(pool.currentPrice)} {pool.token1.symbol}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Fee Tier */}
                        <td className="py-3.5 px-4">
                          <span className="font-mono font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-app)] text-[var(--text-secondary)]">
                            {pool.feePercent}%
                          </span>
                        </td>

                        {/* TVL */}
                        <td className="py-3.5 px-4 text-right font-mono font-semibold text-[var(--text-primary)]">
                          {formatCompactUSD(pool.tvlUSD)}
                        </td>

                        {/* 24h Volume */}
                        <td className="py-3.5 px-4 text-right font-mono text-[var(--text-secondary)]">
                          {formatCompactUSD(pool.volume24hUSD)}
                        </td>

                        {/* 24h Fees */}
                        <td className="py-3.5 px-4 text-right font-mono text-[var(--text-secondary)]">
                          {formatCompactUSD(pool.fees24hUSD)}
                        </td>

                        {/* APR */}
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-[var(--success)]">
                          {formatApr(pool.apr)}
                        </td>

                        {/* CTA */}
                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => handleOpenDeposit(pool)}
                            className="tap px-3 min-h-[32px] rounded-lg bg-[var(--primary-subtle)] text-[var(--primary)] hover:bg-[var(--primary)] hover:text-[var(--on-primary)] font-semibold text-xs transition cursor-pointer border border-[var(--primary)]/30 inline-flex items-center gap-1"
                          >
                            Deposit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </>
              ) : (
                <div className="p-12 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-app)] flex items-center justify-center mx-auto text-[var(--text-tertiary)]">
                    <Droplets className="w-6 h-6 text-[var(--primary)] opacity-70" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {isReading ? 'Reading pools from the network' : !hasDeployment ? `Pools are not available on ${selectedChain.name}` : found?.failed ? 'The network did not answer' : lookupKey ? `No pool at this address on ${selectedChain.name}` : searchQuery ? 'No pool matches your search' : `No pools found on ${selectedChain.name}`}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                      {isReading ? 'This takes a few seconds.' : found?.failed ? 'Check your connection, then search again.' : hasDeployment ? 'You can create one and set its starting price.' : 'Saydex does not work with pools on this network. Choose another one.'}
                    </p>
                  </div>
                  {hasDeployment && !isReading && <div className="pt-2">
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Plus className="w-4 h-4" />}
                      onClick={() => handleOpenDeposit()}
                    >
                      Create a pool
                    </Button>
                  </div>}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Add Liquidity Modal */}
      {isDepositModalOpen && hasDeployment && (
        <AddLiquidityModal
          isOpen={isDepositModalOpen}
          onClose={() => {
            setIsDepositModalOpen(false);
            setSelectedPoolForDeposit(null);
          }}
          pool={selectedPoolForDeposit || undefined}
        />
      )}
    </div>
  );
};
