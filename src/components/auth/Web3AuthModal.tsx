import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldCheck,
  Fingerprint,
  Eye,
  Sparkles,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  Wallet,
  UserPlus,
  KeyRound,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { WalletIcon } from '../wallet/WalletIcon';
import { useWallet, WalletProviderType } from '../../context/WalletContext';
import { useOtherWallets } from '../../utils/walletDiscovery';
import { getAllChains } from '../../config/chains';
import { ChainIcon } from '../common/ChainIcon';

interface Web3AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'signin' | 'signup';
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
  { id: 'walletconnect', name: 'WalletConnect', tag: 'Mobile', downloadUrl: 'https://walletconnect.com/' },
];

export const Web3AuthModal: React.FC<Web3AuthModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'signin',
}) => {
  const {
    connectWallet,
    connectWatchAddress,
    connectPasskeyPreview,
    isConnecting,
    detectedExtensions,
    selectedChain,
    switchChain,
  } = useWallet();

  const [tab, setTab] = useState<'signin' | 'signup'>(initialTab);
  const [showWatchInput, setShowWatchInput] = useState(false);
  const [watchInput, setWatchInput] = useState('');
  const [aliasInput, setAliasInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<{ message: string; downloadUrl?: string; walletName?: string } | null>(null);
  const [isLoadingWatch, setIsLoadingWatch] = useState(false);

  const otherWallets = useOtherWallets();
  // Wallets that are really in this browser come first.
  const walletRows = [...otherWallets.map((w) => ({ ...w, tag: undefined, downloadUrl: undefined })), ...WALLET_OPTIONS];

  const chains = getAllChains().slice(0, 6);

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

  const handlePasskeyConnect = () => {
    setErrorMsg(null);
    connectPasskeyPreview(aliasInput || 'Saydex Trader');
    onClose();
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
          <span>Saydex Web3 Access</span>
        </div>
      }
      subtitle="Self-custodial sign-in, passkey preview, or read-only portfolio watch"
    >
      <div className="space-y-4">
        {/* Animated Segmented Tabs */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)]">
          {(['signin', 'signup'] as const).map((item) => {
            const active = tab === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setTab(item);
                  setErrorMsg(null);
                }}
                className={`tap relative py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                  active ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="auth-modal-tab-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)] shadow-xs"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  {item === 'signin' ? <KeyRound className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                  {item === 'signin' ? 'Sign In' : 'Create Account'}
                </span>
              </button>
            );
          })}
        </div>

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

        <AnimatePresence mode="wait">
          {tab === 'signin' ? (
            <motion.div
              key="signin-tab"
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 8 }}
              transition={{ duration: 0.15 }}
              className="space-y-3"
            >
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
                    Or Quick Access
                  </span>
                </div>
              </div>

              {/* Passkey Preview + Watch Address */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handlePasskeyConnect}
                  className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-[var(--primary-subtle)] hover:bg-[var(--primary)]/20 border border-[var(--primary)]/30 text-xs font-semibold text-[var(--primary)] transition cursor-pointer spring-tactile"
                >
                  <Fingerprint className="w-4 h-4" />
                  Passkey Preview
                </button>
                <button
                  type="button"
                  onClick={() => setShowWatchInput((v) => !v)}
                  className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] text-xs font-semibold text-[var(--text-primary)] transition cursor-pointer spring-tactile"
                >
                  <Eye className="w-4 h-4 text-[var(--info)]" />
                  Watch Address
                </button>
              </div>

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
            </motion.div>
          ) : (
            <motion.div
              key="signup-tab"
              initial={{ opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -8 }}
              transition={{ duration: 0.15 }}
              className="space-y-4"
            >
              <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)] space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Profile Alias (Saved Locally)
                  </label>
                  <input
                    type="text"
                    value={aliasInput}
                    onChange={(e) => setAliasInput(e.target.value)}
                    placeholder="e.g. sayed.eth or Desk Alpha"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)] focus:border-[var(--primary)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Default Network
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {chains.map((chain) => {
                      const active = selectedChain.id === chain.id;
                      return (
                        <button
                          key={chain.id}
                          type="button"
                          onClick={() => switchChain(chain.id)}
                          className={`tap flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
                            active
                              ? 'bg-[var(--primary-subtle)] border-[var(--primary)]/50 text-[var(--primary)]'
                              : 'bg-[var(--bg-surface)] border-[var(--border-app)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <ChainIcon chain={chain} size="sm" />
                          <span className="truncate">{chain.shortName}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Button
                  type="button"
                  fullWidth
                  onClick={handlePasskeyConnect}
                  className="mt-1"
                >
                  <Sparkles className="w-4 h-4 mr-1.5" />
                  Create Local Passkey Session
                </Button>
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]/60 border border-[var(--border-subtle)] space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-[var(--primary)]" />
                  New to Web3? Get a Self-Custody Wallet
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
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Modal>
  );
};
