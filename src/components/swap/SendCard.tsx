import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, AlertTriangle, BookMarked, CheckCircle2, ChevronDown, Clipboard, Clock, ExternalLink, Fuel, Plus, Send, ShieldAlert } from 'lucide-react';
import { useWallet } from '../../context/WalletContext';
import { useProtocol } from '../../context/ProtocolContext';
import { getUniswapV3Deployment } from '../../config/uniswapV3Contracts';
import { useExactBalance } from '../../hooks/useExactBalance';
import { useNetworkFee } from '../../hooks/useNetworkFee';
import { formatUsdValue } from '../../utils/format';
import {
  ZERO_ADDRESS,
  displayUnits,
  encodeTransfer,
  formatUnits,
  gasReserve,
  getBalance,
  getNativeBalance,
  isAddress,
  isZeroAddress,
  parseUnits,
  sameAddress,
  sameToken,
  simulate,
  waitForSuccess,
} from '../../utils/evm';
import { rpcProviderWrapper } from '../../utils/rpcProviderWrapper';
import { hasValidChecksum } from '../../utils/checksum';
import { Token } from '../../types';
import { TokenIcon } from '../common/TokenIcon';
import { Button } from '../common/Button';

interface SendCardProps {
  onOpenAuth: () => void;
}

const RECENT_RECIPIENTS_KEY = 'saydex_recent_recipients';
const ADDRESS_BOOK_KEY = 'saydex_address_book';
/** Addresses nobody holds the key to. */
const BURN_ADDRESSES = [ZERO_ADDRESS, '0x000000000000000000000000000000000000dEaD'];

interface ContactEntry {
  label: string;
  address: string;
}

type SendState = { stage: 'checking' | 'confirming' | 'pending' | 'done' | 'waiting' | 'failed'; text: string; hash?: string };

