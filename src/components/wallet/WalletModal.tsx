import React, { useState } from 'react';
import { useWallet, WalletProviderType } from '../../context/WalletContext';
import { TokenBalanceResult } from '../../utils/balanceFetcher';
import { useProtocol } from '../../context/ProtocolContext';
import { ALL_CHAINS, getAllChains } from '../../config/chains';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { TokenIcon } from '../common/TokenIcon';
import { ChainIcon } from '../common/ChainIcon';
import { WalletIcon } from './WalletIcon';
import { findDiscoveredWallet, useOtherWallets } from '../../utils/walletDiscovery';
import {
  Copy,
  ExternalLink,
  Check,
  Power,
  Wallet,
  ShieldCheck,
  ArrowRightLeft,
  Sparkles,
  CheckCircle2,
  RefreshCw,
  Layers,
  Coins,
  Globe,
  Radio,
  ArrowUpRight,
  TrendingUp,
  AlertCircle,
  UserCheck,
  Server,
  Network,
  Activity,
  Plus,
} from 'lucide-react';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModalTab = 'overview' | 'tokens' | 'chains' | 'rpc';

export const WalletModal: React.FC<WalletModalProps> = ({ isOpen, onClose }) => {
  const {
    isConnected,
    isConnecting,
    isChainMismatch,
    syncAppWithWalletChain,
    address,
    ensName,
    selectedChain,
    detectedChainId,
    walletProvider,
    ethBalance,
    usdcBalance,
    isRealExtensionConnected,
    detectedExtensions,
    chainSummaries,
    tokenBalances,
    totalPortfolioUSD,
    isRefreshingBalances,
    lastBalanceRefresh,
    refreshBalances,
    connectWallet,
    requestFreshAccountSelection,
    disconnectWallet,
    switchChain,
    formatAddress,
    testWalletSignature,
    isReadOnly,
    authMode,
    profileAlias,
    isVerifiedSession,
    verifySessionSiwe,
    // Custom RPC Auto-Failover Props
    activeRpcUrl,
    backupRpcUrls,
    rpcPools,
    lastRpcFailover,
    switchChainRpc,
    addCustomRpcUrl,
  } = useWallet();

  const { setActiveView } = useProtocol();
  const otherWallets = useOtherWallets();

  const [copied, setCopied] = useState(false);
  const [showSwitchList, setShowSwitchList] = useState(false);
  const [activeTab, setActiveTab] = useState<ModalTab>('overview');
  const [isTestingSignature, setIsTestingSignature] = useState(false);
  const [testSignatureResult, setTestSignatureResult] = useState<{ signature: string; isReal: boolean } | null>(null);
  const [customRpcInput, setCustomRpcInput] = useState('');
  const [isTestingRpcFailover, setIsTestingRpcFailover] = useState(false);
  const [connectionError, setConnectionError] = useState<{ message: string; downloadUrl?: string; walletName?: string } | null>(null);
  const [availableChains, setAvailableChains] = useState(getAllChains());

  React.useEffect(() => {
    const handleSync = () => setAvailableChains(getAllChains());
    if (typeof window !== 'undefined') {
      window.addEventListener('saydex_custom_chains_changed', handleSync);
      return () => window.removeEventListener('saydex_custom_chains_changed', handleSync);
    }
  }, []);

  const handleTestSignature = async () => {
    try {
      setIsTestingSignature(true);
      const res = await testWalletSignature();
      setTestSignatureResult(res);
      setIsTestingSignature(false);
    } catch (err: any) {
      setIsTestingSignature(false);
      console.warn('Test signature rejected or cancelled:', err);
    }
  };

  const walletOptions: {
    id: WalletProviderType;
    name: string;
    color: string;
    isDetected?: boolean;
  }[] = [
    {
      id: 'metamask',
      name: 'MetaMask',
      color: '#F6851B',
      isDetected: detectedExtensions.metamask,
    },
    {
      id: 'coinbase',
      name: 'Coinbase Wallet',
      color: '#0052FF',
      isDetected: detectedExtensions.coinbase,
    },
    {
      id: 'phantom',
      name: 'Phantom',
      color: '#AB9FF2',
      isDetected: detectedExtensions.phantom,
    },
    {
      id: 'rabby',
      name: 'Rabby Wallet',
      color: '#8697FF',
      isDetected: detectedExtensions.rabby,
    },
    ...otherWallets.map((w) => ({ ...w, color: '', isDetected: true })),
    {
      id: 'walletconnect',
      name: 'WalletConnect',
      color: '#3B99FC',
    },
    {
      id: 'ledger',
      name: 'Ledger',
      color: '#22c55e',
    },
  ];

  const handleCopy = () => {
    if (!address) return;
    navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleConnect = async (provider: WalletProviderType, freshAccounts = false) => {
    setConnectionError(null);
    try {
      await connectWallet(provider, { requestFreshAccounts: freshAccounts });
      setShowSwitchList(false);
      onClose();
    } catch (err: any) {
      console.warn('Wallet connection error:', err);
      const downloadUrls: Record<string, string> = {
        coinbase: 'https://www.coinbase.com/wallet/downloads',
        rabby: 'https://rabby.io',
        metamask: 'https://metamask.io/download/',
        phantom: 'https://phantom.app/download',
        ledger: 'https://support.ledger.com/article/4404389606161-Connect-your-Ledger-to-MetaMask',
      };
      const names: Record<string, string> = {
        coinbase: 'Coinbase Wallet',
        rabby: 'Rabby Wallet',
        metamask: 'MetaMask',
        phantom: 'Phantom',
        ledger: 'Ledger Hardware',
        walletconnect: 'WalletConnect',
      };
      setConnectionError({
        message: err?.message || `Could not connect to ${names[provider] || getProviderName(provider)}.`,
        downloadUrl: downloadUrls[provider],
        walletName: names[provider] || getProviderName(provider),
      });
    }
  };

  const handleDisconnect = () => {
    disconnectWallet();
    setShowSwitchList(false);
    onClose();
  };

  const getProviderName = (type: WalletProviderType | null) => {
    if (!type) return 'Web3 Wallet';
    const found = walletOptions.find((w) => w.id === type);
    return found?.name || findDiscoveredWallet(type)?.name || 'Wallet';
  };

  // Convert tokenBalances map to sorted array of user holdings
  const userTokenList: TokenBalanceResult[] = (Object.values(tokenBalances) as TokenBalanceResult[])
    .filter((t, idx, arr) => t.balance > 0 && arr.findIndex((x) => x.symbol === t.symbol && x.chainId === t.chainId) === idx)
    .sort((a, b) => b.balanceUSD - a.balanceUSD);

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        setShowSwitchList(false);
        onClose();
      }}
      title={isConnected && !showSwitchList ? 'Account' : 'Connect a wallet'}
      subtitle={
        isConnected && !showSwitchList
          ? `${selectedChain.name} • ${getProviderName(walletProvider)}`
          : undefined
      }
      maxWidth={isConnected && !showSwitchList ? 'md' : 'sm'}
    >
      {isConnected && !showSwitchList ? (
        <div className="space-y-4">
          {/* Real-time Chain Detector Notice if mismatch */}
          {isChainMismatch && detectedChainId && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs text-amber-300">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Wallet provider is on <strong>Chain #{detectedChainId} ({availableChains.find(c => c.id === detectedChainId)?.name || 'Custom'})</strong> while app UI is viewing{' '}
                  <strong>{selectedChain.name}</strong>.
                </span>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => switchChain(selectedChain.id)}
                  className="tap px-2.5 py-1 rounded-lg bg-amber-500 text-black font-semibold text-[11px] hover:bg-amber-400 cursor-pointer transition-colors"
                >
                  Switch Wallet to {selectedChain.shortName}
                </button>
                <button
                  type="button"
                  onClick={() => syncAppWithWalletChain()}
                  className="tap px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-amber-500/40 text-amber-200 font-semibold text-[11px] hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors"
                >
                  Switch App to {availableChains.find(c => c.id === detectedChainId)?.shortName || `#${detectedChainId}`}
                </button>
              </div>
            </div>
          )}

          {/* Active Account Card */}
          <div className="bg-[var(--bg-subtle)] border border-[var(--border-app)] rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <WalletIcon type={walletProvider || 'injected'} size="lg" className="rounded-xl shadow-sm" />
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-sm text-[var(--text-primary)]">
                      {profileAlias || ensName || formatAddress(address, 6)}
                    </span>
                    <span className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-[var(--primary-subtle)] text-[var(--primary)] border border-[var(--primary)]/20 uppercase tracking-wider">
                      {authMode === 'watch' ? 'Watch Mode' : authMode === 'passkey' ? 'Passkey' : getProviderName(walletProvider)}
                    </span>
                    {isVerifiedSession && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full bg-[var(--success-subtle)] text-[var(--success)] border border-[var(--success)]/25">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        SIWE
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-xs text-[var(--text-tertiary)] flex items-center gap-1.5 mt-0.5">
                    <span>{formatAddress(address, 6)}</span>
                    {isReadOnly ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-400">
                        Read-Only Session
                      </span>
                    ) : isRealExtensionConnected ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--success)]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--success)] animate-pulse" />
                        Live Extension
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-tertiary)]">
                        <Radio className="w-2.5 h-2.5 text-[var(--primary)]" />
                        Web3 Connected
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleCopy}
                  className="tap p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors border border-[var(--border-subtle)] cursor-pointer"
                  title="Copy full address"
                >
                  {copied ? <Check className="w-4 h-4 text-[var(--success)]" /> : <Copy className="w-4 h-4" />}
                </button>
                <a
                  href={`${selectedChain.blockExplorerUrl}/address/${address}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors border border-[var(--border-subtle)]"
                  title="View on Explorer"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            </div>

            {/* Total Net Worth Banner */}
            <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-subtle)] flex items-center justify-between">
              <div>
                <span className="text-[11px] text-[var(--text-tertiary)] uppercase tracking-wider font-semibold">
                  Multi-Chain Net Worth
                </span>
                <p className="text-xl font-bold text-[var(--text-primary)] font-mono">
                  ${(totalPortfolioUSD || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
              <div className="text-right">
                <button
                  onClick={() => refreshBalances(true)}
                  disabled={isRefreshingBalances}
                  className="tap inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-[var(--primary)] bg-[var(--primary-subtle)] hover:bg-[var(--primary)]/20 border border-[var(--primary)]/30 transition cursor-pointer disabled:opacity-50"
                  title="Debounced on-chain RPC balance refresh"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshingBalances ? 'animate-spin' : ''}`} />
                  <span>{isRefreshingBalances ? 'Syncing...' : 'Live Sync'}</span>
                </button>
                {lastBalanceRefresh && (
                  <p className="text-[11px] text-[var(--text-tertiary)] font-mono mt-1">
                    {lastBalanceRefresh.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </p>
                )}
              </div>
            </div>

            {/* Quick Balances for Current Chain */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="bg-[var(--bg-surface)] p-2.5 rounded-xl border border-[var(--border-subtle)]">
                <span className="text-[11px] text-[var(--text-tertiary)]">Current Chain ({selectedChain.shortName})</span>
                <p className="text-sm font-bold text-[var(--text-primary)] font-mono mt-0.5">
                  {ethBalance.toLocaleString(undefined, { maximumFractionDigits: 4 })} {selectedChain.nativeCurrency.symbol}
                </p>
              </div>
              <div className="bg-[var(--bg-surface)] p-2.5 rounded-xl border border-[var(--border-subtle)]">
                <span className="text-[11px] text-[var(--text-tertiary)]">USDC Balance</span>
                <p className="text-sm font-bold text-[var(--text-primary)] font-mono mt-0.5">
                  {usdcBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC
                </p>
              </div>
            </div>
          </div>

          {/* Navigation Tabs for Details */}
          <div className="flex border-b border-[var(--border-app)] overflow-x-auto no-scrollbar">
            <button
              onClick={() => setActiveTab('overview')}
              className={`flex-1 py-2 text-xs font-semibold border-b-2 transition cursor-pointer ${
                activeTab === 'overview'
                  ? 'border-[var(--primary)] text-[var(--primary)]'
                  : 'border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Overview
            </button>
            <button
              onClick={() => setActiveTab('tokens')}
              className={`flex-1 py-2 text-xs font-semibold border-b-2 transition cursor-pointer ${
                activeTab === 'tokens'
                  ? 'border-[var(--primary)] text-[var(--primary)]'
                  : 'border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Token Assets ({userTokenList.length})
            </button>
            <button
              onClick={() => setActiveTab('chains')}
              className={`flex-1 py-2 text-xs font-semibold border-b-2 transition cursor-pointer ${
                activeTab === 'chains'
                  ? 'border-[var(--primary)] text-[var(--primary)]'
                  : 'border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Chains ({availableChains.length})
            </button>
            <button
              onClick={() => setActiveTab('rpc')}
              className={`flex-1 py-2 text-xs font-semibold border-b-2 transition cursor-pointer flex items-center justify-center gap-1 ${
                activeTab === 'rpc'
                  ? 'border-[var(--primary)] text-[var(--primary)]'
                  : 'border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Server className="w-3 h-3" />
              <span>RPC Pool ({backupRpcUrls.length + 1})</span>
            </button>
          </div>

          {/* Tab Content */}
          {activeTab === 'overview' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] px-1">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--primary)]" />
                  <span>Debounced RPC Polling Engine</span>
                </span>
                <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                  Chain #{selectedChain.id}
                </span>
              </div>

              {/* Quick Trade & Verify Actions */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('swap');
                    window.dispatchEvent(new CustomEvent('saydex_trade_tab', { detail: 'swap' }));
                    onClose();
                  }}
                  className="tap flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-[var(--primary)]/30 bg-[var(--primary-subtle)] hover:bg-[var(--primary)]/20 text-xs font-semibold text-[var(--primary)] transition-colors cursor-pointer spring-tactile"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Quick Swap</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('swap');
                    window.dispatchEvent(new CustomEvent('saydex_trade_tab', { detail: 'send' }));
                    onClose();
                  }}
                  className="tap flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-[var(--border-app)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer spring-tactile"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 text-[var(--primary)]" />
                  <span>Send Tokens</span>
                </button>
              </div>

              {authMode === 'wallet' && !isVerifiedSession && (
                <button
                  type="button"
                  onClick={() => verifySessionSiwe()}
                  className="tap w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-400 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verify Ownership (SIWE)</span>
                </button>
              )}

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => requestFreshAccountSelection()}
                  className="tap flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-[var(--border-app)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
                  title="Prompt wallet extension to choose a different address"
                >
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Choose Fresh Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSwitchList(true)}
                  className="tap flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-[var(--border-app)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 text-[var(--primary)]" />
                  <span>Switch Provider</span>
                </button>
              </div>

              <Button
                variant="danger"
                size="md"
                fullWidth
                onClick={handleDisconnect}
                leftIcon={<Power className="w-4 h-4" />}
              >
                Disconnect Session
              </Button>

              {/* Web3 Signature Test Section */}
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                <button
                  type="button"
                  disabled={isTestingSignature}
                  onClick={handleTestSignature}
                  className="tap w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-[var(--primary)]/30 bg-[var(--primary-subtle)] hover:bg-[var(--primary)] hover:text-[var(--on-primary)] text-xs font-semibold text-[var(--primary)] transition cursor-pointer disabled:opacity-50"
                >
                  {isTestingSignature ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Awaiting Signature in Wallet...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Test Web3 Signature (personal_sign)</span>
                    </>
                  )}
                </button>

                {testSignatureResult && (
                  <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-app)] space-y-1 text-left">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--success)] flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Signature Verified {testSignatureResult.isReal ? '(Live Provider)' : '(Cryptographic)'}</span>
                      </span>
                      <span className="text-[11px] text-[var(--text-tertiary)] font-mono">65 Bytes</span>
                    </div>
                    <div className="p-1.5 rounded-lg bg-[var(--bg-subtle)] font-mono text-[11px] text-[var(--text-secondary)] break-all border border-[var(--border-subtle)]">
                      {testSignatureResult.signature}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'tokens' && (
            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
              {userTokenList.length > 0 ? (
                userTokenList.map((tok) => {
                  const chain = ALL_CHAINS.find((c) => c.id === tok.chainId) || selectedChain;
                  return (
                    <div
                      key={tok.key}
                      className="p-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between text-xs hover:border-[var(--border-strong)] transition-colors"
                    >
                      <div className="flex items-center gap-2.5">
                        <TokenIcon symbol={tok.symbol} size="sm" />
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-[var(--text-primary)]">{tok.symbol}</span>
                            <span className="text-[11px] px-1 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-tertiary)] border border-[var(--border-subtle)]">
                              {chain.shortName}
                            </span>
                          </div>
                          <span className="text-[11px] text-[var(--text-tertiary)] font-mono">
                            {tok.formatted} {tok.symbol}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold font-mono text-[var(--text-primary)]">
                          ${tok.balanceUSD.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <button
                          onClick={() => {
                            setActiveView('swap');
                            onClose();
                          }}
                          className="text-[11px] text-[var(--primary)] hover:underline flex items-center gap-0.5 justify-end cursor-pointer"
                        >
                          <span>Trade</span>
                          <ArrowUpRight className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">
                  No positive token balances detected on connected address.
                </div>
              )}
            </div>
          )}

          {activeTab === 'chains' && (
            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
              {availableChains.map((chain) => {
                const summary = chainSummaries[chain.id];
                const isCurrent = selectedChain.id === chain.id;
                const bal = summary ? summary.nativeBalance : 0;
                const isTestnet = !!chain.testnet;
                const usd = isTestnet ? 0 : (summary ? summary.totalUsdValue : 0);

                return (
                  <button
                    key={chain.id}
                    onClick={() => switchChain(chain.id)}
                    className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between transition cursor-pointer ${
                      isCurrent
                        ? 'bg-[var(--primary-subtle)] border-[var(--primary)]/40 shadow-xs'
                        : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <ChainIcon chain={chain} size="md" />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-xs text-[var(--text-primary)]">
                            {chain.name}
                          </span>
                          {isTestnet && (
                            <span className="px-1.5 py-0.5 rounded text-[11px] font-mono bg-[var(--bg-subtle)] text-[var(--text-tertiary)] border border-[var(--border-subtle)]">
                              Testnet
                            </span>
                          )}
                          {isCurrent && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--success)]" />
                          )}
                        </div>
                        <span className="text-[11px] text-[var(--text-tertiary)] font-mono">
                          {bal > 0 ? (bal < 0.0001 ? bal.toFixed(6) : bal.toFixed(4)) : '0.00'}{' '}
                          {chain.nativeCurrency.symbol}
                        </span>
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-xs font-bold text-[var(--text-primary)]">
                        {isTestnet ? (
                          <span className="text-[11px] text-[var(--text-tertiary)] font-normal">Faucet · $0.00</span>
                        ) : (
                          `$${usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        )}
                      </div>
                      <span className="text-[11px] text-[var(--text-tertiary)]">
                        {summary?.tokenCount || 0} tokens
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'rpc' && (
            <div className="space-y-3">
              {/* Header Status */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-[var(--success)] animate-pulse" />
                  <span className="font-semibold text-[var(--text-primary)]">
                    Active Chain: {selectedChain.name} (#{selectedChain.id})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => switchChainRpc(selectedChain.id)}
                  className="tap px-2.5 py-1 rounded-lg bg-[var(--primary-subtle)] text-[var(--primary)] border border-[var(--primary)]/30 font-semibold text-[11px] hover:bg-[var(--primary)]/20 cursor-pointer transition flex items-center gap-1"
                  title="Rotate to next backup RPC"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Rotate RPC</span>
                </button>
              </div>

              {/* Active RPC card */}
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--primary)]/30 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-[var(--primary)]" />
                    Primary RPC Endpoint
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--success-subtle)] text-[var(--success)] border border-[var(--success)]/20">
                    Active
                  </span>
                </div>
                <div className="font-mono text-[11px] text-[var(--text-secondary)] break-all bg-[var(--bg-surface)] p-2 rounded-lg border border-[var(--border-subtle)] select-all">
                  {activeRpcUrl}
                </div>
                <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)] pt-0.5">
                  <span>Auto-detects 402 / 403 & Rate Limits</span>
                  <span className="text-[var(--primary)] font-medium">Auto-Failover Active</span>
                </div>
              </div>

              {/* Backup Endpoints Pool */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs px-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Backup Endpoints ({backupRpcUrls.length})
                  </span>
                  <span className="text-[11px] text-[var(--text-tertiary)]">
                    Switches automatically on 402/403
                  </span>
                </div>

                <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                  {backupRpcUrls.map((url, idx) => (
                    <div
                      key={idx}
                      className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="font-mono text-[var(--text-tertiary)] truncate select-all flex-1">
                        {url}
                      </span>
                      <button
                        type="button"
                        onClick={() => switchChainRpc(selectedChain.id, url)}
                        className="tap px-2 py-0.5 rounded text-[11px] font-semibold bg-[var(--bg-subtle)] hover:bg-[var(--primary-subtle)] text-[var(--text-secondary)] hover:text-[var(--primary)] border border-[var(--border-app)] cursor-pointer transition-colors shrink-0"
                      >
                        Make Active
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Add Custom RPC Form */}
              <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <span className="text-[11px] font-semibold text-[var(--text-secondary)] flex items-center gap-1">
                  <Plus className="w-3 h-3 text-[var(--primary)]" />
                  Add Custom Backup RPC
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="url"
                    value={customRpcInput}
                    onChange={(e) => setCustomRpcInput(e.target.value)}
                    placeholder="https://your-custom-rpc.com"
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-app)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--primary)] font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (customRpcInput.trim()) {
                        addCustomRpcUrl(selectedChain.id, customRpcInput.trim());
                        setCustomRpcInput('');
                      }
                    }}
                    disabled={!customRpcInput.trim()}
                    className="tap px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] font-bold text-xs hover:opacity-90 cursor-pointer disabled:opacity-50 transition-opacity"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Last Failover Banner if any */}
              {lastRpcFailover && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Recent Auto-Failover Event</span>
                  </div>
                  <p className="text-[11px] text-amber-200/80">
                    Switched to backup RPC on Chain #{lastRpcFailover.chainId} ({lastRpcFailover.reason}).
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {showSwitchList && (
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs text-[var(--text-secondary)] font-medium">
                Choose another wallet to connect:
              </span>
              <button
                onClick={() => setShowSwitchList(false)}
                className="text-xs text-[var(--primary)] hover:underline cursor-pointer"
              >
                Back to active account
              </button>
            </div>
          )}

          {/* Connection Error Banner / Instructions */}
          {connectionError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-rose-400 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{connectionError.walletName || 'Connection Notice'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setConnectionError(null)}
                  className="text-rose-400/80 hover:text-rose-300 text-xs cursor-pointer font-bold px-1"
                >
                  ✕
                </button>
              </div>
              <p className="text-rose-200/90 leading-relaxed text-[11px]">
                {connectionError.message}
              </p>
              {connectionError.downloadUrl && (
                <div className="pt-0.5">
                  <a
                    href={connectionError.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-500 text-white font-semibold text-xs hover:bg-rose-600 transition-colors"
                  >
                    <span>Get / Setup {connectionError.walletName}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            {walletOptions.map((w) => {
              const isCurrentlyActive = isConnected && walletProvider === w.id;

              return (
                <button
                  key={w.id}
                  onClick={() => handleConnect(w.id)}
                  disabled={isConnecting}
                  className={`w-full flex items-center justify-between p-3 rounded-2xl transition-colors text-left cursor-pointer group ${
                    isCurrentlyActive
                      ? 'bg-[var(--primary-subtle)] border border-[var(--primary)]/30'
                      : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] hover:border-[var(--border-app)]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] flex items-center justify-center p-1.5 shrink-0 shadow-2xs">
                      <WalletIcon type={w.id} size="md" className="w-7 h-7" />
                    </div>
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {w.name}
                    </span>
                  </div>

                  {isCurrentlyActive ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-xs font-medium">
                      Connected
                    </span>
                  ) : w.isDetected ? (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] text-[var(--text-secondary)] text-[11px] font-medium">
                      Installed
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="pt-3 px-2 text-center text-xs text-[var(--text-tertiary)] leading-relaxed">
            By connecting a wallet, you agree to Saydex Protocol's{' '}
            <a href="#" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline">
              Terms of Service
            </a>{' '}
            and{' '}
            <a href="#" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline">
              Privacy Policy
            </a>.
          </div>
        </div>
      )}
    </Modal>
  );
};
