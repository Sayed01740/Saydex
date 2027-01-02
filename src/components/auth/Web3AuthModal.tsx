import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldCheck,
  Eye,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  Wallet,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { WalletIcon } from '../wallet/WalletIcon';
import { useWallet, WalletProviderType } from '../../context/WalletContext';
import { useOtherWallets } from '../../utils/walletDiscovery';

interface Web3AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const WALLET_OPTIONS: {
  id: WalletProviderType;
  name: string;
  tag?: string;
  downloadUrl?: string;
}[] = [
  { id: 'metamask', name: 'MetaMask', tag: 'Popular', downloadUrl: 'https://metamask.io/download/' },
  { id: 'rabby', name: 'Rabby Wallet', tag: 'DeFi Pro', downloadUrl: 'https://rabby.io/' },
  { id: 'coinbase', name: 'Coinbase Wallet', downloadUrl: 'https://www.coinbase.com/wallet' },
  { id: 'phantom', name: 'Phantom', downloadUrl: 'https://phantom.app/' },
];

export const Web3AuthModal: React.FC<Web3AuthModalProps> = ({
  isOpen,
  onClose,
}) => {
  const {
    connectWallet,
    connectWatchAddress,
    isConnecting,
    detectedExtensions,
  } = useWallet();

  const [showWatchInput, setShowWatchInput] = useState(false);
  const [watchInput, setWatchInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<{ message: string; downloadUrl?: string; walletName?: string } | null>(null);
  const [isLoadingWatch, setIsLoadingWatch] = useState(false);

  const otherWallets = useOtherWallets();
  // Wallets that are really in this browser come first.
  const walletRows = [...otherWallets.map((w) => ({ ...w, tag: undefined, downloadUrl: undefined })), ...WALLET_OPTIONS];

  const handleWalletConnect = async (provider: WalletProviderType, name: string, downloadUrl?: string) => {
    setErrorMsg(null);
    try {
      await connectWallet(provider);
      onClose();
    } catch (err: any) {
      setErrorMsg({
        message: err?.message || `${name} extension was not detected in this browser.`,
        downloadUrl,
        walletName: name,
      });
    }
  };

  const handleWatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = watchInput.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) {
      setErrorMsg({ message: 'Enter a valid 42-character 0x EVM address to watch.' });
      return;
    }
    setIsLoadingWatch(true);
    try {
      await connectWatchAddress(trimmed);
      onClose();
    } catch (err: any) {
      setErrorMsg({ message: err?.message || 'Failed to load watch address.' });
    } finally {
      setIsLoadingWatch(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="md"
      title={
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[var(--primary-subtle)] border border-[var(--primary)]/30 flex items-center justify-center text-[var(--primary)]">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <span>Connect to Saydex</span>
        </div>
      }
      subtitle="Use your own wallet, or look at any address without signing"
    >
      <div className="space-y-4">
        {/* Inline Error / Install Alert */}
        <AnimatePresence>
          {errorMsg && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-3 rounded-xl bg-[var(--error-subtle)] border border-[var(--error)]/30 text-xs text-[var(--text-primary)] flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-[var(--error)] shrink-0 mt-0.5" />
              <div className="flex-1 space-y-1">
                <p className="font-medium text-[var(--error)]">{errorMsg.message}</p>
                {errorMsg.downloadUrl && (
                  <a
                    href={errorMsg.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--primary)] hover:underline font-semibold"
                  >
                    Install {errorMsg.walletName} <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="space-y-3">
              {/* Wallet Extension List */}
              <div className="space-y-2">
                {walletRows.map((w) => {
                  const isDetected =
                    w.id === 'metamask'
                      ? detectedExtensions.metamask
                      : w.id === 'rabby'
                      ? detectedExtensions.rabby
                      : w.id === 'coinbase'
                      ? detectedExtensions.coinbase
                      : w.id === 'phantom'
                      ? detectedExtensions.phantom
                      : otherWallets.some((o) => o.id === w.id);

                  return (
                    <button
                      key={w.id}
                      type="button"
                      disabled={isConnecting}
                      onClick={() => handleWalletConnect(w.id, w.name, w.downloadUrl)}
                      className="w-full flex items-center justify-between p-3 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] hover:border-[var(--border-strong)] transition cursor-pointer spring-tactile"
                    >
                      <div className="flex items-center gap-3">
                        <WalletIcon type={w.id} size="md" />
                        <div className="text-left">
                          <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                            {w.name}
                            {w.tag && (
                              <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border border-[var(--border-app)]">
                                {w.tag}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-tertiary)]">
                            {isDetected ? 'Extension detected' : 'Browser / Mobile wallet'}
                          </div>
                        </div>
                      </div>
                      {isDetected ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--success)] bg-[var(--success-subtle)] px-2 py-0.5 rounded-full">
                          <CheckCircle2 className="w-3 h-3" /> Ready
                        </span>
                      ) : (
                        <ArrowRight className="w-4 h-4 text-[var(--text-tertiary)]" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Divider */}
              <div className="relative py-1">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-[var(--border-subtle)]" />
                </div>
                <div className="relative flex justify-center">
                  <span className="px-2.5 bg-[var(--bg-surface)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                    Or only look
                  </span>
                </div>
              </div>

              <button
                  type="button"
                  onClick={() => setShowWatchInput((v) => !v)}
                  className="w-full flex items-center justify-center gap-2 p-2.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] text-xs font-semibold text-[var(--text-primary)] transition cursor-pointer spring-tactile"
                >
                  <Eye className="w-4 h-4 text-[var(--info)]" />
                  Watch Address
                </button>

              <AnimatePresence>
                {showWatchInput && (
                  <motion.form
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    onSubmit={handleWatchSubmit}
                    className="overflow-hidden pt-1 space-y-2"
                  >
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={watchInput}
                        onChange={(e) => setWatchInput(e.target.value)}
                        placeholder="0x... (Read-only EVM address)"
                        className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)] focus:border-[var(--primary)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
                      />
                      <Button type="submit" size="sm" isLoading={isLoadingWatch}>
                        Watch
                      </Button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]/60 border border-[var(--border-subtle)] space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-[var(--primary)]" />
                  No wallet yet? Get one here
                </div>
                <div className="flex flex-wrap gap-2">
                  {WALLET_OPTIONS.slice(0, 3).map((w) => (
                    <a
                      key={w.id}
                      href={w.downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-app)] text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors"
                    >
                      {w.name} <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              </div>
        </div>
      </div>
    </Modal>
  );
};
