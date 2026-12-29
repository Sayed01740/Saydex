import React, { useState, useEffect } from 'react';
import { LimitOrder, limitOrdersService } from '../../services/limitOrdersService';
import { getChainById } from '../../config/chains';
import { formatTokenPrice } from '../../utils/format';
import { TokenIcon } from '../common/TokenIcon';
import { Clock, ExternalLink, Trash2 } from 'lucide-react';

interface LimitOrdersManagerProps {
  owner: string | null;
  /** Loads the order into the normal swap form, where the person sees a real quote and confirms. */
  onReview: (order: LimitOrder) => void;
}

const STATUS_TEXT: Record<LimitOrder['status'], string> = {
  OPEN: 'Watching',
  READY: 'Target reached',
  FILLED: 'Swapped',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
};

export const LimitOrdersManager: React.FC<LimitOrdersManagerProps> = ({ owner, onReview }) => {
  const [orders, setOrders] = useState<LimitOrder[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => limitOrdersService.subscribe(setOrders), []);

  const mine = orders.filter((o) => owner && o.userAddress.toLowerCase() === owner.toLowerCase());
  if (mine.length === 0) return null;

  const active = mine.filter((o) => o.status === 'OPEN' || o.status === 'READY');
  const shown = showHistory ? mine.filter((o) => !active.includes(o)) : active;

  return (
    <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
          <Clock className="w-4 h-4 text-[var(--primary)]" />
          Your price targets
        </h3>
        <div className="flex items-center gap-1 bg-[var(--bg-subtle)] p-0.5 rounded-lg border border-[var(--border-subtle)]">
          {[
            { label: `Open (${active.length})`, history: false },
            { label: 'History', history: true },
          ].map((tab) => (
            <button
              key={tab.label}
              type="button"
              aria-pressed={showHistory === tab.history}
              onClick={() => setShowHistory(tab.history)}
              className={`tap px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                showHistory === tab.history
                  ? 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">
          {showHistory ? 'Nothing here yet.' : 'No open targets.'}
        </div>
      ) : (
        <div className="space-y-2">
          {shown.map((order) => {
            const chain = getChainById(order.chainId);
            const ready = order.status === 'READY';
            const isOpen = ready || order.status === 'OPEN';
            return (
              <div
                key={order.id}
                className={`flex flex-wrap items-center justify-between p-3.5 rounded-xl border gap-3 ${
                  ready ? 'bg-[var(--success)]/5 border-[var(--success)]/40' : 'bg-[var(--bg-subtle)]/50 border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center -space-x-2 shrink-0">
                    <TokenIcon symbol={order.tokenIn.symbol} iconUrl={order.tokenIn.icon} size="sm" />
                    <TokenIcon symbol={order.tokenOut.symbol} iconUrl={order.tokenOut.icon} size="sm" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text-primary)] break-words">
                      {order.amountIn} {order.tokenIn.symbol} to {order.tokenOut.symbol}
                    </div>
                    <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5 tabular-nums">
                      {order.condition === 'gte' ? 'At or above' : 'At or below'} {formatTokenPrice(order.targetPrice)} on {chain.shortName}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  {ready ? (
                    <button
                      type="button"
                      onClick={() => onReview(order)}
                      className="tap px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] font-bold text-xs cursor-pointer"
                    >
                      Review swap
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">{STATUS_TEXT[order.status]}</span>
                  )}
                  {order.status === 'FILLED' && order.txHash && (
                    <a
                      href={`${chain.blockExplorerUrl}/tx/${order.txHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[var(--primary)] hover:underline"
                    >
                      Explorer <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {isOpen && (
                    <button
                      type="button"
                      onClick={() => limitOrdersService.cancelOrder(order.id)}
                      title="Remove this target"
                      aria-label="Remove this target"
                      className="tap p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--error)] hover:bg-[var(--error-subtle)] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