function readList<T>(key: string): T[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}
function saveList(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export const SendCard: React.FC<SendCardProps> = ({ onOpenAuth }) => {
  const { isConnected, isReadOnly, address, selectedChain, getTokenBalance, sendTransaction, formatAddress, refreshBalances } = useWallet();
  const { tokens, addTransaction } = useProtocol();
  const chainId = selectedChain.id;

  const chainTokens = useMemo(() => {
    const listed = tokens.filter((t) => t.chainId === chainId);
    const nativeErc20 = getUniswapV3Deployment(chainId)?.nativeErc20;
    const isCoin = (t: Token) => isZeroAddress(t.address) || (nativeErc20 !== undefined && sameAddress(t.address, nativeErc20));
    // The network's own coin leads, so it is what the form starts with.
    if (listed.some(isCoin)) return [...listed.filter(isCoin), ...listed.filter((t) => !isCoin(t))];
    const coin: Token = {
      address: ZERO_ADDRESS,
      chainId,
      symbol: selectedChain.nativeCurrency.symbol,
      name: selectedChain.nativeCurrency.name,
      decimals: selectedChain.nativeCurrency.decimals || 18,
      priceUSD: 0,
      change24h: 0,
      icon: selectedChain.icon,
      isVerified: true,
      isPopular: true,
    };
    return [coin, ...listed];
  }, [tokens, chainId]);

  const [selected, setSelected] = useState<{ chainId: number; address: string } | null>(null);
  const token = chainTokens.find((t) => sameToken(t, selected)) || chainTokens[0];
  const isNative = isZeroAddress(token.address);

  const [amount, setAmount] = useState('');
  const [recipient, setRecipient] = useState('');
  const [isAssetOpen, setIsAssetOpen] = useState(false);
  const [state, setState] = useState<SendState | null>(null);
  const [recentRecipients, setRecentRecipients] = useState<string[]>(() => readList<string>(RECENT_RECIPIENTS_KEY).filter(isAddress));
  const [contacts, setContacts] = useState<ContactEntry[]>(() => readList<ContactEntry>(ADDRESS_BOOK_KEY).filter((c) => isAddress(c?.address)));
  const [newContactLabel, setNewContactLabel] = useState('');
  const [showSaveContact, setShowSaveContact] = useState(false);

  const to = recipient.trim();
  const { balance, refresh } = useExactBalance(chainId, isConnected ? token : undefined, address);
  const fee = useNetworkFee(chainId, isNative ? 21_000 : 60_000);
  const raw = parseUnits(amount, token.decimals);
  const hasAmount = raw !== null && raw > 0n;
  const isInsufficient = hasAmount && balance !== null && raw! > balance;
  const isBusy = state !== null && ['checking', 'confirming', 'pending'].includes(state.stage);

  const recipientError = !to
    ? ''
    : !isAddress(to)
      ? 'This is not a full 0x address.'
      : !hasValidChecksum(to)
        ? 'This address has a typing mistake. Copy it again from the wallet.'
      : BURN_ADDRESSES.some((a) => sameAddress(a, to))
        ? 'Nobody can use this address. Tokens sent here are lost.'
        : chainTokens.some((t) => !isZeroAddress(t.address) && sameAddress(t.address, to))
          ? 'This is a token contract, not a wallet. Tokens sent here are lost.'
          : sameAddress(to, address)
            ? 'This is your own address.'
            : '';
  const isRecipientValid = Boolean(to) && !recipientError;

  // A contract can hold tokens forever if it was not made to receive them, so ask first.
  const [contractCheck, setContractCheck] = useState<{ key: string; isContract: boolean } | null>(null);
  const [contractAccepted, setContractAccepted] = useState(false);
  const checkKey = isRecipientValid ? `${chainId}|${to.toLowerCase()}` : '';
  useEffect(() => {
    setContractAccepted(false);
    if (!checkKey) return;
    let current = true;
    rpcProviderWrapper.execute<string>(chainId, 'eth_getCode', [to, 'latest']).then(
      // Code starting with ef0100 marks an ordinary wallet that uses a smart account.
      (code) => current && setContractCheck({ key: checkKey, isContract: Boolean(code && code !== '0x' && !code.startsWith('0xef0100')) }),
      () => {}
    );
    return () => {
      current = false;
    };
  }, [checkKey]);
  const isContractRecipient = contractCheck?.key === checkKey && contractCheck.isContract;

  const canSubmit = isConnected && !isReadOnly && hasAmount && !isInsufficient && isRecipientValid && (!isContractRecipient || contractAccepted) && !isBusy;

  const handleSaveContact = () => {
    if (!isAddress(to) || !hasValidChecksum(to)) return;
    const next = [
      { label: newContactLabel.trim() || formatAddress(to, 4), address: to },
      ...contacts.filter((c) => !sameAddress(c.address, to)),
    ].slice(0, 6);
    setContacts(next);
    saveList(ADDRESS_BOOK_KEY, next);
    setNewContactLabel('');
    setShowSaveContact(false);
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setRecipient(text.trim());
    } catch {
      // Clipboard permission denied
    }
  };

  const handlePercent = async (percent: bigint) => {
    if (balance === null || balance === 0n) return;
    if (percent < 100n) {
      setAmount(formatUnits((balance * percent) / 100n, token.decimals));
      return;
    }
    let spendable = balance;
    const nativeErc20 = getUniswapV3Deployment(chainId)?.nativeErc20;
    if (isNative || (nativeErc20 && sameAddress(token.address, nativeErc20))) {
      try {
        const reserve = await gasReserve(chainId, isNative ? 30_000n : 90_000n);
        spendable -= token.decimals < 18 ? reserve / 10n ** BigInt(18 - token.decimals) + 1n : reserve;
      } catch (e: any) {
        setState({ stage: 'failed', text: e?.message || 'Could not read the network fee.' });
        return;
      }
    }
    setAmount(spendable > 0n ? formatUnits(spendable, token.decimals) : '0');
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConnected || isReadOnly) {
      onOpenAuth();
      return;
    }
    if (!canSubmit || !address || raw === null) return;

    // Everything below uses these, so later typing cannot change what is sent.
    const value = raw;
    const shown = `${formatUnits(value, token.decimals)} ${token.symbol}`;
    let hash: string | undefined;
    setState({ stage: 'checking', text: 'Checking the balance and testing the transfer.' });
    try {
      const [held, coins] = await Promise.all([getBalance(chainId, token.address, address), getNativeBalance(chainId, address)]);
      if (held < value) throw new Error(`You have ${displayUnits(held, token.decimals)} ${token.symbol}, which is less than this.`);
      if (coins === 0n || (isNative && coins === value)) throw new Error('Keep some of the network coin in your wallet to pay the network fee.');

      const tx = isNative
        ? { to, value: `0x${value.toString(16)}`, data: '0x' }
        : { to: token.address, value: '0x0', data: encodeTransfer(to, value) };
      const result = await simulate(chainId, { ...tx, from: address });
      // A few tokens answer "false" instead of failing.
      if (!isNative && /^0x0{64}$/.test(result)) throw new Error('This token refuses the transfer, so it was not sent.');

      setState({ stage: 'confirming', text: `Confirm sending ${shown} to ${formatAddress(to, 6)} in your wallet.` });
      ({ hash } = await sendTransaction({ ...tx, chainId, from: address, title: `Send ${shown}` }));
      setState({ stage: 'pending', text: `Sent. Waiting for ${selectedChain.name} to confirm.`, hash });
      addTransaction({
        hash,
        type: 'send',
        title: `Send ${shown}`,
        description: `To ${formatAddress(to, 5)} on ${selectedChain.shortName}`,
        status: 'pending',
        tokenIn: { symbol: token.symbol, amount: formatUnits(value, token.decimals), icon: token.icon },
        explorerUrl: `${selectedChain.blockExplorerUrl}/tx/${hash}`,
        gasCostUSD: fee.gasCostUSD,
        chainId,
        userAddress: address,
      });

      const recents = [to, ...recentRecipients.filter((r) => !sameAddress(r, to))].slice(0, 3);
      setRecentRecipients(recents);
      saveList(RECENT_RECIPIENTS_KEY, recents);

      const receipt = await waitForSuccess(chainId, hash);
      setState(
        receipt
          ? { stage: 'done', text: `${shown} arrived at ${formatAddress(to, 6)}.`, hash }
          : { stage: 'waiting', text: 'The network has not confirmed this yet. It can still go through, so do not send it again.', hash }
      );
      setAmount('');
      void refresh();
      void refreshBalances(true, chainId);
    } catch (err: any) {
      setState({ stage: 'failed', text: err?.message || 'The transfer was not sent.', hash });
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
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Send</h2>
          <p className="text-xs text-[var(--text-tertiary)]">To another wallet on {selectedChain.name}</p>
        </div>
        <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-subtle)] border border-[var(--border-app)] text-[var(--text-secondary)]">
          {selectedChain.shortName}
        </span>
      </div>

      <div className="p-3.5 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-3">
        <div className="flex items-center justify-between text-xs text-[var(--text-tertiary)]">
          <label htmlFor="send-amount">Amount</label>
          {isConnected && (
            <span className="tabular-nums">
              Balance: {balance === null ? '—' : displayUnits(balance, token.decimals, 5)} {token.symbol}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <input
            id="send-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            disabled={isBusy}
            onChange={(e) => {
              const clean = e.target.value.replace(',', '.');
              if (/^\d*\.?\d*$/.test(clean)) setAmount(clean);
            }}
            placeholder="0"
            className={`w-full min-w-0 bg-transparent ${amount.length > 12 ? 'text-lg sm:text-xl' : 'text-2xl sm:text-3xl'} font-bold text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none tabular-nums`}
          />

          <div className="relative shrink-0">
            <button
              type="button"
              disabled={isBusy}
              aria-expanded={isAssetOpen}
              onClick={() => setIsAssetOpen((v) => !v)}
              className="tap flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] text-sm font-semibold text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              <TokenIcon symbol={token.symbol} icon={token.icon} size="sm" />
              <span>{token.symbol}</span>
              <ChevronDown className="w-4 h-4 text-[var(--text-tertiary)]" />
            </button>

            {isAssetOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setIsAssetOpen(false)} />
                <div className="absolute right-0 mt-2 w-52 max-h-64 overflow-y-auto rounded-xl bg-[var(--bg-surface)] border border-[var(--border-app)] shadow-2xl z-30 py-1">
                  {chainTokens.map((t) => (
                    <button
                      key={`${t.chainId}-${t.address}`}
                      type="button"
                      onClick={() => {
                        if (!sameToken(t, token)) setAmount('');
                        setSelected({ chainId: t.chainId, address: t.address });
                        setIsAssetOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs hover:bg-[var(--bg-surface-hover)] cursor-pointer ${
                        sameToken(t, token) ? 'bg-[var(--primary-subtle)] text-[var(--primary)] font-semibold' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <TokenIcon symbol={t.symbol} icon={t.icon} size="xs" />
                        {t.symbol}
                      </span>
                      {isConnected && (
                        <span className="tabular-nums text-[var(--text-tertiary)]">
                          {getTokenBalance(t, chainId).toLocaleString(undefined, { maximumFractionDigits: 4 })}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-[var(--text-tertiary)] tabular-nums">
            {selectedChain.testnet ? 'Test token, no real value' : formatUsdValue(parseFloat(amount) || 0, token.priceUSD)}
          </span>
          {isConnected && (
            <div className="flex items-center gap-1.5">
              {[25n, 50n, 100n].map((pct) => (
                <button
                  key={String(pct)}
                  type="button"
                  disabled={isBusy}
                  onClick={() => handlePercent(pct)}
                  className="tap px-2 py-0.5 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--primary-subtle)] border border-[var(--border-app)] text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--primary)] cursor-pointer transition-colors"
                >
                  {pct === 100n ? 'Max' : `${pct}%`}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="p-3.5 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-app)] space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="send-recipient" className="text-[var(--text-tertiary)]">Recipient address</label>
          {isRecipientValid && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--success)]">
              <CheckCircle2 className="w-3 h-3" /> Address format is right
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            id="send-recipient"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={recipient}
            disabled={isBusy}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="0x..."
            className="tap flex-1 min-w-0 bg-transparent text-xs sm:text-sm font-mono text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none"
          />
          <button
            type="button"
            onClick={handlePaste}
            className="tap inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-app)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <Clipboard className="w-3 h-3" /> Paste
          </button>
        </div>

        {recipientError && (
          <p role="alert" className="flex items-start gap-1.5 text-xs text-[var(--error)]">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {recipientError}
          </p>
        )}

        {isContractRecipient && (
          <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--warning)]/10 border border-[var(--warning)]/40 text-xs text-[var(--text-primary)] cursor-pointer">
            <input type="checkbox" checked={contractAccepted} onChange={(e) => setContractAccepted(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0" />
            <span>This address is a contract. Tokens can get stuck there. I know it can receive {token.symbol}.</span>
          </label>
        )}

        {isRecipientValid && !contacts.some((c) => sameAddress(c.address, to)) && (
          <div className="pt-0.5">
            {!showSaveContact ? (
              <button
                type="button"
                onClick={() => setShowSaveContact(true)}
                className="tap inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--primary)] hover:underline cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Save to address book
              </button>
            ) : (
              <div className="flex items-center gap-1.5 w-full">
                <input
                  type="text"
                  value={newContactLabel}
                  onChange={(e) => setNewContactLabel(e.target.value)}
                  placeholder="Name, for example Ledger"
                  aria-label="Contact name"
                  className="tap flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-app)] text-[11px] text-[var(--text-primary)] focus:outline-none"
                />
                <button type="button" onClick={handleSaveContact} className="tap px-2.5 py-1 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-[11px] font-bold cursor-pointer">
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
                className="tap px-2 py-0.5 rounded-md bg-[var(--primary-subtle)] border border-[var(--primary)]/30 text-[11px] font-semibold text-[var(--primary)] cursor-pointer"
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
                className="tap px-2 py-0.5 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--primary-subtle)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--primary)] cursor-pointer"
              >
                {formatAddress(addr, 4)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs">
        <span className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
          <Fuel className="w-3.5 h-3.5 text-[var(--primary)]" />
          Network fee
        </span>
        <span className="font-semibold text-[var(--text-primary)] tabular-nums">about {fee.formattedUSD}</span>
      </div>

      {isConnected && isReadOnly && (
        <div className="p-3 rounded-xl bg-[var(--warning)]/10 border border-[var(--warning)]/30 flex items-center gap-2 text-xs text-[var(--text-primary)]">
          <ShieldAlert className="w-4 h-4 shrink-0 text-[var(--warning)]" />
          <span>You are only watching this address. Connect a wallet that can sign to send.</span>
        </div>
      )}

      {state && (
        <div
          role={state.stage === 'failed' ? 'alert' : 'status'}
          className={`p-3 rounded-xl border flex items-start gap-2 text-xs text-[var(--text-primary)] ${
            state.stage === 'failed'
              ? 'bg-[var(--error-subtle)] border-[var(--error)]/40'
              : state.stage === 'done'
                ? 'bg-[var(--success)]/10 border-[var(--success)]/40'
                : 'bg-[var(--bg-subtle)] border-[var(--border-app)]'
          }`}
        >
          {state.stage === 'done' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--success)]" />
          ) : state.stage === 'failed' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--error)]" />
          ) : (
            <Clock className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]" />
          )}
          <span className="min-w-0 break-words">
            {state.text}{' '}
            {state.hash && (
              <a href={`${selectedChain.blockExplorerUrl}/tx/${state.hash}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[var(--primary)] hover:underline">
                View on explorer <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </span>
        </div>
      )}

      {!isConnected ? (
        <Button type="button" fullWidth size="lg" onClick={onOpenAuth}>
          Connect Wallet
        </Button>
      ) : isReadOnly ? (
        <Button type="button" variant="secondary" fullWidth size="lg" onClick={onOpenAuth}>
          Connect a wallet that can sign
        </Button>
      ) : (
        <Button type="submit" fullWidth size="lg" isLoading={isBusy} disabled={!canSubmit} leftIcon={<Send className="w-4 h-4" />}>
          {isInsufficient
            ? `Not enough ${token.symbol}`
            : !hasAmount
              ? 'Enter an amount'
              : !to
                ? 'Enter a recipient'
                : !isRecipientValid
                  ? 'Check the recipient'
                  : `Send ${token.symbol}`}
        </Button>
      )}
    </motion.form>
  );
};
