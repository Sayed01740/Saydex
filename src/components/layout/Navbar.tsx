import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useProtocol } from '../../context/ProtocolContext';
import { useWallet } from '../../context/WalletContext';
import { useTheme } from '../../context/ThemeContext';
import { BrandLogo } from '../common/BrandLogo';
import { Button } from '../common/Button';
import { WalletIcon } from '../wallet/WalletIcon';
import { ChainIcon } from '../common/ChainIcon';
import { getAllChains } from '../../config/chains';
import { Chain, ChainId } from '../../types';
import {
  ChevronDown,
  Sun,
  Moon,
  Fuel,
  SlidersHorizontal,
  Layers,
  Sparkles,
  ExternalLink,
  Plus,
  Network,
  Flame,
  AlertCircle,
  Command,
  Menu,
  X,
  Eye,
  Fingerprint,
  Search,
  Loader2,
} from 'lucide-react';
import {
  ChainsModal,
  CommandPaletteModal,
  SwapSettingsModal,
  WalletModal,
  Web3AuthModal,
} from '../common/lazyModals';

interface NavbarProps {
  onOpenSettings?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenSettings }) => {
  const { activeView, setActiveView } = useProtocol();
  const {
    isConnected,
    isChainMismatch,
    syncAppWithWalletChain,
    address,
    ensName,
    selectedChain,
    detectedChainId,
    walletProvider,
    ethBalance,
    switchChain,
    formatAddress,
    isReadOnly,
    authMode,
    profileAlias,
  } = useWallet();
  const { theme, toggleTheme } = useTheme();

  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isChainModalOpen, setIsChainModalOpen] = useState(false);
  const [isChainDropdownOpen, setIsChainDropdownOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [availableChains, setAvailableChains] = useState<Chain[]>(getAllChains());
  const [liveActivity, setLiveActivity] = useState<{ id: string; label: string; stage: string } | null>(null);

  React.useEffect(() => {
    const onActivity = (e: Event) => {
      const detail = (e as CustomEvent<{ id: string; label: string; stage: string } | null>).detail;
      setLiveActivity(detail || null);
    };
    window.addEventListener('saydex_live_activity', onActivity);
    return () => window.removeEventListener('saydex_live_activity', onActivity);
  }, []);

  // Global Cmd+K / Ctrl+K keyboard shortcut
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  React.useEffect(() => {
    const handleSync = () => {
      setAvailableChains(getAllChains());
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('saydex_custom_chains_changed', handleSync);
      return () => window.removeEventListener('saydex_custom_chains_changed', handleSync);
    }
  }, []);
  const primaryNavItems = [
    { id: 'landing', label: 'Home' },
    { id: 'swap', label: 'Trade' },
    { id: 'explore', label: 'Explore' },
    { id: 'pools', label: 'Pools' },
    { id: 'portfolio', label: 'Portfolio' },
    { id: 'docs', label: 'Docs' },
  ] as const;

  return (
    <>
      <header className="app-header sticky top-0 z-40 w-full border-b border-[var(--border-app)] saydex-glass-panel transition-colors">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-5 xl:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Brand & Main Navigation */}
          <div className="flex items-center gap-3 sm:gap-6 lg:gap-4 xl:gap-8 shrink-0">
            <button
              onClick={() => setActiveView('landing')}
              className="cursor-pointer focus:outline-none shrink-0 saydex-focus-ring rounded-xl"
              title="Saydex home"
              aria-label="Saydex home"
            >
              <BrandLogo />
            </button>

            {/* Desktop Navigation */}
            <nav aria-label="Main" className="hidden lg:flex items-center gap-0.5 xl:gap-1 shrink-0 p-1 rounded-full bg-[var(--bg-subtle)]/70 border border-[var(--border-app)]">
              {primaryNavItems.map((item) => {
                const isActive = activeView === item.id || (item.id === 'pools' && activeView === 'positions');
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveView(item.id)}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    className={`tap relative px-2.5 xl:px-3.5 py-1.5 rounded-full text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap saydex-focus-ring ${
                      isActive
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="navbar-active-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Network Selector, Wallet, Theme & Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Persistent Live Activity Tracker Pill */}
            <AnimatePresence>
              {liveActivity && (
                <motion.button
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  type="button"
                  onClick={() => setActiveView('swap')}
                  aria-label={liveActivity.stage}
                  className="hidden md:flex lg:max-xl:hidden items-center gap-1.5 px-2 py-2 rounded-full bg-[var(--primary-subtle)] border border-[var(--primary)]/40 text-[11px] font-semibold text-[var(--primary)] cursor-pointer"
                  title={liveActivity.label}
                >
                  <Loader2 className="w-3 h-3 animate-spin" />
                </motion.button>
              )}
            </AnimatePresence>

            {/* Network Selector Dropdown with Integrated Testnet Badge */}
            <div className="relative shrink-0">
              <button
                onClick={() => {
                  if (window.innerWidth < 640) {
                    setIsChainModalOpen(true);
                  } else {
                    setIsChainDropdownOpen(!isChainDropdownOpen);
                  }
                }}
                className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 min-h-[40px] sm:min-h-[36px] rounded-xl border text-xs font-medium transition cursor-pointer ${
                  isChainMismatch
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                    : selectedChain.testnet
                    ? 'bg-amber-500/10 border-amber-500/35 hover:border-amber-500/60 text-[var(--text-primary)]'
                    : 'bg-[var(--bg-surface-elevated)] border-[var(--border-app)] hover:border-[var(--border-strong)] text-[var(--text-primary)]'
                }`}
                aria-label={`Network: ${selectedChain.name}`}
                title={`Selected Network: ${selectedChain.name}${selectedChain.testnet ? ' (Testnet)' : ''}`}
              >
                <div className="relative">
                  <ChainIcon chain={selectedChain} size="xs" />
                  {selectedChain.testnet && (
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-[var(--bg-surface)] animate-pulse" />
                  )}
                </div>
                <span className="hidden sm:inline font-semibold">{selectedChain.shortName}</span>
                {selectedChain.testnet && (
                  <span className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/30 text-[11px] font-mono font-bold uppercase tracking-wider">
                    Testnet
                  </span>
                )}
                {isChainMismatch && <AlertCircle className="w-3 h-3 text-amber-400 shrink-0" />}
                <ChevronDown className={`w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0 ${isConnected ? 'max-sm:hidden' : ''}`} />
              </button>

              {isChainDropdownOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setIsChainDropdownOpen(false)}
                  />
                  <div className="fixed sm:absolute top-16 sm:top-auto left-4 right-4 sm:left-auto sm:right-0 mt-2 sm:w-64 bg-[var(--bg-surface)] border border-[var(--border-app)] rounded-2xl sm:rounded-xl shadow-2xl z-40 py-2 sm:py-1.5 overflow-hidden">
                    <div className="px-3 py-1.5 text-[11px] font-semibold text-[var(--text-tertiary)] uppercase tracking-wider flex items-center justify-between">
                      <span>Select Network</span>
                      {detectedChainId && (
                        <span className="text-[11px] text-[var(--text-tertiary)] font-mono">
                          Wallet: #{detectedChainId}
                        </span>
                      )}
                    </div>

                    {isChainMismatch && detectedChainId && (
                      <div className="mx-2 mb-1.5 p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-1 text-[11px]">
                        <span className="text-amber-300 truncate">
                          Wallet is on #{detectedChainId}
                        </span>
                        <button
                          onClick={() => {
                            syncAppWithWalletChain();
                            setIsChainDropdownOpen(false);
                          }}
                          className="tap px-2 py-0.5 rounded bg-amber-500 text-black font-semibold text-[11px] hover:bg-amber-400 cursor-pointer shrink-0"
                        >
                          Sync
                        </button>
                      </div>
                    )}
                    <div className="max-h-64 overflow-y-auto">
                      {availableChains.map((chain) => (
                        <button
                          key={chain.id}
                          onClick={() => {
                            switchChain(chain.id as ChainId);
                            setIsChainDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 text-xs transition-colors text-left cursor-pointer ${
                            selectedChain.id === chain.id
                              ? 'bg-[var(--primary-subtle)] text-[var(--primary)] font-semibold'
                              : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <ChainIcon chain={chain} size="xs" />
                            <span className="truncate">{chain.name}</span>
                            {chain.isCustom && (
                              <span className="px-1 py-0.5 rounded text-[11px] bg-purple-500/20 text-purple-300 border border-purple-500/40">
                                Custom
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                            {chain.gasPriceGwei} gwei
                          </span>
                        </button>
                      ))}
                    </div>

                    <div className="pt-1.5 mt-1 border-t border-[var(--border-subtle)] px-2">
                      <button
                        onClick={() => {
                          setIsChainDropdownOpen(false);
                          setIsChainModalOpen(true);
                        }}
                        className="tap w-full py-1.5 px-2 rounded-lg bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-left text-[11px] font-medium text-[var(--primary)] flex items-center justify-between cursor-pointer transition-colors"
                      >
                        <span className="flex items-center gap-1.5">
                          <Network className="w-3.5 h-3.5" />
                          <span>All Networks & Custom...</span>
                        </span>
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Command Palette Trigger (md+) */}
            <button
              type="button"
              onClick={() => setIsCommandPaletteOpen(true)}
              className="tap hidden md:flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              title="Search (Ctrl/Cmd + K)"
              aria-label="Search"
            >
              <Search className="w-3.5 h-3.5" />
              {!isConnected && <span className="hidden xl:inline">Search</span>}
              <kbd className={`${isConnected ? 'hidden' : 'lg:max-xl:hidden'} px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-mono`}>
                {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}
              </kbd>
            </button>

            {/* Wallet / Auth Button */}
            {isConnected ? (
              <button
                onClick={() => setIsWalletModalOpen(true)}
                className="tap flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] hover:border-[var(--primary)]/50 transition text-xs font-semibold text-[var(--text-primary)] cursor-pointer shadow-xs shrink-0 spring-tactile"
              >
                <span className="max-sm:hidden shrink-0">
                {authMode === 'watch' ? (
                  <Eye className="w-3.5 h-3.5 text-[var(--info)] shrink-0" />
                ) : authMode === 'passkey' ? (
                  <Fingerprint className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                ) : (
                  <WalletIcon type={walletProvider || 'injected'} size="sm" className="rounded-md" />
                )}
                </span>
                <span className="hidden xl:inline text-[var(--text-secondary)] font-mono text-[11px]">
                  {ethBalance.toFixed(3)} {selectedChain.nativeCurrency.symbol}
                </span>
                <span className="font-mono px-1 sm:px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[11px] sm:text-[11px] max-w-[78px] sm:max-w-[90px] truncate">
                  {profileAlias || ensName || formatAddress(address, 3)}
                </span>
                {isReadOnly && (
                  <span className="hidden xl:inline text-[11px] uppercase font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    Read
                  </span>
                )}
              </button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                className="px-3 text-xs whitespace-nowrap spring-tactile max-sm:min-h-[40px]"
                onClick={() => setIsAuthModalOpen(true)}
              >
                <span>Sign In</span>
              </Button>
            )}

            {/* Theme Toggle Button (sm+) */}
            <button
              onClick={toggleTheme}
              className="tap hidden sm:flex p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] transition-colors cursor-pointer"
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>

            {/* Settings Trigger (sm+) */}
            <button
              onClick={onOpenSettings || (() => setIsSettingsModalOpen(true))}
              className="tap hidden sm:flex p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] transition-colors cursor-pointer"
              title="Trade settings"
              aria-label="Trade settings"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            {/* Mobile Menu Drawer Trigger */}
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className="lg:hidden w-10 h-10 flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] transition-colors cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Slide-Out Drawer */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/65 lg:backdrop-blur-sm"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="fixed top-0 right-0 bottom-0 w-72 max-w-[85vw] overflow-y-auto overscroll-contain bg-[var(--bg-surface)] border-l border-[var(--border-app)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] flex flex-col justify-between z-10 shadow-2xl"
            >
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <BrandLogo size="sm" />
                  <button
                    type="button"
                    onClick={() => setIsMobileMenuOpen(false)}
                    aria-label="Close menu"
                    className="p-2.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  {primaryNavItems.map((item) => {
                    const isActive = activeView === item.id || (item.id === 'pools' && activeView === 'positions');
                    return (
                      <button
                        key={item.id}
                        onClick={() => {
                          setActiveView(item.id);
                          setIsMobileMenuOpen(false);
                        }}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[var(--primary-subtle)] text-[var(--primary)] border border-[var(--primary)]/30'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsCommandPaletteOpen(true);
                    }}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Search className="w-4 h-4 text-[var(--primary)]" />
                      Quick Search
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                      {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      (onOpenSettings || (() => setIsSettingsModalOpen(true)))();
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    <SlidersHorizontal className="w-4 h-4 text-[var(--text-secondary)]" />
                    Protocol Settings
                  </button>
                </div>
              </div>

              <div>
                {!isConnected ? (
                  <Button
                    fullWidth
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsAuthModalOpen(true);
                    }}
                  >
                    Sign In / Connect
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    fullWidth
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsWalletModalOpen(true);
                    }}
                  >
                    Manage Account
                  </Button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <Web3AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
      <WalletModal isOpen={isWalletModalOpen} onClose={() => setIsWalletModalOpen(false)} />
      <ChainsModal isOpen={isChainModalOpen} onClose={() => setIsChainModalOpen(false)} />
      <SwapSettingsModal isOpen={isSettingsModalOpen} onClose={() => setIsSettingsModalOpen(false)} />
      <CommandPaletteModal isOpen={isCommandPaletteOpen} onClose={() => setIsCommandPaletteOpen(false)} />
    </>
  );
};
