import React from 'react';
import { useProtocol } from '../../context/ProtocolContext';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X, ExternalLink } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useProtocol();

  const getIcon = (type: string) => {
    switch (type) {
      case 'success':
        return <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />;
      case 'error':
        return <AlertCircle className="w-4 h-4 text-[var(--error)] shrink-0" />;
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0" />;
      default:
        return <Info className="w-4 h-4 text-[var(--info)] shrink-0" />;
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 sm:left-auto sm:right-5 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:bottom-5 z-[60] flex flex-col gap-2 sm:max-w-sm w-full pointer-events-none px-4 sm:px-0"
    >
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.15 } }}
            className="pointer-events-auto bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] rounded-xl p-3.5 shadow-xl flex items-start gap-3"
          >
            <div className="mt-0.5">{getIcon(toast.type)}</div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {toast.title}
              </p>
              {toast.description && (
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                  {toast.description}
                </p>
              )}
              {toast.actionUrl && (
                <a
                  href={toast.actionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--primary)] hover:underline mt-1.5"
                >
                  <span>{toast.actionText || 'View details'}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => removeToast(toast.id)}
              className="tap -m-1.5 p-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
