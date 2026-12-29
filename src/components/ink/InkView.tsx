import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { useProtocol } from '../../context/ProtocolContext';
import { useWallet } from '../../context/WalletContext';
import { ink } from '../../config/chains';
import { setBridgeTarget, TradeTab } from '../../utils/tradeTab';
import { Button } from '../common/Button';
import { PageHeader } from '../common/PageHeader';
import { TokenIcon } from '../common/TokenIcon';
import { PillButton, Reveal, SectionTag } from '../landing/parts';

const NETWORK: { label: string; value: string }[] = [
  { label: 'Network name', value: ink.name },
  { label: 'Chain ID', value: String(ink.id) },
  { label: 'Coin for fees', value: ink.nativeCurrency.symbol },
  { label: 'RPC address', value: ink.rpcUrl },
  { label: 'Block explorer', value: ink.blockExplorerUrl },
];

const WALLETS = [
  { label: 'Kraken Wallet', href: 'https://www.kraken.com/wallet' },
  { label: 'Rainbow', href: 'https://rainbow.me/download' },
];

const LINKS = [
  { label: 'Ink website', href: 'https://inkonchain.com' },
  { label: 'Ink docs', href: 'https://docs.inkonchain.com' },
  { label: 'Apps on Ink', href: 'https://inkonchain.com/apps' },
];

export const InkView: React.FC = () => {
  const { tokens, setActiveView } = useProtocol();
  const { switchChain } = useWallet();
  const [copied, setCopied] = useState('');
  const inkTokens = tokens.filter((t) => t.chainId === ink.id);

  useEffect(() => {
    const before = document.title;
    document.title = 'Saydex on Ink: swap, send and bridge';
    return () => {
      document.title = before;
    };
  }, []);

  const open = (tab: TradeTab) => {
    // The bridge starts from the network the wallet is on, so only the other two move to Ink.
    if (tab === 'bridge') setBridgeTarget(ink.id);
    else void switchChain(ink.id);
    setActiveView('swap');
    window.dispatchEvent(new CustomEvent('saydex_trade_tab', { detail: tab }));
  };

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(''), 1500);
    } catch {}
  };

  const actions: { title: string; body: string; cta: string; tab: TradeTab }[] = [
    { title: 'Bring funds to Ink', body: 'Send a token from another network and receive ETH, USDT0 or any other token on Ink, usually within seconds.', cta: 'Open bridge', tab: 'bridge' },
    { title: 'Swap on Ink', body: 'Relay looks for a price across the exchanges on Ink. You see the least you will receive before you sign.', cta: 'Open swap', tab: 'swap' },
    { title: 'Send on Ink', body: 'Pay any wallet address. Saydex checks the address for typing mistakes and token contracts first.', cta: 'Open send', tab: 'send' },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-20 space-y-16 sm:space-y-24">
      <PageHeader
        title="Saydex"
        accent="on Ink"
        description="Ink is an Ethereum layer 2 network started by Kraken, with one second blocks and low fees. Bridge to it, swap on it and send from it with your own wallet."
        actions={<PillButton onClick={() => open('swap')}>Swap on Ink</PillButton>}
      />

      <section>
        <SectionTag index="01" label="Start" />
        <div className="mt-6 grid md:grid-cols-3 gap-3">
          {actions.map((a, i) => (
            <Reveal key={a.tab} delay={i * 0.08} className="h-full">
              <div className="landing-card h-full p-5 sm:p-6 flex flex-col">
                <h2 className="landing-display text-xl font-semibold text-[var(--text-primary)]">{a.title}</h2>
                <p className="mt-3 mb-6 text-sm leading-relaxed text-[var(--text-secondary)]">{a.body}</p>
                <Button variant="secondary" size="md" className="mt-auto self-start" onClick={() => open(a.tab)}>
                  {a.cta}
                </Button>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="grid md:grid-cols-2 gap-10 md:gap-14">
        <div>
          <SectionTag index="02" label="Tokens" />
          <h2 className="landing-display mt-4 text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">Tokens to start with</h2>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">You can find any other token on Ink by its name or contract address in the swap.</p>
          <ul className="mt-6 divide-y divide-[var(--border-app)] border-y border-[var(--border-app)]">
            {inkTokens.map((t) => (
              <li key={t.address} className="py-3 flex items-center gap-3">
                <TokenIcon symbol={t.symbol} icon={t.icon} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--text-primary)]">{t.symbol}</span>
                  <span className="block text-xs text-[var(--text-tertiary)] truncate">{t.name}</span>
                </span>
                {/^0x0+$/.test(t.address) ? (
                  <span className="text-xs text-[var(--text-tertiary)]">Network coin</span>
                ) : (
                  <a
                    href={`${ink.blockExplorerUrl}/token/${t.address}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tap-area inline-flex items-center gap-1 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {t.address.slice(0, 6)}…{t.address.slice(-4)} <ArrowUpRight className="w-3 h-3" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <SectionTag index="03" label="Network" />
          <h2 className="landing-display mt-4 text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">Network details</h2>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">Your wallet is asked to add Ink when you first use it here. These are the same details, to compare or add by hand.</p>
          <dl className="mt-6 divide-y divide-[var(--border-app)] border-y border-[var(--border-app)]">
            {NETWORK.map(({ label, value }) => (
              <div key={label} className="py-3 flex items-center justify-between gap-4 text-sm">
                <dt className="shrink-0 text-[var(--text-tertiary)]">{label}</dt>
                <dd className="min-w-0 flex items-center gap-2 text-[var(--text-primary)]">
                  <span className="truncate">{value}</span>
                  <button type="button" onClick={() => void copy(label, value)} aria-label={`Copy ${label.toLowerCase()}`} className="tap-area shrink-0 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer">
                    {copied === label ? <Check className="w-3.5 h-3.5 text-[var(--success)]" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 text-sm leading-relaxed text-[var(--text-secondary)]">
            Kraken Wallet and Rainbow come with Ink built in. Any other Ethereum wallet works once Ink is added.
          </p>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {WALLETS.map((l) => (
              <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="tap-area inline-flex items-center gap-1 text-[var(--text-primary)] hover:underline">
                {l.label} <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-[var(--border-app)] pt-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <p className="text-sm leading-relaxed text-[var(--text-secondary)] max-w-[60ch]">
          Saydex is an independent project and is not run by Ink or Kraken. It never holds your funds: your wallet signs each transaction, and Relay carries out swaps and bridge transfers.
        </p>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="tap-area inline-flex items-center gap-1 text-[var(--text-primary)] hover:underline">
              {l.label} <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          ))}
        </div>
      </section>
    </div>
  );
};
