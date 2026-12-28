import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Send,
  Clipboard,
  AlertCircle,
  CheckCircle2,
  Fuel,
  ShieldAlert,
  ChevronDown,
  Clock,
  BookMarked,
  Plus,
} from 'lucide-react';
import { useWallet } from '../../context/WalletContext';
import { useProtocol } from '../../context/ProtocolContext';
import { Token } from '../../types';
import { TokenIcon } from '../common/TokenIcon';
import { Button } from '../common/Button';

interface SendCardProps {
  onOpenAuth: () => void;
}

const RECENT_RECIPIENTS_KEY = 'saydex_recent_recipients';
const ADDRESS_BOOK_KEY = 'saydex_address_book';

interface ContactEntry {
  label: string;
  address: string;
}

export const SendCard: React.FC<SendCardProps> = ({ onOpenAuth }) => {
  const {
    isConnected,
    isReadOnly,
    address,
    selectedChain,
    getTokenBalance,
    sendTransaction,
    formatAddress,
  } = useWallet();
  const { tokens, addToast, addTransaction } = useProtocol();

  const chainTokens = useMemo(() => {
    const filtered = tokens.filter((t) => t.chainId === selectedChain.id);
    if (filtered.length > 0) return filtered;
    return [
      {
        address: '0x0000000000000000000000000000000000000000',
        chainId: selectedChain.id,
        symbol: selectedChain.nativeCurrency.symbol,
        name: selectedChain.nativeCurrency.name,
        decimals: selectedChain.nativeCurrency.decimals || 18,
        priceUSD: 2500,
        change24h: 0,
        icon: selectedChain.icon,
        isVerified: true,
        isPopular: true,
      } as Token,
    ];
  }, [tokens, selectedChain]);

  const [selectedSymbol, setSelectedSymbol] = useState<string>(chainTokens[0]?.symbol || 'ETH');
  const [amount, setAmount] = useState<string>('');
  const [recipient, setRecipient] = useState<string>('');
  const [isSending, setIsSending] = useState(false);
  const [isAssetOpen, setIsAssetOpen] = useState(false);
  const [recentRecipients, setRecentRecipients] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(RECENT_RECIPIENTS_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [contacts, setContacts] = useState<ContactEntry[]>(() => {
    try {
      const saved = localStorage.getItem(ADDRESS_BOOK_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [newContactLabel, setNewContactLabel] = useState('');
  const [showSaveContact, setShowSaveContact] = useState(false);

  const handleSaveContact = () => {
    const cleanAddr = recipient.trim();
    const cleanLabel = newContactLabel.trim() || formatAddress(cleanAddr, 4);
    if (!/^0x[a-fA-F0-9]{40}$/.test(cleanAddr)) return;
    const next = [
      { label: cleanLabel, address: cleanAddr },
      ...contacts.filter((c) => c.address.toLowerCase() !== cleanAddr.toLowerCase()),
    ].slice(0, 6);
    setContacts(next);
    localStorage.setItem(ADDRESS_BOOK_KEY, JSON.stringify(next));
    setNewContactLabel('');
    setShowSaveContact(false);
  };

  const activeToken =
    chainTokens.find((t) => t.symbol === selectedSymbol) || chainTokens[0];
  const balance = isConnected ? getTokenBalance(activeToken, selectedChain.id) : 0;
  const parsedAmount = parseFloat(amount) || 0;
  const usdValue = parsedAmount * (activeToken?.priceUSD || 0);
  const estGasUSD = Number(((selectedChain.gasPriceGwei || 1.5) * 0.000021 * 2500).toFixed(2)) || 0.12;

  const isRecipientEmpty = recipient.trim().length === 0;
  const isRecipientValid = /^0x[a-fA-F0-9]{40}$/.test(recipient.trim());
  const isInsufficientBalance = isConnected && parsedAmount > balance;
  const canSubmit =
    isConnected &&
    !isReadOnly &&
    parsedAmount > 0 &&
    !isInsufficientBalance &&
    isRecipientValid &&
    !isSending;

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setRecipient(text.trim());
    } catch {
      // Clipboard permission denied
    }
  };

  const handlePercent = (pct: number) => {
    if (!isConnected || balance <= 0) return;
    const val = pct === 1 ? balance : balance * pct;
    setAmount(val.toFixed(Math.min(6, activeToken.decimals || 6)).replace(/\.?0+$/, ''));
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConnected) {
      onOpenAuth();
      return;
    }
    if (isReadOnly) {
      onOpenAuth();
      return;
    }
    if (!canSubmit) return;

    setIsSending(true);
    const cleanRecipient = recipient.trim();
    try {
      const isNative =
        activeToken.address === '0x0000000000000000000000000000000000000000' ||
        activeToken.symbol.toUpperCase() === selectedChain.nativeCurrency.symbol.toUpperCase();
      const weiHex = isNative
        ? `0x${BigInt(Math.floor(parsedAmount * 1e18)).toString(16)}`
        : '0x0';

      const txRes = await sendTransaction({
        to: isNative ? cleanRecipient : activeToken.address,
        value: weiHex,
        chainId: selectedChain.id,
        title: `Send ${parsedAmount} ${activeToken.symbol}`,
      });

      const updatedRecipients = [
        cleanRecipient,
        ...recentRecipients.filter((r) => r.toLowerCase() !== cleanRecipient.toLowerCase()),
      ].slice(0, 3);
      setRecentRecipients(updatedRecipients);
      localStorage.setItem(RECENT_RECIPIENTS_KEY, JSON.stringify(updatedRecipients));

      addTransaction({
        hash: txRes.hash,
        type: 'send',
        title: `Sent ${parsedAmount} ${activeToken.symbol}`,
        description: `To ${formatAddress(cleanRecipient, 5)} on ${selectedChain.shortName}`,
        status: 'confirmed',
        tokenIn: {
          symbol: activeToken.symbol,
          amount: parsedAmount.toString(),
          icon: activeToken.icon,
        },
        explorerUrl: `${selectedChain.blockExplorerUrl}/tx/${txRes.hash}`,
        gasCostUSD: estGasUSD,
        chainId: selectedChain.id,
        userAddress: address || undefined,
      });

      addToast({
        type: 'success',
        title: 'Transfer Confirmed',
        description: `Sent ${parsedAmount} ${activeToken.symbol} to ${formatAddress(cleanRecipient, 4)}`,
      });
      setAmount('');
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Transfer Failed',
        description: err?.message || 'Transaction was rejected or failed.',
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <motion.form
      onSubmit={handleSend}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16 }}
      className="saydex-card-elevated rounded-2xl p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Send Assets</h2>
          <p className="text-xs text-[var(--text-tertiary)]">
            Direct transfer on {selectedChain.name}
          </p>
        </div>
        <span className="px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-[var(--bg-subtle)] border border-[var(--border-app)] text-[var(--text-secondary)]">
          {selectedChain.shortName}
        </span>
      </div>

      {/* Asset + Amount Box */}
      <div className="p-3.5 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-3">
        <div className="flex items-center justify-between text-xs text-[var(--text-tertiary)]">
          <span>Amount</span>
          <span className="font-mono">
            Balance: {balance.toLocaleString(undefined, { maximumFractionDigits: 5 })} {activeToken.symbol}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <input
            type="number"
            min="0"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className="w-full bg-transparent text-2xl sm:text-3xl font-bold font-mono text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none tabular-nums"
          />

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsAssetOpen((v) => !v)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] text-sm font-semibold text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              <TokenIcon symbol={activeToken.symbol} icon={activeToken.icon} size="sm" />
              <span>{activeToken.symbol}</span>
              <ChevronDown className="w-4 h-4 text-[var(--text-tertiary)]" />
            </button>

            {isAssetOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setIsAssetOpen(false)} />
                <div className="absolute right-0 mt-2 w-48 max-h-56 overflow-y-auto rounded-xl bg-[var(--bg-surface)] border border-[var(--border-app)] shadow-2xl z-30 py-1">
                  {chainTokens.map((t) => (
                    <button
                      key={`${t.chainId}-${t.symbol}`}
                      type="button"
                      onClick={() => {
                        setSelectedSymbol(t.symbol);
                        setIsAssetOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 text-xs hover:bg-[var(--bg-surface-hover)] cursor-pointer ${
                        t.symbol === activeToken.symbol
                          ? 'bg-[var(--primary-subtle)] text-[var(--primary)] font-semibold'
                          : 'text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <TokenIcon symbol={t.symbol} icon={t.icon} size="xs" />
                        {t.symbol}
                      </span>
                      <span className="font-mono text-[var(--text-tertiary)]">
                        {isConnected ? getTokenBalance(t, selectedChain.id).toFixed(3) : '0.00'}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-mono text-[var(--text-tertiary)]">
            ≈ ${usdValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
          <div className="flex items-center gap-1.5">
            {[
              { label: '25%', val: 0.25 },
              { label: '50%', val: 0.5 },
              { label: 'MAX', val: 1 },
            ].map((pct) => (
              <button
                key={pct.label}
                type="button"
                onClick={() => handlePercent(pct.val)}
                className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--primary-subtle)] border border-[var(--border-app)] text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--primary)] cursor-pointer transition-colors"
              >
                {pct.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Recipient Address */}
      <div className="p-3.5 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[var(--text-tertiary)]">Recipient EVM Address</span>
          {!isRecipientEmpty && (
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                isRecipientValid ? 'text-[var(--success)]' : 'text-[var(--error)]'
              }`}
            >
              {isRecipientValid ? (
                <>
                  <CheckCircle2 className="w-3 h-3" /> Valid 0x
                </>
              ) : (
                <>
                  <AlertCircle className="w-3 h-3" /> Invalid address
                </>
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="0x..."
            className="flex-1 bg-transparent text-xs sm:text-sm font-mono text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none"
          />
          <button
            type="button"
            onClick={handlePaste}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <Clipboard className="w-3 h-3" /> Paste
          </button>
        </div>

        {isRecipientValid && (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            {!showSaveContact ? (
              <button
                type="button"
                onClick={() => setShowSaveContact(true)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--primary)] hover:underline cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Save to Address Book
              </button>
            ) : (
              <div className="flex items-center gap-1.5 w-full">
                <input
                  type="text"
                  value={newContactLabel}
                  onChange={(e) => setNewContactLabel(e.target.value)}
                  placeholder="Contact label (e.g. Ledger)"
                  className="flex-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-app)] text-[11px] text-[var(--text-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveContact}
                  className="px-2.5 py-1 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-[11px] font-bold cursor-pointer"
                >
                  Save
                </button>
              </div>
            )}
          </div>
        )}

        {contacts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-[var(--text-tertiary)] inline-flex items-center gap-1">
              <BookMarked className="w-3 h-3 text-[var(--primary)]" /> Contacts:
            </span>
            {contacts.map((c) => (
              <button
                key={c.address}
                type="button"
                onClick={() => setRecipient(c.address)}
                className="px-2 py-0.5 rounded-md bg-[var(--primary-subtle)] border border-[var(--primary)]/30 text-[11px] font-semibold text-[var(--primary)] cursor-pointer"
              >
                {c.label}
              </button>
            ))}
          </div>
        )}

        {recentRecipients.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-[var(--text-tertiary)] inline-flex items-center gap-1">
              <Clock className="w-3 h-3" /> Recent:
            </span>
            {recentRecipients.map((addr) => (
              <button
                key={addr}
                type="button"
                onClick={() => setRecipient(addr)}
                className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--primary-subtle)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--primary)] cursor-pointer"
              >
                {formatAddress(addr, 4)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Gas Fee Summary */}
      <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs">
        <span className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
          <Fuel className="w-3.5 h-3.5 text-[var(--primary)]" />
          Estimated Network Fee
        </span>
        <span className="font-mono font-semibold text-[var(--text-primary)]">
          ~${estGasUSD.toFixed(2)} ({selectedChain.gasPriceGwei} gwei)
        </span>
      </div>

      {/* Read-Only Watch Mode Notice */}
      {isConnected && isReadOnly && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400" />
          <span>Read-only session active. Connect a signing wallet to send tokens.</span>
        </div>
      )}

      {/* Submit CTA */}
      {!isConnected ? (
        <Button type="button" fullWidth size="lg" onClick={onOpenAuth}>
          Sign In to Send
        </Button>
      ) : isReadOnly ? (
        <Button type="button" variant="secondary" fullWidth size="lg" onClick={onOpenAuth}>
          Connect Signing Wallet
        </Button>
      ) : (
        <Button
          type="submit"
          fullWidth
          size="lg"
          isLoading={isSending}
          disabled={!canSubmit}
          leftIcon={<Send className="w-4 h-4" />}
        >
          {isInsufficientBalance
            ? `Insufficient ${activeToken.symbol} Balance`
            : !isRecipientValid && !isRecipientEmpty
            ? 'Enter Valid 0x Recipient'
            : `Send ${parsedAmount > 0 ? parsedAmount : ''} ${activeToken.symbol}`}
        </Button>
      )}
    </motion.form>
  );
};
