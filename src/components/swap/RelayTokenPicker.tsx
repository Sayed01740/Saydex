import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Search } from 'lucide-react';
import { Modal } from '../common/Modal';
import { ChainIcon } from '../common/ChainIcon';
import { TokenIcon } from '../common/TokenIcon';
import { RelayChain, RelayToken, searchRelayTokens } from '../../services/relayService';

interface RelayTokenPickerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  chains: RelayChain[];
  chainId: number;
  onSelect: (token: RelayToken) => void;
}

const shorten = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export const RelayTokenPicker: React.FC<RelayTokenPickerProps> = ({ isOpen, onClose, title, chains, chainId, onSelect }) => {
  const [activeId, setActiveId] = useState(chainId);
  const [term, setTerm] = useState('');
  const [tokens, setTokens] = useState<RelayToken[] | null>(null);
  const [failed, setFailed] = useState(false);
  const chain = chains.find((c) => c.id === activeId) || chains[0];

  useEffect(() => {
    if (isOpen) {
      setActiveId(chainId);
      setTerm('');
    }
  }, [isOpen, chainId]);

  useEffect(() => {
    if (!isOpen || !chain) return;
    const controller = new AbortController();
    setTokens(null);
    setFailed(false);
    const timer = setTimeout(
      () =>
        searchRelayTokens(chain, term, controller.signal)
          .then(setTokens)
          .catch(() => !controller.signal.aborted && setFailed(true)),
      term ? 300 : 0
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, chain, term]);

  if (!chain) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidth="md">
      <div className="space-y-3">
        <label className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)]">
          <ChainIcon icon={chain.icon} name={chain.name} chainId={chain.id} size="md" />
          <select
            aria-label="Network"
            value={chain.id}
            onChange={(e) => setActiveId(Number(e.target.value))}
            className="tap w-full min-w-0 bg-transparent text-sm font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
          >
            {chains.map((c) => (
              <option key={c.id} value={c.id} className="bg-[var(--bg-surface)]">
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2.5 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)]">
          <Search className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]" />
          <input
            type="text"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search name or paste 0x address"
            aria-label="Search tokens"
            autoComplete="off"
            spellCheck={false}
            className="w-full min-w-0 h-11 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
          />
        </label>

        <div className="h-[45dvh] max-h-96 overflow-y-auto overscroll-contain -mx-1 px-1" aria-live="polite">
          {failed ? (
            <p className="py-10 text-center text-sm text-[var(--text-secondary)]">The token list could not be loaded. Try again.</p>
          ) : !tokens ? (
            <Loader2 className="w-5 h-5 mx-auto mt-10 animate-spin text-[var(--text-tertiary)]" aria-label="Loading tokens" />
          ) : tokens.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--text-secondary)]">
              No verified token matches. Paste its contract address to find it.
            </p>
          ) : (
            tokens.map((t) => (
              <button
                key={t.address}
                type="button"
                onClick={() => {
                  onSelect(t);
                  onClose();
                }}
                className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl text-left hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <TokenIcon symbol={t.symbol} icon={t.icon} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--text-primary)] truncate">{t.symbol}</span>
                  <span className="block text-xs text-[var(--text-tertiary)] truncate">{t.name}</span>
                </span>
                {!t.verified ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--warning)]">
                    <AlertTriangle className="w-3.5 h-3.5" /> Unverified
                  </span>
                ) : (
                  t.address !== '0x0000000000000000000000000000000000000000' && (
                    <span className="text-[11px] font-mono text-[var(--text-tertiary)]">{shorten(t.address)}</span>
                  )
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
};
