import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ChevronRight, ShieldCheck, ShieldQuestion, X } from 'lucide-react';
import { Token } from '../../types';
import { tokenSecurityService, TokenSecurityAudit } from '../../services/tokenSecurityService';

interface TokenSecurityBadgeProps {
  token: Token;
  chainId: number;
  variant?: 'chips' | 'badge' | 'bar' | 'compact';
  className?: string;
  showDetailsModalOnClick?: boolean;
}

type Tone = 'good' | 'warn' | 'bad' | 'unknown';

const TONE_CLASS: Record<Tone, string> = {
  good: 'bg-[var(--success-subtle)] text-[var(--success)] border-[var(--success)]/25',
  warn: 'bg-[var(--warning-subtle)] text-[var(--warning)] border-[var(--warning)]/30',
  bad: 'bg-[var(--error-subtle)] text-[var(--error)] border-[var(--error)]/30',
  unknown: 'bg-[var(--bg-subtle)] text-[var(--text-tertiary)] border-[var(--border-app)]',
};

const TONE_ICON = { good: ShieldCheck, warn: AlertTriangle, bad: AlertTriangle, unknown: ShieldQuestion };

/**
 * Only GoPlus reports tax, honeypot and source-code results. The on-chain fallback just confirms
 * that a contract exists, so it must never be shown as a pass on those checks.
 */
function summarize(audit: TokenSecurityAudit): { tone: Tone; label: string; isScanned: boolean } {
  if (audit.auditSource === 'native') return { tone: 'good', label: 'Native coin', isScanned: true };
  if (audit.auditSource !== 'goplus') {
    return audit.riskLevel === 'CRITICAL'
      ? { tone: 'bad', label: 'No contract', isScanned: false }
      : { tone: 'unknown', label: 'Not checked', isScanned: false };
  }
  if (audit.isHoneypot) return { tone: 'bad', label: 'Honeypot', isScanned: true };
  const tax = Math.max(audit.buyTax, audit.sellTax);
  const label = tax === 0 ? '0% tax' : `${tax < 1 ? tax.toFixed(1) : tax.toFixed(0)}% tax`;
  if (tax > 10 || audit.riskLevel === 'CRITICAL') return { tone: 'bad', label, isScanned: true };
  if (tax > 0 || audit.riskLevel === 'MEDIUM') return { tone: 'warn', label, isScanned: true };
  return { tone: 'good', label, isScanned: true };
}

export const TokenSecurityBadge: React.FC<TokenSecurityBadgeProps> = ({
  token,
  chainId,
  variant = 'chips',
  className = '',
  showDetailsModalOnClick = true,
}) => {
  const [audit, setAudit] = useState<TokenSecurityAudit | null>(() =>
    tokenSecurityService.getCachedAudit(chainId, token.address)
  );
  const [loading, setLoading] = useState<boolean>(!audit);
  const [modalOpen, setModalOpen] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    const cached = tokenSecurityService.getCachedAudit(chainId, token.address);
    if (cached) {
      setAudit(cached);
      setLoading(false);
      return;
    }

    setLoading(true);
    tokenSecurityService
      .auditToken(chainId, token.address)
      .then((res) => {
        if (isMounted) {
          setAudit(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [chainId, token.address]);

  if (loading) {
    return (
      <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-tertiary)] animate-pulse ${className}`}>
        <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
        <span>Checking...</span>
      </div>
    );
  }

  if (!audit) return null;

  const { tone, label } = summarize(audit);
  const Icon = TONE_ICON[tone];
  const open = (e: React.MouseEvent) => {
    if (!showDetailsModalOnClick) return;
    e.stopPropagation();
    setModalOpen(true);
  };
  const details = modalOpen && (
    <SecurityDetails audit={audit} token={token} onClose={() => setModalOpen(false)} />
  );

  if (variant === 'bar') {
    return (
      <>
        <button
          type="button"
          onClick={open}
          className={`w-full p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 text-left ${TONE_CLASS[tone]} ${className}`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Icon className="w-4 h-4 shrink-0" />
            <span className="text-xs font-semibold truncate">
              {token.symbol} contract: {label}
            </span>
          </span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        </button>
        {details}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        title="View contract check"
        className={`tap-area inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${TONE_CLASS[tone]} ${className}`}
      >
        <Icon className="w-3 h-3" />
        <span>{label}</span>
      </button>
      {details}
    </>
  );
};

interface SecurityDetailsProps {
  audit: TokenSecurityAudit;
  token: Token;
  onClose: () => void;
}

const SecurityDetails: React.FC<SecurityDetailsProps> = ({ audit, token, onClose }) => {
  const { tone, isScanned } = summarize(audit);
  const isNative = audit.auditSource === 'native';
  const Icon = TONE_ICON[tone];

  // Capture phase, so Escape closes this panel and not the dialog underneath it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const rows: [string, string][] = [
    ['Buy tax', `${audit.buyTax.toFixed(1)}%`],
    ['Sell tax', `${audit.sellTax.toFixed(1)}%`],
    ['Can be sold', audit.isHoneypot ? 'No (honeypot)' : 'Yes'],
    ['Source code', audit.isOpenSource ? 'Published' : 'Not published'],
    ['New tokens can be minted', audit.isMintable ? 'Yes' : 'No'],
    ['Upgradeable proxy', audit.isProxy ? 'Yes' : 'No'],
  ];

  const message = isNative
    ? `${token.symbol} is the network's own coin, so there is no token contract to check.`
    : isScanned
      ? 'Results come from the GoPlus token scanner. A clean result lowers risk but does not remove it.'
      : audit.riskLevel === 'CRITICAL'
        ? 'There is no contract at this address on this network. Do not trade it.'
        : 'The token scanner returned no result. Tax and honeypot risk are unknown, so check the contract yourself before trading.';

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 lg:backdrop-blur-sm animate-in"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${token.symbol} contract check`}
        className="w-full max-w-md max-h-[85dvh] overflow-y-auto bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] rounded-2xl p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className={`p-2 rounded-xl border ${TONE_CLASS[tone]}`}>
              <Icon className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[var(--text-primary)]">{token.symbol} contract check</h3>
              {!isNative && (
                <p className="text-xs text-[var(--text-tertiary)] font-mono break-all">{audit.address}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            autoFocus
            aria-label="Close"
            onClick={onClose}
            className="w-9 h-9 shrink-0 flex items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{message}</p>

        {isScanned && audit.warnings.length > 0 && (
          <ul className={`p-3 rounded-xl border space-y-1 text-sm ${TONE_CLASS[tone === 'bad' ? 'bad' : 'warn']}`}>
            {audit.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}

        {isScanned && !isNative && (
          <dl className="divide-y divide-[var(--border-app)] text-sm">
            {rows.map(([name, value]) => (
              <div key={name} className="flex items-center justify-between py-2">
                <dt className="text-[var(--text-secondary)]">{name}</dt>
                <dd className="font-semibold text-[var(--text-primary)] tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>,
    document.body
  );
};
