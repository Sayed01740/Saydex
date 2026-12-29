import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, LayoutGrid, Loader2, Search } from 'lucide-react';
import { Modal } from '../common/Modal';
import { ChainIcon } from '../common/ChainIcon';
import { TokenIcon } from '../common/TokenIcon';
import { NATIVE, otherNetworks, RelayChain, RelayToken, searchRelayTokens, TokenSection } from '../../services/relayService';

interface RelayTokenPickerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  chains: RelayChain[];
  chainId: number;
  onSelect: (token: RelayToken) => void;
}

const ALL = 0;
const shorten = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

const SearchBox: React.FC<{ value: string; onChange: (value: string) => void; label: string; placeholder: string }> = ({
  value,
  onChange,
  label,
  placeholder,
}) => (
  <label className="flex items-center gap-2.5 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)]">
    <Search className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]" />
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      className="w-full min-w-0 h-11 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
    />
  </label>
);

const AllIcon = () => (
  <span className="w-6 h-6 shrink-0 inline-flex items-center justify-center rounded-full bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]">
    <LayoutGrid className="w-3.5 h-3.5" />
  </span>
);

export const RelayTokenPicker: React.FC<RelayTokenPickerProps> = ({ isOpen, onClose, title, chains, chainId, onSelect }) => {
  const [activeId, setActiveId] = useState(chainId);
  const [term, setTerm] = useState('');
  const [networkTerm, setNetworkTerm] = useState('');
  // Phones show one list at a time; wider screens show both side by side.
  const [showNetworks, setShowNetworks] = useState(false);
  const [found, setFound] = useState<TokenSection[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [unverified, setUnverified] = useState<RelayToken | null>(null);

  const single = chains.length === 1;
  const chain = chains.find((c) => c.id === activeId);
  const byId = useMemo(() => new Map(chains.map((c) => [c.id, c])), [chains]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveId(chainId);
    setTerm('');
    setNetworkTerm('');
    setShowNetworks(false);
    setUnverified(null);
  }, [isOpen, chainId]);

  useEffect(() => {
    if (!isOpen || !chains.length) return;
    const controller = new AbortController();
    setFound(null);
    setFailed(false);
    const timer = setTimeout(
      () =>
        searchRelayTokens(chain ? [chain] : chains, term, controller.signal)
          .then((list) => !controller.signal.aborted && setFound(list))
          .catch(() => !controller.signal.aborted && setFailed(true)),
      term ? 300 : 0
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, chains, chain, term]);

  const choose = (token: RelayToken) => {
    onSelect(token);
    onClose();
  };

  const pickNetwork = (id: number) => {
    setActiveId(id);
    setShowNetworks(false);
    setNetworkTerm('');
  };

  const matches = (name: string) => name.toLowerCase().includes(networkTerm.trim().toLowerCase());
  const shownChains = chains.filter((c) => matches(c.name));
  const shownOthers = otherNetworks.filter((c) => !byId.has(c.id) && matches(c.name));
  const networkRow = (id: number, name: string, icon: React.ReactNode) => (
    <button
      key={id}
      type="button"
      aria-pressed={id === activeId}
      onClick={() => pickNetwork(id)}
      className={`w-full flex items-center gap-2.5 px-2.5 min-h-11 sm:min-h-10 rounded-xl text-left text-sm transition-colors cursor-pointer ${
        id === activeId
          ? 'bg-[var(--bg-surface-hover)] font-semibold text-[var(--text-primary)]'
          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
      }`}
    >
      {icon}
      <span className="truncate">{name}</span>
    </button>
  );

  const tokenRow = (t: RelayToken) => {
    const home = byId.get(t.chainId);
    return (
      <button
        key={`${t.chainId}:${t.address}`}
        type="button"
        onClick={() => (t.verified ? choose(t) : setUnverified(t))}
        className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl text-left hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
      >
        <span className="relative shrink-0">
          <TokenIcon symbol={t.symbol} icon={t.icon} size="md" />
          {home && (
            <span className="absolute -bottom-1 -right-1 flex rounded-full ring-2 ring-[var(--bg-surface)]">
              <ChainIcon icon={home.icon} name={home.name} chainId={home.id} size="xs" />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-[var(--text-primary)] truncate">{t.symbol}</span>
          <span className="block text-xs text-[var(--text-tertiary)] truncate">{chain ? t.name : home?.name}</span>
        </span>
        <span className="shrink-0 flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
          {t.address !== (home?.native.address || NATIVE) && <span className="font-mono">{shorten(t.address)}</span>}
          {!t.verified && (
            <span title="Unverified token" className="flex text-[var(--warning)]">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">Unverified token</span>
            </span>
          )}
        </span>
      </button>
    );
  };

  if (!chains.length) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidth={single ? 'md' : '2xl'}>
      {unverified ? (
        <div className="max-w-md mx-auto py-2 space-y-4 text-center">
          <AlertTriangle className="w-8 h-8 mx-auto text-[var(--warning)]" />
          <div className="space-y-1.5">
            <p className="text-base font-semibold text-[var(--text-primary)] break-words">{unverified.symbol} is not verified</p>
            <p className="text-sm text-[var(--text-secondary)]">
              Anyone can create a token with any name, including copies of real ones. Check this address with the project before you trade.
            </p>
          </div>
          <p className="px-3 py-2.5 rounded-xl bg-[var(--bg-input)] text-xs font-mono text-[var(--text-primary)] break-all">
            {unverified.address}
            <span className="block mt-1 font-sans text-[var(--text-tertiary)]">on {byId.get(unverified.chainId)?.name}</span>
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setUnverified(null)}
              className="h-11 rounded-full border border-[var(--border-app)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            >
              Go back
            </button>
            <button
              type="button"
              onClick={() => choose(unverified)}
              className="h-11 rounded-full border border-[var(--warning)] text-sm font-semibold text-[var(--warning)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            >
              Use this token
            </button>
          </div>
        </div>
      ) : (
        <div className={single ? '' : 'sm:grid sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-4'}>
          {!single && <div className={`${showNetworks ? '' : 'hidden'} sm:block space-y-3`}>
            <SearchBox value={networkTerm} onChange={setNetworkTerm} label="Search networks" placeholder="Search networks" />
            <div className="h-[52dvh] sm:h-[45dvh] sm:max-h-96 overflow-y-auto overscroll-contain -mx-1 px-1">
              {!networkTerm.trim() && networkRow(ALL, 'All networks', <AllIcon />)}
              {shownChains.map((c) => networkRow(c.id, c.name, <ChainIcon icon={c.icon} name={c.name} chainId={c.id} size="md" />))}
              {shownOthers.length > 0 && (
                <>
                  <p className="px-2.5 pt-4 pb-1.5 text-xs text-[var(--text-tertiary)]">Not available here yet</p>
                  {shownOthers.map((c) => (
                    <div key={c.id} className="flex items-center gap-2.5 px-2.5 min-h-10 text-sm text-[var(--text-tertiary)]">
                      <ChainIcon icon={c.icon} name={c.name} chainId={c.id} size="md" className="opacity-60" />
                      <span className="truncate">{c.name}</span>
                    </div>
                  ))}
                </>
              )}
              {!shownChains.length && !shownOthers.length && (
                <p className="py-8 text-center text-sm text-[var(--text-secondary)]">No network matches.</p>
              )}
            </div>
          </div>}

          <div className={`${showNetworks ? 'hidden' : ''} sm:block min-w-0 space-y-3`}>
            {!single && <button
              type="button"
              aria-label={`Network: ${chain?.name || 'All networks'}. Change network`}
              onClick={() => setShowNetworks(true)}
              className="sm:hidden w-full flex items-center gap-2.5 px-3 h-12 rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)] text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              {chain ? <ChainIcon key={chain.id} icon={chain.icon} name={chain.name} chainId={chain.id} size="md" /> : <AllIcon />}
              <span className="truncate">{chain?.name || 'All networks'}</span>
              <ChevronDown className="w-4 h-4 ml-auto shrink-0 text-[var(--text-tertiary)]" />
            </button>}

            <SearchBox value={term} onChange={setTerm} label="Search tokens" placeholder="Search name or paste address" />

            <div key={activeId} className="h-[45dvh] max-h-96 overflow-y-auto overscroll-contain -mx-1 px-1" aria-live="polite">
              {failed ? (
                <p className="py-10 text-center text-sm text-[var(--text-secondary)]">The token list could not be loaded. Try again.</p>
              ) : !found ? (
                <Loader2 className="w-5 h-5 mx-auto mt-10 animate-spin text-[var(--text-tertiary)]" aria-label="Loading tokens" />
              ) : found.length === 0 ? (
                <p className="py-10 text-center text-sm text-[var(--text-secondary)]">No token matches. Try its contract address.</p>
              ) : (
                <>
                  {found.map(({ title: heading, tokens }) => (
                    <React.Fragment key={heading}>
                      {heading && <p className="px-2.5 pt-3 pb-1 text-xs text-[var(--text-tertiary)]">{heading}</p>}
                      {tokens.map(tokenRow)}
                    </React.Fragment>
                  ))}
                  {!term.trim() && found.some((s) => s.tokens.length > 50) && (
                    <p className="py-4 text-center text-xs text-[var(--text-tertiary)]">Search to find any other token.</p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
