import { PageHeader } from '../common/PageHeader';
import React, { useDeferredValue, useEffect, useState, useMemo } from 'react';
import { useProtocol } from '../../context/ProtocolContext';
import { Token } from '../../types';
import { TokenIcon } from '../common/TokenIcon';
import { Button } from '../common/Button';
import { TokenSecurityBadge } from '../swap/TokenSecurityBadge';
import { ChainIcon } from '../common/ChainIcon';
import { getChainById } from '../../config/chains';
import { formatCompactUSD, formatPercent, formatTokenPrice } from '../../utils/format';
import {
  Search,
  TrendingUp,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Sparkles,
  Flame,
  Layers,
  DollarSign,
  Coins,
  Cpu,
} from 'lucide-react';

const PAGE_SIZE = 25;

type SortField = 'volume' | 'price' | 'change' | 'marketCap';

const SORT_COLUMNS: { field: SortField; label: string }[] = [
  { field: 'price', label: 'Price' },
  { field: 'change', label: '24h change' },
  { field: 'volume', label: '24h volume' },
  { field: 'marketCap', label: 'Market cap' },
];

const ChangePill: React.FC<{ value: number }> = ({ value }) => (
  <span
    className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono font-semibold tabular-nums ${
      value > 0
        ? 'bg-[var(--success-subtle)] text-[var(--success)]'
        : value < 0
        ? 'bg-[var(--error-subtle)] text-[var(--error)]'
        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
    }`}
  >
    {formatPercent(value)}
  </span>
);

export const ExploreView: React.FC = () => {
  const { tokens, tradeToken } = useProtocol();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'trending' | 'gainers' | 'defi' | 'stablecoin' | 'lst' | 'layer2' | 'ai' | 'meme'>('all');
  const [sortField, setSortField] = useState<SortField>('volume');
  const [sortAsc, setSortAsc] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const deferredQuery = useDeferredValue(searchQuery.trim().toLowerCase());

  useEffect(() => setVisibleCount(PAGE_SIZE), [deferredQuery, activeTab, sortField, sortAsc]);

  const categoryFilters = [
    { id: 'all', label: 'All Tokens' },
    { id: 'trending', label: 'Trending', icon: <Flame className="w-3.5 h-3.5 text-[var(--warning)]" /> },
    { id: 'gainers', label: 'Top Gainers', icon: <TrendingUp className="w-3.5 h-3.5 text-[var(--success)]" /> },
    { id: 'defi', label: 'DeFi', icon: <Layers className="w-3.5 h-3.5 text-indigo-500" /> },
    { id: 'stablecoin', label: 'Stablecoins', icon: <DollarSign className="w-3.5 h-3.5 text-[var(--success)]" /> },
    { id: 'lst', label: 'LST / Restaking', icon: <Coins className="w-3.5 h-3.5 text-cyan-500" /> },
    { id: 'layer2', label: 'Layer 2 & L1' },
    { id: 'ai', label: 'AI & Data', icon: <Cpu className="w-3.5 h-3.5 text-purple-500" /> },
    { id: 'meme', label: 'Memes', icon: <Sparkles className="w-3.5 h-3.5 text-[var(--error)]" /> },
  ];

  const filteredAndSortedTokens = useMemo(() => {
    let result = tokens.filter(
      (t) =>
        t.symbol.toLowerCase().includes(deferredQuery) ||
        t.name.toLowerCase().includes(deferredQuery) ||
        t.address.toLowerCase().includes(deferredQuery)
    );

    if (activeTab === 'trending') {
      result = result.filter((t) => t.isPopular || (t.volume24hUSD && t.volume24hUSD > 100000000));
    } else if (activeTab === 'gainers') {
      result = result.filter((t) => t.change24h > 0);
    } else if (activeTab !== 'all') {
      result = result.filter((t) => t.category === activeTab);
    }

    result.sort((a, b) => {
      let valA = 0;
      let valB = 0;
      if (sortField === 'volume') {
        valA = a.volume24hUSD || 0;
        valB = b.volume24hUSD || 0;
      } else if (sortField === 'price') {
        valA = a.priceUSD;
        valB = b.priceUSD;
      } else if (sortField === 'change') {
        valA = a.change24h;
        valB = b.change24h;
      } else if (sortField === 'marketCap') {
        valA = a.marketCapUSD || 0;
        valB = b.marketCapUSD || 0;
      }
      return sortAsc ? valA - valB : valB - valA;
    });

    return result;
  }, [tokens, deferredQuery, activeTab, sortField, sortAsc]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  const visibleTokens = filteredAndSortedTokens.slice(0, visibleCount);
  const remaining = filteredAndSortedTokens.length - visibleTokens.length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5 page-rise">
      <PageHeader
        title="Explore"
        accent="tokens"
        description={<>{tokens.length} tokens on Saydex. Prices refresh live. Volume and market cap cover all exchanges, from CoinGecko.</>}
      />

      <div className="glow-card bg-[var(--bg-surface)] border border-[var(--border-app)] rounded-2xl overflow-hidden">
        <div className="p-3 sm:p-4 flex flex-col-reverse lg:flex-row lg:items-center gap-3 border-b border-[var(--border-subtle)]">
          <div className="scroll-fade-x flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar" role="group" aria-label="Token category">
            {categoryFilters.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`tap px-3 min-h-[36px] rounded-xl text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap border ${
                  activeTab === tab.id
                    ? 'bg-[var(--primary-subtle)] text-[var(--primary)] font-semibold border-[var(--primary)]/30'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72 shrink-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-tertiary)]" />
            <input
              type="search"
              aria-label="Search tokens"
              placeholder="Search name or 0x address"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 min-h-[40px] rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--primary)] transition-colors"
            />
          </div>
        </div>

        {/* Phones: sort control and tappable rows */}
        <div className="md:hidden">
          <div className="px-4 py-2 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
            <label className="flex items-center gap-2">
              Sort by
              <select
                value={sortField}
                onChange={(e) => {
                  setSortField(e.target.value as SortField);
                  setSortAsc(false);
                }}
                className="min-h-[36px] rounded-lg bg-[var(--bg-input)] border border-[var(--border-app)] px-2 font-semibold text-[var(--text-primary)]"
              >
                {SORT_COLUMNS.map((c) => (
                  <option key={c.field} value={c.field}>{c.label}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setSortAsc(!sortAsc)}
              className="tap min-h-[36px] px-2 inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              {sortAsc ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />}
              {sortAsc ? 'Lowest first' : 'Highest first'}
            </button>
          </div>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {visibleTokens.map((tok) => {
              const chain = getChainById(tok.chainId || 1);
              return (
                <li key={`${tok.chainId}-${tok.address}-${tok.symbol}`}>
                  <button
                    type="button"
                    onClick={() => tradeToken(tok)}
                    className="w-full px-4 py-3 flex items-center gap-3 text-left active:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                  >
                    <span className="relative shrink-0">
                      <TokenIcon symbol={tok.symbol} icon={tok.icon} size="md" />
                      <ChainIcon chain={chain} size="xs" className="!absolute -bottom-0.5 -right-0.5 bg-[var(--bg-surface)]" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold text-sm text-[var(--text-primary)] truncate">{tok.symbol}</span>
                      <span className="block text-xs text-[var(--text-tertiary)] truncate">
                        {tok.name} on {chain.shortName}
                      </span>
                    </span>
                    <span className="shrink-0 flex flex-col items-end gap-1">
                      <span className="font-mono font-semibold text-sm tabular-nums text-[var(--text-primary)]">
                        {formatTokenPrice(tok.priceUSD)}
                      </span>
                      <ChangePill value={tok.priceUSD > 0 && tok.change24h !== 0 ? tok.change24h : NaN} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Tablets and up: sortable table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs font-semibold select-none">
              <tr>
                <th scope="col" className="py-2 px-4 font-semibold">Token</th>
                {SORT_COLUMNS.map(({ field, label }) => {
                  const active = sortField === field;
                  const Icon = !active ? ArrowUpDown : sortAsc ? ArrowUp : ArrowDown;
                  return (
                    <th
                      key={field}
                      scope="col"
                      aria-sort={active ? (sortAsc ? 'ascending' : 'descending') : 'none'}
                      className="py-2 px-4 text-right"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort(field)}
                        className={`tap inline-flex items-center gap-1 min-h-[32px] font-semibold cursor-pointer transition-colors hover:text-[var(--text-primary)] ${
                          active ? 'text-[var(--primary)]' : ''
                        }`}
                      >
                        {label}
                        <Icon className="w-3 h-3" />
                      </button>
                    </th>
                  );
                })}
                <th scope="col" className="py-2 px-4"><span className="sr-only">Trade</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {visibleTokens.map((tok) => {
                const chain = getChainById(tok.chainId || 1);
                return (
                  <tr
                    key={`${tok.chainId}-${tok.address}-${tok.symbol}`}
                    className="hover:bg-[var(--bg-surface-hover)] transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-3">
                        <span className="relative shrink-0">
                          <TokenIcon symbol={tok.symbol} icon={tok.icon} size="md" />
                          <ChainIcon chain={chain} size="xs" className="!absolute -bottom-0.5 -right-0.5 bg-[var(--bg-surface)]" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">{tok.symbol}</span>
                            <TokenSecurityBadge token={tok} chainId={tok.chainId || 1} variant="compact" />
                          </div>
                          <span className="text-xs text-[var(--text-tertiary)]">
                            {tok.name} on {chain.shortName}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatTokenPrice(tok.priceUSD)}
                    </td>
                    <td className="py-2.5 px-4 text-right"><ChangePill value={tok.priceUSD > 0 && tok.change24h !== 0 ? tok.change24h : NaN} /></td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {formatCompactUSD(tok.volume24hUSD)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {formatCompactUSD(tok.marketCapUSD)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => tradeToken(tok)}
                        aria-label={`Trade ${tok.symbol} on ${chain.shortName}`}
                        className="tap px-3 min-h-[32px] rounded-lg bg-[var(--bg-surface-elevated)] hover:bg-[var(--primary)] hover:text-[var(--on-primary)] border border-[var(--border-app)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        Trade
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filteredAndSortedTokens.length === 0 && (
          <p className="py-12 px-4 text-center text-sm text-[var(--text-secondary)]">
            {deferredQuery ? `No tokens match "${searchQuery}".` : 'No tokens in this category right now.'}
          </p>
        )}

        {remaining > 0 && (
          <div className="p-3 border-t border-[var(--border-subtle)] text-center">
            <Button variant="ghost" size="md" onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}>
              Show {Math.min(PAGE_SIZE, remaining)} more of {remaining}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
